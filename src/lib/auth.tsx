import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./supabase";
import { DEFAULT_SETTINGS, type Settings } from "./perms";
import { LANG, saveLang, tf, tt } from "./i18n";

export type Profile = {
  user_id: string;
  full_name: string;
  phone: string | null;
  role: "admin" | "manager" | "agent" | "driver" | "viewer";
  depot_id: number | null;
  employee_id: string | null;
  is_active: boolean;
};

type Ctx = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  loadError: string | null;
  /** permission check — the general manager (admin) always has everything */
  can: (perm: string) => boolean;
  settings: Settings;
  reloadSettings: () => Promise<void>;
  reload: () => void;
  signOut: () => Promise<void>;
};
const AuthCtx = createContext<Ctx>(null as unknown as Ctx);

async function loadSettings(): Promise<Settings> {
  const { data, error } = await sb.from("settings").select("key,value");
  if (error) throw error;
  const s: any = { ...DEFAULT_SETTINGS, company: { ...DEFAULT_SETTINGS.company } };
  for (const r of data ?? []) {
    if (r.key === "company") s.company = { ...s.company, ...(r.value as object) };
    else if (r.key in s) s[r.key] = r.value;
  }
  return s;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [perms, setPerms] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function load(s: Session | null) {
    setSession(s);
    setLoadError(null);
    if (!s) { setProfile(null); setPerms(new Set()); setLoading(false); return; }
    // the language chosen in the account follows the user to every device
    const accLang = (s.user.user_metadata as any)?.lang;
    if ((accLang === "fr" || accLang === "ar") && accLang !== LANG) { saveLang(accLang); window.location.reload(); return; }
    // open at once with what this device remembers for this user, then check with the server
    const key = `ts-boot-${s.user.id}`;
    let booted = false;
    try {
      const b = JSON.parse(localStorage.getItem(key) ?? "null");
      if (b?.profile) { setProfile(b.profile); setPerms(new Set(b.perms ?? [])); setSettings({ ...DEFAULT_SETTINGS, ...b.settings }); setLoading(false); booted = true; }
    } catch { /* */ }
    try {
      const [pr, rp, st] = await Promise.all([
        sb.from("profiles").select("*").eq("user_id", s.user.id).maybeSingle(),
        sb.from("role_permissions").select("role,perm"),
        loadSettings(),
      ]);
      if (pr.error) throw pr.error;
      if (rp.error) throw rp.error;
      const p = (pr.data as Profile) ?? null;
      const list = p && p.role !== "admin" ? (rp.data ?? []).filter((x: any) => x.role === p.role).map((x: any) => x.perm) : [];
      setProfile(p); setPerms(new Set(list)); setSettings(st);
      try { if (p) localStorage.setItem(key, JSON.stringify({ profile: p, perms: list, settings: st })); else localStorage.removeItem(key); } catch { /* */ }
    } catch (e) {
      if (!booted) setLoadError(tt("تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة."));
    }
    setLoading(false);
  }

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = sb.auth.onAuthStateChange((ev, s) => { if (ev === "SIGNED_IN" || ev === "SIGNED_OUT" || ev === "USER_UPDATED") load(s); });
    return () => sub.subscription.unsubscribe();
  }, []);

  // automatic sign-out after inactivity (settings → idle_logout_minutes, 0 = off)
  useEffect(() => {
    const mins = Number(settings.idle_logout_minutes) || 0;
    if (!session || mins <= 0) return;
    let t: number;
    const reset = () => { window.clearTimeout(t); t = window.setTimeout(() => sb.auth.signOut(), mins * 60_000); };
    const evs = ["pointerdown", "keydown", "scroll", "touchstart"];
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => { window.clearTimeout(t); evs.forEach((e) => window.removeEventListener(e, reset)); };
  }, [session, settings.idle_logout_minutes]);

  const can = (perm: string) => profile?.role === "admin" || perms.has(perm);
  return (
    <AuthCtx.Provider
      value={{
        session, profile, loading, loadError, can, settings,
        reloadSettings: async () => setSettings(await loadSettings()),
        reload: () => { setLoading(true); sb.auth.getSession().then(({ data }) => load(data.session)); },
        signOut: async () => { await sb.auth.signOut(); },
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
