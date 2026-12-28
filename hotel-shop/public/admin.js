(() => {
  const C = window.APP_CONFIG, esc = window.esc;
  const $ = id => document.getElementById(id);
  const money = n => C.CURRENCY + Number(n).toLocaleString("en-IN");
  const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

  let products = [], orders = [], cats = [], S = {}, editing = null, newPhotoBlob = null, timer = null, oFilter = "paid";
  const show = (el, msg) => { el.textContent = msg; el.hidden = !msg; };

  // ---------- auth ----------
  async function boot() {
    const { data } = await sb.auth.getSession();
    if (data.session) enter(); else { $("loginView").hidden = false; $("appView").hidden = true; }
  }
  async function enter() {
    $("loginView").hidden = true; $("appView").hidden = false;
    $("qrBase").value = location.origin;
    await loadSettings();
    await Promise.all([loadCats(), loadProducts(), loadOrders()]);
    renderOverview();
    clearInterval(timer); timer = setInterval(loadOrders, 30000);
  }
  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("lErr"), "");
    const { error } = await sb.auth.signInWithPassword({ email: $("lEmail").value.trim(), password: $("lPass").value });
    if (error) return show($("lErr"), "Wrong email or password.");
    enter();
  });
  $("logout").onclick = async () => { await sb.auth.signOut(); clearInterval(timer); location.reload(); };

  // ---------- tabs ----------
  const TABS = ["overview", "orders", "products", "categories", "rooms", "settings"];
  function goTab(name) {
    document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
    TABS.forEach(t => $("tab-" + t).hidden = t !== name);
    if (name === "overview") renderOverview();
  }
  $("tabs").addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (b) goTab(b.dataset.tab); });

  // ---------- settings ----------
  async function loadSettings() {
    S = await window.loadSettings();
    $("adminName").textContent = S.store_name + " admin";
    $("sHotel").value = S.hotel_name; $("sPhone").value = S.phone; $("sEmail").value = S.email; $("sAddress").value = S.address;
    $("sHours").value = S.support_hours; $("sStore").value = S.store_name; $("sTagline").value = S.tagline;
    $("sAnnounce").value = S.announcement; $("sMin").value = S.min_order || 0; $("sAccent").value = S.accent || "#0071e3";
    $("sOpen").checked = S.accepting_orders !== false;
    window.applyAccent(S.accent);
  }
  $("setForm").addEventListener("submit", async e => {
    e.preventDefault(); show($("sErr"), ""); $("sOk").hidden = true; $("sSave").disabled = true;
    const row = {
      id: 1, hotel_name: $("sHotel").value.trim(), phone: $("sPhone").value.trim(), email: $("sEmail").value.trim(), address: $("sAddress").value.trim(),
      support_hours: $("sHours").value.trim(), store_name: $("sStore").value.trim(), tagline: $("sTagline").value.trim(),
      announcement: $("sAnnounce").value.trim(), min_order: Math.max(0, Math.round(Number($("sMin").value) || 0)),
      accent: $("sAccent").value, accepting_orders: $("sOpen").checked, updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from("settings").upsert(row);
    $("sSave").disabled = false;
    if (error) return show($("sErr"), "Could not save: " + error.message + ". Did you run supabase/upgrade-001.sql?");
    $("sOk").hidden = false; await loadSettings(); renderOverview();
  });

  // ---------- orders ----------
  async function loadOrders() {
    const since = new Date(Date.now() - 60 * 86400000).toISOString();
    const { data, error } = await sb.from("orders").select("*, order_items(name,price,qty)").gte("created_at", since).order("created_at", { ascending: false }).limit(800);
    if (error) { $("orderList").innerHTML = `<p class="err">Could not load orders: ${esc(error.message)}. Check that your email is in the admins table.</p>`; return; }
    orders = data; renderOrders(); if (!$("tab-overview").hidden) renderOverview();
    const open = orders.filter(o => o.status === "paid").length;
    $("toDeliver").hidden = !open; $("toDeliver").textContent = open;
  }

  const sold = () => orders.filter(o => o.status === "paid" || o.status === "delivered");
  const stamp = o => new Date(o.paid_at || o.created_at);

  function filteredOrders() {
    const q = $("oSearch").value.trim().toLowerCase();
    let list = orders.filter(o => oFilter === "all" || o.status === oFilter);
    if (q) list = list.filter(o => String(o.order_no).includes(q) || o.room.toLowerCase().includes(q) || o.customer_name.toLowerCase().includes(q) || o.phone.includes(q));
    return oFilter === "paid" ? [...list].reverse() : list;
  }

  function orderCard(o) {
    const when = new Date(o.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    const waBad = o.status !== "pending" && o.wa_status && o.wa_status !== "sent";
    const named = o.customer_name && o.customer_name !== "Guest";
    return `<article class="order glass">
      <div class="order-top"><div><h3><span class="roombig">Room ${esc(o.room)}</span> #${o.order_no}</h3><div class="when">${when}${named ? " · " + esc(o.customer_name) : ""}</div></div>
      <span class="pill ${o.status}">${o.status === "paid" ? "To deliver" : o.status}</span></div>
      <ul>${(o.order_items || []).map(i => `<li><span>${i.qty} × ${esc(i.name)}</span><span>${money(i.price * i.qty)}</span></li>`).join("")}</ul>
      <div class="who">${o.phone ? `Phone: <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a><br>` : ""}${o.note ? `Note: ${esc(o.note)}` : ""}</div>
      ${waBad ? `<div class="warn">WhatsApp alert did not send. ${esc(o.wa_status)}</div>` : ""}
      <div class="order-foot"><b>${money(o.total)}</b>${o.status === "paid" ? `<button class="btn primary" data-deliver="${o.id}">Mark delivered</button>` : ""}</div></article>`;
  }

  function renderOrders() {
    const list = filteredOrders();
    $("orderList").innerHTML = list.length ? list.map(orderCard).join("") : `<p class="muted">Nothing here.</p>`;
  }
  $("orderFilter").addEventListener("click", e => {
    const b = e.target.closest("button[data-f]"); if (!b) return;
    oFilter = b.dataset.f; document.querySelectorAll("#orderFilter button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); renderOrders();
  });
  $("oSearch").oninput = renderOrders;
  $("refresh").onclick = loadOrders;
  $("orderList").addEventListener("click", async e => {
    const b = e.target.closest("[data-deliver]"); if (!b) return;
    b.disabled = true;
    const { error } = await sb.from("orders").update({ status: "delivered", delivered_at: new Date().toISOString() }).eq("id", b.dataset.deliver);
    if (error) { alert("Could not update: " + error.message); b.disabled = false; return; }
    loadOrders();
  });
  $("exportCsv").onclick = () => {
    const q = s => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const rows = [["Order", "Date", "Status", "Room", "Name", "Phone", "Items", "Total"].join(",")];
    filteredOrders().forEach(o => rows.push([o.order_no, new Date(o.created_at).toLocaleString("en-IN"), o.status, q(o.room), q(o.customer_name), q(o.phone),
      q((o.order_items || []).map(i => `${i.qty} x ${i.name}`).join("; ")), o.total].join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" }));
    a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  };

  // ---------- overview ----------
  function renderOverview() {
    const missing = ["phone", "email", "address"].filter(k => !S[k]);
    $("compliance").innerHTML = missing.length ? `<div class="note" style="margin-bottom:12px">Razorpay needs your ${missing.join(", ")} on the Contact page. <button class="linkbtn" data-go="settings">Add it in Settings</button></div>` : "";

    const day = new Date(); day.setHours(0, 0, 0, 0);
    const sum = from => { const r = sold().filter(o => stamp(o) >= from); return [r.reduce((s, o) => s + o.total, 0), r.length]; };
    const [t, tn] = sum(day), [w, wn] = sum(new Date(day.getTime() - 6 * 86400000)), [m, mn] = sum(new Date(day.getTime() - 29 * 86400000));
    const open = orders.filter(o => o.status === "paid").length;
    $("tiles").innerHTML = `
      <div class="tile glass"><small>Today</small><b>${money(t)}</b><span>${tn} order${tn === 1 ? "" : "s"}</span></div>
      <div class="tile glass"><small>7 days</small><b>${money(w)}</b><span>${wn} orders</span></div>
      <div class="tile glass"><small>30 days</small><b>${money(m)}</b><span>${mn} orders</span></div>
      <div class="tile glass"><small>To deliver</small><b>${open}</b><span>paid orders waiting</span></div>`;

    const days = [...Array(7)].map((_, i) => new Date(day.getTime() - (6 - i) * 86400000));
    const vals = days.map(d => sold().filter(o => { const s = stamp(o); return s >= d && s < new Date(d.getTime() + 86400000); }).reduce((s, o) => s + o.total, 0));
    const max = Math.max(...vals, 1);
    $("bars").innerHTML = days.map((d, i) => `<div><b>${vals[i] ? money(vals[i]) : ""}</b><i style="height:${Math.max(3, vals[i] / max * 100)}px"></i>${d.toLocaleDateString("en-IN", { weekday: "short" })}</div>`).join("");

    const tally = {};
    sold().filter(o => stamp(o) >= new Date(day.getTime() - 29 * 86400000)).forEach(o => (o.order_items || []).forEach(i => { tally[i.name] = (tally[i.name] || 0) + i.qty; }));
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 5);
    $("top").innerHTML = top.length ? top.map(([n, q]) => `<div class="rowline"><span>${esc(n)}</span><b>${q} sold</b></div>`).join("") : `<p class="muted">No sales yet.</p>`;

    const low = products.filter(p => p.active && p.stock <= 5).sort((a, b) => a.stock - b.stock).slice(0, 6);
    $("low").innerHTML = low.length ? low.map(p => `<div class="rowline"><span>${esc(p.name)}</span><b style="color:var(--danger)">${p.stock} left</b></div>`).join("") : `<p class="muted">Everything is well stocked.</p>`;

    $("latest").innerHTML = sold().slice(0, 5).map(o => `<div class="rowline"><span>Room ${esc(o.room)} <small>#${o.order_no}</small></span><b>${money(o.total)}</b></div>`).join("") || `<p class="muted">No orders yet.</p>`;
  }
  document.addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (g) goTab(g.dataset.go); });

  // ---------- categories ----------
  async function loadCats() {
    const { data, error } = await sb.from("categories").select("*").order("sort").order("name");
    if (error) { cats = []; $("catList").innerHTML = `<p class="err">Categories are not set up yet. Run supabase/upgrade-001.sql in Supabase, then refresh.</p>`; return; }
    cats = data; renderCats(); fillCatSelects();
  }
  const catCount = name => products.filter(p => p.category === name).length;
  function renderCats() {
    $("catList").innerHTML = cats.map((c, i) => `
      <div class="crow2 glass${c.active ? "" : " off"}" data-cid="${c.id}">
        <input value="${esc(c.name)}" maxlength="40" aria-label="Category name">
        <span class="cnt">${catCount(c.name)} item${catCount(c.name) === 1 ? "" : "s"}</span>
        <button class="btn" data-act="up" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
        <button class="btn" data-act="down" ${i === cats.length - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
        <button class="btn" data-act="save">Save</button>
        <button class="btn" data-act="toggle">${c.active ? "Hide" : "Show"}</button>
        <button class="btn danger" data-act="del" ${catCount(c.name) ? "disabled title=\"Move or delete its products first\"" : ""}>Delete</button>
      </div>`).join("") || `<p class="muted">No categories yet.</p>`;
  }
  function fillCatSelects() {
    $("pCatFilter").innerHTML = `<option value="">All categories</option>` + cats.map(c => `<option>${esc(c.name)}</option>`).join("");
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
    show($("catErr"), "");
    let err;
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

  // ---------- products ----------
  async function loadProducts() {
    const { data, error } = await sb.from("products").select("*").order("sort").order("name");
    if (error) { $("productList").innerHTML = `<p class="err">Could not load products: ${esc(error.message)}</p>`; return; }
    products = data; renderProducts(); if (cats.length) renderCats();
  }
  function renderProducts() {
    const q = $("pSearch").value.trim().toLowerCase(), cf = $("pCatFilter").value;
    const list = products.filter(p => (!cf || p.category === cf) && (p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)));
    $("productList").innerHTML = list.length ? list.map(p => `
      <div class="prod glass${p.active ? "" : " off"}">
        <div class="th">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : esc(p.name[0])}</div>
        <div class="info"><b>${esc(p.name)}</b><small>${esc(p.category)} · ${money(p.price)}${p.active ? "" : " · hidden"}</small></div>
        <div class="stk"><button data-stock="-1" data-id="${p.id}" aria-label="One less">−</button><span class="${p.stock <= 5 ? "low" : ""}">${p.stock}</span><button data-stock="1" data-id="${p.id}" aria-label="One more">+</button><button data-stock="10" data-id="${p.id}">+10</button></div>
        <button class="btn small" data-edit="${p.id}">Edit</button>
      </div>`).join("") : `<p class="muted">No products yet. Tap Add product.</p>`;
  }
  $("pSearch").oninput = renderProducts; $("pCatFilter").onchange = renderProducts;
  $("productList").addEventListener("click", async e => {
    const s = e.target.closest("[data-stock]");
    if (s) {
      const p = products.find(x => x.id === s.dataset.id), next = Math.max(0, p.stock + Number(s.dataset.stock));
      p.stock = next; renderProducts();
      const { error } = await sb.from("products").update({ stock: next }).eq("id", p.id);
      if (error) { alert("Could not update stock: " + error.message); loadProducts(); }
      return;
    }
    const ed = e.target.closest("[data-edit]"); if (ed) openModal(products.find(x => x.id === ed.dataset.edit));
  });

  // ---------- product form ----------
  function catOptions(sel) {
    const names = cats.map(c => c.name); if (sel && !names.includes(sel)) names.push(sel);
    $("pCat").innerHTML = names.map(n => `<option${n === sel ? " selected" : ""}>${esc(n)}</option>`).join("") + `<option value="__new">+ New category…</option>`;
    $("newCatField").hidden = true;
  }
  $("pCat").onchange = () => { $("newCatField").hidden = $("pCat").value !== "__new"; if (!$("newCatField").hidden) $("pNewCat").focus(); };
  function openModal(p) {
    editing = p || null; newPhotoBlob = null; show($("pErr"), "");
    $("mTitle").textContent = p ? "Edit product" : "Add product";
    $("pName").value = p?.name || ""; $("pUnit").value = p?.unit || ""; $("pDesc").value = p?.description || ""; $("pDetails").value = p?.details || "";
    catOptions(p?.category || cats[0]?.name || "");
    $("pPrice").value = p?.price ?? ""; $("pStock").value = p?.stock ?? 0;
    $("pSort").value = p?.sort ?? (products.length ? Math.max(...products.map(x => x.sort)) + 1 : 1);
    $("pActive").checked = p ? p.active : true; $("pDelete").hidden = !p; $("pFile").value = ""; setPreview(p?.image_url);
    $("modalBg").classList.add("open"); document.documentElement.classList.add("lock");
  }
  const closeModal = () => { $("modalBg").classList.remove("open"); document.documentElement.classList.remove("lock"); };
  const setPreview = url => { $("preview").innerHTML = url ? `<img src="${esc(url)}" alt="">` : "<span>No photo</span>"; };
  $("addProduct").onclick = () => openModal(null);
  $("mClose").onclick = $("pCancel").onclick = closeModal;
  $("modalBg").addEventListener("mousedown", e => { if (e.target === $("modalBg")) closeModal(); });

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
      };
      if (!row.name || !row.category || !(row.price >= 0)) throw new Error("Please fill in name, category and price.");
      const res = editing ? await sb.from("products").update(row).eq("id", editing.id) : await sb.from("products").insert(row);
      if (res.error) throw res.error;
      closeModal(); await loadProducts();
    } catch (err) { show($("pErr"), err.message || "Could not save."); }
    $("pSave").disabled = false;
  });
  $("pDelete").onclick = async () => {
    if (!editing) return;
    if (!confirm(`Delete "${editing.name}"? Past orders keep their record. To only hide it, untick "Show in shop" instead.`)) return;
    const { error } = await sb.from("products").delete().eq("id", editing.id);
    if (error) return show($("pErr"), error.message);
    closeModal(); loadProducts();
  };

  // ---------- room QR codes ----------
  let qrLinks = [];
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

  boot();
})();
