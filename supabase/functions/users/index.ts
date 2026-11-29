// Trans Speed — user management (phone + PIN accounts)
// actions: bootstrap (first admin, only when no profile exists), create, set_pin, set_active, update
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const emailOf = (phone: string) => `${phone.replace(/\D/g, "")}@trans-speed.app`;
const okPin = (pin: string) => /^\d{6}$/.test(pin ?? "");
const okPhone = (p: string) => /^0\d{9}$/.test((p ?? "").replace(/\D/g, ""));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "طلب غير صالح" }, 400); }
  const { action } = body ?? {};

  // ---------- first admin -------------------------------------------------
  if (action === "bootstrap") {
    const { count } = await admin.from("profiles").select("*", { count: "exact", head: true });
    if ((count ?? 0) > 0) return json({ error: "الحساب الأول موجود مسبقًا" }, 403);
    const { phone, pin, full_name } = body;
    if (!okPhone(phone) || !okPin(pin) || !full_name) return json({ error: "رقم الهاتف (10 أرقام) والرمز (6 أرقام) والاسم حقول مطلوبة" }, 400);
    const { data, error } = await admin.auth.admin.createUser({ email: emailOf(phone), password: pin, email_confirm: true });
    if (error) return json({ error: error.message }, 400);
    const { error: e2 } = await admin.from("profiles").insert({
      user_id: data.user.id, full_name, phone: phone.replace(/\D/g, ""), role: "admin",
    });
    if (e2) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400); }
    return json({ ok: true });
  }

  // ---------- everything else: caller must be an active admin --------------
  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data: who } = await admin.auth.getUser(token);
  if (!who?.user) return json({ error: "يجب تسجيل الدخول أولًا" }, 401);
  const { data: me } = await admin.from("profiles").select("role,is_active").eq("user_id", who.user.id).single();
  if (!me || me.role !== "admin" || !me.is_active) return json({ error: "هذه العملية للمدير فقط" }, 403);

  if (action === "create") {
    const { phone, pin, full_name, role, depot_id, employee_id } = body;
    if (!okPhone(phone) || !okPin(pin) || !full_name) return json({ error: "رقم الهاتف (10 أرقام) والرمز (6 أرقام) والاسم حقول مطلوبة" }, 400);
    if (!["admin", "manager", "agent", "driver", "viewer"].includes(role)) return json({ error: "دور غير معروف" }, 400);
    const { data, error } = await admin.auth.admin.createUser({ email: emailOf(phone), password: pin, email_confirm: true });
    if (error) return json({ error: error.message.includes("already") ? "رقم الهاتف هذا مسجّل مسبقًا" : error.message }, 400);
    const { error: e2 } = await admin.from("profiles").insert({
      user_id: data.user.id, full_name, phone: phone.replace(/\D/g, ""), role,
      depot_id: depot_id ?? null, employee_id: employee_id ?? null,
    });
    if (e2) { await admin.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400); }
    return json({ ok: true, user_id: data.user.id });
  }

  if (action === "set_pin") {
    const { user_id, pin } = body;
    if (!okPin(pin)) return json({ error: "يجب أن يتكون الرمز من 6 أرقام" }, 400);
    const { error } = await admin.auth.admin.updateUserById(user_id, { password: pin });
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  }

  if (action === "set_active") {
    const { user_id, active } = body;
    if (user_id === who.user.id) return json({ error: "لا يمكنك إيقاف حسابك" }, 400);
    const { error } = await admin.from("profiles").update({ is_active: !!active }).eq("user_id", user_id);
    if (!error) await admin.auth.admin.updateUserById(user_id, { ban_duration: active ? "none" : "876000h" });
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  }

  if (action === "update") {
    const { user_id, full_name, role, depot_id, employee_id } = body;
    const { error } = await admin.from("profiles")
      .update({ full_name, role, depot_id: depot_id ?? null, employee_id: employee_id ?? null })
      .eq("user_id", user_id);
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  }

  return json({ error: "عملية غير معروفة" }, 400);
});
