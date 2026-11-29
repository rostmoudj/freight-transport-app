import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { sb } from "./supabase";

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
  isBoss: boolean;
  isStaff: boolean;
  signOut: () => Promise<void>;
};
const AuthCtx = createContext<Ctx>(null as unknown as Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  async function load(s: Session | null) {
    setSession(s);
    if (!s) { setProfile(null); setLoading(false); return; }
    const { data } = await sb.from("profiles").select("*").eq("user_id", s.user.id).maybeSingle();
    setProfile((data as Profile) ?? null);
    setLoading(false);
  }

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => { load(s); });
    return () => sub.subscription.unsubscribe();
  }, []);

  const role = profile?.role;
  return (
    <AuthCtx.Provider
      value={{
        session, profile, loading,
        isBoss: role === "admin" || role === "manager",
        isStaff: role === "admin" || role === "manager" || role === "agent",
        signOut: async () => { await sb.auth.signOut(); },
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
