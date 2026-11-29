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
/** database messages → Arabic */
export function tr(msg: string): string {
  const m = msg ?? "";
  if (/duplicate key|unique constraint/i.test(m)) {
    if (/manifests_number/.test(m)) return "رقم القائمة هذا مستعمل مسبقًا في الاتجاه نفسه.";
    if (/vehicles_code/.test(m)) return "هذه الشاحنة مسجّلة مسبقًا.";
    if (/cash_counts/.test(m)) return "يوجد جرد لهذا الصندوق في اليوم نفسه.";
    if (/profiles_phone/.test(m)) return "رقم الهاتف هذا مسجّل مسبقًا.";
    return "هذه المعلومة موجودة مسبقًا (مكرّرة).";
  }
  if (/row-level security|permission denied|not allowed/i.test(m)) return "ليست لديك صلاحية لإجراء هذه العملية.";
  if (/violates foreign key/i.test(m)) return "تعذّر الحذف: توجد عمليات مرتبطة بهذا السطر.";
  if (/violates check constraint/i.test(m)) return "قيمة غير مقبولة، يرجى مراجعة الخانات.";
  if (/invalid input syntax for type (numeric|integer)/i.test(m)) return "يوجد رقم غير صحيح في إحدى الخانات.";
  if (/invalid input syntax for type date|date\/time/i.test(m)) return "تاريخ غير صحيح.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "لا يوجد اتصال بالإنترنت، يرجى إعادة المحاولة.";
  if (/JWT|token/i.test(m)) return "انتهت الجلسة، يرجى تسجيل الدخول من جديد.";
  return m.replace(/-?\d{1,3}(?:,\d{3})*\.\d{2}\b/g, (x) => "\u2066" + x.replace(/,/g, "\u00a0").replace(".", ",") + "\u2069");
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function must<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> & any {
  if (res.error) throw new Error(tr(res.error.message));
  return (res.data ?? []) as NonNullable<T>;
}

/** Supabase returns max 1000 rows per request — fetch every page */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchAll(build: () => any, page = 1000): Promise<any[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) throw new Error(tr(error.message));
    out.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return out;
}
