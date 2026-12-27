(() => {
  const C = window.APP_CONFIG;
  const $ = id => document.getElementById(id);
  const money = n => C.CURRENCY + Number(n).toLocaleString("en-IN");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

  let products = [], orders = [], editing = null, newPhotoBlob = null, timer = null;
  $("adminName").textContent = C.STORE_NAME + " admin";

  // ---------- auth ----------
  async function boot() {
    const { data } = await sb.auth.getSession();
    if (data.session) enter(); else { $("loginView").hidden = false; $("appView").hidden = true; }
  }

  async function enter() {
    // Only emails listed in the admins table can read orders. Check by trying to read them.
    $("loginView").hidden = true; $("appView").hidden = false;
    await Promise.all([loadProducts(), loadOrders()]);
    clearInterval(timer); timer = setInterval(loadOrders, 30000);
  }

  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault(); $("lErr").hidden = true;
    const { error } = await sb.auth.signInWithPassword({ email: $("lEmail").value.trim(), password: $("lPass").value });
    if (error) { $("lErr").textContent = "Wrong email or password."; $("lErr").hidden = false; return; }
    enter();
  });
  $("logout").onclick = async () => { await sb.auth.signOut(); clearInterval(timer); location.reload(); };

  // ---------- tabs ----------
  document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(x => x.setAttribute("aria-selected", String(x === t)));
    $("tabOrders").hidden = t.dataset.tab !== "orders";
    $("tabProducts").hidden = t.dataset.tab !== "products";
  }));

  // ---------- orders ----------
  async function loadOrders() {
    const since = new Date(Date.now() - 60 * 86400000).toISOString();
    const { data, error } = await sb.from("orders").select("*, order_items(name,price,qty)").gte("created_at", since).order("created_at", { ascending: false }).limit(500);
    if (error) { $("orderList").innerHTML = `<p class="err">Could not load orders: ${esc(error.message)}. Check that your email is in the admins table.</p>`; return; }
    orders = data; renderTiles(); renderOrders();
  }

  function renderTiles() {
    const sold = orders.filter(o => o.status === "paid" || o.status === "delivered");
    const sum = since => { const r = sold.filter(o => new Date(o.paid_at || o.created_at) >= since); return [r.reduce((s, o) => s + o.total, 0), r.length]; };
    const day = new Date(); day.setHours(0, 0, 0, 0);
    const wk = new Date(day.getTime() - 6 * 86400000), mo = new Date(day.getTime() - 29 * 86400000);
    const [t, tn] = sum(day), [w, wn] = sum(wk), [m, mn] = sum(mo);
    const open = orders.filter(o => o.status === "paid").length;
    $("tiles").innerHTML = `
      <div class="tile"><small>Today</small><b>${money(t)}</b><span>${tn} order${tn === 1 ? "" : "s"}</span></div>
      <div class="tile"><small>Last 7 days</small><b>${money(w)}</b><span>${wn} orders</span></div>
      <div class="tile"><small>Last 30 days</small><b>${money(m)}</b><span>${mn} orders</span></div>
      <div class="tile"><small>To deliver</small><b>${open}</b><span>paid, not delivered</span></div>`;
    $("toDeliver").hidden = !open; $("toDeliver").textContent = open;
  }

  function renderOrders() {
    const f = $("orderFilter").value;
    let list = orders.filter(o => f === "all" || o.status === f);
    if (f === "paid") list = [...list].reverse(); // oldest first so nothing waits
    if (!list.length) { $("orderList").innerHTML = `<p class="muted">Nothing here.</p>`; return; }
    $("orderList").innerHTML = list.map(o => {
      const when = new Date(o.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
      const waBad = o.status !== "pending" && o.wa_status && o.wa_status !== "sent";
      return `<article class="order">
        <div class="order-top"><div><h3>Order #${o.order_no} · ${esc(o.customer_name)}</h3><div class="when">${when}</div></div><span class="pill ${o.status}">${o.status === "paid" ? "To deliver" : o.status}</span></div>
        <ul>${(o.order_items || []).map(i => `<li><span>${i.qty} × ${esc(i.name)}</span><span>${money(i.price * i.qty)}</span></li>`).join("")}</ul>
        <div class="who">Room / address: <b>${esc(o.room)}</b><br>Phone: <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>${o.note ? `<br>Note: ${esc(o.note)}` : ""}</div>
        ${waBad ? `<div class="warn">WhatsApp alert did not send. ${esc(o.wa_status)}</div>` : ""}
        <div class="order-foot"><b>${money(o.total)}</b>${o.status === "paid" ? `<button class="btn primary" data-deliver="${o.id}">Mark delivered</button>` : ""}</div>
      </article>`;
    }).join("");
  }

  $("orderFilter").onchange = renderOrders;
  $("refresh").onclick = loadOrders;
  $("orderList").addEventListener("click", async e => {
    const b = e.target.closest("[data-deliver]"); if (!b) return;
    b.disabled = true;
    const { error } = await sb.from("orders").update({ status: "delivered", delivered_at: new Date().toISOString() }).eq("id", b.dataset.deliver);
    if (error) { alert("Could not update: " + error.message); b.disabled = false; return; }
    loadOrders();
  });

  // ---------- products ----------
  async function loadProducts() {
    const { data, error } = await sb.from("products").select("*").order("sort").order("name");
    if (error) { $("productList").innerHTML = `<p class="err">Could not load products: ${esc(error.message)}</p>`; return; }
    products = data; renderProducts();
    $("catList").innerHTML = [...new Set(products.map(p => p.category))].map(c => `<option value="${esc(c)}">`).join("");
  }

  function renderProducts() {
    const q = $("pSearch").value.trim().toLowerCase();
    const list = products.filter(p => p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
    $("productList").innerHTML = list.length ? list.map(p => `
      <div class="prod${p.active ? "" : " off"}">
        <div class="th">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : esc(p.name[0])}</div>
        <div class="info"><b>${esc(p.name)}</b><small>${esc(p.category)} · ${money(p.price)}${p.active ? "" : " · hidden"}</small>
          <div class="stk"><button data-stock="-1" data-id="${p.id}" aria-label="One less">−</button><span class="${p.stock <= 5 ? "low" : ""}">${p.stock}</span><button data-stock="1" data-id="${p.id}" aria-label="One more">+</button><button data-stock="10" data-id="${p.id}" style="width:auto;padding:0 10px">+10</button></div></div>
        <button class="btn" data-edit="${p.id}">Edit</button>
      </div>`).join("") : `<p class="muted">No products yet. Tap Add product.</p>`;
  }

  $("pSearch").oninput = renderProducts;
  $("productList").addEventListener("click", async e => {
    const s = e.target.closest("[data-stock]");
    if (s) {
      const p = products.find(x => x.id === s.dataset.id);
      const next = Math.max(0, p.stock + Number(s.dataset.stock));
      p.stock = next; renderProducts();
      const { error } = await sb.from("products").update({ stock: next }).eq("id", p.id);
      if (error) { alert("Could not update stock: " + error.message); loadProducts(); }
      return;
    }
    const ed = e.target.closest("[data-edit]");
    if (ed) openModal(products.find(x => x.id === ed.dataset.edit));
  });

  // ---------- product form ----------
  function openModal(p) {
    editing = p || null; newPhotoBlob = null; $("pErr").hidden = true;
    $("mTitle").textContent = p ? "Edit product" : "Add product";
    $("pName").value = p?.name || ""; $("pDesc").value = p?.description || "";
    $("pCat").value = p?.category || ($("catList").options[0]?.value ?? "");
    $("pPrice").value = p?.price ?? ""; $("pStock").value = p?.stock ?? 0;
    $("pSort").value = p?.sort ?? (products.length ? Math.max(...products.map(x => x.sort)) + 1 : 1);
    $("pActive").checked = p ? p.active : true;
    $("pDelete").hidden = !p; $("pFile").value = "";
    setPreview(p?.image_url);
    $("modalBg").classList.add("open");
  }
  const closeModal = () => $("modalBg").classList.remove("open");
  const setPreview = url => { $("preview").innerHTML = url ? `<img src="${esc(url)}" alt="">` : "<span>No photo</span>"; };
  $("addProduct").onclick = () => openModal(null);
  $("mClose").onclick = $("pCancel").onclick = closeModal;

  // shrink phone photos to max 900px JPEG before upload
  function resize(file, max = 900) {
    return new Promise((resolve, reject) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(b => b ? resolve(b) : reject(new Error("Could not read photo")), "image/jpeg", 0.85);
      };
      img.onerror = () => reject(new Error("That file is not a photo"));
      img.src = url;
    });
  }

  $("pFile").onchange = async () => {
    const f = $("pFile").files[0]; if (!f) return;
    try { newPhotoBlob = await resize(f); setPreview(URL.createObjectURL(newPhotoBlob)); }
    catch (e) { $("pErr").textContent = e.message; $("pErr").hidden = false; }
  };

  $("pForm").addEventListener("submit", async e => {
    e.preventDefault(); $("pErr").hidden = true; $("pSave").disabled = true;
    try {
      let image_url = editing?.image_url || null;
      if (newPhotoBlob) {
        const path = `${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from("product-photos").upload(path, newPhotoBlob, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (up.error) throw up.error;
        image_url = sb.storage.from("product-photos").getPublicUrl(path).data.publicUrl;
      }
      const row = {
        name: $("pName").value.trim(), description: $("pDesc").value.trim(), category: $("pCat").value.trim(),
        price: Math.round(Number($("pPrice").value)), stock: Math.max(0, Math.round(Number($("pStock").value))),
        sort: Math.round(Number($("pSort").value) || 0), active: $("pActive").checked, image_url,
      };
      if (!row.name || !row.category || !(row.price >= 0)) throw new Error("Please fill in name, category and price.");
      const res = editing ? await sb.from("products").update(row).eq("id", editing.id) : await sb.from("products").insert(row);
      if (res.error) throw res.error;
      closeModal(); await loadProducts();
    } catch (err) {
      $("pErr").textContent = err.message || "Could not save."; $("pErr").hidden = false;
    }
    $("pSave").disabled = false;
  });

  $("pDelete").onclick = async () => {
    if (!editing) return;
    if (!confirm(`Delete "${editing.name}"? Past orders keep their record. To only hide it from the shop, untick "Show in shop" instead.`)) return;
    const { error } = await sb.from("products").delete().eq("id", editing.id);
    if (error) { $("pErr").textContent = error.message; $("pErr").hidden = false; return; }
    closeModal(); loadProducts();
  };

  boot();
})();
