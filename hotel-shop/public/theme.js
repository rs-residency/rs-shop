// Loaded in <head> so the saved light/dark choice applies before the page paints.
(function () {
  const root = document.documentElement;
  try { const t = localStorage.getItem("theme"); if (t === "dark" || t === "light") root.setAttribute("data-theme", t); } catch (e) {}
  const isDark = () => root.getAttribute("data-theme") === "dark" ||
    (!root.hasAttribute("data-theme") && matchMedia("(prefers-color-scheme:dark)").matches);
  function sync() {
    document.querySelectorAll(".themebtn").forEach(b => b.setAttribute("aria-label", isDark() ? "Switch to light mode" : "Switch to dark mode"));
  }
  document.addEventListener("click", e => {
    if (!e.target.closest(".themebtn")) return;
    const next = isDark() ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("theme", next); } catch (err) {}
    sync();
  });
  document.addEventListener("DOMContentLoaded", sync);
})();
