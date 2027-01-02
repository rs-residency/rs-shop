if (window.loadSettings) window.loadSettings().then(s => window.applyTheme(s.theme, s.accent)).catch(() => {});
(() => {
  const $ = id => document.getElementById(id);
  const o = new URLSearchParams(location.search).get("o") || "";
  const ORDER = ["received", "preparing", "on_the_way", "delivered"];
  const HEAD = { received: "We got your order", preparing: "Your order is being prepared", on_the_way: "On its way to you", delivered: "Delivered. Enjoy!" };
  const SUB = { received: "The hotel has been told and will start shortly.", preparing: "Our team is getting your items ready.", on_the_way: "Someone is walking to your room now.", delivered: "We hope everything was perfect." };
  const money = n => "₹" + Number(n).toLocaleString("en-IN");
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let last = null, timer = null, stars = 0;

  $("stars").innerHTML = [1, 2, 3, 4, 5].map(n => `<button type="button" data-n="${n}" role="radio" aria-checked="false" aria-label="${n} star${n > 1 ? "s" : ""}">★</button>`).join("");
  $("stars").addEventListener("click", e => {
    const b = e.target.closest("button[data-n]"); if (!b) return; stars = +b.dataset.n; window.FX.buzz(10);
    $("stars").querySelectorAll("button").forEach(x => { const on = +x.dataset.n <= stars; x.classList.toggle("on", on); x.setAttribute("aria-checked", String(+x.dataset.n === stars)); });
  });
  $("rateGo").onclick = async () => {
    $("rateErr").hidden = true;
    if (!stars) { $("rateErr").textContent = "Tap a star first."; $("rateErr").hidden = false; return; }
    $("rateGo").disabled = true;
    try {
      const r = await fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ o, rating: stars, feedback: $("rateText").value }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || "Could not save.");
      $("rate").hidden = true; $("thanks").hidden = false; window.FX.toast("Thanks for rating!", "ok");
      if (stars >= 4) window.FX.confetti(60);
    } catch (err) { $("rateErr").textContent = err.message; $("rateErr").hidden = false; $("rateGo").disabled = false; }
  };

  function render(d) {
    const od = d.order, st = od.status === "delivered" ? "delivered" : od.stage;
    const idx = Math.max(0, ORDER.indexOf(st));
    $("card").hidden = false; $("miss").hidden = true;
    window.SHOP = d.shop; document.dispatchEvent(new Event("shop-settings"));
    const F = k => window.feat(d.shop, k); window.FX.off = !F("effects"); document.documentElement.classList.toggle("no-fx", !F("effects"));
    document.title = `Order #${od.order_no} · ${d.shop.store_name || "Track order"}`;
    $("tkMeta").textContent = `Order #${od.order_no} · Room ${od.room}`;
    if (od.status === "cancelled") {
      $("tkHead").textContent = "This order was cancelled"; $("tkSub").textContent = "If you were charged, the hotel will refund you. Please contact the front desk.";
      $("steps").hidden = true; $("rate").hidden = true;
    } else {
      $("steps").hidden = false;
      $("tkHead").textContent = HEAD[st]; $("tkSub").textContent = SUB[st];
      if (od.deliver_at && st !== "delivered" && st !== "on_the_way") $("tkSub").textContent = "Scheduled for " + new Date(od.deliver_at).toLocaleTimeString("en-IN", { timeZone: d.shop.timezone || "Asia/Kolkata", hour: "numeric", minute: "2-digit" }) + ". " + SUB[st];
      else if (!od.deliver_at && st !== "delivered" && F("eta") && Number(d.shop.eta_minutes)) $("tkSub").textContent = SUB[st] + ` Usually about ${Number(d.shop.eta_minutes)} minutes.`;
      $("railFill").style.width = (idx / 3 * 100) + "%";
      document.querySelectorAll(".step-i").forEach((el, i) => { el.classList.toggle("done", i < idx); el.classList.toggle("now", i === idx && st !== "delivered"); el.classList.toggle("all", st === "delivered" && i === idx); });
      if (last && last !== st) { window.FX.toast(HEAD[st], "ok"); window.FX.buzz(40); if (st === "delivered") window.FX.confetti(160); }
      $("rate").hidden = !(F("ratings") && st === "delivered" && !od.rating);
      $("thanks").hidden = !(F("ratings") && st === "delivered" && od.rating);
      last = st;
    }
    $("tkItems").innerHTML = (od.order_items || []).map(i => `<div><span>${esc(i.qty)} × ${esc(i.name)}</span><span>${money(i.qty * i.price)}</span></div>`).join("") + (od.discount ? `<div class="disc"><span>Offer applied</span><span>− ${money(od.discount)}</span></div>` : "");
    $("tkTotal").textContent = money(od.total);
    $("help").textContent = d.shop.phone ? `Need help? Call ${d.shop.phone}.` : "";
  }

  async function load() {
    try {
      const r = await fetch("/api/track?o=" + encodeURIComponent(o), { cache: "no-store" });
      if (r.status === 404) { const j = await r.json().catch(() => ({})); if (/switched off/.test(j.error || "")) $("missText").textContent = "Order tracking is not available right now. Please ask the front desk."; $("card").hidden = true; $("miss").hidden = false; return; }
      if (!r.ok) throw 0;
      const d = await r.json(); render(d);
      const done = d.order.status !== "paid";
      clearTimeout(timer); timer = setTimeout(load, done ? 60000 : 8000);
    } catch (e) { clearTimeout(timer); timer = setTimeout(load, 15000); }
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { clearTimeout(timer); load(); } });
  load();
})();
