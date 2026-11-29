import { Icon } from "../lib/icons";
import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { DEPOTS, PAY_MODES, ROLES, num, phone } from "../lib/fmt";
import { DEFAULT_SETTINGS, EDITABLE_ROLES, PERM_GROUPS, type Settings as S } from "../lib/perms";
import { must, sb, usersFn } from "../lib/supabase";
import { attempt, Badge, Btn, Card, ErrorBox, Field, Loading, Modal, Page, toast, useAsync } from "../lib/ui";

type Tab = "general" | "manifests" | "trips" | "cash" | "security" | "users" | "perms" | "vehicles";

export default function Settings() {
  const { profile, can } = useAuth();
  const isAdmin = profile?.role === "admin";
  const tabs: [Tab, string, boolean][] = [
    ["general", "معلومات الشركة", true],
    ["manifests", "الرحلات والزبائن", true],
    ["trips", "الرحلات", true],
    ["cash", "الصناديق والحوالات", true],
    ["security", "الديون والأمان", true],
    ["users", "المستخدمون", isAdmin],
    ["perms", "الصلاحيات", true],
    ["vehicles", "الشاحنات", true],
  ];
  const [tab, setTab] = useState<Tab>("general");
  const visible = tabs.filter((t) => t[2]);

  return (
    <Page title="الإعدادات">
      {!can("settings.edit") && <div className="alert info">يمكنك الاطلاع على الإعدادات فقط. التعديل لمن يملك صلاحية «تعديل الإعدادات العامة».</div>}
      <div className="toolbar"><div className="seg">
        {visible.map(([k, l]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}
      </div></div>
      {tab === "users" ? <Users /> : tab === "perms" ? <Permissions /> : tab === "vehicles" ? <Vehicles /> : <GeneralSettings tab={tab} />}
    </Page>
  );
}

/* ------------------------------------------------------------------ general settings */
function GeneralSettings({ tab }: { tab: Tab }) {
  const { settings, reloadSettings, can } = useAuth();
  const ro = !can("settings.edit");
  const [f, setF] = useState<S>(settings);
  const [ratesText, setRatesText] = useState((settings.km_rates ?? []).join("، "));
  const [touched, setTouched] = useState(0);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  useEffect(() => { if (!touched) { setF(settings); setRatesText((settings.km_rates ?? []).join("، ")); } }, [settings]);
  // autosave a moment after the last change
  useEffect(() => {
    if (!touched || ro) return;
    const t = window.setTimeout(() => { save(); }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touched]);
  const mark = () => setTouched((x) => x + 1);
  const set = <K extends keyof S>(k: K, v: S[K]) => { setF({ ...f, [k]: v }); mark(); };
  const co = (k: keyof S["company"]) => ({ value: f.company[k] ?? "", disabled: ro,
    onChange: (e: any) => { setF({ ...f, company: { ...f.company, [k]: e.target.value } }); mark(); } });
  const n = (k: keyof S, mode: "decimal" | "numeric" = "decimal") => ({ className: "num", inputMode: mode, disabled: ro,
    value: String(f[k] ?? ""), onChange: (e: any) => { setF({ ...f, [k]: e.target.value }); mark(); } });
  const yes = (k: keyof S) => (
    <select disabled={ro} value={f[k] ? "1" : "0"} onChange={(e) => { setF({ ...f, [k]: e.target.value === "1" }); mark(); }}>
      <option value="1">نعم</option><option value="0">لا</option></select>);

  async function save() {
    const rates = ratesText.split(/[،,\s]+/).map((x) => num(x)).filter((x) => x > 0);
    const out: Record<string, unknown> = {
      company: f.company,
      manifest_lock_days: Math.max(0, Math.round(num(f.manifest_lock_days))),
      manifest_default_pay_mode: f.manifest_default_pay_mode,
      manifest_default_commission: num(f.manifest_default_commission) > 1 ? num(f.manifest_default_commission) / 100 : num(f.manifest_default_commission),
      client_phone_required: !!f.client_phone_required,
      km_rate_default: num(f.km_rate_default),
      km_rates: rates.length ? rates : DEFAULT_SETTINGS.km_rates,
      trip_road_advance: num(f.trip_road_advance),
      trip_default_route: f.trip_default_route,
      transfer_commission_rate: num(f.transfer_commission_rate) >= 1 ? num(f.transfer_commission_rate) / 100 : num(f.transfer_commission_rate),
      transfer_commission_min: num(f.transfer_commission_min),
      cash_block_negative: !!f.cash_block_negative,
      cash_large_expense: num(f.cash_large_expense),
      cash_count_tolerance: num(f.cash_count_tolerance),
      debt_overdue_days: Math.max(0, Math.round(num(f.debt_overdue_days))),
      idle_logout_minutes: Math.max(0, Math.round(num(f.idle_logout_minutes))),
    };
    if (Object.values(out).some((v) => typeof v === "number" && (v < 0 || !Number.isFinite(v)))) { toast("لا تُقبل القيم السالبة", "bad"); return; }
    setState("saving");
    if (!(out.km_rates as number[]).includes(out.km_rate_default as number)) (out.km_rates as number[]).unshift(out.km_rate_default as number);
    const ok = await attempt(async () => must(await sb.from("settings").upsert(Object.entries(out).map(([key, value]) => ({ key, value })))));
    setState(ok ? "saved" : "idle");
    if (ok) await reloadSettings();
  }

  return (
    <Card>
      {tab === "general" && <div className="form">
        <Field label="اسم الشركة بالعربية"><input {...co("name_ar")} /></Field>
        <Field label="اسم الشركة بالحروف اللاتينية"><input className="ltr" {...co("name_lat")} /></Field>
        <Field label="الهاتف 1"><input className="num" inputMode="tel" {...co("phone1")} /></Field>
        <Field label="الهاتف 2"><input className="num" inputMode="tel" {...co("phone2")} /></Field>
        <Field label="عنوان مخزن القرارة"><input {...co("address_grr")} /></Field>
        <Field label="عنوان مخزن الجزائر"><input {...co("address_alg")} /></Field>
        <Field label="رقم السجل التجاري"><input className="ltr" {...co("rc")} /></Field>
        <Field label="رقم التعريف الجبائي"><input className="ltr" {...co("nif")} /></Field>
        <Field label="أوقات العمل"><input {...co("hours")} /></Field>
      </div>}
      {tab === "manifests" && <div className="form">
        <Field label="قفل الرحلات بعد (يوم)" hint="0 = دون قفل. بعدها لا يعدّل الرحلة إلا من يملك صلاحية «تعديل الرحلات المقفلة»"><input {...n("manifest_lock_days", "numeric")} /></Field>
        <Field label="طريقة الدفع الافتراضية للسطر الجديد">
          <select disabled={ro} value={f.manifest_default_pay_mode} onChange={(e) => set("manifest_default_pay_mode", e.target.value)}>
            {Object.entries(PAY_MODES).filter(([k]) => k !== "unknown").map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select></Field>
        <Field label="نسبة العمولة الافتراضية للنقل العمومي" hint="تُكتب كسرًا: 0.25 تعني 25 بالمئة"><input {...n("manifest_default_commission")} /></Field>
        <Field label="رقم الهاتف إجباري للزبون الجديد">{yes("client_phone_required")}</Field>
      </div>}
      {tab === "trips" && <div className="form">
        <Field label="سعر الكيلومتر الافتراضي"><input {...n("km_rate_default")} /></Field>
        <Field label="أسعار الكيلومتر المتاحة" hint="افصل بينها بفاصلة، مثال: 7.5، 8.5"><input className="num" disabled={ro} value={ratesText} onChange={(e) => { setRatesText(e.target.value); mark(); }} /></Field>
        <Field label="سلفة الطريق الافتراضية"><input {...n("trip_road_advance")} /></Field>
        <Field label="الطريق الافتراضي"><input disabled={ro} value={f.trip_default_route} onChange={(e) => set("trip_default_route", e.target.value)} /></Field>
      </div>}
      {tab === "cash" && <div className="form">
        <Field label="نسبة عمولة الحوالات" hint="تُكتب كسرًا: 0.0025 تعني 0.25 بالمئة"><input {...n("transfer_commission_rate")} /></Field>
        <Field label="أدنى عمولة للحوالة"><input {...n("transfer_commission_min")} /></Field>
        <Field label="منع المصروف الذي يتجاوز رصيد الصندوق">{yes("cash_block_negative")}</Field>
        <Field label="طلب تأكيد للمصروف الذي يبلغ" hint="0 = دون تأكيد"><input {...n("cash_large_expense")} /></Field>
        <Field label="الفرق المقبول في جرد الصندوق" hint="فرق أقل منه يُعدّ مطابقًا"><input {...n("cash_count_tolerance")} /></Field>
      </div>}
      {tab === "security" && <div className="form">
        <Field label="يُعدّ الدين متأخرًا بعد (يوم)" hint="يُميَّز في صفحة الديون. 0 = دون تمييز"><input {...n("debt_overdue_days", "numeric")} /></Field>
        <Field label="الخروج التلقائي بعد عدم النشاط (دقيقة)" hint="0 = معطّل"><input {...n("idle_logout_minutes", "numeric")} /></Field>
      </div>}
      {!ro && <div className="row" style={{ marginTop: 14 }}>
        {state === "saving" ? <span className="save-chip saving"><span className="spinner sm" /> جارٍ الحفظ…</span>
          : <span className="save-chip saved"><Icon name="saved" size="sm" /> {state === "saved" ? "حُفظت الإعدادات" : "الحفظ تلقائي عند كل تغيير"}</span>}
      </div>}
    </Card>
  );
}

/* ------------------------------------------------------------------ permissions matrix */
function Permissions() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const { data, loading, error, reload } = useAsync(async () => must(await sb.from("role_permissions").select("role,perm")), []);
  const [grid, setGrid] = useState<Set<string> | null>(null);
  useEffect(() => { if (data) setGrid(new Set((data as any[]).map((r) => `${r.role}|${r.perm}`))); }, [data]);
  if (loading || !grid) return error ? <ErrorBox msg={error} /> : <Loading />;
  // every tick is saved at once (no save button)
  const toggle = async (k: string) => {
    const [role, perm] = k.split("|");
    const on = !grid.has(k);
    const g = new Set(grid); if (on) g.add(k); else g.delete(k); setGrid(g);
    const ok = await attempt(async () => must(on ? await sb.from("role_permissions").insert({ role, perm })
      : await sb.from("role_permissions").delete().eq("role", role).eq("perm", perm)));
    if (!ok) reload(); else toast(on ? "مُنحت الصلاحية ✓" : "سُحبت الصلاحية");
  };

  return (
    <Card title="الصلاحيات حسب المنصب" extra={isAdmin && <span className="save-chip saved"><Icon name="saved" size="sm" /> تُحفظ كل خانة فور الضغط عليها</span>}>
      <p className="small muted">
        {isAdmin ? "اضغط على الخانة لمنح الصلاحية أو سحبها، وتُحفظ فورًا. المدير العام يملك جميع الصلاحيات دائمًا. تطبّق قاعدة البيانات هذه الصلاحيات نفسها، فلا يمكن تجاوزها من خارج التطبيق."
          : "هذا الجدول للاطلاع. يعدّله المدير العام وحده."}
      </p>
      <div className="table-wrap keep perm-table">
        <table>
          <thead><tr><th className="lbl">الصلاحية</th><th className="c adm">{ROLES.admin}</th>{EDITABLE_ROLES.map((r) => <th key={r} className="c">{ROLES[r]}</th>)}</tr></thead>
          <tbody>
            {PERM_GROUPS.map((g) => [
              <tr key={g.title} className="grp-row"><td colSpan={2 + EDITABLE_ROLES.length}><b>{g.title}</b></td></tr>,
              ...g.perms.map((p) => (
                <tr key={p.key}>
                  <td>{p.label}{p.hint && <div className="small muted">{p.hint}</div>}</td>
                  <td className="c adm"><input type="checkbox" checked disabled aria-label={`${p.label} — ${ROLES.admin}`} /></td>
                  {EDITABLE_ROLES.map((r) => (
                    <td key={r} className="c"><input type="checkbox" aria-label={`${p.label} — ${ROLES[r]}`} checked={grid.has(`${r}|${p.key}`)} disabled={!isAdmin}
                      onChange={() => toggle(`${r}|${p.key}`)} /></td>))}
                </tr>)),
            ])}
            <tr className="grp-row"><td colSpan={2 + EDITABLE_ROLES.length}><b>ثابتة</b></td></tr>
            <tr><td>إدارة المستخدمين والصلاحيات واستيراد البيانات</td><td className="c adm"><input type="checkbox" checked disabled aria-label="المدير العام" /></td>
              {EDITABLE_ROLES.map((r) => <td key={r} className="c"><input type="checkbox" disabled checked={false} aria-label={ROLES[r]} /></td>)}</tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ users */
function Users() {
  const { profile } = useAuth();
  const [userForm, setUserForm] = useState<any>(null);
  const [pinFor, setPinFor] = useState<any>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    const [u, e] = await Promise.all([sb.from("profiles").select("*").order("created_at"), sb.rpc("staff_list")]);
    return { users: must(u) as any[], employees: (must(e) as any[]).filter((x) => x.is_active) };
  }, []);
  if (loading) return <Loading />;
  if (!data) return <ErrorBox msg={error} />;
  return (
    <Card title="المستخدمون" extra={<button className="btn sm" onClick={() => setUserForm({})}><Icon name="plus" size="sm" /> مستخدم</button>}>
      <p className="small muted">يدخل كل مستخدم برقم هاتفه ورمز من 6 أرقام. صلاحيات كل منصب تُضبط في تبويب «الصلاحيات».</p>
      <div className="table-wrap"><table>
        <thead><tr><th>الاسم</th><th>المنصب</th><th>الحالة</th><th /></tr></thead>
        <tbody>
          {data.users.map((u: any) => (
            <tr key={u.user_id}>
              <td><b>{u.full_name}</b><div className="small muted ltr">{phone(u.phone)}</div></td>
              <td><Badge tone="info">{ROLES[u.role]}</Badge>{u.depot_id && <div className="small muted">{DEPOTS[u.depot_id]}</div>}</td>
              <td>{u.is_active ? <Badge tone="ok">مفعّل</Badge> : <Badge tone="muted">موقوف</Badge>}</td>
              <td className="row">
                <button className="btn sm ghost" onClick={() => setUserForm(u)}>تعديل</button>
                <button className="btn sm ghost" onClick={() => setPinFor(u)}>رمز جديد</button>
                {u.user_id !== profile?.user_id && <Btn className="btn sm ghost" onClick={async () => {
                  if (await attempt(() => usersFn({ action: "set_active", user_id: u.user_id, active: !u.is_active }), "تم ✓")) reload();
                }}>{u.is_active ? "إيقاف" : "تفعيل"}</Btn>}
              </td>
            </tr>))}
        </tbody>
      </table></div>
      {userForm && <UserForm user={userForm.user_id ? userForm : null} employees={data.employees} onClose={() => setUserForm(null)} onSaved={() => { setUserForm(null); reload(); }} />}
      {pinFor && <PinForm user={pinFor} onClose={() => setPinFor(null)} />}
    </Card>
  );
}

function UserForm({ user, employees, onClose, onSaved }: { user: any; employees: any[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>(user ? { ...user, depot_id: user.depot_id ?? "", employee_id: user.employee_id ?? "" } : { full_name: "", phone: "", pin: "", role: "agent", depot_id: "", employee_id: "" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      if (!f.full_name.trim()) throw new Error("الاسم مطلوب");
      if (f.role === "agent" && !f.depot_id) throw new Error("حدّد مخزن عون المخزن");
      if (f.role === "driver" && !f.employee_id) throw new Error("اربط حساب السائق بالعامل الخاص به");
      const common = { full_name: f.full_name.trim(), role: f.role, depot_id: f.depot_id ? Number(f.depot_id) : null, employee_id: f.employee_id || null };
      if (user) await usersFn({ action: "update", user_id: user.user_id, ...common });
      else await usersFn({ action: "create", phone: f.phone, pin: f.pin, ...common });
      toast("تم ✓"); onSaved();
    } catch (e) { setErr((e as Error).message); }
  }
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={user ? "تعديل مستخدم" : "مستخدم جديد"} onClose={onClose}>
      <ErrorBox msg={err} />
      <div className="form">
        <Field label="الاسم"><input value={f.full_name} onChange={s("full_name")} /></Field>
        {!user && <Field label="رقم الهاتف"><input className="num" inputMode="numeric" value={f.phone} maxLength={10} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })} /></Field>}
        {!user && <Field label="الرمز (6 أرقام)"><input className="num" inputMode="numeric" value={f.pin} maxLength={6} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, "") })} /></Field>}
        <Field label="المنصب"><select value={f.role} onChange={s("role")}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="المخزن" hint="من لا يملك صلاحية «العمل على جميع الصناديق» يرى صندوق مخزنه فقط"><select value={f.depot_id} onChange={s("depot_id")}><option value="">—</option><option value={1}>القرارة</option><option value={2}>الجزائر</option></select></Field>
        <Field label="مربوط بالعامل" hint="ضروري للسائق ليطّلع على رحلاته"><select value={f.employee_id} onChange={s("employee_id")}>
          <option value="">—</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><Btn onClick={save}>حفظ</Btn></div>
    </Modal>
  );
}

