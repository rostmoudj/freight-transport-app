import { Icon } from "../lib/icons";
import { useEffect, useMemo, useState } from "react";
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
const blank = (n: number): Line => ({
  line_no: n, client_id: null, client_name: "", phone: "", qty_text: "", details: "", amount: "",
  pay_mode: "origin", paid_amount: "", pay_note: "", delivered: false,
});
const qtyOf = (t: string) => (t.match(/\d+(\.\d+)?/g) ?? []).reduce((s, x) => s + Number(x), 0) || null;

export default function ManifestEdit() {
  const { id } = useParams();
  const isNew = id === "new";
  const nav = useNavigate();
  const { isStaff, profile } = useAuth();
  const isStaffNow = isStaff;
  const [head, setHead] = useState<any>({
    number: "", manifest_date: today(), from_depot: profile?.depot_id ?? 1, to_depot: profile?.depot_id === 2 ? 1 : 2,
    vehicle_id: "", driver_id: "", kind: "regular", status: "open", notes: "", carrier_name: "", commission_rate: "",
  });
  const [lines, setLines] = useState<Line[]>([blank(1)]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [clients, setClients] = useState<{ id: string; name: string; phone: string | null; norm_name: string | null; has_account: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [v, d, c] = await Promise.all([
          sb.from("vehicles").select("*").eq("is_active", true).order("code"),
          sb.from("employees").select("id,full_name").eq("job", "driver").eq("is_active", true).order("full_name"),
          fetchAll(() => sb.from("clients").select("id,name,phone,norm_name,has_account").eq("is_active", true).order("id")).then((data) => ({ data })),
        ]);
        setVehicles(v.data ?? []); setDrivers(d.data ?? []); setClients((c.data as any) ?? []);
        if (!isNew) {
          const m = must(await sb.from("manifests").select("*").eq("id", id!).single());
          setHead({ ...m, vehicle_id: m.vehicle_id ?? "", driver_id: m.driver_id ?? "", notes: m.notes ?? "",
            carrier_name: m.carrier_name ?? "", commission_rate: m.commission_rate ?? "" });
          const it = must(await sb.from("manifest_items").select("*").eq("manifest_id", id!).order("line_no"));
          setLines(it.length ? it.map((x: any) => ({
            ...x, phone: x.phone ?? "", qty_text: x.qty_text ?? "", details: x.details ?? "",
            amount: String(x.amount ?? ""), paid_amount: String(x.paid_amount ?? ""), pay_note: x.pay_note ?? "",
          })).concat(isStaffNow ? [blank(it.length + 1)] : []) : [blank(1)]);
        } else {
          setHead((h: any) => ({ ...h, number: "" }));
        }
      } catch (e) { setErr((e as Error).message); }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // new manifest: next free number for the chosen direction
  useEffect(() => {
    if (!isNew) return;
    sb.from("manifests").select("number").eq("from_depot", Number(head.from_depot)).order("number", { ascending: false }).limit(1)
      .then((r) => setHead((h: any) => ({ ...h, number: r.data?.[0] ? r.data[0].number + 1 : h.number })));
  }, [isNew, head.from_depot]);

  const byNorm = useMemo(() => {
    const m = new Map<string, (typeof clients)[number]>();
    clients.forEach((c) => m.set(c.norm_name ?? norm(c.name), c));
    return m;
  }, [clients]);

  const set = (i: number, patch: Partial<Line>) =>
    setLines((ls) => {
      const next = ls.map((l, k) => (k === i ? { ...l, ...patch } : l));
      if (patch.client_name !== undefined) {
        const c = byNorm.get(norm(patch.client_name));
        next[i].client_id = c?.id ?? null;
        if (c?.phone && !next[i].phone) next[i].phone = c.phone;
        if (c?.has_account && next[i].pay_mode === "origin" && !next[i].amount) next[i].pay_mode = "account";
      }
      if (i === next.length - 1 && (next[i].client_name || next[i].amount)) next.push(blank(next.length + 1));
      return next;
    });

  const filled = lines.filter((l) => l.client_name.trim() || num(l.amount));
  const total = filled.reduce((s, l) => s + num(l.amount), 0);
  const commission = head.kind === "public" && head.commission_rate ? Math.round(total * Number(head.commission_rate) * 100) / 100 : null;

  async function save() {
    setBusy(true); setErr(null);
    try {
      if (!head.number) throw new Error("رقم القائمة مطلوب");
      const payload = {
        number: Number(head.number), manifest_date: head.manifest_date, from_depot: Number(head.from_depot), to_depot: Number(head.to_depot),
        vehicle_id: head.vehicle_id || null, driver_id: head.driver_id || null, kind: head.kind, status: head.status,
        notes: head.notes || null, carrier_name: head.carrier_name || null,
        commission_rate: head.commission_rate === "" ? null : Number(head.commission_rate), commission,
      };
      let mid = id!;
      if (isNew) {
        const r = must(await sb.from("manifests").insert({ ...payload, created_by: profile?.user_id }).select("id").single());
        mid = r.id;
      } else must(await sb.from("manifests").update(payload).eq("id", mid));

      // create unknown clients
      const missing = filled.filter((l) => !l.client_id && l.client_name.trim());
      for (const l of missing) {
        const key = norm(l.client_name);
        let c = byNorm.get(key);
        if (!c) {
          c = must(await sb.from("clients").insert({ name: l.client_name.trim(), phone: l.phone || null, norm_name: key }).select("id,name,phone,norm_name,has_account").single()) as any;
          byNorm.set(key, c!);
        }
        l.client_id = c!.id;
      }
      if (removed.length) must(await sb.from("manifest_items").delete().in("id", removed));
      const rows = filled.map((l, k) => ({
        ...(l.id ? { id: l.id } : {}), manifest_id: mid, line_no: k + 1, client_id: l.client_id, client_name: l.client_name.trim() || "—",
        phone: l.phone || null, qty_text: l.qty_text || null, qty: qtyOf(l.qty_text), details: l.details || null,
        amount: num(l.amount), pay_mode: l.pay_mode,
        paid_amount: l.pay_mode === "origin" ? num(l.amount) : num(l.paid_amount),
        pay_note: l.pay_note || null, delivered: l.delivered,
        delivered_at: l.delivered ? ((l as any).delivered_at ?? new Date().toISOString()) : null,
      }));
      // two passes avoid unique(line_no) clashes when lines are reordered
      const existing = rows.filter((r) => r.id);
      if (existing.length) must(await sb.from("manifest_items").upsert(existing.map((r, k) => ({ ...r, line_no: 100000 + k }))));
      if (existing.length) must(await sb.from("manifest_items").upsert(existing));
      const fresh = rows.filter((r) => !r.id);
      let inserted: any[] = [];
      if (fresh.length) inserted = must(await sb.from("manifest_items").insert(fresh).select("id,line_no"));

      // «على الحساب» lines → client ledger (rebuild for this manifest)
      const ids = [...existing.map((r) => r.id), ...inserted.map((r) => r.id)];
      if (ids.length) must(await sb.from("client_ledger").delete().in("manifest_item_id", ids));
      const allSaved = [...existing, ...fresh.map((r) => ({ ...r, id: inserted.find((x) => x.line_no === r.line_no)?.id }))];
      const ledger = allSaved.filter((r) => r.pay_mode === "account" && r.client_id && r.amount).map((r) => ({
        client_id: r.client_id, entry_date: payload.manifest_date, kind: "charge", description: r.details,
        qty_text: r.qty_text, ref: `${payload.number}/${r.line_no}`, amount: r.amount, manifest_item_id: r.id, depot_id: payload.from_depot,
      }));
      if (ledger.length) must(await sb.from("client_ledger").insert(ledger));
      toast("تم الحفظ ✓");
      if (isNew) nav(`/manifests/${mid}`, { replace: true }); else setRemoved([]);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  async function remove() {
    if (!confirm("حذف القائمة وكل الكوليات تاعها؟")) return;
    try { must(await sb.from("manifests").delete().eq("id", id!)); toast("تم الحذف"); nav("/manifests"); }
    catch (e) { setErr((e as Error).message); }
  }

  if (loading) return <Loading />;
  const ro = !isStaff;

  return (
    <Page
      title={isNew ? "قائمة جديدة" : `القائمة رقم ${head.number}`}
      actions={<>
        {!isNew && <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size="sm" /> طباعة</button>}
        {!isNew && profile?.role === "admin" && <button className="btn ghost" onClick={remove}>حذف</button>}
        {!ro && <button className="btn" onClick={save} disabled={busy}>{busy ? "…" : "حفظ"}</button>}
      </>}
    >
      <div className="print-only">
        <h2 style={{ margin: 0 }}>Trans Speed · نقل البضائع حلوى</h2>
        <p>القائمة رقم <b className="ltr">{head.number}</b> — {dmy(head.manifest_date)} — {route(Number(head.from_depot), Number(head.to_depot))}
          {head.vehicle_id && ` — ${vehicles.find((v) => v.id === head.vehicle_id)?.code ?? ""}`}</p>
      </div>
      <ErrorBox msg={err} />
      <div className="card no-print" style={{ marginBottom: 14 }}>
        <fieldset disabled={ro} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="form" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <Field label="رقم القائمة"><input className="num" value={head.number} onChange={(e) => setHead({ ...head, number: e.target.value.replace(/\D/g, "") })} /></Field>
            <Field label="التاريخ"><input type="date" value={head.manifest_date} onChange={(e) => setHead({ ...head, manifest_date: e.target.value })} /></Field>
            <Field label="الاتجاه">
              <select value={`${head.from_depot}-${head.to_depot}`} onChange={(e) => { const [f, t] = e.target.value.split("-"); setHead({ ...head, from_depot: Number(f), to_depot: Number(t) }); }}>
                <option value="1-2">القرارة ← الجزائر</option><option value="2-1">الجزائر ← القرارة</option>
              </select>
            </Field>
            <Field label="النوع">
              <select value={head.kind} onChange={(e) => setHead({ ...head, kind: e.target.value })}>
                <option value="regular">عادية (كاميو الشركة)</option><option value="public">نقل عمومي</option><option value="course">كورسة</option>
              </select>
            </Field>
            {head.kind === "public" ? (<>
              <Field label="اسم الناقل"><input value={head.carrier_name} onChange={(e) => setHead({ ...head, carrier_name: e.target.value })} /></Field>
              <Field label="نسبة العمولة" hint="0.25 = 25%"><input className="num" value={head.commission_rate} onChange={(e) => setHead({ ...head, commission_rate: e.target.value })} /></Field>
            </>) : (<>
              <Field label="الكاميو">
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

      <datalist id="clients">{clients.slice(0, 5000).map((c) => <option key={c.id} value={c.name} />)}</datalist>
      <div className="table-wrap lines-table keep">
        <table>
          <thead>
            <tr><th>#</th><th style={{ minWidth: 190 }}>الإسم</th><th>العدد</th><th style={{ minWidth: 150 }}>التفاصيل</th>
              <th className="num">المبلغ</th><th style={{ minWidth: 180 }}>الدفع</th><th>ملاحظة الدفع</th><th>الهاتف</th><th>وزعت</th><th className="no-print" /></tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.id ?? `n${i}`}>
                <td className="num muted">{i + 1}</td>
                <td>
                  <input list="clients" value={l.client_name} disabled={ro} onChange={(e) => set(i, { client_name: e.target.value })} />
                  {l.client_name && !l.client_id && <small className="muted">زبون جديد</small>}
                </td>
                <td><input value={l.qty_text} disabled={ro} onChange={(e) => set(i, { qty_text: e.target.value })} style={{ width: 70 }} /></td>
                <td><input value={l.details} disabled={ro} onChange={(e) => set(i, { details: e.target.value })} /></td>
                <td><input className="num" inputMode="decimal" value={l.amount} disabled={ro} onChange={(e) => set(i, { amount: e.target.value })} style={{ width: 100 }} /></td>
                <td>
                  <select value={l.pay_mode} disabled={ro} onChange={(e) => set(i, { pay_mode: e.target.value })}>
                    {Object.entries(PAY_MODES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                  {(l.pay_mode === "destination" || l.pay_mode === "unpaid") && (
                    <input className="num" placeholder="المدفوع" value={l.paid_amount} disabled={ro} onChange={(e) => set(i, { paid_amount: e.target.value })} style={{ marginTop: 4 }} />
                  )}
                </td>
                <td><input value={l.pay_note} disabled={ro} onChange={(e) => set(i, { pay_note: e.target.value })} style={{ width: 110 }} /></td>
                <td><input className="num" value={l.phone} disabled={ro} onChange={(e) => set(i, { phone: e.target.value })} style={{ width: 120 }} /></td>
                <td style={{ textAlign: "center" }}><input type="checkbox" checked={l.delivered} disabled={ro} onChange={(e) => set(i, { delivered: e.target.checked })} style={{ width: 20, height: 20 }} /></td>
                <td className="no-print">
                  {!ro && (l.client_name || l.amount) && (
                    <button className="icon-btn" title="حذف السطر" onClick={() => { if (l.id) setRemoved((r) => [...r, l.id!]); setLines((ls) => ls.filter((_, k) => k !== i)); }}><Icon name="x" size="sm" /></button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={4}>{filled.length} كولي</td><td className="num">{money(total)}</td>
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
