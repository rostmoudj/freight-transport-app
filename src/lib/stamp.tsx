import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEPOTS, PAY_MODES, money } from "./fmt";
import { Icon } from "./icons";
import { sb } from "./supabase";
import { Modal } from "./ui";
import { isFr, tf, tt } from "./i18n";

/* ------------------------------------------------------------------ *
 * Who created / changed a record, and when — on every kind of record.
 * The server writes these values; the app only shows them.
 * ------------------------------------------------------------------ */

export type Stamped = { created_at?: string | null; created_by?: string | null; updated_at?: string | null; updated_by?: string | null };

/** 30/11/2026 14:05, Algiers time */
export function when(ts?: string | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "";
  const p = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Algiers", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(d).reduce<Record<string, string>>((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

// names of the users, asked for once
let NAMES: Map<string, string> | null = null;
let namesP: Promise<Map<string, string>> | null = null;
export function loadNames(): Promise<Map<string, string>> {
  if (NAMES) return Promise.resolve(NAMES);
  if (!namesP) namesP = Promise.resolve(sb.rpc("user_names")).then((r) => {
    NAMES = new Map(((r.data ?? []) as any[]).map((x) => [x.user_id, x.full_name || tt("مستخدم")]));
    return NAMES;
  }).catch(() => (NAMES = new Map()));
  return namesP;
}
export function useNames() {
  const [m, setM] = useState<Map<string, string>>(NAMES ?? new Map());
  useEffect(() => { let on = true; loadNames().then((x) => on && setM(x)); return () => { on = false; }; }, []);
  return m;
}
export const who = (names: Map<string, string>, id?: string | null, imported = tt("من الملفات المستوردة")) =>
  id ? names.get(id) ?? tt("مستخدم") : imported;

/** one line: «أُنشئ: Rostom · 30/11/2026 11:42 — عُدِّل: Mourad · 30/11/2026 14:05» */
export function Stamp({ row, className = "" }: { row?: Stamped | null; className?: string }) {
  const names = useNames();
  if (!row || (!row.created_at && !row.updated_at)) return null;
  return (
    <div className={`stamp ${className}`}>
      {row.created_at && <span><Icon name="plus" size="sm" /> {tt("أُنشئ:")} <b>{who(names, row.created_by)}</b> · <span className="ltr">{when(row.created_at)}</span></span>}
      {row.updated_at && <span><Icon name="edit" size="sm" /> {tt("آخر تعديل:")} <b>{who(names, row.updated_by, tt("النظام"))}</b> · <span className="ltr">{when(row.updated_at)}</span></span>}
    </div>
  );
}

/**
 * Small clock button for tables: shows who/when in a bubble, and opens the full history.
 * If the row in hand has no stamp (a view, a new line), it is read from `table`.
 */
export function StampIcon({ table, id, row, title }: { table: string; id?: string | number | null; row?: Stamped | null; title?: string }) {
  const [open, setOpen] = useState(false);
  const [hist, setHist] = useState(false);
  const [data, setData] = useState<Stamped | null>(row?.created_at ? row : null);
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  useEffect(() => { if (row?.created_at || row?.updated_at) setData(row); }, [row?.created_at, row?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (id === null || id === undefined || id === "") return null;
  async function toggle() {
    if (!open && btn.current) {
      const r = btn.current.getBoundingClientRect();
      setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left - 140, window.innerWidth - 330)) });
      if (!data?.created_at) {
        const q = await sb.from(table).select("created_at,created_by,updated_at,updated_by").eq("id", id).maybeSingle();
        if (q.data) setData(q.data as Stamped);
      }
    }
    setOpen(!open);
  }
  return (<>
    <button ref={btn} type="button" className={`stamp-btn ${data?.updated_at ? "edited" : ""}`} onClick={toggle}
      title={tt("من أنشأ ومن عدّل ومتى")} aria-label={tt("من أنشأ ومن عدّل ومتى")} aria-expanded={open}><Icon name="clock" size="sm" /></button>
    {open && createPortal(
      <div className="stamp-pop" style={pos} onMouseLeave={() => setOpen(false)}>
        {data ? <Stamp row={data} /> : <div className="muted small">{tt("لا توجد معلومات.")}</div>}
        <button type="button" className="btn sm ghost" onClick={() => { setHist(true); setOpen(false); }}><Icon name="list" size="sm" /> {tt("كل التعديلات")}</button>
      </div>, document.body)}
    {hist && <History table={table} id={String(id)} title={title} onClose={() => setHist(false)} />}
  </>);
}

