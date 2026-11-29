import { Icon } from "../lib/icons";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { CATEGORIES, dmy, money, monthRange, num, thisMonth, today } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { Badge, Card, Empty, ErrorBox, Field, Loading, Modal, Page, toast, useAsync } from "../lib/ui";

const BOX_CLASS: Record<number, string> = { 1: "", 2: "alg", 3: "gen" };
const DENOMS = [2000, 1000, 500, 200, 100, 50, 20, 10, 5];

export default function Cash() {
  const { profile, isBoss, isStaff } = useAuth();
  const [sp, setSp] = useSearchParams();
  const [month, setMonth] = useState(thisMonth());
  const [modal, setModal] = useState<null | "in" | "out" | "transfer" | "count">(null);

  const { data, loading, error, reload } = useAsync(async () => {
    const [b, t, tr] = await Promise.all([
      sb.from("v_cash_balances").select("*").order("id"),
      sb.from("v_cash_total").select("*").maybeSingle(),
      sb.from("box_transfers").select("*").eq("received", false).order("move_date"),
    ]);
    return { boxes: must(b), total: t.data, pending: tr.data ?? [] };
  }, []);

  const allBoxes = data?.boxes ?? [];
  const seesAll = isBoss || profile?.role === "viewer";
  const boxes = seesAll ? allBoxes : allBoxes.filter((b: any) => b.id === profile?.depot_id);
  const boxId = Number(sp.get("box") ?? (profile?.depot_id ?? boxes[0]?.id ?? 1));
  const box = boxes.find((b: any) => b.id === boxId) ?? boxes[0];

  const mv = useAsync(async () => {
    if (!box) return { moves: [], counts: [], transfers: [] };
    const [m1, m2] = month ? monthRange(month) : ["0001-01-01", "9999-12-31"];
    const [x, y, z] = await Promise.all([
      fetchAll(() => sb.from("cash_movements").select("*").eq("box_id", box.id).gte("move_date", m1).lt("move_date", m2).order("move_date").order("created_at").order("id")),
      fetchAll(() => sb.from("cash_counts").select("*").eq("box_id", box.id).gte("count_date", m1).lt("count_date", m2).order("count_date", { ascending: false }).order("id")),
      fetchAll(() => sb.from("box_transfers").select("*").or(`from_box.eq.${box.id},to_box.eq.${box.id}`).gte("move_date", m1).lt("move_date", m2).order("move_date").order("id")),
    ]);
    return { moves: x, counts: y, transfers: z };
  }, [box?.id, month]);

  async function receive(t: any) {
    try {
      must(await sb.from("box_transfers").update({ received: true, received_at: new Date().toISOString() }).eq("id", t.id));
      toast("تم تأكيد الاستلام ✓"); reload(); mv.reload();
    } catch (e) { toast((e as Error).message, "bad"); }
  }

  if (loading) return <Loading />;
  const name = (id: number) => boxes.find((b: any) => b.id === id)?.name_ar ?? ["", "صندوق القرارة", "صندوق الجزائر", "الصندوق العام"][id];
  const myBoxes = isBoss ? [1, 2, 3] : boxes.map((b: any) => b.id);
  const lines = [
    ...(mv.data?.moves ?? []).map((m: any) => ({ date: m.move_date, desc: m.description, cat: CATEGORIES[m.category] ?? m.category, inn: m.direction === "in" ? Number(m.amount) : 0, out: m.direction === "out" ? Number(m.amount) : 0, id: m.id, kind: "m" })),
    ...(mv.data?.transfers ?? []).map((t: any) => t.from_box === box?.id
      ? { date: t.move_date, desc: `تحويل إلى ${name(t.to_box)}${t.note ? " — " + t.note : ""}`, cat: t.received ? "تحويل" : "تحويل (في الطريق)", inn: 0, out: Number(t.amount), id: t.id, kind: "t" }
      : t.received ? { date: t.move_date, desc: `تحويل من ${name(t.from_box)}${t.note ? " — " + t.note : ""}`, cat: "تحويل", inn: Number(t.amount), out: 0, id: t.id, kind: "t" } : null),
  ].filter(Boolean).sort((a: any, b: any) => a.date.localeCompare(b.date)) as any[];
  const tin = lines.reduce((s, l) => s + l.inn, 0), tout = lines.reduce((s, l) => s + l.out, 0);

  return (
    <Page title="الصناديق" actions={isStaff && <>
      <button className="btn green" onClick={() => setModal("in")}><Icon name="plus" size="sm" /> إيراد</button>
      <button className="btn red" onClick={() => setModal("out")}><Icon name="minus" size="sm" /> مصروف</button>
      <button className="btn ghost" onClick={() => setModal("transfer")}><Icon name="swap" size="sm" /> تحويل إلى صندوق</button>
      <button className="btn ghost" onClick={() => setModal("count")}><Icon name="calc" size="sm" /> جرد الصندوق</button>
    </>}>
      <ErrorBox msg={error} />
      <div className="boxes" style={{ marginBottom: 14 }}>
        {boxes.map((b: any) => (
          <div key={b.id} className={`box-card ${BOX_CLASS[b.id]} ${b.id === box?.id ? "sel" : ""}`} onClick={() => setSp({ box: String(b.id) })}>
            <span>{b.name_ar}</span><strong>{money(b.balance)}</strong>
            <small className="ltr">+{money(b.total_in)} / −{money(b.total_out)}</small>
          </div>
        ))}
        {data?.total && seesAll && boxes.length === 3 && (
          <div className="box-card total"><span>الرصيد الكلي (الثلاث صناديق)</span><strong>{money(data.total.grand_total)}</strong>
            <small>في الطريق: <span className="ltr">{money(data.total.in_transit)}</span></small></div>
        )}
      </div>

      {(data?.pending ?? []).filter((t: any) => myBoxes.includes(t.to_box)).length > 0 && (
        <Card title="تحويلات في الطريق — تنتظر تأكيد الاستلام">
          <table><tbody>
            {data!.pending.filter((t: any) => myBoxes.includes(t.to_box)).map((t: any) => (
              <tr key={t.id}><td className="ltr">{dmy(t.move_date)}</td><td>{name(t.from_box)} ← {name(t.to_box)}</td><td>{t.note}</td>
                <td className="num"><b>{money(t.amount)}</b></td><td><button className="btn sm green" onClick={() => receive(t)}>تم الاستلام</button></td></tr>
            ))}
          </tbody></table>
        </Card>
      )}

      <div className="toolbar" style={{ marginTop: 14 }}>
        <b>{box?.name_ar}</b>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ maxWidth: 180 }} />
        <button className="btn sm ghost" onClick={() => setMonth("")}>كل السنة</button>
      </div>
      {mv.loading ? <Loading /> : lines.length === 0 ? <Empty>لا توجد حركات في هذه الفترة.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>التاريخ</th><th>التعيين</th><th>الصنف</th><th className="num">الإيرادات</th><th className="num">المصروفات</th>{profile?.role === "admin" && <th />}</tr></thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.kind + l.id}>
                  <td className="ltr">{dmy(l.date)}</td><td>{l.desc}</td><td><Badge tone="muted">{l.cat}</Badge></td>
                  <td className="num pos">{l.inn ? money(l.inn) : ""}</td><td className="num neg">{l.out ? money(l.out) : ""}</td>
                  {profile?.role === "admin" && <td>{l.kind === "m" && <button className="icon-btn" onClick={async () => {
                    if (!confirm("حذف هذه الحركة؟")) return; must(await sb.from("cash_movements").delete().eq("id", l.id)); reload(); mv.reload();
                  }}><Icon name="x" size="sm" /></button>}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={3}>مجموع الفترة — الفرق: <span className="ltr">{money(tin - tout)}</span></td><td className="num">{money(tin)}</td><td className="num">{money(tout)}</td>{profile?.role === "admin" && <td />}</tr></tfoot>
          </table>
        </div>
      )}

      {(mv.data?.counts ?? []).length > 0 && (
        <Card title="جرد الصندوق بالفئات">
          <table>
            <thead><tr><th>التاريخ</th><th className="num">المبلغ المجرود</th><th>ملاحظة</th></tr></thead>
            <tbody>{mv.data!.counts.map((c: any) => <tr key={c.id}><td className="ltr">{dmy(c.count_date)}</td><td className="num">{money(c.total)}</td><td>{c.note}</td></tr>)}</tbody>
          </table>
        </Card>
      )}

      {(modal === "in" || modal === "out") && <MoveForm dir={modal} boxId={box?.id} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); mv.reload(); }} />}
      {modal === "transfer" && <TransferForm fromBox={box?.id} boxes={boxes} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); mv.reload(); }} />}
      {modal === "count" && <CountForm box={box} onClose={() => setModal(null)} onSaved={() => { setModal(null); mv.reload(); }} />}
    </Page>
  );
}

