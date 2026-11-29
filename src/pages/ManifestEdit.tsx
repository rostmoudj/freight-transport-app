import { Icon } from "../lib/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { DEPOTS, dmy, int, money, norm, num, phone, phoneField, phoneIn, today } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { Card, Empty, ErrorBox, Field, Loading, Page, Stat, toast, useAsync } from "../lib/ui";
import { TripDetail, TripForm } from "./Trips";

type Line = {
  id?: string; line_no: number; client_id: string | null; client_name: string; phone: string;
  qty_text: string; details: string; amount: string; pay_mode: string; paid_amount: string;
  pay_note: string; delivered: boolean;
};
const blank = (n: number, mode = "origin"): Line => ({
  line_no: n, client_id: null, client_name: "", phone: "", qty_text: "", details: "", amount: "",
  pay_mode: mode, paid_amount: "", pay_note: "", delivered: false,
});
/** stored fraction (0.25) ↔ percent shown to the user (25) */
const pctOf = (r: any) => (r === null || r === undefined || r === "" ? "" : String(Math.round(Number(r) * 10000) / 100));
const rateOf = (p: string) => { if (p === "") return null; const n = num(p); return n > 1 ? n / 100 : n; };
const qtyOf = (t: string) => (t.match(/\d+(\.\d+)?/g) ?? []).reduce((s, x) => s + Number(x), 0) || null;

