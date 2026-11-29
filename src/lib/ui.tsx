import { Icon } from "./icons";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { IconName } from "./icons";

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const run = useCallback(async () => {
    const my = ++seq.current;           // only the latest request may write its result
    setLoading(true); setError(null);
    try { const r = await fn(); if (my === seq.current) setData(r); }
    catch (e) { if (my === seq.current) setError((e as Error).message); }
    if (my === seq.current) setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); return () => { seq.current++; }; }, [run]);
  return { data, error, loading, reload: run, setData };
}

const NAV_TITLES = new Set(["الرئيسية", "القوائم", "الزبائن", "الديون", "الصناديق", "الإعدادات", "العمال", "ملاحظات الاستيراد", "استيراد البيانات", "الحوالات", "الرحلات", "حسابات السائقين"]);

/** icon + colour of the current section (set by the app shell, shown in every page title) */
export const SectionCtx = createContext<{ ico: IconName; color: string } | null>(null);

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const sec = useContext(SectionCtx);
  const dup = NAV_TITLES.has(title);
  return (
    <section className="page">
      <header className="page-head">
        <div className={`page-title ${dup ? "dup" : ""}`}>
          {sec && <span className="page-ico" style={{ ["--c" as string]: sec.color }}><Icon name={sec.ico} /></span>}
          <h1 className={dup ? "dup" : ""}>{title}</h1>
        </div>
        <div className="page-actions">{actions}</div>
      </header>
      {children}
    </section>
  );
}

export function Card({ title, children, extra }: { title?: ReactNode; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="card">
      {(title || extra) && <div className="card-head"><h3>{title}</h3>{extra}</div>}
      {children}
    </div>
  );
}

export function Stat({ label, value, tone, sub, icon }: { label: string; value: ReactNode; tone?: string; sub?: ReactNode; icon?: IconName }) {
  return (
    <div className={`stat ${tone ?? ""} ${icon ? "has-ico" : ""}`}>
      {icon && <span className="stat-ico"><Icon name={icon} /></span>}
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

export function Badge({ tone, children }: { tone?: string; children: ReactNode }) {
  return <span className={`badge ${tone ?? ""}`}>{children}</span>;
}

export function Loading() { return <div className="loading"><span className="spinner" /> جارٍ التحميل…</div>; }
export function ErrorBox({ msg }: { msg: string | null }) { return msg ? <div className="alert bad">{msg}</div> : null; }
export function Empty({ children, icon = "box" }: { children: ReactNode; icon?: IconName }) {
  return <div className="empty"><span className="empty-ico"><Icon name={icon} size="lg" /></span><div>{children}</div></div>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-bg">
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق"><Icon name="x" size="sm" /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

let toastTimer: number | undefined;
export function toast(msg: string, tone: "ok" | "bad" = "ok") {
  let el = document.getElementById("toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
  el.textContent = msg; el.className = `show ${tone}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { el!.className = ""; }, 3200);
}

/** a button that disables itself while its async action runs (no double submit) */
export function Btn({ onClick, children, className = "btn", disabled, style, title }:
  { onClick: () => unknown; children: ReactNode; className?: string; disabled?: boolean; style?: React.CSSProperties; title?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button className={className} style={style} title={title} disabled={disabled || busy}
      onClick={async () => { if (busy) return; setBusy(true); try { await onClick(); } finally { setBusy(false); } }}>
      {busy ? <><span className="spinner sm" /> {children}</> : children}
    </button>
  );
}

/** run an action and show its error as a toast */
export async function attempt(fn: () => Promise<unknown>, ok?: string) {
  try { await fn(); if (ok) toast(ok); return true; } catch (e) { toast((e as Error).message, "bad"); return false; }
}
