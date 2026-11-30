import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DEPOTS, dmy, money, today } from "../lib/fmt";
import { Icon } from "../lib/icons";
import { fetchAll, sb } from "../lib/supabase";
import { Card, ErrorBox, Loading, Page, Stat, useAsync } from "../lib/ui";
import { tf, tt } from "../lib/i18n";

const BOX = ["", tt("صندوق القرارة"), tt("صندوق الجزائر"), tt("الصندوق العام")];

/** «ملخص اليوم»: one page at the end of the day — money in and out per box, trips, parcels handed over, parcels still waiting */
export default function Today() {
  const { can, profile } = useAuth();
  const [day, setDay] = useState(today());
  const myDepot = profile?.depot_id ?? null;
  const { data, loading, error } = useAsync(async () => {
    const next = new Date(new Date(day).getTime() + 86400000).toISOString().slice(0, 10);
    const since = new Date(new Date(day).getTime() - 90 * 86400000).toISOString().slice(0, 10);
    const [cash, trips, handed, waiting] = await Promise.all([
      can("cash.view") ? fetchAll(() => sb.from("cash_movements").select("box_id,direction,amount,ref_table,description").eq("move_date", day).order("id")) : Promise.resolve([]),
      can("manifests.view") ? fetchAll(() => sb.from("v_manifest_totals").select("id,number,from_depot,to_depot,lines,total,paid_origin,unpaid,not_delivered").eq("manifest_date", day).order("number")) : Promise.resolve([]),
      can("manifests.view") ? fetchAll(() => sb.from("manifest_items").select("id,client_name,details,qty_text,amount,manifest_id").gte("delivered_at", day).lt("delivered_at", next).order("id")) : Promise.resolve([]),
      can("manifests.view") ? (async () => {
        let q = sb.from("manifest_items").select("id,client_name,details,qty_text,amount,paid_amount,pay_mode,client_id,arrived_at,manifest_id,manifests!inner(number,manifest_date,to_depot,status)")
          .eq("delivered", false).gte("manifests.manifest_date", since).lte("manifests.manifest_date", day).in("manifests.status", ["arrived", "closed"]);
        if (myDepot && !can("cash.all_boxes")) q = q.eq("manifests.to_depot", myDepot);
        const r = await q.limit(1000);
        if (r.error) throw new Error(r.error.message);
        return r.data ?? [];
      })() : Promise.resolve([]),
    ]);
    const boxes = [1, 2, 3].map((b) => {
      const rows = (cash as any[]).filter((x) => x.box_id === b);
      const inn = rows.filter((x) => x.direction === "in").reduce((s, x) => s + Number(x.amount), 0);
      const out = rows.filter((x) => x.direction === "out").reduce((s, x) => s + Number(x.amount), 0);
      const collected = rows.filter((x) => x.direction === "in" && x.ref_table === "manifest_items" && String(x.description ?? "").startsWith("تحصيل")).reduce((s, x) => s + Number(x.amount), 0);
      return { b, inn, out, collected, n: rows.length };
    }).filter((x) => x.n > 0);
    return { boxes, trips: trips as any[], handed: handed as any[], waiting: waiting as any[] };
  }, [day]);

  const old = (d: string) => Math.floor((new Date(day).getTime() - new Date(d).getTime()) / 86400000);
  return (
    <Page title={tt("ملخص اليوم")} actions={<>
      <input type="date" value={day} onChange={(e) => setDay(e.target.value || today())} style={{ maxWidth: 170 }} aria-label={tt("اليوم")} />
      <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size="sm" /> {tt("طباعة")}</button>
    </>}>
      <div className="print-only"><h2 style={{ margin: 0 }}>{tt("ملخص يوم")} <span className="ltr">{dmy(day)}</span> — Trans Speed</h2></div>
      <ErrorBox msg={error} />
      {loading || !data ? <Loading /> : (<>
        <div className="grid c4">
          <Stat label={tt("رحلات اليوم")} value={data.trips.length} icon="truck" tone="info" sub={data.trips.length ? tf("{0} طرد", data.trips.reduce((s, t) => s + Number(t.lines), 0)) : undefined} />
          <Stat label={tt("مجموع رحلات اليوم")} value={money(data.trips.reduce((s, t) => s + Number(t.total), 0))} icon="banknote" />
          <Stat label={tt("طرود سُلِّمت اليوم")} value={data.handed.length} icon="hand" tone="ok" />
          <Stat label={tt("طرود تنتظر أصحابها")} value={data.waiting.length} icon="clock" tone={data.waiting.length ? "warn" : "ok"} sub={tt("وصلت ولم تُسلَّم بعد")} />
        </div>

        {data.boxes.length > 0 && <Card title={tt("الصناديق اليوم")}>
          <div className="table-wrap"><table>
            <thead><tr><th>{tt("الصندوق")}</th><th className="num">{tt("الداخل")}</th><th className="num">{tt("منه تحصيل طرود")}</th><th className="num">{tt("الخارج")}</th><th className="num">{tt("الصافي")}</th></tr></thead>
            <tbody>{data.boxes.map((x) => <tr key={x.b}><td><Link to={`/cash?box=${x.b}`}>{BOX[x.b]}</Link></td><td className="num">{money(x.inn)}</td><td className="num">{money(x.collected)}</td>
              <td className="num">{money(x.out)}</td><td className="num"><b>{money(x.inn - x.out)}</b></td></tr>)}</tbody>
          </table></div>
        </Card>}

        {data.trips.length > 0 && <Card title={tt("رحلات اليوم")}>
          <div className="table-wrap"><table>
            <thead><tr><th>{tt("الرحلة")}</th><th>{tt("الاتجاه")}</th><th className="num">{tt("الطرود")}</th><th className="num">{tt("المجموع")}</th><th className="num">{tt("مدفوع عند الإرسال")}</th><th className="num">{tt("لم يُوزَّع")}</th></tr></thead>
            <tbody>{data.trips.map((t) => <tr key={t.id}><td><Link to={`/manifests/${t.id}`} className="ltr">{t.number}</Link></td><td>{tf("من {0} إلى {1}", DEPOTS[t.from_depot], DEPOTS[t.to_depot])}</td>
              <td className="num">{t.lines}</td><td className="num">{money(t.total)}</td><td className="num">{money(t.paid_origin)}</td><td className="num">{t.not_delivered}</td></tr>)}</tbody>
          </table></div>
        </Card>}

        <Card title={tf("طرود تنتظر أصحابها ({0})", data.waiting.length)} extra={<Link className="btn sm ghost no-print" to="/deliver"><Icon name="hand" size="sm" /> {tt("التسليم")}</Link>}>
          {data.waiting.length === 0 ? <p className="muted">{tt("لا توجد طرود واصلة تنتظر التسليم.")}</p> : (
            <div className="table-wrap"><table>
              <thead><tr><th>{tt("الزبون")}</th><th>{tt("السلعة")}</th><th>{tt("الرحلة")}</th><th className="num">{tt("ينتظر منذ")}</th><th className="num">{tt("المبلغ")}</th><th className="no-print" /></tr></thead>
              <tbody>{[...data.waiting].sort((a, b) => (a.manifests.manifest_date < b.manifests.manifest_date ? -1 : 1)).map((x) => {
                const d = old(x.manifests.manifest_date);
                return <tr key={x.id} className={d >= 7 ? "late" : ""}><td><b>{x.client_name}</b></td><td>{[x.qty_text, x.details].filter(Boolean).join(" · ")}</td>
                  <td><Link to={`/manifests/${x.manifest_id}`} className="ltr">{x.manifests.number}</Link></td>
                  <td className="num">{tf("{0} يوم", d)}</td><td className="num">{Number(x.amount) ? money(x.amount) : "—"}</td>
                  <td className="no-print">{x.client_id && <Link className="btn sm ghost" to={`/deliver?client=${x.client_id}`}>{tt("تسليم")}</Link>}</td></tr>;
              })}</tbody>
            </table></div>)}
        </Card>
      </>)}
    </Page>
  );
}
