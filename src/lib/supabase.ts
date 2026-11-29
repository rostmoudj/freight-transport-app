import { createClient } from "@supabase/supabase-js";

// Public values (safe in the browser — access is controlled by Row Level Security)
export const SUPABASE_URL = "https://fjafbsqmjjhubwsstfma.supabase.co";
export const SUPABASE_KEY = "sb_publishable_6HO84tBjYnQ79xViTsKdtA_0BogC2SR";

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export const emailOf = (phone: string) => `${phone.replace(/\D/g, "")}@trans-speed.app`;

/** call the `users` edge function */
export async function usersFn(body: Record<string, unknown>) {
  const { data: s } = await sb.auth.getSession();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/users`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${s.session?.access_token ?? SUPABASE_KEY}`,
    },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "خطأ في الاتصال");
  return j;
}

/** throw on supabase error, return data */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function must<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> & any {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as NonNullable<T>;
}
