import { json, sb, sendOwnerText, localNow, safeEqual, checkAdmin } from "../_lib.js";

// Sends the end-of-day sales summary to the owner's WhatsApp.
// Called every hour by the cron worker (header x-cron-key = CRON_SECRET). It sends only once a day,
// at or after the hour chosen in Admin > Settings. An owner can also call it with ?force=1 to send a test now.
export async function onRequest({ request, env }) {
  try {
    const url = new URL(request.url);
    const key = request.headers.get("x-cron-key") || "";
    let force = false;
    if (env.CRON_SECRET && key && safeEqual(key, env.CRON_SECRET)) {
      force = false;
    } else {
      const auth = await checkAdmin(request, env, true);
      if (!auth.me) return json({ error: auth.error }, auth.status);
      force = url.searchParams.get("force") === "1";
    }

    const [st] = await sb(env, "settings?id=eq.1&select=*");
    const now = localNow(st.timezone);
    if (!force) {
      if (!st.summary_enabled) return json({ skipped: "summary is off" });
      if (now.hour < st.summary_hour) return json({ skipped: "too early" });
      if (st.last_summary_date === now.date) return json({ skipped: "already sent today" });
    }

    // start of the local day, as a UTC instant
    const probe = new Date();
    const startMs = Date.parse(`${now.date}T00:00:00Z`) - tzOffsetMs(st.timezone, probe);
    const from = new Date(startMs).toISOString();

    const orders = await sb(env, `orders?status=in.(paid,delivered)&paid_at=gte.${from}&select=id,total,status,order_items(name,qty)`);
    const revenue = orders.reduce((a, o) => a + o.total, 0);
    const tally = {};
    for (const o of orders) for (const i of o.order_items || []) tally[i.name] = (tally[i.name] || 0) + i.qty;
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, q]) => `${q} x ${n}`);
    const waiting = orders.filter(o => o.status === "paid").length;
    const low = await sb(env, `products?active=eq.true&stock=lte.${st.low_stock_level ?? 5}&select=name,stock&order=stock.asc&limit=6`);

    const text = `${st.store_name} summary for ${now.date}\n` +
      `Orders: ${orders.length}\nSales: Rs ${revenue}\n` +
      (top.length ? `Top: ${top.join(", ")}\n` : "") +
      (waiting ? `Still to deliver: ${waiting}\n` : "") +
      (low.length ? `Low stock: ${low.map(p => `${p.name} (${p.stock})`).join(", ")}` : "Stock is fine");
    await sendOwnerText(env, text);
    if (!force) await sb(env, "settings?id=eq.1", { method: "PATCH", body: { last_summary_date: now.date } });
    return json({ sent: true, orders: orders.length, revenue });
  } catch (e) {
    return json({ error: "Could not send the summary.", detail: String(e.message || e) }, 500);
  }
}

// How far the zone is ahead of UTC right now, in milliseconds.
function tzOffsetMs(tz, at) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
  const g = t => +f.find(p => p.type === t).value;
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"), g("second")) - Math.floor(at.getTime() / 1000) * 1000;
}
