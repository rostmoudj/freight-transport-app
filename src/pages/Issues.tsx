import { useState } from "react";
import { fetchAll, must, sb } from "../lib/supabase";
import { attempt, Badge, Empty, ErrorBox, Loading, Page, useAsync } from "../lib/ui";
import { useAuth } from "../lib/auth";
import { tf, tt } from "../lib/i18n";

const ST: Record<string, [string, string]> = { open: [tt("مفتوحة"), "warn"], fixed: [tt("صُحِّحت"), "ok"], ignored: [tt("مُتجاهَلة"), "muted"] };

export default function Issues() {
  const { can } = useAuth();
  const canFix = can("issues.resolve");
  const [cat, setCat] = useState("");
  const [st, setSt] = useState("open");
  const { data, loading, error, reload } = useAsync(async () => fetchAll(() => sb.from("import_issues").select("*").order("category").order("source").order("id")), []);
  const rows = (data ?? []).filter((r: any) => (!cat || r.category === cat) && (!st || r.status === st));
  const cats: string[] = Array.from(new Set((data ?? []).map((r: any) => String(r.category))));
  async function mark(id: string, status: string) { if (await attempt(async () => must(await sb.from("import_issues").update({ status }).eq("id", id)))) reload(); }
  return (
    <Page title={tt("ملاحظات الاستيراد")}>
      <p className="muted">{tt("هذه الأخطاء والملاحظات وُجدت في ملفات Excel، واستُوردت البيانات كما هي دون أي تعديل. صحّح ما يلزم في البرنامج، ثم اضغط «صُحّحت».")}</p>
      <div className="toolbar">
        <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ maxWidth: 280 }}>
          <option value="">{tf("كل الأنواع ({0})", (data ?? []).length)}</option>
          {cats.map((c) => <option key={c} value={c}>{c} ({(data ?? []).filter((r: any) => r.category === c).length})</option>)}
        </select>
        <div className="seg">{[["open", tt("مفتوحة")], ["fixed", tt("صُحِّحت")], ["ignored", tt("مُتجاهَلة")], ["", tt("الكل")]].map(([k, l]) =>
          <button key={k} className={st === k ? "on" : ""} onClick={() => setSt(k)}>{l}</button>)}</div>
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>{tt("لا توجد ملاحظات.")}</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>{tt("النوع")}</th><th>{tt("الملف / الورقة")}</th><th>{tt("المرجع")}</th><th>{tt("الملاحظة")}</th><th>{tt("الحالة")}</th><th /></tr></thead>
          <tbody>{rows.map((r: any) => (
            <tr key={r.id}><td><b>{r.category}</b></td><td className="small">{r.source}</td><td className="ltr">{r.ref}</td><td>{r.message}</td>
              <td><Badge tone={ST[r.status][1]}>{ST[r.status][0]}</Badge></td>
              <td className="row">{canFix && <>{r.status !== "fixed" && <button className="btn sm green" onClick={() => mark(r.id, "fixed")}>{tt("صُحِّحت")}</button>}
                {r.status === "open" && <button className="btn sm ghost" onClick={() => mark(r.id, "ignored")}>{tt("تجاهل")}</button>}
                {r.status !== "open" && <button className="btn sm ghost" onClick={() => mark(r.id, "open")}>{tt("إرجاع")}</button>}</>}</td></tr>))}
          </tbody>
        </table></div>
      )}
    </Page>
  );
}
