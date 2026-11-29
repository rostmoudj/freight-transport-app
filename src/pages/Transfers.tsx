import { Icon } from "../lib/icons";
import { useState } from "react";
import { useAuth } from "../lib/auth";
import { DEPOTS, dmy, money, norm, num, today } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { Badge, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync } from "../lib/ui";

export default function Transfers() {
  const { isStaff } = useAuth();
  const [st, setSt] = useState<"pending" | "paid" | "all">("pending");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<any>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    return fetchAll(() => {
      let qb = sb.from("money_transfers").select("*").order("deposit_date", { ascending: false }).order("id");
      if (st !== "all") qb = qb.eq("status", st);
      return qb;
    });
  }, [st]);
  const nq = norm(q);
  const rows = (data ?? []).filter((t: any) => !q || norm(t.sender_name).includes(nq) || norm(t.receiver_name ?? "").includes(nq));
  const pend = rows.filter((t: any) => t.status === "pending").reduce((s: number, t: any) => s + Number(t.amount), 0);
  const comm = rows.reduce((s: number, t: any) => s + Number(t.commission), 0);

  return (
    <Page title="الحوالات المالية" actions={isStaff && <button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size="sm" /> حوالة جديدة</button>}>
      <div className="grid c3" style={{ marginBottom: 14 }}>
        <Stat label="حوالات لم تُدفع بعد" value={money(pend)} tone="warn" />
        <Stat label="العمولات (حسب الفلتر)" value={money(comm)} tone="ok" />
        <Stat label="عدد الحوالات" value={rows.length} />
      </div>
      <div className="toolbar">
        <div className="seg">{([["pending", "تنتظر الدفع"], ["paid", "مدفوعة"], ["all", "الكل"]] as const).map(([k, l]) =>
          <button key={k} className={st === k ? "on" : ""} onClick={() => setSt(k)}>{l}</button>)}</div>
        <input placeholder="بحث بالاسم…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>لا توجد حوالات.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>تاريخ الإيداع</th><th>من ← إلى</th><th>المودِع</th><th>المستفيد</th><th className="num">المبلغ</th>
            <th className="num">العمولة</th><th className="num">المدفوع</th><th>الحالة</th>{isStaff && <th />}</tr></thead>
          <tbody>{rows.map((t: any) => (
            <tr key={t.id}>
              <td className="ltr">{dmy(t.deposit_date)}</td><td>{DEPOTS[t.from_depot]} ← {DEPOTS[t.to_depot]}</td>
              <td>{t.sender_name}<div className="small muted ltr">{t.sender_phone}</div></td>
              <td>{t.receiver_name ?? "—"}<div className="small muted ltr">{t.receiver_phone}</div></td>
              <td className="num"><b>{money(t.amount)}</b></td><td className="num">{money(t.commission)}</td>
              <td className="num">{t.paid_amount !== null ? money(t.paid_amount) : "—"}</td>
              <td>{t.status === "paid" ? <Badge tone="ok">دُفعت {dmy(t.paid_date)}</Badge> : t.status === "pending" ? <Badge tone="warn">تنتظر</Badge> : <Badge tone="muted">ملغاة</Badge>}</td>
              {isStaff && <td>{t.status === "pending" && <button className="btn sm green" onClick={() => setPaying(t)}>دفع للمستفيد</button>}</td>}
            </tr>))}
          </tbody>
        </table></div>
      )}
      {adding && <NewTransfer onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
      {paying && <PayTransfer t={paying} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); reload(); }} />}
    </Page>
  );
}

function NewTransfer({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth();
  const from = profile?.depot_id ?? 2;
  const [f, setF] = useState<any>({ deposit_date: today(), from_depot: from, to_depot: from === 1 ? 2 : 1, sender_name: "", sender_phone: "", receiver_name: "", receiver_phone: "", amount: "", note: "" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const a = num(f.amount); if (a <= 0 || !f.sender_name) throw new Error("الاسم والمبلغ مطلوبان");
      const r = must(await sb.from("money_transfers").insert({ ...f, amount: a, from_depot: Number(f.from_depot), to_depot: Number(f.to_depot), note: f.note || null, created_by: profile?.user_id }).select("id").single());
      must(await sb.from("cash_movements").insert({ box_id: Number(f.from_depot), move_date: f.deposit_date, direction: "in", category: "transfer_in", amount: a, description: `حوالة من ${f.sender_name}`, ref_table: "money_transfers", ref_id: r.id, created_by: profile?.user_id }));
      toast("تم تسجيل الحوالة ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="حوالة جديدة (إيداع)" onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label="التاريخ"><input type="date" value={f.deposit_date} onChange={s("deposit_date")} /></Field>
        <Field label="الاتجاه"><select value={`${f.from_depot}-${f.to_depot}`} onChange={(e) => { const [a, b] = e.target.value.split("-"); setF({ ...f, from_depot: a, to_depot: b }); }}>
          <option value="2-1">تُودَع في الجزائر ← تُسحب في القرارة</option><option value="1-2">تُودَع في القرارة ← تُسحب في الجزائر</option></select></Field>
        <Field label="المودِع"><input value={f.sender_name} onChange={s("sender_name")} /></Field>
        <Field label="هاتف المودِع"><input className="num" value={f.sender_phone} onChange={s("sender_phone")} /></Field>
        <Field label="المستفيد"><input value={f.receiver_name} onChange={s("receiver_name")} /></Field>
        <Field label="هاتف المستفيد"><input className="num" value={f.receiver_phone} onChange={s("receiver_phone")} /></Field>
        <Field label="المبلغ"><input className="num" value={f.amount} onChange={s("amount")} /></Field>
        <Field label="ملاحظة"><input value={f.note} onChange={s("note")} /></Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><button className="btn" onClick={save}>حفظ</button></div>
    </Modal>
  );
}

function PayTransfer({ t, onClose, onSaved }: { t: any; onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth();
  const [commission, setCommission] = useState(String(Math.round(Number(t.amount) * 0.0025)));
  const [date, setDate] = useState(today());
  const [err, setErr] = useState<string | null>(null);
  const paid = Number(t.amount) - num(commission);
  async function save() {
    try {
      must(await sb.from("money_transfers").update({ status: "paid", commission: num(commission), paid_amount: paid, paid_date: date }).eq("id", t.id));
      must(await sb.from("cash_movements").insert({ box_id: t.to_depot, move_date: date, direction: "out", category: "transfer_out", amount: paid, description: `دفع حوالة ${t.sender_name} ← ${t.receiver_name ?? ""}`, ref_table: "money_transfers", ref_id: t.id, created_by: profile?.user_id }));
      toast("تم ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title="دفع الحوالة للمستفيد" onClose={onClose}>
      <ErrorBox msg={err} />
      <p>المبلغ: <b className="ltr">{money(t.amount)}</b></p>
      <div className="form">
        <Field label="العمولة" hint="مثال: 250 على 100,000"><input className="num" value={commission} onChange={(e) => setCommission(e.target.value)} /></Field>
        <Field label="التاريخ"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <div className="alert info" style={{ marginTop: 10 }}>المبلغ المدفوع للمستفيد: <b className="ltr">{money(paid)}</b> (من صندوق {DEPOTS[t.to_depot]})</div>
      <button className="btn green" onClick={save}>تأكيد الدفع</button>
    </Modal>
  );
}
