import { FR } from "./fr";

/* Arabic is the app's language; French is a full translation chosen per user.
   The language is fixed when the app starts (changing it reloads the page),
   so labels built once at start (menus, permissions…) are in the right language too. */
export type Lang = "ar" | "fr";
export const LANG: Lang = (() => { try { return localStorage.getItem("ts-lang") === "fr" ? "fr" : "ar"; } catch { return "ar"; } })();
export const isFr = LANG === "fr";

/** translate a fixed text */
export function tt(s: string): string {
  return isFr ? FR[s] ?? FR[s.trim()] ?? s : s;
}
/** translate a text with values: tf("سُلِّم {0} طرد", n) */
export function tf(s: string, ...a: unknown[]): string {
  return tt(s).replace(/\{(\d+)\}/g, (_, i) => { const v = a[Number(i)]; return v === null || v === undefined ? "" : String(v); });
}
export function applyDocLang() {
  document.documentElement.lang = LANG;
  document.documentElement.dir = isFr ? "ltr" : "rtl";
}
export function saveLang(l: Lang) {
  try { localStorage.setItem("ts-lang", l); } catch { /* */ }
}
