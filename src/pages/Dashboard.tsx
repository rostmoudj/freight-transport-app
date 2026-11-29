import { Icon } from "../lib/icons";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { dmy, money, monthRange, route, thisMonth } from "../lib/fmt";
import { fetchAll, sb } from "../lib/supabase";
import { Badge, Card, ErrorBox, Loading, Page, Stat, useAsync } from "../lib/ui";

export default function Dashboard() {
  const { profile, isStaff, isBoss } = useAuth();
  const nav = useNavigate();
  const { data, loading, error } = useAsync(async () => {
    if (!isStaff && profile?.role === "driver") return null;
    const [m1, m2] = monthRange(thisMonth());
    const [boxes, total, debts, recent, monthRows, topClients] = await Promise.all([
      sb.from("v_cash_balances").select("*").order("id"),
      sb.from("v_cash_total").select("*").maybeSingle(),
      fetchAll(() => sb.from("v_unpaid_items").select("id,remaining").order("id")).then((data) => ({ data })),
      sb.from("v_manifest_totals").select("*").order("manifest_date", { ascending: false }).limit(8),
      sb.from("v_manifest_totals").select("total,from_depot").gte("manifest_date", m1).lt("manifest_date", m2),
      sb.from("v_client_balances").select("id,name,balance").eq("has_account", true).order("balance", { ascending: false }).limit(6),
    ]);
    return {
      boxes: (boxes.data ?? []).filter((b: any) => isBoss || profile?.role === "viewer" || b.id === profile?.depot_id),
      total: isBoss || profile?.role === "viewer" ? total.data : null,
      debt: (debts.data ?? []).reduce((s: number, r: any) => s + Number(r.remaining), 0),
      debtCount: debts.data?.length ?? 0,
      recent: recent.data ?? [],
      monthTotal: (monthRows.data ?? []).reduce((s: number, r: any) => s + Number(r.total), 0),
      monthCount: monthRows.data?.length ?? 0,
      topClients: topClients.data ?? [],
    };
  }, [profile?.role]);

  if (profile?.role === "driver")
    return (
      <Page title={`مرحبا ${profile.full_name}`}>
        <Card><p>من صفحة «الرحلات» يمكنك الاطلاع على رحلاتك وتسجيل مصاريفها.</p><Link className="btn" to="/trips">رحلاتي</Link></Card>
      </Page>
    );
  if (loading) return <Loading />;
  if (!data) return <ErrorBox msg={error} />;

  return (
    <Page title="الرئيسية" actions={isStaff && <Link className="btn" to="/manifests/new"><Icon name="plus" size="sm" /> قائمة جديدة</Link>}>
      <ErrorBox msg={error} />
      {data.boxes.length > 0 && (
        <div className="boxes" style={{ marginBottom: 14 }}>
          {data.boxes.map((b: any) => (
            <div key={b.id} className={`box-card ${b.id === 2 ? "alg" : b.id === 3 ? "gen" : ""}`} onClick={() => nav(`/cash?box=${b.id}`)}>
              <span><Icon name="wallet" size="sm" />{b.name_ar}</span><strong>{money(b.balance)}</strong>
            </div>
          ))}
          {data.total && data.boxes.length === 3 && (
            <div className="box-card total">
              <span><Icon name="wallet" size="sm" />الرصيد الكلي</span><strong>{money(data.total.grand_total)}</strong>
              {Number(data.total.in_transit) > 0 && <small>منها {money(data.total.in_transit)} في الطريق</small>}
            </div>
          )}
        </div>
      )}
      <div className="grid c3" style={{ marginBottom: 14 }}>
        <Stat label="إيرادات النقل هذا الشهر" value={money(data.monthTotal)} sub={`${data.monthCount} قائمة`} />
        <Stat label="الديون غير المحصلة" value={money(data.debt)} tone="bad" sub={`${data.debtCount} طرد`} />
        <Stat label="زبائن بالحساب (أكبر رصيد)" value={data.topClients[0] ? money(data.topClients[0].balance) : "—"} tone="warn"
          sub={data.topClients[0]?.name} />
      </div>
      <div className="grid c2">
        <Card title="آخر القوائم" extra={<Link to="/manifests" className="small">الكل ←</Link>}>
          <div className="table-wrap" style={{ boxShadow: "none" }}>
            <table>
              <thead><tr><th>رقم</th><th>التاريخ</th><th>الاتجاه</th><th className="num">المجموع</th><th>غير مسلَّم</th></tr></thead>
              <tbody>
                {data.recent.map((m: any) => (
                  <tr key={m.id} className="click" onClick={() => nav(`/manifests/${m.id}`)}>
                    <td><b className="ltr">{m.number}</b></td><td className="ltr">{dmy(m.manifest_date)}</td>
                    <td>{route(m.from_depot, m.to_depot)}</td><td className="num">{money(m.total)}</td>
                    <td>{m.not_delivered > 0 ? <Badge tone="warn">{m.not_delivered}</Badge> : <Badge tone="ok">✓</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="أكبر أرصدة الزبائن بالحساب" extra={<Link to="/clients?account=1" className="small">الكل ←</Link>}>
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
