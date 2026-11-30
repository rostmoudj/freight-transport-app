import { Icon } from "../lib/icons";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DEPOTS, PAY_MODES, dmy, money, norm, num, phone, today } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { StampIcon } from "../lib/stamp";
import { Badge, Btn, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync, useSaved } from "../lib/ui";
import { tf, tt } from "../lib/i18n";

export default function Debts() {
  const nav = useNavigate();
  const { can, settings } = useAuth();
  const canCollect = can("debts.collect");
  const [limit, setLimit] = useState(300);
  const od = Number(settings.debt_overdue_days) || 0;
  const cutoff = od > 0 ? new Date(Date.now() - od * 86400000).toISOString().slice(0, 10) : "";
  const overdue = (d: string) => !!cutoff && !!d && d < cutoff;
  const [q, setQ] = useSaved("debt-q", "");
  const [mode, setMode] = useSaved<"all" | "unpaid" | "destination">("debt-mode", "all");
  const [view, setView] = useSaved<"lines" | "clients">("debt-view", "clients");
  const [payClient, setPayClient] = useState<any>(null);
  const [paying, setPaying] = useState<any>(null);
  const { data, loading, error, reload } = useAsync(async () =>
    fetchAll(() => sb.from("v_unpaid_items").select("*").order("manifest_date", { ascending: false }).order("id")), []);

  const nq = norm(q);
  const isDebt = (r: any) => r.pay_mode === "unpaid" || r.pay_mode === "unknown";
  const rows = (data ?? []).filter((r: any) => (mode === "all" || (mode === "unpaid" ? isDebt(r) : r.pay_mode === mode)) && (!q || norm(r.client_name).includes(nq) || String(r.number).includes(q)));
  const sum = rows.reduce((s: number, r: any) => s + Number(r.remaining), 0);
  const unpaid = (data ?? []).filter(isDebt).reduce((s: number, r: any) => s + Number(r.remaining), 0);
  const dest = (data ?? []).filter((r: any) => r.pay_mode === "destination").reduce((s: number, r: any) => s + Number(r.remaining), 0);

  const groups = Object.values(rows.reduce((acc: Record<string, any>, r: any) => {
    const k = r.client_id ?? `n:${r.client_name}`;
    const g = acc[k] ??= { key: k, client_id: r.client_id, name: r.client_name, phone: r.phone, total: 0, lines: 0, trips: new Map<string, any>(), oldest: r.manifest_date };
    g.total += Number(r.remaining); g.lines += 1; if (!g.phone && r.phone) g.phone = r.phone;
    if (r.manifest_date < g.oldest) g.oldest = r.manifest_date;
    const t = g.trips.get(r.manifest_id) ?? { id: r.manifest_id, number: r.number, date: r.manifest_date, total: 0 };
    t.total += Number(r.remaining); g.trips.set(r.manifest_id, t);
    return acc;
  }, {})).sort((a: any, b: any) => b.total - a.total) as any[];

  return (
    <Page title={tt("الديون")} actions={<button className="btn ghost" onClick={() => window.print()}><Icon name="print" size="sm" /> {tt("طباعة")}</button>}>
      <div className="grid c3" style={{ marginBottom: 14 }}>
        <Stat label={tt("طرود آجلة الدفع (ديون)")} value={money(unpaid)} tone="bad" icon="clock" />
        <Stat label={tt("تُدفع عند الوصول — لم تُحصَّل")} value={money(dest)} tone="warn" icon="truck" />
        <Stat label={tt("المجموع")} value={money(unpaid + dest)} icon="banknote" />
      </div>
      <div className="toolbar">
        <div className="seg">
          <button className={view === "clients" ? "on" : ""} onClick={() => setView("clients")}>{tt("حسب الزبون")}</button>
          <button className={view === "lines" ? "on" : ""} onClick={() => setView("lines")}>{tt("حسب الطرد")}</button>
        </div>
        <div className="seg">
          {([["all", tt("الكل")], ["unpaid", tt("آجل")], ["destination", tt("عند الوصول")]] as const).map(([k, l]) =>
            <button key={k} className={mode === k ? "on" : ""} onClick={() => setMode(k)}>{l}</button>)}
        </div>
        <input placeholder={tt("بحث بالاسم أو رقم الرحلة…")} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty icon="check">{tt("لا توجد ديون.")}</Empty> : view === "clients" ? (
        <div className="table-wrap"><table>
          <thead><tr><th>{tt("الزبون")}</th><th>{tt("الهاتف")}</th><th className="num">{tt("عدد الطرود")}</th><th>{tt("الرحلات")}</th><th>{tt("أقدم دين")}</th><th className="num">{tt("مجموع الدين")}</th>{canCollect && <th className="no-print" />}</tr></thead>
          <tbody>{groups.slice(0, limit).map((g: any) => (
            <tr key={g.key} className={overdue(g.oldest) ? "late" : ""}>
              <td>{g.client_id ? <b className="click" onClick={() => nav(`/clients/${g.client_id}`)}>{g.name}</b> : <b>{g.name}</b>}</td>
              <td className="ltr">{phone(g.phone)}</td><td className="num">{g.lines}</td>
              <td className="small">{[...g.trips.values()].slice(0, 6).map((t: any) => t.number).join(tt("، "))}{g.trips.size > 6 ? "…" : ""}</td>
              <td className="ltr">{dmy(g.oldest)}</td>
              <td className="num neg"><b>{money(g.total)}</b></td>
              {canCollect && <td className="no-print">{g.client_id && <button className="btn sm green" onClick={() => setPayClient(g)}>{tt("تسديد")}</button>}</td>}
            </tr>))}</tbody>
          <tfoot><tr><td colSpan={5}>{tf("عدد الزبائن: {0}", groups.length)}</td><td className="num">{money(sum)}</td>{canCollect && <td />}</tr></tfoot>
        </table>
        {groups.length > limit && <div className="row" style={{ padding: 10, justifyContent: "center" }}>
          <button className="btn ghost" onClick={() => setLimit(limit + 500)}>{tt("عرض المزيد")}</button></div>}
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>{tt("الرحلة")}</th><th>{tt("التاريخ")}</th><th>{tt("الاتجاه")}</th><th>{tt("الاسم")}</th><th>{tt("العدد")}</th><th>{tt("التفاصيل")}</th>
              <th>{tt("النوع")}</th><th className="num">{tt("المبلغ")}</th><th className="num">{tt("المتبقي")}</th><th>{tt("الهاتف")}</th><th className="stamp-col no-print" aria-label={tt("الإنشاء والتعديل")} />{canCollect && <th className="no-print" />}</tr></thead>
            <tbody>
              {rows.slice(0, limit).map((r: any) => (
                <tr key={r.id} className={overdue(r.manifest_date) ? "late" : ""}>
                  <td className="ltr click" onClick={() => nav(`/manifests/${r.manifest_id ?? ""}`)}>{r.number}/{r.line_no}</td>
                  <td className="ltr">{dmy(r.manifest_date)}</td><td>{tf("من {0} إلى {1}", DEPOTS[r.from_depot], DEPOTS[r.to_depot])}</td>
                  <td><b>{r.client_name}</b>{r.pay_note && <div className="small muted">{r.pay_note}</div>}</td>
                  <td>{r.qty_text}</td><td>{r.details}</td>
                  <td><Badge tone={PAY_MODES[r.pay_mode]?.tone}>{PAY_MODES[r.pay_mode]?.label}</Badge></td>
                  <td className="num">{money(r.amount)}</td><td className="num neg"><b>{money(r.remaining)}</b></td>
                  <td className="ltr">{phone(r.phone)}</td>
                  <td className="stamp-col no-print"><StampIcon table="manifest_items" id={r.id} title={tf("طرد {0}", r.client_name)} /></td>
                  {canCollect && <td className="no-print"><button className="btn sm green" onClick={() => setPaying(r)}>{tt("تحصيل")}</button></td>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={8}>{tf("عدد الطرود: {0}", rows.length)}</td><td className="num">{money(sum)}</td><td colSpan={canCollect ? 3 : 2} /></tr></tfoot>
          </table>
          {rows.length > limit && <div className="row" style={{ padding: 10, justifyContent: "center" }}>
            <button className="btn ghost" onClick={() => setLimit(limit + 500)}>{tf("عرض المزيد ({0} متبقية)", rows.length - limit)}</button></div>}
        </div>
      )}
      {payClient && <ClientPayForm g={payClient} onClose={() => setPayClient(null)} onSaved={() => { setPayClient(null); reload(); }} />}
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
      if (a <= 0) throw new Error(tt("المبلغ غير صحيح"));
      if (a > Number(item.remaining) + 0.001) throw new Error(tf("المبلغ أكبر من المتبقي ({0})", money(item.remaining)));
      must(await sb.rpc("collect_item", { p_item: item.id, p_amount: a, p_box: box, p_date: date }));
      toast(tt("تم التحصيل ✓")); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={tf("تحصيل: {0}", item.client_name)} onClose={onClose}>
      <ErrorBox msg={err} />
      <p className="muted">{tt("الرحلة")} <span className="ltr">{item.number}/{item.line_no}</span> {tt("— المتبقي")} <b className="ltr">{money(item.remaining)}</b></p>
      <div className="form">
        <Field label={tt("المبلغ المحصَّل")}><input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        <Field label={tt("التاريخ")}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={tt("يُضاف إلى صندوق")}>
          <select value={box} onChange={(e) => setBox(Number(e.target.value))} disabled={!allBoxes && !!profile?.depot_id}>
            <option value={1}>{tt("صندوق القرارة")}</option><option value={2}>{tt("صندوق الجزائر")}</option><option value={3}>{tt("الصندوق العام")}</option>
          </select>
        </Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn className="btn green" onClick={save}>{tt("تأكيد التحصيل")}</Btn></div>
    </Modal>
  );
}

/** pay a client's debt: everything (oldest trips first) or one trip only */
function ClientPayForm({ g, onClose, onSaved }: { g: any; onClose: () => void; onSaved: () => void }) {
  const { profile, can } = useAuth();
  const trips = [...g.trips.values()].sort((a: any, b: any) => a.date.localeCompare(b.date));
  const [scope, setScope] = useState<string>("");
  const owed = scope ? trips.find((t: any) => t.id === scope)?.total ?? 0 : g.total;
  const [amount, setAmount] = useState(String(g.total));
  const [box, setBox] = useState<number>(profile?.depot_id ?? 3);
  const [date, setDate] = useState(today());
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const a = num(amount);
      if (a <= 0) throw new Error(tt("المبلغ غير صحيح"));
      if (a > owed + 0.001) throw new Error(tf("المبلغ أكبر من الدين ({0})", money(owed)));
      must(await sb.rpc("pay_client_debt", { p_client: g.client_id, p_amount: a, p_box: box, p_date: date, p_manifest: scope || null }));
      toast(tt("سُجِّل التسديد ✓")); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={tf("تسديد دين: {0}", g.name)} onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label={tt("يُسدَّد")}>
          <select value={scope} onChange={(e) => { setScope(e.target.value); const t = trips.find((x: any) => x.id === e.target.value); setAmount(String(t ? t.total : g.total)); }}>
            <option value="">{tf("كل الديون (الأقدم أولًا) — {0}", money(g.total))}</option>
            {trips.map((t: any) => <option key={t.id} value={t.id}>{tf("الرحلة {0} ({1}) — {2}", t.number, dmy(t.date), money(t.total))}</option>)}
          </select>
        </Field>
        <Field label={tt("المبلغ المدفوع")} hint={tt("يمكن دفع جزء من الدين")}><input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label={tt("التاريخ")}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={tt("يُضاف إلى صندوق")}>
          <select value={box} onChange={(e) => setBox(Number(e.target.value))} disabled={!can("cash.all_boxes") && !!profile?.depot_id}>
            <option value={1}>{tt("صندوق القرارة")}</option><option value={2}>{tt("صندوق الجزائر")}</option><option value={3}>{tt("الصندوق العام")}</option>
          </select>
        </Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn className="btn green" onClick={save}>{tt("تأكيد التسديد")}</Btn></div>
    </Modal>
  );
}
