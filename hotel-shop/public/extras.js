// Shop extras: drag-down sheets, swipe to remove from cart, photo zoom, time-of-day art, floating live-order bar.
// Each one has its own switch in Admin > Settings > Features.
(() => {
  const $ = id => document.getElementById(id);
  const on = k => window.SHOP && window.feat(window.SHOP, k);
  const FX = () => window.FX || { buzz() {}, off: false };

  // ---- drag a sheet down to close (grab bar at the top of the product and cart sheets) ----
  ["prodBg", "cartBg"].forEach(id => {
    const bg = $(id), m = bg && bg.querySelector(".modal"); if (!m) return;
    const grab = document.createElement("div"); grab.className = "grab"; grab.setAttribute("aria-hidden", "true"); grab.innerHTML = "<i></i>";
    m.insertBefore(grab, m.firstChild);
    let s = null;
    grab.addEventListener("pointerdown", e => { if (!on("sheet_drag")) return; s = { y: e.clientY, d: 0, id: e.pointerId }; grab.setPointerCapture(e.pointerId); m.style.transition = "none"; });
    grab.addEventListener("pointermove", e => {
      if (!s) return; s.d = Math.max(0, e.clientY - s.y);
      m.style.transform = `translateY(${s.d}px)`; bg.style.setProperty("--fade", String(Math.max(.2, 1 - s.d / 500)));
    });
    const end = () => {
      if (!s) return; const d = s.d; s = null; m.style.transition = "transform .4s cubic-bezier(.34,1.56,.64,1)";
      if (d > 110) { FX().buzz(8); bg.querySelector("[data-close]").click(); setTimeout(() => { m.style.transform = ""; m.style.transition = ""; }, 300); }
      else { m.style.transform = ""; setTimeout(() => { m.style.transition = ""; }, 420); }
    };
    grab.addEventListener("pointerup", end); grab.addEventListener("pointercancel", end);
  });

  // ---- swipe a cart line to the left to remove it ----
  (() => {
    const list = $("lines"); let s = null;
    list.addEventListener("pointerdown", e => {
      if (!on("cart_swipe") || e.pointerType === "mouse") return;
      const line = e.target.closest(".line"); if (!line) return;
      s = { line, x: e.clientX, y: e.clientY, d: 0, lock: false, id: e.pointerId };
    });
    list.addEventListener("pointermove", e => {
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (!s.lock) { if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; } if (Math.abs(dx) < 10) return; s.lock = true; s.line.style.transition = "none"; try { s.line.setPointerCapture(e.pointerId); } catch (x) {} }
      s.d = Math.min(0, Math.max(-140, dx)); s.line.style.transform = `translateX(${s.d}px)`;
      s.line.classList.toggle("sw-del", s.d < -80); s.line.style.opacity = String(1 - Math.abs(s.d) / 260);
    });
    const end = e => {
      if (!s || e.pointerId !== s.id) return; const { line, d, lock } = s; s = null; if (!lock) return;
      if (d < -80) {
        FX().buzz(14); line.style.transition = "transform .25s ease, opacity .25s"; line.style.transform = "translateX(-110%)"; line.style.opacity = "0";
        const minus = line.querySelector('button[data-d="-1"]'), q = Number(line.querySelector(".step span")?.textContent) || 1;
        setTimeout(() => { for (let i = 0; i < q; i++) minus && minus.click(); }, 220);
      } else { line.style.transition = "transform .4s cubic-bezier(.34,1.56,.64,1), opacity .3s"; line.style.transform = ""; line.style.opacity = ""; line.classList.remove("sw-del"); }
    };
    list.addEventListener("pointerup", end); list.addEventListener("pointercancel", end);
  })();

  // ---- tap the product photo to zoom (tap again or press Esc to close; drag to move; pinch on phones) ----
  $("pmPhoto").addEventListener("click", e => {
    const img = e.target.closest("img"); if (!img || !on("photo_zoom")) return;
    const lb = document.createElement("div"); lb.className = "lightbox"; lb.innerHTML = `<img alt=""><button class="x" aria-label="Close">&times;</button>`; lb.querySelector("img").src = img.src; lb.querySelector("img").alt = img.alt || "";
    document.body.appendChild(lb); const im = lb.querySelector("img");
    let sc = 1, tx = 0, ty = 0; const pts = new Map(); let d0 = 0, sc0 = 1, mv = false;
    const paint = () => { im.style.transform = `translate(${tx}px,${ty}px) scale(${sc})`; };
    const close = () => { lb.classList.add("out"); setTimeout(() => lb.remove(), 220); document.removeEventListener("keydown", esc); };
    const esc = ev => { if (ev.key === "Escape") { ev.stopPropagation(); close(); } };
    document.addEventListener("keydown", esc, true);
    lb.querySelector(".x").onclick = close;
    lb.addEventListener("pointerdown", ev => { pts.set(ev.pointerId, [ev.clientX, ev.clientY]); mv = false; if (pts.size === 2) { const [a, b] = [...pts.values()]; d0 = Math.hypot(a[0] - b[0], a[1] - b[1]); sc0 = sc; } });
    lb.addEventListener("pointermove", ev => {
      if (!pts.has(ev.pointerId)) return; const old = pts.get(ev.pointerId); pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; sc = Math.min(4, Math.max(1, sc0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / d0)); mv = true; paint(); }
      else if (sc > 1) { tx += ev.clientX - old[0]; ty += ev.clientY - old[1]; mv = true; paint(); }
    });
    const up = ev => { pts.delete(ev.pointerId); if (pts.size === 0 && !mv && !ev.target.closest(".x")) { if (sc > 1) { sc = 1; tx = ty = 0; } else sc = 2.2; im.style.transition = "transform .35s cubic-bezier(.34,1.56,.64,1)"; paint(); setTimeout(() => { im.style.transition = ""; }, 380); } if (sc === 1) { tx = ty = 0; paint(); } };
    lb.addEventListener("pointerup", up); lb.addEventListener("pointercancel", ev => pts.delete(ev.pointerId));
    lb.addEventListener("click", ev => { if (ev.target === lb) close(); });
  });

  // ---- time-of-day art in the hero, and floating live-order bar ----
  const art = document.createElement("span"); art.className = "heroart"; art.setAttribute("aria-hidden", "true");
  document.querySelector(".hero").appendChild(art);
  function tidy() {
    if (!window.SHOP || !window.SHOP.hotel_name) return;
    const n = window.Avail.now(window.SHOP.timezone), h = Math.floor(n.minutes / 60);
    const e = h < 5 ? "🌙" : h < 11 ? "☀️" : h < 16 ? "🌤️" : h < 19 ? "🌇" : "🌙";
    art.hidden = !on("hero_art"); art.textContent = e; art.dataset.t = h < 5 || h >= 19 ? "night" : "day";
    document.documentElement.classList.toggle("livebar", !!on("live_bar")); document.documentElement.classList.toggle("sheets", !!on("sheet_drag"));
  }
  tidy(); document.addEventListener("shop-settings", tidy); setInterval(tidy, 2000);
})();
