(() => {
  const C = window.APP_CONFIG, esc = window.esc;
  const $ = id => document.getElementById(id);
  const money = n => C.CURRENCY + Number(n).toLocaleString("en-IN");
  const H = { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY };
  const get = path => fetch(`${C.SUPABASE_URL}/rest/v1/${path}`, { headers: H }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

  let lastBar = 0, when = 0, lastReceipt = null, lastCount = 0, S = {}, products = [], cats = [], slots = {}, catSlot = {}, tnow = null, cat = "All", cart = {}, favs = new Set(), q = "", favOnly = false, nowOnly = false, coupon = null, couponTimer = null, room = "", roomLocked = false, openPid = null;
  try { cart = JSON.parse(localStorage.getItem("cart") || "{}"); } catch (e) {}
  try { favs = new Set(JSON.parse(localStorage.getItem("favs") || "[]")); } catch (e) {}
  const saveFavs = () => { try { localStorage.setItem("favs", JSON.stringify([...favs])); } catch (e) {} };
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
  // Show the last menu we saw straight away (so the page feels instant), then refresh it from the network.
  const CACHE_KEY = "menuCache1";
  function readCache() { try { const x = JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); return x && Date.now() - x.t < 7 * 864e5 ? x : null; } catch (e) { return null; } }
  function ingest(s, p, c, sl, cached) {
    const hiddenCats = new Set((c || []).filter(x => x.active === false).map(x => x.name));
    if (c) c = c.filter(x => x.active !== false);
    S = s; products = p.filter(x => !hiddenCats.has(x.category));
    if (window.I18N_ITEMS && F("item_lang")) window.I18N_ITEMS.register(products, c);
    slots = Object.fromEntries(sl.map(x => [x.id, x]));
    catSlot = Object.fromEntries((c || []).map(x => [x.name, x.slot_id]));
    tick();
    const used = new Set(products.map(x => x.category));
    cats = (c ? c.map(x => x.name) : [...used]).filter(n => used.has(n));
    for (const n of used) if (!cats.includes(n)) cats.push(n);
    if (!cached) {                      // only the fresh data may change the cart
      for (const id of Object.keys(cart)) {
        const pr = products.find(x => x.id === id);
        if (!pr || pr.stock < 1 || !avail(pr).ok) delete cart[id]; else cart[id] = Math.min(cart[id], pr.stock);
      }
      saveCart();
    }
    applySettings();
    $("status").hidden = true;
    renderCats(); renderGrid(true); renderCart();
  }
  async function load() {
    const cache = !S.hotel_name && readCache();
    if (cache) { try { ingest(cache.s, cache.p, cache.c, cache.sl, true); } catch (e) {} }
    try {
      const [s, p, c, sl] = await Promise.all([
        window.loadSettings(),
        get("products?select=*&active=eq.true&order=sort.asc,name.asc"),
        get("categories?select=name,sort,slot_id,active,i18n&order=sort.asc,name.asc").catch(() => get("categories?select=name,sort,slot_id,active&order=sort.asc,name.asc")).catch(() => get("categories?select=name,sort,slot_id&active=eq.true&order=sort.asc,name.asc").catch(() => get("categories?select=name,sort&active=eq.true&order=sort.asc,name.asc").catch(() => null))),
        get("time_slots?select=*&active=eq.true").catch(() => []),
      ]);
      ingest(s, p, c, sl, false);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), s, p, c, sl })); } catch (e) {}
    } catch (e) {
      if (cache) return;               // keep showing the saved menu if the network is slow or down
      if ($("grid").querySelector(".skel")) $("grid").innerHTML = "";
      $("status").hidden = false; $("status").textContent = "Could not load items. Please refresh the page.";
    }
  }

  // ---------- feature switches from Admin > Settings > Features ----------
  const F = k => window.feat(S, k);
  function applyFeatures() {
    window.FX.off = !F("effects"); document.documentElement.classList.toggle("no-fx", !F("effects"));
    if (!F("search")) { q = ""; $("search").value = ""; }
    if (!F("favourites")) favOnly = false;
    if (!F("availnow")) nowOnly = false;
    $("search").closest(".searchbox").hidden = !F("search"); $("favFilter").hidden = !F("favourites"); $("nowFilter").hidden = !F("availnow");
    $("favFilter").setAttribute("aria-pressed", String(favOnly)); $("nowFilter").setAttribute("aria-pressed", String(nowOnly));
    $("trackBtn").hidden = !F("tracking");
    if (!F("scheduling")) { when = 0; }
    $("schedBox").hidden = !F("scheduling");
    renderQuickNotes();
    if (!F("coupons") && coupon) { coupon = null; }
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
    if (!F("menu_times")) return { ok: true };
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

  function renderHero() {
    const n = tnow || window.Avail.now(S.timezone), h = Math.floor(n.minutes / 60), open = isOpen();
    $("greet").textContent = (h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : h < 21 ? "Good evening" : "Good night") + (room ? " · Room " + room : "");
    $("openPill").className = "statuspill " + (open ? "on" : "off");
    $("openText").textContent = open ? (S.hours_enabled ? "Open until " + window.Avail.fmt(S.close_time) : "Open now") : "Closed right now";
    const e = $("etaPill"), m = Number(S.eta_minutes) || 0;
    e.hidden = !(F("eta") && open && m); e.textContent = `About ${m} min to your door`;
  }

  function renderQuickNotes() {
    const list = F("quick_notes") ? String(S.quick_notes || "").split(",").map(x => x.trim()).filter(Boolean).slice(0, 8) : [];
    $("qnChips").hidden = !list.length;
    $("qnChips").innerHTML = list.map(x => `<button type="button" data-qn="${esc(x)}">${esc(x)}</button>`).join("");
  }

  function applySettings() {
    window.SHOP = S; applyFeatures(); document.dispatchEvent(new Event("shop-settings"));
    window.applyTheme(S.theme, S.accent);
    document.title = S.store_name;
    $("storeName").textContent = S.store_name;
    $("tagline").textContent = S.tagline;
    $("footCopy").textContent = `© ${new Date().getFullYear()} ${S.hotel_name}` + (S.phone ? ` · ${S.phone}` : "");
    const a = $("announce");
    const msg = !isOpen() ? closedText() : S.announcement;
    a.hidden = !msg; a.textContent = msg || "";
    const sb = $("season"), on = F("seasonal_banner") && window.bannerActive(S);
    sb.hidden = !on; sb.textContent = on ? S.banner_text : "";
    renderHero();
    $("roomChip").hidden = !room; $("roomChip").textContent = room ? "Room " + room : "";
  }

  // ---------- grid ----------
  function renderCats() {
    $("cats").hidden = cats.length < 2;
    $("cats").innerHTML = `<i class="slider"></i>` + ["All", ...cats].map(n => `<button data-cat="${esc(n)}" aria-pressed="${n === cat}">${esc(n)}</button>`).join("");
    placeSlider();
  }
  function placeSlider() {
    const b = $("cats").querySelector('[aria-pressed="true"]'), s = $("cats").querySelector(".slider");
    if (!b || !s) return;
    s.style.width = b.offsetWidth + "px"; s.style.transform = `translateX(${b.offsetLeft}px)`;
    const box = $("cats"); box.scrollTo({ left: Math.max(0, b.offsetLeft - 24), behavior: window.FX && window.FX.off ? "auto" : "smooth" });
  }
  window.addEventListener("resize", placeSlider);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeSlider);

  const stepper = (p, q) => `<div class="step"><button data-id="${p.id}" data-d="-1" aria-label="Remove one ${esc(p.name)}">&minus;</button><span>${q}</span><button data-id="${p.id}" data-d="1" aria-label="Add one ${esc(p.name)}">+</button></div>`;
  function control(p) {
    const q = cart[p.id] || 0;
    if (p.stock < 1) return `<button class="add" disabled>Sold out</button>`;
    if (!isOpen()) return `<button class="add" disabled>Closed</button>`;
    if (!avail(p).ok) return `<button class="add" disabled>Not now</button>`;
    return q ? stepper(p, q) : `<button class="add" data-id="${p.id}" data-d="1">Add</button>`;
  }

  function cardHTML(p, i) {
    const av = avail(p), sold = p.stock < 1 || !av.ok;
    const hint = F("menu_times") ? slotHint(p) : "";
    const hot = F("featured") && p.featured;
    const tag = p.stock < 1 ? `<span class="tag">Sold out</span>` : !av.ok ? `<span class="tag">${esc(av.why)}</span>` : p.stock <= 5 ? `<span class="tag low">Only ${p.stock} left</span>` : hot ? `<span class="tag hot">★ Popular</span>` : "";
    const img = p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy" decoding="async" width="320" height="320">` : `<span class="ph">${esc(p.name[0])}</span>`;
    return `<article class="card glass fx-spot fx-tilt${sold ? " sold" : ""}" style="--i:${Math.min(i, 12)}">
      ${F("favourites") ? `<button class="heart${favs.has(p.id) ? " on" : ""}" data-fav="${p.id}" aria-label="${favs.has(p.id) ? "Remove from" : "Add to"} favourites: ${esc(p.name)}" aria-pressed="${favs.has(p.id)}">♥</button>` : ""}
      <button class="photo" data-open="${p.id}" aria-label="Details for ${esc(p.name)}">${img}${tag}</button>
      <div class="body">
        <button class="ttl" data-open="${p.id}">${esc(p.name)}</button>
        ${p.unit ? `<div class="unit">${esc(p.unit)}</div>` : ""}
        ${hint ? `<div class="unit slot">${esc(hint)}</div>` : ""}
        <p class="desc">${esc(p.description)}</p>
        <button class="det" data-open="${p.id}">Product details ›</button>
        <div class="buy"><span class="price">${money(p.price)}</span>${control(p)}</div>
      </div></article>`;
  }

  function renderGrid(animate) {
    const needle = q.trim().toLowerCase();
    const list = products.filter(p => (cat === "All" || p.category === cat) && (!favOnly || favs.has(p.id)) && (!nowOnly || (p.stock > 0 && !p.paused && avail(p).ok)) &&
      (!needle || (p.name + " " + p.category + " " + (p.description || "")).toLowerCase().includes(needle)));
    if (!list.length) {
      $("grid").innerHTML = ""; $("rail").innerHTML = ""; $("railWrap").hidden = true; $("allHead").hidden = true; $("status").hidden = false;
      $("status").textContent = favOnly && !favs.size ? "Tap the heart on an item to save it here." : needle || nowOnly || favOnly ? "Nothing matches. Try another search or filter." : "No items here yet.";
      return;
    }
    $("status").hidden = true;
    const plain = cat === "All" && !needle && !favOnly && !nowOnly;
    const hot = F("featured") && plain ? list.filter(p => p.featured && p.stock > 0) : [];
    const rest = hot.length ? list.filter(p => !hot.includes(p)) : list;
    $("railWrap").hidden = !hot.length; $("allHead").hidden = !hot.length || !rest.length;
    $("rail").classList.toggle("enter", !!animate);
    $("rail").innerHTML = hot.map(cardHTML).join("");
    $("grid").classList.toggle("enter", !!animate);
    $("grid").innerHTML = rest.map(cardHTML).join("");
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
    if (coupon) { clearTimeout(couponTimer); couponTimer = setTimeout(() => checkCoupon(coupon.code, true), 350); }
  }

  // ---------- offer codes ----------
  const payable = () => Math.max(1, total() - (coupon ? coupon.discount : 0));
  async function checkCoupon(code, quiet) {
    const msg = $("couponMsg");
    if (!count()) { coupon = null; renderCart(); return; }
    try {
      const r = await fetch("/api/coupon", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, subtotal: total() }) });
      const d = await r.json();
      if (d.ok) { coupon = { code: d.code, discount: d.discount, label: d.label }; if (!quiet) { window.FX.toast(`${d.label} applied`, "ok"); window.FX.buzz(20); } }
      else { coupon = null; if (!quiet || msg) { msg.textContent = d.error || "That code did not work."; msg.className = "couponmsg bad"; msg.hidden = false; } }
    } catch (e) { coupon = null; msg.textContent = "Could not check the code. Try again."; msg.className = "couponmsg bad"; msg.hidden = false; }
    renderCart();
  }
  $("couponGo").onclick = () => { const v = $("fCoupon").value.trim(); if (v) { $("couponMsg").hidden = true; checkCoupon(v); } };
  $("fCoupon").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("couponGo").click(); } });

  function renderCart() {
    const c = count(), t = total(), min = Number(S.min_order) || 0;
    $("cartCount").hidden = !c; $("cartCount").textContent = c;
    if (c !== lastCount) { $("cartCount").classList.remove("bump"); void $("cartCount").offsetWidth; if (c) $("cartCount").classList.add("bump"); lastCount = c; }
    $("bar").hidden = !c;
    $("barBadge").textContent = c; $("barCount").textContent = "View cart";
    if (c !== lastBar) { $("barBadge").classList.remove("bump"); void $("barBadge").offsetWidth; $("barBadge").classList.add("bump"); lastBar = c; }
    renderExtras(c);
    $("barTotal").textContent = money(t);
    const pay = payable();
    $("sumTotal").textContent = money(c ? pay : 0);
    $("sumSubRow").hidden = !(c && coupon); $("sumSub").textContent = money(t);
    $("sumDiscRow").hidden = !(c && coupon); if (coupon) { $("sumDiscLabel").textContent = `Offer ${coupon.code} (${coupon.label})`; $("sumDisc").textContent = "− " + money(coupon.discount); }
    if (coupon) { $("couponMsg").className = "couponmsg ok"; $("couponMsg").textContent = `${coupon.code}: you save ${money(coupon.discount)}`; $("couponMsg").hidden = false; $("fCoupon").value = coupon.code; }
    $("couponBox").hidden = !c || !F("coupons");
    $("barTotal").textContent = money(c ? pay : 0);
    $("payBtn").textContent = c ? `Pay ${money(pay)}` : "Pay now";
    $("lines").innerHTML = c ? lines().map(({ p, q }) => `
      <div class="line"><div class="t">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : esc(p.name[0])}</div>
      <div class="n"><b>${esc(p.name)}</b><small>${money(p.price)} each</small></div>
      ${stepper(p, q)}<div class="amt">${money(p.price * q)}</div></div>`).join("") : `<p class="empty-cart">Your cart is empty.</p>`;
    if (min && c && t < min) { showErr(`Minimum order is ${money(min)}.`); } else if ($("err").dataset.min) { showErr(""); }
    renderRoom();
  }

  // "Add a little extra": a few quick suggestions that are not in the cart yet
  function renderExtras(c) {
    const box = $("extras");
    const pick = !c || !F("upsell") ? [] : products.filter(p => p.stock > 0 && !p.paused && !cart[p.id] && avail(p).ok)
      .sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || a.price - b.price).slice(0, 4);
    box.hidden = !pick.length || !isOpen();
    $("xrow").innerHTML = pick.map(p => `<button type="button" class="xitem" data-id="${p.id}" data-d="1" aria-label="Add ${esc(p.name)}">
      <span class="xi">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : esc(p.name[0])}</span><span class="xt"><b>${esc(p.name)}</b><small>${money(p.price)}</small></span><i>+</i></button>`).join("");
  }

  // delivery time: "when" is 0 (now), a number of minutes, or "custom" (a clock time)
  function whenMins() {
    if (when === "custom") {
      const v = $("schedTime").value; if (!v) return 0;
      const [h, m] = v.split(":").map(Number), d = new Date(), cur = d.getHours() * 60 + d.getMinutes();
      let diff = h * 60 + m - cur; if (diff < 0) diff += 1440; return diff;
    }
    return Number(when) || 0;
  }
  function renderSched() {
    $("schedChips").querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.w === String(when))));
    $("schedTime").hidden = when !== "custom";
    const m = whenMins(), n = $("schedNote");
    if (!when || !F("scheduling")) { n.hidden = true; return; }
    if (when === "custom" && !$("schedTime").value) { n.hidden = false; n.className = "schednote"; n.textContent = "Choose a time above."; return; }
    const t = new Date(Date.now() + m * 60000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    n.hidden = false; n.className = "schednote" + (m < 20 || m > 720 ? " bad" : "");
    n.textContent = m < 20 ? "Please pick a time at least 20 minutes from now." : m > 720 ? "Please pick a time within the next 12 hours." : `We will bring it around ${t}.`;
  }
  $("schedTime").addEventListener("input", renderSched);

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

  const openCart = () => { window.loadScript(window.LIBS.razorpay).catch(() => {}); $("viewCart").hidden = false; $("viewDone").hidden = true; renderCart(); openModal("cartBg"); };
  $("openCart").onclick = openCart; $("barBtn").onclick = openCart;
  $("doneBtn").onclick = () => { closeModals(); load(); };
  $("dlReceipt").onclick = () => lastReceipt && window.downloadReceiptPdf(lastReceipt, S);
  $("printReceipt").onclick = () => lastReceipt && window.printReceipt(lastReceipt, S);

  // ---------- clicks ----------
  document.addEventListener("click", e => {
    const hb = e.target.closest("button[data-fav]");
    if (hb) {
      const id = hb.dataset.fav; if (favs.has(id)) favs.delete(id); else { favs.add(id); window.FX.buzz(15); }
      saveFavs(); hb.classList.toggle("on", favs.has(id)); hb.setAttribute("aria-pressed", String(favs.has(id)));
      if (favOnly) renderGrid(); return;
    }
    const b = e.target.closest("button[data-id]");
    if (b) {
      const d = +b.dataset.d, p0 = products.find(x => x.id === b.dataset.id);
      if (d > 0 && p0 && isOpen() && avail(p0).ok && p0.stock > (cart[p0.id] || 0)) { window.FX.flyTo(b, $("openCart"), "+1"); window.FX.buzz(10); }
      change(b.dataset.id, d); return;
    }
    const o = e.target.closest("[data-open]"); if (o) { openProduct(o.dataset.open); return; }
    const pill = e.target.closest("#cats button"); if (pill) { cat = pill.dataset.cat; $("cats").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === pill))); placeSlider(); renderGrid(true); return; }
    const qn = e.target.closest("button[data-qn]");
    if (qn) { const t = $("fNote"), cur = t.value.trim().replace(/[,.\s]+$/, ""); if (!cur.toLowerCase().includes(qn.dataset.qn.toLowerCase())) t.value = (cur ? cur + ", " : "") + qn.dataset.qn; t.value = t.value.slice(0, 200); window.FX.buzz(8); return; }
    const sc = e.target.closest("#schedChips button");
    if (sc) { when = sc.dataset.w === "custom" ? "custom" : Number(sc.dataset.w); renderSched(); return; }
    const pol = e.target.closest("a[data-policy]"); if (pol) { e.preventDefault(); openPolicy(pol.dataset.policy); }
  });

  // ---------- search and quick filters ----------
  let searchTimer = null;
  $("search").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { q = $("search").value; renderGrid(true); }, 140); });
  for (const [id, set] of [["favFilter", v => { favOnly = v; }], ["nowFilter", v => { nowOnly = v; }]]) {
    $(id).onclick = () => { const on = $(id).getAttribute("aria-pressed") !== "true"; $(id).setAttribute("aria-pressed", String(on)); set(on); renderGrid(true); };
  }

  // ---------- my orders on this phone: tracking pill and order again ----------
  const MY = "myorders";
  const myOrders = () => { try { return JSON.parse(localStorage.getItem(MY) || "[]"); } catch (e) { return []; } };
  function rememberOrder(o) { try { localStorage.setItem(MY, JSON.stringify([o, ...myOrders()].slice(0, 5))); } catch (e) {} }
  async function refreshTrackPill() {
    const mine = myOrders().filter(o => Date.now() - o.t < 12 * 3600 * 1000);
    if (!mine.length || !F("tracking")) { $("trackPill").hidden = true; return; }
    try {
      const r = await fetch("/api/track?o=" + encodeURIComponent(mine[0].o), { cache: "no-store" });
      if (!r.ok) throw 0; const od = (await r.json()).order;
      const st = od.status === "delivered" ? "delivered" : od.status === "cancelled" ? "cancelled" : od.stage;
      const words = { received: "received", preparing: "being prepared", on_the_way: "on its way", delivered: "delivered", cancelled: "cancelled" };
      $("trackPill").href = "/track.html?o=" + encodeURIComponent(mine[0].o);
      $("trackText").textContent = `Order #${od.order_no} is ${words[st]}`;
      $("trackPill").classList.toggle("live", st === "received" || st === "preparing" || st === "on_the_way");
      $("trackPill").hidden = false;
    } catch (e) { $("trackPill").hidden = true; }
  }
  function refreshReorder() {
    let last = null; try { last = JSON.parse(localStorage.getItem("lastItems") || "null"); } catch (e) {}
    const ok = last && last.filter(i => { const p = products.find(x => x.id === i.id); return p && p.stock > 0 && !p.paused && avail(p).ok; });
    $("reorder").hidden = !F("reorder") || !(ok && ok.length) || count() > 0;
    if (ok && ok.length) $("reorderText").textContent = ok.map(i => `${i.q} × ${products.find(x => x.id === i.id).name}`).join(", ");
  }
  $("reorder").onclick = () => {
    let last = []; try { last = JSON.parse(localStorage.getItem("lastItems") || "[]"); } catch (e) {}
    for (const i of last) { const p = products.find(x => x.id === i.id); if (p && p.stock > 0 && avail(p).ok) cart[i.id] = Math.min(i.q, p.stock, 20); }
    saveCart(); renderGrid(); renderCart(); refreshReorder(); window.FX.toast("Your items are in the cart", "ok"); openCart();
  };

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
    const sched = F("scheduling") && when !== 0, wm = sched ? whenMins() : 0;
    if (sched && (wm < 20 || wm > 720)) return showErr("Please pick a delivery time between 20 minutes and 12 hours from now.");
    tick(); if (!sched && !isOpen()) return showErr(closedText());
    if (!sched) for (const l of lines()) if (!avail(l.p).ok) return showErr(`"${l.p.name}" is not available right now (${avail(l.p).why}). Please remove it.`);
    const min = Number(S.min_order) || 0;
    if (min && total() < min) return showErr(`Minimum order is ${money(min)}.`);
    const customer = { name: $("fName").value, room: roomLocked ? room : $("fRoom").value, phone: $("fPhone").value, note: $("fNote").value };
    if (!customer.room.trim()) return showErr("Please enter your room number.");
    const digits = customer.phone.replace(/\D/g, "");
    if (digits && digits.length < 10) return showErr("That mobile number looks too short. Leave it empty or check it.");

    payBusy();
    try {
      const res = await fetch("/api/checkout", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: lines().map(l => ({ id: l.p.id, qty: l.q })), customer, coupon: coupon ? coupon.code : undefined, when: sched ? wm : undefined }),
      });
      const data = await res.json();
      if (!res.ok) { showErr(data.error || "Could not start payment."); payIdle(); load(); return; }

      const opts = {
        key: data.key_id, amount: data.amount, currency: "INR", order_id: data.razorpay_order_id,
        name: S.hotel_name, description: "Order #" + data.order_no,
        prefill: digits ? { name: customer.name, contact: customer.phone } : { name: customer.name },
        theme: { color: (getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || S.accent || "#0071e3") },
        handler: async resp => {
          { const pb = $("payBtn"); pb.textContent = "Paid ✓"; pb.classList.add("ok"); }
          let ok = false, serverOrder = null;
          const snapshot = {
            order_no: data.order_no, status: "paid", total: data.amount / 100, discount: coupon ? coupon.discount : 0, coupon: coupon ? coupon.code : null, room: customer.room.trim(),
            customer_name: customer.name.trim() || "Guest", phone: customer.phone, paid_at: new Date().toISOString(),
            razorpay_payment_id: resp.razorpay_payment_id, items: lines().map(l => ({ name: l.p.name, price: l.p.price, qty: l.q })),
          };
          try {
            const v = await fetch("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(resp) });
            ok = v.ok; if (ok) serverOrder = (await v.json()).order;
          } catch (err) {}
          lastReceipt = serverOrder && serverOrder.order_items ? { ...serverOrder, items: serverOrder.order_items, razorpay_payment_id: serverOrder.razorpay_payment_id || resp.razorpay_payment_id } : snapshot;
          $("receiptBox").innerHTML = window.receiptHTML(lastReceipt, S);
          try { localStorage.setItem("lastItems", JSON.stringify(lines().map(l => ({ id: l.p.id, q: l.q })))); } catch (e) {}
          rememberOrder({ o: data.razorpay_order_id, no: data.order_no, t: Date.now() });
          $("trackBtn").href = "/track.html?o=" + encodeURIComponent(data.razorpay_order_id);
          cart = {}; when = 0; renderSched(); $("fNote").value = ""; coupon = null; $("fCoupon").value = ""; $("couponMsg").hidden = true; saveCart(); renderCart();
          $("viewCart").hidden = true; $("viewDone").hidden = false;
          window.FX.confetti(); window.FX.buzz(60); refreshTrackPill();
          const who = customer.name.trim() ? `Thank you, ${customer.name.trim()}. ` : "Thank you. ";
          $("doneText").textContent = `${who}Order #${data.order_no} is paid and the hotel has been told. Keep your receipt below. ` +
            (ok ? (sched ? `It will be brought to Room ${customer.room.trim()} around ${new Date(Date.now() + wm * 60000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : `It will be brought to Room ${customer.room.trim()} ${F("eta") && Number(S.eta_minutes) ? "in about " + Number(S.eta_minutes) + " minutes" : "soon"}.`) : "Confirmation may take a minute. Please keep this number.");
          payIdle();
        },
        modal: { ondismiss: () => { payIdle(); } },
      };
      await window.loadScript(window.LIBS.razorpay);
      const rzp = new Razorpay(opts);
      rzp.on("payment.failed", r => { showErr((r.error && r.error.description) || "Payment failed. Please try again."); payIdle(); });
      rzp.open();
    } catch (err) {
      showErr("Network problem. Please try again."); payIdle();
    }
  });

  function payBusy() { const b = $("payBtn"); b.disabled = true; b.textContent = "Processing"; }
  function payIdle() { const b = $("payBtn"); b.disabled = false; b.classList.remove("ok"); renderCart(); }
  $("grid").innerHTML = [0, 1, 2, 3, 4, 5].map(i => `<div class="card glass skel" style="--i:${i}"><div class="photo"></div><div class="sk"></div><div class="sk w"></div></div>`).join("");
  $("status").hidden = true;
  // keep opening hours and meal times fresh while the page stays open
  setInterval(() => {
    if (document.hidden || !S.hotel_name) return;
    tick(); applySettings(); renderGrid(); renderCart(); if (openPid) renderProduct();
  }, 60000);
  renderRoom(); renderCart();
  load().then(() => { refreshReorder(); refreshTrackPill(); });
  setInterval(() => { if (!document.hidden && F("live_bar")) refreshTrackPill(); }, 30000);
  setInterval(() => { if (!document.hidden) refreshTrackPill(); }, 20000);
})();
