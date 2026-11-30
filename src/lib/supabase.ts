import { createClient } from "@supabase/supabase-js";
import { tf, tt } from "./i18n";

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
  if (!r.ok) throw new Error(j.error ?? tt("خطأ في الاتصال"));
  return j;
}

/** throw on supabase error, return data */
/** database messages → Arabic */
export function tr(msg: string): string {
  const m = msg ?? "";
  if (/duplicate key|unique constraint/i.test(m)) {
    if (/manifests_number/.test(m)) return tt("رقم القائمة هذا مستعمل مسبقًا في الاتجاه نفسه.");
    if (/vehicles_code/.test(m)) return tt("هذه الشاحنة مسجّلة مسبقًا.");
    if (/cash_counts/.test(m)) return tt("يوجد جرد لهذا الصندوق في اليوم نفسه.");
    if (/profiles_phone/.test(m)) return tt("رقم الهاتف هذا مسجّل مسبقًا.");
    return tt("هذه المعلومة موجودة مسبقًا (مكرّرة).");
  }
  if (/row-level security|permission denied|not allowed/i.test(m)) return tt("ليست لديك صلاحية لإجراء هذه العملية.");
  if (/violates foreign key/i.test(m)) return tt("تعذّر الحذف: توجد عمليات مرتبطة بهذا السطر.");
  if (/violates check constraint/i.test(m)) return tt("قيمة غير مقبولة، يرجى مراجعة الخانات.");
  if (/invalid input syntax for type (numeric|integer)/i.test(m)) return tt("يوجد رقم غير صحيح في إحدى الخانات.");
  if (/invalid input syntax for type date|date\/time/i.test(m)) return tt("تاريخ غير صحيح.");
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return tt("لا يوجد اتصال بالإنترنت، يرجى إعادة المحاولة.");
  if (/JWT|token/i.test(m)) return tt("انتهت الجلسة، يرجى تسجيل الدخول من جديد.");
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
  // first page alone; if it is full, the next pages are asked for 4 at a time (not one after another)
  const get = async (from: number) => {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) throw new Error(tr(error.message));
    return (data ?? []) as any[];
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const out: any[] = await get(0);
  if (out.length < page) return out;
  for (let from = page; ; from += page * 4) {
    const wave = await Promise.all([0, 1, 2, 3].map((k) => get(from + k * page)));
    for (const w of wave) out.push(...w);
    if (wave.some((w) => w.length < page)) break;
  }
  return out;
}

/**
 * Lists every page needs (clients, price memory): kept in memory and in this device,
 * shown at once, then refreshed quietly; `onFresh` receives the up-to-date list.
 */
const LISTS: Record<string, () => any> = {
  clients: () => sb.from("clients").select("id,name,phone,norm_name,has_account").eq("is_active", true).order("id"),
  price_book: () => sb.from("price_book").select("id,item_key,item_label,client_id,unit_price,uses,updated_at").order("id"),
};
const mem = new Map<string, { at: number; rows: any[] }>();
const inflight = new Map<string, Promise<any[]>>();
function fresh(name: string): Promise<any[]> {
  let p = inflight.get(name);
  if (!p) {
    p = fetchAll(LISTS[name]).then((rows) => {
      mem.set(name, { at: Date.now(), rows });
      try { localStorage.setItem(`ts-list-${name}`, JSON.stringify({ at: Date.now(), rows })); } catch { /* full */ }
      return rows;
    }).finally(() => inflight.delete(name));
    inflight.set(name, p);
  }
  return p;
}
export async function cachedList(name: "clients" | "price_book", onFresh?: (rows: any[]) => void): Promise<any[]> {
  let hit = mem.get(name);
  if (!hit) {
    try { const raw = localStorage.getItem(`ts-list-${name}`); if (raw) { hit = JSON.parse(raw); mem.set(name, hit!); } } catch { /* */ }
  }
  if (hit) {
    if (Date.now() - hit.at > 15_000) fresh(name).then((r) => onFresh?.(r)).catch(() => {});
    return hit.rows;
  }
  return fresh(name);
}
/** after saving something that changes a list (a new client…), the next read asks the server again */
export function dropList(name: string) { const h = mem.get(name); if (h) h.at = 0; }
