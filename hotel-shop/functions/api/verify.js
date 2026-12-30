import { json, hmacHex, safeEqual, finalizeOrder, getReceiptOrder } from "../_lib.js";

// POST /api/verify  (called by the shop page right after Razorpay says "paid")
// Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature }
export async function onRequestPost({ request, env }) {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = await request.json();
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return json({ ok: false, error: "Missing payment details." }, 400);
    }
    const expected = await hmacHex(env.RAZORPAY_KEY_SECRET, `${razorpay_order_id}|${razorpay_payment_id}`);
    if (!safeEqual(expected, razorpay_signature)) {
      return json({ ok: false, error: "Payment could not be verified." }, 400);
    }
    const r = await finalizeOrder(env, razorpay_order_id, razorpay_payment_id);
    if (r.rejected) {
      return json({ ok: false, error: r.retry ? "Payment is still being confirmed. This can take a minute." : "Payment could not be matched to this order." }, r.retry ? 202 : 400);
    }
    let order = null;
    try { order = await getReceiptOrder(env, razorpay_order_id); } catch (e) {}
    return json({ ok: true, order });
  } catch (e) {
    // The webhook is the backup, so the order is still processed if this fails.
    return json({ ok: false, error: "Verification is delayed. Your order will be confirmed shortly." }, 500);
  }
}
