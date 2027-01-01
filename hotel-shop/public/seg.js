// Apple-style segmented controls: a glass thumb slides to the chosen button, and you can
// press, hold and drag across the bar; the choice is made when you let go.
(() => {
  const on = b => b.getAttribute("aria-pressed") === "true" || b.getAttribute("aria-selected") === "true";
  const btns = seg => [...seg.children].filter(x => x.tagName === "BUTTON");
  const buzz = n => { try { window.FX && !window.FX.off && window.FX.buzz(n); } catch (e) {} };

  function place(seg, target, animate = true) {
    const th = seg._thumb, b = target || btns(seg).find(x => on(x) && x.offsetWidth);
    if (!th) return;
    if (!b || !b.offsetWidth) { th.style.opacity = "0"; return; }
    th.style.opacity = "1";
    if (!animate) th.style.transition = "none";
    th.style.width = b.offsetWidth + "px"; th.style.height = b.offsetHeight + "px";
    th.style.transform = `translate(${b.offsetLeft}px,${b.offsetTop}px)`;
    if (!animate) { void th.offsetWidth; th.style.transition = ""; }
  }

  function init(seg) {
    if (seg._seg || seg.querySelector(":scope > .slider")) return;
    seg._seg = true; seg.classList.add("has-thumb");
    const th = document.createElement("i"); th.className = "seg-thumb"; th.setAttribute("aria-hidden", "true");
    seg._thumb = th; seg.prepend(th); place(seg, null, false);
    new MutationObserver(() => { if (!seg.contains(th)) seg.prepend(th); if (!drag) place(seg); })
      .observe(seg, { attributes: true, attributeFilter: ["aria-pressed", "aria-selected", "hidden"], subtree: true, childList: true });
    if (window.ResizeObserver) new ResizeObserver(() => { if (!drag) place(seg, null, false); }).observe(seg);
  }
  const scan = root => (root.querySelectorAll ? root.querySelectorAll(".seg") : []).forEach(init);
  scan(document);
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) { if (n.matches && n.matches(".seg")) init(n); scan(n); } })))
    .observe(document.documentElement, { childList: true, subtree: true });

  // ---------- press, hold and slide ----------
  let drag = null, mute = false;
  function activate() {
    if (!drag || drag.active) return;
    drag.active = true; drag.seg.classList.add("dragging"); buzz(12);
    try { drag.seg.setPointerCapture(drag.id); } catch (e) {}
    drag.start.classList.add("pre");
  }
  document.addEventListener("pointerdown", e => {
    const b = e.target.closest && e.target.closest(".seg.has-thumb > button");
    if (!b || b.disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    drag = { seg: b.parentElement, start: b, cur: b, x: e.clientX, y: e.clientY, id: e.pointerId, active: false, touch: e.pointerType !== "mouse" };
    if (drag.touch) drag.timer = setTimeout(activate, 230);
  });
  document.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = Math.hypot(e.clientX - drag.x, e.clientY - drag.y);
    if (!drag.active) {
      if (drag.touch) { if (moved > 10) { clearTimeout(drag.timer); drag = null; } return; }   // finger moved first: the page is scrolling
      if (moved < 5) return; activate();
    }
    const list = btns(drag.seg).filter(x => !x.disabled && x.offsetWidth);
    if (!list.length) return;
    let best = list.find(x => { const r = x.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right; });
    if (!best) best = e.clientX < list[0].getBoundingClientRect().left ? list[0] : list[list.length - 1];
    if (best !== drag.cur) {
      drag.cur.classList.remove("pre"); drag.cur = best; best.classList.add("pre"); place(drag.seg, best); buzz(8);
      const r = best.getBoundingClientRect(), s = drag.seg.getBoundingClientRect();
      if (r.left < s.left + 8) drag.seg.scrollBy({ left: r.left - s.left - 24, behavior: "smooth" });
      else if (r.right > s.right - 8) drag.seg.scrollBy({ left: r.right - s.right + 24, behavior: "smooth" });
    }
  });
  document.addEventListener("touchmove", e => { if (drag && drag.active && e.cancelable) e.preventDefault(); }, { passive: false });
  function finish(commit) {
    if (!drag) return; clearTimeout(drag.timer);
    const d = drag; drag = null;
    d.seg.classList.remove("dragging"); d.start.classList.remove("pre"); d.cur.classList.remove("pre");
    if (!d.active) return;
    mute = true; setTimeout(() => { mute = false; }, 60);    // swallow the browser's own click after a drag
    if (commit && d.cur !== d.start) { mute = false; d.cur.click(); mute = true; }
    place(d.seg);
  }
  document.addEventListener("pointerup", e => { if (drag && e.pointerId === drag.id) finish(true); });
  document.addEventListener("pointercancel", e => { if (drag && e.pointerId === drag.id) finish(false); });
  document.addEventListener("click", e => { if (mute) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener("contextmenu", e => { if (drag && drag.active) e.preventDefault(); });
})();
