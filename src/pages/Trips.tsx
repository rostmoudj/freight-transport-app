import { Icon } from "../lib/icons";
import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { dmy, int, money, num, today } from "../lib/fmt";
import { fetchAll, must, sb } from "../lib/supabase";
import { StampIcon } from "../lib/stamp";
import { Badge, Btn, Empty, ErrorBox, Field, Loading, Modal, Page, Stat, toast, useAsync } from "../lib/ui";

const EXP: Record<string, string> = { fuel: "وقود", food: "إطعام", road: "طريق", repair: "تصليح", other: "أخرى" };

export default function Trips() {
  const { can, profile } = useAuth();
  const all = can("trips.view_all");
  const [driver, setDriver] = useState("");
  const [open, setOpen] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const { data, loading, error, reload } = useAsync(async () => {
    const [t, d] = await Promise.all([
      fetchAll(() => sb.from("v_trips").select("*").order("start_date", { ascending: false }).order("id")).then((data) => ({ data, error: null })),
      sb.rpc("staff_list"),
    ]);
    return { trips: must(t), drivers: (must(d) as any[]).filter((e) => e.job === "driver") };
  }, []);
  const rows = (data?.trips ?? []).filter((t: any) => !driver || t.driver_id === driver);
  const sum = (k: string) => rows.reduce((s: number, t: any) => s + Number(t[k] ?? 0), 0);

  return (
    <Page title={!all ? "رحلاتي" : "حسابات السائقين"} actions={can("trips.create") && <button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size="sm" /> رحلة</button>}>
      <div className="grid c4" style={{ marginBottom: 14 }}>
        <Stat icon="pin" tone="info" label="الكيلومترات" value={<span className="ltr">{int(sum("km"))}</span>} />
        <Stat label="مستحق المسافة" value={money(sum("km_amount"))} icon="truck" tone="violet" />
        <Stat label="مصاريف الطريق" value={money(sum("expenses"))} tone="warn" icon="coins" />
        <Stat label="الصافي للسائقين" value={money(sum("net_due"))} tone="ok" icon="banknote" />
      </div>
      {all && (
        <div className="toolbar">
          <select value={driver} onChange={(e) => setDriver(e.target.value)} style={{ maxWidth: 260 }}>
            <option value="">كل السائقين</option>{(data?.drivers ?? []).map((d: any) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
          </select>
        </div>
      )}
      <ErrorBox msg={error} />
      {loading ? <Loading /> : rows.length === 0 ? <Empty>لا توجد حسابات سائقين.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th>التاريخ</th><th>السائق</th><th>الشاحنة</th><th className="num">المسافة (كلم)</th><th className="num">سعر الكيلومتر</th>
            <th className="num">مستحق المسافة</th><th className="num">سلفة الطريق</th><th className="num">المصاريف</th><th className="num">المتبقي من الطريق</th><th className="num">الصافي</th><th>الحالة</th><th className="stamp-col no-print" aria-label="الإنشاء والتعديل" /></tr></thead>
          <tbody>{rows.map((t: any) => (
            <tr key={t.id} className="click" onClick={() => setOpen(t)}>
              <td className="ltr">{dmy(t.start_date)}</td><td>{t.driver_name}</td><td>{t.vehicle ?? "—"}</td>
              <td className="num">{int(t.km)}</td><td className="num">{t.km !== null ? t.km_rate : "—"}</td>
              <td className="num">{money(t.km_amount)}</td><td className="num">{money(t.road_advance)}</td>
              <td className="num">{money(t.expenses)}</td><td className={`num ${t.road_left < 0 ? "neg" : ""}`}>{money(t.road_left)}</td>
              <td className="num"><b>{money(t.net_due)}</b></td>
              <td>{t.status === "done" ? <Badge tone="ok">منتهية</Badge> : <Badge tone="warn">جارية</Badge>}</td>
              <td className="stamp-col no-print" onClick={(ev) => ev.stopPropagation()}><StampIcon table="trips" id={t.id} title={`حساب ${t.driver_name ?? "السائق"}`} /></td>
            </tr>))}
          </tbody>
        </table></div>
      )}
      {open && <TripDetail trip={open} onClose={() => setOpen(null)} onChanged={() => { reload(); }} />}
      {adding && <TripForm drivers={(data?.drivers ?? []).filter((d: any) => d.is_active)} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </Page>
  );
}

export function TripForm({ drivers, onClose, onSaved, manifestId, preset }: { drivers: any[]; onClose: () => void; onSaved: () => void; manifestId?: string; preset?: any }) {
  const { profile, settings } = useAuth();
  const [vehicles, setVehicles] = useState<any[]>([]);
  useEffect(() => { sb.from("vehicles").select("*").eq("is_active", true).order("code").then((r) => setVehicles(r.data ?? [])); }, []);
  const rates: number[] = Array.isArray(settings.km_rates) && settings.km_rates.length ? settings.km_rates : [7.5, 8.5];
  const [f, setF] = useState<any>({ start_date: today(), driver_id: drivers[0]?.id ?? "", vehicle_id: "", route: settings.trip_default_route,
    km_start: "", km_rate: String(settings.km_rate_default), road_advance: String(settings.trip_road_advance),
    ...Object.fromEntries(Object.entries(preset ?? {}).filter(([, v]) => v)) });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      if (!f.driver_id) throw new Error("اختر السائق");
      if (num(f.road_advance) < 0 || num(f.km_start) < 0) throw new Error("لا تُقبل القيم السالبة");
      must(await sb.from("trips").insert({ start_date: f.start_date, driver_id: f.driver_id, vehicle_id: f.vehicle_id || null, route: f.route,
        km_start: f.km_start === "" ? null : num(f.km_start), km_rate: num(f.km_rate), road_advance: num(f.road_advance), manifest_id: manifestId ?? null, created_by: profile?.user_id }));
      toast("تم ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="رحلة جديدة" onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label="التاريخ"><input type="date" value={f.start_date} onChange={s("start_date")} /></Field>
        <Field label="السائق"><select value={f.driver_id} onChange={s("driver_id")}>{drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select></Field>
        <Field label="الشاحنة"><select value={f.vehicle_id} onChange={s("vehicle_id")}><option value="">—</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.code}</option>)}</select></Field>
        <Field label="الطريق"><input value={f.route} onChange={s("route")} /></Field>
        <Field label="عداد الانطلاق (كلم)"><input className="num" inputMode="numeric" value={f.km_start} onChange={s("km_start")} /></Field>
        <Field label="سعر الكيلومتر"><select value={f.km_rate} onChange={s("km_rate")}>{rates.map((r) => <option key={r} value={String(r)}>{r}</option>)}</select></Field>
        <Field label="سلفة الطريق (المبلغ المسلَّم للسائق)"><input className="num" inputMode="decimal" value={f.road_advance} onChange={s("road_advance")} /></Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn onClick={save}>حفظ</Btn></div>
    </Modal>
  );
}

