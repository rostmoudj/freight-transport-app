import { Icon } from "./icons";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { IconName } from "./icons";
import { useLocation, useNavigate } from "react-router-dom";
import { tf, tt } from "./i18n";

const PAGE_CACHE = new Map<string, unknown>();
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  // the same page with the same filters opens at once with what it showed last time, then refreshes quietly
  let key = "";
  try { key = window.location.pathname + window.location.search + "|" + fn.toString().length + "|" + JSON.stringify(deps); } catch { key = ""; }
  const cached = key && PAGE_CACHE.has(key) ? (PAGE_CACHE.get(key) as T) : null;
  const [data, setData] = useState<T | null>(cached);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(cached === null);
  const seq = useRef(0);
  const run = useCallback(async () => {
    const my = ++seq.current;           // only the latest request may write its result
    const k = key;
    const have = k && PAGE_CACHE.has(k);
    if (have) { setData(PAGE_CACHE.get(k) as T); setLoading(false); } else setLoading(true);
    setError(null);
    try {
      const r = await fn();
      if (my === seq.current) setData(r);
      if (k) { PAGE_CACHE.set(k, r); if (PAGE_CACHE.size > 60) PAGE_CACHE.delete(PAGE_CACHE.keys().next().value as string); }
    }
    catch (e) { if (my === seq.current) setError((e as Error).message); }
    if (my === seq.current) setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); return () => { seq.current++; }; }, [run]);
  return { data, error, loading, reload: run, setData };
}

const NAV_TITLES = new Set([tt("الرئيسية"), tt("القوائم"), tt("الزبائن"), tt("الديون"), tt("الصناديق"), tt("الإعدادات"), tt("العمال"), tt("ملاحظات الاستيراد"), tt("استيراد البيانات"), tt("الحوالات"), tt("الرحلات"), tt("حسابات السائقين")]);

/** icon + colour of the current section (set by the app shell, shown in every page title) */
export const SectionCtx = createContext<{ ico: IconName; color: string } | null>(null);

/** where «رجوع» goes when there is no earlier page in this tab */
function parentOf(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts.length > 1 ? "/" + parts.slice(0, -1).join("/") : "/";
}
const PARENT_NAMES: Record<string, string> = { "/": tt("الرئيسية"), "/manifests": tt("الرحلات"), "/clients": tt("الزبائن"), "/trips": tt("حسابات السائقين") };

/** «رجوع»: to the page you came from (with its filters), or up one level */
export function BackButton() {
  const nav = useNavigate();
  const loc = useLocation();
  if (loc.pathname === "/") return null;
  const parent = parentOf(loc.pathname);
  const canPop = ((window.history.state as any)?.idx ?? 0) > 0;
  const label = canPop ? tt("رجوع") : tf("رجوع إلى {0}", PARENT_NAMES[parent] ?? tt("الصفحة السابقة"));
  return (
    <button type="button" className="back-btn no-print" onClick={() => (canPop ? nav(-1) : nav(parent))} title={label} aria-label={label}>
      <Icon name="back" /><span>{tt("رجوع")}</span>
    </button>
  );
}

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const sec = useContext(SectionCtx);
  const dup = NAV_TITLES.has(title);
  return (
    <section className="page">
      <header className="page-head">
        <div className={`page-title ${dup ? "dup" : ""}`}>
          <BackButton />
          {sec && <span className="page-ico" style={{ ["--c" as string]: sec.color }}><Icon name={sec.ico} /></span>}
          <h1 className={dup ? "dup" : ""}>{title}</h1>
        </div>
        <div className="page-actions">{actions}</div>
      </header>
      {children}
    </section>
  );
}

/** useState that survives leaving the page and coming back (filters, searches, tabs) */
export function useSaved<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try { const r = sessionStorage.getItem("ts-f-" + key); return r === null ? initial : (JSON.parse(r) as T); } catch { return initial; }
  });
  const set = useCallback((x: T) => { setV(x); try { sessionStorage.setItem("ts-f-" + key, JSON.stringify(x)); } catch { /* */ } }, [key]);
  return [v, set];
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

export function Loading() { return <div className="loading"><span className="spinner" /> {tt("جارٍ التحميل…")}</div>; }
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
          <button className="icon-btn" onClick={onClose} aria-label={tt("إغلاق")}><Icon name="x" size="sm" /></button>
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
