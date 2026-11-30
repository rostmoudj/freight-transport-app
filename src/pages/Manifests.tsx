import { Icon } from "../lib/icons";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DEPOTS, dmy, money, monthRange, thisMonth } from "../lib/fmt";
import { fetchAll, sb } from "../lib/supabase";
import { StampIcon } from "../lib/stamp";
import { Badge, Empty, ErrorBox, Loading, Page, toast, useAsync, useSaved } from "../lib/ui";

const STATUS: Record<string, [string, string]> = {
  open: ["قيد التحضير", "info"], loaded: ["محمَّلة", "warn"], arrived: ["وصلت", "ok"], closed: ["مغلقة", "muted"],
};

export default function Manifests() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [dir, setDir] = useSaved<"all" | "1" | "2">("man-dir", "all");
  const [month, setMonth] = useSaved("man-month", thisMonth());
  const [q, setQ] = useSaved("man-q", "");
  /** a parcel code (from a receipt) opens its trip directly */
  async function findParcel(v: string) {
    const code = v.trim().toUpperCase();
    if (!/^\d+-\d{2}-[A-Z0-9]{4}$/.test(code)) return;
    const r = await sb.from("manifest_items").select("manifest_id").eq("code", code).maybeSingle();
    if (r.data) nav(`/manifests/${r.data.manifest_id}`); else toast("لا يوجد طرد بهذا الرمز", "bad");
  }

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
    <Page title="الرحلات" actions={can("manifests.create") && <Link className="btn" to="/manifests/new"><Icon name="plus" size="sm" /> رحلة جديدة</Link>}>
      <div className="toolbar">
        <div className="seg">
          {([["all", "الكل"], ["1", "من القرارة إلى الجزائر"], ["2", "من الجزائر إلى القرارة"]] as const).map(([k, l]) => (
            <button key={k} className={dir === k ? "on" : ""} onClick={() => setDir(k)}>{l}</button>
          ))}
        </div>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ maxWidth: 180 }} />
        <button className="btn sm ghost" onClick={() => setMonth("")}>كل الأشهر</button>
        <input placeholder="بحث: رقم الرحلة، الشاحنة، السائق، أو رمز الطرد ثم Enter…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") findParcel(q); }} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>لا توجد رحلات.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>رقم الرحلة</th><th>التاريخ</th><th>الاتجاه</th><th>الشاحنة</th><th>الزبائن</th><th>التوزيع</th>
                <th className="num">المجموع</th><th className="num">مدفوع عند الإرسال</th><th className="num">يُدفع عند الوصول</th>
                <th className="num">ديون</th><th>الحالة</th><th className="stamp-col no-print" aria-label="الإنشاء والتعديل" /></tr>
            </thead>
            <tbody>
              {rows.map((m: any) => (
                <tr key={m.id} className="click" onClick={() => nav(`/manifests/${m.id}`)}>
                  <td><b className="ltr">{m.number}</b>{m.kind !== "regular" && <> <Badge tone="muted">{m.kind === "course" ? "رحلة خاصة" : "نقل عمومي"}</Badge></>}</td>
                  <td className="ltr">{dmy(m.manifest_date)}</td>
                  <td>من {DEPOTS[m.from_depot]} إلى {DEPOTS[m.to_depot]}</td>
                  <td>{m.vehicle ?? "—"}</td>
                  <td className="num">{m.lines}</td>
                  <td>{Number(m.not_delivered) === 0 ? <Badge tone="ok">وُزِّعت كلها</Badge> : <Badge tone="warn">باقي {m.not_delivered}</Badge>}</td>
                  <td className="num"><b>{money(m.total)}</b></td>
                  <td className="num">{money(m.paid_origin)}</td>
                  <td className="num">{money(m.to_collect_dest)}</td>
                  <td className={`num ${Number(m.unpaid) > 0 ? "neg" : ""}`}>{money(m.unpaid)}</td>
                  <td><Badge tone={STATUS[m.status]?.[1]}>{STATUS[m.status]?.[0]}</Badge></td>
                  <td className="stamp-col no-print" onClick={(ev) => ev.stopPropagation()}><StampIcon table="manifests" id={m.id} title={`الرحلة ${m.number}`} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={6}>عدد الرحلات: {rows.length}</td><td className="num">{money(sum)}</td><td colSpan={5} /></tr></tfoot>
          </table>
        </div>
      )}
    </Page>
  );
}
