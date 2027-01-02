import { json, sb, sendWhatsApp, checkAdmin, dueText } from "../_lib.js";

// POST /api/resend  { id }  -> send the WhatsApp message for a paid order again. Staff with the "orders" right may use it.
export async function onRequestPost({ request, env }) {
  try {
    const auth = await checkAdmin(request, env, false);
    if (!auth.me) return json({ error: auth.error }, auth.status);
    const me = auth.me;
    if (!(me.role === "owner" || (me.perms || []).includes("orders"))) return json({ error: "You do not have the right to do this." }, 403);
    const { id } = await request.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return json({ error: "Bad order." }, 400);
    const [order] = await sb(env, `orders?id=eq.${id}&status=in.(paid,delivered)&select=*`);
    if (!order) return json({ error: "Only paid orders can be sent again." }, 404);
    const items = await sb(env, `order_items?order_id=eq.${id}&select=name,price,qty`);
    const [st] = await sb(env, "settings?id=eq.1&select=timezone").catch(() => [{}]);
    order.due = dueText(order.deliver_at, st && st.timezone);
    let wa = "sent (again)";
    try { await sendWhatsApp(env, order, items); } catch (e) { wa = ("failed: " + e.message).slice(0, 400); }
    await sb(env, `orders?id=eq.${id}`, { method: "PATCH", body: { wa_status: wa } });
    return json({ ok: wa.startsWith("sent"), wa }, 200);
  } catch (e) {
    return json({ error: "Could not resend." }, 500);
  }
}