export default function ManifestEdit() {
  const { id } = useParams();
  const isNew = id === "new";
  const nav = useNavigate();
  const { can, profile, settings } = useAuth();
  const canWrite = isNew ? can("manifests.create") : can("manifests.edit");
  const defMode = settings.manifest_default_pay_mode || "origin";
  const [head, setHead] = useState<any>({
    number: "", manifest_date: today(), from_depot: profile?.depot_id ?? 1, to_depot: profile?.depot_id === 2 ? 1 : 2,
    vehicle_id: "", driver_id: "", kind: "regular", status: "open", notes: "", carrier_name: "",
    commission_rate: pctOf(settings.manifest_default_commission),
  });
  const [lines, setLines] = useState<Line[]>([blank(1, defMode)]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [clients, setClients] = useState<{ id: string; name: string; phone: string | null; norm_name: string | null; has_account: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** lines as stored in the database, and which of them carry an app-created account charge */
  const orig = useRef(new Map<string, any>());
  const linked = useRef(new Set<string>());
  /** id of a new manifest once its header is saved (so a retry updates instead of inserting again) */
  const createdId = useRef<string | null>(null);

  async function loadManifest(mid: string) {
    const m = must(await sb.from("manifests").select("*").eq("id", mid).single());
    setHead({ ...m, vehicle_id: m.vehicle_id ?? "", driver_id: m.driver_id ?? "", notes: m.notes ?? "",
      carrier_name: m.carrier_name ?? "", commission_rate: pctOf(m.commission_rate) });
    const it = await fetchAll(() => sb.from("manifest_items").select("*").eq("manifest_id", mid).order("line_no").order("id"));
    orig.current = new Map(it.map((x: any) => [x.id, x]));
    const ids = it.map((x: any) => x.id);
    linked.current = new Set();
    for (let k = 0; k < ids.length; k += 200) {
      const r = must(await sb.from("client_ledger").select("manifest_item_id").in("manifest_item_id", ids.slice(k, k + 200)));
      r.forEach((x: any) => linked.current.add(x.manifest_item_id));
    }
    setLines(it.length ? it.map((x: any) => ({
      ...x, phone: x.phone ?? "", qty_text: x.qty_text ?? "", details: x.details ?? "",
      amount: String(x.amount ?? ""), paid_amount: String(x.paid_amount ?? ""), pay_note: x.pay_note ?? "",
    })).concat(canWrite ? [blank(it.length + 1, defMode)] : []) : [blank(1, defMode)]);
    setRemoved([]);
  }

  useEffect(() => {
    (async () => {
      try {
        const [v, d, c] = await Promise.all([
          sb.from("vehicles").select("*").eq("is_active", true).order("code"),
          sb.rpc("staff_list"),
          fetchAll(() => sb.from("clients").select("id,name,phone,norm_name,has_account").eq("is_active", true).order("id")),
        ]);
        setVehicles(must(v)); setDrivers((must(d) as any[]).filter((e) => e.job === "driver" && e.is_active)); setClients(c as any);
        if (!isNew) await loadManifest(id!);
        else setHead((h: any) => ({ ...h, number: "" }));
      } catch (e) { setErr((e as Error).message); }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function nextNumber(from: number) {
    const r = await sb.from("manifests").select("number").eq("from_depot", from).order("number", { ascending: false }).limit(1);
    if (r.error) throw new Error(r.error.message);
    return r.data?.[0] ? r.data[0].number + 1 : 1;
  }
  // new manifest: next free number for the chosen direction
  useEffect(() => {
    if (!isNew) return;
    nextNumber(Number(head.from_depot)).then((n) => setHead((h: any) => ({ ...h, number: n }))).catch(() => {});
  }, [isNew, head.from_depot]);

  const byNorm = useMemo(() => {
    const m = new Map<string, (typeof clients)[number]>();
    clients.forEach((c) => m.set(c.norm_name ?? norm(c.name), c));
    return m;
  }, [clients]);
  const datalist = useMemo(() => <datalist id="clients">{clients.map((c) => <option key={c.id} value={c.name} />)}</datalist>, [clients]);

  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<"lines" | "driver">("lines");
  const set = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
      setDirty(true);
      const prev = ls[i];
      // a line already marked paid at the receiving depot keeps being fully paid when its price changes
      if (patch.amount !== undefined && prev.pay_mode === "destination" && num(prev.paid_amount) > 0 && num(prev.paid_amount) >= num(prev.amount))
        patch = { ...patch, paid_amount: patch.amount };
      const next = ls.map((l, k) => (k === i ? { ...l, ...patch } : l));
      if (patch.client_name !== undefined) {
        const c = byNorm.get(norm(patch.client_name));
        next[i].client_id = c?.id ?? null;
        if (c?.phone && !next[i].phone) next[i].phone = c.phone;
        if (c?.has_account && next[i].pay_mode === defMode && !next[i].amount) next[i].pay_mode = "account";
      }
      if (i === next.length - 1 && (next[i].client_name || next[i].amount)) next.push(blank(next.length + 1, defMode));
      return next;
    });

  const filled = lines.filter((l) => l.client_name.trim() || num(l.amount));
  const total = filled.reduce((s, l) => s + num(l.amount), 0);
  const rate = rateOf(String(head.commission_rate ?? ""));
  const commission = head.kind === "public" && rate ? Math.round(total * rate * 100) / 100 : null;
  const lockDays = Number(settings.manifest_lock_days) || 0;
  const locked = !isNew && lockDays > 0 && !can("manifests.edit_locked") &&
    head.manifest_date < new Date(Date.now() - lockDays * 86400000).toISOString().slice(0, 10);

  async function save() {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      if (!head.number) throw new Error("رقم الرحلة مطلوب");
      for (const l of filled) {
        if (num(l.amount) < 0) throw new Error(`السطر ${l.client_name || ""}: المبلغ لا يمكن أن يكون سالبًا`);
        if (num(l.paid_amount) > num(l.amount) && l.pay_mode !== "origin") throw new Error(`السطر ${l.client_name}: المدفوع أكبر من المبلغ`);
        if (settings.client_phone_required && !l.phone.trim() && !l.client_id) throw new Error(`رقم هاتف الزبون الجديد «${l.client_name}» مطلوب`);
      }
      if (rate !== null && (rate < 0 || rate > 1)) throw new Error("نسبة العمولة غير صحيحة");
      const payload = {
        number: Number(head.number), manifest_date: head.manifest_date, from_depot: Number(head.from_depot), to_depot: Number(head.to_depot),
        vehicle_id: head.vehicle_id || null, driver_id: head.driver_id || null, kind: head.kind, status: head.status,
        notes: head.notes || null, carrier_name: head.carrier_name || null, commission_rate: rate, commission,
      };
      let mid = isNew ? createdId.current : id!;
      if (!mid) {
        let r = await sb.from("manifests").insert({ ...payload, created_by: profile?.user_id }).select("id").single();
        if (r.error && /duplicate key|unique/i.test(r.error.message)) {      // someone took this number meanwhile
          payload.number = await nextNumber(payload.from_depot);
          setHead((h: any) => ({ ...h, number: payload.number }));
          toast(`الرقم كان مستعملًا، فأُعطيت الرحلة الرقم ${payload.number}`);
          r = await sb.from("manifests").insert({ ...payload, created_by: profile?.user_id }).select("id").single();
        }
        mid = must(r).id as string;
        createdId.current = mid;
      } else must(await sb.from("manifests").update(payload).eq("id", mid));

      // create unknown clients
      for (const l of filled.filter((x) => !x.client_id && x.client_name.trim())) {
        const key = norm(l.client_name);
        let c = byNorm.get(key);
        if (!c) {
          c = must(await sb.from("clients").insert({ name: l.client_name.trim(), phone: l.phone || null, norm_name: key }).select("id,name,phone,norm_name,has_account").single()) as any;
          byNorm.set(key, c!);
        }
        l.client_id = c!.id;
      }
      if (removed.length) must(await sb.from("manifest_items").delete().in("id", removed));

      const rows = filled.map((l, k) => {
        const o = l.id ? orig.current.get(l.id) : null;
        const row: any = {
          manifest_id: mid, line_no: k + 1, client_id: l.client_id, client_name: l.client_name.trim() || "—",
          phone: l.phone || null, qty_text: l.qty_text || null, qty: qtyOf(l.qty_text), details: l.details || null,
          amount: num(l.amount), pay_mode: l.pay_mode, pay_note: l.pay_note || null, delivered: l.delivered,
          delivered_at: l.delivered ? ((l as any).delivered_at ?? new Date().toISOString()) : null,
        };
        // paid_amount is only written when this form changed it — a collection made meanwhile in «الديون» must not be undone
        const paidNew = l.pay_mode === "origin" ? num(l.amount) : num(l.paid_amount);
        if (!o || o.pay_mode !== l.pay_mode || Number(o.paid_amount) !== num(l.paid_amount) || (l.pay_mode === "origin" && Number(o.amount) !== num(l.amount)))
          row.paid_amount = paidNew;
        return { id: l.id, row, o };
      });
      const changed = (x: { row: any; o: any }) => !x.o || Object.keys(x.row).some((k) =>
        k !== "manifest_id" && k !== "qty" && String(x.row[k] ?? "") !== String(x.o[k] ?? "") &&
        !(k === "amount" || k === "paid_amount" ? Number(x.row[k]) === Number(x.o[k]) : false) &&
        !(k === "delivered_at" && x.row.delivered && x.o.delivered));
      const existing = rows.filter((x) => x.id && changed(x));
      // move renumbered lines out of the way first, so unique(manifest_id, line_no) never clashes
      const moved = existing.filter((x) => x.o && x.o.line_no !== x.row.line_no);
      for (const [k, x] of moved.entries()) must(await sb.from("manifest_items").update({ line_no: 100000 + k }).eq("id", x.id!));
      for (const x of existing) must(await sb.from("manifest_items").update(x.row).eq("id", x.id!));
      const fresh = rows.filter((x) => !x.id).map((x) => ({ ...x.row, paid_amount: x.row.paid_amount ?? 0 }));
      let inserted: any[] = [];
      if (fresh.length) inserted = must(await sb.from("manifest_items").insert(fresh).select("id,line_no"));

      // «على الحساب» → client ledger. Imported lines keep their imported account entries untouched.
      const ledgerFix: { id: string; r: any }[] = [];
      for (const x of existing) {
        const o = x.o;
        const relevant = o.pay_mode !== x.row.pay_mode || Number(o.amount) !== x.row.amount || o.client_id !== x.row.client_id ||
          o.line_no !== x.row.line_no || o.details !== x.row.details || o.qty_text !== x.row.qty_text || payload.number !== Number(head.number);
        if (!relevant) continue;
        const hasLink = linked.current.has(x.id!);
        if (!hasLink && o.pay_mode === "account") continue;   // imported account line: its entry lives in the imported account sheet
        if (hasLink) must(await sb.from("client_ledger").delete().eq("manifest_item_id", x.id!));
        ledgerFix.push({ id: x.id!, r: x.row });
      }
      for (const r of inserted) ledgerFix.push({ id: r.id, r: fresh.find((f) => f.line_no === r.line_no) });
      const ledger = ledgerFix.filter((x) => x.r && x.r.pay_mode === "account" && x.r.client_id && x.r.amount).map((x) => ({
        client_id: x.r.client_id, entry_date: payload.manifest_date, kind: "charge", description: x.r.details,
        qty_text: x.r.qty_text, ref: `${payload.number}/${x.r.line_no}`, amount: x.r.amount, manifest_item_id: x.id, depot_id: payload.from_depot,
      }));
      if (ledger.length) must(await sb.from("client_ledger").insert(ledger));
      // payments marked «خالص» reach the box of the depot where they were paid
      must(await sb.rpc("sync_manifest_cash", { p_manifest: mid }));
      setDirty(false);
      toast("تم الحفظ ✓");
      if (isNew) nav(`/manifests/${mid}`, { replace: true });
      else await loadManifest(mid);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  async function remove() {
    if (!confirm("حذف الرحلة وجميع طرودها؟ تُحذف معها القيود التي أنشأها التطبيق على حسابات الزبائن.")) return;
    try { must(await sb.from("manifests").delete().eq("id", id!)); toast("تم الحذف"); nav("/manifests"); }
    catch (e) { setErr((e as Error).message); }
  }

  if (loading) return <Loading />;
  const ro = !canWrite || locked;
  const fromName = DEPOTS[Number(head.from_depot)] ?? "", toName = DEPOTS[Number(head.to_depot)] ?? "";
  const paidFrom = (l: Line) => l.pay_mode === "origin";
  const paidTo = (l: Line) => l.pay_mode === "destination" && num(l.amount) > 0 && num(l.paid_amount) >= num(l.amount);
  const partTo = (l: Line) => l.pay_mode === "destination" && num(l.paid_amount) > 0 && !paidTo(l);
  const toggleFrom = (i: number) => set(i, paidFrom(lines[i]) ? { pay_mode: "destination", paid_amount: "" } : { pay_mode: "origin", paid_amount: lines[i].amount });
  const toggleTo = (i: number) => set(i, paidTo(lines[i]) ? { pay_mode: "destination", paid_amount: "" } : { pay_mode: "destination", paid_amount: lines[i].amount });
  // the paper sheet always shows Guerrara then Algiers (blue / orange), whatever the direction
  const F = Number(head.from_depot), T = Number(head.to_depot);
  const paidAt = (l: Line, d: number) => (d === F ? paidFrom(l) : paidTo(l));
  const partAt = (l: Line, d: number) => (d === T && partTo(l));
  const toggleAt = (i: number, d: number) => (d === F ? toggleFrom(i) : toggleTo(i));
  const other = (l: Line) => (["unpaid", "unknown", "account", "free"].includes(l.pay_mode) ? (l.pay_mode === "unknown" ? "unpaid" : l.pay_mode) : "");
  const OtherSelect = ({ l, i }: { l: Line; i: number }) => (
    <select className={`pay-other ${other(l) ? "on" : ""}`} aria-label="حالة أخرى للدفع" value={other(l)} disabled={ro}
      onChange={(e) => set(i, e.target.value ? { pay_mode: e.target.value, paid_amount: "" } : { pay_mode: "destination", paid_amount: "" })}>
      <option value="">يُدفع في أحد المخزنين</option><option value="unpaid">دين</option><option value="account">على الحساب</option><option value="free">دون مبلغ</option>
    </select>);
  const st = {
    clients: filled.length,
    delivered: filled.filter((l) => l.delivered).length,
    inFrom: filled.filter(paidFrom).reduce((a, l) => a + num(l.amount), 0),
    inTo: filled.filter((l) => l.pay_mode === "destination").reduce((a, l) => a + num(l.paid_amount), 0),
    debt: filled.filter((l) => ["unpaid", "unknown", "destination"].includes(l.pay_mode)).reduce((a, l) => a + Math.max(num(l.amount) - num(l.paid_amount), 0), 0),
    account: filled.filter((l) => l.pay_mode === "account").reduce((a, l) => a + num(l.amount), 0),
  };
  const stAt = (d: number) => (d === F ? st.inFrom : st.inTo);
  const truck = vehicles.find((v) => v.id === head.vehicle_id)?.code;
  const delLine = (i: number, l: Line) => { if (l.id) setRemoved((r) => [...r, l.id!]); setDirty(true); setLines((ls) => ls.filter((_, k) => k !== i)); };

  return (
    <Page
      title={isNew ? "رحلة جديدة" : `الرحلة رقم ${head.number}`}
      actions={<>
        {!isNew && <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size="sm" /> طباعة</button>}
        {!isNew && can("manifests.delete") && <button className="btn ghost" onClick={remove}>حذف</button>}
        {!ro && <button className="btn" onClick={save} disabled={busy}>{busy ? <><span className="spinner sm" /> جارٍ الحفظ</> : "حفظ"}</button>}
      </>}
    >
      <div className="trip-head">
        <span className="trip-no ltr">{head.number || "—"}</span>
        <div>
          <b>من {fromName} إلى {toName}</b>
          <small>{truck ? <>الشاحنة <span className="ltr">{truck}</span> · </> : null}<span className="ltr">{dmy(head.manifest_date)}</span>
            {head.kind === "public" && head.carrier_name ? ` · ناقل: ${head.carrier_name}` : ""}</small>
        </div>
      </div>
      <div className="print-only">
        <h2 style={{ margin: 0 }}>Trans Speed · نقل البضائع حلوى</h2>
        <p>الرحلة رقم <b className="ltr">{head.number}</b> — {dmy(head.manifest_date)} — من {fromName} إلى {toName}
          {truck && <> — <span className="ltr">{truck}</span></>}</p>
      </div>
      <ErrorBox msg={err} />
      {locked && <div className="alert warn no-print">هذه الرحلة مقفلة لأنها أقدم من {lockDays} يومًا. يمكن تعديلها لمن يملك صلاحية «تعديل الرحلات المقفلة».</div>}

      <div className="trip-stats no-print">
        <Stat label="الزبائن" value={st.clients} />
        <Stat label="وُزِّعت" value={<>{st.delivered} <small className="muted">من {st.clients}</small></>} tone={st.delivered === st.clients && st.clients ? "ok" : "warn"} />
        <Stat label="المجموع" value={money(total)} />
        <Stat label="خالص في القرارة" value={money(stAt(1))} tone="info" />
        <Stat label="خالص في الجزائر" value={money(stAt(2))} tone="orange" />
        <Stat label="ديون الرحلة" value={money(st.debt)} tone={st.debt > 0 ? "bad" : "ok"} sub={st.account ? `على الحساب: ${money(st.account)}` : undefined} />
      </div>

      {!isNew && <div className="toolbar no-print"><div className="seg">
        <button className={tab === "lines" ? "on" : ""} onClick={() => setTab("lines")}>الزبائن والسلع</button>
        <button className={tab === "driver" ? "on" : ""} onClick={() => setTab("driver")}>حساب السائق</button>
      </div></div>}

      {tab === "driver" && !isNew ? <DriverTab manifestId={id!} head={head} drivers={drivers} /> : (<>
      <details className="card no-print trip-info" open={isNew}>
        <summary>معلومات الرحلة (الرقم، التاريخ، الاتجاه، الشاحنة، السائق)</summary>
        <fieldset disabled={ro} style={{ border: 0, padding: 0, margin: "10px 0 0" }}>
          <div className="form" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <Field label="رقم الرحلة"><input className="num" inputMode="numeric" value={head.number} onChange={(e) => { setDirty(true); setHead({ ...head, number: e.target.value.replace(/\D/g, "") }); }} /></Field>
            <Field label="التاريخ"><input type="date" value={head.manifest_date} onChange={(e) => { setDirty(true); setHead({ ...head, manifest_date: e.target.value }); }} /></Field>
            <Field label="الاتجاه">
              <select value={`${head.from_depot}-${head.to_depot}`} onChange={(e) => { const [f, t] = e.target.value.split("-"); setDirty(true); setHead({ ...head, from_depot: Number(f), to_depot: Number(t) }); }}>
                <option value="1-2">من القرارة إلى الجزائر</option><option value="2-1">من الجزائر إلى القرارة</option>
              </select>
            </Field>
            <Field label="النوع">
              <select value={head.kind} onChange={(e) => { setDirty(true); setHead({ ...head, kind: e.target.value }); }}>
                <option value="regular">شاحنة الشركة</option><option value="public">نقل عمومي (ناقل خارجي)</option><option value="course">رحلة خاصة</option>
              </select>
            </Field>
            {head.kind === "public" ? (<>
              <Field label="اسم الناقل"><input value={head.carrier_name} onChange={(e) => { setDirty(true); setHead({ ...head, carrier_name: e.target.value }); }} /></Field>
              <Field label="نسبة العمولة بالمئة" hint="مثال: 25"><input className="num" inputMode="decimal" value={head.commission_rate} onChange={(e) => { setDirty(true); setHead({ ...head, commission_rate: e.target.value }); }} /></Field>
            </>) : (<>
              <Field label="الشاحنة">
                <select value={head.vehicle_id} onChange={(e) => { setDirty(true); setHead({ ...head, vehicle_id: e.target.value }); }}>
                  <option value="">—</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.code}</option>)}
                </select>
              </Field>
              <Field label="السائق">
                <select value={head.driver_id} onChange={(e) => { setDirty(true); setHead({ ...head, driver_id: e.target.value }); }}>
                  <option value="">—</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                </select>
              </Field>
            </>)}
            <Field label="حالة الرحلة">
              <select value={head.status} onChange={(e) => { setDirty(true); setHead({ ...head, status: e.target.value }); }}>
                <option value="open">قيد التحضير</option><option value="loaded">محمَّلة</option><option value="arrived">وصلت</option><option value="closed">مغلقة</option>
              </select>
            </Field>
            <Field label="ملاحظات"><input value={head.notes} onChange={(e) => { setDirty(true); setHead({ ...head, notes: e.target.value }); }} /></Field>
          </div>
        </fieldset>
      </details>

      {datalist}
      {/* computer & tablet: the same columns as the paper sheet */}
      <div className="table-wrap lines-table keep sheet">
        <table>
          <thead>
            <tr><th>الرقم</th><th style={{ minWidth: 180 }}>الإسم</th><th>العدد</th><th style={{ minWidth: 150 }}>التفاصيل</th>
              <th className="c">الدفع في القرارة</th><th className="c">الدفع في الجزائر</th><th className="c">التوزيع</th>
              <th className="num">المبلغ</th><th>الهاتف</th><th className="no-print" /></tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.id ?? `n${i}`}>
                <td className="num muted">{i + 1}</td>
                <td>
                  <input list="clients" aria-label={`اسم الزبون، السطر ${i + 1}`} value={l.client_name} disabled={ro} onChange={(e) => set(i, { client_name: e.target.value })} />
                  {l.client_name && !l.client_id && <small className="new-client">زبون جديد</small>}
                </td>
                <td><input aria-label="العدد" value={l.qty_text} disabled={ro} onChange={(e) => set(i, { qty_text: e.target.value })} style={{ width: 70 }} /></td>
                <td><input aria-label="التفاصيل" value={l.details} disabled={ro} onChange={(e) => set(i, { details: e.target.value })} /></td>
                {[1, 2].map((d) => (
                  <td key={d} className="c">
                    {d === T && other(l) ? <OtherSelect l={l} i={i} /> : <>
                      <button type="button" className={`pay-chip d${d} ${paidAt(l, d) ? "on" : partAt(l, d) ? "part" : ""}`} disabled={ro} onClick={() => toggleAt(i, d)}
                        aria-pressed={paidAt(l, d)} aria-label={`خالص في ${DEPOTS[d]}`}>{paidAt(l, d) ? "خالص" : partAt(l, d) ? <span className="ltr">{money(l.paid_amount)}</span> : "—"}</button>
                      {d === T && !paidFrom(l) && !paidTo(l) && !ro && <OtherSelect l={l} i={i} />}
                    </>}
                  </td>))}
                <td className="c"><button type="button" className={`dlv-chip ${l.delivered ? "on" : ""}`} disabled={ro} onClick={() => set(i, { delivered: !l.delivered })}
                  aria-pressed={l.delivered}>{l.delivered ? "وُزِّعت" : "لم تُوزَّع"}</button></td>
                <td><input className="num amount" inputMode="decimal" aria-label="المبلغ" placeholder="عند التوزيع" value={l.amount} disabled={ro} onChange={(e) => set(i, { amount: e.target.value })} style={{ width: 110 }} /></td>
                <td><input className="num" inputMode="tel" aria-label="الهاتف" value={phoneField(l.phone)} disabled={ro} onChange={(e) => set(i, { phone: phoneIn(e.target.value) })} style={{ width: 120 }} /></td>
                <td className="no-print">
                  {!ro && (l.client_name || l.amount) && (
                    <button className="icon-btn" title="حذف السطر" aria-label="حذف السطر" onClick={() => delLine(i, l)}><Icon name="x" size="sm" /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={4}>عدد الزبائن: {filled.length}</td>
              <td className="c"><span className="ltr">{money(stAt(1))}</span></td><td className="c"><span className="ltr">{money(stAt(2))}</span></td>
              <td className="c">{st.delivered}/{st.clients}</td><td className="num">{money(total)}</td>
              <td colSpan={2}>{commission !== null && <>العمولة: <span className="ltr">{money(commission)}</span></>}</td></tr>
          </tfoot>
        </table>
      </div>

      {/* phone: one card per client */}
      <div className="line-cards">
        {lines.map((l, i) => (
          <div key={l.id ?? `c${i}`} className={`line-card ${l.delivered ? "dlv" : ""}`}>
            <div className="lc-top">
              <span className="lc-no">{i + 1}</span>
              <input list="clients" aria-label="اسم الزبون" placeholder="اسم الزبون" value={l.client_name} disabled={ro} onChange={(e) => set(i, { client_name: e.target.value })} />
              {!ro && (l.client_name || l.amount) && <button className="icon-btn" aria-label="حذف السطر" onClick={() => delLine(i, l)}><Icon name="x" size="sm" /></button>}
            </div>
            {l.client_name && !l.client_id && <small className="new-client">زبون جديد</small>}
            <div className="lc-grid">
              <label>العدد<input value={l.qty_text} disabled={ro} onChange={(e) => set(i, { qty_text: e.target.value })} /></label>
              <label>المبلغ<input className="num amount" inputMode="decimal" placeholder="عند التوزيع" value={l.amount} disabled={ro} onChange={(e) => set(i, { amount: e.target.value })} /></label>
              <label className="wide">التفاصيل<input value={l.details} disabled={ro} onChange={(e) => set(i, { details: e.target.value })} /></label>
              <label className="wide">الهاتف<input className="num" inputMode="tel" value={phoneField(l.phone)} disabled={ro} onChange={(e) => set(i, { phone: phoneIn(e.target.value) })} /></label>
            </div>
            <div className="lc-actions">
              {[1, 2].map((d) => <button key={d} type="button" className={`pay-chip d${d} ${paidAt(l, d) ? "on" : partAt(l, d) ? "part" : ""}`} disabled={ro} onClick={() => toggleAt(i, d)}>خالص في {DEPOTS[d]}</button>)}
              <OtherSelect l={l} i={i} />
              <button type="button" className={`dlv-chip ${l.delivered ? "on" : ""}`} disabled={ro} onClick={() => set(i, { delivered: !l.delivered })}>{l.delivered ? "وُزِّعت ✓" : "لم تُوزَّع"}</button>
            </div>
          </div>
        ))}
      </div>
      </>)}

      {!ro && dirty && tab === "lines" && (
        <div className="save-bar no-print">
          <span>توجد تغييرات غير محفوظة</span>
          <button className="btn" onClick={save} disabled={busy}>{busy ? <><span className="spinner sm" /> جارٍ الحفظ</> : "حفظ"}</button>
        </div>
      )}
    </Page>
  );
}

/** driver account of this trip (km, road advance, expenses, net) */
function DriverTab({ manifestId, head, drivers }: { manifestId: string; head: any; drivers: any[] }) {
  const { can } = useAuth();
  const [open, setOpen] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const { data, loading, error, reload } = useAsync(async () => must(await sb.from("v_trips").select("*").eq("manifest_id", manifestId)), [manifestId]);
  if (loading) return <Loading />;
  const rows = (data ?? []) as any[];
  return (
    <Card title="حساب السائق في هذه الرحلة" extra={can("trips.create") && rows.length === 0 && <button className="btn sm" onClick={() => setAdding(true)}><Icon name="plus" size="sm" /> فتح حساب السائق</button>}>
      <ErrorBox msg={error} />
      {rows.length === 0 ? <Empty>لم يُفتح حساب للسائق في هذه الرحلة بعد.</Empty> : rows.map((t) => (
        <div key={t.id} className="grid c4 click" onClick={() => setOpen(t)} style={{ marginBottom: 8 }}>
          <Stat label="السائق" value={<span style={{ fontSize: 16 }}>{t.driver_name}</span>} sub={t.status === "done" ? "منتهية" : "جارية"} />
          <Stat label="المسافة (كلم)" value={int(t.km)} />
          <Stat label="المتبقي من سلفة الطريق" value={money(t.road_left)} tone={t.road_left < 0 ? "bad" : "ok"} />
          <Stat label="الصافي للسائق" value={money(t.net_due)} tone="ok" sub="اضغط للتفاصيل" />
        </div>))}
      {open && <TripDetail trip={open} onClose={() => setOpen(null)} onChanged={reload} />}
      {adding && <TripForm drivers={drivers} manifestId={manifestId}
        preset={{ start_date: head.manifest_date, driver_id: head.driver_id, vehicle_id: head.vehicle_id,
          route: `من ${DEPOTS[Number(head.from_depot)]} إلى ${DEPOTS[Number(head.to_depot)]}` }}
        onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </Card>
  );
}
