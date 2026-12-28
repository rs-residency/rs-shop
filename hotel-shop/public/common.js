// Helpers shared by the shop, admin and policy pages.
window.esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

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

window.applyAccent = function (hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return;
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  const st = document.documentElement.style;
  st.setProperty("--accent", hex);
  st.setProperty("--accent-ink", lum > 165 ? "#111" : "#fff");
};
