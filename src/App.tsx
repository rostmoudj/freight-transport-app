import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { ROLES } from "./lib/fmt";
import { Icon, type IconName } from "./lib/icons";
import { Loading, SectionCtx } from "./lib/ui";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
const Manifests = lazy(() => import("./pages/Manifests"));
const ManifestEdit = lazy(() => import("./pages/ManifestEdit"));
const Clients = lazy(() => import("./pages/Clients"));
const ClientDetail = lazy(() => import("./pages/ClientDetail"));
const Debts = lazy(() => import("./pages/Debts"));
const Cash = lazy(() => import("./pages/Cash"));
const Transfers = lazy(() => import("./pages/Transfers"));
const Trips = lazy(() => import("./pages/Trips"));
const Employees = lazy(() => import("./pages/Employees"));
const Settings = lazy(() => import("./pages/Settings"));
const ImportPage = lazy(() => import("./pages/Import"));
const Issues = lazy(() => import("./pages/Issues"));
const Track = lazy(() => import("./pages/Track"));
const Prices = lazy(() => import("./pages/Prices"));
const Scan = lazy(() => import("./pages/Scan"));
const Deliver = lazy(() => import("./pages/Deliver"));
const Today = lazy(() => import("./pages/Today"));
const Audit = lazy(() => import("./pages/Audit"));
import WhatsNew, { APP_VERSION } from "./pages/WhatsNew";
import { QuickSearch } from "./lib/QuickSearch";

type Item = { to: string; label: string; ico: IconName; color: string; perm?: string | string[]; admin?: boolean };
const NAV: Item[] = [
  { to: "/", label: "الرئيسية", ico: "home", color: "#3b82f6" },
  { to: "/manifests", label: "الرحلات", ico: "truck", color: "#e9a21a", perm: "manifests.view" },
  { to: "/deliver", label: "التسليم", ico: "hand", color: "#16a34a", perm: ["parcels.scan", "manifests.edit"] },
  { to: "/today", label: "ملخص اليوم", ico: "sun", color: "#f59e0b", perm: ["cash.view", "manifests.view"] },
  { to: "/scan", label: "مسح الطرود", ico: "qr", color: "#0f766e", perm: ["parcels.scan", "manifests.edit"] },
  { to: "/prices", label: "قائمة الأسعار", ico: "coins", color: "#7c3aed", perm: ["manifests.view", "manifests.edit"] },
  { to: "/clients", label: "الزبائن", ico: "users", color: "#8b5cf6", perm: "clients.view" },
  { to: "/debts", label: "الديون", ico: "clock", color: "#e5484d", perm: "debts.view" },
  { to: "/cash", label: "الصناديق", ico: "wallet", color: "#22a06b", perm: "cash.view" },
  { to: "/transfers", label: "الحوالات", ico: "swap", color: "#0ea5a4", perm: "transfers.view" },
  { to: "/trips", label: "حسابات السائقين", ico: "list", color: "#f97316", perm: ["trips.view_all", "trips.own"] },
  { to: "/employees", label: "العمال", ico: "worker", color: "#ec4899", perm: "employees.view" },
];
const ADMIN: Item[] = [
  { to: "/audit", label: "سجل العمليات", ico: "clock", color: "#64748b", perm: "audit.view" },
  { to: "/issues", label: "ملاحظات الاستيراد", ico: "alert", color: "#eab308", perm: "issues.view" },
  { to: "/import", label: "استيراد البيانات", ico: "upload", color: "#06b6d4", admin: true },
  { to: "/settings", label: "الإعدادات", ico: "sliders", color: "#64748b", perm: ["settings.edit", "employees.edit"] },
];
const BOTTOM = ["/", "/manifests", "/scan", "/deliver", "/cash", "/trips"];

/** on phones, tables turn into cards: copy each column title into its cells */
function useCardLabels(ref: React.RefObject<HTMLElement>, key: string) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      // every column header takes the alignment of its own cells (numbers left, text right, centred chips centred)
      el.querySelectorAll<HTMLTableElement>("table").forEach((t) => {
        const ths = Array.from(t.querySelectorAll<HTMLTableCellElement>("thead tr:last-child th"));
        if (!ths.length) return;
        const row = Array.from(t.querySelectorAll<HTMLTableRowElement>("tbody tr"))
          .find((tr) => tr.children.length === ths.length && Array.from(tr.children).every((c) => (c as HTMLTableCellElement).colSpan === 1));
        if (!row) return;
        ths.forEach((th, i) => {
          const td = row.children[i] as HTMLElement;
          const isNum = td.classList.contains("num"), isC = td.classList.contains("c");
          if (th.classList.contains("num") !== isNum) th.classList.toggle("num", isNum);
          if (th.classList.contains("c") !== isC) th.classList.toggle("c", isC);
        });
      });
      el.querySelectorAll<HTMLTableElement>(".table-wrap:not(.keep) table").forEach((t) => {
        const heads = Array.from(t.querySelectorAll("thead th")).map((th) => th.textContent?.trim() ?? "");
        t.querySelectorAll("tbody tr, tfoot tr").forEach((tr) => {
          let i = 0;
          Array.from(tr.children).forEach((td) => {
            const span = Number((td as HTMLTableCellElement).colSpan || 1);
            if (!td.hasAttribute("data-label")) td.setAttribute("data-label", span > 1 ? "" : heads[i] ?? "");
            i += span;
          });
        });
      });
    };
    apply();
    let raf = 0;   // batch bursts of DOM changes (typing in a search box) into one pass per frame
    const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; apply(); }); });
    mo.observe(el, { childList: true, subtree: true });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, [ref, key]);
}

