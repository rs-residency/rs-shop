// Helpers shared by the shop, admin and policy pages.
window.esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// A feature is ON unless the owner switched it off in Admin > Settings > Features.
window.feat = (S, k) => !(S && S.features && S.features[k] === false);

// Store settings come from the database (editable in Admin > Settings); config.js supplies fallbacks.
window.loadSettings = async function () {
  const C = window.APP_CONFIG;
  const s = {
    hotel_name: "RS Hotels", store_name: C.STORE_NAME || "RS Hotels Shop", tagline: C.TAGLINE || "",
    phone: "", email: "", address: "", support_hours: "", announcement: "",
    accepting_orders: true, min_order: 0, accent: "#0071e3",
  };
  try {
    const r = await fetch(`${C.SUPABASE_URL}/rest/v1/settings?id=eq.1&select=*`, {
      headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY },
    });
    if (r.ok) {
      const [row] = await r.json();
      if (row) for (const k in row) if (row[k] !== null && row[k] !== "") s[k] = row[k];
    }
  } catch (e) {}
  return s;
};

// Theme presets: Ocean (default, uses the custom accent colour), Sunset, Mint, Midnight.
window.THEMES = {
  ocean:    { name: "Ocean",    accent: null,      swatch: "linear-gradient(135deg,#8fc8ff,#0071e3)" },
  sunset:   { name: "Sunset",   accent: "#e8590c", swatch: "linear-gradient(135deg,#ffb98a,#e8590c)" },
  mint:     { name: "Mint",     accent: "#0b8f6a", swatch: "linear-gradient(135deg,#9ef0cf,#0b8f6a)" },
  midnight: { name: "Midnight", accent: "#7c83ff", swatch: "linear-gradient(135deg,#3b3fa8,#7c83ff)" },
};
window.applyTheme = function (key, customAccent) {
  const t = window.THEMES[key] ? key : "ocean";
  const el = document.documentElement;
  if (t === "ocean") el.removeAttribute("data-preset"); else el.setAttribute("data-preset", t);
  window.applyAccent(window.THEMES[t].accent || customAccent || "#0071e3");
};
// Is the seasonal banner showing today (in the shop's time zone)? Dates are YYYY-MM-DD.
window.bannerActive = function (s) {
  if (!s || !s.banner_text || !String(s.banner_text).trim()) return false;
  let today;
  try { today = new Intl.DateTimeFormat("en-CA", { timeZone: s.timezone || "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  catch (e) { today = new Date().toISOString().slice(0, 10); }
  if (s.banner_from && today < s.banner_from) return false;
  if (s.banner_to && today > s.banner_to) return false;
  return true;
};

window.applyAccent = function (hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return;
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  const st = document.documentElement.style;
  st.setProperty("--accent", hex);
  st.setProperty("--accent-ink", lum > 165 ? "#111" : "#fff");
};

// Soft ripple on press for buttons (skips anything marked no-ripple).
(function () {
  const SEL = ".btn,.add,.step button,.pay,.seg button,.x,.stk button,.bar button,.themebtn";
  document.addEventListener("pointerdown", e => {
    const el = e.target.closest(SEL);
    if (!el || el.disabled || el.classList.contains("no-ripple")) return;
    el.classList.add("has-ripple");
    const r = el.getBoundingClientRect(), size = Math.max(r.width, r.height) * 2.2;
    const s = document.createElement("span");
    s.className = "ripple";
    s.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    el.appendChild(s);
    setTimeout(() => s.remove(), 650);
  }, { passive: true });
})();

// ---------- Opening hours and meal time slots (same rules as the server) ----------
window.Avail = (function () {
  const mins = t => { const [h, m] = String(t || "0:0").split(":"); return (+h) * 60 + (+m || 0); };
  function now(tz) {
    let parts;
    try { parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz || "Asia/Kolkata", hour12: false, hour: "2-digit", minute: "2-digit", weekday: "short" }).formatToParts(new Date()); }
    catch (e) { return now("Asia/Kolkata"); }
    const g = t => parts.find(p => p.type === t).value;
    return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday")), minutes: (+g("hour") % 24) * 60 + +g("minute") };
  }
  function inWindow(n, from, to, days) {
    const a = mins(from), b = mins(to), d = String(days || "0123456");
    if (a === b) return d.includes(String(n.day));
    if (a < b) return d.includes(String(n.day)) && n.minutes >= a && n.minutes < b;
    if (n.minutes >= a) return d.includes(String(n.day));
    return n.minutes < b && d.includes(String((n.day + 6) % 7));
  }
  const fmt = t => { const m = mins(t), h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
  const range = (a, b) => `${fmt(a)} to ${fmt(b)}`;
  const shopOpen = (S, n) => !S.hours_enabled || inWindow(n, S.open_time, S.close_time, S.open_days);
  const slotOpen = (slot, n) => !slot || !slot.active || inWindow(n, slot.start_time, slot.end_time, slot.days);
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return { now, inWindow, fmt, range, shopOpen, slotOpen, DAYS };
})();

// Load a heavy library only when it is needed (cached, so each one loads once)
window.loadScript = (() => { const seen = {}; return url => seen[url] || (seen[url] = new Promise((ok, no) => { const s = document.createElement("script"); s.src = url; s.async = true; s.onload = ok; s.onerror = () => { delete seen[url]; no(new Error("Could not load " + url)); }; document.head.appendChild(s); })); })();
window.LIBS = { jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js", razorpay: "https://checkout.razorpay.com/v1/checkout.js", qr: "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js" };
