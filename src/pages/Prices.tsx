import { useMemo, useState } from "react";
import { useAuth } from "../lib/auth";
import { dmy, money, norm, num } from "../lib/fmt";
import { Icon } from "../lib/icons";
import { itemKey, type PriceRow } from "../lib/prices";
import { fetchAll, must, sb } from "../lib/supabase";
import { Empty, ErrorBox, Loading, Page, Stat, attempt, useAsync } from "../lib/ui";
import { tf, tt } from "../lib/i18n";

/** «قائمة الأسعار»: the price memory the trips fill in by themselves */
export default function Prices() {
  const { can } = useAuth();
  const edit = can("prices.edit");
  const [q, setQ] = useState("");
  const [who, setWho] = useState<"general" | "client">("general");
  const [more, setMore] = useState(100);
  const { data, loading, error, reload } = useAsync(async () => {
    const [rows, clients] = await Promise.all([
      fetchAll(() => sb.from("price_book").select("*").order("id")),
      fetchAll(() => sb.from("clients").select("id,name").order("id")),
    ]);
    const names = new Map((clients as any[]).map((c) => [c.id, c.name]));
    return (rows as (PriceRow & { client_name?: string })[]).map((r) => ({ ...r, client_name: r.client_id ? names.get(r.client_id) ?? "—" : "" }));
  }, []);
  const rows = useMemo(() => {
    const k = itemKey(q), n = norm(q).toLowerCase();
    return (data ?? []).filter((r) => (who === "general" ? !r.client_id : !!r.client_id) &&
      (!q || r.item_key.includes(k) || norm(r.client_name ?? "").toLowerCase().includes(n)))
      .sort((a, b) => b.uses - a.uses || a.item_label.localeCompare(b.item_label, "ar"));
  }, [data, q, who]);

  async function setPrice(r: PriceRow, v: string) {
    const p = num(v);
    if (!v.trim() || p === Number(r.unit_price) || p < 0) return;
    await attempt(async () => { must(await sb.from("price_book").update({ unit_price: p, updated_at: new Date().toISOString() }).eq("id", r.id)); reload(); }, tt("تم تحديث السعر"));
  }
  async function del(r: PriceRow & { client_name?: string }) {
    if (!confirm(tf("حذف سعر «{0}»{1}؟", r.item_label, r.client_name ? tf(" للزبون {0}", r.client_name) : ""))) return;
    await attempt(async () => { must(await sb.from("price_book").delete().eq("id", r.id)); reload(); }, tt("تم الحذف"));
  }

  const all = data ?? [];
  return (
    <Page title={tt("قائمة الأسعار")}>
      <p className="muted small no-print" style={{ marginTop: -6 }}>
        {tt("يتعلّم البرنامج السعر وحده: كل سعر تكتبه في رحلة يصبح السعر المقترح للسلعة نفسها في المرة القادمة — سعر خاص بكل زبون، وسعر عام لباقي الزبائن. السعر هنا للوحدة الواحدة، ويُضرب في العدد.")}</p>
      <div className="grid c3" style={{ marginBottom: 12 }}>
        <Stat label={tt("سلع لها سعر عام")} value={all.filter((r) => !r.client_id).length} icon="box" tone="info" />
        <Stat label={tt("أسعار خاصة بالزبائن")} value={all.filter((r) => r.client_id).length} icon="users" tone="violet" />
        <Stat label={tt("تغيّرت هذا الشهر")} value={all.filter((r) => r.updated_at >= new Date().toISOString().slice(0, 8) + "01").length} icon="calendar" />
      </div>
      <div className="toolbar">
        <div className="seg">
          <button className={who === "general" ? "on" : ""} onClick={() => setWho("general")}>{tt("السعر العام")}</button>
          <button className={who === "client" ? "on" : ""} onClick={() => setWho("client")}>{tt("أسعار الزبائن")}</button>
        </div>
        <input placeholder={who === "general" ? tt("بحث عن سلعة…") : tt("بحث عن سلعة أو زبون…")} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty icon="box">{tt("لا توجد أسعار.")}</Empty> : (<>
        <div className="table-wrap">
          <table>
            <thead><tr><th>{tt("السلعة")}</th>{who === "client" && <th>{tt("الزبون")}</th>}<th className="num">{tt("سعر الوحدة")}</th><th className="num">{tt("مرات الاستعمال")}</th><th>{tt("آخر تغيير")}</th>{edit && <th />}</tr></thead>
            <tbody>
              {rows.slice(0, more).map((r) => (
                <tr key={r.id}>
                  <td><b>{r.item_label}</b></td>
                  {who === "client" && <td>{r.client_name}</td>}
                  <td className="num">{edit
                    ? <input key={`${r.id}-${r.unit_price}`} className="num amount" inputMode="decimal" defaultValue={String(Number(r.unit_price))} style={{ width: 110 }}
                        aria-label={tf("سعر {0}", r.item_label)} onBlur={(e) => setPrice(r, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                    : money(r.unit_price)}</td>
                  <td className="num">{r.uses}</td>
                  <td>{dmy(r.updated_at.slice(0, 10))}</td>
                  {edit && <td><button className="icon-btn" title={tt("حذف")} aria-label={tt("حذف")} onClick={() => del(r)}><Icon name="trash" size="sm" /></button></td>}
                </tr>))}
            </tbody>
          </table>
        </div>
        {rows.length > more && <div className="row" style={{ justifyContent: "center", marginTop: 10 }}><button className="btn ghost" onClick={() => setMore((m) => m + 200)}>{tf("عرض المزيد ({0})", rows.length - more)}</button></div>}
      </>)}
    </Page>
  );
}
