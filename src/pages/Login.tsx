import { useEffect, useState } from "react";
import { emailOf, sb, usersFn } from "../lib/supabase";
import { Field } from "../lib/ui";

export default function Login() {
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [name, setName] = useState("");
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    sb.rpc("app_needs_setup").then(({ data }) => setSetup(!!data));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      if (setup) await usersFn({ action: "bootstrap", phone, pin, full_name: name });
      const { error } = await sb.auth.signInWithPassword({ email: emailOf(phone), password: pin });
      if (error) throw new Error("رقم الهاتف أو الرمز غير صحيح");
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <img src="/icon.svg" alt="" width={56} />
        <h1>Trans Speed</h1>
        <p className="muted" style={{ marginTop: 0 }}>نقل البضائع حلوى · القرارة ⇄ الجزائر</p>
        {setup && <div className="alert info">أول دخول: أنشئ حساب المدير العام.</div>}
        {err && <div className="alert bad">{err}</div>}
        <div className="grid">
          {setup && (
            <Field label="الاسم الكامل"><input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
          )}
          <Field label="رقم الهاتف">
            <input className="num" inputMode="tel" placeholder="06xxxxxxxx" value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d]/g, ""))} maxLength={10} required />
          </Field>
          <Field label="الرمز السري (6 أرقام)">
            <input className="num" type="password" inputMode="numeric" value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} maxLength={6} required />
          </Field>
          <button className="btn" disabled={busy || phone.length !== 10 || pin.length !== 6}>
            {busy ? "…" : setup ? "إنشاء الحساب والدخول" : "دخول"}
          </button>
        </div>
      </form>
    </div>
  );
}
