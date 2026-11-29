import { Icon } from "../lib/icons";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { dmy, money, norm, num, PAY_MODES, route, today } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { Badge, Btn, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync } from "../lib/ui";

export default function Debts() {
  const nav = useNavigate();
  const { can, settings } = useAuth();
  const canCollect = can("debts.collect");
  const [limit, setLimit] = useState(300);
  const od = Number(settings.debt_overdue_days) || 0;
  const cutoff = od > 0 ? new Date(Date.now() - od * 86400000).toISOString().slice(0, 10) : "";
  const overdue = (d: string) => !!cutoff && !!d && d < cutoff;
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"all" | "unpaid" | "destination">("all");
  const [paying, setPaying] = useState<any>(null);
  const { data, loading, error, reload } = useAsync(async () =>
    fetchAll(() => sb.from("v_unpaid_items").select("*").order("manifest_date", { ascending: false }).order("id")), []);

  const nq = norm(q);
  const rows = (data ?? []).filter((r: any) => (mode === "all" || r.pay_mode === mode) && (!q || norm(r.client_name).includes(nq) || String(r.number).includes(q)));
  const sum = rows.reduce((s: number, r: any) => s + Number(r.remaining), 0);
  const unpaid = (data ?? []).filter((r: any) => r.pay_mode === "unpaid").reduce((s: number, r: any) => s + Number(r.remaining), 0);
  const dest = (data ?? []).filter((r: any) => r.pay_mode === "destination").reduce((s: number, r: any) => s + Number(r.remaining), 0);

  return (
    <Page title="الديون" actions={<button className="btn ghost" onClick={() => window.print()}><Icon name="print" size="sm" /> طباعة</button>}>
      <div className="grid c3" style={{ marginBottom: 14 }}>
        <Stat label="طرود آجلة الدفع (ديون)" value={money(unpaid)} tone="bad" />
        <Stat label="تُدفع عند الوصول — لم تُحصَّل" value={money(dest)} tone="warn" />
        <Stat label="المجموع" value={money(unpaid + dest)} />
      </div>
      <div className="toolbar">
        <div className="seg">
          {([["all", "الكل"], ["unpaid", "آجل"], ["destination", "عند الوصول"]] as const).map(([k, l]) =>
            <button key={k} className={mode === k ? "on" : ""} onClick={() => setMode(k)}>{l}</button>)}
        </div>
        <input placeholder="بحث بالاسم أو رقم القائمة…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>لا توجد ديون.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>القائمة</th><th>التاريخ</th><th>الاتجاه</th><th>الاسم</th><th>العدد</th><th>التفاصيل</th>
              <th>النوع</th><th className="num">المبلغ</th><th className="num">المتبقي</th><th>الهاتف</th>{canCollect && <th className="no-print" />}</tr></thead>
            <tbody>
              {rows.slice(0, limit).map((r: any) => (
                <tr key={r.id} className={overdue(r.manifest_date) ? "late" : ""}>
                  <td className="ltr click" onClick={() => nav(`/manifests/${r.manifest_id ?? ""}`)}>{r.number}/{r.line_no}</td>
                  <td className="ltr">{dmy(r.manifest_date)}</td><td>{route(r.from_depot, r.to_depot)}</td>
                  <td><b>{r.client_name}</b>{r.pay_note && <div className="small muted">{r.pay_note}</div>}</td>
                  <td>{r.qty_text}</td><td>{r.details}</td>
                  <td><Badge tone={PAY_MODES[r.pay_mode]?.tone}>{PAY_MODES[r.pay_mode]?.label}</Badge></td>
                  <td className="num">{money(r.amount)}</td><td className="num neg"><b>{money(r.remaining)}</b></td>
                  <td className="ltr">{r.phone}</td>
                  {canCollect && <td className="no-print"><button className="btn sm green" onClick={() => setPaying(r)}>تحصيل</button></td>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={8}>عدد الطرود: {rows.length}</td><td className="num">{money(sum)}</td><td colSpan={canCollect ? 2 : 1} /></tr></tfoot>
          </table>
          {rows.length > limit && <div className="row" style={{ padding: 10, justifyContent: "center" }}>
            <button className="btn ghost" onClick={() => setLimit(limit + 500)}>عرض المزيد ({rows.length - limit} متبقية)</button></div>}
        </div>
      )}
      {paying && <PayForm item={paying} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); reload(); }} />}
    </Page>
  );
}

function PayForm({ item, onClose, onSaved }: { item: any; onClose: () => void; onSaved: () => void }) {
  const { profile, can } = useAuth();
  const allBoxes = can("cash.all_boxes");
  const [amount, setAmount] = useState(String(item.remaining));
  const [box, setBox] = useState<number>(profile?.depot_id ?? item.to_depot);
  const [date, setDate] = useState(today());
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const a = num(amount);
      if (a <= 0) throw new Error("المبلغ غير صحيح");
      if (a > Number(item.remaining) + 0.001) throw new Error(`المبلغ أكبر من المتبقي (${money(item.remaining)})`);
      must(await sb.rpc("collect_item", { p_item: item.id, p_amount: a, p_box: box, p_date: date }));
      toast("تم التحصيل ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={`تحصيل: ${item.client_name}`} onClose={onClose}>
      <ErrorBox msg={err} />
      <p className="muted">القائمة <span className="ltr">{item.number}/{item.line_no}</span> — المتبقي <b className="ltr">{money(item.remaining)}</b></p>
      <div className="form">
        <Field label="المبلغ المحصَّل"><input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        <Field label="التاريخ"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="يُضاف إلى صندوق">
          <select value={box} onChange={(e) => setBox(Number(e.target.value))} disabled={!allBoxes && !!profile?.depot_id}>
            <option value={1}>صندوق القرارة</option><option value={2}>صندوق الجزائر</option><option value={3}>الصندوق العام</option>
          </select>
        </Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn className="btn green" onClick={save}>تأكيد التحصيل</Btn></div>
    </Modal>
  );
}