export function TripDetail({ trip, onClose, onChanged }: { trip: any; onClose: () => void; onChanged: () => void }) {
  const { can, profile } = useAuth();
  const isStaff = can("trips.edit");
  const canEdit = isStaff || (can("trips.own") && trip.driver_id === profile?.employee_id && trip.status === "open");
  const [t, setT] = useState<any>(trip);
  const [kmEnd, setKmEnd] = useState(trip.km_end ?? "");
  const [ex, setEx] = useState({ category: "fuel", amount: "", place: "", note: "" });
  const { data, reload } = useAsync(async () => must(await sb.from("trip_expenses").select("*").eq("trip_id", trip.id).order("created_at")), [trip.id]);
  async function refresh() { const r = await sb.from("v_trips").select("*").eq("id", trip.id).single(); if (r.data) setT(r.data); reload(); onChanged(); }
  async function addExp() {
    try { const a = num(ex.amount); if (a <= 0) throw new Error("المبلغ غير صحيح");
      must(await sb.from("trip_expenses").insert({ trip_id: trip.id, category: ex.category, amount: a, place: ex.place || null, note: ex.note || null }));
      setEx({ ...ex, amount: "", place: "", note: "" }); refresh(); } catch (e) { toast((e as Error).message, "bad"); }
  }
  async function finish() {
    try {
      const ke = kmEnd === "" ? null : num(kmEnd);
      if (ke !== null && t.km_start !== null && ke < Number(t.km_start)) throw new Error("عداد الوصول أصغر من عداد الانطلاق");
      must(await sb.from("trips").update({ km_end: ke, end_date: today(), status: isStaff ? "done" : t.status }).eq("id", trip.id)); toast("تم ✓"); refresh(); }
    catch (e) { toast((e as Error).message, "bad"); }
  }
  return (
    <Modal title={`رحلة ${t.driver_name} — ${dmy(t.start_date)}`} onClose={onClose} wide>
      <div className="page-stamp no-print"><StampIcon table="trips" id={t.id} title={`حساب ${t.driver_name ?? "السائق"}`} /> <span className="muted small">من أنشأ هذا الحساب ومن عدّله</span></div>
      <div className="grid c4" style={{ marginBottom: 12 }}>
        <Stat label="المسافة المقطوعة (كلم)" value={int(t.km)} sub={`العداد: من ${t.km_start != null ? int(t.km_start) : "؟"} إلى ${t.km_end != null ? int(t.km_end) : "؟"}`} />
        <Stat label="مستحق المسافة" value={money(t.km_amount)} sub={`× ${t.km_rate}`} />
        <Stat label="المتبقي من مصاريف الطريق" value={money(t.road_left)} tone={t.road_left < 0 ? "bad" : "ok"} />
        <Stat label="الصافي للسائق" value={money(t.net_due)} tone="ok" sub={t.recorded_net !== null ? `في الملف: ${money(t.recorded_net)}` : undefined} />
      </div>
      {(t.adjustments ?? []).length > 0 && (
        <div className="alert info small">سطور إضافية من الملف: {t.adjustments.map((a: any, i: number) => <span key={i}>{i > 0 && " · "}{a.label}{a.amount !== null && <> (<span className="ltr">{money(a.amount)}</span>)</>}</span>)}</div>
      )}
      <table>
        <thead><tr><th>المصروف</th><th>المكان / الملاحظة</th><th className="num">المبلغ</th><th className="stamp-col no-print" aria-label="الإنشاء والتعديل" /></tr></thead>
        <tbody>{(data ?? []).map((e: any) => (
          <tr key={e.id}><td>{EXP[e.category]}</td><td>{[e.place, e.note].filter(Boolean).join(" — ")}</td><td className="num">{money(e.amount)}</td><td className="stamp-col no-print"><StampIcon table="trip_expenses" id={e.id} row={e} title={EXP[e.category]} /></td></tr>))}
        </tbody>
        <tfoot><tr><td colSpan={2}>سلفة الطريق: <span className="ltr">{money(t.road_advance)}</span></td><td className="num">{money(t.expenses)}</td><td /></tr></tfoot>
      </table>
      {canEdit && (<>
        <div className="row" style={{ marginTop: 12 }}>
          <select aria-label="نوع المصروف" value={ex.category} onChange={(e) => setEx({ ...ex, category: e.target.value })} style={{ width: 110 }}>
            {Object.entries(EXP).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input className="num" inputMode="decimal" aria-label="مبلغ المصروف" placeholder="المبلغ" value={ex.amount} onChange={(e) => setEx({ ...ex, amount: e.target.value })} style={{ width: 110 }} />
          <input aria-label="المكان أو ملاحظة" placeholder="المكان / ملاحظة" value={ex.place} onChange={(e) => setEx({ ...ex, place: e.target.value })} style={{ flex: 1 }} />
          <Btn onClick={addExp}><Icon name="plus" size="sm" /> مصروف</Btn>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <Field label="عداد الوصول (كلم)"><input className="num" inputMode="numeric" value={kmEnd} onChange={(e) => setKmEnd(e.target.value)} style={{ width: 150 }} /></Field>
          <Btn className="btn green" onClick={finish} style={{ alignSelf: "flex-end" }}>{isStaff ? "إنهاء الرحلة" : "حفظ عداد الوصول"}</Btn>
        </div>
      </>)}
    </Modal>
  );
}
