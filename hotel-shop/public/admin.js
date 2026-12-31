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
  const OV = { metric: "revenue", key: "", all: [] };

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
    await loadSettings();
    await loadSlots();
    await Promise.all([loadCats(), loadProducts(), can("rooms") ? loadRooms() : 0, can("products") ? loadCoupons() : 0]);
    fillOvCats();
    const seeOrders = can("orders") || can("revenue");
    if (seeOrders) await Promise.all([loadOrders(), pollNew(true)]);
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
    window.applyAccent(S.accent); applyFeatures();
  }
  // a required field in a hidden settings section would block saving silently: jump to General
  $("setForm").addEventListener("invalid", () => { if (typeof showSec === "function") showSec("general"); }, true);
  $("setForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("sErr"), ""); $("sOk").hidden = true; $("sSave").disabled = true;
    const row = {
      id: 1, hotel_name: $("sHotel").value.trim(), phone: $("sPhone").value.trim(), email: $("sEmail").value.trim(), address: $("sAddress").value.trim(),
      support_hours: $("sHours").value.trim(), gstin: $("sGstin").value.trim().toUpperCase(), store_name: $("sStore").value.trim(), tagline: $("sTagline").value.trim(),
      announcement: $("sAnnounce").value.trim(), min_order: Math.max(0, Math.round(Number($("sMin").value) || 0)),
      accent: $("sAccent").value, accepting_orders: $("sOpen").checked, updated_at: new Date().toISOString(),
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
    const { data } = await sb.auth.getSession();
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + (data.session ? data.session.access_token : "") }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Request failed");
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
      sec.innerHTML = cols[k].map(o => `<article class="bcard glass${late(o) && k !== "on_the_way" ? " late" : ""}${fresh && fresh.some(f => f.id === o.id) ? " new" : ""}">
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
    $("tiles").innerHTML = `
      <div class="tile glass fx-spot"><small>Revenue</small><b data-n="${rev}" data-m="1">${money(rev)}</b>${delta(rev, pRev)}</div>
      <div class="tile glass fx-spot"><small>Orders</small><b data-n="${n}">${n}</b>${delta(n, pN)}</div>
      <div class="tile glass fx-spot"><small>Average order</small><b data-n="${avg}" data-m="1">${money(avg)}</b>${delta(avg, pAvg)}</div>
      <div class="tile glass fx-spot"><small>Items sold</small><b data-n="${qty}">${qty}</b>${delta(qty, pQty)}</div>
      ${F("ratings") ? `<div class="tile glass fx-spot"><small>Guest rating</small><b>${rated.length ? ratAvg.toFixed(1) + " ★" : "–"}</b><span class="muted small">${rated.length ? rated.length + " rating" + (rated.length === 1 ? "" : "s") : "No ratings yet"}</span></div>` : ""}`;
    $("tiles").querySelectorAll("b[data-n]").forEach(el => window.FX.countUp(el, +el.dataset.n, el.dataset.m ? money : undefined));

    // chart
    const { out: bk, unit } = buckets(rg.from, rg.to);
    const val = { revenue: [], orders: [], items: [] };
    bk.forEach(b => {
      const r = rows.filter(x => x.t >= b.s && x.t < b.e);
      val.revenue.push(sum(r, "rev")); val.orders.push(r.length); val.items.push(sum(r, "qty"));
    });
    const m = OV.metric, vs = val[m], max = Math.max(...vs, 1);
    const fmtv = v => m === "revenue" ? money(v) : String(v);
    $("chartTitle").textContent = `${{ revenue: "Revenue", orders: "Orders", items: "Items sold" }[m]} per ${unit}, ${rg.label.toLowerCase()}${cat ? ", " + cat : ""}`;
    $("bars").className = "bars" + (bk.length > 14 ? " many" : "");
    const every = bk.length > 20 ? Math.ceil(bk.length / 12) : 1;
    $("bars").innerHTML = bk.map((b, i) => `<div title="${esc(b.full)}: ${fmtv(vs[i])}"><b>${bk.length <= 12 && vs[i] ? fmtv(vs[i]) : ""}</b><i style="height:${Math.max(3, vs[i] / max * 135)}px;animation-delay:${Math.min(i * 25, 500)}ms"></i><span>${i % every === 0 ? esc(b.l) : "&nbsp;"}</span></div>`).join("");

    // lists
    const tally = {}, catTally = {}, roomTally = {}, hourTally = Array(24).fill(0);
    rows.forEach(r => {
      r.items.forEach(i => { const t = tally[i.name] ||= { q: 0, v: 0 }; t.q += i.qty; t.v += i.price * i.qty; catTally[i.cat] = (catTally[i.cat] || 0) + i.price * i.qty; });
      const rm = roomTally[r.o.room] ||= { n: 0, v: 0 }; rm.n++; rm.v += r.rev; hourTally[r.t.getHours()]++;
    });
    const list = (arr, fn, empty) => arr.length ? arr.map(fn).join("") : `<p class="muted">${empty}</p>`;
    $("top").innerHTML = list(Object.entries(tally).sort((a, b) => b[1].q - a[1].q).slice(0, 6), ([nm, t]) => `<div class="rowline"><span>${esc(nm)}</span><b>${t.q} sold · ${money(t.v)}</b></div>`, "No sales in this period.");
    const cmax = Math.max(...Object.values(catTally), 1);
    $("byCat").innerHTML = list(Object.entries(catTally).sort((a, b) => b[1] - a[1]), ([nm, v]) => `<div class="rowline"><span>${esc(nm)}</span><b>${money(v)}</b></div><div class="track"><i style="width:${Math.round(v / cmax * 100)}%"></i></div>`, "No sales in this period.");
    $("topRooms").innerHTML = list(Object.entries(roomTally).sort((a, b) => b[1].v - a[1].v).slice(0, 5), ([rm, t]) => `<div class="rowline"><span>Room ${esc(rm)} <small>${t.n} order${t.n === 1 ? "" : "s"}</small></span><b>${money(t.v)}</b></div>`, "No sales in this period.");
    const hr = h => `${(h % 12) || 12} ${h < 12 ? "am" : "pm"}`;
    $("hours").innerHTML = list(hourTally.map((c, h) => [h, c]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 4), ([h, c]) => `<div class="rowline"><span>${hr(h)} to ${hr((h + 1) % 24)}</span><b>${c} order${c === 1 ? "" : "s"}</b></div>`, "No sales in this period.");
    const low = products.filter(p => p.active && p.stock <= 5 && (!cat || p.category === cat)).sort((a, b) => a.stock - b.stock).slice(0, 6);
    $("low").innerHTML = list(low, p => `<div class="rowline"><span>${esc(p.name)}</span><b style="color:var(--danger)">${p.stock} left</b></div>`, "Everything is well stocked.");
    $("latest").innerHTML = list(rows.slice(0, 5), r => `<div class="rowline"><span>Room ${esc(r.o.room)} <small>#${r.o.order_no}</small></span><b>${money(r.rev)}</b></div>`, "No orders in this period.");
  }

  ["ovRange", "ovFrom", "ovTo", "ovCat"].forEach(id => $(id).addEventListener("change", () => renderOverview()));
  $("ovMetric").addEventListener("click", e => {
    const b = e.target.closest("button[data-m]"); if (!b) return;
    OV.metric = b.dataset.m; document.querySelectorAll("#ovMetric button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); renderOverview();
  });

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

  const shown = () => {
    const q = $("oSearch").value.trim().toLowerCase();
    return q ? orders.filter(o => String(o.order_no).includes(q) || o.room.toLowerCase().includes(q) || (o.customer_name || "").toLowerCase().includes(q) || (o.phone || "").includes(q)) : orders;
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
    const o = orders.find(x => x.id === id); if (!o) return; openId = id; show($("odErr"), "");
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
  const cur = () => orders.find(x => x.id === openId);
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
  ["orderBg", "delBg", "staffBg", "slotBg", "cpBg"].forEach(id => $(id).addEventListener("mousedown", e => { if (e.target === $(id) || e.target.closest("[data-close]")) closeModals(); }));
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
      const name = row.querySelector("input").value.trim(); if (!name || name === c.name) return;
      ({ error: err } = await sb.from("categories").update({ name }).eq("id", c.id));
      if (!err) ({ error: err } = await sb.from("products").update({ category: name }).eq("category", c.name));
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
    openModal("modalBg");
  }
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
      const row = {
        name: $("pName").value.trim(), unit: $("pUnit").value.trim(), description: $("pDesc").value.trim(), details: $("pDetails").value.trim(), category,
        price: Math.round(Number($("pPrice").value)), stock: Math.max(0, Math.round(Number($("pStock").value))),
        sort: Math.round(Number($("pSort").value) || 0), active: $("pActive").checked, image_url,
        slot_id: $("pSlot").value || null, paused: $("pPaused").checked, featured: $("pFeatured").checked,
      };
      if (!row.name || !row.category || !(row.price >= 0)) throw new Error("Please fill in name, category and price.");
      const res = editing ? await sb.from("products").update(row).eq("id", editing.id) : await sb.from("products").insert(row);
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
  $("qrMake").onclick = () => {
    show($("qrErr"), "");
    try {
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
