import QRCode from "qrcode";
import { DEPOTS_AR as DEPOTS, dmy, money, phone } from "./fmt";

/** link printed in the QR code: anyone can open it without an account */
export const trackUrl = (code: string) => `${window.location.origin}/t/${encodeURIComponent(code)}`;

export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#17323d", light: "#ffffff" } });
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/** print a document in a hidden frame, with the app's own font */
export function printHtml(body: string, css: string, title: string) {
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;width:0;height:0;border:0;left:-9999px;top:0";
  document.body.appendChild(f);
  const d = f.contentDocument!;
  const fonts = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join("");
  d.open();
  d.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>${fonts}
    <style>html,body{background:#fff!important;margin:0;color:#16232a;font-family:"Noto Kufi Arabic",Tahoma,sans-serif;font-feature-settings:"tnum" 1}
    *{animation:none!important;transition:none!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}.ltr{direction:ltr;unicode-bidi:isolate}${css}</style></head><body>${body}</body></html>`);
  d.close();
  const go = () => { f.contentWindow!.focus(); f.contentWindow!.print(); setTimeout(() => f.remove(), 1500); };
  const fontsReady = (d as any).fonts?.ready as Promise<unknown> | undefined;
  setTimeout(() => (fontsReady ? fontsReady.then(go) : go()), 350);
}

export type TripHead = { number: number | string; manifest_date: string; from_depot: number; to_depot: number; truck?: string; driver?: string; kind?: string; carrier_name?: string; status?: string; notes?: string };
export type ParcelLine = { code?: string | null; line_no: number; client_name: string; phone: string; qty_text: string; details: string; amount: string | number; pay_mode: string; paid_amount: string | number; delivered: boolean };
export type Company = { name_ar: string; name_lat: string; phone1?: string; phone2?: string };
export type Depot = { id: number; name_ar: string; phone: string | null };

const payText = (l: ParcelLine, from: number, to: number) => {
  const a = Number(l.amount) || 0, p = Number(l.paid_amount) || 0;
  if (l.pay_mode === "origin") return { ar: `مدفوع في ${DEPOTS[from]}`, fr: "Payé au départ", cls: "p1" };
  if (l.pay_mode === "destination" && a > 0 && p >= a) return { ar: `مدفوع في ${DEPOTS[to]}`, fr: "Payé à l'arrivée", cls: "p2" };
  if (l.pay_mode === "destination") return { ar: `يُدفع في ${DEPOTS[to]}`, fr: "À payer à l'arrivée", cls: "due" };
  if (l.pay_mode === "account") return { ar: "على الحساب", fr: "En compte", cls: "acc" };
  if (l.pay_mode === "free") return { ar: "دون مبلغ", fr: "Sans montant", cls: "acc" };
  return { ar: "دين (آجل)", fr: "À crédit", cls: "due" };
};

export type ReceiptFormat = "a5" | "t80" | "label";
export const FORMATS: Record<ReceiptFormat, string> = {
  a5: "وصل A5 — وصلان في ورقة A4",
  t80: "وصل حراري 80 مم (طابعة المحل)",
  label: "ملصق 100×70 مم يُلصق على الطرد",
};

/** customer receipts (or parcel stickers) for one or several lines of a trip */
export async function printReceipts(lines: ParcelLine[], head: TripHead, company: Company, depots: Depot[], fmt: ReceiptFormat) {
  const from = Number(head.from_depot), to = Number(head.to_depot);
  const dep = (id: number) => depots.find((d) => d.id === id);
  const blocks: string[] = [];
  for (const l of lines) {
    const code = l.code ?? "";
    const qr = code ? await qrSvg(trackUrl(code)) : "";
    const pay = payText(l, from, to);
    const amount = Number(l.amount) || 0;
    if (fmt === "label") {
      blocks.push(`<section class="lab">
        <div class="lab-qr">${qr}<b class="ltr">${esc(code)}</b></div>
        <div class="lab-i">
          <div class="lab-to">إلى ${esc(DEPOTS[to])} <small>Vers ${to === 1 ? "Guerrara" : "Alger"}</small></div>
          <div class="lab-name">${esc(l.client_name)}</div>
          <div class="ltr lab-ph">${esc(phone(l.phone, false))}</div>
          <div class="lab-row">${esc(l.qty_text || "")} ${l.details ? "· " + esc(l.details) : ""}</div>
          <div class="lab-row">الرحلة <b class="ltr">${esc(head.number)}</b> · <span class="ltr">${dmy(head.manifest_date)}</span></div>
        </div></section>`);
      continue;
    }
    blocks.push(`<section class="rc">
      <header><div><b>${esc(company.name_ar)}</b><small class="ltr">${esc(company.name_lat)}</small>
        <small>${esc(DEPOTS[1])} <span class="ltr">${esc(phone(dep(1)?.phone, false))}</span> · ${esc(DEPOTS[2])} <span class="ltr">${esc(phone(dep(2)?.phone, false))}</span></small></div>
        <div class="rc-no"><small>وصل طرد · Bon de colis</small><b class="ltr">${esc(code)}</b></div></header>
      <table>
        <tr><th>الرحلة <i>Voyage</i></th><td><b class="ltr">${esc(head.number)}</b>${head.truck ? ` · <span class="ltr">${esc(head.truck)}</span>` : ""} · <span class="ltr">${dmy(head.manifest_date)}</span></td></tr>
        <tr><th>الاتجاه <i>Trajet</i></th><td>من ${esc(DEPOTS[from])} إلى ${esc(DEPOTS[to])}</td></tr>
        <tr><th>الزبون <i>Client</i></th><td><b>${esc(l.client_name)}</b> ${l.phone ? `· <span class="ltr">${esc(phone(l.phone, false))}</span>` : ""}</td></tr>
        <tr><th>السلعة <i>Marchandise</i></th><td>${esc(l.qty_text || "—")} ${l.details ? "· " + esc(l.details) : ""}</td></tr>
      </table>
      <div class="rc-mid">
        <div class="rc-qr">${qr}</div>
        <div class="rc-amt"><small>المبلغ · Montant</small><b class="ltr">${amount ? money(amount).replace(/[⁦⁩]/g, "") : "—"}</b>
          <span class="tag ${pay.cls}">${pay.ar} · ${pay.fr}</span>
          <small class="hint">امسح الرمز لتعرف أين وصلت سلعتك · Scannez pour suivre votre colis</small></div>
      </div>
      <footer><div>توقيع المرسِل · Expéditeur</div><div>توقيع المستلِم · Destinataire</div></footer>
    </section>`);
  }
  const css = {
    a5: `@page{size:A4 portrait;margin:8mm}.rc{height:136mm;box-sizing:border-box;border:1.2px solid #17323d;border-radius:5mm;margin-bottom:6mm;padding:0;overflow:hidden;page-break-inside:avoid;display:flex;flex-direction:column}
      .rc:nth-of-type(2n){page-break-after:always}`,
    t80: `@page{size:80mm auto;margin:3mm}.rc{width:74mm;border-bottom:1px dashed #000;padding-bottom:4mm;margin-bottom:4mm;page-break-after:always}
      .rc header{flex-direction:column;align-items:flex-start;gap:2mm}.rc-mid{flex-direction:column}.rc-qr svg{width:34mm!important;height:34mm!important}`,
    label: `@page{size:100mm 70mm;margin:0}.lab{width:100mm;height:70mm;box-sizing:border-box;padding:4mm;display:flex;gap:4mm;page-break-after:always;overflow:hidden}
      .lab-qr{display:flex;flex-direction:column;align-items:center;gap:1mm;width:34mm}.lab-qr svg{width:34mm;height:34mm}.lab-qr b{font-size:9pt}
      .lab-i{flex:1;display:flex;flex-direction:column;gap:1mm;min-width:0}.lab-to{background:#17323d;color:#fff;border-radius:2mm;padding:1mm 3mm;font-weight:700;font-size:13pt}
      .lab-to small{font-weight:400;font-size:8pt;opacity:.8}.lab-name{font-weight:700;font-size:14pt;line-height:1.25}.lab-ph{font-size:11pt}.lab-row{font-size:9pt}`,
  }[fmt];
  const base = `.rc header{display:flex;justify-content:space-between;align-items:center;background:#17323d;color:#fff;padding:3mm 4mm}
    .rc header b{font-size:12pt;display:block}.rc header small{display:block;font-size:8pt;color:#c9d6d8}
    .rc-no{text-align:left}.rc-no b{font-size:13pt;color:#e9a21a}
    .rc table{width:100%;border-collapse:collapse;font-size:10pt}.rc th{width:30%;text-align:right;color:#55656b;font-weight:600;padding:1.6mm 4mm;border-bottom:.6px dashed #c9d0ca;vertical-align:top}
    .rc th i{display:block;font-style:normal;font-size:7pt;font-weight:400}.rc td{padding:1.6mm 4mm;border-bottom:.6px dashed #c9d0ca}
    .rc-mid{display:flex;gap:5mm;align-items:center;padding:3mm 4mm;flex:1}.rc-qr svg{width:30mm;height:30mm;display:block}
    .rc-amt{display:flex;flex-direction:column;gap:1.5mm}.rc-amt small{font-size:8pt;color:#55656b}.rc-amt b{font-size:20pt;color:#5b21b6}
    .tag{border-radius:10mm;padding:.6mm 3mm;font-size:9pt;font-weight:700;align-self:flex-start}
    .tag.p1{background:#dce9fb;color:#1d4fa8}.tag.p2{background:#fde5c8;color:#9a4d06}.tag.due{background:#f9e1dc;color:#a22a18}.tag.acc{background:#eef1ed;color:#44545b}
    .hint{font-size:7.5pt!important}
    .rc footer{display:flex;gap:6mm;padding:0 4mm 3mm}.rc footer div{flex:1;border-top:.8px solid #17323d;padding-top:1mm;text-align:center;font-size:8pt;color:#55656b;margin-top:9mm}`;
  printHtml(blocks.join(""), base + css, fmt === "label" ? "ملصقات الطرود" : "إيصالات الطرود");
}

/** feuille de route: everything about one trip on an A4 landscape sheet */
export async function printRoadSheet(lines: ParcelLine[], head: TripHead, company: Company, depots: Depot[], tripUrl: string, totals: {
  total: number; inGrr: number; inAlg: number; debt: number; account: number; delivered: number; driverKm?: string; roadAdvance?: number;
}) {
  const from = Number(head.from_depot), to = Number(head.to_depot);
  const qr = await qrSvg(tripUrl);
  const m = (v: number) => money(v).replace(/[⁦⁩]/g, "");
  const paidAt = (l: ParcelLine, d: number) => {
    const a = Number(l.amount) || 0, p = Number(l.paid_amount) || 0;
    if (d === from && l.pay_mode === "origin") return "مدفوع";
    if (d === to && l.pay_mode === "destination" && a > 0 && p >= a) return "مدفوع";
    if (d === to && l.pay_mode === "destination" && p > 0) return m(p);
    return "";
  };
  const other = (l: ParcelLine) => ({ unpaid: "دين", unknown: "دين", account: "على الحساب", free: "دون مبلغ" } as Record<string, string>)[l.pay_mode] ?? "";
  const rows = lines.map((l, k) => `<tr>
    <td class="c">${k + 1}</td><td><b>${esc(l.client_name)}</b>${other(l) ? ` <span class="o">${other(l)}</span>` : ""}</td><td class="c">${esc(l.qty_text)}</td><td>${esc(l.details)}</td>
    <td class="c g">${paidAt(l, 1)}</td><td class="c a">${paidAt(l, 2)}</td><td class="c">${l.delivered ? "✓" : ""}</td>
    <td class="n">${Number(l.amount) ? m(Number(l.amount)) : ""}</td><td class="n">${esc(phone(l.phone, false))}</td><td class="n code">${esc(l.code ?? "")}</td></tr>`).join("");
  const body = `<header class="hd">
      <div><b>${esc(company.name_ar)}</b><small class="ltr">${esc(company.name_lat)}</small></div>
      <div class="tt">ورقة الطريق<small>Feuille de route</small></div>
      <div class="qr">${qr}</div>
    </header>
    <div class="info">
      <div><small>رقم الرحلة · N° voyage</small><b class="ltr">${esc(head.number)}</b></div>
      <div><small>التاريخ · Date</small><b class="ltr">${dmy(head.manifest_date)}</b></div>
      <div><small>الاتجاه · Trajet</small><b>من ${esc(DEPOTS[from])} إلى ${esc(DEPOTS[to])}</b></div>
      <div><small>الشاحنة · Camion</small><b class="ltr">${esc(head.truck || (head.kind === "public" ? head.carrier_name : "") || "—")}</b></div>
      <div><small>السائق · Chauffeur</small><b>${esc(head.driver || "—")}</b></div>
      <div><small>ساعة الانطلاق · Départ</small><b class="blank"></b></div>
      <div><small>ساعة الوصول · Arrivée</small><b class="blank"></b></div>
      <div><small>العداد · Compteur</small><b class="blank">${esc(totals.driverKm ?? "")}</b></div>
    </div>
    <table class="lines"><thead><tr><th>#</th><th>الإسم · Nom</th><th>العدد · Qté</th><th>التفاصيل · Détails</th>
      <th class="g">الدفع في القرارة</th><th class="a">الدفع في الجزائر</th><th>التوزيع</th><th>المبلغ · Montant</th><th>الهاتف · Tél</th><th>الرمز · Code</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td colspan="4">عدد الزبائن · Clients : ${lines.length}</td><td class="c g">${m(totals.inGrr)}</td><td class="c a">${m(totals.inAlg)}</td>
        <td class="c">${totals.delivered}/${lines.length}</td><td class="n">${m(totals.total)}</td><td colspan="2"></td></tr></tfoot></table>
    <div class="sum">
      <div><small>المجموع · Total</small><b>${m(totals.total)}</b></div>
      <div class="g"><small>مدفوع في القرارة · Payé Guerrara</small><b>${m(totals.inGrr)}</b></div>
      <div class="a"><small>مدفوع في الجزائر · Payé Alger</small><b>${m(totals.inAlg)}</b></div>
      <div class="r"><small>ديون الرحلة · Crédits</small><b>${m(totals.debt)}</b></div>
      <div><small>على الحساب · En compte</small><b>${m(totals.account)}</b></div>
    </div>
    <footer><div>السائق · Chauffeur</div><div>عون مخزن ${esc(DEPOTS[from])} · Départ</div><div>عون مخزن ${esc(DEPOTS[to])} · Arrivée</div></footer>`;
  const css = `@page{size:A4 landscape;margin:8mm}
    .hd{display:flex;justify-content:space-between;align-items:center;background:#17323d;color:#fff;border-radius:3mm;padding:3mm 5mm}
    .hd b{font-size:13pt;display:block}.hd small{display:block;font-size:8pt;color:#c9d6d8}.tt{font-size:18pt;font-weight:700;text-align:center}.tt small{font-size:9pt}
    .qr{background:#fff;padding:1.5mm;border-radius:2mm}.qr svg{width:20mm;height:20mm;display:block}
    .info{display:grid;grid-template-columns:repeat(8,1fr);gap:2mm;margin:3mm 0}.info div{border:.6px solid #c9d0ca;border-radius:2mm;padding:1.5mm 2mm}
    .info small{display:block;font-size:7pt;color:#55656b}.info b{font-size:10pt}.info .blank{display:block;min-height:5mm;border-bottom:.6px dotted #8a979b}
    table.lines{width:100%;border-collapse:collapse;font-size:8.5pt}.lines th{background:#eef1ed;font-size:7.5pt;padding:1.4mm;border:.5px solid #c9d0ca}
    .lines td{border:.5px solid #c9d0ca;padding:1.2mm 1.5mm}.lines tr{page-break-inside:avoid}.c{text-align:center}.n{direction:ltr;text-align:left;white-space:nowrap}
    .code{font-size:7.5pt;color:#55656b}.o{font-size:7pt;color:#a22a18;border:.5px solid #a22a18;border-radius:3mm;padding:0 1.5mm}
    th.g,td.g{background:#eef4fd;color:#1d4fa8}th.a,td.a{background:#fff3e6;color:#9a4d06}tfoot td{font-weight:700;background:#eef1ed}
    .sum{display:flex;gap:2mm;margin-top:3mm}.sum div{flex:1;border:.6px solid #c9d0ca;border-radius:2mm;padding:1.5mm 2mm}.sum small{display:block;font-size:7pt;color:#55656b}
    .sum b{font-size:11pt;direction:ltr;display:block;text-align:right}.sum .g b{color:#1d4fa8}.sum .a b{color:#9a4d06}.sum .r b{color:#a22a18}
    footer{display:flex;gap:8mm;margin-top:4mm}footer div{flex:1;border-top:.8px solid #17323d;padding-top:1mm;text-align:center;font-size:8pt;color:#55656b;margin-top:12mm}`;
  printHtml(body, css, `ورقة الطريق ${head.number}`);
}
