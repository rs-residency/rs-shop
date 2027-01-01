// Shared helpers for the Cloudflare Pages Functions.
// Secrets come from Cloudflare "Variables and Secrets" (see SETUP.md). Never put them in code.

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

const enc = new TextEncoder();

export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- Supabase (service role, server only) ----------
export async function sb(env, path, { method = "GET", body, prefer } = {}) {
  const res = await fetch(`${String(env.SUPABASE_URL).replace(/\/+$/, "")}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "content-type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

// ---------- Razorpay ----------
export async function createRazorpayOrder(env, amountRupees, receipt) {
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`),
      "content-type": "application/json",
    },
    body: JSON.stringify({ amount: amountRupees * 100, currency: "INR", receipt: String(receipt) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Razorpay: ${data?.error?.description || res.status}`);
  return data;
}

// ---------- WhatsApp (Meta Cloud API) ----------
function orderSummary(order, items) {
  const lines = items.map(i => `${i.qty} x ${i.name}`).join(", ");
  return `Order #${order.order_no}: ${lines}. Total Rs ${order.total} (paid). ` +
    `Room: ${order.room}` +
    (order.customer_name && order.customer_name !== "Guest" ? `, Name: ${order.customer_name}` : "") +
    (order.phone ? `, Phone: ${order.phone}` : "") +
    (order.note ? `, Note: ${order.note}` : "") +
    (order.due ? `, DELIVER AT ${order.due}` : "");
}

// Any short message to the owner (alerts, daily summary). Uses the same template or text rules as orders.
export async function sendOwnerText(env, text) {
  const url = `https://graph.facebook.com/v21.0/${env.WA_PHONE_NUMBER_ID}/messages`;
  const payload = env.WA_TEMPLATE_NAME
    ? { messaging_product: "whatsapp", to: env.OWNER_WHATSAPP, type: "template",
        template: { name: env.WA_TEMPLATE_NAME, language: { code: env.WA_TEMPLATE_LANG || "en" },
          components: [{ type: "body", parameters: [{ type: "text", text: text.replace(/\s*\n+\s*/g, " | ").slice(0, 900) }] }] } }
    : { messaging_product: "whatsapp", to: env.OWNER_WHATSAPP, type: "text", text: { body: text } };
  const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(payload) });
  if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// A feature is ON unless the owner switched it off in Admin > Settings > Features.
export const featOn = (st, key) => !(st && st.features && st.features[key] === false);

