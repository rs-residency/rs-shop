import { json, sb, createRazorpayOrder } from "../_lib.js";

// POST /api/checkout
// Body: { items: [{ id, qty }], customer: { name, phone, room, note } }
// Prices and stock are always read from the database, never trusted from the browser.
export async function onRequestPost({ request, env }) {
  try {
    const { items, customer } = await request.json();

    const name = String(customer?.name || "").trim().slice(0, 80) || "Guest";   // optional
    const phone = String(customer?.phone || "").replace(/[^\d+]/g, "").slice(0, 15); // optional
    const room = String(customer?.room || "").trim().slice(0, 40);
    const note = String(customer?.note || "").trim().slice(0, 200);
    if (!room) return json({ error: "Please enter your room number." }, 400);
    if (phone && phone.replace(/\D/g, "").length < 10) return json({ error: "That mobile number looks too short." }, 400);
    if (!Array.isArray(items) || !items.length || items.length > 30) return json({ error: "Your cart is empty." }, 400);

    // Store settings: open/closed and minimum order
    const [st] = await sb(env, "settings?id=eq.1&select=accepting_orders,min_order").catch(() => []);
    if (st && st.accepting_orders === false) return json({ error: "We are not taking orders right now." }, 403);

    // Merge duplicate lines and validate quantities
    const wanted = new Map();
    for (const it of items) {
      const qty = Math.floor(Number(it.qty));
      if (!it.id || !(qty >= 1 && qty <= 20)) return json({ error: "Invalid quantity." }, 400);
      wanted.set(it.id, (wanted.get(it.id) || 0) + qty);
    }

    const ids = [...wanted.keys()];
    if (!ids.every(id => /^[0-9a-f-]{36}$/i.test(id))) return json({ error: "Invalid item." }, 400);
    const products = await sb(env, `products?id=in.(${ids.join(",")})&active=eq.true&select=id,name,price,stock,category`);
    if (products.length !== ids.length) return json({ error: "An item in your cart is no longer available." }, 409);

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

    const [order] = await sb(env, "orders", {
      method: "POST",
      prefer: "return=representation",
      body: { customer_name: name, phone, room, note, total },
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
