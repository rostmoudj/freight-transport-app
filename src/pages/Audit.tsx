import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../lib/icons";
import { OPS, TABLES, diffOf, summaryOf, useNames, when, who } from "../lib/stamp";
import { sb } from "../lib/supabase";
import { Empty, ErrorBox, Loading, Page, useAsync } from "../lib/ui";

const PAGE = 100;
/** where a record can be opened in the app */
function linkOf(a: any): string | null {
  const d = a.new_data ?? a.old_data ?? {};
  if (a.op === "DELETE") return null;
  switch (a.table_name) {
    case "manifests": return `/manifests/${a.row_id}`;
    case "manifest_items": return d.manifest_id ? `/manifests/${d.manifest_id}` : null;
    case "clients": return `/clients/${a.row_id}`;
    case "client_ledger": return d.client_id ? `/clients/${d.client_id}` : null;
    case "cash_movements": case "cash_counts": return d.box_id ? `/cash?box=${d.box_id}` : "/cash";
    case "box_transfers": return "/cash";
    case "money_transfers": return "/transfers";
    case "trips": case "trip_expenses": return "/trips";
    case "employees": case "employee_ledger": return "/employees";
    default: return null;
  }
}

/** «سجل العمليات»: everything everyone did, newest first */
export default function Audit() {
  const names = useNames();
  const [user, setUser] = useState("");
  const [table, setTable] = useState("");
  const [op, setOp] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [pages, setPages] = useState(1);
  const [open, setOpen] = useState<number | null>(null);

  const { data, loading, error } = useAsync(async () => {
    let b = sb.from("audit_log").select("*").order("at", { ascending: false }).order("id", { ascending: false }).limit(PAGE * pages);
    if (user === "__none") b = b.is("user_id", null); else if (user) b = b.eq("user_id", user);
    if (table) b = b.eq("table_name", table);
    if (op) b = b.eq("op", op);
    if (from) b = b.gte("at", `${from}T00:00:00+01:00`);
    if (to) b = b.lte("at", `${to}T23:59:59+01:00`);
    const r = await b;
    if (r.error) throw new Error(r.error.message);
    return r.data as any[];
  }, [user, table, op, from, to, pages]);

  const rows = useMemo(() => {
    const n = q.trim();
    return (data ?? []).filter((a) => !n || JSON.stringify(a.new_data ?? a.old_data ?? {}).includes(n));
  }, [data, q]);
  const people = [...names.entries()];

  return (
    <Page title="سجل العمليات">
      <p className="muted small" style={{ marginTop: -6 }}>كل إضافة وتعديل وحذف في البرنامج: من قام به، ومتى، وما الذي تغيّر. لا يمكن تعديل هذا السجل.</p>
      <div className="toolbar audit-filters">
        <select value={user} onChange={(e) => { setUser(e.target.value); setPages(1); }} aria-label="المستخدم">
          <option value="">كل المستخدمين</option>
          {people.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          <option value="__none">النظام / الاستيراد</option>
        </select>
        <select value={table} onChange={(e) => { setTable(e.target.value); setPages(1); }} aria-label="نوع البيانات">
          <option value="">كل البيانات</option>
          {Object.entries(TABLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={op} onChange={(e) => { setOp(e.target.value); setPages(1); }} aria-label="العملية">
          <option value="">كل العمليات</option>
          {Object.entries(OPS).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}
        </select>
        <label className="check">من <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPages(1); }} /></label>
        <label className="check">إلى <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPages(1); }} /></label>
        <input placeholder="بحث في المحتوى: اسم، مبلغ، رقم…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorBox msg={error} />
      {loading && !data ? <Loading /> : rows.length === 0 ? <Empty icon="list">لا توجد عمليات بهذه الشروط.</Empty> : (<>
        <div className="audit-list">
          {rows.map((a) => {
            const d = a.op === "UPDATE" ? diffOf(a.old_data, a.new_data) : [];
            const link = linkOf(a);
            return (
              <div key={a.id} className={`audit-item ${open === a.id ? "open" : ""}`}>
                <button type="button" className="audit-row" onClick={() => setOpen(open === a.id ? null : a.id)}>
                  <span className={`tag ${OPS[a.op]?.c}`}>{OPS[a.op]?.t ?? a.op}</span>
                  <span className="audit-what"><b>{TABLES[a.table_name] ?? a.table_name}</b> <span className="muted">{summaryOf(a.new_data ?? a.old_data)}</span>
                    {a.op === "UPDATE" && d.length > 0 && <small className="audit-fields">{d.map((x) => x.label).join("، ")}</small>}</span>
                  <span className="audit-who"><Icon name="users" size="sm" /> {who(names, a.user_id, "النظام / الاستيراد")}</span>
                  <span className="audit-when ltr">{when(a.at)}</span>
                </button>
                {open === a.id && <div className="audit-detail">
                  {a.op === "UPDATE" ? (d.length ? <table className="hist-diff"><tbody>{d.map((x) => (
                    <tr key={x.k}><th>{x.label}</th><td className="from">{x.from}</td><td className="arrow">←</td><td className="to">{x.to}</td></tr>))}</tbody></table>
                    : <span className="muted small">لا تغيير في البيانات الظاهرة.</span>)
                    : <span className="small">{a.op === "DELETE" ? "حُذف: " : "أُضيف: "}{summaryOf(a.new_data ?? a.old_data) || "—"}</span>}
                  {link && <Link className="btn sm ghost" to={link}><Icon name="chevron" size="sm" /> فتح</Link>}
                </div>}
              </div>);
          })}
        </div>
        {(data ?? []).length >= PAGE * pages && <div className="row" style={{ justifyContent: "center", marginTop: 12 }}>
          <button className="btn ghost" onClick={() => setPages(pages + 1)} disabled={loading}>عرض المزيد</button></div>}
      </>)}
    </Page>
  );
}
