
import { isFr, tf, tt } from "./i18n";
const nf = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const NB = "\u00a0"; // no-break space: a number never splits across two lines
/** left-to-right isolate: «3 150,00» never gets reversed inside Arabic text, toasts or <option> labels */
const iso = (t: string) => `\u2066${t}\u2069`;
/** 123 456,65 — space between thousands, comma before the cents */
export const money = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? "—"
    : iso(nf.format(Number(v)).replace(/,/g, NB).replace(".", ","));
/** whole numbers (km, counts): 12 480 */
export const int = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? "—"
    : iso(Math.round(Number(v)).toLocaleString("en-US").replace(/,/g, NB));
/** phone: 0560 05 88 99 (mobile, 10 digits) — 029 12 34 56 (landline, 9 digits); anything else is shown as typed */
export const phone = (v: string | null | undefined, isolate = true) => {
  if (!v) return "";
  if (!/^[\d\s.-]+$/.test(v)) return v;
  const d = v.replace(/\D/g, "");
  const out = d.length === 10 ? `${d.slice(0, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)} ${d.slice(8)}`
    : d.length === 9 ? `${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7)}` : v;
  return isolate ? iso(out.replace(/ /g, NB)) : out;
};
/** the same format for a text box (plain spaces, no hidden marks) */
export const phoneField = (v: string | null | undefined) => phone(v, false);
/** what a phone input stores: digits only when the user typed only a number */
export const phoneIn = (v: string) => (/^[\d\s.-]*$/.test(v) ? v.replace(/\D/g, "") : v);

export const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/** 2026-01-05 → 05/01/2026 */
export const dmy = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

export const DEPOTS: Record<number, string> = { 1: tt("القرارة"), 2: tt("الجزائر") };
/** always Arabic: printed receipts and messages to clients */
export const DEPOTS_AR: Record<number, string> = { 1: "القرارة", 2: "الجزائر" };
export const route = (from: number, to: number) => `${DEPOTS[from] ?? "?"} ${isFr ? "→" : "←"} ${DEPOTS[to] ?? "?"}`;

export const PAY_MODES: Record<string, { label: string; tone: string }> = {
  origin: { label: tt("مدفوع عند الإرسال"), tone: "ok" },
  destination: { label: tt("يدفع عند الوصول"), tone: "info" },
  account: { label: tt("على الحساب"), tone: "muted" },
  unpaid: { label: tt("آجل (دين)"), tone: "bad" },
  free: { label: tt("دون مبلغ"), tone: "muted" },
  unknown: { label: tt("آجل (دين)"), tone: "bad" },
};

export const ROLES: Record<string, string> = {
  admin: tt("المدير العام"),
  manager: tt("مُسيِّر"),
  agent: tt("عون مخزن"),
  driver: tt("سائق"),
  viewer: tt("مشاهد"),
};

export const CATEGORIES: Record<string, string> = {
  transport: tt("أجرة النقل"),
  client_payment: tt("دفعة زبون"),
  transfer_in: tt("حوالة (إيداع)"),
  transfer_out: tt("حوالة (دفع)"),
  fuel: tt("وقود"),
  food: tt("إطعام"),
  road: tt("مصاريف الطريق"),
  wage: tt("أجرة"),
  advance: tt("سلفة"),
  rent: tt("كراء"),
  electricity: tt("كهرباء وماء"),
  purchase: tt("شراء"),
  repair: tt("تصليح"),
  other: tt("أخرى"),
};

export const norm = (s: string) =>
  (s ?? "")
    .replace(/ـ/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");

export const num = (v: string | number | null | undefined) => {
  if (v === null || v === undefined) return 0;
  let t = String(v).replace(/[\s\u00a0]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  // "123 456,65" / "1500,5" (comma = cents, the app's format) → 123456.65 ; "12,420.00" (old format) → 12420.00
  if (!t.includes(".") && /^-?\d+,\d*$/.test(t)) t = t.replace(",", ".");
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** "2026-11" → ["2026-11-01", "2026-12-01"] (string math, no timezone shift) */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return [`${month}-01`, `${ny}-${String(nm).padStart(2, "0")}-01`];
}
export const thisMonth = () => today().slice(0, 7);
