const nf = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 12,420.00 */
export const money = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === "" ? "—" : nf.format(Number(v));

export const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/** 2026-01-05 → 05/01/2026 */
export const dmy = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

export const DEPOTS: Record<number, string> = { 1: "القرارة", 2: "الجزائر" };
export const route = (from: number, to: number) => `${DEPOTS[from] ?? "?"} ← ${DEPOTS[to] ?? "?"}`;

export const PAY_MODES: Record<string, { label: string; tone: string }> = {
  origin: { label: "مدفوع عند الإرسال", tone: "ok" },
  destination: { label: "يدفع عند الوصول", tone: "info" },
  account: { label: "على الحساب", tone: "muted" },
  unpaid: { label: "آجل (دين)", tone: "bad" },
  free: { label: "دون مبلغ", tone: "muted" },
  unknown: { label: "الدفع غير محدد", tone: "warn" },
};

export const ROLES: Record<string, string> = {
  admin: "المدير العام",
  manager: "مسير",
  agent: "عون مخزن",
  driver: "سائق",
  viewer: "مشاهد",
};

export const CATEGORIES: Record<string, string> = {
  transport: "أجرة النقل",
  client_payment: "دفعة زبون",
  transfer_in: "حوالة (إيداع)",
  transfer_out: "حوالة (دفع)",
  fuel: "وقود",
  food: "إطعام",
  road: "مصاريف الطريق",
  wage: "أجرة",
  advance: "تسبيق / سلفة",
  rent: "كراء",
  electricity: "كهرباء وماء",
  purchase: "شراء",
  repair: "تصليح",
  other: "أخرى",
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
  const n = Number(String(v).replace(/[\s,]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** "2026-11" → ["2026-11-01", "2026-12-01"] (string math, no timezone shift) */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return [`${month}-01`, `${ny}-${String(nm).padStart(2, "0")}-01`];
}
export const thisMonth = () => today().slice(0, 7);
