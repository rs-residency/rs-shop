(() => {
  const C = window.APP_CONFIG;
  const $ = id => document.getElementById(id);
  const money = n => C.CURRENCY + Number(n).toLocaleString("en-IN");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let products = [];
  let cat = "All";
  let cart = {};
  try { cart = JSON.parse(localStorage.getItem("cart") || "{}"); } catch (e) {}
  const saveCart = () => { try { localStorage.setItem("cart", JSON.stringify(cart)); } catch (e) {} };

  document.title = C.STORE_NAME;
  $("storeName").textContent = C.STORE_NAME;
  $("tagline").textContent = C.TAGLINE;
  $("footName").textContent = "© " + new Date().getFullYear() + " " + C.STORE_NAME;

  async function load() {
    try {
      const res = await fetch(`${C.SUPABASE_URL}/rest/v1/products?select=*&active=eq.true&order=sort.asc,name.asc`, {
        headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY },
      });
      if (!res.ok) throw new Error(res.status);
      products = await res.json();
      // drop cart lines for items that no longer exist, and cap to stock
      for (const id of Object.keys(cart)) {
        const p = products.find(x => x.id === id);
        if (!p || p.stock < 1) delete cart[id]; else cart[id] = Math.min(cart[id], p.stock);
      }
      saveCart();
      $("status").hidden = true;
      renderCats(); renderGrid(); renderCart();
    } catch (e) {
      $("status").textContent = "Could not load items. Please refresh the page.";
    }
  }

  function renderCats() {
    const names = ["All", ...new Set(products.map(p => p.category))];
    $("cats").innerHTML = names.map(n => `<button class="pill" data-cat="${esc(n)}" aria-pressed="${n === cat}">${esc(n)}</button>`).join("");
  }

  function renderGrid() {
    const list = products.filter(p => cat === "All" || p.category === cat);
    if (!list.length) { $("grid").innerHTML = ""; $("status").hidden = false; $("status").textContent = "No items here yet."; return; }
    $("status").hidden = true;
    $("grid").innerHTML = list.map(p => {
      const q = cart[p.id] || 0, sold = p.stock < 1;
      const tag = sold ? `<span class="tag">Sold out</span>` : p.stock <= 5 ? `<span class="tag low">Only ${p.stock} left</span>` : "";
      const img = p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : `<span class="ph">${esc(p.name[0])}</span>`;
      const ctl = sold ? `<button class="add" disabled>Sold out</button>`
        : q ? `<div class="step"><button data-id="${p.id}" data-d="-1" aria-label="Remove one ${esc(p.name)}">&minus;</button><span>${q}</span><button data-id="${p.id}" data-d="1" aria-label="Add one ${esc(p.name)}">+</button></div>`
        : `<button class="add" data-id="${p.id}" data-d="1">Add</button>`;
      return `<article class="card${sold ? " sold" : ""}"><div class="photo">${img}${tag}</div><div class="body"><h3>${esc(p.name)}</h3><p class="desc">${esc(p.description)}</p><div class="buy"><span class="price">${money(p.price)}</span>${ctl}</div></div></article>`;
    }).join("");
  }

  const lines = () => Object.entries(cart).map(([id, q]) => ({ p: products.find(x => x.id === id), q })).filter(l => l.p && l.q > 0);
  const total = () => lines().reduce((s, l) => s + l.p.price * l.q, 0);
  const count = () => lines().reduce((s, l) => s + l.q, 0);

  function change(id, d) {
    const p = products.find(x => x.id === id); if (!p) return;
    const q = Math.max(0, Math.min((cart[id] || 0) + d, p.stock, 20));
    if (q) cart[id] = q; else delete cart[id];
    saveCart(); renderGrid(); renderCart();
  }

  function renderCart() {
    const c = count();
    $("cartCount").hidden = !c; $("cartCount").textContent = c;
    $("bar").hidden = !c;
    $("barCount").textContent = `View cart · ${c} item${c === 1 ? "" : "s"}`;
    $("barTotal").textContent = money(total());
    $("sumTotal").textContent = money(total());
    $("payBtn").textContent = c ? `Pay ${money(total())}` : "Pay now";
    $("lines").innerHTML = c ? lines().map(({ p, q }) => `
      <div class="line"><div class="t">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : esc(p.name[0])}</div>
      <div class="n"><b>${esc(p.name)}</b><small>${money(p.price)} each</small></div>
      <div class="step"><button data-id="${p.id}" data-d="-1" aria-label="Remove one">&minus;</button><span>${q}</span><button data-id="${p.id}" data-d="1" aria-label="Add one">+</button></div>
      <div class="amt">${money(p.price * q)}</div></div>`).join("") : `<p class="empty-cart">Your cart is empty.</p>`;
  }

  // ----- events -----
  document.addEventListener("click", e => {
    const b = e.target.closest("button[data-id]");
    if (b) change(b.dataset.id, +b.dataset.d);
    const pill = e.target.closest(".pill");
    if (pill) { cat = pill.dataset.cat; renderCats(); renderGrid(); }
  });

  const openDrawer = () => { $("drawerBg").classList.add("open"); $("viewCart").hidden = false; $("viewDone").hidden = true; };
  const closeDrawer = () => $("drawerBg").classList.remove("open");
  $("openCart").onclick = openDrawer;
  $("barBtn").onclick = openDrawer;
  $("closeCart").onclick = closeDrawer;
  $("drawerBg").addEventListener("click", e => { if (e.target === $("drawerBg")) closeDrawer(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });
  $("doneBtn").onclick = () => { closeDrawer(); load(); };

  // remember contact details on this phone
  const FIELDS = { fName: "name", fRoom: "room", fPhone: "phone" };
  for (const [id, k] of Object.entries(FIELDS)) {
    try { $(id).value = localStorage.getItem("c_" + k) || ""; } catch (e) {}
    $(id).addEventListener("input", () => { try { localStorage.setItem("c_" + k, $(id).value); } catch (e) {} });
  }

  const showErr = m => { $("err").textContent = m; $("err").hidden = !m; };

  $("form").addEventListener("submit", async e => {
    e.preventDefault();
    showErr("");
    if (!count()) return showErr("Your cart is empty.");
    const customer = { name: $("fName").value, room: $("fRoom").value, phone: $("fPhone").value, note: $("fNote").value };
    if (!customer.name.trim() || !customer.room.trim()) return showErr("Please enter your name and room number or address.");
    if (customer.phone.replace(/\D/g, "").length < 10) return showErr("Please enter a valid phone number.");

    $("payBtn").disabled = true;
    try {
      const res = await fetch("/api/checkout", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: lines().map(l => ({ id: l.p.id, qty: l.q })), customer }),
      });
      const data = await res.json();
      if (!res.ok) { showErr(data.error || "Could not start payment."); $("payBtn").disabled = false; load(); return; }

      const rzp = new Razorpay({
        key: data.key_id,
        amount: data.amount,
        currency: "INR",
        order_id: data.razorpay_order_id,
        name: C.STORE_NAME,
        description: "Order #" + data.order_no,
        prefill: { name: customer.name, contact: customer.phone },
        theme: { color: "#e2491f" },
        handler: async resp => {
          let ok = false;
          try {
            const v = await fetch("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(resp) });
            ok = v.ok;
          } catch (err) {}
          cart = {}; saveCart(); renderCart();
          $("viewCart").hidden = true; $("viewDone").hidden = false;
          $("doneText").textContent = `Thank you, ${customer.name.trim()}. Order #${data.order_no} is paid and the hotel has been told. ` +
            (ok ? "It will be brought to your room soon." : "Confirmation may take a minute. Please keep this number.");
          $("payBtn").disabled = false;
        },
        modal: { ondismiss: () => { $("payBtn").disabled = false; } },
      });
      rzp.on("payment.failed", r => { showErr((r.error && r.error.description) || "Payment failed. Please try again."); $("payBtn").disabled = false; });
      rzp.open();
    } catch (err) {
      showErr("Network problem. Please try again.");
      $("payBtn").disabled = false;
    }
  });

  renderCart();
  load();
})();
