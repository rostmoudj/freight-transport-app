import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { ClientPicker } from "../lib/ClientPicker";
import { DEPOTS, dmy, money, norm, num } from "../lib/fmt";
import { Icon } from "../lib/icons";
import { PriceBook, type PriceRow } from "../lib/prices";
import { cachedList, must, sb } from "../lib/supabase";
import { Empty, ErrorBox, Loading, Page, Stat, toast } from "../lib/ui";
import { deliveredMessage, waLink } from "../lib/wa";
import { tf, tt } from "../lib/i18n";

const BOX = ["", tt("صندوق القرارة"), tt("صندوق الجزائر"), tt("الصندوق العام")];
const DUE = ["destination", "unpaid", "unknown"];
const PAY_TXT: Record<string, string> = { origin: tt("مدفوع عند الإرسال"), account: tt("على الحساب"), free: tt("دون مبلغ"), destination: tt("يُدفع عند الاستلام"), unpaid: tt("دين"), unknown: tt("دين") };

/**
 * «التسليم»: a client comes to the depot — find all his parcels that are still waiting,
 * from every trip, write the missing prices, hand them over and collect the money in one press.
 */
export default function Deliver() {
  const { profile, can, settings } = useAuth();
  const [sp, setSp] = useSearchParams();
  const [clients, setClients] = useState<any[]>([]);
  const [name, setName] = useState("");
  const [rows, setRows] = useState<any[] | null>(null);
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const [price, setPrice] = useState<Record<string, string>>({});
  const [onlyMine, setOnlyMine] = useState(!!profile?.depot_id);
  const [older, setOlder] = useState(false);
  const [collect, setCollect] = useState(can("debts.collect"));
  const boxes = can("cash.all_boxes") ? [1, 2, 3] : profile?.depot_id ? [profile.depot_id] : [];
  const [box, setBox] = useState<number>(profile?.depot_id ?? boxes[0] ?? 1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ n: number; paid: number; client: any } | null>(null);
  const [book, setBook] = useState(new PriceBook());

  useEffect(() => {
    cachedList("clients", setClients).then(setClients).catch((e) => setErr(e.message));
    const put = (r: any[]) => setBook(new PriceBook(r as PriceRow[]));
    cachedList("price_book", put).then(put).catch(() => {});
  }, []);
  const byId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const client = useMemo(() => {
    const id = sp.get("client");
    if (id && byId.get(id)) return byId.get(id);
    const n = norm(name).toLowerCase();
    return n ? clients.find((c) => (c.norm_name ?? norm(c.name)).toLowerCase() === n) ?? null : null;
  }, [sp, name, clients, byId]);
  useEffect(() => { const id = sp.get("client"); if (id && byId.get(id)) setName(byId.get(id).name); }, [sp, byId]);

  async function load() {
    if (!client) { setRows(null); return; }
    setErr(null);
    const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    let q = sb.from("manifest_items")
      .select("id,code,line_no,client_name,phone,qty_text,details,amount,paid_amount,pay_mode,manifest_id,arrived_at,manifests!inner(number,manifest_date,from_depot,to_depot)")
      .eq("client_id", client.id).eq("delivered", false);
    if (!older) q = q.gte("manifests.manifest_date", since);
    if (onlyMine && profile?.depot_id) q = q.eq("manifests.to_depot", profile.depot_id);
    const r = must(await q.limit(500));
    const list = (r as any[]).sort((a, b) => (b.manifests.manifest_date > a.manifests.manifest_date ? 1 : -1));
    setRows(list);
    setPick(Object.fromEntries(list.map((x) => [x.id, true])));
    // a parcel without a price gets the client's usual one
    setPrice(Object.fromEntries(list.filter((x) => !Number(x.amount)).map((x) => {
      const f = book.suggest(x.details ?? "", x.qty_text ?? "", client.id);
      return [x.id, f ? String(f.amount) : ""];
    })));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setDone(null); load().catch((e) => setErr(e.message)); }, [client?.id, onlyMine, older]);
  // when the price memory arrives later, fill the prices still empty
  useEffect(() => {
    if (!rows || !client) return;
    setPrice((pr) => Object.fromEntries(Object.entries(pr).map(([id, v]) => {
      if (v) return [id, v];
      const x = rows.find((y) => y.id === id);
      const f = x ? book.suggest(x.details ?? "", x.qty_text ?? "", client.id) : null;
      return [id, f ? String(f.amount) : ""];
    })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book]);

  const chosen = (rows ?? []).filter((x) => pick[x.id]);
  const amountOf = (x: any) => (Number(x.amount) ? Number(x.amount) : num(price[x.id] ?? ""));
  const dueOf = (x: any) => (DUE.includes(x.pay_mode) ? Math.max(amountOf(x) - Number(x.paid_amount), 0) : 0);
  const toCollect = chosen.reduce((s, x) => s + dueOf(x), 0);

  async function deliver() {
    if (!chosen.length) return;
    setBusy(true); setErr(null);
    try {
      const items = chosen.map((x) => ({ id: x.id, amount: Number(x.amount) ? null : price[x.id] ? num(price[x.id]) : null }));
      const r = must(await sb.rpc("deliver_parcels", { p_items: items, p_box: box, p_collect: collect && toCollect > 0 })) as any;
      toast(tf("سُلِّم {0} طرد{1}", r.delivered, collect && r.collected ? tf(" وحُصِّل {0}", money(r.collected)) : ""));
      setDone({ n: r.delivered, paid: collect ? Number(r.collected) : 0, client });
      await load();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const wa = done ? waLink(done.client.phone, deliveredMessage(done.client.name, done.n, done.paid, settings.company.name_ar)) : null;
  return (
    <Page title={tt("تسليم الطرود للزبون")}>
      <p className="muted small" style={{ marginTop: -6 }}>{tt("اكتب اسم الزبون أو هاتفه، فتظهر كل طروده التي لم تُسلَّم بعد من كل الرحلات.")}</p>
      <div className="deliver-pick">
        <ClientPicker big clients={clients} value={name} placeholder={tt("اسم الزبون أو رقم هاتفه")} ariaLabel={tt("الزبون")} newText={null}
          onChange={(v) => { setName(v); if (sp.get("client")) setSp({}, { replace: true }); }} />
      </div>
      <div className="toolbar">
        {profile?.depot_id && <label className="check"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> {tf("الواصلة إلى {0} فقط", DEPOTS[profile.depot_id])}</label>}
        <label className="check"><input type="checkbox" checked={older} onChange={(e) => setOlder(e.target.checked)} /> {tt("مع الأقدم من 3 أشهر")}</label>
      </div>
      <ErrorBox msg={err} />
      {done && <div className="deliver-done">
        <span className="sr-ico"><Icon name="check" /></span>
        <div><b>{tf("سُلِّم {0} طرد", done.n)}{done.paid ? <> {tt("وحُصِّل")} <span className="ltr">{money(done.paid)}</span></> : null}</b>
          <small>{done.client.name}</small></div>
        {wa && <a className="btn ghost sm" href={wa} target="_blank" rel="noreferrer"><Icon name="chat" size="sm" /> {tt("إرسال تأكيد عبر واتساب")}</a>}
      </div>}
      {!client ? (name ? <Empty icon="users">{tt("اختر الزبون من القائمة.")}</Empty> : null)
        : rows === null ? <Loading />
        : rows.length === 0 ? <Empty icon="check">{tt("لا توجد طرود تنتظر هذا الزبون")}{onlyMine && profile?.depot_id ? tf(" في {0}", DEPOTS[profile.depot_id]) : ""}.</Empty>
        : (<>
          <div className="deliver-list">
            {rows.map((x) => {
              const m = x.manifests, needPrice = !Number(x.amount);
              return (
                <label key={x.id} className={`dl-item ${pick[x.id] ? "on" : ""}`}>
                  <input type="checkbox" checked={!!pick[x.id]} onChange={(e) => setPick({ ...pick, [x.id]: e.target.checked })} />
                  <div className="dl-main">
                    <b>{[x.qty_text, x.details].filter(Boolean).join(" · ") || tt("طرد")}</b>
                    <small>{tt("الرحلة")} <Link to={`/manifests/${x.manifest_id}`} className="ltr" onClick={(e) => e.stopPropagation()}>{m.number}</Link> · <span className="ltr">{dmy(m.manifest_date)}</span> {tf("· من {0} إلى {1}", DEPOTS[m.from_depot], DEPOTS[m.to_depot])}
                      {x.code && <> · <span className="ltr nowrap">{x.code}</span></>}{x.arrived_at && <> · <span className="ok-text-s">{tt("وصل")}</span></>}</small>
                  </div>
                  <div className="dl-amt" onClick={(e) => needPrice && e.preventDefault()}>
                    {needPrice
                      ? <input className="num amount" inputMode="decimal" placeholder={tt("السعر")} value={price[x.id] ?? ""} onChange={(e) => setPrice({ ...price, [x.id]: e.target.value })} aria-label={tt("سعر الطرد")} />
                      : <b className="ltr">{money(x.amount)}</b>}
                    <small className={DUE.includes(x.pay_mode) ? "due" : ""}>{PAY_TXT[x.pay_mode] ?? ""}{Number(x.paid_amount) > 0 && DUE.includes(x.pay_mode) ? tf(" (دُفع {0})", money(x.paid_amount)) : ""}</small>
                  </div>
                </label>);
            })}
          </div>
          <div className="deliver-bar">
            <Stat label={tt("طرود مختارة")} value={tf("{0} من {1}", chosen.length, rows.length)} icon="box" />
            <Stat label={tt("المبلغ المطلوب")} value={money(toCollect)} icon="banknote" tone={toCollect ? "bad" : "ok"} />
            <div className="deliver-act">
              {can("debts.collect") && toCollect > 0 && <label className="check"><input type="checkbox" checked={collect} onChange={(e) => setCollect(e.target.checked)} /> {tt("تحصيل المبلغ الآن في")}
                <select value={box} onChange={(e) => setBox(Number(e.target.value))} disabled={!collect}>{boxes.map((b) => <option key={b} value={b}>{BOX[b]}</option>)}</select></label>}
              <button className="btn big" disabled={busy || !chosen.length} onClick={deliver}>
                {busy ? <span className="spinner sm" /> : <Icon name="hand" size="sm" />} {tf("تسليم {0}", chosen.length)}{collect && toCollect > 0 ? <> {tt("وتحصيل")} <span className="ltr">{money(toCollect)}</span></> : null}
              </button>
            </div>
          </div>
        </>)}
    </Page>
  );
}
