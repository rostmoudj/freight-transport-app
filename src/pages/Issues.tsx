import { useState } from "react";
import { fetchAll, must, sb } from "../lib/supabase";
import { Badge, Empty, ErrorBox, Loading, Page, useAsync } from "../lib/ui";

const ST: Record<string, [string, string]> = { open: ["مفتوحة", "warn"], fixed: ["صُححت", "ok"], ignored: ["تجاهل", "muted"] };

export default function Issues() {
  const [cat, setCat] = useState("");
  const [st, setSt] = useState("open");
  const { data, loading, error, reload } = useAsync(async () => fetchAll(() => sb.from("import_issues").select("*").order("category").order("source").order("id")), []);
  const rows = (data ?? []).filter((r: any) => (!cat || r.category === cat) && (!st || r.status === st));
  const cats: string[] = Array.from(new Set((data ?? []).map((r: any) => String(r.category))));
  async function mark(id: string, status: string) { must(await sb.from("import_issues").update({ status }).eq("id", id)); reload(); }
  return (
    <Page title="ملاحظات الاستيراد">
      <p className="muted">هذه الأخطاء والملاحظات لقيناها في ملفات Excel. البيانات دخلت كيما راهي، ما تبدل والو. صحح في البرنامج إذا لازم، ومن بعد علّم «صُححت».</p>
      <div className="toolbar">
        <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ maxWidth: 280 }}>
          <option value="">كل الأنواع ({(data ?? []).length})</option>
          {cats.map((c) => <option key={c} value={c}>{c} ({(data ?? []).filter((r: any) => r.category === c).length})</option>)}
        </select>
        <div className="seg">{[["open", "مفتوحة"], ["fixed", "صُححت"], ["ignored", "تجاهل"], ["", "الكل"]].map(([k, l]) =>
          <button key={k} className={st === k ? "on" : ""} onClick={() => setSt(k)}>{l}</button>)}</div>
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>ما كاين حتى ملاحظة.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>النوع</th><th>الملف / الورقة</th><th>المرجع</th><th>الملاحظة</th><th>الحالة</th><th /></tr></thead>
          <tbody>{rows.map((r: any) => (
            <tr key={r.id}><td><b>{r.category}</b></td><td className="small">{r.source}</td><td className="ltr">{r.ref}</td><td>{r.message}</td>
              <td><Badge tone={ST[r.status][1]}>{ST[r.status][0]}</Badge></td>
              <td className="row">{r.status !== "fixed" && <button className="btn sm green" onClick={() => mark(r.id, "fixed")}>صُححت</button>}
                {r.status === "open" && <button className="btn sm ghost" onClick={() => mark(r.id, "ignored")}>تجاهل</button>}
                {r.status !== "open" && <button className="btn sm ghost" onClick={() => mark(r.id, "open")}>إرجاع</button>}</td></tr>))}
          </tbody>
        </table></div>
      )}
    </Page>
  );
}
