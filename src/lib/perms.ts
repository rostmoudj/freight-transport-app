/** Permission catalogue — the database enforces the same keys through can() in RLS. */
export type Perm = { key: string; label: string; hint?: string };
export type PermGroup = { title: string; perms: Perm[] };

export const PERM_GROUPS: PermGroup[] = [
  { title: "الرحلات (القوائم)", perms: [
    { key: "manifests.view", label: "الاطلاع على الرحلات" },
    { key: "manifests.create", label: "إنشاء رحلة جديدة" },
    { key: "manifests.edit", label: "تعديل الرحلات: الأسعار والدفع والتوزيع" },
    { key: "manifests.edit_locked", label: "تعديل الرحلات المقفلة", hint: "الرحلات الأقدم من مدة القفل المحددة في الإعدادات" },
    { key: "manifests.delete", label: "حذف الرحلات" },
    { key: "parcels.scan", label: "مسح الطرود (تحميل، وصول، تسليم)", hint: "من صفحة «مسح الطرود» بكاميرا الهاتف" },
    { key: "prices.edit", label: "تعديل قائمة الأسعار وحذف الأسعار", hint: "الأسعار تُحفظ وحدها من الرحلات؛ هذه الصلاحية لتصحيحها يدويًا" },
  ] },
  { title: "الزبائن والحسابات", perms: [
    { key: "clients.view", label: "الاطلاع على الزبائن وكشوف حساباتهم" },
    { key: "clients.edit", label: "إضافة الزبائن وتعديل معلوماتهم" },
    { key: "ledger.payment", label: "تسجيل دفعات الزبائن والمبالغ على الحساب" },
    { key: "ledger.delete", label: "حذف عمليات من كشف الحساب" },
    { key: "clients.merge", label: "دمج زبونين" },
    { key: "clients.delete", label: "حذف الزبائن" },
  ] },
  { title: "الديون", perms: [
    { key: "debts.view", label: "الاطلاع على الديون" },
    { key: "debts.collect", label: "تحصيل الديون" },
  ] },
  { title: "الصناديق", perms: [
    { key: "cash.view", label: "الاطلاع على الصناديق" },
    { key: "cash.all_boxes", label: "العمل على جميع الصناديق", hint: "دونها يقتصر المستخدم على صندوق مخزنه" },
    { key: "cash.entry", label: "تسجيل الإيرادات والمصروفات" },
    { key: "cash.edit", label: "تعديل الحركات والجرد" },
    { key: "cash.delete", label: "حذف الحركات والجرد" },
    { key: "cash.count", label: "جرد الصندوق" },
    { key: "cash.box_transfer", label: "التحويل بين الصناديق واستلامه" },
  ] },
  { title: "الحوالات المالية", perms: [
    { key: "transfers.view", label: "الاطلاع على الحوالات" },
    { key: "transfers.create", label: "تسجيل حوالة جديدة" },
    { key: "transfers.pay", label: "دفع الحوالة للمستفيد" },
    { key: "transfers.delete", label: "حذف الحوالات" },
  ] },
  { title: "حسابات السائقين", perms: [
    { key: "trips.view_all", label: "الاطلاع على جميع حسابات السائقين" },
    { key: "trips.create", label: "فتح حساب سائق لرحلة" },
    { key: "trips.edit", label: "تعديل حسابات السائقين وإنهاؤها ومصاريفها" },
    { key: "trips.delete", label: "حذف حسابات السائقين" },
    { key: "trips.own", label: "السائق: حسابه فقط (عداد الوصول والمصاريف)" },
  ] },
  { title: "العمال", perms: [
    { key: "employees.view", label: "الاطلاع على العمال وأجورهم" },
    { key: "employees.edit", label: "إضافة العمال وتعديل معلوماتهم" },
    { key: "employees.ledger", label: "الأجور والسلف والكراء" },
  ] },
  { title: "الإدارة", perms: [
    { key: "issues.view", label: "الاطلاع على ملاحظات الاستيراد" },
    { key: "issues.resolve", label: "معالجة ملاحظات الاستيراد" },
    { key: "settings.edit", label: "تعديل الإعدادات العامة والشاحنات" },
    { key: "audit.view", label: "صفحة سجل العمليات (كل ما قام به الجميع)" },
    { key: "history.view", label: "عرض سجل التعديلات لكل عنصر (زر الساعة)" },
  ] },
];

export const EDITABLE_ROLES = ["manager", "agent", "driver", "viewer"] as const;

/** general settings with their defaults (stored in the settings table, one row per key) */
export type Settings = {
  company: { name_ar: string; name_lat: string; phone1: string; phone2: string; address_grr: string; address_alg: string; hours: string; rc: string; nif: string };
  manifest_lock_days: number;
  manifest_default_pay_mode: string;
  manifest_default_commission: number;
  client_phone_required: boolean;
  km_rate_default: number;
  km_rates: number[];
  trip_road_advance: number;
  trip_default_route: string;
  transfer_commission_rate: number;
  transfer_commission_min: number;
  cash_block_negative: boolean;
  cash_large_expense: number;
  cash_count_tolerance: number;
  debt_overdue_days: number;
  idle_logout_minutes: number;
};

export const DEFAULT_SETTINGS: Settings = {
  company: { name_ar: "نقل البضائع حلوى", name_lat: "Transpeed", phone1: "", phone2: "", address_grr: "", address_alg: "", hours: "", rc: "", nif: "" },
  manifest_lock_days: 0,
  manifest_default_pay_mode: "origin",
  manifest_default_commission: 0.25,
  client_phone_required: false,
  km_rate_default: 7.5,
  km_rates: [7.5, 8.5],
  trip_road_advance: 20000,
  trip_default_route: "القرارة ⇄ الجزائر",
  transfer_commission_rate: 0.0025,
  transfer_commission_min: 0,
  cash_block_negative: false,
  cash_large_expense: 0,
  cash_count_tolerance: 0,
  debt_overdue_days: 30,
  idle_logout_minutes: 0,
};
