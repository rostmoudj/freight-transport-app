import { useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { ROLES } from "./lib/fmt";
import { Icon, type IconName } from "./lib/icons";
import { Loading } from "./lib/ui";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Manifests from "./pages/Manifests";
import ManifestEdit from "./pages/ManifestEdit";
import Clients from "./pages/Clients";
import ClientDetail from "./pages/ClientDetail";
import Debts from "./pages/Debts";
import Cash from "./pages/Cash";
import Transfers from "./pages/Transfers";
import Trips from "./pages/Trips";
import Employees from "./pages/Employees";
import Settings from "./pages/Settings";
import ImportPage from "./pages/Import";
import Issues from "./pages/Issues";
import WhatsNew, { APP_VERSION } from "./pages/WhatsNew";

type Item = { to: string; label: string; ico: IconName; roles?: string[] };
const OPS = ["admin", "manager", "agent", "viewer"];
const NAV: Item[] = [
  { to: "/", label: "الرئيسية", ico: "home" },
  { to: "/manifests", label: "القوائم", ico: "list", roles: OPS },
  { to: "/clients", label: "الزبائن", ico: "users", roles: OPS },
  { to: "/debts", label: "الديون", ico: "clock", roles: OPS },
  { to: "/cash", label: "الصناديق", ico: "wallet", roles: OPS },
  { to: "/transfers", label: "الحوالات", ico: "swap", roles: OPS },
  { to: "/trips", label: "الرحلات", ico: "truck" },
  { to: "/employees", label: "العمال", ico: "worker", roles: ["admin", "manager"] },
];
const ADMIN: Item[] = [
  { to: "/issues", label: "ملاحظات الاستيراد", ico: "alert", roles: ["admin", "manager"] },
  { to: "/import", label: "استيراد البيانات", ico: "upload", roles: ["admin"] },
  { to: "/settings", label: "الإعدادات", ico: "sliders", roles: ["admin", "manager"] },
];
const BOTTOM = ["/", "/manifests", "/clients", "/cash", "/trips"];

/** on phones, tables turn into cards: copy each column title into its cells */
function useCardLabels(ref: React.RefObject<HTMLElement>, key: string) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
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
    const mo = new MutationObserver(apply);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [ref, key]);
}

export default function App() {
  const { session, profile, loading, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => setOpen(false), [loc.pathname]);
  useCardLabels(mainRef, loc.pathname + (profile?.role ?? ""));

  if (loading) return <div style={{ padding: 40 }}><Loading /></div>;
  if (!session) return <Login />;
  if (!profile || !profile.is_active)
    return (
      <div className="login"><div className="login-art"><h2>Trans Speed</h2></div><div className="login-form"><form onSubmit={(e) => e.preventDefault()}>
        <h1>الحساب غير مفعّل</h1>
        <p className="muted">اتصل بالمدير لتفعيل حسابك.</p>
        <button className="btn" onClick={signOut}>تسجيل الخروج</button>
      </form></div></div>
    );

  const can = (i: Item) => !i.roles || i.roles.includes(profile.role);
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
        <nav className="nav">
          {nav.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === "/"}><Icon name={i.ico} />{i.label}</NavLink>
          ))}
          {admin.length > 0 && <div className="grp">الإدارة</div>}
          {admin.map((i) => (
            <NavLink key={i.to} to={i.to}><Icon name={i.ico} />{i.label}</NavLink>
          ))}
        </nav>
        <div className="me">
          <span className="avatar">{initials}</span>
          <div style={{ minWidth: 0 }}>
            <b>{profile.full_name}</b>
            <small>{ROLES[profile.role]} · <span className="ltr">v{APP_VERSION}</span></small>
          </div>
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
          <span className="avatar" style={{ width: 32, height: 32, fontSize: 13 }}>{initials}</span>
        </div>
        <main ref={mainRef}>
          <WhatsNew />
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
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
        <nav className="bottom-nav">
          {nav.filter((i) => BOTTOM.includes(i.to)).map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === "/"}><Icon name={i.ico} size="lg" />{i.label}</NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
