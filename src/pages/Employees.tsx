import { Icon } from "../lib/icons";
import { useState } from "react";
import { DEPOTS, dmy, money, num, phone, phoneField, phoneIn, today } from "../lib/fmt";
import { must, sb } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { StampIcon } from "../lib/stamp";
import { Badge, Btn, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync } from "../lib/ui";
import { tf, tt } from "../lib/i18n";

const JOBS: Record<string, string> = { manager: tt("مُسيِّر"), depot_agent: tt("عون مخزن"), driver: tt("سائق"), worker: tt("عامل"), other: tt("أخرى") };
const KINDS: Record<string, string> = { earned: tt("مستحق (عمل)"), paid: tt("دُفع له"), advance: tt("سلفة"), repayment: tt("إرجاع سلفة"), adjustment: tt("تسوية") };

export default function Employees() {
  const { can } = useAuth();
  const [open, setOpen] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const { data, loading, error, reload } = useAsync(async () => must(await sb.from("v_employee_balances").select("*").order("full_name")), []);
  const rows = data ?? [];
  const owed = rows.reduce((s: number, e: any) => s + Math.max(0, Number(e.balance)), 0);
  return (
    <Page title={tt("العمال")} actions={can("employees.edit") && <button className="btn" onClick={() => setForm({})}><Icon name="plus" size="sm" /> {tt("عامل")}</button>}>
      <div className="grid c3" style={{ marginBottom: 14 }}>
        <Stat icon="worker" tone="info" label={tt("عدد العمال النشطين")} value={rows.filter((e: any) => e.is_active).length} />
        <Stat label={tt("مجموع المستحق لهم")} value={money(owed)} tone="warn" icon="banknote" />
        <Stat icon="truck" tone="violet" label={tt("عدد السائقين")} value={rows.filter((e: any) => e.job === "driver").length} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>{tt("لا يوجد عمال.")}</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>{tt("الاسم")}</th><th>{tt("الوظيفة")}</th><th>{tt("المخزن")}</th><th className="num">{tt("المستحق")}</th><th className="num">{tt("المدفوع")}</th><th className="num">{tt("المتبقي له")}</th><th>{tt("الحالة")}</th><th className="stamp-col no-print" aria-label={tt("الإنشاء والتعديل")} /></tr></thead>
          <tbody>{rows.map((e: any) => (
            <tr key={e.id} className="click" onClick={() => setOpen(e)}>
              <td><b>{e.full_name}</b></td><td>{JOBS[e.job]}</td><td>{DEPOTS[e.depot_id] ?? "—"}</td>
              <td className="num">{money(e.earned)}</td><td className="num">{money(e.paid)}</td>
              <td className={`num ${e.balance > 0 ? "neg" : ""}`}><b>{money(e.balance)}</b></td>
              <td>{e.is_active ? <Badge tone="ok">{tt("في الخدمة")}</Badge> : <Badge tone="muted">{tt("خارج الخدمة")}</Badge>}</td>
              <td className="stamp-col no-print" onClick={(ev) => ev.stopPropagation()}><StampIcon table="employees" id={e.id} title={e.full_name} /></td>
            </tr>))}</tbody>
        </table></div>
      )}
      {open && <EmployeeLedger emp={open} onClose={() => setOpen(null)} onEdit={() => { setForm(open); setOpen(null); }} onChanged={reload} />}
      {form && <EmployeeForm emp={form.id ? form : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
    </Page>
  );
}

