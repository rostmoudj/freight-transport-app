import { Icon } from "../lib/icons";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DEPOTS, dmy, money, monthRange, thisMonth } from "../lib/fmt";
import { fetchAll, sb } from "../lib/supabase";
import { StampIcon } from "../lib/stamp";
import { Badge, Empty, ErrorBox, Loading, Page, toast, useAsync, useSaved } from "../lib/ui";
import { tf, tt } from "../lib/i18n";

const STATUS: Record<string, [string, string]> = {
  open: [tt("قيد التحضير"), "info"], loaded: [tt("محمَّلة"), "warn"], arrived: [tt("وصلت"), "ok"], closed: [tt("مغلقة"), "muted"],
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
    if (r.data) nav(`/manifests/${r.data.manifest_id}`); else toast(tt("لا يوجد طرد بهذا الرمز"), "bad");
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
    <Page title={tt("الرحلات")} actions={can("manifests.create") && <Link className="btn" to="/manifests/new"><Icon name="plus" size="sm" /> {tt("رحلة جديدة")}</Link>}>
      <div className="toolbar">
        <div className="seg">
          {([["all", tt("الكل")], ["1", tt("من القرارة إلى الجزائر")], ["2", tt("من الجزائر إلى القرارة")]] as const).map(([k, l]) => (
            <button key={k} className={dir === k ? "on" : ""} onClick={() => setDir(k)}>{l}</button>
          ))}
        </div>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ maxWidth: 180 }} />
        <button className="btn sm ghost" onClick={() => setMonth("")}>{tt("كل الأشهر")}</button>
        <input placeholder={tt("بحث: رقم الرحلة، الشاحنة، السائق، أو رمز الطرد ثم Enter…")} value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") findParcel(q); }} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>{tt("لا توجد رحلات.")}</Empty> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>{tt("رقم الرحلة")}</th><th>{tt("التاريخ")}</th><th>{tt("الاتجاه")}</th><th>{tt("الشاحنة")}</th><th>{tt("الزبائن")}</th><th>{tt("التوزيع")}</th>
                <th className="num">{tt("المجموع")}</th><th className="num">{tt("مدفوع عند الإرسال")}</th><th className="num">{tt("يُدفع عند الوصول")}</th>
                <th className="num">{tt("ديون")}</th><th>{tt("الحالة")}</th><th className="stamp-col no-print" aria-label={tt("الإنشاء والتعديل")} /></tr>
            </thead>
            <tbody>
              {rows.map((m: any) => (
                <tr key={m.id} className="click" onClick={() => nav(`/manifests/${m.id}`)}>
                  <td><b className="ltr">{m.number}</b>{m.kind !== "regular" && <> <Badge tone="muted">{m.kind === "course" ? tt("رحلة خاصة") : tt("نقل عمومي")}</Badge></>}</td>
                  <td className="ltr">{dmy(m.manifest_date)}</td>
                  <td>{tf("من {0} إلى {1}", DEPOTS[m.from_depot], DEPOTS[m.to_depot])}</td>
                  <td>{m.vehicle ?? "—"}</td>
                  <td className="num">{m.lines}</td>
                  <td>{Number(m.not_delivered) === 0 ? <Badge tone="ok">{tt("وُزِّعت كلها")}</Badge> : <Badge tone="warn">{tf("باقي {0}", m.not_delivered)}</Badge>}</td>
                  <td className="num"><b>{money(m.total)}</b></td>
                  <td className="num">{money(m.paid_origin)}</td>
                  <td className="num">{money(m.to_collect_dest)}</td>
                  <td className={`num ${Number(m.unpaid) > 0 ? "neg" : ""}`}>{money(m.unpaid)}</td>
                  <td><Badge tone={STATUS[m.status]?.[1]}>{STATUS[m.status]?.[0]}</Badge></td>
                  <td className="stamp-col no-print" onClick={(ev) => ev.stopPropagation()}><StampIcon table="manifests" id={m.id} title={tf("الرحلة {0}", m.number)} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={6}>{tf("عدد الرحلات: {0}", rows.length)}</td><td className="num">{money(sum)}</td><td colSpan={5} /></tr></tfoot>
          </table>
        </div>
      )}
    </Page>
  );
}
