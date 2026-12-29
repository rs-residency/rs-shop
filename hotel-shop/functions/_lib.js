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
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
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
    (order.note ? `, Note: ${order.note}` : "");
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
      (order.note ? `\nNote: ${order.note}` : "");
    payload = { messaging_product: "whatsapp", to: env.OWNER_WHATSAPP, type: "text", text: { body: text } };
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// ---------- Mark paid once, then notify ----------
// Safe to call many times (verify + webhook): the database function only succeeds the first time.
export async function finalizeOrder(env, razorpayOrderId, paymentId) {
  const order = await sb(env, "rpc/mark_order_paid", {
    method: "POST",
    body: { p_rzp_order: razorpayOrderId, p_payment: paymentId },
  });
  if (!order || !order.id) return { alreadyDone: true };

  const items = await sb(env, `order_items?order_id=eq.${order.id}&select=name,price,qty`);
  let wa = "sent";
  try {
    await sendWhatsApp(env, order, items);
  } catch (e) {
    wa = ("failed: " + e.message).slice(0, 400);
  }
  await sb(env, `orders?id=eq.${order.id}`, { method: "PATCH", body: { wa_status: wa } });
  return { order, wa };
}

// The paid order as the guest's receipt needs it. Only returned after the payment signature is verified.
export async function getReceiptOrder(env, razorpayOrderId) {
  const rows = await sb(env, `orders?razorpay_order_id=eq.${encodeURIComponent(razorpayOrderId)}` +
    `&select=order_no,status,total,room,customer_name,phone,created_at,paid_at,razorpay_payment_id,order_items(name,price,qty)`);
  return rows && rows[0] ? rows[0] : null;
}
