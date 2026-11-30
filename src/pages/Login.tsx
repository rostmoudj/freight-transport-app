import { useEffect, useState } from "react";
import { Icon } from "../lib/icons";
import { emailOf, sb, usersFn } from "../lib/supabase";
import { Field } from "../lib/ui";
import { LANG, saveLang, tf, tt } from "../lib/i18n";
import { isDark, setThemePref } from "../lib/theme";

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
      if (error) throw new Error(tt("رقم الهاتف أو الرمز غير صحيح"));
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  return (
    <div className="login">
      <div className="login-art">
        <span className="mark" style={{ width: 52, height: 52, borderRadius: 14 }}><Icon name="truck" size="xl" /></span>
        <h2>Trans Speed</h2>
        <p>{tt("نقل البضائع حلوى — القرارة ⇄ الجزائر. الرحلات، الزبائن، الديون والصناديق في مكان واحد.")}</p>
        <div className="roadline" />
      </div>
      <div className="login-form">
        <form onSubmit={submit}>
          <h1>{setup ? tt("إنشاء حساب المدير") : tt("تسجيل الدخول")}</h1>
          {setup && <div className="alert info">{tt("أول دخول: أنشئ حساب المدير العام.")}</div>}
          {err && <div className="alert bad">{err}</div>}
          {setup && (
            <Field label={tt("الاسم الكامل")}><input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
          )}
          <Field label={tt("رقم الهاتف")}>
            <input className="num" inputMode="tel" placeholder="06xxxxxxxx" value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d]/g, ""))} maxLength={10} required />
          </Field>
          <Field label={tt("الرمز السري (6 أرقام)")}>
            <input className="num" type="password" inputMode="numeric" value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} maxLength={6} required />
          </Field>
          <button className="btn" disabled={busy || phone.length !== 10 || pin.length !== 6}>
            {busy ? "…" : setup ? tt("إنشاء الحساب والدخول") : tt("دخول")}
          </button>
        </form>
        <div className="login-lang">
          <button type="button" className="btn ghost sm" onClick={() => { saveLang(LANG === "ar" ? "fr" : "ar"); window.location.reload(); }}>
            <Icon name="globe" size="sm" /> {LANG === "ar" ? "Français" : "العربية"}</button>
          <button type="button" className="btn ghost sm" onClick={() => { setThemePref(isDark() ? "light" : "dark"); }} aria-label="🌙"><Icon name="moon" size="sm" /></button>
        </div>
      </div>
    </div>
  );
}
