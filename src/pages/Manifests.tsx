import { Icon } from "../lib/icons";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { dmy, money, monthRange, route, thisMonth } from "../lib/fmt";
import { fetchAll, sb } from "../lib/supabase";
import { Badge, Empty, ErrorBox, Loading, Page, useAsync } from "../lib/ui";

const STATUS: Record<string, [string, string]> = {
  open: ["مفتوحة", "info"], loaded: ["محملة", "warn"], arrived: ["وصلت", "ok"], closed: ["مغلقة", "muted"],
};

export default function Manifests() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [dir, setDir] = useState<"all" | "1" | "2">("all");
  const [month, setMonth] = useState(thisMonth());
  const [q, setQ] = useState("");

  const { data, loading, error } = useAsync(async () => {
    return fetchAll(() => {
      let qb = sb.from("v_manifest_totals").select("*").order("manifest_date", { ascending: false }).order("number", { ascending: false }).order("id");
      if (month) { const [a, b] = monthRange(month); qb = qb.gte("manifest_date", a).lt("manifest_date", b); }
      if (dir !== "all") qb = qb.eq("from_depot", Number(dir));
      return qb;
    });
  }, [dir, month]);

  const rows = (data ?? []).filter((m: any) => !q || String(m.number).includes(q) || (m.vehicle ?? "").includes(q) || (m.driver ?? "").includes(q));
  const sum = rows.reduce((s: number, m: any) => s + Number(m.total), 0);

  return (
    <Page title="القوائم" actions={can("manifests.create") && <Link className="btn" to="/manifests/new"><Icon name="plus" size="sm" /> قائمة جديدة</Link>}>
      <div className="toolbar">
        <div className="seg">
          {([["all", "الكل"], ["1", "القرارة ← الجزائر"], ["2", "الجزائر ← القرارة"]] as const).map(([k, l]) => (
            <button key={k} className={dir === k ? "on" : ""} onClick={() => setDir(k)}>{l}</button>
          ))}
        </div>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ maxWidth: 180 }} />
        <button className="btn sm ghost" onClick={() => setMonth("")}>كل الأشهر</button>
        <input placeholder="بحث: رقم القائمة، الشاحنة، السائق…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>لا توجد قوائم.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>رقم</th><th>التاريخ</th><th>الاتجاه</th><th>الشاحنة</th><th>الطرود</th>
                <th className="num">المجموع</th><th className="num">مدفوع</th><th className="num">عند الوصول</th>
                <th className="num">دين</th><th>الحالة</th></tr>
            </thead>
            <tbody>
              {rows.map((m: any) => (
                <tr key={m.id} className="click" onClick={() => nav(`/manifests/${m.id}`)}>
                  <td><b className="ltr">{m.number}</b>{m.kind !== "regular" && <> <Badge tone="muted">{m.kind === "course" ? "رحلة خاصة" : "نقل عمومي"}</Badge></>}</td>
                  <td className="ltr">{dmy(m.manifest_date)}</td>
                  <td>{route(m.from_depot, m.to_depot)}</td>
                  <td>{m.vehicle ?? "—"}</td>
                  <td className="num">{m.lines}</td>
                  <td className="num"><b>{money(m.total)}</b></td>
                  <td className="num">{money(m.paid_origin)}</td>
                  <td className="num">{money(m.to_collect_dest)}</td>
                  <td className={`num ${Number(m.unpaid) > 0 ? "neg" : ""}`}>{money(m.unpaid)}</td>
                  <td><Badge tone={STATUS[m.status]?.[1]}>{STATUS[m.status]?.[0]}</Badge></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={5}>{rows.length} قائمة</td><td className="num">{money(sum)}</td><td colSpan={4} /></tr></tfoot>
          </table>
        </div>
      )}
    </Page>
  );
}
