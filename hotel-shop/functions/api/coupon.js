import { json, sb, applyCoupon, featOn } from "../_lib.js";

// POST { code, subtotal } -> shows the guest what a code would take off. Checkout re-checks everything.
export async function onRequestPost({ request, env }) {
  try {
    const [st] = await sb(env, "settings?id=eq.1&select=features").catch(() => [{}]);
    if (!featOn(st, "coupons")) return json({ ok: false, error: "Offer codes are not available right now." });
    const b = await request.json();
    const subtotal = Math.max(0, Math.round(Number(b.subtotal) || 0));
    return json(await applyCoupon(env, b.code, subtotal));
  } catch (e) {
    return json({ ok: false, error: "Could not check that code." }, 500);
  }
}
