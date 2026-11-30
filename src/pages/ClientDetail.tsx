import { Icon } from "../lib/icons";
import { useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { PAY_MODES, dmy, money, norm, num, phone, today } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { attempt, Badge, Btn, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync } from "../lib/ui";
import { Stamp, StampIcon } from "../lib/stamp";
import { ClientForm } from "./Clients";
import { tf, tt } from "../lib/i18n";

const KINDS: Record<string, string> = { charge: tt("عليه"), payment: tt("دفعة"), adjustment: tt("تسوية"), advance: tt("سلفة"), purchase: tt("شراء منه") };

export default function ClientDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { can } = useAuth();
  const canDel = can("ledger.delete");
  const [tab, setTab] = useState<"ledger" | "items">("ledger");
  const [entry, setEntry] = useState<null | "payment" | "charge">(null);
  const [edit, setEdit] = useState(false);
  const [merge, setMerge] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const [c, bal, led, items] = await Promise.all([
      sb.from("clients").select("*").eq("id", id!).single(),
      sb.from("v_client_balances").select("*").eq("id", id!).maybeSingle(),
      fetchAll(() => sb.from("client_ledger").select("*").eq("client_id", id!).order("entry_date").order("created_at").order("id")),
      fetchAll(() => sb.from("manifest_items").select("*, manifests(number, manifest_date, from_depot, to_depot)").eq("client_id", id!).order("created_at", { ascending: false }).order("id")),
    ]);
    return { c: must(c), bal: must(bal), led, items };
  }, [id]);

  if (loading) return <Loading />;
  if (!data) return <ErrorBox msg={error} />;
  const { c, bal, led, items } = data;
  let run = Number(c.opening_balance);

  return (
    <Page title={c.name} actions={<>
      {can("ledger.payment") && <button className="btn green" onClick={() => setEntry("payment")}><Icon name="plus" size="sm" /> {tt("دفعة")}</button>}
      {can("ledger.payment") && <button className="btn ghost" onClick={() => setEntry("charge")}><Icon name="plus" size="sm" /> {tt("قيد مدين")}</button>}
      {can("clients.edit") && <button className="btn ghost" onClick={() => setEdit(true)}>{tt("تعديل")}</button>}
      {can("clients.merge") && <button className="btn ghost" onClick={() => setMerge(true)}>{tt("دمج مع زبون آخر")}</button>}
      <button className="btn ghost" onClick={() => window.print()} aria-label={tt("طباعة")} title={tt("طباعة")}><Icon name="print" size="sm" /></button>
    </>}>
      <div className="page-stamp no-print"><Stamp row={c} /><StampIcon table="clients" id={c.id} row={c} title={c.name} /></div>
      <div className="print-only"><h2>{tf("Trans Speed — كشف حساب: {0}", c.name)}</h2><p className="ltr">{dmy(today())}</p></div>
      <div className="grid c4" style={{ marginBottom: 14 }}>
        <Stat icon="banknote" label={tt("الرصيد الحالي")} value={money(bal?.balance)} tone={Number(bal?.balance) > 0 ? "bad" : "ok"}
          sub={Number(bal?.balance) > 0 ? tt("عليه") : Number(bal?.balance) < 0 ? tt("له") : tt("مسدد")} />
        <Stat icon="calendar" tone="info" label={tt("رصيد 2025")} value={money(c.opening_balance)} />
        <Stat icon="phone" tone="violet" label={tt("الهاتف")} value={<span className="ltr" style={{ fontSize: 17 }}>{phone(c.phone) || "—"}</span>} />
        <Stat icon="box" tone="warn" label={tt("عدد الطرود")} value={items.length} />
      </div>
      <div className="toolbar no-print">
        <div className="seg">
          <button className={tab === "ledger" ? "on" : ""} onClick={() => setTab("ledger")}>{tt("كشف الحساب")}</button>
          <button className={tab === "items" ? "on" : ""} onClick={() => setTab("items")}>{tt("الطرود في الرحلات")}</button>
        </div>
      </div>
      {tab === "ledger" ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>{tt("التاريخ")}</th><th>{tt("النوع")}</th><th>{tt("البيان")}</th><th>{tt("الكمية")}</th><th>{tt("رقم الوصل")}</th><th className="num">{tt("المبلغ")}</th><th className="num">{tt("الرصيد")}</th><th className="stamp-col no-print" aria-label={tt("الإنشاء والتعديل")} />{canDel && <th className="no-print" />}</tr></thead>
            <tbody>
              <tr><td colSpan={5}><b>{tt("رصيد 2025")}</b></td><td className="num">{money(c.opening_balance)}</td><td className="num">{money(run)}</td><td className="no-print" />{canDel && <td className="no-print" />}</tr>
              {led.map((l: any) => {
                run += Number(l.amount);
                return (
                  <tr key={l.id}>
                    <td className="ltr">{dmy(l.entry_date)}</td>
                    <td><Badge tone={l.amount < 0 ? "ok" : "warn"}>{KINDS[l.kind] ?? l.kind}</Badge></td>
                    <td>{l.description}</td><td>{l.qty_text}</td><td className="ltr">{l.ref}</td>
                    <td className={`num ${l.amount < 0 ? "pos" : ""}`}>{money(l.amount)}</td>
                    <td className="num"><b>{money(run)}</b></td>
                    <td className="stamp-col no-print"><StampIcon table="client_ledger" id={l.id} row={l} title={l.description || KINDS[l.kind]} /></td>
                    {canDel && <td className="no-print">
                      <button className="icon-btn" title={tt("حذف")} aria-label={tt("حذف العملية")} onClick={async () => {
                        if (!confirm(tt("حذف هذه العملية؟ تُحذف معها حركة الصندوق المرتبطة بها إن وُجدت."))) return;
                        if (await attempt(async () => must(await sb.from("client_ledger").delete().eq("id", l.id)), tt("تم الحذف ✓"))) reload();
                      }}><Icon name="x" size="sm" /></button></td>}
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td colSpan={6}>{tt("الرصيد النهائي")}</td><td className="num">{money(run)}</td><td className="no-print" />{canDel && <td className="no-print" />}</tr></tfoot>
          </table>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>{tt("الرحلة")}</th><th>{tt("التاريخ")}</th><th>{tt("العدد")}</th><th>{tt("التفاصيل")}</th><th className="num">{tt("المبلغ")}</th><th>{tt("الدفع")}</th><th>{tt("سُلِّم")}</th><th className="stamp-col no-print" aria-label={tt("الإنشاء والتعديل")} /></tr></thead>
            <tbody>
              {items.map((i: any) => (
                <tr key={i.id} className="click" onClick={() => nav(`/manifests/${i.manifest_id}`)}>
                  <td className="ltr">{i.manifests?.number}/{i.line_no}</td><td className="ltr">{dmy(i.manifests?.manifest_date)}</td>
                  <td>{i.qty_text}</td><td>{i.details}</td><td className="num">{money(i.amount)}</td>
                  <td><Badge tone={PAY_MODES[i.pay_mode]?.tone}>{PAY_MODES[i.pay_mode]?.label}</Badge></td>
                  <td>{i.delivered ? "✓" : "—"}</td>
                  <td className="stamp-col no-print" onClick={(ev) => ev.stopPropagation()}><StampIcon table="manifest_items" id={i.id} row={i} title={tf("طرد {0}", i.details ?? "")} /></td>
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
  const { profile, can } = useAuth();
  const [f, setF] = useState({ date: today(), amount: "", desc: kind === "payment" ? tt("دفعة") : "", ref: "", qty: "", box: profile?.depot_id ?? 1, toBox: true });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const a = num(f.amount);
      if (!a) throw new Error(tt("المبلغ مطلوب"));
      must(await sb.rpc("client_entry", {
        p_client: clientId, p_kind: kind, p_date: f.date, p_amount: Math.abs(a), p_desc: f.desc, p_ref: f.ref, p_qty: f.qty,
        p_box: kind === "payment" && f.toBox ? Number(f.box) : null,
      }));
      toast(tt("تم التسجيل ✓")); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={kind === "payment" ? tt("تسجيل دفعة") : tt("قيد على الزبون")} onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label={tt("التاريخ")}><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={tt("المبلغ")}><input className="num" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus /></Field>
        <Field label={tt("البيان")}><input value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} /></Field>
        <Field label={tt("رقم الوصل")}><input className="num" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>
        {kind === "charge" && <Field label={tt("الكمية")}><input value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>}
        {kind === "payment" && (<>
          <Field label={tt("يُضاف إلى الصندوق")}>
            <select value={f.toBox ? "1" : "0"} onChange={(e) => setF({ ...f, toBox: e.target.value === "1" })}>
              <option value="1">{tt("نعم")}</option><option value="0">{tt("لا (تسوية دون نقد)")}</option>
            </select>
          </Field>
          {f.toBox && <Field label={tt("الصندوق")}>
            <select value={f.box} onChange={(e) => setF({ ...f, box: Number(e.target.value) })} disabled={!can("cash.all_boxes") && !!profile?.depot_id}>
              <option value={1}>{tt("صندوق القرارة")}</option><option value={2}>{tt("صندوق الجزائر")}</option><option value={3}>{tt("الصندوق العام")}</option>
            </select>
          </Field>}
        </>)}
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn onClick={save}>{tt("حفظ")}</Btn></div>
    </Modal>
  );
}

function MergeForm({ client, onClose, onDone }: { client: any; onClose: () => void; onDone: (to: string) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  async function search(v: string) {
    setQ(v);
    const my = ++seq.current;
    if (v.length < 2) return setList([]);
    const r = await sb.from("clients").select("id,name,phone").ilike("norm_name", `%${norm(v)}%`).neq("id", client.id).limit(20);
    if (my !== seq.current) return;           // a newer search is running
    if (r.error) return setErr(r.error.message);
    setList(r.data ?? []);
  }
  async function doMerge(to: any) {
    if (!confirm(tf("ستُنقل جميع طرود وحسابات «{0}» إلى «{1}» ثم يُحذف «{2}». هل تريد المتابعة؟", client.name, to.name, client.name))) return;
    try {
      must(await sb.rpc("merge_clients", { p_from: client.id, p_to: to.id }));
      toast(tt("تم الدمج ✓")); onDone(to.id);
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={tf("دمج «{0}» مع…", client.name)} onClose={onClose}>
      <p className="muted small">{tt("يُستخدم عندما يُكتب اسم الزبون نفسه بأكثر من طريقة (مثلًا: ويرو محمد / ويروا محمد).")}</p>
      <ErrorBox msg={err} />
      <input placeholder={tt("اكتب حرفين أو أكثر من اسم الزبون الصحيح…")} value={q} onChange={(e) => search(e.target.value)} autoFocus />
      {list.length > 0 && <div className="ac-inline">
        {list.map((c) => (
          <button type="button" key={c.id} className="ac-item" onClick={() => doMerge(c)}>
            <span className="ac-av">{c.name.trim().slice(0, 1)}</span>
            <span className="ac-main"><b>{c.name}</b>{c.phone && <small className="ltr">{phone(c.phone)}</small>}</span>
            <span className="ac-tag"><Icon name="merge" size="sm" /> {tt("دمج")}</span>
          </button>))}
      </div>}
      {q.length >= 2 && list.length === 0 && <Empty icon="search">{tt("لا يوجد زبون بهذا الاسم.")}</Empty>}
    </Modal>
  );
}
