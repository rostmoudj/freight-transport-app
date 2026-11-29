import { useEffect, useState } from "react";
import { Icon, type IconName } from "../lib/icons";
import { dmy, money, phone } from "../lib/fmt";
import { sb } from "../lib/supabase";

/** public page opened by scanning the QR code on a parcel receipt — no account needed */
const STAGES: { key: string; ar: string; fr: string; ico: IconName }[] = [
  { key: "at_origin", ar: "في مخزن الإرسال", fr: "Au dépôt de départ", ico: "box" },
  { key: "on_road", ar: "في الطريق", fr: "En route", ico: "truck" },
  { key: "arrived", ar: "وصلت إلى المخزن", fr: "Arrivé au dépôt", ico: "pin" },
  { key: "delivered", ar: "سُلِّمت للزبون", fr: "Livré", ico: "check" },
];

export default function Track() {
  const code = decodeURIComponent(window.location.pathname.split("/t/")[1] ?? "").trim();
  const [q, setQ] = useState(code);
  const [data, setData] = useState<any>(undefined);
  const [busy, setBusy] = useState(false);

  async function look(c: string) {
    if (!c) return;
    setBusy(true);
    const r = await sb.rpc("track_parcel", { p_code: c });
    setData(r.error ? null : r.data ?? null);
    setBusy(false);
  }
  useEffect(() => { look(code); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const stage = data ? STAGES.findIndex((s) => s.key === data.stage) : -1;
  return (
    <div className="track">
      <header className="track-top">
        <span className="mark"><Icon name="truck" /></span>
        <div><b>Trans Speed</b><small>نقل البضائع حلوى · تتبع الطرد / Suivi du colis</small></div>
      </header>
      <form className="track-search" onSubmit={(e) => { e.preventDefault(); window.history.replaceState(null, "", `/t/${encodeURIComponent(q.trim())}`); look(q.trim()); }}>
        <input className="ltr" value={q} onChange={(e) => setQ(e.target.value.toUpperCase())} placeholder="793-05-K7Q4" aria-label="رمز الطرد" />
        <button className="btn" disabled={busy}><Icon name="search" size="sm" /> بحث</button>
      </form>

      {busy && data === undefined ? <div className="loading"><span className="spinner" /> جارٍ البحث…</div>
        : data === null ? <div className="empty"><span className="empty-ico"><Icon name="search" size="lg" /></span>
            <div>لم نجد طردًا بهذا الرمز. تأكد من الرمز المكتوب على الوصل.<br /><small className="muted">Aucun colis trouvé avec ce code.</small></div></div>
        : data ? (
          <div className="track-card">
            <div className="track-code"><small>رمز الطرد · Code</small><b className="ltr">{data.code}</b></div>
            <ol className="track-steps">
              {STAGES.map((s, k) => (
                <li key={s.key} className={k < stage ? "done" : k === stage ? "now" : ""}>
                  <span className="dot"><Icon name={k <= stage ? (k === stage ? s.ico : "check") : s.ico} size="sm" /></span>
                  <div><b>{s.ar}</b><small>{s.fr}</small>
                    {s.key === "delivered" && k === stage && data.delivered_at && <small className="ltr">{dmy(data.delivered_at)}</small>}</div>
                </li>))}
            </ol>
            <dl className="track-info">
              <div><dt>الرحلة · Voyage</dt><dd><span className="ltr">{data.trip}</span> · <span className="ltr">{dmy(data.date)}</span></dd></div>
              <div><dt>الاتجاه · Trajet</dt><dd>من {data.from} إلى {data.to}</dd></div>
              <div><dt>الزبون · Client</dt><dd>{data.client}</dd></div>
              <div><dt>السلعة · Marchandise</dt><dd>{[data.qty, data.details].filter(Boolean).join(" · ") || "—"}</dd></div>
              <div><dt>الدفع · Paiement</dt><dd>
                {data.pay === "paid" ? <span className="tag ok">مدفوع · Payé</span>
                  : data.pay === "due" ? <span className="tag bad due-tag"><span>الباقي للدفع: <b>{money(data.remaining)}</b></span><small>Reste à payer</small></span>
                  : data.pay === "account" ? <span className="tag">على الحساب · En compte</span> : <span className="tag">—</span>}
              </dd></div>
            </dl>
            {data.to_phone && <a className="btn track-call" href={`tel:${String(data.to_phone).replace(/\D/g, "")}`}>
              <Icon name="phone" size="sm" /> اتصل بمخزن {data.to} · <span className="ltr">{phone(data.to_phone)}</span></a>}
          </div>
        ) : null}
      <p className="track-foot muted small">Trans Speed — القرارة ⇄ الجزائر</p>
    </div>
  );
}