export default function App() {
  const { session, profile, loading, loadError, can: has, reload, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => setOpen(false), [loc.pathname]);
  // coming back to a list puts you where you were in it
  useEffect(() => {
    const key = "ts-scroll-" + loc.pathname + loc.search;
    const el = document.scrollingElement as HTMLElement | null, m = mainRef.current;
    let y = 0; try { y = Number(sessionStorage.getItem(key) ?? 0); } catch { /* */ }
    const t = window.setTimeout(() => { if (y) { el?.scrollTo(0, y); m?.scrollTo?.(0, y); } else { el?.scrollTo(0, 0); m?.scrollTo?.(0, 0); } }, 60);
    return () => {
      window.clearTimeout(t);
      try { sessionStorage.setItem(key, String(Math.max(el?.scrollTop ?? 0, m?.scrollTop ?? 0))); } catch { /* */ }
    };
  }, [loc.pathname, loc.search]);
  // search everything with Ctrl+K
  const [qs, setQs] = useState(false);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setQs(true); } };
    window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f);
  }, []);
  // simple mode: bigger text and buttons, fewer advanced things
  const [simple, setSimple] = useState(() => { try { return localStorage.getItem("ts-simple") === "1"; } catch { return false; } });
  useEffect(() => { document.documentElement.classList.toggle("simple", simple); try { localStorage.setItem("ts-simple", simple ? "1" : "0"); } catch { /* */ } }, [simple]);
  // «install the app» button (Android / computer Chrome)
  const [installEvt, setInstallEvt] = useState<any>(null);
  useEffect(() => {
    const f = (e: Event) => { e.preventDefault(); setInstallEvt(e); };
    window.addEventListener("beforeinstallprompt", f);
    return () => window.removeEventListener("beforeinstallprompt", f);
  }, []);
  // after the first screen, load the other pages in the background so opening them is instant
  useEffect(() => {
    if (!session) return;
    const t = window.setTimeout(() => {
      [() => import("./pages/Manifests"), () => import("./pages/ManifestEdit"), () => import("./pages/Clients"), () => import("./pages/ClientDetail"),
        () => import("./pages/Debts"), () => import("./pages/Cash"), () => import("./pages/Deliver"), () => import("./pages/Scan"),
        () => import("./pages/Today"), () => import("./pages/Transfers"), () => import("./pages/Trips"), () => import("./pages/Prices")]
        .reduce((p, f) => p.then(() => f().then(() => undefined, () => undefined)), Promise.resolve());
    }, 1200);
    return () => window.clearTimeout(t);
  }, [session]);
  // network state
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  useCardLabels(mainRef, loc.pathname + (profile?.role ?? "") + (loading ? ":l" : ":r") + (loadError ? ":e" : ""));

  // public parcel tracking (QR on the receipt) — no account needed
  if (loc.pathname.startsWith("/t/") || loc.pathname === "/t") return <Suspense fallback={<Loading />}><Track /></Suspense>;
  if (loading) return <div style={{ padding: 40 }}><Loading /></div>;
  if (!session) return <Login />;
  if (loadError)
    return (
      <div className="login"><div className="login-art"><h2>Trans Speed</h2></div><div className="login-form"><form onSubmit={(e) => e.preventDefault()}>
        <h1>تعذّر الاتصال</h1>
        <p className="muted">{loadError}</p>
        <button className="btn" onClick={reload}>إعادة المحاولة</button>
      </form></div></div>
    );
  if (!profile || !profile.is_active)
    return (
      <div className="login"><div className="login-art"><h2>Trans Speed</h2></div><div className="login-form"><form onSubmit={(e) => e.preventDefault()}>
        <h1>الحساب غير مفعّل</h1>
        <p className="muted">اتصل بالمدير لتفعيل حسابك.</p>
        <button className="btn" onClick={signOut}>تسجيل الخروج</button>
      </form></div></div>
    );

  const can = (i: Item) => i.admin ? profile.role === "admin"
    : !i.perm || (Array.isArray(i.perm) ? i.perm.some(has) : has(i.perm));
  const nav = NAV.filter(can), admin = ADMIN.filter(can);
  const initials = profile.full_name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
  const current = [...NAV, ...ADMIN].find((i) => (i.to === "/" ? loc.pathname === "/" : loc.pathname.startsWith(i.to)));

  return (
    <div className="shell">
      <aside className={`side ${open ? "open" : ""}`}>
        <div className="brand">
          <span className="mark"><Icon name="truck" /></span>
          <div><b>Trans Speed</b><small>نقل البضائع حلوى</small></div>
        </div>
        {installEvt && <button className="side-install" onClick={async () => { installEvt.prompt(); await installEvt.userChoice; setInstallEvt(null); }}>
          <Icon name="upload" size="sm" /> تثبيت التطبيق على هذا الجهاز</button>}
        <button className="side-search" onClick={() => setQs(true)}><Icon name="search" size="sm" /><span>بحث: زبون، رحلة، طرد…</span><kbd>Ctrl K</kbd></button>
        <nav className="nav">
          {nav.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === "/"} title={i.label} style={{ ["--c" as string]: i.color }}><span className="nav-ico"><Icon name={i.ico} /></span><span>{i.label}</span></NavLink>
          ))}
          {admin.length > 0 && <div className="grp adv">الإدارة</div>}
          {admin.map((i) => (
            <NavLink key={i.to} to={i.to} className="adv" title={i.label} style={{ ["--c" as string]: i.color }}><span className="nav-ico"><Icon name={i.ico} /></span><span>{i.label}</span></NavLink>
          ))}
        </nav>
        <div className="me">
          <span className="avatar">{initials}</span>
          <div style={{ minWidth: 0 }}>
            <b>{profile.full_name}</b>
            <small>{ROLES[profile.role]} · <span className="ltr">v{APP_VERSION}</span></small>
          </div>
          <button className={`icon-btn ${simple ? "on" : ""}`} onClick={() => setSimple(!simple)} title={simple ? "إلغاء الوضع المبسّط" : "الوضع المبسّط: خط أكبر وأزرار أكبر"} aria-label="الوضع المبسّط" aria-pressed={simple}><Icon name="text" size="sm" /></button>
          <button className="icon-btn" onClick={signOut} title="تسجيل الخروج" aria-label="تسجيل الخروج"><Icon name="logout" size="sm" /></button>
        </div>
      </aside>
      {open && <div className="modal-bg" style={{ zIndex: 50 }} onClick={() => setOpen(false)} />}

      <div className="content">
        <div className="topbar">
          <button className="icon-btn" onClick={() => setOpen(true)} aria-label="القائمة"><Icon name="menu" /></button>
          <div style={{ flex: 1 }}>
            <b>{current?.label ?? "Trans Speed"}</b>
            <small>Trans Speed · نقل البضائع حلوى</small>
          </div>
          <button className="icon-btn" onClick={() => setQs(true)} aria-label="بحث"><Icon name="search" /></button>
          <span className="avatar" style={{ width: 32, height: 32, fontSize: 13 }}>{initials}</span>
        </div>
        {!online && <div className="offline-bar"><Icon name="wifiOff" size="sm" /> لا يوجد اتصال بالإنترنت — ما تكتبه يبقى في الصفحة ويُحفظ وحده عند عودة الاتصال.</div>}
        <QuickSearch open={qs} onClose={() => setQs(false)} canDeliver={has("parcels.scan") || has("manifests.edit")} />
        <main ref={mainRef}>
          <WhatsNew />
          <SectionCtx.Provider value={current ? { ico: current.ico, color: current.color } : null}>
          <Suspense fallback={<Loading />}>
          {current && !can(current) ? <div className="alert bad">ليست لديك صلاحية لفتح هذه الصفحة.</div> : (
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/manifests" element={<Manifests />} />
            <Route path="/manifests/:id" element={<ManifestEdit />} />
            <Route path="/clients" element={<Clients />} />
            <Route path="/clients/:id" element={<ClientDetail />} />
            <Route path="/debts" element={<Debts />} />
            <Route path="/cash" element={<Cash />} />
            <Route path="/transfers" element={<Transfers />} />
            <Route path="/trips" element={<Trips />} />
            <Route path="/employees" element={<Employees />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/issues" element={<Issues />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/prices" element={<Prices />} />
            <Route path="/scan" element={<Scan />} />
            <Route path="/deliver" element={<Deliver />} />
            <Route path="/today" element={<Today />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>)}
          </Suspense>
          </SectionCtx.Provider>
        </main>
        <nav className="bottom-nav">
          {nav.filter((i) => BOTTOM.includes(i.to)).map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === "/"} style={{ ["--c" as string]: i.color }}><Icon name={i.ico} size="lg" />{i.label}</NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
