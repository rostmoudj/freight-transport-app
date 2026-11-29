import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./supabase";
import { DEFAULT_SETTINGS, type Settings } from "./perms";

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
    try {
      const { data, error } = await sb.from("profiles").select("*").eq("user_id", s.user.id).maybeSingle();
      if (error) throw error;
      const p = (data as Profile) ?? null;
      setProfile(p);
      if (p && p.role !== "admin") {
        const r = await sb.from("role_permissions").select("perm").eq("role", p.role);
        if (r.error) throw r.error;
        setPerms(new Set((r.data ?? []).map((x: any) => x.perm)));
      }
      setSettings(await loadSettings());
    } catch (e) {
      setLoadError("تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة.");
    }
    setLoading(false);
  }

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = sb.auth.onAuthStateChange((ev, s) => { if (ev !== "TOKEN_REFRESHED") load(s); });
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
