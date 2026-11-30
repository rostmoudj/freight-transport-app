import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DEPOTS, PAY_MODES, money } from "./fmt";
import { Icon } from "./icons";
import { sb } from "./supabase";
import { Modal } from "./ui";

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
    NAMES = new Map(((r.data ?? []) as any[]).map((x) => [x.user_id, x.full_name || "مستخدم"]));
    return NAMES;
  }).catch(() => (NAMES = new Map()));
  return namesP;
}
export function useNames() {
  const [m, setM] = useState<Map<string, string>>(NAMES ?? new Map());
  useEffect(() => { let on = true; loadNames().then((x) => on && setM(x)); return () => { on = false; }; }, []);
  return m;
}
export const who = (names: Map<string, string>, id?: string | null, imported = "من الملفات المستوردة") =>
  id ? names.get(id) ?? "مستخدم" : imported;

/** one line: «أُنشئ: Rostom · 30/11/2026 11:42 — عُدِّل: Mourad · 30/11/2026 14:05» */
export function Stamp({ row, className = "" }: { row?: Stamped | null; className?: string }) {
  const names = useNames();
  if (!row || (!row.created_at && !row.updated_at)) return null;
  return (
    <div className={`stamp ${className}`}>
      {row.created_at && <span><Icon name="plus" size="sm" /> أُنشئ: <b>{who(names, row.created_by)}</b> · <span className="ltr">{when(row.created_at)}</span></span>}
      {row.updated_at && <span><Icon name="edit" size="sm" /> آخر تعديل: <b>{who(names, row.updated_by, "النظام")}</b> · <span className="ltr">{when(row.updated_at)}</span></span>}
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
      title="من أنشأ ومن عدّل ومتى" aria-label="من أنشأ ومن عدّل ومتى" aria-expanded={open}><Icon name="clock" size="sm" /></button>
    {open && createPortal(
      <div className="stamp-pop" style={pos} onMouseLeave={() => setOpen(false)}>
        {data ? <Stamp row={data} /> : <div className="muted small">لا توجد معلومات.</div>}
        <button type="button" className="btn sm ghost" onClick={() => { setHist(true); setOpen(false); }}><Icon name="list" size="sm" /> كل التعديلات</button>
      </div>, document.body)}
    {hist && <History table={table} id={String(id)} title={title} onClose={() => setHist(false)} />}
  </>);
}

/* -------------------- the full history of one record -------------------- */

export const TABLES: Record<string, string> = {
  manifests: "رحلة", manifest_items: "طرد", clients: "زبون", client_ledger: "حساب زبون", cash_movements: "حركة صندوق",
  cash_counts: "جرد صندوق", box_transfers: "تحويل بين الصناديق", money_transfers: "حوالة", employees: "عامل",
  employee_ledger: "حساب عامل", trips: "حساب سائق", trip_expenses: "مصروف رحلة", rent_payments: "كراء", victo_loads: "حمولة فيكتو",
  profiles: "مستخدم", vehicles: "شاحنة", settings: "إعداد", role_permissions: "صلاحية", cash_boxes: "صندوق", depots: "مخزن",
  load_products: "منتج الحمولة", load_weight_tariff: "تسعيرة الوزن", public_transport_tiers: "شرائح النقل العمومي", price_book: "سعر",
};
export const OPS: Record<string, { t: string; c: string }> = {
  INSERT: { t: "إضافة", c: "ok" }, UPDATE: { t: "تعديل", c: "info" }, DELETE: { t: "حذف", c: "bad" },
};
const FIELDS: Record<string, string> = {
  client_name: "الزبون", name: "الاسم", phone: "الهاتف", qty_text: "العدد", details: "التفاصيل", amount: "المبلغ", paid_amount: "المدفوع",
  pay_mode: "طريقة الدفع", pay_note: "ملاحظة الدفع", delivered: "التوزيع", delivered_at: "وقت التسليم", loaded_at: "وقت التحميل",
  arrived_at: "وقت الوصول", line_no: "رقم السطر", number: "الرقم", manifest_date: "التاريخ", from_depot: "من", to_depot: "إلى",
  status: "الحالة", vehicle_id: "الشاحنة", driver_id: "السائق", notes: "ملاحظات", kind: "النوع", carrier_name: "الناقل",
  description: "البيان", move_date: "التاريخ", direction: "الاتجاه", category: "الصنف", box_id: "الصندوق", entry_date: "التاريخ",
  debit: "مدين", credit: "دائن", note: "ملاحظة", has_account: "بالحساب", is_active: "نشط", full_name: "الاسم", role: "المنصب",
  depot_id: "المخزن", value: "القيمة", unit_price: "سعر الوحدة", km_start: "العداد عند الانطلاق", km_end: "العداد عند الوصول",
  km_rate: "سعر الكيلومتر", road_advance: "تسبيق الطريق", start_date: "تاريخ الانطلاق", end_date: "تاريخ الوصول",
  daily_wage: "الأجرة اليومية", job: "الوظيفة", sender_name: "المرسل", receiver_name: "المستلم", fee: "العمولة",
  deposit_date: "تاريخ الإيداع", paid_date: "تاريخ الدفع", from_box: "من صندوق", to_box: "إلى صندوق", received: "استُلم",
  counted: "المبلغ المعدود", expected: "المبلغ المنتظر", code: "رمز الطرد",
};
const HIDDEN = new Set(["id", "created_at", "created_by", "updated_at", "updated_by", "norm_name", "qty", "scanned_by", "manifest_id",
  "client_id", "code", "ref_id", "ref_table", "manifest_item_id", "employee_id", "trip_id", "item_key"]);
