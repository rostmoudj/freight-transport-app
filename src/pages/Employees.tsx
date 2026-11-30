import { Icon } from "../lib/icons";
import { useState } from "react";
import { DEPOTS, dmy, money, num, phone, phoneField, phoneIn, today } from "../lib/fmt";
import { must, sb } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { StampIcon } from "../lib/stamp";
import { Badge, Btn, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync } from "../lib/ui";

const JOBS: Record<string, string> = { manager: "مُسيِّر", depot_agent: "عون مخزن", driver: "سائق", worker: "عامل", other: "أخرى" };
const KINDS: Record<string, string> = { earned: "مستحق (عمل)", paid: "دُفع له", advance: "سلفة", repayment: "إرجاع سلفة", adjustment: "تسوية" };

export default function Employees() {
  const { can } = useAuth();
  const [open, setOpen] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const { data, loading, error, reload } = useAsync(async () => must(await sb.from("v_employee_balances").select("*").order("full_name")), []);
  const rows = data ?? [];
  const owed = rows.reduce((s: number, e: any) => s + Math.max(0, Number(e.balance)), 0);
  return (
    <Page title="العمال" actions={can("employees.edit") && <button className="btn" onClick={() => setForm({})}><Icon name="plus" size="sm" /> عامل</button>}>
      <div className="grid c3" style={{ marginBottom: 14 }}>
        <Stat icon="worker" tone="info" label="عدد العمال النشطين" value={rows.filter((e: any) => e.is_active).length} />
        <Stat label="مجموع المستحق لهم" value={money(owed)} tone="warn" icon="banknote" />
        <Stat icon="truck" tone="violet" label="عدد السائقين" value={rows.filter((e: any) => e.job === "driver").length} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>لا يوجد عمال.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>الاسم</th><th>الوظيفة</th><th>المخزن</th><th className="num">المستحق</th><th className="num">المدفوع</th><th className="num">المتبقي له</th><th>الحالة</th><th className="stamp-col no-print" aria-label="الإنشاء والتعديل" /></tr></thead>
          <tbody>{rows.map((e: any) => (
            <tr key={e.id} className="click" onClick={() => setOpen(e)}>
              <td><b>{e.full_name}</b></td><td>{JOBS[e.job]}</td><td>{DEPOTS[e.depot_id] ?? "—"}</td>
              <td className="num">{money(e.earned)}</td><td className="num">{money(e.paid)}</td>
              <td className={`num ${e.balance > 0 ? "neg" : ""}`}><b>{money(e.balance)}</b></td>
              <td>{e.is_active ? <Badge tone="ok">في الخدمة</Badge> : <Badge tone="muted">خارج الخدمة</Badge>}</td>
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
      if (!row.full_name.trim()) throw new Error("الاسم مطلوب");
      if ((row.daily_wage ?? 0) < 0 || (row.monthly_wage ?? 0) < 0) throw new Error("الأجرة لا يمكن أن تكون سالبة");
      must(emp ? await sb.from("employees").update(row).eq("id", emp.id) : await sb.from("employees").insert(row));
      toast("تم ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={emp ? "تعديل عامل" : "عامل جديد"} onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label="الاسم الكامل"><input value={f.full_name} onChange={s("full_name")} /></Field>
        <Field label="الهاتف"><input className="num" inputMode="tel" value={phoneField(f.phone)} onChange={(e) => setF({ ...f, phone: phoneIn(e.target.value) })} /></Field>
        <Field label="الوظيفة"><select value={f.job} onChange={s("job")}>{Object.entries(JOBS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="المخزن"><select value={f.depot_id} onChange={s("depot_id")}><option value="">—</option><option value={1}>القرارة</option><option value={2}>الجزائر</option></select></Field>
        <Field label="الأجرة اليومية"><input className="num" inputMode="decimal" value={f.daily_wage} onChange={s("daily_wage")} /></Field>
        <Field label="الأجرة الشهرية"><input className="num" inputMode="decimal" value={f.monthly_wage} onChange={s("monthly_wage")} /></Field>
        <Field label="الحالة"><select value={f.is_active ? "1" : "0"} onChange={(e) => setF({ ...f, is_active: e.target.value === "1" })}><option value="1">في الخدمة</option><option value="0">خارج الخدمة</option></select></Field>
        <Field label="ملاحظات"><input value={f.notes ?? ""} onChange={s("notes")} /></Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn onClick={save}>حفظ</Btn></div>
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
      const a = num(f.amount); if (!a) throw new Error("المبلغ مطلوب");
      if (f.kind !== "adjustment" && a < 0) throw new Error("المبلغ لا يمكن أن يكون سالبًا");
      must(await sb.rpc("employee_entry", { p_emp: emp.id, p_kind: f.kind, p_date: f.date, p_amount: a,
        p_days: f.days ? num(f.days) : null, p_note: f.note, p_box: f.box ? Number(f.box) : null }));
      setF({ ...f, amount: "", days: "", note: "" }); reload(); onChanged(); toast("تمت الإضافة ✓");
    } catch (e) { toast((e as Error).message, "bad"); }
  }
  return (
    <Modal title={`حساب ${emp.full_name}`} onClose={onClose} wide>
      {can("employees.edit") && <div className="row" style={{ marginBottom: 10 }}><button className="btn sm ghost" onClick={onEdit}>تعديل المعلومات</button></div>}
      <table>
        <thead><tr><th>التاريخ</th><th>النوع</th><th>الأيام</th><th>ملاحظة</th><th className="num">المبلغ</th><th className="num">المتبقي له</th><th className="stamp-col no-print" aria-label="الإنشاء والتعديل" /></tr></thead>
        <tbody>{(data ?? []).map((l: any) => { run += Number(l.amount); return (
          <tr key={l.id}><td className="ltr">{dmy(l.entry_date)}</td><td>{KINDS[l.kind]}</td><td className="num">{l.days ?? ""}</td><td>{l.note}</td>
            <td className={`num ${l.amount < 0 ? "neg" : "pos"}`}>{money(l.amount)}</td><td className="num"><b>{money(run)}</b></td><td className="stamp-col no-print"><StampIcon table="employee_ledger" id={l.id} row={l} title={KINDS[l.kind]} /></td></tr>); })}
        </tbody>
      </table>
      <div className="form" style={{ marginTop: 14, gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))" }}>
        <Field label="النوع"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="التاريخ"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="المبلغ"><input className="num" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="عدد الأيام"><input className="num" inputMode="decimal" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></Field>
        {(f.kind === "paid" || f.kind === "advance" || f.kind === "repayment") && <Field label={f.kind === "repayment" ? "إلى صندوق" : "من صندوق"}><select value={f.box} onChange={(e) => setF({ ...f, box: e.target.value })}>
          <option value="1">القرارة</option><option value="2">الجزائر</option><option value="3">العام</option><option value="">دون صندوق</option></select></Field>}
        <Field label="ملاحظة"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
      {can("employees.ledger") && <div className="row" style={{ marginTop: 10 }}><Btn onClick={add}>إضافة</Btn></div>}
    </Modal>
  );
}
