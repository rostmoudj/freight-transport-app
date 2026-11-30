/* Night mode: follows the phone/computer setting unless the user picks one. */
export type ThemePref = "auto" | "dark" | "light";
const mq = () => window.matchMedia?.("(prefers-color-scheme: dark)");
export function themePref(): ThemePref {
  try { const v = localStorage.getItem("ts-theme"); return v === "dark" || v === "light" ? v : "auto"; } catch { return "auto"; }
}
export function isDark(p: ThemePref = themePref()) { return p === "dark" || (p === "auto" && !!mq()?.matches); }
export function applyTheme() {
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0a1316" : "#17323d");
}
export function setThemePref(p: ThemePref) {
  try { if (p === "auto") localStorage.removeItem("ts-theme"); else localStorage.setItem("ts-theme", p); } catch { /* */ }
  applyTheme();
}
export function initTheme() {
  applyTheme();
  mq()?.addEventListener?.("change", () => { if (themePref() === "auto") applyTheme(); });
}
