import { Icon } from "../lib/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { dmy, money, norm, num, PAY_MODES, route, today } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { Badge, ErrorBox, Field, Loading, Page, toast } from "../lib/ui";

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

  const set = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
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
      if (!head.number) throw new Error("رقم القائمة مطلوب");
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
          toast(`الرقم كان مستعملًا، فأُعطيت القائمة الرقم ${payload.number}`);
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
      toast("تم الحفظ ✓");
      if (isNew) nav(`/manifests/${mid}`, { replace: true });
      else await loadManifest(mid);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  async function remove() {
    if (!confirm("حذف القائمة وجميع طرودها؟ تُحذف معها القيود التي أنشأها التطبيق على حسابات الزبائن.")) return;
    try { must(await sb.from("manifests").delete().eq("id", id!)); toast("تم الحذف"); nav("/manifests"); }
    catch (e) { setErr((e as Error).message); }
  }

  if (loading) return <Loading />;
  const ro = !canWrite || locked;

  return (
    <Page
      title={isNew ? "قائمة جديدة" : `القائمة رقم ${head.number}`}
      actions={<>
        {!isNew && <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size="sm" /> طباعة</button>}
        {!isNew && can("manifests.delete") && <button className="btn ghost" onClick={remove}>حذف</button>}
        {!ro && <button className="btn" onClick={save} disabled={busy}>{busy ? <><span className="spinner sm" /> جارٍ الحفظ</> : "حفظ"}</button>}
      </>}
    >
      <div className="print-only">
        <h2 style={{ margin: 0 }}>Trans Speed · نقل البضائع حلوى</h2>
        <p>القائمة رقم <b className="ltr">{head.number}</b> — {dmy(head.manifest_date)} — {route(Number(head.from_depot), Number(head.to_depot))}
          {head.vehicle_id && ` — ${vehicles.find((v) => v.id === head.vehicle_id)?.code ?? ""}`}</p>
      </div>
      <ErrorBox msg={err} />
      {locked && <div className="alert warn no-print">هذه القائمة مقفلة لأنها أقدم من {lockDays} يومًا. يمكن تعديلها لمن يملك صلاحية «تعديل القوائم المقفلة».</div>}
      <div className="card no-print" style={{ marginBottom: 14 }}>
        <fieldset disabled={ro} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="form" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <Field label="رقم القائمة"><input className="num" inputMode="numeric" value={head.number} onChange={(e) => setHead({ ...head, number: e.target.value.replace(/\D/g, "") })} /></Field>
            <Field label="التاريخ"><input type="date" value={head.manifest_date} onChange={(e) => setHead({ ...head, manifest_date: e.target.value })} /></Field>
            <Field label="الاتجاه">
              <select value={`${head.from_depot}-${head.to_depot}`} onChange={(e) => { const [f, t] = e.target.value.split("-"); setHead({ ...head, from_depot: Number(f), to_depot: Number(t) }); }}>
                <option value="1-2">من القرارة إلى الجزائر</option><option value="2-1">من الجزائر إلى القرارة</option>
              </select>
            </Field>
            <Field label="النوع">
              <select value={head.kind} onChange={(e) => setHead({ ...head, kind: e.target.value })}>
                <option value="regular">عادية (شاحنة الشركة)</option><option value="public">نقل عمومي</option><option value="course">رحلة خاصة</option>
              </select>
            </Field>
            {head.kind === "public" ? (<>
              <Field label="اسم الناقل"><input value={head.carrier_name} onChange={(e) => setHead({ ...head, carrier_name: e.target.value })} /></Field>
              <Field label="نسبة العمولة بالمئة" hint="مثال: 25"><input className="num" inputMode="decimal" value={head.commission_rate} onChange={(e) => setHead({ ...head, commission_rate: e.target.value })} /></Field>
            </>) : (<>
              <Field label="الشاحنة">
                <select value={head.vehicle_id} onChange={(e) => setHead({ ...head, vehicle_id: e.target.value })}>
                  <option value="">—</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.code}</option>)}
                </select>
              </Field>
              <Field label="السائق">
                <select value={head.driver_id} onChange={(e) => setHead({ ...head, driver_id: e.target.value })}>
                  <option value="">—</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                </select>
              </Field>
            </>)}
            <Field label="الحالة">
              <select value={head.status} onChange={(e) => setHead({ ...head, status: e.target.value })}>
                <option value="open">مفتوحة</option><option value="loaded">محملة</option><option value="arrived">وصلت</option><option value="closed">مغلقة</option>
              </select>
            </Field>
            <Field label="ملاحظات"><input value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} /></Field>
          </div>
        </fieldset>
      </div>

      {datalist}
      <div className="table-wrap lines-table keep">
        <table>
          <thead>
            <tr><th>#</th><th style={{ minWidth: 190 }}>الاسم</th><th>العدد</th><th style={{ minWidth: 150 }}>التفاصيل</th>
              <th className="num">المبلغ</th><th style={{ minWidth: 180 }}>الدفع</th><th>ملاحظة الدفع</th><th>الهاتف</th><th>سُلِّم</th><th className="no-print" /></tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.id ?? `n${i}`}>
                <td className="num muted">{i + 1}</td>
                <td>
                  <input list="clients" aria-label={`اسم الزبون، السطر ${i + 1}`} value={l.client_name} disabled={ro} onChange={(e) => set(i, { client_name: e.target.value })} />
                  {l.client_name && !l.client_id && <small className="muted">زبون جديد</small>}
                </td>
                <td><input aria-label="العدد" value={l.qty_text} disabled={ro} onChange={(e) => set(i, { qty_text: e.target.value })} style={{ width: 70 }} /></td>
                <td><input aria-label="التفاصيل" value={l.details} disabled={ro} onChange={(e) => set(i, { details: e.target.value })} /></td>
                <td><input className="num" inputMode="decimal" aria-label="المبلغ" value={l.amount} disabled={ro} onChange={(e) => set(i, { amount: e.target.value })} style={{ width: 100 }} /></td>
                <td>
                  <select aria-label="طريقة الدفع" value={l.pay_mode} disabled={ro} onChange={(e) => set(i, { pay_mode: e.target.value })}>
                    {Object.entries(PAY_MODES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                  {(l.pay_mode === "destination" || l.pay_mode === "unpaid") && (
                    <input className="num" inputMode="decimal" aria-label="المبلغ المدفوع" placeholder="المدفوع" value={l.paid_amount} disabled={ro} onChange={(e) => set(i, { paid_amount: e.target.value })} style={{ marginTop: 4 }} />
                  )}
                </td>
                <td><input aria-label="ملاحظة الدفع" value={l.pay_note} disabled={ro} onChange={(e) => set(i, { pay_note: e.target.value })} style={{ width: 110 }} /></td>
                <td><input className="num" inputMode="tel" aria-label="الهاتف" value={l.phone} disabled={ro} onChange={(e) => set(i, { phone: e.target.value })} style={{ width: 120 }} /></td>
                <td style={{ textAlign: "center" }}><input type="checkbox" aria-label="سُلِّم" checked={l.delivered} disabled={ro} onChange={(e) => set(i, { delivered: e.target.checked })} style={{ width: 20, height: 20 }} /></td>
                <td className="no-print">
                  {!ro && (l.client_name || l.amount) && (
                    <button className="icon-btn" title="حذف السطر" aria-label="حذف السطر" onClick={() => { if (l.id) setRemoved((r) => [...r, l.id!]); setLines((ls) => ls.filter((_, k) => k !== i)); }}><Icon name="x" size="sm" /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={4}>عدد الطرود: {filled.length}</td><td className="num">{money(total)}</td>
              <td colSpan={5}>
                {Object.entries(PAY_MODES).map(([k, v]) => {
                  const s = filled.filter((l) => l.pay_mode === k).reduce((a, l) => a + num(l.amount), 0);
                  return s ? <span key={k} style={{ marginInlineEnd: 10 }}><Badge tone={v.tone}>{v.label}: <span className="ltr">{money(s)}</span></Badge></span> : null;
                })}
                {commission !== null && <Badge tone="info">العمولة: <span className="ltr">{money(commission)}</span></Badge>}
              </td></tr>
          </tfoot>
        </table>
      </div>
    </Page>
  );
}