/* -------------------- the full history of one record -------------------- */

export const TABLES: Record<string, string> = {
  manifests: tt("رحلة"), manifest_items: tt("طرد"), clients: tt("زبون"), client_ledger: tt("حساب زبون"), cash_movements: tt("حركة صندوق"),
  cash_counts: tt("جرد صندوق"), box_transfers: tt("تحويل بين الصناديق"), money_transfers: tt("حوالة"), employees: tt("عامل"),
  employee_ledger: tt("حساب عامل"), trips: tt("حساب سائق"), trip_expenses: tt("مصروف رحلة"), rent_payments: tt("كراء"), victo_loads: tt("حمولة فيكتو"),
  profiles: tt("مستخدم"), vehicles: tt("شاحنة"), settings: tt("إعداد"), role_permissions: tt("صلاحية"), cash_boxes: tt("صندوق"), depots: tt("مخزن"),
  load_products: tt("منتج الحمولة"), load_weight_tariff: tt("تسعيرة الوزن"), public_transport_tiers: tt("شرائح النقل العمومي"), price_book: tt("سعر"),
};
export const OPS: Record<string, { t: string; c: string }> = {
  INSERT: { t: tt("إضافة"), c: "ok" }, UPDATE: { t: tt("تعديل"), c: "info" }, DELETE: { t: tt("حذف"), c: "bad" },
};
const FIELDS: Record<string, string> = {
  client_name: tt("الزبون"), name: tt("الاسم"), phone: tt("الهاتف"), qty_text: tt("العدد"), details: tt("التفاصيل"), amount: tt("المبلغ"), paid_amount: tt("المدفوع"),
  pay_mode: tt("طريقة الدفع"), pay_note: tt("ملاحظة الدفع"), delivered: tt("التوزيع"), delivered_at: tt("وقت التسليم"), loaded_at: tt("وقت التحميل"),
  arrived_at: tt("وقت الوصول"), line_no: tt("رقم السطر"), number: tt("الرقم"), manifest_date: tt("التاريخ"), from_depot: tt("من"), to_depot: tt("إلى"),
  status: tt("الحالة"), vehicle_id: tt("الشاحنة"), driver_id: tt("السائق"), notes: tt("ملاحظات"), kind: tt("النوع"), carrier_name: tt("الناقل"),
  description: tt("البيان"), move_date: tt("التاريخ"), direction: tt("الاتجاه"), category: tt("الصنف"), box_id: tt("الصندوق"), entry_date: tt("التاريخ"),
  debit: tt("مدين"), credit: tt("دائن"), note: tt("ملاحظة"), has_account: tt("بالحساب"), is_active: tt("نشط"), full_name: tt("الاسم"), role: tt("المنصب"),
  depot_id: tt("المخزن"), value: tt("القيمة"), unit_price: tt("سعر الوحدة"), km_start: tt("العداد عند الانطلاق"), km_end: tt("العداد عند الوصول"),
  km_rate: tt("سعر الكيلومتر"), road_advance: tt("تسبيق الطريق"), start_date: tt("تاريخ الانطلاق"), end_date: tt("تاريخ الوصول"),
  daily_wage: tt("الأجرة اليومية"), job: tt("الوظيفة"), sender_name: tt("المرسل"), receiver_name: tt("المستلم"), fee: tt("العمولة"),
  deposit_date: tt("تاريخ الإيداع"), paid_date: tt("تاريخ الدفع"), from_box: tt("من صندوق"), to_box: tt("إلى صندوق"), received: tt("استُلم"),
  counted: tt("المبلغ المعدود"), expected: tt("المبلغ المنتظر"), code: tt("رمز الطرد"),
};
const HIDDEN = new Set(["id", "created_at", "created_by", "updated_at", "updated_by", "norm_name", "qty", "scanned_by", "manifest_id",
  "client_id", "code", "ref_id", "ref_table", "manifest_item_id", "employee_id", "trip_id", "item_key"]);