const BOXES: Record<string, string> = { 1: "صندوق القرارة", 2: "صندوق الجزائر", 3: "الصندوق العام" };
function val(k: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return k === "delivered" ? (v ? "وُزِّعت" : "لم تُوزَّع") : v ? "نعم" : "لا";
  if (k === "pay_mode") return PAY_MODES[String(v)]?.label ?? String(v);
  if (k === "from_depot" || k === "to_depot" || k === "depot_id") return DEPOTS[Number(v)] ?? String(v);
  if (k === "box_id" || k === "from_box" || k === "to_box") return BOXES[String(v)] ?? String(v);
  if (k === "direction") return v === "in" ? "داخل" : v === "out" ? "خارج" : String(v);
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
  const parts = [d.client_name ?? d.name ?? d.full_name ?? d.description ?? d.sender_name, d.number ? `رقم ${d.number}` : null,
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
    <Modal title={`سجل ${title ?? TABLES[table] ?? "العنصر"}`} onClose={onClose} wide>
      {err ? <div className="alert bad">{err}</div> : rows === null ? <div className="loading"><span className="spinner" /></div>
        : rows.length === 0 ? <p className="muted">لا توجد حركات مسجلة لهذا العنصر.</p> : (
          <ol className="hist">
            {rows.map((a) => {
              const d = a.op === "UPDATE" ? diffOf(a.old_data, a.new_data) : [];
              return (
                <li key={a.id} className={`hist-${OPS[a.op]?.c}`}>
                  <div className="hist-head">
                    <span className={`tag ${OPS[a.op]?.c}`}>{OPS[a.op]?.t ?? a.op}</span>
                    <b>{who(names, a.user_id, "النظام / الاستيراد")}</b>
                    <span className="ltr muted">{when(a.at)}</span>
                  </div>
                  {a.op === "INSERT" && <div className="small muted">{summaryOf(a.new_data)}</div>}
                  {a.op === "DELETE" && <div className="small">حُذف: {summaryOf(a.old_data)}</div>}
                  {a.op === "UPDATE" && (d.length ? (
                    <table className="hist-diff"><tbody>{d.map((x) => (
                      <tr key={x.k}><th>{x.label}</th><td className="from">{x.from}</td><td className="arrow">←</td><td className="to">{x.to}</td></tr>))}
                    </tbody></table>) : <div className="small muted">لا تغيير في البيانات الظاهرة.</div>)}
                </li>);
            })}
          </ol>)}
    </Modal>
  );
}
