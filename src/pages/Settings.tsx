import { Icon } from "../lib/icons";
import { useState } from "react";
import { useAuth } from "../lib/auth";
import { DEPOTS, ROLES } from "../lib/fmt";
import { must, sb, usersFn } from "../lib/supabase";
import { Badge, Card, ErrorBox, Field, Loading, Modal, Page, toast, useAsync } from "../lib/ui";

export default function Settings() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const [userForm, setUserForm] = useState<any>(null);
  const [pinFor, setPinFor] = useState<any>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    const [u, v, e] = await Promise.all([
      sb.from("profiles").select("*").order("created_at"),
      sb.from("vehicles").select("*").order("code"),
      sb.from("employees").select("id,full_name,job").eq("is_active", true).order("full_name"),
    ]);
    return { users: must(u), vehicles: must(v), employees: e.data ?? [] };
  }, []);
  const [veh, setVeh] = useState({ code: "", label: "", plate: "" });

  if (loading) return <Loading />;
  return (
    <Page title="الإعدادات">
      <ErrorBox msg={error} />
      <div className="grid c2">
        <Card title="المستخدمين" extra={isAdmin && <button className="btn sm" onClick={() => setUserForm({})}><Icon name="plus" size="sm" /> مستخدم</button>}>
          <p className="small muted">كل مستخدم يدخل برقم هاتفه ورمز من 6 أرقام.</p>
          <table><tbody>
            {data!.users.map((u: any) => (
              <tr key={u.user_id}>
                <td><b>{u.full_name}</b><div className="small muted ltr">{u.phone}</div></td>
                <td><Badge tone="info">{ROLES[u.role]}</Badge>{u.depot_id && <div className="small muted">{DEPOTS[u.depot_id]}</div>}</td>
                <td>{u.is_active ? <Badge tone="ok">مفعّل</Badge> : <Badge tone="muted">موقوف</Badge>}</td>
                {isAdmin && <td className="row">
                  <button className="btn sm ghost" onClick={() => setUserForm(u)}>تعديل</button>
                  <button className="btn sm ghost" onClick={() => setPinFor(u)}>رمز جديد</button>
                  {u.user_id !== profile?.user_id && <button className="btn sm ghost" onClick={async () => {
                    try { await usersFn({ action: "set_active", user_id: u.user_id, active: !u.is_active }); toast("تم ✓"); reload(); } catch (e) { toast((e as Error).message, "bad"); }
                  }}>{u.is_active ? "إيقاف" : "تفعيل"}</button>}
                </td>}
              </tr>))}
          </tbody></table>
        </Card>
        <Card title="الشاحنات">
          <table><tbody>
            {data!.vehicles.map((v: any) => <tr key={v.id}><td><b>{v.code}</b></td><td>{v.label}</td><td className="ltr">{v.plate}</td>
              <td>{v.is_active ? <Badge tone="ok">في الخدمة</Badge> : <Badge tone="muted">متوقفة</Badge>}</td></tr>)}
          </tbody></table>
          <div className="row" style={{ marginTop: 10 }}>
            <input placeholder="الرمز (HD 21)" value={veh.code} onChange={(e) => setVeh({ ...veh, code: e.target.value })} style={{ width: 120 }} />
            <input placeholder="الطراز" value={veh.label} onChange={(e) => setVeh({ ...veh, label: e.target.value })} style={{ width: 120 }} />
            <input placeholder="رقم التسجيل" value={veh.plate} onChange={(e) => setVeh({ ...veh, plate: e.target.value })} style={{ width: 140 }} />
            <button className="btn sm" onClick={async () => {
              try { if (!veh.code) return; must(await sb.from("vehicles").insert(veh)); setVeh({ code: "", label: "", plate: "" }); reload(); } catch (e) { toast((e as Error).message, "bad"); }
            }}>إضافة</button>
          </div>
        </Card>
      </div>
      {userForm && <UserForm user={userForm.user_id ? userForm : null} employees={data!.employees} onClose={() => setUserForm(null)} onSaved={() => { setUserForm(null); reload(); }} />}
      {pinFor && <PinForm user={pinFor} onClose={() => setPinFor(null)} />}
    </Page>
  );
}

function UserForm({ user, employees, onClose, onSaved }: { user: any; employees: any[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>(user ? { ...user, depot_id: user.depot_id ?? "", employee_id: user.employee_id ?? "" } : { full_name: "", phone: "", pin: "", role: "agent", depot_id: "", employee_id: "" });
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      const common = { full_name: f.full_name, role: f.role, depot_id: f.depot_id ? Number(f.depot_id) : null, employee_id: f.employee_id || null };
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
        {!user && <Field label="رقم الهاتف"><input className="num" value={f.phone} maxLength={10} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })} /></Field>}
        {!user && <Field label="الرمز (6 أرقام)"><input className="num" value={f.pin} maxLength={6} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, "") })} /></Field>}
        <Field label="الدور"><select value={f.role} onChange={s("role")}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="المخزن" hint="يطّلع عون المخزن على صندوق مخزنه فقط"><select value={f.depot_id} onChange={s("depot_id")}><option value="">—</option><option value={1}>القرارة</option><option value={2}>الجزائر</option></select></Field>
        <Field label="مربوط بالعامل" hint="ضروري للسائق كي يطّلع على رحلاته"><select value={f.employee_id} onChange={s("employee_id")}>
          <option value="">—</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></Field>
      </div>
      <div className="row" style={{ marginTop: 14 }}><button className="btn" onClick={save}>حفظ</button></div>
    </Modal>
  );
}

function PinForm({ user, onClose }: { user: any; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={`رمز جديد لـ ${user.full_name}`} onClose={onClose}>
      <ErrorBox msg={err} />
      <Field label="الرمز الجديد (6 أرقام)"><input className="num" value={pin} maxLength={6} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} autoFocus /></Field>
      <div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={async () => {
        try { await usersFn({ action: "set_pin", user_id: user.user_id, pin }); toast("تم تغيير الرمز ✓"); onClose(); } catch (e) { setErr((e as Error).message); }
      }}>حفظ</button></div>
    </Modal>
  );
}
