(() => {
  const C = window.APP_CONFIG, esc = window.esc;
  const $ = id => document.getElementById(id);
  const money = n => C.CURRENCY + Number(n).toLocaleString("en-IN");
  const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
  const DAY = 86400000;
  async function busy(btn, fn) {
    btn.classList.add("busy"); btn.disabled = true;
    try { return await fn(); } finally { btn.classList.remove("busy"); btn.disabled = false; }
  }
  const show = (el, msg) => { el.textContent = msg; el.hidden = !msg; };
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const parseDay = v => (v ? new Date(v + "T00:00:00") : null);
  const ITEMS_SELECT = "*, order_items(name,price,qty,category,product_id)";

  let ACC = { role: "owner", perms: [] }, slots = [], rooms = [], VISIBLE = [];
  const can = p => ACC.role === "owner" || ACC.perms.includes(p);
  let products = [], cats = [], S = {}, editing = null, newPhotoBlob = null, timer = null;
  let orders = [], oStatus = "paid", sel = new Set(), seenPaid = null, openId = null, selecting = false;
  const OV = { metric: "revenue", key: "", all: [], type: "bars", cmp: false, ctx: null, sheet: null };

  async function fetchPaged(build) {
    let all = [], i = 0;
    for (;;) {
      const { data, error } = await build().range(i, i + 999);
      if (error) throw error;
      all = all.concat(data || []);
      if (!data || data.length < 1000 || all.length >= 5000) break;
      i += 1000;
    }
    return all;
  }

  // ---------- date ranges ----------
  function rangeFor(kind, fromEl, toEl) {
    const t0 = startOfDay(new Date()), tomorrow = new Date(t0.getTime() + DAY), y = t0.getFullYear(), m = t0.getMonth();
    switch (kind) {
      case "today": return { from: t0, to: tomorrow, label: "Today" };
      case "yesterday": return { from: new Date(t0.getTime() - DAY), to: t0, label: "Yesterday" };
      case "7": return { from: new Date(t0.getTime() - 6 * DAY), to: tomorrow, label: "Last 7 days" };
      case "30": return { from: new Date(t0.getTime() - 29 * DAY), to: tomorrow, label: "Last 30 days" };
      case "90": return { from: new Date(t0.getTime() - 89 * DAY), to: tomorrow, label: "Last 90 days" };
      case "month": return { from: new Date(y, m, 1), to: tomorrow, label: "This month" };
      case "lastmonth": return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1), label: "Last month" };
      case "all": return { from: null, to: null, label: "All time" };
      default: {
        const f = parseDay(fromEl.value), t = parseDay(toEl.value);
        if (!f || !t || t < f) return null;
        return { from: f, to: new Date(t.getTime() + DAY), label: `${f.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} to ${t.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` };
      }
    }
  }
  function prepCustom(selId, a, b, wrapA, wrapB) {
    const on = $(selId).value === "custom";
    $(wrapA).hidden = !on; $(wrapB).hidden = !on;
    if (on && !$(a).value) { $(a).value = ymd(new Date(Date.now() - 6 * DAY)); $(b).value = ymd(new Date()); }
  }

  // ---------- auth ----------
  async function boot() {
    const { data } = await sb.auth.getSession();
    if (data.session) enter(); else { $("loginView").hidden = false; $("appView").hidden = true; }
  }
  async function enter() {
    const acc = await sb.rpc("my_access");
    if (acc.error || !acc.data) {
      await sb.auth.signOut(); $("appView").hidden = true; $("loginView").hidden = false;
      return show($("lErr"), acc.error ? "Could not check your access. Did you run supabase/upgrade-004.sql?" : "This account has no admin access. Ask the owner to add you.");
    }
    ACC = acc.data;
    $("loginView").hidden = true; $("appView").hidden = false;
    $("qrBase").value = location.origin;
    try { $("soundOn").checked = localStorage.getItem("sound") === "1"; } catch (e) {}
    applyAccess();
    const seeOrders = can("orders") || can("revenue");
    // everything the first screen needs is fetched at the same time (settings first in the list so switches apply early)
    await Promise.all([loadSettings(), loadSlots(), loadCats(), loadProducts(), can("rooms") ? loadRooms() : 0, can("products") ? loadCoupons() : 0, seeOrders ? loadOrders() : 0, seeOrders ? pollNew(true) : 0]);
    fillOvCats();
    if (can("revenue")) renderOverview(true);
    if (VISIBLE.length) goTab(VISIBLE[0]);
    clearInterval(timer); if (can("orders")) timer = setInterval(pollNew, 30000);
  }
  function applyAccess() {
    const vis = { overview: can("revenue"), orders: can("orders"), products: can("products") || can("stock"), categories: can("products"), offers: can("products") && F("coupons"), rooms: can("rooms"), settings: can("settings") };
    VISIBLE = TABS.filter(t => vis[t]);
    document.querySelectorAll("#tabs button").forEach(b => { b.hidden = !vis[b.dataset.tab]; });
    $("navStaff").hidden = ACC.role !== "owner"; $("boardOpen").hidden = !(can("orders") && F("live_board"));
    $("addProduct").hidden = !can("products"); $("selMode").hidden = !can("delete");
    const shownTab = TABS.find(t => !$("tab-" + t).hidden);
    if (VISIBLE.length && shownTab && !VISIBLE.includes(shownTab)) goTab(VISIBLE[0]);
    if (!VISIBLE.length) { TABS.forEach(t => $("tab-" + t).hidden = true); $("tab-overview").hidden = false; $("tab-overview").innerHTML = `<div class="glass pad denied"><h3>No access yet</h3><p class="muted">Your account is on, but the owner has not given you any permissions. Ask them to open Settings > Staff.</p></div>`; }
  }
  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("lErr"), "");
    const { error } = await sb.auth.signInWithPassword({ email: $("lEmail").value.trim(), password: $("lPass").value });
    if (error) return show($("lErr"), "Wrong email or password.");
    enter();
  });
  $("logout").onclick = async () => { await sb.auth.signOut(); clearInterval(timer); location.reload(); };

  // ---------- tabs ----------
  const TABS = ["overview", "orders", "products", "categories", "offers", "rooms", "settings"];
  function goTab(name) {
    if (VISIBLE.length && !VISIBLE.includes(name)) return;
    document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
    TABS.forEach(t => $("tab-" + t).hidden = t !== name);
    const on = document.querySelector(`#tabs button[data-tab="${name}"]`); if (on && on.scrollIntoView) on.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    if (name === "overview") renderOverview();
  }
  $("tabs").addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (b) goTab(b.dataset.tab); });
  document.addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (g) goTab(g.dataset.go); });

  // ---------- settings ----------
  // ---------- feature switches ----------
  const FEATURES = [
    ["languages", "Language button (shop)", "Guests can read the shop in Telugu, Tamil, Hindi or English using the globe button."],
    ["item_lang", "Translate item names", "Item names, descriptions and categories also show in the guest's language. Common names are translated for you. You can type your own under Products > Translations."],
    ["sheet_drag", "Drag-down sheets (shop)", "On phones, the product and cart sheets slide up from the bottom and can be dragged down to close."],
    ["cart_swipe", "Swipe to remove from cart (shop)", "Guests swipe a cart line left to remove it."],
    ["photo_zoom", "Photo zoom (shop)", "Guests tap a product photo to zoom, pinch and drag."],
    ["hero_art", "Time-of-day picture (shop)", "A small sun or moon in the shop header that changes through the day."],
    ["live_bar", "Floating live-order bar (shop)", "After paying, a bar stays at the bottom of the shop showing the order status."],
    ["cmdk", "Search and jump bar (admin)", "Press / or tap the search icon to jump to any order, product, room or action."],
    ["pull_refresh", "Pull to refresh orders (admin)", "On phones, pull the Orders tab down to refresh."],
    ["board_drag", "Drag cards on the live board (admin)", "Drag an order card to another column to change its stage."],
    ["undo_delete", "Undo after deleting orders (admin)", "Deleting selected orders waits 6 seconds so you can undo."],
    ["seasonal_banner", "Seasonal banner", "Shows your festival or offer message at the top of the shop between the dates you choose."],
    ["swipe", "Swipe on order cards", "Swipe right to move an order to its next step, swipe left to open details."],
    ["tracking", "Order tracking", "Guests see Received, Preparing, On the way, Delivered on their phone."],
    ["ratings", "Guest ratings", "Guests can rate an order after it is delivered."],
    ["coupons", "Offer codes and discounts", "Guests can enter a code in the cart. The Offers tab appears here."],
    ["menu_times", "Menu times (breakfast, lunch...)", "Items can be limited to certain hours of the day."],
    ["search", "Search box", "Guests can search the menu."],
    ["favourites", "Favourites", "A heart on every item and a Favourites filter."],
    ["availnow", "Available now filter", "A one-tap filter that hides items that cannot be ordered right now."],
    ["reorder", "Order again", "A one-tap button to repeat the last order on that phone."],
    ["scheduling", "Scheduled delivery", "Guests can choose a delivery time (in 30 min, in 1 hour, or a clock time) instead of right now."],
    ["featured", "Popular items row", "Items you star in Products appear in a Popular row at the top of the shop."],
    ["upsell", "Add a little extra", "Suggests a few more items inside the cart."],
    ["quick_notes", "Quick note buttons", "One-tap notes like No ice or Leave at the door."],
    ["eta", "Delivery time estimate", "Shows About 15 min to your door on the shop. Set the minutes in General."],
    ["refunds", "Cancel and refund button", "Refunds the guest on Razorpay from the order screen. Needs the cancel right."],
    ["live_board", "Live board", "The full-screen kitchen view for staff."],
    ["effects", "Animations and effects", "Confetti, card glow and tilt, flying add-to-cart, button shine."],
  ];
  $("featList").innerHTML = FEATURES.map(([k, n, d]) => `<label class="feat-row"><span><b>${n}</b><small>${d}</small></span><input type="checkbox" class="switch" data-feat="${k}"></label>`).join("");
  const F = k => window.feat(S, k);
  function applyFeatures() {
    document.body.classList.toggle("no-menutimes", !F("menu_times"));
    document.documentElement.classList.toggle("no-fx", !F("effects")); window.FX.off = !F("effects");
    if (ACC && VISIBLE) applyAccess();
  }

  async function loadSettings() {
    S = await window.loadSettings();
    $("adminName").textContent = S.store_name + " admin";
    $("sHotel").value = S.hotel_name; $("sPhone").value = S.phone; $("sEmail").value = S.email; $("sAddress").value = S.address;
    $("sHours").value = S.support_hours; $("sGstin").value = S.gstin || ""; $("sStore").value = S.store_name; $("sTagline").value = S.tagline;
    $("sAnnounce").value = S.announcement; $("sMin").value = S.min_order || 0; $("sAccent").value = S.accent || "#0071e3";
    $("sOpen").checked = S.accepting_orders !== false;
    $("hOn").checked = !!S.hours_enabled; $("hOpen").value = String(S.open_time || "07:00").slice(0, 5); $("hClose").value = String(S.close_time || "23:00").slice(0, 5);
    $("hTz").value = S.timezone || "Asia/Kolkata"; $("hMsg").value = S.closed_message || ""; setDays($("hDays"), S.open_days || "0123456");
    $("aLowOn").checked = S.low_stock_alert !== false; $("aLowLevel").value = S.low_stock_level ?? 5;
    $("sEta").value = S.eta_minutes ?? 15; $("sQuick").value = S.quick_notes ?? "No ice,Leave at the door,Knock softly";
    $("aSumOn").checked = !!S.summary_enabled; $("aSumHour").value = String(S.summary_hour ?? 22);
    $("rRestrict").checked = !!S.restrict_rooms;
    document.querySelectorAll("[data-feat]").forEach(i => { i.checked = F(i.dataset.feat); });
    theme = S.theme || "ocean"; drawPresets();
    $("sBanner").value = S.banner_text || ""; $("sBFrom").value = S.banner_from || ""; $("sBTo").value = S.banner_to || ""; bannerState();
    window.applyTheme(theme, S.accent); applyFeatures();
  }
  let theme = "ocean";
  function drawPresets() {
    $("presets").innerHTML = Object.entries(window.THEMES).map(([k, t]) => `<button type="button" class="swatch" data-theme-pick="${k}" aria-pressed="${k === theme}"><i style="background:${t.swatch}"></i>${t.name}</button>`).join("");
  }
  $("presets").addEventListener("click", e => {
    const b = e.target.closest("[data-theme-pick]"); if (!b) return;
    theme = b.dataset.themePick; drawPresets(); window.applyTheme(theme, $("sAccent").value);
  });
  $("sAccent").addEventListener("input", () => { if (theme === "ocean") window.applyTheme("ocean", $("sAccent").value); });
  function bannerState() {
    const on = window.bannerActive({ banner_text: $("sBanner").value, banner_from: $("sBFrom").value, banner_to: $("sBTo").value, timezone: S.timezone });
    $("bState").textContent = $("sBanner").value.trim() ? (on ? "Right now: showing." : "Right now: not showing (outside the dates).") : "";
  }
  ["sBanner", "sBFrom", "sBTo"].forEach(id => $(id).addEventListener("input", bannerState));
  // a required field in a hidden settings section would block saving silently: jump to General
  $("setForm").addEventListener("invalid", () => { if (typeof showSec === "function") showSec("general"); }, true);
  $("setForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("sErr"), ""); $("sOk").hidden = true; $("sSave").disabled = true;
    const row = {
      id: 1, hotel_name: $("sHotel").value.trim(), phone: $("sPhone").value.trim(), email: $("sEmail").value.trim(), address: $("sAddress").value.trim(),
      support_hours: $("sHours").value.trim(), gstin: $("sGstin").value.trim().toUpperCase(), store_name: $("sStore").value.trim(), tagline: $("sTagline").value.trim(),
      announcement: $("sAnnounce").value.trim(), min_order: Math.max(0, Math.round(Number($("sMin").value) || 0)),
      accent: $("sAccent").value, theme, banner_text: $("sBanner").value.trim().slice(0, 140),
      banner_from: $("sBFrom").value || null, banner_to: $("sBTo").value || null, accepting_orders: $("sOpen").checked, updated_at: new Date().toISOString(),
      hours_enabled: $("hOn").checked, open_time: $("hOpen").value || "07:00", close_time: $("hClose").value || "23:00", open_days: getDays($("hDays")) || "0123456",
      timezone: $("hTz").value.trim() || "Asia/Kolkata", closed_message: $("hMsg").value.trim(),
      low_stock_alert: $("aLowOn").checked, low_stock_level: Math.max(0, Math.round(Number($("aLowLevel").value) || 0)),
      eta_minutes: Math.min(240, Math.max(1, Math.round(Number($("sEta").value) || 15))), quick_notes: $("sQuick").value.trim().slice(0, 200),
      summary_enabled: $("aSumOn").checked, summary_hour: Number($("aSumHour").value),
      features: Object.fromEntries([...document.querySelectorAll("[data-feat]")].map(i => [i.dataset.feat, i.checked])),
    };
    try { new Intl.DateTimeFormat("en", { timeZone: row.timezone }); } catch (err) { $("sSave").disabled = false; return show($("sErr"), "That time zone is not valid. Try Asia/Kolkata."); }
    const { error } = await sb.from("settings").upsert(row);
    $("sSave").disabled = false;
    if (error) return show($("sErr"), "Could not save: " + error.message + ". Did you run the upgrade SQL files in supabase/?");
    $("sOk").hidden = false; await loadSettings(); if (can("revenue")) renderOverview();
  });

  // ---------- small helpers for day chips ----------
  const DN = window.Avail.DAYS;
  function setDays(el, val) {
    el.innerHTML = DN.map((n, i) => `<button type="button" data-d="${i}" aria-pressed="${String(val).includes(i)}">${n}</button>`).join("");
  }
  const getDays = el => [...el.querySelectorAll("button[aria-pressed=true]")].map(b => b.dataset.d).join("");
  document.addEventListener("click", e => { const b = e.target.closest(".daychips button"); if (b) b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")); });
  const daysText = d => d === "0123456" || !d ? "Every day" : [...d].map(i => DN[i]).join(", ");
  $("aSumHour").innerHTML = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${window.Avail.fmt(pad(h) + ":00")}</option>`).join("");
  async function api(path, body) {
    const call = async token => {
      const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + (token || "") }, body: JSON.stringify(body || {}) });
      const j = await r.json().catch(() => ({}));
      return { r, j };
    };
    let { data } = await sb.auth.getSession(), s = data && data.session;
    // refresh a token that is expired or about to expire (within 60 seconds) before using it
    if (s && s.expires_at && s.expires_at * 1000 - Date.now() < 60000) { const rf = await sb.auth.refreshSession(); if (rf.data && rf.data.session) s = rf.data.session; }
    let { r, j } = await call(s && s.access_token);
    if (r.status === 401) {                       // expired after all: refresh once and retry
      const rf = await sb.auth.refreshSession();
      if (rf.data && rf.data.session) ({ r, j } = await call(rf.data.session.access_token));
    }
    if (!r.ok) throw new Error(j.error || (r.status === 401 ? "Your session has expired. Please sign in again." : "Request failed"));
    return j;
  }

  // ---------- settings sections ----------
  function showSec(name) {
    document.querySelectorAll("#setNav button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sec === name)));
    document.querySelectorAll("#tab-settings [data-sec]").forEach(el => { if (el.tagName !== "BUTTON") el.hidden = el.dataset.sec !== name; });
    $("setForm").hidden = name === "staff"; document.querySelector("[data-sec-save]").hidden = name === "staff";
    if (name === "staff") loadStaff();
  }
  $("setNav").addEventListener("click", e => { const b = e.target.closest("button[data-sec]"); if (b) showSec(b.dataset.sec); });
  $("aSumTest").onclick = e => busy(e.currentTarget, async () => {
    $("aSumMsg").textContent = "";
    try { await api("/api/daily-summary?force=1"); $("aSumMsg").textContent = "Sent. Check your WhatsApp."; }
    catch (err) { $("aSumMsg").textContent = "Could not send: " + err.message; }
  });

  // =====================================================================
  // MENU TIMES (slots)
  // =====================================================================
  let editSlot = null;
  async function loadSlots() {
    const { data, error } = await sb.from("time_slots").select("*").order("sort").order("start_time");
    slots = error ? [] : data; renderSlots(); fillSlotSelects();
  }
  const slotName = id => (slots.find(x => x.id === id) || {}).name || "";
  function renderSlots() {
    const used = id => products.filter(p => p.slot_id === id).length + cats.filter(c => c.slot_id === id).length;
    $("slotList").innerHTML = slots.map(x => `
      <div class="slotrow${x.active ? "" : " off"}" data-slot="${x.id}">
        <div class="info"><b>${esc(x.name)}</b><small>${window.Avail.range(x.start_time, x.end_time)} · ${esc(daysText(x.days))}${x.active ? "" : " · off"}</small></div>
        <span class="muted small">${used(x.id)} used</span>
        <button class="btn small" data-edit>Edit</button>
      </div>`).join("") || `<p class="muted">No menu times yet. Add one, for example Breakfast.</p>`;
  }
  function fillSlotSelects() {
    const opt = cur => `<option value="">All day</option>` + slots.map(x => `<option value="${x.id}"${x.id === cur ? " selected" : ""}>${esc(x.name)} (${window.Avail.range(x.start_time, x.end_time)})</option>`).join("");
    $("pSlot").innerHTML = opt(editing && editing.slot_id);
    document.querySelectorAll("select[data-catslot]").forEach(sel => { sel.innerHTML = opt(sel.dataset.catslot); });
  }
  function openSlot(x) {
    editSlot = x || null; show($("slErr"), "");
    $("slTitle").textContent = x ? "Edit menu time" : "Add a menu time";
    $("slName").value = x ? x.name : ""; $("slFrom").value = x ? String(x.start_time).slice(0, 5) : "06:30"; $("slTo").value = x ? String(x.end_time).slice(0, 5) : "11:00";
    setDays($("slDays"), x ? x.days : "0123456"); $("slActive").checked = x ? x.active : true; $("slDelete").hidden = !x;
    openModal("slotBg");
  }
  $("slotAdd").onclick = () => openSlot(null);
  $("slotList").addEventListener("click", e => { const r = e.target.closest("[data-slot]"); if (r && e.target.closest("[data-edit]")) openSlot(slots.find(x => x.id === r.dataset.slot)); });
  $("slotForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("slErr"), "");
    const row = { name: $("slName").value.trim(), start_time: $("slFrom").value, end_time: $("slTo").value, days: getDays($("slDays")), active: $("slActive").checked };
    if (!row.name || !row.start_time || !row.end_time) return show($("slErr"), "Fill in the name and both times.");
    if (!row.days) return show($("slErr"), "Pick at least one day.");
    if (!editSlot) row.sort = slots.length ? Math.max(...slots.map(x => x.sort || 0)) + 1 : 1;
    const { error } = editSlot ? await sb.from("time_slots").update(row).eq("id", editSlot.id) : await sb.from("time_slots").insert(row);
    if (error) return show($("slErr"), error.message);
    closeModals(); loadSlots(); loadProducts(); loadCats();
  });
  $("slDelete").onclick = async () => {
    if (!editSlot || !confirm(`Delete "${editSlot.name}"? Items using it become available all day.`)) return;
    const { error } = await sb.from("time_slots").delete().eq("id", editSlot.id);
    if (error) return show($("slErr"), error.message);
    closeModals(); await loadSlots(); loadProducts(); loadCats();
  };

  // =====================================================================
  // STAFF
  // =====================================================================
  const PERM_DEFS = [
    ["orders", "Orders", "See orders, mark them delivered, add notes"], ["cancel", "Cancel orders", "Cancel paid orders and put items back"],
    ["delete", "Delete orders", "Permanently remove order records"], ["stock", "Stock", "Change quantities and pause items"],
    ["products", "Products and menu", "Add, edit and delete products, categories, menu times"], ["revenue", "Sales figures", "See the Overview with sales and charts"],
    ["rooms", "Rooms", "Edit the room list and make QR codes"], ["settings", "Shop settings", "Change hotel details, hours and alerts"],
  ];
  const PRESETS = { delivery: ["orders"], assistant: ["orders", "stock"], manager: ["orders", "cancel", "stock", "products", "revenue", "rooms"] };
  let staff = [], editStaff = null, staffMe = "";
  $("stPerms").innerHTML = PERM_DEFS.map(([k, n, d]) => `<label><input type="checkbox" value="${k}"><span>${n}<small>${d}</small></span></label>`).join("");
  const permBoxes = () => [...$("stPerms").querySelectorAll("input")];
  function syncOwner() { const o = $("stOwner").checked; permBoxes().forEach(b => { if (o) b.checked = true; b.disabled = o; }); }
  $("stOwner").onchange = syncOwner;
  $("stPreset").addEventListener("click", e => { const b = e.target.closest("[data-p]"); if (!b || $("stOwner").checked) return; permBoxes().forEach(x => { x.checked = PRESETS[b.dataset.p].includes(x.value); }); });

  async function loadStaff() {
    try {
      const r = await api("/api/staff", { action: "list" }); staff = r.staff; staffMe = r.me; show($("staffErr"), "");
    } catch (err) { staff = []; show($("staffErr"), "Could not load staff: " + err.message + ". Did you deploy the latest files and run upgrade-004.sql?"); }
    $("staffList").innerHTML = staff.map(m => `
      <div class="staffrow${m.active ? "" : " off"}" data-email="${esc(m.email)}">
        <div class="info"><b>${esc(m.name || m.email)}</b> <span class="pill ${m.role === "owner" ? "paid" : ""}">${m.role === "owner" ? "Owner" : "Staff"}</span>
          <small>${esc(m.email)}${m.active ? "" : " · switched off"}</small>
          <small>${m.role === "owner" ? "Full access" : (m.perms.length ? m.perms.map(k => (PERM_DEFS.find(d => d[0] === k) || [0, k])[1]).join(", ") : "No permissions yet")}</small></div>
        <button class="btn small" data-edit>Edit</button>
      </div>`).join("");
  }
  function openStaff(m) {
    editStaff = m || null; show($("stErr"), "");
    $("stTitle").textContent = m ? "Edit staff" : "Add staff";
    $("stName").value = m ? m.name : ""; $("stEmail").value = m ? m.email : ""; $("stEmail").readOnly = !!m;
    $("stPass").value = ""; $("stPassField").hidden = !!m; $("stPass").required = !m;
    $("stOwner").checked = m ? m.role === "owner" : false; $("stActive").checked = m ? m.active : true;
    permBoxes().forEach(b => { b.disabled = false; b.checked = m ? m.perms.includes(b.value) : false; });
    if (!m) permBoxes().forEach(b => { b.checked = PRESETS.delivery.includes(b.value); });
    syncOwner();
    $("stRemove").hidden = !m || m.email.toLowerCase() === staffMe.toLowerCase(); $("stReset").hidden = !m;
    openModal("staffBg");
  }
  $("staffAdd").onclick = () => openStaff(null);
  $("staffList").addEventListener("click", e => { const r = e.target.closest("[data-email]"); if (r && e.target.closest("[data-edit]")) openStaff(staff.find(x => x.email === r.dataset.email)); });
  $("staffForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("stErr"), "");
    await busy($("stSave"), async () => {
      try {
        await api("/api/staff", { action: "save", email: $("stEmail").value, name: $("stName").value, password: $("stPass").value, role: $("stOwner").checked ? "owner" : "staff",
          perms: permBoxes().filter(b => b.checked).map(b => b.value), active: $("stActive").checked });
        closeModals(); loadStaff();
      } catch (err) { show($("stErr"), err.message); }
    });
  });
  $("stReset").onclick = async () => {
    const pw = prompt("New password for " + editStaff.email + " (at least 8 characters):"); if (!pw) return;
    try { await api("/api/staff", { action: "password", email: editStaff.email, password: pw }); alert("Password changed. Tell " + (editStaff.name || "them") + "."); } catch (err) { show($("stErr"), err.message); }
  };
  $("stRemove").onclick = async () => {
    if (!confirm(`Remove ${editStaff.name || editStaff.email}? Their login is deleted.`)) return;
    try { await api("/api/staff", { action: "remove", email: editStaff.email }); closeModals(); loadStaff(); } catch (err) { show($("stErr"), err.message); }
  };

  // =====================================================================
  // OFFERS (coupons)
  // =====================================================================
  let coupons = [], editCp = null;
  async function loadCoupons() {
    const { data, error } = await sb.from("coupons").select("*").order("created_at", { ascending: false });
    if (error) { show($("cpListErr"), "Could not load offers: " + error.message + ". Did you run supabase/upgrade-005.sql?"); coupons = []; } else { show($("cpListErr"), ""); coupons = data; }
    $("cpList").innerHTML = coupons.map(c => {
      const expired = c.expires_at && new Date(c.expires_at) < new Date(), full = c.uses_limit != null && c.used >= c.uses_limit;
      const state = !c.active ? "off" : expired ? "expired" : full ? "fully used" : "live";
      return `<div class="slotrow${state === "live" ? "" : " off"}" data-code="${esc(c.code)}">
        <div class="info"><b class="codetag">${esc(c.code)}</b> <span class="pill ${state === "live" ? "paid" : ""}">${state}</span>
          <small>${c.kind === "percent" ? c.value + "% off" + (c.max_discount ? " (up to " + money(c.max_discount) + ")" : "") : money(c.value) + " off"}${c.min_order ? " · min " + money(c.min_order) : ""}${c.expires_at ? " · until " + new Date(c.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : ""}</small>
          ${c.note ? `<small>${esc(c.note)}</small>` : ""}</div>
        <span class="muted small">${c.used}${c.uses_limit != null ? " / " + c.uses_limit : ""} used</span>
        <button class="btn small" data-edit>Edit</button></div>`;
    }).join("") || `<p class="muted">No offers yet.</p>`;
  }
  const syncCpKind = () => { const pct = $("cpKind").value === "percent"; $("cpValueLbl").textContent = pct ? "Percent (1 to 90)" : "Rupees off"; $("cpMaxField").hidden = !pct; };
  $("cpKind").onchange = syncCpKind;
  function openCoupon(c) {
    editCp = c || null; show($("cpErr"), ""); $("cpTitle").textContent = c ? "Edit offer" : "Create an offer";
    $("cpCode").value = c ? c.code : ""; $("cpCode").readOnly = !!c; $("cpKind").value = c ? c.kind : "percent"; $("cpValue").value = c ? c.value : 10;
    $("cpMax").value = c && c.max_discount ? c.max_discount : ""; $("cpMin").value = c ? c.min_order : 0; $("cpLimit").value = c && c.uses_limit != null ? c.uses_limit : "";
    $("cpEnds").value = c && c.expires_at ? new Date(c.expires_at).toLocaleDateString("en-CA") : ""; $("cpNote").value = c ? c.note : ""; $("cpActive").checked = c ? c.active : true;
    $("cpDelete").hidden = !c; syncCpKind(); openModal("cpBg");
  }
  $("cpAdd").onclick = () => openCoupon(null);
  $("cpList").addEventListener("click", e => { const r = e.target.closest("[data-code]"); if (r && e.target.closest("[data-edit]")) openCoupon(coupons.find(x => x.code === r.dataset.code)); });
  $("cpForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("cpErr"), "");
    const code = $("cpCode").value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    const kind = $("cpKind").value, value = Math.round(Number($("cpValue").value));
    if (!code) return show($("cpErr"), "Type a code using letters and numbers.");
    if (!(value >= 1) || (kind === "percent" && value > 90)) return show($("cpErr"), kind === "percent" ? "Percent must be between 1 and 90." : "Enter the rupees off.");
    const row = { kind, value, max_discount: kind === "percent" && $("cpMax").value ? Math.round(Number($("cpMax").value)) : null, min_order: Math.max(0, Math.round(Number($("cpMin").value) || 0)),
      uses_limit: $("cpLimit").value ? Math.round(Number($("cpLimit").value)) : null, expires_at: $("cpEnds").value ? new Date($("cpEnds").value + "T23:59:59").toISOString() : null,
      note: $("cpNote").value.trim(), active: $("cpActive").checked };
    await busy($("cpSave"), async () => {
      const { error } = editCp ? await sb.from("coupons").update(row).eq("code", editCp.code) : await sb.from("coupons").insert({ code, ...row });
      if (error) return show($("cpErr"), error.code === "23505" ? "That code already exists." : error.message);
      closeModals(); loadCoupons();
    });
  });
  $("cpDelete").onclick = async () => {
    if (!editCp || !confirm(`Delete ${editCp.code}? Past orders keep their discount.`)) return;
    const { error } = await sb.from("coupons").delete().eq("code", editCp.code); if (error) return show($("cpErr"), error.message);
    closeModals(); loadCoupons();
  };

  // =====================================================================
  // LIVE BOARD (kitchen screen)
  // =====================================================================
  let boardTimer = null, boardIds = null;
  const ago = t => { const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 60000)); return m < 1 ? "just now" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; };
  async function loadBoard() {
    const { data, error } = await sb.from("orders").select(ITEMS_SELECT).eq("status", "paid").order("paid_at", { ascending: true });
    if (error) return;
    const cols = { received: [], preparing: [], on_the_way: [] };
    for (const o of data) (cols[o.stage || "received"] || cols.received).push(o);
    const fresh = boardIds && data.filter(o => !boardIds.has(o.id)); boardIds = new Set(data.map(o => o.id));
    if (fresh && fresh.length) { if ($("boardSound").checked) beep(); window.FX.toast(`${fresh.length} new order${fresh.length > 1 ? "s" : ""}!`, "ok"); }
    for (const k of Object.keys(cols)) {
      const sec = document.querySelector(`#board [data-col="${k}"] .col`), late = o => o.deliver_at ? Date.now() > new Date(o.deliver_at) : (Date.now() - new Date(o.paid_at)) / 60000 > 15;
      sec.innerHTML = cols[k].map(o => `<article class="bcard glass${late(o) && k !== "on_the_way" ? " late" : ""}${fresh && fresh.some(f => f.id === o.id) ? " new" : ""}" data-bid="${o.id}">
        <div class="bhead"><b class="room">Room ${esc(o.room)}</b><span class="muted">#${o.order_no} · ${ago(o.paid_at)}</span></div>
        ${o.deliver_at ? `<div class="due">⏰ Deliver at ${dueAt(o.deliver_at)}</div>` : ""}
        <ul>${(o.order_items || []).map(i => `<li><b>${i.qty}×</b> ${esc(i.name)}</li>`).join("")}</ul>
        ${o.note ? `<p class="bnote">${esc(o.note)}</p>` : ""}${o.admin_note ? `<p class="bnote">${esc(o.admin_note)}</p>` : ""}
        <button class="btn primary wide" data-bstage="${NEXT[k][0]}" data-bid="${o.id}">${NEXT[k][1]}</button></article>`).join("") || `<p class="muted empty">Nothing here</p>`;
    }
    $("bcR").textContent = cols.received.length; $("bcP").textContent = cols.preparing.length; $("bcW").textContent = cols.on_the_way.length;
    $("boardClock").textContent = new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  }
  $("boardOpen").onclick = () => {
    $("board").hidden = false; document.documentElement.classList.add("lock"); boardIds = null; loadBoard();
    clearInterval(boardTimer); boardTimer = setInterval(loadBoard, 8000);
    try { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {}); } catch (e) {}
  };
  $("boardClose").onclick = () => {
    $("board").hidden = true; document.documentElement.classList.remove("lock"); clearInterval(boardTimer);
    try { document.fullscreenElement && document.exitFullscreen(); } catch (e) {} loadOrders();
  };
  $("board").addEventListener("click", async e => {
    const b = e.target.closest("[data-bstage]"); if (!b) return;
    await busy(b, async () => { await setStage(b.dataset.bid, b.dataset.bstage); });
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("board").hidden) $("boardClose").click(); });

  // =====================================================================
  // ROOM LIST
  // =====================================================================
  async function loadRooms() {
    const { data, error } = await sb.from("rooms").select("*").order("room");
    rooms = error ? [] : data.sort((a, b) => a.room.localeCompare(b.room, undefined, { numeric: true }));
    $("rCount").textContent = `${rooms.length} room${rooms.length === 1 ? "" : "s"}`;
    $("roomList").innerHTML = rooms.map(r => `<span class="rchip${r.active ? "" : " off"}" data-room="${esc(r.room)}">${esc(r.room)}${r.floor ? ` <small>${esc(r.floor)}</small>` : ""}<button type="button" data-rm aria-label="Remove room ${esc(r.room)}">&times;</button></span>`).join("") || `<span class="muted small">No rooms yet.</span>`;
  }
  $("rAddBtn").onclick = e => busy(e.currentTarget, async () => {
    show($("rErr"), "");
    try {
      const list = parseRooms($("rAdd").value); if (!list.length) throw new Error("Type at least one room.");
      const floor = $("rFloor").value.trim();
      const { error } = await sb.from("rooms").upsert(list.map(room => ({ room, floor })), { onConflict: "room" });
      if (error) throw error;
      $("rAdd").value = ""; await loadRooms();
    } catch (err) { show($("rErr"), err.message); }
  });
  $("roomList").addEventListener("click", async e => {
    const b = e.target.closest("[data-rm]"); if (!b) return;
    const { error } = await sb.from("rooms").delete().eq("room", b.closest("[data-room]").dataset.room);
    if (error) return show($("rErr"), error.message); loadRooms();
  });
  $("rClear").onclick = async () => {
    if (!rooms.length || !confirm(`Delete all ${rooms.length} rooms from the list?`)) return;
    const { error } = await sb.from("rooms").delete().neq("room", ""); if (error) return show($("rErr"), error.message); loadRooms();
  };
  $("rUseQr").onclick = () => { if (!rooms.length) return show($("rErr"), "Add rooms first."); $("qrRooms").value = rooms.map(r => r.room).join(", "); $("qrMake").click(); };
  $("rRestrict").onchange = async () => {
    if ($("rRestrict").checked && !rooms.length) { $("rRestrict").checked = false; return show($("rErr"), "Add your rooms first, or nobody could order."); }
    const { error } = await sb.from("settings").update({ restrict_rooms: $("rRestrict").checked }).eq("id", 1);
    if (error) { $("rRestrict").checked = !$("rRestrict").checked; show($("rErr"), error.message); } else show($("rErr"), "");
  };

  // =====================================================================
  // OVERVIEW
  // =====================================================================
  const pcat = () => Object.fromEntries(products.map(p => [p.id, p.category]));
  function fillOvCats() {
    const names = [...new Set([...cats.map(c => c.name), ...products.map(p => p.category)])];
    const cur = $("ovCat").value;
    $("ovCat").innerHTML = `<option value="">All categories</option>` + names.map(n => `<option${n === cur ? " selected" : ""}>${esc(n)}</option>`).join("");
  }

  function buildRows(list, cat) {
    const map = pcat();
    return list.map(o => {
      const items = (o.order_items || []).map(i => ({ ...i, cat: i.category || map[i.product_id] || "Other" })).filter(i => !cat || i.cat === cat);
      if (!items.length) return null;
      return { o, t: new Date(o.paid_at || o.created_at), rev: items.reduce((s, i) => s + i.price * i.qty, 0), qty: items.reduce((s, i) => s + i.qty, 0), items };
    }).filter(Boolean);
  }
  const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0);
  function delta(cur, prev) {
    if (!prev) return cur ? `<span class="delta up">New</span>` : `<span class="delta flat">No sales</span>`;
    const p = Math.round((cur - prev) / prev * 100);
    return `<span class="delta ${p > 0 ? "up" : p < 0 ? "down" : "flat"}">${p > 0 ? "▲" : p < 0 ? "▼" : "•"} ${Math.abs(p)}% vs previous</span>`;
  }

  function buckets(from, to) {
    const days = Math.round((to - from) / DAY), out = [];
    if (days <= 31) {
      for (let i = 0; i < days; i++) { const s = new Date(from.getTime() + i * DAY); out.push({ s, e: new Date(s.getTime() + DAY), l: days <= 7 ? s.toLocaleDateString("en-IN", { weekday: "short" }) : String(s.getDate()), full: s.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) }); }
      return { out, unit: "day" };
    }
    if (days <= 120) {
      for (let s = new Date(from); s < to; s = new Date(s.getTime() + 7 * DAY)) { const e = new Date(Math.min(s.getTime() + 7 * DAY, to.getTime())); out.push({ s, e, l: s.toLocaleDateString("en-IN", { day: "numeric", month: "short" }), full: "Week of " + s.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) }); }
      return { out, unit: "week" };
    }
    for (let s = new Date(from.getFullYear(), from.getMonth(), 1); s < to; s = new Date(s.getFullYear(), s.getMonth() + 1, 1)) {
      const e = new Date(s.getFullYear(), s.getMonth() + 1, 1);
      out.push({ s: s < from ? from : s, e: e > to ? to : e, l: s.toLocaleDateString("en-IN", { month: "short" }), full: s.toLocaleDateString("en-IN", { month: "long", year: "numeric" }) });
    }
    return { out, unit: "month" };
  }

  async function renderOverview(force) {
    const missing = ["phone", "email", "address"].filter(k => !S[k]);
    $("compliance").innerHTML = missing.length ? `<div class="note" style="margin-bottom:12px">Razorpay needs your ${missing.join(", ")} on the Contact page. <button class="linkbtn" data-go="settings">Add it in Settings</button></div>` : "";
    prepCustom("ovRange", "ovFrom", "ovTo", "ovCustom", "ovCustom2");
    const rg = rangeFor($("ovRange").value, $("ovFrom"), $("ovTo"));
    if (!rg) { $("ovNote").textContent = "Pick a start date and an end date that is the same or later."; return; }
    if (rg.to - rg.from > 366 * DAY) { $("ovNote").textContent = "Please pick a period of one year or less."; return; }
    $("ovNote").textContent = "";
    const prevFrom = new Date(rg.from.getTime() - (rg.to - rg.from));
    const key = rg.from.getTime() + "|" + rg.to.getTime();
    if (force || key !== OV.key) {
      try {
        OV.all = await fetchPaged(() => sb.from("orders").select(ITEMS_SELECT).in("status", ["paid", "delivered"])
          .gte("paid_at", prevFrom.toISOString()).lt("paid_at", rg.to.toISOString()).order("paid_at", { ascending: false }).order("id"));
        OV.key = key;
      } catch (e) { $("ovNote").textContent = "Could not load sales: " + e.message; return; }
    }
    const cat = $("ovCat").value;
    const curAll = OV.all.filter(o => new Date(o.paid_at) >= rg.from), prevAll = OV.all.filter(o => new Date(o.paid_at) < rg.from);
    const rows = buildRows(curAll, cat), prev = buildRows(prevAll, cat);
    const rev = sum(rows, "rev"), qty = sum(rows, "qty"), n = rows.length, pRev = sum(prev, "rev"), pN = prev.length, pQty = sum(prev, "qty");
    const avg = n ? Math.round(rev / n) : 0, pAvg = pN ? Math.round(pRev / pN) : 0;
    const rated = curAll.filter(o => o.rating), ratAvg = rated.length ? rated.reduce((a, o) => a + o.rating, 0) / rated.length : 0;
    // ---- numbers per time bucket (current and previous period) ----
    const { out: bk, unit } = buckets(rg.from, rg.to), span = rg.to - rg.from;
    const mk = (rs, shift) => {
      const v = { revenue: [], orders: [], items: [], avg: [] };
      bk.forEach(b => {
        const s0 = new Date(b.s.getTime() - shift), e0 = new Date(b.e.getTime() - shift), r = rs.filter(x => x.t >= s0 && x.t < e0), rv = sum(r, "rev");
        v.revenue.push(rv); v.orders.push(r.length); v.items.push(sum(r, "qty")); v.avg.push(r.length ? Math.round(rv / r.length) : 0);
      });
      return v;
    };
    const val = mk(rows, 0), pval = mk(prev, span);

    const spark = a => {
      if (a.length < 2) return "";
      const mx = Math.max(...a, 1), pts = a.map((v, i) => `${(i / (a.length - 1) * 100).toFixed(1)},${(25 - v / mx * 22).toFixed(1)}`).join(" ");
      return `<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
    };
    const tile = (m, label, v, isMoney, d) => `<button type="button" class="tile glass fx-spot${OV.metric === m ? " active" : ""}" data-metric="${m}"><small>${label}</small><b data-n="${v}"${isMoney ? ' data-m="1"' : ""}>${isMoney ? money(v) : v}</b>${d}${spark(val[m])}<span class="tilehint">Show on chart</span></button>`;
    $("tiles").innerHTML = tile("revenue", "Revenue", rev, true, delta(rev, pRev)) + tile("orders", "Orders", n, false, delta(n, pN)) + tile("avg", "Average order", avg, true, delta(avg, pAvg)) + tile("items", "Items sold", qty, false, delta(qty, pQty)) +
      (F("ratings") ? `<button type="button" class="tile glass fx-spot" data-act="rating"><small>Guest rating</small><b>${rated.length ? ratAvg.toFixed(1) + " ★" : "–"}</b><span class="muted small">${rated.length ? rated.length + " rating" + (rated.length === 1 ? "" : "s") + " · tap for details" : "No ratings yet"}</span></button>` : "");
    $("tiles").querySelectorAll("b[data-n]").forEach(el => window.FX.countUp(el, +el.dataset.n, el.dataset.m ? money : undefined));

    // ---- tallies for the lists ----
    const tally = {}, catTally = {}, roomTally = {}, hourTally = Array(24).fill(0);
    rows.forEach(r => {
      r.items.forEach(i => { const t = tally[i.name] ||= { q: 0, v: 0 }; t.q += i.qty; t.v += i.price * i.qty; catTally[i.cat] = (catTally[i.cat] || 0) + i.price * i.qty; });
      const rm = roomTally[r.o.room] ||= { n: 0, v: 0 }; rm.n++; rm.v += r.rev; hourTally[r.t.getHours()]++;
    });
    OV.ctx = { rg, bk, unit, rows, prev, val, pval, cat, rev, n, qty, avg, rated, tally, roomTally, hourTally };

    $("chartTitle").textContent = `${{ revenue: "Revenue", orders: "Orders", items: "Items sold", avg: "Average order" }[OV.metric]} per ${unit}, ${rg.label.toLowerCase()}${cat ? ", " + cat : ""}`;
    drawChart();

    // ---- insights: tap one to dig in ----
    const chips = [];
    const bestI = val.revenue.reduce((bi, v, i, a) => v > a[bi] ? i : bi, 0);
    if (val.revenue[bestI] > 0) chips.push(`<button type="button" class="ichip" data-bucket="${bestI}"><small>Best ${unit}</small><b>${esc(bk[bestI].full)}</b><span>${money(val.revenue[bestI])}</span></button>`);
    const topItem = Object.entries(tally).sort((a, b) => b[1].q - a[1].q)[0];
    if (topItem) chips.push(`<button type="button" class="ichip" data-item="${esc(topItem[0])}"><small>Top seller</small><b>${esc(topItem[0])}</b><span>${topItem[1].q} sold</span></button>`);
    const peak = hourTally.reduce((bi, v, i, a) => v > a[bi] ? i : bi, 0);
    const hr = h => `${(h % 12) || 12} ${h < 12 ? "am" : "pm"}`;
    if (hourTally[peak]) chips.push(`<button type="button" class="ichip" data-hour="${peak}"><small>Busiest hour</small><b>${hr(peak)}</b><span>${hourTally[peak]} order${hourTally[peak] === 1 ? "" : "s"}</span></button>`);
    const repeat = Object.entries(roomTally).filter(([, t]) => t.n >= 2);
    if (repeat.length) chips.push(`<button type="button" class="ichip" data-act="repeat"><small>Repeat rooms</small><b>${repeat.length} room${repeat.length === 1 ? "" : "s"}</b><span>ordered 2+ times</span></button>`);
    $("insights").innerHTML = chips.join("");

    // ---- lists (every row is tappable) ----
    const list = (arr, fn, empty) => arr.length ? arr.map(fn).join("") : `<p class="muted">${empty}</p>`;
    const tmax = Math.max(...Object.values(tally).map(t => t.q), 1);
    $("top").innerHTML = list(Object.entries(tally).sort((a, b) => b[1].q - a[1].q).slice(0, 6), ([nm, t]) => `<button type="button" class="rowbtn" data-item="${esc(nm)}"><i class="fill" style="width:${Math.round(t.q / tmax * 100)}%"></i><span>${esc(nm)}</span><b>${t.q} sold · ${money(t.v)}</b></button>`, "No sales in this period.");
    const cmax = Math.max(...Object.values(catTally), 1);
    $("byCat").innerHTML = list(Object.entries(catTally).sort((a, b) => b[1] - a[1]), ([nm, v]) => `<button type="button" class="rowbtn${cat === nm ? " on" : ""}" data-cat="${esc(nm)}"><i class="fill" style="width:${Math.round(v / cmax * 100)}%"></i><span>${esc(nm)}</span><b>${money(v)}</b></button>`, "No sales in this period.") +
      (Object.keys(catTally).length ? `<p class="muted small">${cat ? "Tap the selected category again to see all." : "Tap a category to focus the whole page on it."}</p>` : "");
    $("topRooms").innerHTML = list(Object.entries(roomTally).sort((a, b) => b[1].v - a[1].v).slice(0, 5), ([rm, t]) => `<button type="button" class="rowbtn" data-room="${esc(rm)}"><span>Room ${esc(rm)} <small>${t.n} order${t.n === 1 ? "" : "s"}</small></span><b>${money(t.v)}</b></button>`, "No sales in this period.");
    const hmax = Math.max(...hourTally, 1);
    $("hours").innerHTML = rows.length ? `<div class="heat">${hourTally.map((c, h) => `<button type="button" class="hcell" data-hour="${h}" style="--a:${(c / hmax).toFixed(2)}" aria-label="${hr(h)}: ${c} orders"><i></i></button>`).join("")}</div>
      <div class="heatax"><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span><span>11 pm</span></div>
      <p class="heatcap" id="heatCap">${hourTally[peak] ? `Busiest: ${hr(peak)} to ${hr((peak + 1) % 24)}, ${hourTally[peak]} order${hourTally[peak] === 1 ? "" : "s"}. Touch a block for details.` : ""}</p>` : `<p class="muted">No sales in this period.</p>`;
    const low = products.filter(p => p.active && p.stock <= 5 && (!cat || p.category === cat)).sort((a, b) => a.stock - b.stock).slice(0, 6);
    $("low").innerHTML = list(low, p => `<button type="button" class="rowbtn" data-low="${p.id}"><span>${esc(p.name)}</span><b style="color:var(--danger)">${p.stock} left · restock ›</b></button>`, "Everything is well stocked.");
    $("latest").innerHTML = list(rows.slice(0, 5), r => `<button type="button" class="rowbtn" data-sid="${r.o.id}"><span>Room ${esc(r.o.room)} <small>#${r.o.order_no}</small></span><b>${money(r.rev)}</b></button>`, "No orders in this period.");
    renderExtras();
    renderToday();
    $("ovUpdated").textContent = "Updated " + new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    loadLive();
  }

  // ---------- today strip: progress to a daily goal ----------
  function streak(goal) {
    const c = OV.ctx; if (!goal || !c || c.unit !== "day") return 0;
    const v = c.val.revenue.slice(); let n = 0, i = v.length - 1;
    if (v[i] < goal) i--;                 // today may still be in progress
    for (; i >= 0 && v[i] >= goal; i--) n++;
    return n;
  }
  async function renderToday() {
    const el = $("todayStrip"); if (!el) return;
    const start = new Date(); start.setHours(0, 0, 0, 0);
    let list = [];
    try { const r = await sb.from("orders").select("total,paid_at").in("status", ["paid", "delivered"]).gte("paid_at", start.toISOString()); list = r.data || []; } catch (e) {}
    const rev = list.reduce((s, o) => s + o.total, 0), cnt = list.length;
    let goal = 0; try { goal = Number(localStorage.getItem("goal")) || 0; } catch (e) {}
    const pct = goal ? Math.min(1, rev / goal) : 0, R = 34, Cc = 2 * Math.PI * R;
    el.innerHTML = `<button type="button" class="today glass fx-spot" id="todayCard">
      <span class="ringw"><svg class="ring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="${R}" class="ring-bg"/><circle cx="40" cy="40" r="${R}" class="ring-fg" stroke-dasharray="${Cc.toFixed(1)}" stroke-dashoffset="${(Cc * (1 - pct)).toFixed(1)}" transform="rotate(-90 40 40)"/></svg><span class="ring-t">${goal ? Math.round(pct * 100) + "%" : "Goal"}</span></span>
      <span class="tinfo"><small>Today so far</small><b>${money(rev)}</b><span>${cnt} order${cnt === 1 ? "" : "s"}${goal ? ` · goal ${money(goal)}${rev >= goal ? " reached 🎉" : ""}` : " · tap to set a daily goal"}</span>${streak(goal) ? `<span class="streak">🔥 ${streak(goal)}-day streak</span>` : ""}</span></button>`;
    let hit = ""; try { hit = localStorage.getItem("goalHit") || ""; } catch (e) {}
    if (goal && rev >= goal && hit !== ymd(new Date())) { try { localStorage.setItem("goalHit", ymd(new Date())); } catch (e) {} window.FX.confetti(120); window.FX.toast("Daily goal reached!", "ok"); }
  }

  // ---------- the chart (SVG): slide across it, tap a point ----------
  const cmoney = v => v >= 100000 ? "₹" + (v / 100000).toFixed(1).replace(/\.0$/, "") + "L" : v >= 1000 ? "₹" + (v / 1000).toFixed(1).replace(/\.0$/, "") + "k" : "₹" + Math.round(v);
  const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= v) return k * p; return 10 * p; };
  function drawChart() {
    const c = OV.ctx; if (!c) return;
    const box = $("chartBox"), svg = $("chartSvg"), W = Math.max(280, box.clientWidth || 600), H = 236, L = 48, Rr = 12, T = 16, B = 30, iw = W - L - Rr, ih = H - T - B;
    const m = OV.metric, vs = c.val[m], pv = c.pval[m], n = vs.length, isM = m === "revenue" || m === "avg";
    const top = Math.max(...vs, OV.cmp ? Math.max(...pv) : 0, 1);
    const mx = isM || top > 40 ? nice(top) : Math.max(4, Math.ceil(top / 4) * 4);
    const fmtv = v => isM ? money(v) : String(v), cf = v => isM ? cmoney(v) : String(Math.round(v));
    const x = i => L + (i + .5) * iw / n, y = v => T + ih - v / mx * ih;
    const line = OV.type === "line", bw = Math.max(3, Math.min(36, iw / n * .62));
    let g = `<defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent)" stop-opacity=".95"/><stop offset="1" style="stop-color:var(--accent)" stop-opacity=".55"/></linearGradient>
      <linearGradient id="ca" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent)" stop-opacity=".32"/><stop offset="1" style="stop-color:var(--accent)" stop-opacity="0"/></linearGradient></defs>`;
    for (let k = 0; k <= 4; k++) { const v = mx * k / 4, yy = y(v); g += `<line x1="${L}" x2="${W - Rr}" y1="${yy}" y2="${yy}" class="gl"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end" class="ax">${cf(v)}</text>`; }
    const every = n > 20 ? Math.ceil(n / 10) : n > 10 ? 2 : 1;
    c.bk.forEach((b, i) => { if (i % every === 0) g += `<text x="${x(i)}" y="${H - 9}" text-anchor="middle" class="ax">${esc(b.l)}</text>`; });
    if (line) {
      const pts = vs.map((v, i) => [x(i), y(v)]), d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
      if (OV.cmp) g += `<path d="${pts.length ? pv.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ") : ""}" class="ghostline"/>`;
      g += `<path d="${d} L${pts[n - 1][0].toFixed(1)} ${T + ih} L${pts[0][0].toFixed(1)} ${T + ih} Z" fill="url(#ca)" class="area"/><path d="${d}" class="ln" pathLength="1"/>`;
      if (n <= 31) g += pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3" class="pt" data-i="${i}"/>`).join("");
    } else {
      g += vs.map((v, i) => { const hh = Math.max(v ? 2 : 0, T + ih - y(v)); return `<rect class="bar" data-i="${i}" x="${(x(i) - bw / 2).toFixed(1)}" y="${(T + ih - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="${Math.min(8, bw / 2).toFixed(1)}" style="animation-delay:${Math.min(i * 22, 450)}ms"/>`; }).join("");
      if (OV.cmp) g += pv.map((v, i) => v ? `<line class="ghost" x1="${(x(i) - bw / 2 - 3).toFixed(1)}" x2="${(x(i) + bw / 2 + 3).toFixed(1)}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>` : "").join("");
      if (n <= 10) g += vs.map((v, i) => v ? `<text x="${x(i)}" y="${y(v) - 6}" text-anchor="middle" class="vl">${cf(v)}</text>` : "").join("");
    }
    g += `<line id="xh" class="xh" y1="${T}" y2="${T + ih}" hidden/><rect class="hit" x="${L}" y="0" width="${iw}" height="${H}" fill="transparent"/>`;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("width", W); svg.setAttribute("height", H);
    svg.setAttribute("class", "chart " + (line ? "is-line" : "is-bars")); svg.removeAttribute("data-hi"); svg.innerHTML = g;
    svg.setAttribute("aria-label", `${m} chart with ${n} points. Total ${fmtv(m === "avg" ? c.avg : vs.reduce((a, b) => a + b, 0))}.`);
    $("chartTip").hidden = true;

    const idxAt = e => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(n - 1, Math.floor((e.clientX - r.left - L) / (iw / n)))); };
    const show = i => {
      svg.dataset.hi = i;
      svg.querySelectorAll("[data-i]").forEach(el => el.classList.toggle("hi", +el.dataset.i === i));
      const xh = $("xh"); xh.hidden = false; xh.setAttribute("x1", x(i)); xh.setAttribute("x2", x(i));
      const b = c.bk[i], cnt = c.val.orders[i], tip = $("chartTip");
      const dl = OV.cmp && pv[i] ? ` <span class="delta ${vs[i] >= pv[i] ? "up" : "down"}">${vs[i] >= pv[i] ? "▲" : "▼"} ${Math.abs(Math.round((vs[i] - pv[i]) / pv[i] * 100))}%</span>` : "";
      tip.innerHTML = `<b>${esc(b.full)}</b><div class="tv">${fmtv(vs[i])}${dl}</div><small>${cnt} order${cnt === 1 ? "" : "s"}${OV.cmp ? ` · before: ${fmtv(pv[i])}` : ""}</small>`;
      tip.hidden = false;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = Math.max(4, Math.min(W - tw - 4, x(i) - tw / 2)) + "px"; tip.style.top = Math.max(0, y(vs[i]) - th - 12) + "px";
    };
    const hide = () => { svg.removeAttribute("data-hi"); svg.querySelectorAll(".hi").forEach(el => el.classList.remove("hi")); $("xh").hidden = true; $("chartTip").hidden = true; };
    let down = false;
    svg.onpointermove = e => show(idxAt(e));
    svg.onpointerleave = e => { if (e.pointerType === "mouse" || !down) hide(); };
    svg.onpointerdown = e => { down = true; show(idxAt(e)); try { svg.setPointerCapture(e.pointerId); } catch (er) {} };
    svg.onpointerup = e => { down = false; if (e.pointerType !== "mouse") { /* keep the tooltip visible after a touch until the sheet opens */ } };
    svg.onclick = e => { openBucket(idxAt(e)); };
  }
  if (window.ResizeObserver) { let lastW = 0; new ResizeObserver(() => { const w = $("chartBox").clientWidth; if (w && Math.abs(w - lastW) > 2) { lastW = w; drawChart(); } }).observe($("chartBox")); }

  // ---------- drill-down sheet ----------
  const whenTxt = t => t.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  function openSheet(o) {
    OV.sheet = o;
    $("shTitle").textContent = o.title; $("shSub").textContent = o.sub || "";
    $("shStats").innerHTML = (o.stats || []).map(([l, v]) => `<div><small>${esc(l)}</small><b>${esc(v)}</b></div>`).join("");
    $("shExtra").innerHTML = o.extra || "";
    const rs = o.rows || [];
    $("shList").innerHTML = rs.length ? rs.slice(0, 60).map(r => `<button type="button" class="srow" data-sid="${r.o.id}"><span><b>Room ${esc(r.o.room)}</b> <small>#${r.o.order_no} · ${whenTxt(r.t)}</small><em>${esc(r.items.map(i => i.qty + " × " + i.name).join(", "))}</em></span><strong>${money(r.rev)}</strong></button>`).join("") +
      (rs.length > 60 ? `<p class="muted small">Showing 60 of ${rs.length}. Download the CSV to get them all.</p>` : "") : (o.extra ? "" : `<p class="muted">No orders here.</p>`);
    $("shCsv").hidden = !rs.length;
    openModal("sheetBg");
  }
  const stats4 = rs => [["Revenue", money(sum(rs, "rev"))], ["Orders", String(rs.length)], ["Items", String(sum(rs, "qty"))], ["Average", money(rs.length ? Math.round(sum(rs, "rev") / rs.length) : 0)]];
  function openBucket(i) {
    const c = OV.ctx; if (!c || !c.bk[i]) return; const b = c.bk[i];
    const rs = c.rows.filter(r => r.t >= b.s && r.t < b.e);
    openSheet({ title: b.full, sub: `${rs.length ? "Orders paid in this " + c.unit : "No orders in this " + c.unit}${c.cat ? ", " + c.cat : ""}`, stats: stats4(rs), rows: rs, csv: "orders-" + b.full.replace(/\W+/g, "-") });
  }
  function openItem(name) {
    const c = OV.ctx; if (!c) return;
    const rs = c.rows.filter(r => r.items.some(i => i.name === name)), t = c.tally[name] || { q: 0, v: 0 };
    openSheet({ title: name, sub: "Orders that include this item", stats: [["Sold", String(t.q)], ["Revenue", money(t.v)], ["Orders", String(rs.length)], ["Share of sales", (c.rev ? Math.round(t.v / c.rev * 100) : 0) + "%"]], rows: rs, csv: "item-" + name.replace(/\W+/g, "-") });
  }
  function openRoom(room) {
    const c = OV.ctx; if (!c) return; const rs = c.rows.filter(r => r.o.room === room);
    openSheet({ title: "Room " + room, sub: "Orders from this room", stats: stats4(rs), rows: rs, csv: "room-" + room });
  }
  function openHour(h) {
    const c = OV.ctx; if (!c) return; const rs = c.rows.filter(r => r.t.getHours() === h), hr = x => `${(x % 12) || 12} ${x < 12 ? "am" : "pm"}`;
    openSheet({ title: `${hr(h)} to ${hr((h + 1) % 24)}`, sub: "Orders paid in this hour of the day", stats: stats4(rs), rows: rs, csv: "hour-" + h });
  }
  function openRating() {
    const c = OV.ctx; if (!c) return; const r = c.rated, cnt = [0, 0, 0, 0, 0, 0]; r.forEach(o => cnt[o.rating]++);
    const mxr = Math.max(...cnt, 1);
    openSheet({ title: "Guest ratings", sub: r.length ? `${r.length} rating${r.length === 1 ? "" : "s"} in this period` : "No ratings yet in this period",
      extra: [5, 4, 3, 2, 1].map(k => `<div class="rrow"><span>${k} ★</span><div class="track"><i style="width:${Math.round(cnt[k] / mxr * 100)}%"></i></div><b>${cnt[k]}</b></div>`).join("") +
        r.filter(o => o.feedback).slice(0, 6).map(o => `<div class="fb"><span class="stars-s">${starsText(o.rating)}</span> ${esc(o.feedback)} <small>Room ${esc(o.room)}</small></div>`).join("") });
  }
  function openRepeat() {
    const c = OV.ctx; if (!c) return;
    const rooms = Object.entries(c.roomTally).filter(([, t]) => t.n >= 2).sort((a, b) => b[1].n - a[1].n);
    openSheet({ title: "Repeat rooms", sub: "Rooms that ordered more than once", extra: rooms.map(([rm, t]) => `<button type="button" class="srow" data-room="${esc(rm)}"><span><b>Room ${esc(rm)}</b><em>${t.n} orders</em></span><strong>${money(t.v)}</strong></button>`).join("") });
  }
  function openGoal() {
    let goal = 0; try { goal = Number(localStorage.getItem("goal")) || 0; } catch (e) {}
    openSheet({ title: "Daily sales goal", sub: "The ring on the Overview page fills as today's sales get closer to this number. You get a little celebration when you reach it.",
      extra: `<div class="field"><label for="goalIn">Goal for one day (₹)</label><input id="goalIn" type="number" min="0" step="100" inputmode="numeric" value="${goal || ""}"></div><div class="modal-actions"><button type="button" class="btn small" id="goalClear">Remove goal</button><span class="spacer"></span><button type="button" class="btn primary small" id="goalSave">Save goal</button></div>` });
  }
  $("shCsv").onclick = () => { const o = OV.sheet; if (o && o.rows && o.rows.length) ordersCsv(o.rows.map(r => r.o), o.csv || "orders"); };

  // ---------- overview clicks ----------
  function setMetric(m) {
    OV.metric = m; document.querySelectorAll("#ovMetric button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.m === m)));
    document.querySelectorAll("#tiles .tile[data-metric]").forEach(t => t.classList.toggle("active", t.dataset.metric === m));
    const c = OV.ctx; if (c) $("chartTitle").textContent = `${{ revenue: "Revenue", orders: "Orders", items: "Items sold", avg: "Average order" }[m]} per ${c.unit}, ${c.rg.label.toLowerCase()}${c.cat ? ", " + c.cat : ""}`;
    drawChart();
  }
  $("tab-overview").addEventListener("click", e => {
    const t = e.target.closest("[data-metric]");
    if (t) { setMetric(t.dataset.metric); const card = document.querySelector(".chartcard"); card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.remove("pulse"); void card.offsetWidth; card.classList.add("pulse"); window.FX.buzz(10); return; }
    const a = e.target.closest("[data-act]");
    if (a) { if (a.dataset.act === "rating") openRating(); else if (a.dataset.act === "repeat") openRepeat(); return; }
    const bk = e.target.closest("[data-bucket]"); if (bk) return openBucket(+bk.dataset.bucket);
    const it = e.target.closest("[data-item]"); if (it) return openItem(it.dataset.item);
    const rm = e.target.closest("[data-room]"); if (rm) return openRoom(rm.dataset.room);
    const hr = e.target.closest("[data-hour]"); if (hr) return openHour(+hr.dataset.hour);
    const ct = e.target.closest("[data-cat]"); if (ct) { $("ovCat").value = $("ovCat").value === ct.dataset.cat ? "" : ct.dataset.cat; renderOverview(); return; }
    const lw = e.target.closest("[data-low]"); if (lw) { const p = products.find(x => x.id === lw.dataset.low); if (p) { goTab("products"); openProduct(p); } return; }
    const so = e.target.closest("[data-sid]"); if (so) { openOrder(so.dataset.sid); return; }
    if (e.target.closest("#todayCard")) openGoal();
  });
  $("sheetBg").addEventListener("click", e => {
    const so = e.target.closest("[data-sid]"); if (so) { closeModals(); openOrder(so.dataset.sid); return; }
    const rm = e.target.closest("[data-room]"); if (rm) { openRoom(rm.dataset.room); return; }
    if (e.target.closest("#goalSave")) { const v = Math.max(0, Math.round(Number($("goalIn").value) || 0)); try { localStorage.setItem("goal", String(v)); localStorage.removeItem("goalHit"); } catch (er) {} closeModals(); renderToday(); return; }
    if (e.target.closest("#goalClear")) { try { localStorage.removeItem("goal"); } catch (er) {} closeModals(); renderToday(); }
  });
  $("tab-overview").addEventListener("pointerover", e => {
    const h = e.target.closest(".hcell"), cap = $("heatCap"); if (!h || !cap || !OV.ctx) return;
    const k = +h.dataset.hour, cn = OV.ctx.hourTally[k], f = x => `${(x % 12) || 12} ${x < 12 ? "am" : "pm"}`;
    cap.textContent = `${f(k)} to ${f((k + 1) % 24)}: ${cn} order${cn === 1 ? "" : "s"}`;
  });
  $("ovType").addEventListener("click", e => { const b = e.target.closest("button[data-t]"); if (!b) return; OV.type = b.dataset.t; try { localStorage.setItem("ovType", OV.type); } catch (er) {} document.querySelectorAll("#ovType button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); drawChart(); });
  $("ovCmp").addEventListener("change", () => { OV.cmp = $("ovCmp").checked; try { localStorage.setItem("ovCmp", OV.cmp ? "1" : "0"); } catch (er) {} drawChart(); });
  try { OV.type = localStorage.getItem("ovType") === "line" ? "line" : "bars"; OV.cmp = localStorage.getItem("ovCmp") === "1"; } catch (e) { OV.type = "bars"; }
  document.querySelectorAll("#ovType button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.t === OV.type))); $("ovCmp").checked = !!OV.cmp;


  // =====================================================================
  // OVERVIEW EXTRAS: forecast, delivery speed, weekday + hour maps, sales mix, stock forecast, offer codes, live orders
  // =====================================================================
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const hrl = h => `${(h % 12) || 12} ${h < 12 ? "am" : "pm"}`;
  const PALETTE = ["var(--accent)", "#34c759", "#ff9f0a", "#af52de", "#ff375f", "#5ac8fa", "#a2845e", "#8e8e93"];
  function renderExtras() {
    const c = OV.ctx; if (!c) return;
    const { rg, rows, prev, rev } = c, now = Date.now();

    // forecast: only while the chosen period is still running
    const el = Math.min(now, +rg.to) - +rg.from, tot = +rg.to - +rg.from, fr = el / tot, pRev = sum(prev, "rev");
    if (now > +rg.from && now < +rg.to && fr > .04 && fr < .97 && rev > 0) {
      const proj = Math.round(rev / fr), mx = Math.max(proj, pRev, 1), d = pRev ? Math.round((proj - pRev) / pRev * 100) : null;
      $("forecast").innerHTML = `<div class="fc glass"><div class="fc-top"><span><small>At this pace you will finish ${esc(rg.label.toLowerCase())} on</small><b>${money(proj)}</b></span>
        ${d !== null ? `<span class="delta ${d >= 0 ? "up" : "down"}">${d >= 0 ? "▲" : "▼"} ${Math.abs(d)}% vs previous</span>` : ""}</div>
        <div class="fc-bar"><i class="a" style="width:${rev / mx * 100}%"></i><i class="p" style="left:${rev / mx * 100}%;width:${Math.max(0, proj - rev) / mx * 100}%"></i>${pRev ? `<u style="left:${pRev / mx * 100}%" title="Previous period"></u>` : ""}</div>
        <div class="fc-leg"><span><i class="a"></i> So far ${money(rev)}</span><span><i class="p"></i> Projected</span>${pRev ? `<span><u></u> Previous ${money(pRev)}</span>` : ""}</div></div>`;
    } else $("forecast").innerHTML = "";

    // delivery speed
    const done = rows.filter(r => r.o.delivered_at && r.o.paid_at).map(r => ({ r, m: (new Date(r.o.delivered_at) - new Date(r.o.paid_at)) / 60000 })).filter(x => x.m >= 0);
    if (!done.length) $("speed").innerHTML = `<p class="muted">No delivered orders in this period yet.</p>`;
    else {
      const avgM = done.reduce((s, x) => s + x.m, 0) / done.length, fast = done.filter(x => x.m <= 15).length, slow = done.slice().sort((a, b) => b.m - a.m).slice(0, 3);
      const fm = m => m < 60 ? Math.round(m) + " min" : Math.floor(m / 60) + " h " + Math.round(m % 60) + " min";
      $("speed").innerHTML = `<div class="shstats"><div><small>Average</small><b>${fm(avgM)}</b></div><div><small>Within 15 min</small><b>${Math.round(fast / done.length * 100)}%</b></div><div><small>Delivered</small><b>${done.length}</b></div></div>
        <div class="track"><i style="width:${Math.round(fast / done.length * 100)}%"></i></div><p class="muted small">Slowest orders (tap to open)</p>` +
        slow.map(x => `<button type="button" class="rowbtn" data-sid="${x.r.o.id}"><span>Room ${esc(x.r.o.room)} <small>#${x.r.o.order_no}</small></span><b style="color:${x.m > 30 ? "var(--danger)" : "var(--warn)"}">${fm(x.m)}</b></button>`).join("");
    }

    // weekdays
    const dv = Array(7).fill(0), dn = Array(7).fill(0), cell = Array.from({ length: 7 }, () => Array(24).fill(0));
    rows.forEach(r => { const d = r.t.getDay(); dv[d] += r.rev; dn[d]++; cell[d][r.t.getHours()]++; });
    const dmx = Math.max(...dv, 1), best = dv.indexOf(Math.max(...dv));
    $("dow").innerHTML = rows.length ? `<div class="dowbars">${DOW_ORDER.map(d => `<button type="button" class="dbar${d === best ? " best" : ""}" data-dow="${d}" aria-label="${DOW[d]}: ${money(dv[d])}"><b>${dv[d] ? cmoney(dv[d]) : ""}</b><i style="--h:${Math.max(dv[d] ? 6 : 2, dv[d] / dmx * 100)}%"></i><span>${DOW[d]}</span></button>`).join("")}</div><p class="muted small">${dv[best] ? `${DOW[best]} is your strongest day. Tap a bar to see its orders.` : ""}</p>` : `<p class="muted">No sales in this period.</p>`;

    // week x hour heat map
    const cmx = Math.max(...cell.flat(), 1);
    $("heatmap").innerHTML = rows.length ? `<div class="wh">${DOW_ORDER.map(d => `<span class="whl">${DOW[d]}</span>` + cell[d].map((n, h) => `<button type="button" class="wc" data-cell="${d}-${h}" style="--a:${(n / cmx).toFixed(2)}" aria-label="${DOW[d]} ${hrl(h)}: ${n} orders"><i></i></button>`).join("")).join("")}</div>
      <div class="whax"><span></span><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span><span>11 pm</span></div><p class="heatcap" id="whCap">Touch a block to read it, tap to see the orders.</p>` : `<p class="muted">No sales in this period.</p>`;
    OV.cell = cell;

    // sales mix donut
    const ct = Object.entries(c.rows.reduce((o, r) => { r.items.forEach(i => { o[i.cat] = (o[i.cat] || 0) + i.price * i.qty; }); return o; }, {})).sort((a, b) => b[1] - a[1]), total = ct.reduce((s, x) => s + x[1], 0);
    if (!total) $("mix").innerHTML = `<p class="muted">No sales in this period.</p>`;
    else {
      const R = 38, C = 2 * Math.PI * R; let off = 0;
      const arcs = ct.map(([nm, v], i) => { const len = v / total * C, a = `<circle class="dn" data-cat="${esc(nm)}" data-dn="${i}" cx="50" cy="50" r="${R}" stroke="${PALETTE[i % PALETTE.length]}" stroke-dasharray="${Math.max(0, len - 1.5).toFixed(2)} ${(C - Math.max(0, len - 1.5)).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 50 50)"/>`; off += len; return a; }).join("");
      OV.mix = ct.map(([nm, v]) => [nm, v, Math.round(v / total * 100)]);
      $("mix").innerHTML = `<div class="donutw"><svg viewBox="0 0 100 100" class="donut" aria-hidden="true">${arcs}</svg><div class="dc" id="dc"><b>${money(total)}</b><small>all categories</small></div></div>
        <div class="legend">${ct.map(([nm, v], i) => `<button type="button" class="rowbtn${c.cat === nm ? " on" : ""}" data-cat="${esc(nm)}" data-dn="${i}"><span><i class="sw" style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(nm)}</span><b>${Math.round(v / total * 100)}%</b></button>`).join("")}</div>`;
    }

    // stock forecast: how long will the stock last at the current selling pace?
    const days = Math.max(1, (Math.min(now, +rg.to) - +rg.from) / DAY), fc = [];
    products.filter(p => p.active).forEach(p => { const t = c.tally[p.name]; if (t && t.q) fc.push({ p, left: p.stock / (t.q / days), rate: t.q / days }); });
    fc.sort((a, b) => a.left - b.left);
    $("stockfc").innerHTML = fc.length ? fc.slice(0, 6).map(x => `<button type="button" class="rowbtn" data-low="${x.p.id}"><span>${esc(x.p.name)} <small>${x.p.stock} left · sells ~${x.rate < 1 ? x.rate.toFixed(1) : Math.round(x.rate)}/day</small></span><b style="color:${x.left <= 2 ? "var(--danger)" : x.left <= 5 ? "var(--warn)" : "var(--ok)"}">${x.p.stock < 1 ? "sold out" : x.left < 1 ? "< 1 day" : "~" + Math.round(x.left) + " day" + (Math.round(x.left) === 1 ? "" : "s")}</b></button>`).join("") + `<p class="muted small">Based on how fast each item sold in this period.</p>` : `<p class="muted">Not enough sales yet to forecast.</p>`;

    // offer codes
    $("cardCoupon").hidden = !F("coupons");
    if (F("coupons")) {
      const by = {}; rows.forEach(r => { if (r.o.coupon) { const t = by[r.o.coupon] ||= { n: 0, d: 0 }; t.n++; t.d += r.o.discount || 0; } });
      const ent = Object.entries(by).sort((a, b) => b[1].n - a[1].n), used = ent.reduce((s, x) => s + x[1].n, 0), disc = ent.reduce((s, x) => s + x[1].d, 0);
      $("couponStats").innerHTML = ent.length ? `<div class="shstats"><div><small>Orders with a code</small><b>${used}</b></div><div><small>Share of orders</small><b>${c.n ? Math.round(used / c.n * 100) : 0}%</b></div><div><small>Discount given</small><b>${money(disc)}</b></div></div>` +
        ent.slice(0, 4).map(([code, t]) => `<button type="button" class="rowbtn" data-go="offers"><span><b class="codetag">${esc(code)}</b></span><b>${t.n} use${t.n === 1 ? "" : "s"} · ${money(t.d)}</b></button>`).join("") : `<p class="muted">No offer codes were used in this period.</p>`;
    }
    renderPies(); renderPareto(); renderPairs(); renderCompare(); renderPace();
    applyCards();
  }

  // live orders (refreshes by itself)
  let liveSeen = null;
  async function loadLive() {
    if (!$("live") || $("tab-overview").hidden) return;
    const { data, error } = await sb.from("orders").select(ITEMS_SELECT).eq("status", "paid").order("paid_at", { ascending: false }).limit(8);
    if (error) return;
    const list = data || [], fresh = new Set(liveSeen ? list.filter(o => !liveSeen.has(o.id)).map(o => o.id) : []); liveSeen = new Set(list.map(o => o.id));
    $("live").innerHTML = list.length ? list.map(o => {
      const st = o.stage || "received", n = NEXT[st];
      return `<div class="lrow${fresh.has(o.id) ? " fresh" : ""}"><button type="button" class="lmain" data-sid="${o.id}"><b>Room ${esc(o.room)}</b> <small>#${o.order_no} · ${ago(o.paid_at) === "just now" ? "just now" : ago(o.paid_at) + " ago"}${o.deliver_at ? " · due " + dueAt(o.deliver_at) : ""}</small><em>${esc((o.order_items || []).map(i => i.qty + " × " + i.name).join(", "))}</em></button>
        <span class="pill paid">${STAGE_LABEL[st]}</span>${n && can("orders") ? `<button type="button" class="btn small primary" data-lstage="${n[0]}" data-lid="${o.id}">${n[1]}</button>` : ""}</div>`;
    }).join("") : `<p class="muted">Nothing waiting. Nice work!</p>`;
  }
  $("live").addEventListener("click", async e => {
    const b = e.target.closest("[data-lstage]"); if (!b) return;
    b.disabled = true; await setStage(b.dataset.lid, b.dataset.lstage); loadLive();
  });


  // ---------- pie charts ----------
  const PIE_MODES = { cat: "Sales by category", item: "Sales by item", part: "Sales by time of day", room: "Sales by room", size: "Orders by basket size", delivery: "Orders by delivery status", rating: "Orders by guest rating" };
  function pieData(mode) {
    const c = OV.ctx, map = new Map(), acc = (label, v, row, extra) => { const t = map.get(label) || { label, v: 0, rows: new Set(), ...extra }; t.v += v; t.rows.add(row); map.set(label, t); };
    let money_ = true;
    c.rows.forEach(r => {
      const h = r.t.getHours();
      if (mode === "cat") r.items.forEach(i => acc(i.cat, i.price * i.qty, r));
      else if (mode === "item") r.items.forEach(i => acc(i.name, i.price * i.qty, r, { item: i.name }));
      else if (mode === "part") acc(h >= 5 && h < 12 ? "Morning" : h >= 12 && h < 17 ? "Afternoon" : h >= 17 && h < 22 ? "Evening" : "Night", r.rev, r);
      else if (mode === "room") acc("Room " + r.o.room, r.rev, r, { room: r.o.room });
      else if (mode === "size") { money_ = false; acc(r.qty === 1 ? "1 item" : r.qty <= 3 ? "2 to 3 items" : "4 or more items", 1, r); }
      else if (mode === "delivery") { money_ = false; acc(r.o.status === "delivered" ? "Delivered" : "Waiting", 1, r); }
      else if (mode === "rating") { money_ = false; acc(r.o.rating ? r.o.rating + " ★" : "Not rated", 1, r); }
    });
    let list = [...map.values()].sort((a, b) => mode === "rating" ? (b.label < a.label ? -1 : 1) : b.v - a.v);
    const keep = mode === "item" ? 7 : mode === "room" ? 6 : 99;
    if (list.length > keep + 1) { const rest = list.slice(keep), o = { label: "Everything else", v: 0, rows: new Set() }; rest.forEach(t => { o.v += t.v; t.rows.forEach(r => o.rows.add(r)); }); list = [...list.slice(0, keep), o]; }
    const total = list.reduce((s, x) => s + x.v, 0);
    return { list: list.map((t, i) => ({ ...t, rows: [...t.rows], pct: total ? t.v / total * 100 : 0, color: PALETTE[i % PALETTE.length], i })), total, money_ };
  }
  function renderPies() {
    const c = OV.ctx; if (!c) return;
    $("pmRating").hidden = !F("ratings"); if (!F("ratings") && OV.pie === "rating") OV.pie = "cat";
    const mode = OV.pie || "cat", d = pieData(mode); OV.pieD = d;
    document.querySelectorAll("#pieMode button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.pm === mode)));
    const fmt = v => d.money_ ? money(v) : v + (v === 1 ? " order" : " orders");
    if (!d.total) { $("pieSvg").innerHTML = ""; $("pieLegend").innerHTML = `<p class="muted">No sales in this period.</p>`; $("pieCap").textContent = ""; return; }
    const R = 46; let a0 = -Math.PI / 2, g = "";
    const pt = a => [50 + R * Math.cos(a), 50 + R * Math.sin(a)];
    d.list.forEach(s => {
      const f = s.v / d.total, a1 = a0 + f * 2 * Math.PI, am = (a0 + a1) / 2, tx = (Math.cos(am) * 3.6).toFixed(2), ty = (Math.sin(am) * 3.6).toFixed(2);
      const st = `--tx:${tx}px;--ty:${ty}px;animation-delay:${s.i * 60}ms`;
      if (f >= .999) g += `<circle class="sl" data-pie="${s.i}" cx="50" cy="50" r="${R}" fill="${s.color}" style="${st}"/>`;
      else if (f > 0) { const [x0, y0] = pt(a0), [x1, y1] = pt(a1); g += `<path class="sl" data-pie="${s.i}" d="M50 50 L${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${f > .5 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z" fill="${s.color}" style="${st}"/>`; }
      a0 = a1;
    });
    $("pieSvg").innerHTML = g; $("pieSvg").setAttribute("aria-label", PIE_MODES[mode]);
    $("pieCap").innerHTML = `<b>${fmt(d.total)}</b><small>${PIE_MODES[mode]}. Touch a slice for details, tap it to see the orders.</small>`;
    $("pieLegend").innerHTML = d.list.map(s => `<button type="button" class="rowbtn" data-pie="${s.i}"><span><i class="sw" style="background:${s.color}"></i>${esc(s.label)}</span><b>${Math.round(s.pct)}% · ${fmt(s.v)}</b></button>`).join("");
  }
  function pieHover(i) {
    const d = OV.pieD; if (!d) return;
    document.querySelectorAll("#pieSvg .sl").forEach(x => x.classList.toggle("hi", +x.dataset.pie === i));
    document.querySelectorAll("#pieLegend .rowbtn").forEach(x => x.classList.toggle("on", +x.dataset.pie === i));
    const s = d.list[i], fmt = v => d.money_ ? money(v) : v + (v === 1 ? " order" : " orders");
    if (s) $("pieCap").innerHTML = `<b style="color:${s.color}">${esc(s.label)}</b><span class="pv">${fmt(s.v)} · ${s.pct.toFixed(1)}%</span><small>${s.rows.length} order${s.rows.length === 1 ? "" : "s"}. Tap to see them.</small>`;
  }
  function pieClick(i) {
    const d = OV.pieD, s = d && d.list[i]; if (!s) return;
    const mode = OV.pie || "cat";
    if (mode === "item" && s.item) return openItem(s.item);
    if (mode === "room" && s.room) return openRoom(s.room);
    openSheet({ title: s.label, sub: `${PIE_MODES[mode]}: ${s.pct.toFixed(1)}% of the total`, stats: stats4(s.rows), rows: s.rows, csv: "slice-" + s.label.replace(/\W+/g, "-") });
  }
  try { OV.pie = localStorage.getItem("pieMode") || "cat"; } catch (e) { OV.pie = "cat"; }
  $("pieMode").addEventListener("click", e => { const b = e.target.closest("button[data-pm]"); if (!b) return; OV.pie = b.dataset.pm; try { localStorage.setItem("pieMode", OV.pie); } catch (er) {} renderPies(); });

  // ---------- what drives your sales (80/20) ----------
  function renderPareto() {
    const c = OV.ctx; if (!c) return;
    const arr = Object.entries(c.tally).map(([n, t]) => [n, t.v]).sort((a, b) => b[1] - a[1]), tot = arr.reduce((s, x) => s + x[1], 0);
    if (!tot) { $("pareto").innerHTML = `<p class="muted">No sales in this period.</p>`; return; }
    let cum = 0; const top = arr.slice(0, 12).map(([n, v]) => { cum += v; return { n, v, cum: cum / tot }; });
    let k = 0, cc = 0; for (const [, v] of arr) { cc += v; k++; if (cc / tot >= .8) break; }
    const W = 400, H = 170, L = 4, B = 22, T = 8, bw = (W - L * 2) / top.length, mx = top[0].v;
    const bars = top.map((x, i) => `<rect class="pb" data-pr="${i}" x="${(L + i * bw + 3).toFixed(1)}" y="${(T + (H - B - T) * (1 - x.v / mx)).toFixed(1)}" width="${(bw - 6).toFixed(1)}" height="${((H - B - T) * x.v / mx).toFixed(1)}" rx="4"/>`).join("");
    const pts = top.map((x, i) => `${(L + i * bw + bw / 2).toFixed(1)},${(T + (H - B - T) * (1 - x.cum)).toFixed(1)}`).join(" ");
    const dots = top.map((x, i) => `<circle class="pd" data-pr="${i}" cx="${(L + i * bw + bw / 2).toFixed(1)}" cy="${(T + (H - B - T) * (1 - x.cum)).toFixed(1)}" r="3.5"/>`).join("");
    $("pareto").innerHTML = `<p class="pareto-h"><b>${k}</b> of ${arr.length} item${arr.length === 1 ? "" : "s"} bring in 80% of your sales.</p>
      <svg viewBox="0 0 ${W} ${H}" class="pareto"><line x1="${L}" x2="${W - L}" y1="${T + (H - B - T) * .2}" y2="${T + (H - B - T) * .2}" class="gl"/>${bars}<polyline points="${pts}" class="pl"/>${dots}</svg>
      <p class="heatcap" id="parCap">Bars are sales per item. The line is the running total. Touch an item.</p>`;
    OV.par = top;
  }
  // ---------- often bought together ----------
  function renderPairs() {
    const c = OV.ctx; if (!c) return; const m = new Map();
    c.rows.forEach(r => { const ns = [...new Set(r.items.map(i => i.name))].sort(); for (let a = 0; a < ns.length; a++) for (let b = a + 1; b < ns.length; b++) { const k = ns[a] + "\u0001" + ns[b], t = m.get(k) || { a: ns[a], b: ns[b], rows: [] }; t.rows.push(r); m.set(k, t); } });
    const list = [...m.values()].sort((x, y) => y.rows.length - x.rows.length).slice(0, 5); OV.pairs = list;
    $("pairs").innerHTML = list.length ? list.map((p, i) => `<button type="button" class="rowbtn" data-pair="${i}"><span>${esc(p.a)} <small>+</small> ${esc(p.b)}</span><b>${p.rows.length} order${p.rows.length === 1 ? "" : "s"}</b></button>`).join("") + `<p class="muted small">Tip: put these side by side, or make an offer code for the pair.</p>` : `<p class="muted">No order in this period has two different items yet.</p>`;
  }
  // ---------- period comparison ----------
  function renderCompare() {
    const c = OV.ctx; if (!c) return;
    const pr = sum(c.prev, "rev"), pn = c.prev.length, pq = sum(c.prev, "qty"), pa = pn ? Math.round(pr / pn) : 0;
    const row = (m, l, a, b, mny) => { const d = b ? Math.round((a - b) / b * 100) : null; return `<button type="button" class="cmprow" data-metric="${m}"><span>${l}</span><b>${mny ? money(a) : a}</b><small>${mny ? money(b) : b}</small><em class="delta ${d === null ? "flat" : d >= 0 ? "up" : "down"}">${d === null ? "new" : (d >= 0 ? "▲ " : "▼ ") + Math.abs(d) + "%"}</em></button>`; };
    $("compare").innerHTML = `<div class="cmphead"><span></span><b>Now</b><small>Before</small><span></span></div>` + row("revenue", "Revenue", c.rev, pr, true) + row("orders", "Orders", c.n, pn) + row("avg", "Average order", c.avg, pa, true) + row("items", "Items sold", c.qty, pq) + `<p class="muted small">Tap a row to show it on the main chart.</p>`;
  }
  // ---------- today's pace: cumulative sales through the day ----------
  async function renderPace() {
    const box = $("pace"); if (!box) return;
    const st = new Date(); st.setHours(0, 0, 0, 0); const from = new Date(st.getTime() - 7 * DAY);
    let list = []; try { const r = await sb.from("orders").select("total,paid_at").in("status", ["paid", "delivered"]).gte("paid_at", from.toISOString()); list = r.data || []; } catch (e) {}
    const day = d => Math.round((st - new Date(new Date(d).setHours(0, 0, 0, 0))) / DAY);   // 0 = today
    const per = Array.from({ length: 8 }, () => Array(24).fill(0));
    list.forEach(o => { const t = new Date(o.paid_at), k = day(t); if (k >= 0 && k <= 7) per[k][t.getHours()] += o.total; });
    const cum = a => a.map((_, i) => a.slice(0, i + 1).reduce((s, x) => s + x, 0));
    const today = cum(per[0]), yest = cum(per[1]), avg = Array.from({ length: 24 }, (_, h) => { let s = 0; for (let k = 1; k <= 7; k++) s += cum(per[k])[h]; return Math.round(s / 7); });
    const nowH = new Date().getHours(), W = 400, H = 170, L = 4, R = 4, T = 10, B = 20, mx = Math.max(...today, ...yest, ...avg, 1);
    const X = h => L + h / 23 * (W - L - R), Y = v => T + (H - T - B) * (1 - v / mx);
    const path = (a, to) => a.slice(0, to + 1).map((v, h) => (h ? "L" : "M") + X(h).toFixed(1) + " " + Y(v).toFixed(1)).join(" ");
    const diff = today[nowH] - yest[nowH];
    OV.pace = { today, yest, avg, nowH, X, W, H, T, B };
    box.innerHTML = `<p class="pareto-h">${today[nowH] || yest[nowH] ? (diff >= 0 ? `You are <b style="color:var(--ok)">${money(diff)} ahead</b> of yesterday at this time.` : `You are <b style="color:var(--danger)">${money(-diff)} behind</b> yesterday at this time.`) : "Sales will show here as the day goes on."}</p>
      <svg viewBox="0 0 ${W} ${H}" class="pace" id="paceSvg"><line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="gl"/>
        <path d="${path(avg, 23)}" class="pa-avg"/><path d="${path(yest, 23)}" class="pa-y"/><path d="${path(today, nowH)}" class="pa-t"/>
        <circle cx="${X(nowH).toFixed(1)}" cy="${Y(today[nowH]).toFixed(1)}" r="4.5" class="pa-dot"/>
        <line id="paceX" class="xh" y1="${T}" y2="${H - B}" hidden/>
        ${[0, 6, 12, 18, 23].map(h => `<text x="${X(h)}" y="${H - 5}" text-anchor="${h === 0 ? "start" : h === 23 ? "end" : "middle"}" class="ax">${hrl(h)}</text>`).join("")}
        <rect x="0" y="0" width="${W}" height="${H}" fill="transparent" id="paceHit"/></svg>
      <div class="fc-leg"><span><i class="a"></i> Today</span><span><i class="y"></i> Yesterday</span><span><i class="g"></i> 7-day average</span></div>
      <p class="heatcap" id="paceCap">Slide across the chart to compare any hour.</p>`;
    const hit = $("paceHit"), cap = $("paceCap");
    const at = e => { const r = hit.getBoundingClientRect(), h = Math.max(0, Math.min(23, Math.round((e.clientX - r.left) / r.width * W / (W) * 23 + ((L / W) * 0)))); const x = $("paceX"); x.hidden = false; x.setAttribute("x1", X(h)); x.setAttribute("x2", X(h)); cap.innerHTML = `<b>${hrl(h)}</b> · Today ${h <= nowH ? money(today[h]) : "–"} · Yesterday ${money(yest[h])} · Average ${money(avg[h])}`; };
    hit.addEventListener("pointermove", at); hit.addEventListener("pointerdown", at);
  }
  $("tab-overview").addEventListener("pointerover", e => {
    const p = e.target.closest("[data-pie]"); if (p) pieHover(+p.dataset.pie);
    const r = e.target.closest("[data-pr]"), cap = $("parCap");
    if (r && cap && OV.par) { const x = OV.par[+r.dataset.pr]; document.querySelectorAll("#pareto [data-pr]").forEach(el => el.classList.toggle("hi", el.dataset.pr === r.dataset.pr)); cap.innerHTML = `<b>${esc(x.n)}</b> · ${money(x.v)} · running total ${Math.round(x.cum * 100)}%`; }
  });
  $("tab-overview").addEventListener("click", e => {
    const p = e.target.closest("[data-pie]"); if (p) return pieClick(+p.dataset.pie);
    const r = e.target.closest("[data-pr]"); if (r && OV.par) return openItem(OV.par[+r.dataset.pr].n);
    const pr = e.target.closest("[data-pair]"); if (pr && OV.pairs) { const x = OV.pairs[+pr.dataset.pair]; openSheet({ title: x.a + " + " + x.b, sub: "Orders that include both", stats: stats4(x.rows), rows: x.rows, csv: "pair" }); }
  });

  // toolbar: refresh, auto-refresh, export, customize
  let ovTimer = null;
  const setAuto = on => { clearInterval(ovTimer); if (on) ovTimer = setInterval(() => { if (!document.hidden && !$("tab-overview").hidden && can("revenue")) { renderOverview(true); } }, 30000); };
  try { $("ovAuto").checked = localStorage.getItem("ovAuto") === "1"; setAuto($("ovAuto").checked); } catch (e) {}
  $("ovAuto").onchange = () => { try { localStorage.setItem("ovAuto", $("ovAuto").checked ? "1" : "0"); } catch (e) {} setAuto($("ovAuto").checked); };
  $("ovRefresh").onclick = async e => { const b = e.currentTarget; b.disabled = true; OV.key = ""; await renderOverview(true); b.disabled = false; window.FX.toast("Up to date", "ok"); };
  $("ovExport").onclick = () => {
    const c = OV.ctx; if (!c) return;
    const lines = [["Period", "Revenue", "Orders", "Items", "Average order", "Previous revenue", "Previous orders"].join(",")];
    c.bk.forEach((b, i) => lines.push([q(b.full), c.val.revenue[i], c.val.orders[i], c.val.items[i], c.val.avg[i], c.pval.revenue[i], c.pval.orders[i]].join(",")));
    lines.push(["TOTAL", c.rev, c.n, c.qty, c.avg, sum(c.prev, "rev"), c.prev.length].join(","));
    download(`sales-summary-${ymd(new Date())}.csv`, lines.join("\n"));
  };
  const CARDS = [["forecast", "Forecast"], ["today", "Today and goal"], ["tiles", "Number boxes"], ["insights", "Insight chips"], ["chart", "Main chart"], ["live", "Live orders"], ["speed", "Delivery speed"], ["top", "Top sellers"], ["cat", "By category"], ["mix", "Sales mix"], ["pies", "Pie charts"], ["pace", "Today's pace"], ["compare", "Period comparison"], ["pareto", "What drives sales"], ["pairs", "Bought together"], ["dow", "Best days of the week"], ["heat", "When guests order"], ["rooms", "Top rooms"], ["hours", "Busiest hours"], ["stockfc", "Stock forecast"], ["coupons", "Offer codes used"], ["low", "Running low"], ["latest", "Latest paid orders"]];
  const hiddenCards = () => { try { return new Set(JSON.parse(localStorage.getItem("ovHidden") || "[]")); } catch (e) { return new Set(); } };
  function applyCards() {
    const h = hiddenCards();
    document.querySelectorAll("#tab-overview [data-card]").forEach(el => el.classList.toggle("card-off", h.has(el.dataset.card) || (el.id === "cardSpeed" && h.has("speed"))));
  }
  $("cardSpeed").dataset.card = "speed";
  $("ovCustomize").onclick = () => {
    const h = hiddenCards();
    openSheet({ title: "Customize overview", sub: "Choose which cards you want to see. This is saved on this device only.",
      extra: CARDS.map(([k, n]) => `<label class="feat-row"><span><b>${n}</b></span><input type="checkbox" class="switch" data-card-toggle="${k}" ${h.has(k) ? "" : "checked"}></label>`).join("") + `<div class="modal-actions"><button type="button" class="btn small" id="cardsAll">Show everything</button></div>` });
  };
  $("sheetBg").addEventListener("change", e => {
    const t = e.target.closest("[data-card-toggle]"); if (!t) return;
    const h = hiddenCards(); t.checked ? h.delete(t.dataset.cardToggle) : h.add(t.dataset.cardToggle);
    try { localStorage.setItem("ovHidden", JSON.stringify([...h])); } catch (er) {} applyCards();
  });
  $("sheetBg").addEventListener("click", e => {
    if (!e.target.closest("#cardsAll")) return;
    try { localStorage.removeItem("ovHidden"); } catch (er) {} applyCards(); document.querySelectorAll("[data-card-toggle]").forEach(x => { x.checked = true; });
  });
  applyCards();

  // taps on the new cards
  function openCell(d, h) {
    const c = OV.ctx; if (!c) return; const rs = c.rows.filter(r => r.t.getDay() === d && r.t.getHours() === h);
    openSheet({ title: `${DOW[d]}, ${hrl(h)} to ${hrl((h + 1) % 24)}`, sub: "Orders paid in this slot", stats: stats4(rs), rows: rs, csv: `orders-${DOW[d]}-${h}` });
  }
  function openDow(d) {
    const c = OV.ctx; if (!c) return; const rs = c.rows.filter(r => r.t.getDay() === d);
    openSheet({ title: ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"][d], sub: "All orders paid on this weekday in the period", stats: stats4(rs), rows: rs, csv: "orders-" + DOW[d] });
  }
  $("tab-overview").addEventListener("click", e => {
    const d = e.target.closest("[data-dow]"); if (d) return openDow(+d.dataset.dow);
    const cl = e.target.closest("[data-cell]"); if (cl) { const [a, b] = cl.dataset.cell.split("-").map(Number); openCell(a, b); }
    const go = e.target.closest("[data-go]"); if (go && go.classList.contains("rowbtn")) goTab(go.dataset.go);
  });
  $("tab-overview").addEventListener("pointerover", e => {
    const cl = e.target.closest("[data-cell]"), cap = $("whCap");
    if (cl && cap && OV.cell) { const [a, b] = cl.dataset.cell.split("-").map(Number), n = OV.cell[a][b]; cap.textContent = `${DOW[a]} ${hrl(b)} to ${hrl((b + 1) % 24)}: ${n} order${n === 1 ? "" : "s"}`; }
    const dn = e.target.closest("[data-dn]"), dc = $("dc");
    if (dn && dc && OV.mix) { const k = +dn.dataset.dn, m = OV.mix[k]; document.querySelectorAll("#mix .dn").forEach(x => x.classList.toggle("hi", +x.dataset.dn === k)); dc.innerHTML = `<b>${money(m[1])}</b><small>${esc(m[0])} · ${m[2]}%</small>`; }
  });

  ["ovRange", "ovFrom", "ovTo", "ovCat"].forEach(id => $(id).addEventListener("change", () => renderOverview()));
  $("ovMetric").addEventListener("click", e => { const b = e.target.closest("button[data-m]"); if (b) setMetric(b.dataset.m); });

  // =====================================================================
  // ORDERS
  // =====================================================================
  const INFO = {
    paid: "Paid orders that are waiting to be taken to the room. Tap <b>Mark delivered</b> when you have delivered one. These ignore the date filter so nothing gets lost.",
    delivered: "Paid and delivered.",
    cancelled: "Orders you cancelled. If the guest had paid, refund them from your Razorpay dashboard.",
    pending: "<b>What does Unpaid mean?</b> The guest tapped Pay but never finished paying: they closed the payment window, the payment failed, or their connection dropped. <b>No money was taken and your stock was not reduced</b>, so these are not real orders. They are safe to delete.",
    all: "Everything, including unpaid attempts that never completed.",
  };
  const LABEL = { paid: "To deliver", delivered: "Delivered", cancelled: "Cancelled", pending: "Unpaid" };
  const STAGE_LABEL = { received: "New", preparing: "Preparing", on_the_way: "On the way", delivered: "Delivered" };
  const NEXT = { received: ["preparing", "Start preparing"], preparing: ["on_the_way", "Out for delivery"], on_the_way: ["delivered", "Mark delivered"] };
  const starsText = n => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
  async function setStage(id, to) {
    const { error } = await sb.rpc("set_order_stage", { p_id: id, p_stage: to });
    if (error) { alert("Could not update: " + error.message + ". Did you run supabase/upgrade-005.sql?"); return false; }
    window.FX.buzz(15); OV.key = ""; await loadOrders(); pollNew(); if (!$("board").hidden) loadBoard(); return true;
  }

  async function loadOrders() {
    $("oInfo").innerHTML = INFO[oStatus];
    prepCustom("oRange", "oFrom", "oTo", "oCustom", "oCustom2");
    if (!orders.length) $("orderList").innerHTML = [0, 1, 2].map(i => `<div class="order glass skelo" style="--i:${i}"><div class="sk" style="width:40%"></div><div class="sk"></div><div class="sk" style="width:70%"></div></div>`).join("");
    let q = sb.from("orders").select(ITEMS_SELECT).limit(1000);
    if (oStatus !== "all") q = q.eq("status", oStatus);
    if (oStatus !== "paid") {
      const rg = rangeFor($("oRange").value, $("oFrom"), $("oTo"));
      if (rg && rg.from) q = q.gte("created_at", rg.from.toISOString());
      if (rg && rg.to) q = q.lt("created_at", rg.to.toISOString());
    }
    const sort = $("oSort").value;
    q = sort === "old" ? q.order("created_at", { ascending: true }) : sort === "high" ? q.order("total", { ascending: false }) : sort === "low" ? q.order("total", { ascending: true }) : q.order("created_at", { ascending: false });
    const { data, error } = await q;
    if (error) { $("orderList").innerHTML = `<p class="err">Could not load orders: ${esc(error.message)}. Check that your email is in the admins table.</p>`; return; }
    orders = data; sel = new Set([...sel].filter(id => orders.some(o => o.id === id)));
    renderOrders();
  }

  const pendingDel = new Set();
  function undoToast(msg, onUndo) {
    const box = document.getElementById("fxToasts") || (() => { const b = document.createElement("div"); b.id = "fxToasts"; document.body.appendChild(b); return b; })();
    const t = document.createElement("div"); t.className = "fx-toast glass-2 undo"; t.innerHTML = `<span></span> <button type="button" class="undobtn">Undo</button>`; t.firstChild.textContent = msg;
    box.appendChild(t); const kill = () => { t.classList.add("out"); setTimeout(() => t.remove(), 400); };
    t.querySelector("button").onclick = () => { onUndo(); kill(); }; setTimeout(kill, 6000);
  }
  const shown = () => {
    const q = $("oSearch").value.trim().toLowerCase();
    const base = orders.filter(o => !pendingDel.has(o.id));
    return q ? base.filter(o => String(o.order_no).includes(q) || o.room.toLowerCase().includes(q) || (o.customer_name || "").toLowerCase().includes(q) || (o.phone || "").includes(q)) : base;
  };

  const dueAt = iso => new Date(iso).toLocaleTimeString("en-IN", { timeZone: S.timezone || "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
  function renderOrders() {
    const list = shown();
    $("orderList").innerHTML = list.length ? list.map(o => {
      const when = new Date(o.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
      const waBad = (o.status === "paid" || o.status === "delivered") && o.wa_status && o.wa_status !== "sent";
      const named = o.customer_name && o.customer_name !== "Guest";
      return `<article class="order s-${o.status} glass fx-spot${selecting ? " sel-on" : ""}${sel.has(o.id) ? " picked" : ""}" data-oid="${o.id}">
        ${selecting ? `<div class="pick"><input type="checkbox" data-pick="${o.id}" ${sel.has(o.id) ? "checked" : ""} aria-label="Select order ${o.order_no}"></div>` : ""}
        <div class="main">
          <div class="order-top"><div><h3><span class="roombig">Room ${esc(o.room)}</span> #${o.order_no}</h3><div class="when">${when}${named ? " · " + esc(o.customer_name) : ""}</div>${o.deliver_at && o.status === "paid" ? `<div class="due">⏰ Deliver at ${dueAt(o.deliver_at)}</div>` : ""}</div>
          <span class="pill ${o.status}">${o.status === "paid" ? STAGE_LABEL[o.stage || "received"] : LABEL[o.status]}</span></div>
          <ul>${(o.order_items || []).map(i => `<li><span>${i.qty} × ${esc(i.name)}</span><span>${money(i.price * i.qty)}</span></li>`).join("")}</ul>
          <div class="who">${o.phone ? `Phone: <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a><br>` : ""}${o.note ? `Guest note: ${esc(o.note)}<br>` : ""}${o.admin_note ? `<i>Staff note: ${esc(o.admin_note)}</i>` : ""}</div>
          ${o.rating && F("ratings") ? `<div class="ratingline"><span class="stars-s">${starsText(o.rating)}</span>${o.feedback ? " " + esc(o.feedback) : ""}</div>` : ""}
          ${o.discount ? `<div class="who">Offer ${esc(o.coupon || "")}: − ${money(o.discount)}</div>` : ""}
          ${waBad ? `<div class="warn">WhatsApp alert did not send. ${esc(o.wa_status)}</div>` : ""}
          <div class="order-foot"><b>${money(o.total)}</b><div class="row-btns"><button class="btn small" data-detail="${o.id}">Details</button>${o.status === "paid" && can("orders") ? (() => { const n = NEXT[o.stage || "received"]; return n ? `<button class="btn small primary" data-stage="${n[0]}" data-oid2="${o.id}">${n[1]}</button>` : ""; })() : ""}</div></div>
        </div></article>`;
    }).join("") : `<p class="muted">Nothing here.</p>`;
    $("oCount").textContent = `${list.length} order${list.length === 1 ? "" : "s"} shown` + (sel.size ? ` · ${sel.size} selected` : "");
    $("selBar").hidden = !selecting; $("selMode").hidden = selecting || !can("delete");
    $("selBar").style.top = (document.querySelector("header.top").offsetHeight + 22) + "px";
    $("delSel").disabled = !sel.size; $("delSel").textContent = sel.size ? `Delete selected (${sel.size})` : "Delete selected";
    $("oAll").checked = list.length > 0 && list.every(o => sel.has(o.id));
  }

  $("oStatus").addEventListener("click", e => {
    const b = e.target.closest("button[data-s]"); if (!b) return;
    oStatus = b.dataset.s; sel.clear(); document.querySelectorAll("#oStatus button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); loadOrders();
  });
  ["oRange", "oFrom", "oTo", "oSort"].forEach(id => $(id).addEventListener("change", loadOrders));
  $("oSearch").oninput = renderOrders;
  $("refresh").onclick = () => { loadOrders(); pollNew(); OV.key = ""; };
  const setSelecting = on => { selecting = on; if (!on) sel.clear(); renderOrders(); };
  $("selMode").onclick = () => setSelecting(true);
  $("selDone").onclick = () => setSelecting(false);
  $("oAll").onchange = () => { shown().forEach(o => $("oAll").checked ? sel.add(o.id) : sel.delete(o.id)); renderOrders(); };
  $("soundOn").onchange = () => { try { localStorage.setItem("sound", $("soundOn").checked ? "1" : "0"); } catch (e) {} if ($("soundOn").checked) beep(); };

  $("orderList").addEventListener("change", e => {
    const p = e.target.closest("[data-pick]"); if (!p) return;
    p.checked ? sel.add(p.dataset.pick) : sel.delete(p.dataset.pick); renderOrders();
  });
  $("orderList").addEventListener("click", async e => {
    if (selecting && !e.target.closest("button,a,input")) {
      const card = e.target.closest("[data-oid]"); if (card) { const id = card.dataset.oid; sel.has(id) ? sel.delete(id) : sel.add(id); renderOrders(); }
      return;
    }
    const d = e.target.closest("[data-detail]"); if (d) return openOrder(d.dataset.detail);
    const st = e.target.closest("[data-stage]"); if (st) { await busy(st, () => setStage(st.dataset.oid2, st.dataset.stage)); return; }
    const b = e.target.closest("[data-deliver]"); if (!b) return;
    await busy(b, () => markDelivered(b.dataset.deliver));
  });

  // ----- swipe on order cards: right = next step, left = details (touch and pen) -----
  (function swipe() {
    const list = $("orderList"); let st = null;
    const reset = (card, fly) => { card.style.transition = "transform .45s cubic-bezier(.34,1.56,.64,1)"; card.style.transform = fly ? `translateX(${fly}px)` : ""; card.classList.remove("swiping", "sw-go"); card.removeAttribute("data-hint"); setTimeout(() => { card.style.transition = ""; }, 480); };
    list.addEventListener("pointerdown", e => {
      if (!F("swipe") || selecting || e.pointerType === "mouse") return;
      const card = e.target.closest(".order"); if (!card || e.target.closest("button,a,input,textarea,select,label")) return;
      st = { card, x: e.clientX, y: e.clientY, id: e.pointerId, lock: false, dx: 0, next: card.querySelector("[data-stage]") };
    });
    list.addEventListener("pointermove", e => {
      if (!st || e.pointerId !== st.id) return;
      const dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.lock) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { st = null; return; }
        if (Math.abs(dx) < 12) return;
        st.lock = true; st.card.classList.add("swiping"); st.card.style.transition = "none";
        try { st.card.setPointerCapture(e.pointerId); } catch (x) {}
      }
      let d = dx; if (d > 0 && !st.next) d = d * .15;            // nothing to advance: resist
      d = Math.max(-170, Math.min(170, d)); st.dx = d;
      st.card.style.transform = `translateX(${d}px)`;
      const go = (d > 90 && st.next) || d < -90;
      if (go !== st.card.classList.contains("sw-go")) { st.card.classList.toggle("sw-go", go); if (go) window.FX.buzz(10); }
      st.card.setAttribute("data-hint", d > 6 && st.next ? "→ " + st.next.textContent.trim() : d < -6 ? "Details ←" : "");
      st.card.dataset.dir = d > 0 ? "r" : "l";
    });
    const end = async e => {
      if (!st || e.pointerId !== st.id) return;
      const { card, dx, next, lock } = st; st = null; if (!lock) return;
      if (dx > 90 && next) { reset(card, 0); await busy(next, () => setStage(next.dataset.oid2, next.dataset.stage)); }
      else if (dx < -90) { reset(card, 0); openOrder(card.dataset.oid); }
      else reset(card, 0);
    };
    list.addEventListener("pointerup", end); list.addEventListener("pointercancel", end);
  })();

  // ----- search and jump bar: press / or Ctrl+K -----
  (function cmdk() {
    const box = $("cmdk"), inp = $("cmdIn"), listEl = $("cmdList"); let items = [], at = 0;
    const tabNames = { overview: "Overview", orders: "Orders", products: "Products", categories: "Categories", offers: "Offers", rooms: "Rooms", settings: "Settings" };
    function build(q) {
      q = q.trim().toLowerCase(); const out = [];
      const has = (...s) => !q || s.join(" ").toLowerCase().includes(q);
      TABS.filter(t => !VISIBLE.length || VISIBLE.includes(t)).forEach(t => { if (has(tabNames[t], "go to tab")) out.push({ ic: "→", t: "Go to " + tabNames[t], go: () => goTab(t) }); });
      const acts = [["↻", "Refresh orders", () => { goTab("orders"); loadOrders(); pollNew(); }], ["▦", "Open live board", () => !$("boardOpen").hidden && $("boardOpen").click()], ["◐", "Switch light or dark", () => document.querySelector(".themebtn") && document.querySelector(".themebtn").click()]];
      acts.forEach(a => { if (has(a[1], "action")) out.push({ ic: a[0], t: a[1], go: a[2] }); });
      if (q) {
        orders.filter(o => String(o.order_no) === q.replace("#", "") || o.room.toLowerCase() === q || (o.customer_name || "").toLowerCase().includes(q)).slice(0, 5)
          .forEach(o => out.push({ ic: "🧾", t: `Order #${o.order_no} · Room ${o.room}`, s: money(o.total) + " · " + (o.status === "paid" ? STAGE_LABEL[o.stage || "received"] : LABEL[o.status]), go: () => { goTab("orders"); openOrder(o.id); } }));
        products.filter(p => (p.name + " " + p.category).toLowerCase().includes(q)).slice(0, 6)
          .forEach(p => out.push({ ic: "🛍", t: p.name, s: p.category + " · stock " + p.stock, go: () => { goTab("products"); openProduct(p); } }));
        if (/^\d{1,5}$/.test(q)) out.push({ ic: "🛏", t: "Orders for room " + q, go: () => { goTab("orders"); $("oSearch").value = q; renderOrders(); } });
      }
      return out.slice(0, 12);
    }
    function paint() {
      items = build(inp.value); at = Math.min(at, Math.max(0, items.length - 1));
      listEl.innerHTML = items.length ? items.map((x, i) => `<button type="button" role="option" class="cmditem${i === at ? " on" : ""}" data-i="${i}"><span class="ic">${x.ic}</span><span class="tt">${esc(x.t)}${x.s ? `<small>${esc(x.s)}</small>` : ""}</span></button>`).join("") : `<p class="muted pad">Nothing found.</p>`;
    }
    function open() { if (!F("cmdk")) return; box.hidden = false; inp.value = ""; at = 0; paint(); setTimeout(() => inp.focus(), 30); }
    const close = () => { box.hidden = true; };
    const run = i => { const x = items[i]; if (!x) return; close(); window.FX.buzz(8); x.go(); };
    $("cmdBtn").onclick = open;
    inp.addEventListener("input", () => { at = 0; paint(); });
    listEl.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) run(+b.dataset.i); });
    box.addEventListener("click", e => { if (e.target === box) close(); });
    document.addEventListener("keydown", e => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName);
      if (box.hidden) { if ((e.key === "/" && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) { e.preventDefault(); open(); } return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); at = Math.min(items.length - 1, at + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, at - 1); paint(); }
      else if (e.key === "Enter") { e.preventDefault(); run(at); }
    }, true);
  })();

  // ----- pull down on the Orders tab to refresh (phones) -----
  (function pull() {
    const el = $("ptr"); let y0 = null, d = 0;
    addEventListener("touchstart", e => { y0 = (F("pull_refresh") && !$("tab-orders").hidden && scrollY <= 0 && !document.documentElement.classList.contains("lock")) ? e.touches[0].clientY : null; d = 0; }, { passive: true });
    addEventListener("touchmove", e => {
      if (y0 == null) return; d = e.touches[0].clientY - y0; if (d <= 8) { el.hidden = true; return; }
      el.hidden = false; const p = Math.min(1, d / 90); el.style.transform = `translate(-50%,${Math.min(d, 110) * .6}px)`; el.style.opacity = p; el.classList.toggle("ready", d > 90);
      el.querySelector("span").textContent = d > 90 ? "Release to refresh" : "Pull to refresh";
    }, { passive: true });
    addEventListener("touchend", async () => {
      if (y0 == null) return; const go = d > 90; y0 = null;
      if (go) { el.classList.add("spin"); el.querySelector("span").textContent = "Refreshing"; window.FX.buzz(12); OV.key = ""; await Promise.all([loadOrders(), pollNew()]); }
      el.classList.remove("spin", "ready"); el.hidden = true; el.style.transform = "";
    });
  })();

  // ----- live board: drag an order card to another column -----
  (function boardDrag() {
    const board = $("board"); let s = null, ghost = null;
    const colAt = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest("[data-col]"); };
    board.addEventListener("pointerdown", e => {
      if (!F("board_drag") || e.target.closest("button")) return;
      const card = e.target.closest(".bcard"); if (!card) return;
      s = { card, id: card.dataset.bid, from: card.closest("[data-col]").dataset.col, x: e.clientX, y: e.clientY, on: false, pid: e.pointerId, t: e.pointerType };
      if (e.pointerType !== "mouse") s.timer = setTimeout(() => start(e.clientX, e.clientY), 260);
    });
    function start(x, y) {
      if (!s || s.on) return; s.on = true; window.FX.buzz(10);
      const r = s.card.getBoundingClientRect(); ghost = s.card.cloneNode(true); ghost.classList.add("ghost");
      ghost.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;z-index:300;pointer-events:none;transform:rotate(2deg) scale(1.03);box-shadow:0 20px 50px rgba(0,0,0,.35)`;
      document.body.appendChild(ghost); s.ox = x - r.left; s.oy = y - r.top; s.card.style.opacity = ".3"; board.classList.add("dragging");
    }
    addEventListener("pointermove", e => {
      if (!s || e.pointerId !== s.pid) return;
      if (!s.on) { if (s.t === "mouse" && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6) start(e.clientX, e.clientY); else if (s.t !== "mouse" && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) { clearTimeout(s.timer); s = null; } return; }
      e.preventDefault(); ghost.style.left = e.clientX - s.ox + "px"; ghost.style.top = e.clientY - s.oy + "px";
      const c = colAt(e.clientX, e.clientY); board.querySelectorAll("[data-col]").forEach(x => x.classList.toggle("drop", x === c && x.dataset.col !== s.from));
    }, { passive: false });
    const end = async e => {
      if (!s || e.pointerId !== s.pid) return; clearTimeout(s.timer); const m = s; s = null;
      if (!m.on) return; ghost.remove(); ghost = null; board.classList.remove("dragging"); m.card.style.opacity = "";
      const c = colAt(e.clientX, e.clientY); board.querySelectorAll(".drop").forEach(x => x.classList.remove("drop"));
      if (c && c.dataset.col !== m.from) await setStage(m.id, c.dataset.col);
    };
    addEventListener("pointerup", end); addEventListener("pointercancel", end);
  })();

  async function markDelivered(id) {
    const { error } = await sb.rpc("deliver_order", { p_id: id });
    if (error) { alert("Could not update: " + error.message); return false; }
    OV.key = ""; await loadOrders(); pollNew(); return true;
  }

  // ----- CSV -----
  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv" })); a.download = name; a.click();
  }
  const q = s => { let t = String(s ?? ""); if (/^[=+\-@\t\r]/.test(t) && isNaN(Number(t))) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  function ordersCsv(list, name) {
    const rows = [["Order", "Date", "Status", "Room", "Name", "Phone", "Items", "Total", "Payment ID", "Staff note"].join(",")];
    list.forEach(o => rows.push([o.order_no, q(new Date(o.created_at).toLocaleString("en-IN")), o.status, q(o.room), q(o.customer_name), q(o.phone),
      q((o.order_items || []).map(i => `${i.qty} x ${i.name}`).join("; ")), o.total, q(o.razorpay_payment_id), q(o.admin_note)].join(",")));
    download(`${name}-${ymd(new Date())}.csv`, rows.join("\n"));
  }
  $("exportCsv").onclick = () => ordersCsv(sel.size ? shown().filter(o => sel.has(o.id)) : shown(), "orders");
  $("exportProducts").onclick = () => {
    const rows = [["Name", "Category", "Size", "Price", "Stock", "Shown in shop", "Description"].join(",")];
    products.forEach(p => rows.push([q(p.name), q(p.category), q(p.unit), p.price, p.stock, p.active ? "yes" : "no", q(p.description)].join(",")));
    download(`products-${ymd(new Date())}.csv`, rows.join("\n"));
  };

  // ----- order detail -----
  function openOrder(id) {
    const o = orders.find(x => x.id === id) || OV.all.find(x => x.id === id); if (!o) return; openId = id; show($("odErr"), "");
    $("odTitle").textContent = `Order #${o.order_no} · Room ${o.room}`;
    $("odStatus").innerHTML = `<span class="pill ${o.status}">${LABEL[o.status]}</span> <span class="muted small">Placed ${new Date(o.created_at).toLocaleString("en-IN")}${o.delivered_at ? " · Delivered " + new Date(o.delivered_at).toLocaleString("en-IN") : ""}</span>`;
    $("odReceipt").innerHTML = window.receiptHTML(o, S);
    $("odPhone").innerHTML = o.phone ? `<a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : "Not given";
    $("odNote").value = o.admin_note || "";
    $("odDeliver").hidden = o.status !== "paid";
    $("odCancelBox").hidden = !(can("cancel") && (o.status === "paid" || o.status === "delivered"));
    const canRefund = F("refunds") && can("cancel") && (o.status === "paid" || o.status === "delivered") && !o.refund_id && o.razorpay_payment_id;
    $("odRefund").hidden = !canRefund; $("odRefundHelp").hidden = !!o.refund_id;
    $("odRefunded").hidden = !(o.refund_id && o.refund_id !== "pending"); $("odRefunded").textContent = o.refund_id ? `Refunded on Razorpay (${o.refund_id}).` : "";
    $("odCancelBox").hidden = $("odCancelBox").hidden && !(o.refund_id);
    $("odCancel").hidden = o.status === "cancelled"; $("odRestock").closest("label").hidden = o.status === "cancelled";
    $("odResend").hidden = !(can("orders") && (o.status === "paid" || o.status === "delivered"));
    $("odPdf").hidden = o.status === "pending"; $("odSlip").hidden = o.status === "pending";
    openModal("orderBg");
  }
  const cur = () => orders.find(x => x.id === openId) || OV.all.find(x => x.id === openId);
  $("odSaveNote").onclick = e => busy(e.currentTarget, async () => {
    const o = cur(); if (!o) return;
    const { error } = await sb.rpc("set_order_note", { p_id: o.id, p_note: $("odNote").value.trim() });
    if (error) return show($("odErr"), "Could not save the note: " + error.message + ". Did you run supabase/upgrade-004.sql?");
    o.admin_note = $("odNote").value.trim(); renderOrders(); show($("odErr"), "");
  });
  $("odPdf").onclick = () => { const o = cur(); if (o) window.downloadReceiptPdf(o, S); };
  $("odSlip").onclick = () => { const o = cur(); if (o) window.printSlip(o, S); };
  $("odDeliver").onclick = e => busy(e.currentTarget, async () => { const o = cur(); if (o && await markDelivered(o.id)) closeModals(); });
  $("odResend").onclick = e => busy(e.currentTarget, async () => {
    const o = cur(); if (!o) return;
    try { const r = await api("/api/resend", { id: o.id }); show($("odErr"), ""); window.FX.toast(r.ok ? "WhatsApp message sent again" : "WhatsApp failed: " + r.wa, r.ok ? "ok" : "bad"); }
    catch (err) { show($("odErr"), err.message); }
  });
  $("odRefund").onclick = e => busy(e.currentTarget, async () => {
    const o = cur(); if (!o) return;
    if (!confirm(`Refund Rs ${o.total} to the guest for order #${o.order_no} and cancel it? This cannot be undone.`)) return;
    try { await api("/api/refund", { id: o.id }); } catch (err) { return show($("odErr"), err.message); }
    OV.key = ""; closeModals(); window.FX.toast("Refund started on Razorpay", "ok"); await Promise.all([loadOrders(), loadProducts(), pollNew()]);
  });
  $("odCancel").onclick = e => busy(e.currentTarget, async () => {
    const o = cur(); if (!o) return;
    if (!confirm(`Cancel order #${o.order_no}? This cannot be undone. Remember to refund the guest in Razorpay.`)) return;
    const { error } = await sb.rpc("cancel_order", { p_id: o.id, p_restock: $("odRestock").checked });
    if (error) return show($("odErr"), "Could not cancel: " + error.message + ". Did you run supabase/upgrade-002.sql?");
    OV.key = ""; closeModals(); await Promise.all([loadOrders(), loadProducts(), pollNew()]);
  });

  // ----- delete (selected orders, or a date range) -----
  let del = { kind: "selected", targets: [], timer: null };
  const STATUS_SETS = { pending: ["pending"], delivered: ["delivered"], cancelled: ["cancelled"], finished: ["pending", "delivered", "cancelled"], everything: ["pending", "paid", "delivered", "cancelled"] };

  function rangeBounds() {
    const f = parseDay($("dFrom").value), t = parseDay($("dTo").value);
    return f && t && t >= f ? { from: f, to: new Date(t.getTime() + DAY) } : null;
  }
  async function delLoadTargets() {
    if (del.kind === "selected") return orders.filter(o => sel.has(o.id));
    const b = rangeBounds(); if (!b) return null;
    return fetchPaged(() => sb.from("orders").select(ITEMS_SELECT).in("status", STATUS_SETS[$("dStatus").value])
      .gte("created_at", b.from.toISOString()).lt("created_at", b.to.toISOString()).order("created_at").order("id"));
  }
  async function delRefresh() {
    show($("delErr"), ""); $("delGo").disabled = true;
    $("delSummary").textContent = "Counting…";
    let t;
    try { t = await delLoadTargets(); } catch (e) { return show($("delErr"), e.message); }
    if (!t) { $("delSummary").textContent = "Pick a start date and an end date."; del.targets = []; return; }
    del.targets = t;
    const total = t.reduce((s, o) => s + o.total, 0), real = t.filter(o => o.status === "paid" || o.status === "delivered");
    $("delSummary").textContent = t.length ? `${t.length} order${t.length === 1 ? "" : "s"} (${money(total)}) will be deleted for good.` : "No orders match.";
    $("delWarn").hidden = !real.length;
    del.needConfirm = real.length > 0 || t.length > 5;
    $("delConfirmField").hidden = !del.needConfirm; $("delBackup").hidden = !t.length;
    delCheck();
  }
  function delCheck() { $("delGo").disabled = !del.targets.length || (del.needConfirm && $("delConfirm").value.trim().toUpperCase() !== "DELETE"); }
  $("delConfirm").oninput = delCheck;
  ["dStatus", "dFrom", "dTo"].forEach(id => $(id).addEventListener("change", delRefresh));
  $("delBackup").onclick = () => ordersCsv(del.targets, "orders-backup");

  function openDelete(kind) {
    del = { kind, targets: [], needConfirm: false }; $("delConfirm").value = "";
    $("delRangeFields").hidden = kind !== "range";
    $("dFrom").required = $("dTo").required = kind === "range";   // hidden required fields would silently block the form
    $("delTitle").textContent = kind === "range" ? "Delete orders by range" : `Delete ${sel.size} selected order${sel.size === 1 ? "" : "s"}`;
    if (kind === "range") { $("dStatus").value = "pending"; $("dTo").value = ymd(new Date(Date.now() - 30 * DAY)); $("dFrom").value = ymd(new Date(Date.now() - 120 * DAY)); }
    openModal("delBg"); delRefresh();
  }
  $("delSel").onclick = () => openDelete("selected");
  $("delRange").onclick = () => openDelete("range");
  $("delForm").addEventListener("submit", async e => {
    e.preventDefault(); if ($("delGo").disabled) return;
    $("delGo").disabled = true; show($("delErr"), "");
    let count = 0, error = null;
    if (del.kind === "selected" && F("undo_delete") && del.targets.length) {
      const ids = del.targets.map(o => o.id); ids.forEach(id => pendingDel.add(id));
      selecting = false; sel.clear(); closeModals(); renderOrders(); $("delGo").disabled = false;
      const t = setTimeout(async () => {
        const rr = []; for (let i = 0; i < ids.length; i += 100) rr.push(await sb.from("orders").delete({ count: "exact" }).in("id", ids.slice(i, i + 100)));
        ids.forEach(id => pendingDel.delete(id)); OV.key = ""; await loadOrders(); pollNew();
        const bad = rr.find(r => r.error); if (bad) window.FX.toast("Could not delete: " + bad.error.message);
      }, 6000);
      undoToast(`${ids.length} order${ids.length === 1 ? "" : "s"} deleted`, () => { clearTimeout(t); ids.forEach(id => pendingDel.delete(id)); renderOrders(); });
      return;
    }
    if (del.kind === "selected") {
      const ids = del.targets.map(o => o.id);
      for (let i = 0; i < ids.length && !error; i += 100) { const r = await sb.from("orders").delete({ count: "exact" }).in("id", ids.slice(i, i + 100)); error = r.error; count += r.count || 0; }
    } else {
      const b = rangeBounds();
      const r = await sb.from("orders").delete({ count: "exact" }).in("status", STATUS_SETS[$("dStatus").value]).gte("created_at", b.from.toISOString()).lt("created_at", b.to.toISOString());
      error = r.error; count = r.count || 0;
    }
    if (error) { show($("delErr"), error.message); return delCheck(); }
    if (!count) { show($("delErr"), "Nothing was deleted. Run supabase/upgrade-002.sql in Supabase, then try again."); return delCheck(); }
    selecting = false; sel.clear(); OV.key = ""; closeModals(); await loadOrders(); pollNew();
    $("oCount").textContent = `${count} order${count === 1 ? "" : "s"} deleted.`;
  });

  // ----- new-order alert -----
  function beep() {
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)(), o = ac.createOscillator(), g = ac.createGain();
      o.connect(g); g.connect(ac.destination); o.type = "sine"; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.7);
      o.start(); o.stop(ac.currentTime + 0.75);
    } catch (e) {}
  }
  async function pollNew(first) {
    const head = await sb.from("orders").select("id", { count: "exact", head: true }).eq("status", "paid");
    const n = head.count || 0;
    $("toDeliver").hidden = !n; $("toDeliver").textContent = n;
    $("waiting").innerHTML = n ? `<div class="waitbox"><span><b>${n} order${n === 1 ? "" : "s"}</b> waiting to be delivered</span><button class="btn small primary" id="seeWaiting">View</button></div>` : "";
    const ids = await sb.from("orders").select("id").eq("status", "paid").order("paid_at", { ascending: false }).limit(50);
    if (ids.error) return;
    const now = new Set(ids.data.map(x => x.id));
    if (seenPaid && !first) {
      const fresh = [...now].filter(id => !seenPaid.has(id));
      if (fresh.length) {
        if ($("soundOn").checked) beep();
        document.title = `(${fresh.length}) New order · Shop admin`;
        OV.key = ""; loadOrders(); if (!$("tab-overview").hidden) renderOverview();
      }
    }
    seenPaid = now;
  }
  document.addEventListener("click", e => { if (e.target.closest("#seeWaiting")) { oStatus = "paid"; document.querySelectorAll("#oStatus button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.s === "paid"))); goTab("orders"); loadOrders(); } });
  window.addEventListener("focus", () => { document.title = "Shop admin"; });

  // ---------- modals ----------
  function openModal(id) { $(id).classList.add("open"); document.documentElement.classList.add("lock"); }
  function closeModals() { document.querySelectorAll(".modal-bg.open").forEach(m => m.classList.remove("open")); document.documentElement.classList.remove("lock"); }
  ["orderBg", "delBg", "staffBg", "slotBg", "cpBg", "sheetBg"].forEach(id => $(id).addEventListener("mousedown", e => { if (e.target === $(id) || e.target.closest("[data-close]")) closeModals(); }));
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeModals(); });

  // =====================================================================
  // CATEGORIES
  // =====================================================================
  async function loadCats() {
    const { data, error } = await sb.from("categories").select("*").order("sort").order("name");
    if (error) { cats = []; $("catList").innerHTML = `<p class="err">Categories are not set up yet. Run supabase/upgrade-001.sql in Supabase, then refresh.</p>`; return; }
    cats = data; renderCats(); fillCatSelects(); fillOvCats(); renderSlots();
  }
  const catCount = name => products.filter(p => p.category === name).length;
  function renderCats() {
    $("catList").innerHTML = cats.map((c, i) => `
      <div class="crow2 glass${c.active ? "" : " off"}" data-cid="${c.id}">
        <input value="${esc(c.name)}" maxlength="40" aria-label="Category name">
        <details class="trbox cat-tr"><summary>Translations</summary><div class="trgrid">${["te", "ta", "hi"].map(l => `<div class="field"><label>${{ te: "Telugu", ta: "Tamil", hi: "Hindi" }[l]}</label><input data-tl="${l}" maxlength="40" lang="${l}" value="${esc(c.i18n?.[l]?.name || "")}"></div>`).join("")}</div></details>
        <select data-catslot="${c.slot_id || ""}" aria-label="Available during"></select>
        <span class="cnt">${catCount(c.name)} item${catCount(c.name) === 1 ? "" : "s"}</span>
        <button class="btn" data-act="up" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
        <button class="btn" data-act="down" ${i === cats.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
        <button class="btn" data-act="save">Save</button>
        <button class="btn" data-act="toggle">${c.active ? "Hide" : "Show"}</button>
        <button class="btn danger" data-act="del" ${catCount(c.name) ? "disabled title=\"Move or delete its products first\"" : ""}>Delete</button>
      </div>`).join("") || `<p class="muted">No categories yet.</p>`;
    fillSlotSelects();
  }
  $("catList").addEventListener("change", async e => {
    const sel = e.target.closest("select[data-catslot]"); if (!sel) return;
    const c = cats.find(x => x.id === sel.closest("[data-cid]").dataset.cid);
    const { error } = await sb.from("categories").update({ slot_id: sel.value || null }).eq("id", c.id);
    if (error) show($("catErr"), error.message + ". Did you run supabase/upgrade-004.sql?"); else show($("catErr"), "");
    loadCats();
  });
  function fillCatSelects() {
    const cur = $("pCatFilter").value;
    $("pCatFilter").innerHTML = `<option value="">All categories</option>` + cats.map(c => `<option${c.name === cur ? " selected" : ""}>${esc(c.name)}</option>`).join("");
  }
  $("catForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("catErr"), "");
    const name = $("newCat").value.trim(); if (!name) return;
    const { error } = await sb.from("categories").insert({ name, sort: cats.length ? Math.max(...cats.map(c => c.sort)) + 1 : 1 });
    if (error) return show($("catErr"), error.code === "23505" ? "That category already exists." : error.message);
    $("newCat").value = ""; loadCats();
  });
  $("catList").addEventListener("click", async e => {
    const btn = e.target.closest("[data-act]"); if (!btn) return;
    const row = btn.closest("[data-cid]"), c = cats.find(x => x.id === row.dataset.cid), i = cats.indexOf(c);
    show($("catErr"), ""); let err;
    if (btn.dataset.act === "save") {
      const name = row.querySelector("input").value.trim(); if (!name) return;
      const i18n = {}; row.querySelectorAll("[data-tl]").forEach(x => { const v = x.value.trim(); if (v) i18n[x.dataset.tl] = { name: v }; });
      const same = name === c.name && JSON.stringify(i18n) === JSON.stringify(c.i18n || {});
      if (same) return;
      ({ error: err } = await sb.from("categories").update({ name, i18n }).eq("id", c.id));
      if (err && /i18n/.test(err.message || "")) {
        ({ error: err } = await sb.from("categories").update({ name }).eq("id", c.id));
        if (!err && Object.keys(i18n).length) err = { message: "Saved the name, but translations need supabase/upgrade-013.sql to be run in Supabase first." };
      }
      if (!err && name !== c.name) ({ error: err } = await sb.from("products").update({ category: name }).eq("category", c.name));
      if (!err) await loadProducts();
    } else if (btn.dataset.act === "toggle") {
      ({ error: err } = await sb.from("categories").update({ active: !c.active }).eq("id", c.id));
    } else if (btn.dataset.act === "del") {
      if (!confirm(`Delete the category "${c.name}"?`)) return;
      ({ error: err } = await sb.from("categories").delete().eq("id", c.id));
    } else {
      const o = cats[btn.dataset.act === "up" ? i - 1 : i + 1]; if (!o) return;
      const a = await sb.from("categories").update({ sort: o.sort === c.sort ? o.sort + (btn.dataset.act === "up" ? -1 : 1) : o.sort }).eq("id", c.id);
      const b = a.error ? a : await sb.from("categories").update({ sort: c.sort }).eq("id", o.id);
      err = a.error || b.error;
    }
    if (err) show($("catErr"), err.message);
    loadCats();
  });

  // =====================================================================
  // PRODUCTS
  // =====================================================================
  async function loadProducts() {
    const { data, error } = await sb.from("products").select("*").order("sort").order("name");
    if (error) { $("productList").innerHTML = `<p class="err">Could not load products: ${esc(error.message)}</p>`; return; }
    products = data; renderProducts(); if (cats.length) renderCats(); renderSlots();
  }
  function renderProducts() {
    const qq = $("pSearch").value.trim().toLowerCase(), cf = $("pCatFilter").value;
    const list = products.filter(p => (!cf || p.category === cf) && (p.name.toLowerCase().includes(qq) || p.category.toLowerCase().includes(qq)));
    $("productList").innerHTML = list.length ? list.map(p => `
      <div class="prod glass${p.active ? "" : " off"}">
        <div class="th">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : esc(p.name[0])}</div>
        <div class="info"><b>${esc(p.name)}</b><small>${esc(p.category)} · ${money(p.price)}${p.active ? "" : " · hidden"}${p.slot_id ? " · " + esc(slotName(p.slot_id)) : ""}</small>${p.paused ? `<small class="tagrow">Unavailable right now</small>` : ""}</div>
        ${can("stock") || can("products") ? `<div class="stk"><button data-stock="-1" data-id="${p.id}" aria-label="One less">−</button><span class="${p.stock <= 5 ? "low" : ""}">${p.stock}</span><button data-stock="1" data-id="${p.id}" aria-label="One more">+</button><button data-stock="10" data-id="${p.id}">+10</button><button class="pausebtn" data-pause="${p.id}">${p.paused ? "Resume" : "Pause"}</button></div>` : `<span class="muted">${p.stock} in stock</span>`}
        ${can("products") ? `<button class="btn small" data-edit="${p.id}">Edit</button>` : ""}
      </div>`).join("") : `<p class="muted">No products yet. Tap Add product.</p>`;
  }
  $("pSearch").oninput = renderProducts; $("pCatFilter").onchange = renderProducts;
  $("productList").addEventListener("click", async e => {
    const s = e.target.closest("[data-stock]");
    if (s) {
      const p = products.find(x => x.id === s.dataset.id), next = Math.max(0, p.stock + Number(s.dataset.stock));
      p.stock = next; renderProducts();
      const { error } = await sb.rpc("set_product_flags", { p_id: p.id, p_stock: next });
      if (error) { alert("Could not update stock: " + error.message); loadProducts(); }
      return;
    }
    const ps = e.target.closest("[data-pause]");
    if (ps) {
      const p = products.find(x => x.id === ps.dataset.pause); p.paused = !p.paused; renderProducts();
      const { error } = await sb.rpc("set_product_flags", { p_id: p.id, p_paused: p.paused });
      if (error) { alert("Could not change it: " + error.message); loadProducts(); }
      return;
    }
    const ed = e.target.closest("[data-edit]"); if (ed) openProduct(products.find(x => x.id === ed.dataset.edit));
  });

  function catOptions(selected) {
    const names = cats.map(c => c.name); if (selected && !names.includes(selected)) names.push(selected);
    $("pCat").innerHTML = names.map(n => `<option${n === selected ? " selected" : ""}>${esc(n)}</option>`).join("") + `<option value="__new">+ New category…</option>`;
    $("newCatField").hidden = true;
  }
  $("pCat").onchange = () => { $("newCatField").hidden = $("pCat").value !== "__new"; if (!$("newCatField").hidden) $("pNewCat").focus(); };
  function openProduct(p) {
    editing = p || null; newPhotoBlob = null; show($("pErr"), "");
    $("mTitle").textContent = p ? "Edit product" : "Add product";
    $("pName").value = p?.name || ""; $("pUnit").value = p?.unit || ""; $("pDesc").value = p?.description || ""; $("pDetails").value = p?.details || "";
    catOptions(p?.category || cats[0]?.name || "");
    $("pPrice").value = p?.price ?? ""; $("pStock").value = p?.stock ?? 0;
    $("pSort").value = p?.sort ?? (products.length ? Math.max(...products.map(x => x.sort)) + 1 : 1);
    $("pActive").checked = p ? p.active : true; $("pPaused").checked = !!(p && p.paused); $("pFeatured").checked = !!(p && p.featured); fillSlotSelects(); $("pDelete").hidden = !p; $("pFile").value = ""; setPreview(p?.image_url);
    const tr = p?.i18n || {};
    for (const l of ["te", "ta", "hi"]) { $("tName_" + l).value = tr[l]?.name || ""; $("tDesc_" + l).value = tr[l]?.desc || ""; }
    $("pTr").open = ["te", "ta", "hi"].some(l => tr[l]?.name || tr[l]?.desc);
    openModal("modalBg");
  }
  // Translation: built-in word list first (most reliable), then the free MyMemory service for anything else.
  const LN = ["te", "ta", "hi"];
  async function mm(text, l) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 7000);
    try {
      const r = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|${l}`, { signal: ctl.signal });
      const j = await r.json(), out = j && j.responseData && j.responseData.translatedText;
      if (!out || Number(j.responseStatus) !== 200 || /MYMEMORY|INVALID|QUERY LENGTH/i.test(out)) return "";
      return out;
    } catch (e) { return ""; } finally { clearTimeout(t); }
  }
  // returns {te:{name,desc},...} with only the parts that were missing in `have`
  async function translateFor(name, desc, have) {
    const out = {}, g = window.I18N_ITEMS && window.I18N_ITEMS.guess(name);
    await Promise.all(LN.map(async (l, i) => {
      const h = have[l] || {}, o = {};
      if (name && !h.name) { const v = g ? g[i] : await mm(name, l); if (v) o.name = v; }
      if (desc && !h.desc) { const v = await mm(desc, l); if (v) o.desc = v; }
      if (o.name || o.desc) out[l] = o;
    }));
    return out;
  }
  const merge = (have, add) => { const r = JSON.parse(JSON.stringify(have || {})); for (const l in add) r[l] = { ...r[l], ...add[l] }; return r; };
  $("tAuto").onclick = async () => {
    const name = $("pName").value.trim(); if (!name) return show($("pErr"), "Type the English name first.");
    show($("pErr"), ""); $("tAuto").disabled = true; $("tMsg").textContent = "Translating…";
    const got = await translateFor(name, $("pDesc").value.trim(), readTr());
    for (const l of LN) { if (got[l]?.name) $("tName_" + l).value = got[l].name; if (got[l]?.desc) $("tDesc_" + l).value = got[l].desc; }
    $("tMsg").textContent = Object.keys(got).length ? "Done. Please check the words." : "Could not translate right now. You can type them.";
    $("tAuto").disabled = false;
  };
  $("trAll").onclick = async () => {
    const todo = products.filter(p => LN.some(l => !(p.i18n?.[l]?.name) || (p.description && !(p.i18n?.[l]?.desc))));
    if (!todo.length) return alert("Every item already has translations.");
    if (!confirm(`Translate ${todo.length} item${todo.length === 1 ? "" : "s"} into Telugu, Tamil and Hindi? Words you typed yourself are kept.`)) return;
    await busy($("trAll"), async () => {
      let done = 0, fail = 0;
      for (const p of todo) {
        const got = await translateFor(p.name, p.description || "", p.i18n || {});
        if (!Object.keys(got).length) { fail++; continue; }
        const { error } = await sb.from("products").update({ i18n: merge(p.i18n, got) }).eq("id", p.id);
        if (error) { alert(/i18n/.test(error.message) ? "Run supabase/upgrade-013.sql in Supabase first." : error.message); break; }
        done++;
      }
      await loadProducts();
      alert(`Translated ${done} item${done === 1 ? "" : "s"}.` + (fail ? ` ${fail} could not be translated right now. Try again later.` : ""));
    });
  };
  const readTr = () => {
    const out = {};
    for (const l of ["te", "ta", "hi"]) { const name = $("tName_" + l).value.trim(), desc = $("tDesc_" + l).value.trim(); if (name || desc) out[l] = { ...(name ? { name } : {}), ...(desc ? { desc } : {}) }; }
    return out;
  };
  const setPreview = url => { $("preview").innerHTML = url ? `<img src="${esc(url)}" alt="">` : "<span>No photo</span>"; };
  $("addProduct").onclick = () => openProduct(null);
  $("mClose").onclick = $("pCancel").onclick = closeModals;
  $("modalBg").addEventListener("mousedown", e => { if (e.target === $("modalBg")) closeModals(); });

  function resize(file, max = 900) {
    return new Promise((resolve, reject) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const r = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(b => b ? resolve(b) : reject(new Error("Could not read photo")), "image/jpeg", 0.85);
      };
      img.onerror = () => reject(new Error("That file is not a photo"));
      img.src = url;
    });
  }
  $("pFile").onchange = async () => {
    const f = $("pFile").files[0]; if (!f) return;
    try { newPhotoBlob = await resize(f); setPreview(URL.createObjectURL(newPhotoBlob)); } catch (e) { show($("pErr"), e.message); }
  };
  $("pForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("pErr"), ""); $("pSave").disabled = true;
    try {
      let category = $("pCat").value;
      if (category === "__new") {
        category = $("pNewCat").value.trim(); if (!category) throw new Error("Type the new category name.");
        const ins = await sb.from("categories").insert({ name: category, sort: cats.length ? Math.max(...cats.map(c => c.sort)) + 1 : 1 });
        if (ins.error && ins.error.code !== "23505") throw ins.error;
        await loadCats();
      }
      let image_url = editing?.image_url || null;
      if (newPhotoBlob) {
        const path = `${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from("product-photos").upload(path, newPhotoBlob, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (up.error) throw up.error;
        image_url = sb.storage.from("product-photos").getPublicUrl(path).data.publicUrl;
      }
      if (F("item_lang") && $("pName").value.trim()) {              // fill the empty language boxes from the English
        $("pSave").textContent = "Translating…";
        const got = await translateFor($("pName").value.trim(), $("pDesc").value.trim(), readTr());
        for (const l of LN) { if (got[l]?.name) $("tName_" + l).value = got[l].name; if (got[l]?.desc) $("tDesc_" + l).value = got[l].desc; }
        $("pSave").textContent = "Save";
      }
      const row = {
        name: $("pName").value.trim(), unit: $("pUnit").value.trim(), description: $("pDesc").value.trim(), details: $("pDetails").value.trim(), category,
        price: Math.round(Number($("pPrice").value)), stock: Math.max(0, Math.round(Number($("pStock").value))),
        sort: Math.round(Number($("pSort").value) || 0), active: $("pActive").checked, image_url,
        slot_id: $("pSlot").value || null, paused: $("pPaused").checked, featured: $("pFeatured").checked, i18n: readTr(),
      };
      if (!row.name || !row.category || !(row.price >= 0)) throw new Error("Please fill in name, category and price.");
      const save = r => editing ? sb.from("products").update(r).eq("id", editing.id) : sb.from("products").insert(r);
      let res = await save(row);
      if (res.error && /i18n/.test(res.error.message || "")) {        // the translation column is not in the database yet
        const { i18n, ...plain } = row; res = await save(plain);
        if (!res.error && Object.keys(i18n).length) alert("Saved, but the translations were not stored. Run supabase/upgrade-013.sql in Supabase, then save again.");
      }
      if (res.error) throw res.error;
      closeModals(); await loadProducts(); fillOvCats();
    } catch (err) { show($("pErr"), err.message || "Could not save."); }
    $("pSave").disabled = false;
  });
  $("pDelete").onclick = async () => {
    if (!editing) return;
    if (!confirm(`Delete "${editing.name}"? Past orders keep their record. To only hide it, untick "Show in shop" instead.`)) return;
    const { error } = await sb.from("products").delete().eq("id", editing.id);
    if (error) return show($("pErr"), error.message);
    closeModals(); loadProducts();
  };

  // =====================================================================
  // ROOM QR CODES
  // =====================================================================
  function parseRooms(text) {
    const out = [];
    for (const raw of text.split(/[,\n]/)) {
      const t = raw.trim(); if (!t) continue;
      const m = t.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) { let a = +m[1], b = +m[2]; if (b < a) [a, b] = [b, a]; if (b - a > 400) throw new Error("A range can have at most 400 rooms."); for (let n = a; n <= b; n++) out.push(String(n)); }
      else if (/^[A-Za-z0-9][A-Za-z0-9 \-]{0,11}$/.test(t)) out.push(t);
      else throw new Error(`"${t}" is not a valid room. Use letters, numbers, spaces or dashes (up to 12 characters).`);
    }
    return [...new Set(out)];
  }
  $("qrMake").onclick = async () => {
    show($("qrErr"), "");
    try {
      await window.loadScript(window.LIBS.qr);
      const rooms = parseRooms($("qrRooms").value); if (!rooms.length) throw new Error("Enter at least one room number.");
      if (rooms.length > 500) throw new Error("Please make at most 500 codes at a time.");
      const base = ($("qrBase").value.trim() || location.origin).replace(/\/+$/, "");
      const sheet = $("qrSheet"); sheet.innerHTML = "";
      rooms.forEach(r => {
        const card = document.createElement("div"); card.className = "qrcard";
        card.innerHTML = `<div class="h">${esc(S.hotel_name)}</div><div class="s">Scan to order drinks and essentials</div><div class="code"></div><div class="r">Room ${esc(r)}</div>`;
        sheet.appendChild(card);
        new QRCode(card.querySelector(".code"), { text: `${base}/?room=${encodeURIComponent(r)}`, width: 160, height: 160, correctLevel: QRCode.CorrectLevel.M });
      });
      $("qrPrint").disabled = false;
    } catch (e) { show($("qrErr"), e.message); }
  };
  $("qrPrint").onclick = () => window.print();

  showSec("general");
  boot();
})();
