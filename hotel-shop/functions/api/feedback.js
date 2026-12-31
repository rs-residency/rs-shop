import { json, sb, featOn } from "../_lib.js";

// POST { o, rating 1-5, feedback } -> one rating per delivered order.
export async function onRequestPost({ request, env }) {
  try {
    const [st] = await sb(env, "settings?id=eq.1&select=features").catch(() => [{}]);
    if (!featOn(st, "ratings")) return json({ error: "Ratings are switched off." }, 403);
    const b = await request.json();
    const o = String(b.o || "");
    const rating = Math.round(Number(b.rating));
    if (!/^order_[A-Za-z0-9]{8,30}$/.test(o) || !(rating >= 1 && rating <= 5)) return json({ error: "Please pick 1 to 5 stars." }, 400);
    const feedback = String(b.feedback || "").trim().slice(0, 300);
    const done = await sb(env, `orders?razorpay_order_id=eq.${o}&status=eq.delivered&rating=is.null`, { method: "PATCH", prefer: "return=representation", body: { rating, feedback: feedback || null } });
    if (!done || !done.length) return json({ error: "You can rate an order once it is delivered, and only once." }, 409);
    return json({ ok: true });
  } catch (e) {
    return json({ error: "Could not save your rating." }, 500);
  }
}