const BOXES: Record<string, string> = { 1: tt("صندوق القرارة"), 2: tt("صندوق الجزائر"), 3: tt("الصندوق العام") };
function val(k: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return k === "delivered" ? (v ? tt("وُزِّعت") : tt("لم تُوزَّع")) : v ? tt("نعم") : tt("لا");
  if (k === "pay_mode") return PAY_MODES[String(v)]?.label ?? String(v);
  if (k === "from_depot" || k === "to_depot" || k === "depot_id") return DEPOTS[Number(v)] ?? String(v);
  if (k === "box_id" || k === "from_box" || k === "to_box") return BOXES[String(v)] ?? String(v);
  if (k === "direction") return v === "in" ? tt("داخل") : v === "out" ? tt("خارج") : String(v);
  if (/_at$/.test(k)) return when(String(v));
  if (["amount", "paid_amount", "debit", "credit", "unit_price", "fee", "road_advance", "counted", "expected", "daily_wage", "km_rate"].includes(k)) return money(Number(v));
  return String(v);
}
export function diffOf(old: any, nw: any): { k: string; label: string; from: string; to: string }[] {
  if (!old || !nw) return [];
  return Object.keys({ ...old, ...nw }).filter((k) => !HIDDEN.has(k) && JSON.stringify(old[k] ?? null) !== JSON.stringify(nw[k] ?? null))
    .map((k) => ({ k, label: FIELDS[k] ?? k, from: val(k, old[k]), to: val(k, nw[k]) }));
}
export function summaryOf(d: any): string {
  if (!d) return "";
  const parts = [d.client_name ?? d.name ?? d.full_name ?? d.description ?? d.sender_name, d.number ? tf("رقم {0}", d.number) : null,
    d.details, d.amount !== undefined && d.amount !== null ? money(Number(d.amount)) : null].filter(Boolean);
  return parts.join(" · ");
}

export function History({ table, id, title, onClose }: { table: string; id: string; title?: string; onClose: () => void }) {
  const names = useNames();
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    sb.rpc("row_history", { p_table: table, p_id: id }).then((r) => { if (r.error) setErr(r.error.message); else setRows(r.data as any[]); });
  }, [table, id]);
  return (
    <Modal title={tf("سجل {0}", title ?? TABLES[table] ?? tt("العنصر"))} onClose={onClose} wide>
      {err ? <div className="alert bad">{err}</div> : rows === null ? <div className="loading"><span className="spinner" /></div>
        : rows.length === 0 ? <p className="muted">{tt("لا توجد حركات مسجلة لهذا العنصر.")}</p> : (
          <ol className="hist">
            {rows.map((a) => {
              const d = a.op === "UPDATE" ? diffOf(a.old_data, a.new_data) : [];
              return (
                <li key={a.id} className={`hist-${OPS[a.op]?.c}`}>
                  <div className="hist-head">
                    <span className={`tag ${OPS[a.op]?.c}`}>{OPS[a.op]?.t ?? a.op}</span>
                    <b>{who(names, a.user_id, tt("النظام / الاستيراد"))}</b>
                    <span className="ltr muted">{when(a.at)}</span>
                  </div>
                  {a.op === "INSERT" && <div className="small muted">{summaryOf(a.new_data)}</div>}
                  {a.op === "DELETE" && <div className="small">{tf("حُذف: {0}", summaryOf(a.old_data))}</div>}
                  {a.op === "UPDATE" && (d.length ? (
                    <table className="hist-diff"><tbody>{d.map((x) => (
                      <tr key={x.k}><th>{x.label}</th><td className="from">{x.from}</td><td className="arrow">{isFr ? "→" : "←"}</td><td className="to">{x.to}</td></tr>))}
                    </tbody></table>) : <div className="small muted">{tt("لا تغيير في البيانات الظاهرة.")}</div>)}
                </li>);
            })}
          </ol>)}
    </Modal>
  );
}
