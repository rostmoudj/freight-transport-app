import { Icon } from "../lib/icons";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { dmy, money, norm, num, PAY_MODES, today } from "../lib/fmt";
import { must, sb } from "../lib/supabase";
import { Badge, Card, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync } from "../lib/ui";
import { ClientForm } from "./Clients";

const KINDS: Record<string, string> = { charge: "عليه", payment: "دفعة", adjustment: "تسوية", advance: "سلفة", purchase: "شراء منه" };

export default function ClientDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { isStaff, profile } = useAuth();
  const [tab, setTab] = useState<"ledger" | "items">("ledger");
  const [entry, setEntry] = useState<null | "payment" | "charge">(null);
  const [edit, setEdit] = useState(false);
  const [merge, setMerge] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const [c, bal, led, items] = await Promise.all([
      sb.from("clients").select("*").eq("id", id!).single(),
      sb.from("v_client_balances").select("*").eq("id", id!).single(),
      sb.from("client_ledger").select("*").eq("client_id", id!).order("entry_date").order("created_at"),
      sb.from("manifest_items").select("*, manifests(number, manifest_date, from_depot, to_depot)").eq("client_id", id!).order("created_at", { ascending: false }).limit(300),
    ]);
    return { c: must(c), bal: bal.data, led: must(led), items: must(items) };
  }, [id]);

  if (loading) return <Loading />;
  if (!data) return <ErrorBox msg={error} />;
  const { c, bal, led, items } = data;
  let run = Number(c.opening_balance);

  return (
    <Page title={c.name} actions={isStaff && <>
      <button className="btn green" onClick={() => setEntry("payment")}><Icon name="plus" size="sm" /> دفعة</button>
      <button className="btn ghost" onClick={() => setEntry("charge")}><Icon name="plus" size="sm" /> قيد مدين</button>
      <button className="btn ghost" onClick={() => setEdit(true)}>تعديل</button>
      {profile?.role === "admin" && <button className="btn ghost" onClick={() => setMerge(true)}>دمج مع زبون آخر</button>}
      <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size="sm" /></button>
    </>}>
      <div className="print-only"><h2>Trans Speed — كشف حساب: {c.name}</h2><p className="ltr">{dmy(today())}</p></div>
      <div className="grid c4" style={{ marginBottom: 14 }}>
        <Stat label="الرصيد الحالي" value={money(bal?.balance)} tone={Number(bal?.balance) > 0 ? "bad" : "ok"}
          sub={Number(bal?.balance) > 0 ? "عليه" : Number(bal?.balance) < 0 ? "له" : "مسدد"} />
        <Stat label="رصيد 2025" value={money(c.opening_balance)} />
        <Stat label="الهاتف" value={<span className="ltr" style={{ fontSize: 17 }}>{c.phone ?? "—"}</span>} />
        <Stat label="عدد الطرود" value={items.length} />
      </div>
      <div className="toolbar no-print">
        <div className="seg">
          <button className={tab === "ledger" ? "on" : ""} onClick={() => setTab("ledger")}>كشف الحساب</button>
          <button className={tab === "items" ? "on" : ""} onClick={() => setTab("items")}>الطرود في القوائم</button>
        </div>
      </div>
      {tab === "ledger" ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>التاريخ</th><th>النوع</th><th>التعيين</th><th>الكمية</th><th>الرقم</th><th className="num">المبلغ</th><th className="num">الرصيد</th>{profile?.role === "admin" && <th className="no-print" />}</tr></thead>
            <tbody>
              <tr><td colSpan={5}><b>رصيد 2025</b></td><td className="num">{money(c.opening_balance)}</td><td className="num">{money(run)}</td>{profile?.role === "admin" && <td className="no-print" />}</tr>
              {led.map((l: any) => {
                run += Number(l.amount);
                return (
                  <tr key={l.id}>
                    <td className="ltr">{dmy(l.entry_date)}</td>
                    <td><Badge tone={l.amount < 0 ? "ok" : "warn"}>{KINDS[l.kind] ?? l.kind}</Badge></td>
                    <td>{l.description}</td><td>{l.qty_text}</td><td className="ltr">{l.ref}</td>
                    <td className={`num ${l.amount < 0 ? "pos" : ""}`}>{money(l.amount)}</td>
                    <td className="num"><b>{money(run)}</b></td>
                    {profile?.role === "admin" && <td className="no-print">
                      <button className="icon-btn" title="حذف" onClick={async () => {
                        if (!confirm("حذف هذه العملية؟")) return;
                        must(await sb.from("client_ledger").delete().eq("id", l.id)); reload();
                      }}><Icon name="x" size="sm" /></button></td>}
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td colSpan={6}>الرصيد النهائي</td><td className="num">{money(run)}</td>{profile?.role === "admin" && <td className="no-print" />}</tr></tfoot>
          </table>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>القائمة</th><th>التاريخ</th><th>العدد</th><th>التفاصيل</th><th className="num">المبلغ</th><th>الدفع</th><th>سُلِّم</th></tr></thead>
            <tbody>
              {items.map((i: any) => (
                <tr key={i.id} className="click" onClick={() => nav(`/manifests/${i.manifest_id}`)}>
                  <td className="ltr">{i.manifests?.number}/{i.line_no}</td><td className="ltr">{dmy(i.manifests?.manifest_date)}</td>
                  <td>{i.qty_text}</td><td>{i.details}</td><td className="num">{money(i.amount)}</td>
                  <td><Badge tone={PAY_MODES[i.pay_mode]?.tone}>{PAY_MODES[i.pay_mode]?.label}</Badge></td>
                  <td>{i.delivered ? "✓" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {entry && <EntryForm clientId={c.id} kind={entry} onClose={() => setEntry(null)} onSaved={() => { setEntry(null); reload(); }} />}
      {edit && <ClientForm client={c} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reload(); }} />}
      {merge && <MergeForm client={c} onClose={() => setMerge(false)} onDone={(to) => nav(`/clients/${to}`)} />}
    </Page>
  );
}

function EntryForm({ clientId, kind, onClose, onSaved }: { clientId: string; kind: "payment" | "charge"; onClose: () => void; onSaved: () => void }) {
  const { profile, isBoss } = useAuth();
  const [f, setF] = useState({ date: today(), amount: "", desc: kind === "payment" ? "دفعة" : "", ref: "", qty: "", box: profile?.depot_id ?? 1, toBox: true });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const a = num(f.amount);
      if (!a) throw new Error("المبلغ مطلوب");
      const amount = kind === "payment" ? -Math.abs(a) : Math.abs(a);
      const r = must(await sb.from("client_ledger").insert({
        client_id: clientId, entry_date: f.date, kind, description: f.desc || null, ref: f.ref || null, qty_text: f.qty || null,
        amount, depot_id: profile?.depot_id ?? null, created_by: profile?.user_id,
      }).select("id").single());
      if (kind === "payment" && f.toBox) {
        must(await sb.from("cash_movements").insert({
          box_id: Number(f.box), move_date: f.date, direction: "in", category: "client_payment", amount: Math.abs(a),
          description: f.desc, ref_table: "client_ledger", ref_id: r.id, created_by: profile?.user_id,
        }));
      }
      toast("تم التسجيل ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={kind === "payment" ? "تسجيل دفعة" : "قيد على الزبون"} onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label="التاريخ"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="المبلغ"><input className="num" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></Field>
        <Field label="التعيين"><input value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} /></Field>
        <Field label="الرقم (البون)"><input className="num" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>
        {kind === "charge" && <Field label="الكمية"><input value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>}
        {kind === "payment" && (<>
          <Field label="يُضاف إلى الصندوق">
            <select value={f.toBox ? "1" : "0"} onChange={(e) => setF({ ...f, toBox: e.target.value === "1" })}>
              <option value="1">نعم</option><option value="0">لا (تسوية دون نقد)</option>
            </select>
          </Field>
          {f.toBox && <Field label="الصندوق">
            <select value={f.box} onChange={(e) => setF({ ...f, box: Number(e.target.value) })} disabled={!isBoss}>
              <option value={1}>صندوق القرارة</option><option value={2}>صندوق الجزائر</option><option value={3}>الصندوق العام</option>
            </select>
          </Field>}
        </>)}
      </div>
      <div className="row" style={{ marginTop: 14 }}><button className="btn" onClick={save}>حفظ</button></div>
    </Modal>
  );
}

function MergeForm({ client, onClose, onDone }: { client: any; onClose: () => void; onDone: (to: string) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  async function search(v: string) {
    setQ(v);
    if (v.length < 2) return setList([]);
    const r = await sb.from("clients").select("id,name,phone").ilike("norm_name", `%${norm(v)}%`).neq("id", client.id).limit(20);
    setList(r.data ?? []);
  }
  async function doMerge(to: any) {
    if (!confirm(`ستُنقل جميع طرود وحسابات «${client.name}» إلى «${to.name}» ثم يُحذف «${client.name}». هل تريد المتابعة؟`)) return;
    try {
      must(await sb.from("manifest_items").update({ client_id: to.id }).eq("client_id", client.id));
      must(await sb.from("client_ledger").update({ client_id: to.id }).eq("client_id", client.id));
      if (Number(client.opening_balance)) {
        const t = must(await sb.from("clients").select("opening_balance").eq("id", to.id).single());
        must(await sb.from("clients").update({ opening_balance: Number(t.opening_balance) + Number(client.opening_balance) }).eq("id", to.id));
      }
      must(await sb.from("clients").delete().eq("id", client.id));
      toast("تم الدمج ✓"); onDone(to.id);
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={`دمج «${client.name}» مع…`} onClose={onClose}>
      <p className="muted small">يُستخدم عندما يُكتب اسم الزبون نفسه بأكثر من طريقة (مثلًا: ويرو محمد / ويروا محمد).</p>
      <ErrorBox msg={err} />
      <input placeholder="ابحث عن الزبون الصحيح…" value={q} onChange={(e) => search(e.target.value)} autoFocus />
      <table style={{ marginTop: 8 }}><tbody>
        {list.map((c) => <tr key={c.id} className="click" onClick={() => doMerge(c)}><td>{c.name}</td><td className="ltr">{c.phone}</td></tr>)}
      </tbody></table>
    </Modal>
  );
}
