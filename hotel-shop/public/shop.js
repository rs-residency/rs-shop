(() => {
  const C = window.APP_CONFIG, esc = window.esc;
  const $ = id => document.getElementById(id);
  const money = n => C.CURRENCY + Number(n).toLocaleString("en-IN");
  const H = { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY };
  const get = path => fetch(`${C.SUPABASE_URL}/rest/v1/${path}`, { headers: H }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

  let lastReceipt = null, lastCount = 0, S = {}, products = [], cats = [], slots = {}, catSlot = {}, tnow = null, cat = "All", cart = {}, room = "", roomLocked = false, openPid = null;
  try { cart = JSON.parse(localStorage.getItem("cart") || "{}"); } catch (e) {}
  const saveCart = () => { try { localStorage.setItem("cart", JSON.stringify(cart)); } catch (e) {} };

  // ---------- room from the QR code (?room=204) ----------
  (function readRoom() {
    const ok = r => /^[A-Za-z0-9][A-Za-z0-9 \-]{0,11}$/.test(r);
    const q = new URLSearchParams(location.search);
    const fromUrl = (q.get("room") || q.get("r") || "").trim();
    if (ok(fromUrl)) {
      room = fromUrl; roomLocked = true;
      try { localStorage.setItem("room", JSON.stringify({ r: fromUrl, t: Date.now() })); } catch (e) {}
      return;
    }
    try {
      const o = JSON.parse(localStorage.getItem("room") || "null");
      if (o && ok(o.r) && Date.now() - o.t < 12 * 3600 * 1000) { room = o.r; roomLocked = true; }
    } catch (e) {}
  })();

  // ---------- load ----------
  async function load() {
    try {
      const [s, p, c, sl] = await Promise.all([
        window.loadSettings(),
        get("products?select=*&active=eq.true&order=sort.asc,name.asc"),
        get("categories?select=name,sort,slot_id&active=eq.true&order=sort.asc,name.asc").catch(() => get("categories?select=name,sort&active=eq.true&order=sort.asc,name.asc").catch(() => null)),
        get("time_slots?select=*&active=eq.true").catch(() => []),
      ]);
      S = s; products = p;
      slots = Object.fromEntries(sl.map(x => [x.id, x]));
      catSlot = Object.fromEntries((c || []).map(x => [x.name, x.slot_id]));
      tick();
      const used = new Set(products.map(x => x.category));
      cats = (c ? c.map(x => x.name) : [...used]).filter(n => used.has(n));
      for (const n of used) if (!cats.includes(n)) cats.push(n);
      for (const id of Object.keys(cart)) {
        const pr = products.find(x => x.id === id);
        if (!pr || pr.stock < 1 || !avail(pr).ok) delete cart[id]; else cart[id] = Math.min(cart[id], pr.stock);
      }
      saveCart(); applySettings();
      $("status").hidden = true;
      renderCats(); renderGrid(true); renderCart();
    } catch (e) {
      $("status").hidden = false; $("status").textContent = "Could not load items. Please refresh the page.";
    }
  }

  // ---------- opening hours and meal times ----------
  const tick = () => { tnow = window.Avail.now(S.timezone); };
  const isOpen = () => S.accepting_orders !== false && window.Avail.shopOpen(S, tnow || window.Avail.now(S.timezone));
  function closedText() {
    if (S.accepting_orders === false) return "We are not taking orders right now. Please check back soon.";
    return S.closed_message || `We are closed right now. Orders are taken ${window.Avail.range(S.open_time, S.close_time)}${S.open_days === "0123456" ? " every day" : " on open days"}.`;
  }
  // ok: can be ordered now; why: short label for the card
  function avail(p) {
    if (p.paused) return { ok: false, why: "Unavailable now" };
    const n = tnow || window.Avail.now(S.timezone);
    for (const sl of [slots[p.slot_id], slots[catSlot[p.category]]]) {
      if (sl && !window.Avail.slotOpen(sl, n)) return { ok: false, why: `${sl.name}: ${window.Avail.range(sl.start_time, sl.end_time)}`, slot: sl };
    }
    return { ok: true };
  }
  function slotHint(p) {
    const sl = slots[p.slot_id] || slots[catSlot[p.category]];
    return sl && avail(p).ok ? `${sl.name} until ${window.Avail.fmt(sl.end_time)}` : "";
  }

  function applySettings() {
    window.applyAccent(S.accent);
    document.title = S.store_name;
    $("storeName").textContent = S.store_name;
    $("tagline").textContent = S.tagline;
    $("footCopy").textContent = `© ${new Date().getFullYear()} ${S.hotel_name}` + (S.phone ? ` · ${S.phone}` : "");
    const a = $("announce");
    const msg = !isOpen() ? closedText() : S.announcement;
    a.hidden = !msg; a.textContent = msg || "";
    $("roomChip").hidden = !room; $("roomChip").textContent = room ? "Room " + room : "";
  }

  // ---------- grid ----------
  function renderCats() {
    $("cats").hidden = cats.length < 2;
    $("cats").innerHTML = ["All", ...cats].map(n => `<button data-cat="${esc(n)}" aria-pressed="${n === cat}">${esc(n)}</button>`).join("");
  }

  const stepper = (p, q) => `<div class="step"><button data-id="${p.id}" data-d="-1" aria-label="Remove one ${esc(p.name)}">&minus;</button><span>${q}</span><button data-id="${p.id}" data-d="1" aria-label="Add one ${esc(p.name)}">+</button></div>`;
  function control(p) {
    const q = cart[p.id] || 0;
    if (p.stock < 1) return `<button class="add" disabled>Sold out</button>`;
    if (!isOpen()) return `<button class="add" disabled>Closed</button>`;
    if (!avail(p).ok) return `<button class="add" disabled>Not now</button>`;
    return q ? stepper(p, q) : `<button class="add" data-id="${p.id}" data-d="1">Add</button>`;
  }

  function renderGrid(animate) {
    const list = products.filter(p => cat === "All" || p.category === cat);
    if (!list.length) { $("grid").innerHTML = ""; $("status").hidden = false; $("status").textContent = "No items here yet."; return; }
    $("status").hidden = true;
    $("grid").classList.toggle("enter", !!animate);
    $("grid").innerHTML = list.map((p, i) => {
      const av = avail(p), sold = p.stock < 1 || !av.ok;
      const hint = slotHint(p);
      const tag = p.stock < 1 ? `<span class="tag">Sold out</span>` : !av.ok ? `<span class="tag">${esc(av.why)}</span>` : p.stock <= 5 ? `<span class="tag low">Only ${p.stock} left</span>` : "";
      const img = p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy">` : `<span class="ph">${esc(p.name[0])}</span>`;
      return `<article class="card glass${sold ? " sold" : ""}" style="--i:${Math.min(i, 12)}">
        <button class="photo" data-open="${p.id}" aria-label="Details for ${esc(p.name)}">${img}${tag}</button>
        <div class="body">
          <button class="ttl" data-open="${p.id}">${esc(p.name)}</button>
          ${p.unit ? `<div class="unit">${esc(p.unit)}</div>` : ""}
          ${hint ? `<div class="unit slot">${esc(hint)}</div>` : ""}
          <p class="desc">${esc(p.description)}</p>
          <button class="det" data-open="${p.id}">Product details ›</button>
          <div class="buy"><span class="price">${money(p.price)}</span>${control(p)}</div>
        </div></article>`;
    }).join("");
  }

  // ---------- cart ----------
  const lines = () => Object.entries(cart).map(([id, q]) => ({ p: products.find(x => x.id === id), q })).filter(l => l.p && l.q > 0);
  const total = () => lines().reduce((s, l) => s + l.p.price * l.q, 0);
  const count = () => lines().reduce((s, l) => s + l.q, 0);

  function change(id, d) {
    const p = products.find(x => x.id === id); if (!p || !isOpen() || (d > 0 && !avail(p).ok)) return;
    const q = Math.max(0, Math.min((cart[id] || 0) + d, p.stock, 20));
    if (q) cart[id] = q; else delete cart[id];
    saveCart(); renderGrid(); renderCart(); if (openPid) renderProduct();
  }

  function renderCart() {
    const c = count(), t = total(), min = Number(S.min_order) || 0;
    $("cartCount").hidden = !c; $("cartCount").textContent = c;
    if (c !== lastCount) { $("cartCount").classList.remove("bump"); void $("cartCount").offsetWidth; if (c) $("cartCount").classList.add("bump"); lastCount = c; }
    $("bar").hidden = !c;
    $("barCount").textContent = `View cart · ${c} item${c === 1 ? "" : "s"}`;
    $("barTotal").textContent = money(t);
    $("sumTotal").textContent = money(t);
    $("payBtn").textContent = c ? `Pay ${money(t)}` : "Pay now";
    $("lines").innerHTML = c ? lines().map(({ p, q }) => `
      <div class="line"><div class="t">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : esc(p.name[0])}</div>
      <div class="n"><b>${esc(p.name)}</b><small>${money(p.price)} each</small></div>
      ${stepper(p, q)}<div class="amt">${money(p.price * q)}</div></div>`).join("") : `<p class="empty-cart">Your cart is empty.</p>`;
    if (min && c && t < min) { showErr(`Minimum order is ${money(min)}.`); } else if ($("err").dataset.min) { showErr(""); }
    renderRoom();
  }

  function renderRoom() {
    $("roomLocked").hidden = !roomLocked; $("roomField").hidden = roomLocked;
    $("roomText").textContent = room ? "Room " + room : "";
    if (!roomLocked) $("fRoom").value = room;
  }
  $("roomChange").onclick = () => { roomLocked = false; renderRoom(); $("fRoom").focus(); };
  $("fRoom").addEventListener("input", () => { room = $("fRoom").value.trim(); });

  // ---------- product details ----------
  function openProduct(id) { openPid = id; renderProduct(); openModal("prodBg"); }
  function renderProduct() {
    const p = products.find(x => x.id === openPid); if (!p) return;
    $("pmCat").textContent = p.category;
    $("pmPhoto").innerHTML = p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}">` : `<span class="ph">${esc(p.name[0])}</span>`;
    $("pmName").textContent = p.name;
    $("pmUnit").textContent = p.unit || ""; $("pmUnit").hidden = !p.unit;
    $("pmPrice").textContent = money(p.price);
    const av = avail(p);
    $("pmStock").textContent = p.stock < 1 ? "Sold out" : !av.ok ? av.why : p.stock <= 5 ? `Only ${p.stock} left` : "In stock";
    $("pmStock").style.color = p.stock < 1 || !av.ok ? "var(--danger)" : p.stock <= 5 ? "var(--warn)" : "var(--ok)";
    $("pmDesc").textContent = p.description; $("pmDesc").hidden = !p.description;
    const det = (p.details || "").split("\n").map(x => x.trim()).filter(Boolean);
    $("pmDetails").innerHTML = det.map(x => `<p>${esc(x)}</p>`).join(""); $("pmDetails").hidden = !det.length;
    $("pmBuy").innerHTML = control(p);
  }

  // ---------- modals ----------
  function openModal(id) { $(id).classList.add("open"); document.documentElement.classList.add("lock"); }
  function closeModals() {
    document.querySelectorAll(".modal-bg.open").forEach(m => m.classList.remove("open"));
    document.documentElement.classList.remove("lock"); openPid = null;
  }
  document.querySelectorAll(".modal-bg").forEach(bg => bg.addEventListener("click", e => { if (e.target === bg || e.target.closest("[data-close]")) closeModals(); }));
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeModals(); });

  function openPolicy(key) {
    const pol = window.buildPolicy(key, S.hotel_name ? S : { hotel_name: "RS Hotels", store_name: "RS Hotels Shop" });
    $("polTitle").textContent = pol.title; $("polBody").innerHTML = pol.html; openModal("polBg");
  }

  const openCart = () => { $("viewCart").hidden = false; $("viewDone").hidden = true; renderCart(); openModal("cartBg"); };
  $("openCart").onclick = openCart; $("barBtn").onclick = openCart;
  $("doneBtn").onclick = () => { closeModals(); load(); };
  $("dlReceipt").onclick = () => lastReceipt && window.downloadReceiptPdf(lastReceipt, S);
  $("printReceipt").onclick = () => lastReceipt && window.printReceipt(lastReceipt, S);

  // ---------- clicks ----------
  document.addEventListener("click", e => {
    const b = e.target.closest("button[data-id]"); if (b) { change(b.dataset.id, +b.dataset.d); return; }
    const o = e.target.closest("[data-open]"); if (o) { openProduct(o.dataset.open); return; }
    const pill = e.target.closest("#cats button"); if (pill) { cat = pill.dataset.cat; renderCats(); renderGrid(true); return; }
    const pol = e.target.closest("a[data-policy]"); if (pol) { e.preventDefault(); openPolicy(pol.dataset.policy); }
  });

  // remember optional contact details on this phone
  for (const [id, k] of [["fName", "name"], ["fPhone", "phone"]]) {
    try { $(id).value = localStorage.getItem("c_" + k) || ""; } catch (e) {}
    $(id).addEventListener("input", () => { try { localStorage.setItem("c_" + k, $(id).value); } catch (e) {} });
  }

  const showErr = m => { $("err").textContent = m; $("err").hidden = !m; $("err").dataset.min = m && /Minimum/.test(m) ? "1" : ""; };

  // ---------- checkout ----------
  $("form").addEventListener("submit", async e => {
    e.preventDefault(); showErr("");
    if (!count()) return showErr("Your cart is empty.");
    tick(); if (!isOpen()) return showErr(closedText());
    for (const l of lines()) if (!avail(l.p).ok) return showErr(`"${l.p.name}" is not available right now (${avail(l.p).why}). Please remove it.`);
    const min = Number(S.min_order) || 0;
    if (min && total() < min) return showErr(`Minimum order is ${money(min)}.`);
    const customer = { name: $("fName").value, room: roomLocked ? room : $("fRoom").value, phone: $("fPhone").value, note: $("fNote").value };
    if (!customer.room.trim()) return showErr("Please enter your room number.");
    const digits = customer.phone.replace(/\D/g, "");
    if (digits && digits.length < 10) return showErr("That mobile number looks too short. Leave it empty or check it.");

    $("payBtn").disabled = true;
    try {
      const res = await fetch("/api/checkout", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: lines().map(l => ({ id: l.p.id, qty: l.q })), customer }),
      });
      const data = await res.json();
      if (!res.ok) { showErr(data.error || "Could not start payment."); $("payBtn").disabled = false; load(); return; }

      const opts = {
        key: data.key_id, amount: data.amount, currency: "INR", order_id: data.razorpay_order_id,
        name: S.hotel_name, description: "Order #" + data.order_no,
        prefill: digits ? { name: customer.name, contact: customer.phone } : { name: customer.name },
        theme: { color: S.accent || "#0071e3" },
        handler: async resp => {
          let ok = false, serverOrder = null;
          const snapshot = {
            order_no: data.order_no, status: "paid", total: data.amount / 100, room: customer.room.trim(),
            customer_name: customer.name.trim() || "Guest", phone: customer.phone, paid_at: new Date().toISOString(),
            razorpay_payment_id: resp.razorpay_payment_id, items: lines().map(l => ({ name: l.p.name, price: l.p.price, qty: l.q })),
          };
          try {
            const v = await fetch("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(resp) });
            ok = v.ok; if (ok) serverOrder = (await v.json()).order;
          } catch (err) {}
          lastReceipt = serverOrder && serverOrder.order_items ? { ...serverOrder, items: serverOrder.order_items, razorpay_payment_id: serverOrder.razorpay_payment_id || resp.razorpay_payment_id } : snapshot;
          $("receiptBox").innerHTML = window.receiptHTML(lastReceipt, S);
          cart = {}; saveCart(); renderCart();
          $("viewCart").hidden = true; $("viewDone").hidden = false;
          const who = customer.name.trim() ? `Thank you, ${customer.name.trim()}. ` : "Thank you. ";
          $("doneText").textContent = `${who}Order #${data.order_no} is paid and the hotel has been told. Keep your receipt below. ` +
            (ok ? `It will be brought to Room ${customer.room.trim()} soon.` : "Confirmation may take a minute. Please keep this number.");
          $("payBtn").disabled = false;
        },
        modal: { ondismiss: () => { $("payBtn").disabled = false; } },
      };
      const rzp = new Razorpay(opts);
      rzp.on("payment.failed", r => { showErr((r.error && r.error.description) || "Payment failed. Please try again."); $("payBtn").disabled = false; });
      rzp.open();
    } catch (err) {
      showErr("Network problem. Please try again."); $("payBtn").disabled = false;
    }
  });

  $("grid").innerHTML = [0, 1, 2, 3].map(() => `<div class="card glass skel"><div class="photo"></div><div class="sk"></div><div class="sk w"></div></div>`).join("");
  $("status").hidden = true;
  // keep opening hours and meal times fresh while the page stays open
  setInterval(() => {
    if (document.hidden || !S.hotel_name) return;
    tick(); applySettings(); renderGrid(); renderCart(); if (openPid) renderProduct();
  }, 60000);
  renderRoom(); renderCart(); load();
})();