function MoveForm({ dir, boxId, onClose, onSaved }: { dir: "in" | "out"; boxId: number; onClose: () => void; onSaved: () => void }) {
  const { profile, isBoss } = useAuth();
  const [f, setF] = useState({ box: boxId, date: today(), amount: "", category: dir === "in" ? "transport" : "fuel", desc: "" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const a = num(f.amount); if (a <= 0) throw new Error("المبلغ غير صحيح");
      must(await sb.from("cash_movements").insert({ box_id: Number(f.box), move_date: f.date, direction: dir, category: f.category, amount: a, description: f.desc || null, created_by: profile?.user_id }));
      toast("تم ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={dir === "in" ? "إيراد للصندوق" : "مصروف من الصندوق"} onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label="الصندوق"><select value={f.box} disabled={!isBoss} onChange={(e) => setF({ ...f, box: Number(e.target.value) })}>
          <option value={1}>صندوق القرارة</option><option value={2}>صندوق الجزائر</option><option value={3}>الصندوق العام</option></select></Field>
        <Field label="التاريخ"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="المبلغ"><input className="num" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></Field>
        <Field label="الصنف"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
          {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="التعيين"><input value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} /></Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><button className={`btn ${dir === "in" ? "green" : "red"}`} onClick={save}>حفظ</button></div>
    </Modal>
  );
}

function TransferForm({ fromBox, boxes, onClose, onSaved }: { fromBox: number; boxes: any[]; onClose: () => void; onSaved: () => void }) {
  const { profile, isBoss } = useAuth();
  const [f, setF] = useState({ from: fromBox, to: fromBox === 3 ? 1 : 3, date: today(), amount: "", note: "" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const a = num(f.amount); if (a <= 0) throw new Error("المبلغ غير صحيح");
      if (f.from === f.to) throw new Error("اختر صندوقين مختلفين");
      must(await sb.from("box_transfers").insert({ from_box: f.from, to_box: f.to, move_date: f.date, amount: a, note: f.note || null, created_by: profile?.user_id }));
      toast("أُرسل التحويل، وهو في انتظار تأكيد الاستلام"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  const opts = [1, 2, 3].map((i) => <option key={i} value={i}>{boxes.find((b) => b.id === i)?.name_ar ?? ["", "صندوق القرارة", "صندوق الجزائر", "الصندوق العام"][i]}</option>);
  return (
    <Modal title="تحويل بين الصناديق" onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label="من"><select value={f.from} disabled={!isBoss} onChange={(e) => setF({ ...f, from: Number(e.target.value) })}>{opts}</select></Field>
        <Field label="إلى"><select value={f.to} onChange={(e) => setF({ ...f, to: Number(e.target.value) })}>{opts}</select></Field>
        <Field label="التاريخ"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="المبلغ"><input className="num" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></Field>
        <Field label="ملاحظة (مع من أُرسلت؟)"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
      <p className="small muted">يُخصم المبلغ من الصندوق المرسِل فورًا، ويُضاف إلى الصندوق المستقبِل بعد تأكيد «تم الاستلام».</p>
      <div className="row"><button className="btn" onClick={save}>إرسال</button></div>
    </Modal>
  );
}

function CountForm({ box, onClose, onSaved }: { box: any; onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth();
  const [n, setN] = useState<Record<number, string>>({});
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const total = DENOMS.reduce((s, d) => s + d * num(n[d]), 0);
  const diff = total - Number(box.balance);
  async function save() {
    try {
      const den = Object.fromEntries(DENOMS.map((d) => [d, num(n[d])]));
      must(await sb.from("cash_counts").upsert({ box_id: box.id, count_date: date, denominations: den, total, note: note || null, created_by: profile?.user_id }, { onConflict: "box_id,count_date" }));
      toast("تم حفظ الجرد ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={`جرد ${box.name_ar}`} onClose={onClose}>
      <ErrorBox msg={err} />
      <Field label="التاريخ"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <div className="denoms" style={{ marginTop: 10 }}>
        {DENOMS.map((d) => (
          <Field key={d} label={`${d} دج × العدد`}>
            <input className="num" inputMode="numeric" value={n[d] ?? ""} onChange={(e) => setN({ ...n, [d]: e.target.value.replace(/\D/g, "") })} />
          </Field>
        ))}
      </div>
      <div className={`alert ${Math.abs(diff) < 0.01 ? "ok" : "warn"}`} style={{ marginTop: 12 }}>
        المبلغ المجرود: <b className="ltr">{money(total)}</b> — الرصيد في البرنامج: <b className="ltr">{money(box.balance)}</b> —
        {Math.abs(diff) < 0.01 ? " الصندوق مطابق ✓" : <> الفرق: <b className="ltr">{money(diff)}</b></>}
      </div>
      <Field label="ملاحظة"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={save}>حفظ الجرد</button></div>
    </Modal>
  );
}
