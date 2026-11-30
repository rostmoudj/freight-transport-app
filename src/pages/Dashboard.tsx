import { Icon } from "../lib/icons";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DEPOTS, dmy, money, monthRange, thisMonth } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { Badge, Card, ErrorBox, Loading, Page, Stat, useAsync } from "../lib/ui";
import { tf, tt } from "../lib/i18n";

export default function Dashboard() {
  const { profile, can } = useAuth();
  const ops = can("manifests.view") || can("cash.view") || can("debts.view");
  const nav = useNavigate();
  const { data, loading, error } = useAsync(async () => {
    if (!ops) return null;
    const [m1, m2] = monthRange(thisMonth());
    const none = Promise.resolve({ data: [], error: null });
    const [boxes, total, debts, recent, monthRows, topClients] = await Promise.all([
      can("cash.view") ? sb.from("v_cash_balances").select("*").order("id") : none,
      can("cash.all_boxes") ? sb.from("v_cash_total").select("*").maybeSingle() : Promise.resolve({ data: null, error: null }),
      can("debts.view") ? fetchAll(() => sb.from("v_unpaid_items").select("id,remaining").order("id")) : Promise.resolve([]),
      can("manifests.view") ? sb.from("v_manifest_totals").select("*").order("manifest_date", { ascending: false }).limit(8) : none,
      can("manifests.view") ? fetchAll(() => sb.from("v_manifest_totals").select("id,total,from_depot").gte("manifest_date", m1).lt("manifest_date", m2).order("id")) : Promise.resolve([]),
      can("clients.view") ? sb.from("v_client_balances").select("id,name,balance").eq("has_account", true).order("balance", { ascending: false }).limit(6) : none,
    ]);
    const bx = must(boxes as any) as any[];
    const tot = (total as any);
    if (tot.error) throw new Error(tot.error.message);
    return {
      boxes: bx.filter((b: any) => can("cash.all_boxes") || b.id === profile?.depot_id),
      total: tot.data ?? null,
      debt: (debts as any[]).reduce((s: number, r: any) => s + Number(r.remaining), 0),
      debtCount: (debts as any[]).length,
      recent: must(recent as any) as any[],
      monthTotal: (monthRows as any[]).reduce((s: number, r: any) => s + Number(r.total), 0),
      monthCount: (monthRows as any[]).length,
      topClients: must(topClients as any) as any[],
    };
  }, [profile?.role]);

  if (!ops)
    return (
      <Page title={tf("مرحبًا {0}", profile?.full_name ?? "")}>
        <Card><p>{tt("من صفحة «الرحلات» يمكنك الاطلاع على رحلاتك وتسجيل مصاريفها.")}</p><Link className="btn" to="/trips">{tt("رحلاتي")}</Link></Card>
      </Page>
    );
  if (loading) return <Loading />;
  if (!data) return <ErrorBox msg={error} />;

  return (
    <Page title={tt("الرئيسية")}>
      <ErrorBox msg={error} />
      <QuickActions />
      {data.boxes.length > 0 && (
        <div className="boxes" style={{ marginBottom: 14 }}>
          {data.boxes.map((b: any) => (
            <Link key={b.id} to={`/cash?box=${b.id}`} className={`box-card ${b.id === 2 ? "alg" : b.id === 3 ? "gen" : ""}`}>
              <span><Icon name="wallet" size="sm" />{tt(b.name_ar)}</span><strong>{money(b.balance)}</strong>
            </Link>
          ))}
          {data.total && data.boxes.length === 3 && (
            <div className="box-card total">
              <span><Icon name="wallet" size="sm" />{tt("الرصيد الكلي")}</span><strong>{money(data.total.grand_total)}</strong>
              {Number(data.total.in_transit) > 0 && <small>{tt("منها")} <span className="ltr">{money(data.total.in_transit)}</span> {tt("في الطريق")}</small>}
            </div>
          )}
        </div>
      )}
      <div className="grid c3" style={{ marginBottom: 14 }}>
        <Stat icon="truck" tone="warn" label={tt("إيرادات النقل هذا الشهر")} value={money(data.monthTotal)} sub={tf("عدد الرحلات: {0}", data.monthCount)} />
        <Stat icon="clock" label={tt("الديون غير المحصلة")} value={money(data.debt)} tone="bad" sub={tf("عدد الطرود: {0}", data.debtCount)} />
        <Stat icon="users" label={tt("أكبر رصيد لزبون بالحساب")} value={data.topClients[0] ? money(data.topClients[0].balance) : "—"} tone="warn"
          sub={data.topClients[0]?.name} />
      </div>
      <div className="grid c2">
        <Card title={tt("آخر الرحلات")} extra={<Link to="/manifests" className="small">{tt("عرض الكل")}</Link>}>
          <div className="table-wrap" style={{ boxShadow: "none" }}>
            <table>
              <thead><tr><th>{tt("رقم")}</th><th>{tt("التاريخ")}</th><th>{tt("الاتجاه")}</th><th className="num">{tt("المجموع")}</th><th>{tt("غير مسلَّم")}</th></tr></thead>
              <tbody>
                {data.recent.map((m: any) => (
                  <tr key={m.id} className="click" onClick={() => nav(`/manifests/${m.id}`)}>
                    <td><b className="ltr">{m.number}</b></td><td className="ltr">{dmy(m.manifest_date)}</td>
                    <td>{tf("من {0} إلى {1}", DEPOTS[m.from_depot], DEPOTS[m.to_depot])}</td><td className="num">{money(m.total)}</td>
                    <td>{m.not_delivered > 0 ? <Badge tone="warn">{m.not_delivered}</Badge> : <Badge tone="ok">✓</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title={tt("أكبر أرصدة الزبائن بالحساب")} extra={<Link to="/clients?account=1" className="small">{tt("عرض الكل")}</Link>}>
          <table>
            <tbody>
              {data.topClients.map((c: any) => (
                <tr key={c.id} className="click" onClick={() => nav(`/clients/${c.id}`)}>
                  <td>{c.name}</td><td className={`num ${c.balance > 0 ? "neg" : "pos"}`}>{money(c.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </Page>
  );
}

/** big buttons for the daily work, only those the user is allowed to use */
function QuickActions() {
  const { can } = useAuth();
  const items: { to: string; t: string; d: string; ico: any; c: string; ok: boolean }[] = [
    { to: "/manifests/new", t: tt("رحلة جديدة"), d: tt("تسجيل طرود الزبائن"), ico: "plus", c: "#e9a21a", ok: can("manifests.create") },
    { to: "/scan", t: tt("مسح الطرود"), d: tt("تحميل، وصول، تسليم"), ico: "qr", c: "#0f766e", ok: can("parcels.scan") || can("manifests.edit") },
    { to: "/deliver", t: tt("التسليم"), d: tt("زبون جاء يأخذ طروده"), ico: "hand", c: "#16a34a", ok: can("parcels.scan") || can("manifests.edit") },
    { to: "/debts", t: tt("تحصيل دين"), d: tt("زبون جاء يدفع"), ico: "coins", c: "#e5484d", ok: can("debts.collect") },
    { to: "/today", t: tt("ملخص اليوم"), d: tt("الصناديق والطرود المنتظرة"), ico: "sun", c: "#f59e0b", ok: can("cash.view") || can("manifests.view") },
  ];
  const list = items.filter((x) => x.ok);
  if (!list.length) return null;
  return (
    <div className="quick-actions">
      {list.map((x) => (
        <Link key={x.to} to={x.to} className="qa" style={{ ["--c" as string]: x.c }}>
          <span className="qa-ico"><Icon name={x.ico} /></span>
          <span><b>{x.t}</b><small>{x.d}</small></span>
        </Link>))}
    </div>
  );
}
