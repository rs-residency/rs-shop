// Shared effects: confetti, toasts, count-up numbers, fly-to-cart, card glow and tilt, haptics.
// Everything is skipped for people who asked their device to reduce motion.
window.FX = (function () {
  const api = { off: false };
  const reduce = () => api.off || matchMedia("(prefers-reduced-motion:reduce)").matches;

  function confetti(count = 140) {
    if (reduce()) return;
    const cv = document.createElement("canvas"); cv.className = "fx-confetti";
    cv.width = innerWidth; cv.height = innerHeight; document.body.appendChild(cv);
    const ctx = cv.getContext("2d");
    const css = getComputedStyle(document.documentElement);
    const colours = [css.getPropertyValue("--accent").trim() || "#0071e3", "#ff5d8f", "#ffc83d", "#34c98a", "#8f7bff", "#4cc9ff"];
    const ps = Array.from({ length: count }, () => ({
      x: innerWidth / 2 + (Math.random() - .5) * 160, y: innerHeight * .62, r: 4 + Math.random() * 5,
      vx: (Math.random() - .5) * 15, vy: -9 - Math.random() * 11, rot: Math.random() * 6, vr: (Math.random() - .5) * .4,
      c: colours[(Math.random() * colours.length) | 0], shape: Math.random() < .5,
    }));
    let t0 = performance.now();
    (function frame(t) {
      const dt = Math.min(2, (t - t0) / 16.7); t0 = t;
      ctx.clearRect(0, 0, cv.width, cv.height);
      let alive = 0;
      for (const p of ps) {
        p.vy += .35 * dt; p.vx *= .995; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        if (p.y < cv.height + 20) alive++;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
        if (p.shape) ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); else { ctx.beginPath(); ctx.arc(0, 0, p.r / 1.6, 0, 7); ctx.fill(); }
        ctx.restore();
      }
      if (alive) requestAnimationFrame(frame); else cv.remove();
    })(t0);
  }

  function toast(msg, kind) {
    let box = document.getElementById("fxToasts");
    if (!box) { box = document.createElement("div"); box.id = "fxToasts"; box.setAttribute("aria-live", "polite"); document.body.appendChild(box); }
    const t = document.createElement("div"); t.className = "fx-toast glass-2 " + (kind || ""); t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 400); }, 3200);
  }

  function countUp(el, to, fmt, ms = 700) {
    fmt = fmt || (n => Math.round(n).toLocaleString("en-IN"));
    if (reduce() || !isFinite(to)) { el.textContent = fmt(to); return; }
    const from = Number(el.dataset.v || 0); el.dataset.v = to;
    const t0 = performance.now();
    (function step(t) {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }

  function flyTo(fromEl, toEl, text) {
    if (reduce() || !fromEl || !toEl) return;
    const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
    const dot = document.createElement("div"); dot.className = "fx-fly"; dot.textContent = text || "+1";
    dot.style.left = a.left + a.width / 2 + "px"; dot.style.top = a.top + a.height / 2 + "px";
    document.body.appendChild(dot);
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    dot.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: `translate(calc(-50% + ${dx * .5}px),calc(-50% + ${dy * .5 - 60}px)) scale(1.2)`, opacity: 1, offset: .5 },
      { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.3)`, opacity: .2 }], { duration: 650, easing: "cubic-bezier(.4,0,.2,1)" }).onfinish = () => dot.remove();
  }

  const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms || 12); } catch (e) {} };

  // Soft light that follows the pointer, plus a small 3D tilt, on anything with .fx-spot
  if (matchMedia("(hover:hover) and (pointer:fine)").matches) {
    document.addEventListener("pointermove", e => {
      const el = e.target.closest && e.target.closest(".fx-spot"); if (!el || reduce()) return;
      const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      el.style.setProperty("--mx", x + "px"); el.style.setProperty("--my", y + "px");
      if (el.classList.contains("fx-tilt")) {
        el.style.setProperty("--ry", ((x / r.width) - .5) * 7 + "deg"); el.style.setProperty("--rx", (.5 - (y / r.height)) * 7 + "deg");
      }
    }, { passive: true });
    document.addEventListener("pointerout", e => {
      const el = e.target.closest && e.target.closest(".fx-tilt"); if (el && !el.contains(e.relatedTarget)) { el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); }
    });
  }
  // One shared feel: a tiny tick on every button press (phones that support it)
  document.addEventListener("pointerdown", e => {
    if (api.off || reduce() || e.pointerType === "mouse") return;
    const el = e.target.closest && e.target.closest("button,.btn,a.btn,.add,.swatch,[role=button]");
    if (el && !el.disabled) buzz(6);
  }, { passive: true });
  Object.assign(api, { confetti, toast, countUp, flyTo, buzz, reduce });
  return api;
})();
