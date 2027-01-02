// Languages for the guest pages: English, Telugu, Tamil, Hindi. Guests pick one with the button next to the theme button.
// How it works: the page is written in English. This file swaps any English text it knows for the chosen language
// (and keeps doing so when the page changes). Anything it does not know (for example product names you typed) stays as it is.
(() => {
  const LANGS = { en: ["English", "EN"], te: ["తెలుగు", "తె"], ta: ["தமிழ்", "த"], hi: ["हिन्दी", "हि"] };
  const IDX = { te: 0, ta: 1, hi: 2 };
  const EN = { en: "English", te: "Telugu", ta: "Tamil", hi: "Hindi" };
  const FONTS = { te: "Noto+Sans+Telugu", ta: "Noto+Sans+Tamil", hi: "Noto+Sans+Devanagari" };
  let lang = "en", enabled = true;
  const eff = () => (enabled ? lang : "en");
  try { const s = localStorage.getItem("lang"); if (LANGS[s]) lang = s; } catch (e) {}
  const root = document.documentElement;

  const D = window.I18N_WORDS || {};      // exact English text -> [telugu, tamil, hindi]
  const P = window.I18N_PATTERNS || [];   // [regex, [telugu, tamil, hindi]] with $1, $2 for the captured parts

  const missing = window.__i18nMissing = new Set();
  function tr1(core, i) {
    const hit = D[core]; if (hit) return hit[i];
    for (const [re, arr] of P) { const m = core.match(re); if (m) return arr[i].replace(/\$(\d)/g, (_, n) => { const c = m[n] || ""; return D[c] ? D[c][i] : c; }); }
    return null;
  }
  function tr(s) {
    if (eff() === "en") return s;
    const core = s.trim(); if (!core) return s;
    const lead = s.slice(0, s.indexOf(core)), trail = s.slice(s.indexOf(core) + core.length), i = IDX[eff()];
    const hit = D[core]; if (hit) return lead + hit[i] + trail;
    for (const [re, arr] of P) {
      const m = core.match(re);
      if (m) return lead + arr[i].replace(/\$(\d)/g, (_, n) => { const c = m[n] || ""; return D[c] ? D[c][i] : c; }) + trail;
    }
    // a paragraph made of several known sentences: translate each sentence on its own
    const parts = core.split(/(?<=[.!?])\s+/);
    if (parts.length > 1) {
      let any = false;
      const out = parts.map(x => { const r = tr1(x, i); if (r !== null) any = true; return r === null ? x : r; });
      if (any) return lead + out.join(" ") + trail;
    }
    if (/[A-Za-z]{3}/.test(core)) missing.add(core);
    return s;
  }

  const SKIP = "SCRIPT,STYLE,TEXTAREA,CODE,NOSCRIPT,[data-notr]";
  const ATTRS = ["placeholder", "aria-label", "title"];
  function text(n) {
    if (n.__tr !== undefined && n.data !== n.__tr) n.__en = n.data;         // the page changed this text: new English source
    if (n.__en === undefined) n.__en = n.data;
    const out = tr(n.__en); n.__tr = out; if (n.data !== out) n.data = out;
  }
  function attrs(el) {
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a); el.__a = el.__a || {};
      if (el.__a[a] && el.__a[a].t !== cur) el.__a[a] = { en: cur, t: cur };
      if (!el.__a[a]) el.__a[a] = { en: cur, t: cur };
      const out = tr(el.__a[a].en); el.__a[a].t = out; if (cur !== out) el.setAttribute(a, out);
    }
  }
  function walk(node) {
    if (node.nodeType === 3) { if (!node.parentElement || !node.parentElement.closest(SKIP)) text(node); return; }
    if (node.nodeType !== 1 || node.matches(SKIP) || node.closest("[data-notr]")) return;
    attrs(node);
    for (const c of node.childNodes) walk(c);
    if (node.querySelectorAll) node.querySelectorAll("[placeholder],[aria-label],[title]").forEach(attrs);
  }
  let busy = false;
  const mo = new MutationObserver(list => {
    if (busy) return; busy = true;
    try {
      for (const m of list) {
        if (m.type === "characterData") { const n = m.target; if (n.parentElement && !n.parentElement.closest(SKIP) && n.data !== n.__tr) text(n); }
        else if (m.type === "attributes") { if (!m.target.closest("[data-notr]")) attrs(m.target); }
        else m.addedNodes.forEach(walk);
      }
    } finally { busy = false; }
    mo.takeRecords();
  });
  function start() { mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS }); }
  function apply() {
    busy = true; try { walk(document.body); } finally { busy = false; }
    mo.takeRecords();
  }
  function fontFor(l) {
    if (!FONTS[l] || document.getElementById("font-" + l)) return;
    const k = document.createElement("link"); k.id = "font-" + l; k.rel = "stylesheet"; k.media = "print"; k.onload = () => { k.media = "all"; };
    k.href = `https://fonts.googleapis.com/css2?family=${FONTS[l]}:wght@400;500;600;700&display=swap`; document.head.appendChild(k);
  }
  function set(l) {
    if (!LANGS[l]) return; lang = l;
    try { localStorage.setItem("lang", l); } catch (e) {}
    root.lang = eff(); fontFor(l); apply(); paintBtn(); document.dispatchEvent(new CustomEvent("langchange", { detail: l }));
  }
  // Admin > Settings > Features > "Languages" can switch the whole thing off
  function refresh() {
    const on = !window.SHOP || window.feat(window.SHOP, "languages");
    if (on !== enabled) { enabled = on; root.lang = eff(); apply(); }
    if (btn) btn.parentNode.hidden = !enabled;
  }
  document.addEventListener("shop-settings", refresh);
  window.T = { get lang() { return lang; }, set, tr, LANGS, refresh() { if (eff() !== "en") apply(); } };

  // ---- the button (left of the theme button) and its small menu ----
  let btn, menu;
  function paintBtn() {
    if (!btn) return; btn.querySelector("b").textContent = LANGS[lang][1];
    menu.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", b.dataset.l === lang ? "true" : "false"));
  }
  function build() {
    const theme = document.querySelector(".themebtn"); if (!theme) return;
    const wrap = document.createElement("div"); wrap.className = "langwrap"; wrap.setAttribute("data-notr", "");
    wrap.innerHTML = `<button class="themebtn langbtn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Language"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.7 2.6 4 5.6 4 9s-1.3 6.4-4 9c-2.7-2.6-4-5.6-4-9s1.3-6.4 4-9z"/></svg><b></b></button>
      <div class="langmenu glass-2" role="menu" hidden>${Object.entries(LANGS).map(([k, v], n) => `<button type="button" role="menuitemradio" data-l="${k}" aria-checked="false" style="--n:${n}"><i>${v[1]}</i><span>${v[0]}</span><small>${EN[k]}</small><em aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></em></button>`).join("")}</div>`;
    theme.parentNode.insertBefore(wrap, theme);
    btn = wrap.querySelector(".langbtn"); menu = wrap.querySelector(".langmenu");
    const close = () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); };
    btn.onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute("aria-expanded", String(!menu.hidden)); if (window.FX) window.FX.buzz(6); };
    menu.onclick = e => { const b = e.target.closest("[data-l]"); if (!b) return; set(b.dataset.l); close(); if (window.FX) window.FX.buzz(8); };
    document.addEventListener("click", e => { if (!wrap.contains(e.target)) close(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { close(); btn.focus(); } });
    btn.setAttribute("aria-label", "Language"); paintBtn();
  }
  function init() { build(); root.lang = lang; fontFor(lang); apply(); start(); paintBtn(); refresh(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