// ---------- Local time, opening hours and time slots ----------
export function localNow(tz, at = new Date()) {
  let parts;
  try { parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz || "Asia/Kolkata", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" }).formatToParts(at); }
  catch (e) { return localNow("Asia/Kolkata", at); }
  const g = t => parts.find(p => p.type === t).value;
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
  return { day, minutes: (+g("hour") % 24) * 60 + +g("minute"), date: `${g("year")}-${g("month")}-${g("day")}`, hour: +g("hour") % 24 };
}
const mins = t => { const [h, m] = String(t || "0:0").split(":"); return (+h) * 60 + (+m || 0); };
// A window like 22:00 to 02:00 runs past midnight; its late part counts for the day it started.
export function inWindow(now, from, to, days) {
  const a = mins(from), b = mins(to), d = String(days || "0123456");
  if (a === b) return d.includes(String(now.day));
  if (a < b) return d.includes(String(now.day)) && now.minutes >= a && now.minutes < b;
  if (now.minutes >= a) return d.includes(String(now.day));
  return now.minutes < b && d.includes(String((now.day + 6) % 7));
}
// "6:30 pm" style time for a stored timestamp, in the shop's time zone
export function dueText(iso, tz) {
  if (!iso) return "";
  try { return new Date(iso).toLocaleTimeString("en-IN", { timeZone: tz || "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }); }
  catch (e) { return ""; }
}
export function shopOpen(st, now) {
  if (!st || !st.hours_enabled) return true;
  return inWindow(now, st.open_time, st.close_time, st.open_days);
}
export function slotOpen(slot, now) {
  return !slot || !slot.active || inWindow(now, slot.start_time, slot.end_time, slot.days) ;
}

export async function sendWhatsApp(env, order, items) {
  const url = `https://graph.facebook.com/v21.0/${env.WA_PHONE_NUMBER_ID}/messages`;
  const summary = orderSummary(order, items);
  let payload;
  if (env.WA_TEMPLATE_NAME) {
    // Template message: works any time. The template body must contain exactly one variable: {{1}}
    payload = {
      messaging_product: "whatsapp",
      to: env.OWNER_WHATSAPP,
      type: "template",
      template: {
        name: env.WA_TEMPLATE_NAME,
        language: { code: env.WA_TEMPLATE_LANG || "en" },
        components: [{ type: "body", parameters: [{ type: "text", text: summary }] }],
      },
    };
  } else {
    // Plain text: Meta only delivers it if you messaged the business number in the last 24 hours.
    const text = `New paid order #${order.order_no}\n\n` +
      items.map(i => `${i.qty} x ${i.name} = Rs ${i.qty * i.price}`).join("\n") +
      `\n\nTotal: Rs ${order.total}\nROOM: ${order.room}` +
      (order.customer_name && order.customer_name !== "Guest" ? `\nName: ${order.customer_name}` : "") +
      (order.phone ? `\nPhone: ${order.phone}` : "") +
      (order.note ? `\nNote: ${order.note}` : "") +
      (order.due ? `\nDELIVER AT ${order.due}` : "");
    payload = { messaging_product: "whatsapp", to: env.OWNER_WHATSAPP, type: "text", text: { body: text } };
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// ---------- Ask Razorpay itself: is this payment captured, for this order, for the right amount? ----------
export async function checkPayment(env, razorpayOrderId, paymentId) {
  const rows = await sb(env, `orders?razorpay_order_id=eq.${encodeURIComponent(razorpayOrderId)}&select=total,status`);
  const row = rows && rows[0];
  if (!row) return { ok: false, reason: "unknown order" };
  if (row.status !== "pending") return { ok: true };            // already processed
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: "Basic " + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`) },
  });
  const p = await res.json();
  if (!res.ok) throw new Error(`Razorpay: ${p?.error?.description || res.status}`);
  if (p.order_id !== razorpayOrderId) return { ok: false, reason: "payment belongs to another order" };
  if (p.currency !== "INR" || p.amount !== row.total * 100) return { ok: false, reason: "amount mismatch" };
  if (p.status !== "captured") return { ok: false, reason: "not captured yet", retry: true };
  return { ok: true };
}

// ---------- Who is calling? Verifies a Supabase login token and loads the admin row ----------
// Escape a value for a PostgREST like/ilike filter (so "_" and "%" in an email cannot act as wildcards)
export const escLike = s => String(s).replace(/[\\%_]/g, m => "\\" + m);

// Checks a login token and loads the admin row. Returns { me } on success, or { status, error } so callers can tell
// "not signed in / session expired" (401) from "signed in but not allowed" (403) and "server not set up" (500).
export async function checkAdmin(request, env, ownerOnly = true) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return { status: 401, error: "Please sign in again." };
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return { status: 500, error: "The server is missing its Supabase settings." };
  const base = String(env.SUPABASE_URL).replace(/\/+$/, "");
  let r;
  try { r = await fetch(`${base}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${token}` } }); }
  catch (e) { return { status: 502, error: "Could not reach the login service." }; }
  if (r.status === 401 || r.status === 403) return { status: 401, error: "Your session has expired. Please sign in again." };
  if (!r.ok) return { status: 502, error: "The login service had a problem. Try again." };
  const u = await r.json().catch(() => ({}));
  const email = String(u.email || "").trim().toLowerCase();
  if (!email) return { status: 401, error: "Please sign in again." };
  // exact, case-insensitive match done here (never with ilike, where "_" and "%" are wildcards)
  const rows = await sb(env, "admins?active=eq.true&select=*");
  const me = (rows || []).find(x => String(x.email || "").trim().toLowerCase() === email);
  if (!me) return { status: 403, error: "This account is not an admin." };
  if (ownerOnly && me.role !== "owner") return { status: 403, error: "Only the owner can do this." };
  return { me };
}
// Older callers: returns the admin row or null
export async function requireAdmin(request, env, ownerOnly = true) {
  const r = await checkAdmin(request, env, ownerOnly);
  return r.me || null;
}

// ---------- Warn the owner when stock runs low ----------
export async function lowStockAlert(env, items) {
  const ids = items.map(i => i.product_id).filter(Boolean);
  if (!ids.length) return;
  const [st] = await sb(env, "settings?id=eq.1&select=low_stock_alert,low_stock_level,store_name").catch(() => []);
  if (!st || st.low_stock_alert === false) return;
  const level = st.low_stock_level ?? 5;
  const low = await sb(env, `products?id=in.(${ids.join(",")})&stock=lte.${level}&select=name,stock`);
  if (!low.length) return;
  await sendOwnerText(env, "Low stock\n" + low.map(p => `${p.name}: ${p.stock === 0 ? "SOLD OUT" : p.stock + " left"}`).join("\n"));
}

// ---------- Mark paid once, then notify ----------
// Safe to call many times (verify + webhook): the database function only succeeds the first time.
export async function finalizeOrder(env, razorpayOrderId, paymentId) {
  const check = await checkPayment(env, razorpayOrderId, paymentId);
  if (!check.ok) return { rejected: check.reason, retry: !!check.retry };
  const order = await sb(env, "rpc/mark_order_paid", {
    method: "POST",
    body: { p_rzp_order: razorpayOrderId, p_payment: paymentId },
  });
  if (!order || !order.id) return { alreadyDone: true };

  const items = await sb(env, `order_items?order_id=eq.${order.id}&select=name,price,qty`);
  let wa = "sent";
  try {
    const [st] = await sb(env, "settings?id=eq.1&select=timezone").catch(() => [{}]);
    order.due = dueText(order.deliver_at, st && st.timezone);
    await sendWhatsApp(env, order, items);
  } catch (e) {
    wa = ("failed: " + e.message).slice(0, 400);
  }
  await sb(env, `orders?id=eq.${order.id}`, { method: "PATCH", body: { wa_status: wa } });
  try {
    const lines = await sb(env, `order_items?order_id=eq.${order.id}&select=product_id`);
    await lowStockAlert(env, lines);
  } catch (e) { /* an alert problem must never break the order */ }
  return { order, wa };
}

// The paid order as the guest's receipt needs it. Only returned after the payment signature is verified.
export async function getReceiptOrder(env, razorpayOrderId) {
  const rows = await sb(env, `orders?razorpay_order_id=eq.${encodeURIComponent(razorpayOrderId)}` +
    `&select=order_no,status,stage,total,discount,coupon,deliver_at,room,customer_name,phone,created_at,paid_at,razorpay_payment_id,razorpay_order_id,order_items(name,price,qty)`);
  return rows && rows[0] ? rows[0] : null;
}

// ---------- Coupons ----------
// Returns { ok:true, code, discount, label } or { ok:false, error }. The server decides; the page only previews.
export async function applyCoupon(env, rawCode, subtotal) {
  const code = String(rawCode || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24);
  if (!code) return { ok: false, error: "Enter a code." };
  const [c] = await sb(env, `coupons?code=eq.${encodeURIComponent(code)}&select=*`).catch(() => []);
  if (!c || !c.active) return { ok: false, error: "That code is not valid." };
  if (c.expires_at && Date.parse(c.expires_at) < Date.now()) return { ok: false, error: "That code has expired." };
  if (c.uses_limit != null && c.used >= c.uses_limit) return { ok: false, error: "That code has been fully used." };
  if (subtotal < c.min_order) return { ok: false, error: `Add items worth Rs ${c.min_order} to use this code.` };
  let discount = c.kind === "percent" ? Math.floor(subtotal * c.value / 100) : c.value;
  if (c.kind === "percent" && c.max_discount) discount = Math.min(discount, c.max_discount);
  discount = Math.max(0, Math.min(discount, subtotal - 1));          // always leave at least Rs 1 to pay
  if (discount < 1) return { ok: false, error: "This code gives no discount on this order." };
  return { ok: true, code, discount, label: c.kind === "percent" ? `${c.value}% off` : `Rs ${c.value} off` };
}
