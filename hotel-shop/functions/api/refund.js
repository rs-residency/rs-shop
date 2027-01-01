import { json, sb, checkAdmin, featOn } from "../_lib.js";

// POST /api/refund  { id }  -> refund the full amount on Razorpay, cancel the order and put the stock back.
// Needs the "cancel" right (owners always have it) and the Refunds switch to be on.
export async function onRequestPost({ request, env }) {
  try {
    const auth = await checkAdmin(request, env, false);
    if (!auth.me) return json({ error: auth.error }, auth.status);
    const me = auth.me;
    if (!(me.role === "owner" || (me.perms || []).includes("cancel"))) return json({ error: "You do not have the right to do this." }, 403);
    const [st] = await sb(env, "settings?id=eq.1&select=features").catch(() => [{}]);
    if (!featOn(st, "refunds")) return json({ error: "Refunds are switched off in Settings." }, 403);
    const { id } = await request.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return json({ error: "Bad order." }, 400);
    const [o] = await sb(env, `orders?id=eq.${id}&select=id,status,total,razorpay_payment_id,refund_id`);
    if (!o || !["paid", "delivered"].includes(o.status) || !o.razorpay_payment_id) return json({ error: "This order cannot be refunded." }, 409);
    if (o.refund_id) return json({ error: "Already refunded." }, 409);

    // Claim the refund first so a double click cannot refund twice.
    const claim = await sb(env, `orders?id=eq.${id}&refund_id=is.null&status=in.(paid,delivered)`, { method: "PATCH", prefer: "return=representation", body: { refund_id: "pending" } });
    if (!claim.length) return json({ error: "Already being refunded." }, 409);

    const res = await fetch(`https://api.razorpay.com/v1/payments/${o.razorpay_payment_id}/refund`, {
      method: "POST",
      headers: { Authorization: "Basic " + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`), "content-type": "application/json" },
      body: JSON.stringify({ amount: o.total * 100, speed: "normal", notes: { order_id: o.id } }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.id) {
      await sb(env, `orders?id=eq.${id}`, { method: "PATCH", body: { refund_id: null } });
      return json({ error: "Razorpay refused: " + (data?.error?.description || res.status) }, 502);
    }
    await sb(env, `orders?id=eq.${id}`, { method: "PATCH", body: { refund_id: data.id, refunded_at: new Date().toISOString(), status: "cancelled" } });
    try {
      await sb(env, "rpc/restock_order", { method: "POST", body: { p_id: id } });      // atomic: stock = stock + qty inside the database
    } catch (e) {
      // upgrade-011.sql not run yet: fall back to the older step-by-step way
      const lines = await sb(env, `order_items?order_id=eq.${id}&select=product_id,qty`);
      for (const l of lines) {
        if (!l.product_id) continue;
        const [p] = await sb(env, `products?id=eq.${l.product_id}&select=stock`).catch(() => []);
        if (p) await sb(env, `products?id=eq.${l.product_id}`, { method: "PATCH", body: { stock: p.stock + l.qty } });
      }
    }
    return json({ ok: true, refund_id: data.id }, 200);
  } catch (e) {
    return json({ error: "Could not refund." }, 500);
  }
}
