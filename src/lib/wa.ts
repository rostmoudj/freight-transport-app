import { DEPOTS_AR as DEPOTS } from "./fmt";

/** «0560 05 88 99» → 213560058899 (WhatsApp wants the international number without +) */
export function waNumber(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  if (/^0[5-7]\d{8}$/.test(d)) return "213" + d.slice(1);
  if (/^213[5-7]\d{8}$/.test(d)) return d;
  if (/^[5-7]\d{8}$/.test(d)) return "213" + d;
  return null;
}
export const waLink = (phone: string | null | undefined, text: string) => {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
};
const plain = (v: number) => new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v).replace(/ | /g, " ");

/** message sent when a parcel leaves: what, which trip, how much, tracking link */
export function parcelMessage(p: { client: string; qty?: string | null; details?: string | null; code?: string | null; amount?: number; due?: number },
  trip: { number: number | string; from: number; to: number }, company: string) {
  const what = [p.qty, p.details].filter(Boolean).join(" ") || "طردكم";
  const lines = [
    `السلام عليكم ${p.client}،`,
    `نُعلمكم أن ${what} في الرحلة رقم ${trip.number} من ${DEPOTS[trip.from]} إلى ${DEPOTS[trip.to]}.`,
  ];
  if (p.due && p.due > 0) lines.push(`المبلغ المطلوب عند الاستلام: ${plain(p.due)} د.ج.`);
  if (p.code) lines.push(`لمتابعة طردكم: ${window.location.origin}/t/${p.code}`);
  lines.push(company);
  return lines.join("\n");
}
/** message after handing parcels over */
export function deliveredMessage(client: string, n: number, paid: number, company: string) {
  return [`السلام عليكم ${client}،`, `تم تسليمكم ${n === 1 ? "طردًا واحدًا" : `${n} طرود`} اليوم.`,
    paid > 0 ? `المبلغ المدفوع: ${plain(paid)} د.ج. شكرًا لكم.` : "شكرًا لثقتكم.", company].join("\n");
}
