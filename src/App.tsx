import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { ROLES } from "./lib/fmt";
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

type Item = { to: string; label: string; ico: string; roles?: string[] };
const NAV: Item[] = [
  { to: "/", label: "الرئيسية", ico: "🏠" },
  { to: "/manifests", label: "القوائم", ico: "📋", roles: ["admin", "manager", "agent", "viewer"] },
  { to: "/clients", label: "الزبائن", ico: "👥", roles: ["admin", "manager", "agent", "viewer"] },
  { to: "/debts", label: "الديون", ico: "⏳", roles: ["admin", "manager", "agent", "viewer"] },
  { to: "/cash", label: "الصناديق", ico: "💰", roles: ["admin", "manager", "agent", "viewer"] },
  { to: "/transfers", label: "الحوالات", ico: "🔁", roles: ["admin", "manager", "agent", "viewer"] },
  { to: "/trips", label: "الرحلات", ico: "🚚" },
  { to: "/employees", label: "العمال", ico: "🧑‍🔧", roles: ["admin", "manager"] },
];
const ADMIN: Item[] = [
  { to: "/issues", label: "ملاحظات الاستيراد", ico: "⚠️", roles: ["admin", "manager"] },
  { to: "/import", label: "استيراد البيانات", ico: "⬆️", roles: ["admin"] },
  { to: "/settings", label: "الإعدادات", ico: "⚙️", roles: ["admin", "manager"] },
];
const BOTTOM = ["/", "/manifests", "/clients", "/cash", "/trips"];

export default function App() {
  const { session, profile, loading, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  if (loading) return <Loading />;
  if (!session) return <Login />;
  if (!profile || !profile.is_active)
    return (
      <div className="login"><div className="card">
        <h2>الحساب غير مفعّل</h2>
        <p className="muted">اتصل بالمدير لتفعيل حسابك.</p>
        <button className="btn" onClick={signOut}>خروج</button>
      </div></div>
    );

  const can = (i: Item) => !i.roles || i.roles.includes(profile.role);
  const nav = NAV.filter(can), admin = ADMIN.filter(can);

  return (
    <div className="shell">
      <aside className={`side ${open ? "open" : ""}`}>
        <div className="brand">
          <img src="/icon.svg" alt="" />
          <div><b>Trans Speed</b><small>نقل البضائع حلوى</small></div>
        </div>
        <nav className="nav">
          {nav.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === "/"}><span className="ico">{i.ico}</span>{i.label}</NavLink>
          ))}
          {admin.length > 0 && <div className="nav-sep" />}
          {admin.map((i) => (
            <NavLink key={i.to} to={i.to}><span className="ico">{i.ico}</span>{i.label}</NavLink>
          ))}
        </nav>
        <div className="who">
          <b>{profile.full_name}</b>
          <span className="muted">{ROLES[profile.role]}</span>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn sm ghost" onClick={signOut}>خروج</button>
            <span className="spacer" />
            <span className="small muted ltr">v{APP_VERSION}</span>
          </div>
        </div>
      </aside>
      {open && <div className="modal-bg" style={{ zIndex: 40 }} onClick={() => setOpen(false)} />}

      <div style={{ minWidth: 0 }}>
        <div className="topbar">
          <button className="icon-btn" onClick={() => setOpen(true)} aria-label="القائمة">☰</button>
          <b>Trans Speed</b>
          <img src="/icon.svg" alt="" width={30} />
        </div>
        <main>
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
            <NavLink key={i.to} to={i.to} end={i.to === "/"}><span className="ico">{i.ico}</span>{i.label}</NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
