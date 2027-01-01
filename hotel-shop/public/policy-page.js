// Renders one policy as a full page (used by /contact, /terms, /privacy, /refund).
(async () => {
  const key = document.body.dataset.policy;
  const s = await window.loadSettings();
  window.applyTheme(s.theme, s.accent);
  const p = window.buildPolicy(key, s);
  document.title = `${p.title} | ${s.hotel_name}`;
  document.getElementById("polTitle").textContent = p.title;
  document.getElementById("polBody").innerHTML = p.html;
  document.getElementById("brand").textContent = s.store_name;
  document.getElementById("copy").textContent = `© ${new Date().getFullYear()} ${s.hotel_name}`;
  document.getElementById("links").innerHTML = window.POLICY_LIST.map(x => `<a href="${x.path}"${x.key === key ? ' aria-current="page"' : ""}>${window.esc(x.title)}</a>`).join("");
})();
