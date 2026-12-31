import { json, sb, checkAdmin, escLike } from "../_lib.js";

// POST /api/staff   (owners only; send the admin's login token as "Authorization: Bearer ...")
// Body: { action: "list" | "save" | "password" | "remove", ... }
const PERMS = ["orders", "cancel", "delete", "stock", "products", "revenue", "rooms", "settings"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function authApi(env, path, init = {}) {
  const base = String(env.SUPABASE_URL).replace(/\/+$/, "");
  const r = await fetch(`${base}/auth/v1/${path}`, {
    ...init,
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, "content-type": "application/json" },
  });
  const text = await r.text();
  let body = {};
  if (text) {
    try { body = JSON.parse(text); } catch { body = { msg: text.slice(0, 200) }; }
  }
  return { ok: r.ok, status: r.status, body };
}
async function findUser(env, email) {
  for (let page = 1; page <= 10; page++) {
    const r = await authApi(env, `admin/users?page=${page}&per_page=200`);
    const u = (r.body.users || []).find(x => (x.email || "").toLowerCase() === email);
    if (u) return u;
    if ((r.body.users || []).length < 200) break;
  }
  return null;
}

export async function onRequestPost({ request, env }) {
  try {
    const auth = await checkAdmin(request, env, true);
    if (!auth.ok) return json({ error: auth.error }, auth.status);
    const me = auth.me;
    const b = await request.json();
    const email = String(b.email || "").trim().toLowerCase();

    if (b.action === "list") {
      const rows = await sb(env, "admins?select=email,name,role,perms,active,created_at&order=created_at.asc");
      return json({ staff: rows, me: me.email });
    }
    if (!EMAIL.test(email)) return json({ error: "Enter a valid email address." }, 400);
    const emailFilter = `email=ilike.${encodeURIComponent(escLike(email))}`;

    if (b.action === "save") {
      const role = b.role === "owner" ? "owner" : "staff";
      const perms = (Array.isArray(b.perms) ? b.perms : []).filter(p => PERMS.includes(p));
      const name = String(b.name || "").trim().slice(0, 60);
      const active = b.active !== false;
      const existingRows = await sb(env, `admins?${emailFilter}&select=email`);
      const existing = existingRows && existingRows.find(x => String(x.email || "").toLowerCase() === email);
      if (email === me.email.toLowerCase() && (role !== "owner" || !active)) return json({ error: "You cannot remove your own owner access." }, 400);
      if (!existing) {
        const password = String(b.password || "");
        if (password.length < 8) return json({ error: "Give the new staff member a password of at least 8 characters." }, 400);
        const u = await findUser(env, email);
        if (!u) {
          const c = await authApi(env, "admin/users", { method: "POST", body: JSON.stringify({ email, password, email_confirm: true }) });
          if (!c.ok) return json({ error: c.body.msg || c.body.error_description || "Could not create the login." }, 400);
        } else {
          const upd = await authApi(env, `admin/users/${u.id}`, { method: "PUT", body: JSON.stringify({ password }) });
          if (!upd.ok) return json({ error: upd.body.msg || upd.body.error_description || "Could not update the login password." }, 400);
        }
        await sb(env, "admins", { method: "POST", body: { email, name, role, perms, active } });
      } else {
        await sb(env, `admins?${emailFilter}`, { method: "PATCH", body: { name, role, perms, active } });
      }
      return json({ ok: true });
    }

    if (b.action === "password") {
      const password = String(b.password || "");
      if (password.length < 8) return json({ error: "Password must be at least 8 characters." }, 400);
      const u = await findUser(env, email);
      if (!u) return json({ error: "No login found for that email." }, 404);
      const r = await authApi(env, `admin/users/${u.id}`, { method: "PUT", body: JSON.stringify({ password }) });
      if (!r.ok) return json({ error: "Could not change the password." }, 400);
      return json({ ok: true });
    }

    if (b.action === "remove") {
      if (email === me.email.toLowerCase()) return json({ error: "You cannot remove yourself." }, 400);
      await sb(env, `admins?${emailFilter}`, { method: "DELETE" });
      const u = await findUser(env, email);
      if (u) await authApi(env, `admin/users/${u.id}`, { method: "DELETE" });
      return json({ ok: true });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    return json({ error: "Something went wrong.", detail: String(e.message || e) }, 500);
  }
}