function PinForm({ user, onClose }: { user: any; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={`رمز جديد لـ ${user.full_name}`} onClose={onClose}>
      <ErrorBox msg={err} />
      <Field label="الرمز الجديد (6 أرقام)"><input className="num" inputMode="numeric" value={pin} maxLength={6} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} autoFocus /></Field>
      <div className="row" style={{ marginTop: 12 }}><Btn onClick={async () => {
        try { await usersFn({ action: "set_pin", user_id: user.user_id, pin }); toast("تم تغيير الرمز ✓"); onClose(); } catch (e) { setErr((e as Error).message); }
      }}>حفظ</Btn></div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ vehicles */
function Vehicles() {
  const { can } = useAuth();
  const ro = !can("settings.edit");
  const { data, loading, error, reload } = useAsync(async () => must(await sb.from("vehicles").select("*").order("code")), []);
  const [veh, setVeh] = useState({ code: "", label: "", plate: "" });
  if (loading) return <Loading />;
  return (
    <Card title="الشاحنات">
      <ErrorBox msg={error} />
      <div className="table-wrap"><table>
        <thead><tr><th>الرمز</th><th>الطراز</th><th>رقم التسجيل</th><th>الحالة</th>{!ro && <th />}</tr></thead>
        <tbody>
          {(data ?? []).map((v: any) => <tr key={v.id}><td><b>{v.code}</b></td><td>{v.label}</td><td className="ltr">{v.plate}</td>
            <td>{v.is_active ? <Badge tone="ok">في الخدمة</Badge> : <Badge tone="muted">خارج الخدمة</Badge>}</td>
            {!ro && <td><Btn className="btn sm ghost" onClick={async () => {
              if (await attempt(async () => must(await sb.from("vehicles").update({ is_active: !v.is_active }).eq("id", v.id)), "تم ✓")) reload();
            }}>{v.is_active ? "إخراج من الخدمة" : "إرجاع للخدمة"}</Btn></td>}</tr>)}
        </tbody>
      </table></div>
      {!ro && <div className="form" style={{ marginTop: 12 }}>
        <Field label="الرمز"><input placeholder="HD 21" value={veh.code} onChange={(e) => setVeh({ ...veh, code: e.target.value })} /></Field>
        <Field label="الطراز"><input value={veh.label} onChange={(e) => setVeh({ ...veh, label: e.target.value })} /></Field>
        <Field label="رقم التسجيل"><input className="ltr" value={veh.plate} onChange={(e) => setVeh({ ...veh, plate: e.target.value })} /></Field>
        <div style={{ alignSelf: "end" }}><Btn onClick={async () => {
          if (!veh.code.trim()) { toast("رمز الشاحنة مطلوب", "bad"); return; }
          if (await attempt(async () => must(await sb.from("vehicles").insert({ ...veh, code: veh.code.trim() })), "أُضيفت الشاحنة ✓")) { setVeh({ code: "", label: "", plate: "" }); reload(); }
        }}>إضافة شاحنة</Btn></div>
      </div>}
    </Card>
  );
}
