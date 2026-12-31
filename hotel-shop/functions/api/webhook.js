import { json, hmacHex, safeEqual, finalizeOrder } from "../_lib.js";

// POST /api/webhook  (Razorpay calls this itself, even if the customer closes the page)
// In Razorpay Dashboard > Webhooks: URL = https://YOUR-SITE/api/webhook, events = payment.captured and order.paid
export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  const sig = request.headers.get("x-razorpay-signature") || "";
  const expected = await hmacHex(env.RAZORPAY_WEBHOOK_SECRET, raw);
  if (!safeEqual(expected, sig)) return json({ error: "bad signature" }, 400);

  try {
    const event = JSON.parse(raw);
    const pay = event?.payload?.payment?.entity;
    if ((event.event === "payment.captured" || event.event === "order.paid") && pay?.order_id && pay?.id) {
      const r = await finalizeOrder(env, pay.order_id, pay.id);
      if (r.rejected && r.retry) return json({ error: "not captured yet" }, 500); // Razorpay will retry
    }
    return json({ ok: true });
  } catch (e) {
    // A 500 makes Razorpay retry later.
    return json({ error: String(e.message || e) }, 500);
  }
}