function EmployeeForm({ emp, onClose, onSaved }: { emp: any; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>({ full_name: "", phone: "", job: "driver", depot_id: "", daily_wage: "", monthly_wage: "", is_active: true, notes: "" });
  const [err, setErr] = useState<string | null>(null);
  useAsync(async () => { if (emp) { const r = must(await sb.from("employees").select("*").eq("id", emp.id).single()); setF({ ...r, depot_id: r.depot_id ?? "", daily_wage: r.daily_wage ?? "", monthly_wage: r.monthly_wage ?? "" }); } return null; }, [emp?.id]);
  async function save() {
    try {
      const row = { full_name: f.full_name, phone: f.phone || null, job: f.job, depot_id: f.depot_id ? Number(f.depot_id) : null,
        daily_wage: f.daily_wage === "" ? null : num(f.daily_wage), monthly_wage: f.monthly_wage === "" ? null : num(f.monthly_wage), is_active: f.is_active, notes: f.notes || null };
      if (!row.full_name.trim()) throw new Error(tt("الاسم مطلوب"));
      if ((row.daily_wage ?? 0) < 0 || (row.monthly_wage ?? 0) < 0) throw new Error(tt("الأجرة لا يمكن أن تكون سالبة"));
      must(emp ? await sb.from("employees").update(row).eq("id", emp.id) : await sb.from("employees").insert(row));
      toast(tt("تم ✓")); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={emp ? tt("تعديل عامل") : tt("عامل جديد")} onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label={tt("الاسم الكامل")}><input value={f.full_name} onChange={s("full_name")} /></Field>
        <Field label={tt("الهاتف")}><input className="num" inputMode="tel" value={phoneField(f.phone)} onChange={(e) => setF({ ...f, phone: phoneIn(e.target.value) })} /></Field>
        <Field label={tt("الوظيفة")}><select value={f.job} onChange={s("job")}>{Object.entries(JOBS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={tt("المخزن")}><select value={f.depot_id} onChange={s("depot_id")}><option value="">—</option><option value={1}>{tt("القرارة")}</option><option value={2}>{tt("الجزائر")}</option></select></Field>
        <Field label={tt("الأجرة اليومية")}><input className="num" inputMode="decimal" value={f.daily_wage} onChange={s("daily_wage")} /></Field>
        <Field label={tt("الأجرة الشهرية")}><input className="num" inputMode="decimal" value={f.monthly_wage} onChange={s("monthly_wage")} /></Field>
        <Field label={tt("الحالة")}><select value={f.is_active ? "1" : "0"} onChange={(e) => setF({ ...f, is_active: e.target.value === "1" })}><option value="1">{tt("في الخدمة")}</option><option value="0">{tt("خارج الخدمة")}</option></select></Field>
        <Field label={tt("ملاحظات")}><input value={f.notes ?? ""} onChange={s("notes")} /></Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn onClick={save}>{tt("حفظ")}</Btn></div>
    </Modal>
  );
}

function EmployeeLedger({ emp, onClose, onEdit, onChanged }: { emp: any; onClose: () => void; onEdit: () => void; onChanged: () => void }) {
  const { can } = useAuth();
  const [f, setF] = useState({ kind: "earned", date: today(), amount: "", days: "", note: "", box: "3" });
  const { data, reload } = useAsync(async () => must(await sb.from("employee_ledger").select("*").eq("employee_id", emp.id).order("entry_date")), [emp.id]);
  let run = 0;
  async function add() {
    try {
      const a = num(f.amount); if (!a) throw new Error(tt("المبلغ مطلوب"));
      if (f.kind !== "adjustment" && a < 0) throw new Error(tt("المبلغ لا يمكن أن يكون سالبًا"));
      must(await sb.rpc("employee_entry", { p_emp: emp.id, p_kind: f.kind, p_date: f.date, p_amount: a,
        p_days: f.days ? num(f.days) : null, p_note: f.note, p_box: f.box ? Number(f.box) : null }));
      setF({ ...f, amount: "", days: "", note: "" }); reload(); onChanged(); toast(tt("تمت الإضافة ✓"));
    } catch (e) { toast((e as Error).message, "bad"); }
  }
  return (
    <Modal title={tf("حساب {0}", emp.full_name)} onClose={onClose} wide>
      {can("employees.edit") && <div className="row" style={{ marginBottom: 10 }}><button className="btn sm ghost" onClick={onEdit}>{tt("تعديل المعلومات")}</button></div>}
      <table>
        <thead><tr><th>{tt("التاريخ")}</th><th>{tt("النوع")}</th><th>{tt("الأيام")}</th><th>{tt("ملاحظة")}</th><th className="num">{tt("المبلغ")}</th><th className="num">{tt("المتبقي له")}</th><th className="stamp-col no-print" aria-label={tt("الإنشاء والتعديل")} /></tr></thead>
        <tbody>{(data ?? []).map((l: any) => { run += Number(l.amount); return (
          <tr key={l.id}><td className="ltr">{dmy(l.entry_date)}</td><td>{KINDS[l.kind]}</td><td className="num">{l.days ?? ""}</td><td>{l.note}</td>
            <td className={`num ${l.amount < 0 ? "neg" : "pos"}`}>{money(l.amount)}</td><td className="num"><b>{money(run)}</b></td><td className="stamp-col no-print"><StampIcon table="employee_ledger" id={l.id} row={l} title={KINDS[l.kind]} /></td></tr>); })}
        </tbody>
      </table>
      <div className="form" style={{ marginTop: 14, gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))" }}>
        <Field label={tt("النوع")}><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={tt("التاريخ")}><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={tt("المبلغ")}><input className="num" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label={tt("عدد الأيام")}><input className="num" inputMode="decimal" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></Field>
        {(f.kind === "paid" || f.kind === "advance" || f.kind === "repayment") && <Field label={f.kind === "repayment" ? tt("إلى صندوق") : tt("من صندوق")}><select value={f.box} onChange={(e) => setF({ ...f, box: e.target.value })}>
          <option value="1">{tt("القرارة")}</option><option value="2">{tt("الجزائر")}</option><option value="3">{tt("العام")}</option><option value="">{tt("دون صندوق")}</option></select></Field>}
        <Field label={tt("ملاحظة")}><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
      {can("employees.ledger") && <div className="row" style={{ marginTop: 10 }}><Btn onClick={add}>{tt("إضافة")}</Btn></div>}
    </Modal>
  );
}
