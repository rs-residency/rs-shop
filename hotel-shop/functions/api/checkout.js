import { json, sb, createRazorpayOrder, localNow, shopOpen, slotOpen, applyCoupon, featOn } from "../_lib.js";

// POST /api/checkout
// Body: { items: [{ id, qty }], customer: { name, phone, room, note } }
// Prices and stock are always read from the database, never trusted from the browser.
export async function onRequestPost({ request, env }) {
  try {
    const { items, customer, coupon: couponCode, when } = await request.json();

    const name = String(customer?.name || "").trim().slice(0, 80) || "Guest";   // optional
    const phone = String(customer?.phone || "").replace(/[^\d+]/g, "").slice(0, 15); // optional
    const room = String(customer?.room || "").trim().slice(0, 40);
    const note = String(customer?.note || "").trim().slice(0, 200);
    if (!room) return json({ error: "Please enter your room number." }, 400);
    if (!/^[A-Za-z0-9][A-Za-z0-9 \-]{0,11}$/.test(room)) return json({ error: "That room number does not look right." }, 400);
    if (phone && phone.replace(/\D/g, "").length < 10) return json({ error: "That mobile number looks too short." }, 400);
    if (!Array.isArray(items) || !items.length || items.length > 30) return json({ error: "Your cart is empty." }, 400);

    // Store settings: open/closed and minimum order
    const [st] = await sb(env, "settings?id=eq.1&select=*").catch(() => []);
    if (st && st.accepting_orders === false) return json({ error: "We are not taking orders right now." }, 403);
    let now = localNow(st && st.timezone);
    // Scheduled delivery: "when" is minutes from now (20 to 720). The shop must be open, and each item in its slot, at that time.
    let deliverAt = null;
    if (when != null && when !== "" && when !== 0) {
      if (!featOn(st, "scheduling")) return json({ error: "Scheduled delivery is not available right now." }, 400);
      const mins = Math.floor(Number(when));
      if (!(mins >= 20 && mins <= 720)) return json({ error: "Please pick a delivery time between 20 minutes and 12 hours from now." }, 400);
      deliverAt = new Date(Date.now() + mins * 60000);
      now = localNow(st && st.timezone, deliverAt);
    }
    if (!shopOpen(st, now)) return json({ error: st.closed_message || `We are closed right now. Orders are taken from ${String(st.open_time).slice(0, 5)} to ${String(st.close_time).slice(0, 5)}.` }, 403);

    // Only rooms on the list may order, when the owner has turned that on
    if (st && st.restrict_rooms) {
      const ok = await sb(env, `rooms?active=eq.true&room=ilike.${encodeURIComponent(room.replace(/[%*_,()]/g, ""))}&select=room`);
      if (!ok.length) return json({ error: `Room ${room} is not on our list. Please check the number on your QR code or ask the front desk.` }, 400);
    }

    // Merge duplicate lines and validate quantities
    const wanted = new Map();
    for (const it of items) {
      const qty = Math.floor(Number(it.qty));
      if (!it.id || !(qty >= 1 && qty <= 20)) return json({ error: "Invalid quantity." }, 400);
      wanted.set(it.id, (wanted.get(it.id) || 0) + qty);
    }

    const ids = [...wanted.keys()];
    if (!ids.every(id => /^[0-9a-f-]{36}$/i.test(id))) return json({ error: "Invalid item." }, 400);
    const products = await sb(env, `products?id=in.(${ids.join(",")})&active=eq.true&select=id,name,price,stock,category,slot_id,paused`);
    if (products.length !== ids.length) return json({ error: "An item in your cart is no longer available." }, 409);

    // Meal times: an item is orderable only inside its own slot and its category's slot
    const menuTimes = featOn(st, "menu_times");
    const slots = menuTimes ? await sb(env, "time_slots?select=*").catch(() => []) : [];
    const catRows = await sb(env, "categories?select=name,slot_id,active").catch(() => []);
    const slotById = Object.fromEntries(slots.map(x => [x.id, x]));
    const catByName = Object.fromEntries(catRows.map(x => [x.name, x]));
    for (const p of products) {
      const c = catByName[p.category];
      if (c && c.active === false) return json({ error: `"${p.name}" is not available right now.` }, 409);
      const own = slotById[p.slot_id], cs = c && slotById[c.slot_id];
      if (p.paused) return json({ error: `"${p.name}" is not available right now.` }, 409);
      if (!slotOpen(own, now) || !slotOpen(cs, now)) {
        const w = [own, cs].find(x => x && !slotOpen(x, now));
        return json({ error: `"${p.name}" is available ${String(w.start_time).slice(0, 5)} to ${String(w.end_time).slice(0, 5)} only.` }, 409);
      }
    }

    let total = 0;
    const lines = [];
    for (const p of products) {
      const qty = wanted.get(p.id);
      if (p.stock < qty) {
        return json({ error: p.stock > 0 ? `Only ${p.stock} of "${p.name}" left.` : `"${p.name}" is sold out.` }, 409);
      }
      total += p.price * qty;
      lines.push({ product_id: p.id, name: p.name, price: p.price, qty, category: p.category });
    }
    if (total < 1) return json({ error: "Invalid total." }, 400);
    if (st && st.min_order > 0 && total < st.min_order) return json({ error: `Minimum order is Rs ${st.min_order}.` }, 400);
    let discount = 0, coupon = null;
    if (couponCode && !featOn(st, "coupons")) return json({ error: "Offer codes are not available right now." }, 400);
    if (couponCode) {
      const c = await applyCoupon(env, couponCode, total);
      if (!c.ok) return json({ error: c.error }, 400);
      discount = c.discount; coupon = c.code; total -= discount;
    }

    const [order] = await sb(env, "orders", {
      method: "POST",
      prefer: "return=representation",
      body: { customer_name: name, phone, room, note, total, discount, coupon, deliver_at: deliverAt ? deliverAt.toISOString() : null },
    });
    await sb(env, "order_items", { method: "POST", body: lines.map(l => ({ ...l, order_id: order.id })) });

    const rzp = await createRazorpayOrder(env, total, order.order_no);
    await sb(env, `orders?id=eq.${order.id}`, { method: "PATCH", body: { razorpay_order_id: rzp.id } });

    return json({
      key_id: env.RAZORPAY_KEY_ID,
      razorpay_order_id: rzp.id,
      amount: total * 100,
      order_no: order.order_no,
    });
  } catch (e) {
    return json({ error: "Could not start payment. Please try again." , detail: String(e.message || e) }, 500);
  }
}
