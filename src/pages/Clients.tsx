import { Icon } from "../lib/icons";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { dmy, money, norm, num, phone, phoneField, phoneIn } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { StampIcon } from "../lib/stamp";
import { Badge, Btn, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync, useSaved } from "../lib/ui";

export default function Clients() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { can } = useAuth();
  const accountOnly = sp.get("account") === "1";
  const [q, setQ] = useSaved("cl-q", "");
  const [adding, setAdding] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    return fetchAll(() => {
      let qb = sb.from("v_client_balances").select("*");
      if (accountOnly) qb = qb.eq("has_account", true).order("balance", { ascending: false });
      else qb = qb.order("name");
      return qb.order("id");
    });
  }, [accountOnly]);

  const nq = norm(q);
  const rows = (data ?? []).filter((c: any) => !q || norm(c.name).includes(nq) || (c.phone ?? "").includes(q.replace(/\s/g, "")));
  const owed = rows.filter((c: any) => c.balance > 0).reduce((s: number, c: any) => s + Number(c.balance), 0);
  const credit = rows.filter((c: any) => c.balance < 0).reduce((s: number, c: any) => s + Number(c.balance), 0);

  return (
    <Page title="الزبائن" actions={can("clients.edit") && <button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size="sm" /> زبون</button>}>
      <div className="toolbar">
        <div className="seg">
          <button className={accountOnly ? "on" : ""} onClick={() => setSp({ account: "1" })}>زبائن بالحساب</button>
          <button className={!accountOnly ? "on" : ""} onClick={() => setSp({})}>كل الزبائن</button>
        </div>
        <input placeholder="بحث بالاسم أو الهاتف…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {accountOnly && (
        <div className="grid c3" style={{ marginBottom: 14 }}>
          <Stat icon="clock" label="مجموع ديون الزبائن" value={money(owed)} tone="bad" />
          <Stat icon="coins" label="مجموع المستحق للزبائن" value={money(-credit)} tone="ok" />
          <Stat icon="banknote" tone="info" label="الصافي" value={money(owed + credit)} />
        </div>
      )}
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>لا يوجد زبائن.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>الاسم</th><th>الهاتف</th><th>النوع</th><th className="num">رصيد 2025</th><th className="num">الرصيد</th><th>آخر حركة</th><th className="stamp-col no-print" aria-label="الإنشاء والتعديل" /></tr></thead>
            <tbody>
              {rows.slice(0, 600).map((c: any) => (
                <tr key={c.id} className="click" onClick={() => nav(`/clients/${c.id}`)}>
                  <td><b>{c.name}</b></td>
                  <td className="ltr">{phone(c.phone) || "—"}</td>
                  <td>{c.has_account ? <Badge tone="info">بالحساب</Badge> : <Badge tone="muted">عادي</Badge>}</td>
                  <td className="num">{Number(c.opening_balance) ? money(c.opening_balance) : "—"}</td>
                  <td className={`num ${c.balance > 0 ? "neg" : c.balance < 0 ? "pos" : ""}`}><b>{money(c.balance)}</b></td>
                  <td className="ltr">{dmy(c.last_entry)}</td>
                  <td className="stamp-col no-print" onClick={(ev) => ev.stopPropagation()}><StampIcon table="clients" id={c.id} title={c.name} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 600 && <div className="empty small">يظهر 600 من {rows.length} — استخدم البحث.</div>}
        </div>
      )}
      {adding && <ClientForm onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); reload(); nav(`/clients/${id}`); }} />}
    </Page>
  );
}

export function ClientForm({ client, onClose, onSaved }: { client?: any; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState<any>(client ?? { name: "", phone: "", phone2: "", city: "", has_account: true, opening_balance: 0, notes: "" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const row = { name: f.name.trim(), phone: f.phone || null, phone2: f.phone2 || null, city: f.city || null,
        has_account: !!f.has_account, opening_balance: num(f.opening_balance), notes: f.notes || null, norm_name: norm(f.name) };
      if (!row.name) throw new Error("الاسم مطلوب");
      const r = client
        ? must(await sb.from("clients").update(row).eq("id", client.id).select("id").single())
        : must(await sb.from("clients").insert(row).select("id").single());
      toast("تم الحفظ ✓"); onSaved(r.id);
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={client ? "تعديل الزبون" : "زبون جديد"} onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label="الاسم الكامل"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="الهاتف"><input className="num" inputMode="tel" value={phoneField(f.phone)} onChange={(e) => setF({ ...f, phone: phoneIn(e.target.value) })} /></Field>
        <Field label="هاتف ثانٍ"><input className="num" inputMode="tel" value={phoneField(f.phone2)} onChange={(e) => setF({ ...f, phone2: phoneIn(e.target.value) })} /></Field>
        <Field label="المدينة"><input value={f.city ?? ""} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
        <Field label="رصيد 2025" hint="موجب = عليه، سالب = له"><input className="num" inputMode="decimal" value={f.opening_balance} onChange={(e) => setF({ ...f, opening_balance: e.target.value })} /></Field>
        <Field label="زبون بالحساب (بوصل نقل)">
          <select value={f.has_account ? "1" : "0"} onChange={(e) => setF({ ...f, has_account: e.target.value === "1" })}>
            <option value="1">نعم</option><option value="0">لا</option>
          </select>
        </Field>
        <Field label="ملاحظات"><input value={f.notes ?? ""} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn onClick={save}>حفظ</Btn></div>
    </Modal>
  );
}
