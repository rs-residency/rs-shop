import { json, sb, featOn } from "../_lib.js";

// GET /api/track?o=order_xxxxx  -> what a guest may see about their own order (no phone, no name).
export async function onRequestGet({ request, env }) {
  try {
    const [st] = await sb(env, "settings?id=eq.1&select=store_name,hotel_name,phone,features,eta_minutes,timezone").catch(() => [{}]);
    if (!featOn(st, "tracking")) return json({ error: "Order tracking is switched off." }, 404);
    const o = new URL(request.url).searchParams.get("o") || "";
    if (!/^order_[A-Za-z0-9]{8,30}$/.test(o)) return json({ error: "Order not found." }, 404);
    const [row] = await sb(env, `orders?razorpay_order_id=eq.${o}&status=in.(paid,delivered,cancelled)` +
      `&select=order_no,status,stage,total,discount,deliver_at,room,created_at,paid_at,delivered_at,rating,order_items(name,qty,price)`);
    if (!row) return json({ error: "Order not found." }, 404);
    return json({ order: row, shop: st || {} }, 200);
  } catch (e) {
    return json({ error: "Could not load the order." }, 500);
  }
}
