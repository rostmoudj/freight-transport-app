import { int } from "../lib/fmt";
import { useState } from "react";
import { useAuth } from "../lib/auth";
import { must, sb, tr } from "../lib/supabase";
import { Card, ErrorBox, Page, useAsync } from "../lib/ui";
import { tf, tt } from "../lib/i18n";

// insertion order respects foreign keys
const ORDER = [
  "vehicles", "employees", "clients", "manifests", "manifest_items", "client_ledger",
  "trips", "trip_expenses", "employee_ledger", "money_transfers", "cash_movements", "cash_counts",
  "rent_payments", "load_products", "import_issues",
];
const LABELS: Record<string, string> = {
  vehicles: tt("الشاحنات"), employees: tt("العمال"), clients: tt("الزبائن"), manifests: tt("الرحلات"), manifest_items: tt("الطرود"),
  client_ledger: tt("حسابات الزبائن"), trips: tt("الرحلات"), trip_expenses: tt("مصاريف الرحلات"), employee_ledger: tt("حسابات العمال"),
  money_transfers: tt("الحوالات"), cash_movements: tt("حركات الصناديق"), cash_counts: tt("جرد الصناديق"), rent_payments: tt("الكراء"),
  load_products: tt("منتجات اتفاقية الحمولة"), import_issues: tt("ملاحظات الاستيراد"),
};

type Bundle = { format: "trans-speed-bundle"; version: number; label: string; created: string; tables: Record<string, any[]> };

export default function ImportPage() {
  const { profile } = useAuth();
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [log, setLog] = useState<{ t: string; n: number; done: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const runs = useAsync(async () => must(await sb.from("import_runs").select("*").order("created_at", { ascending: false })), []);

  if (profile?.role !== "admin") return <Page title={tt("استيراد البيانات")}><div className="alert bad">{tt("هذه الصفحة للمدير العام فقط.")}</div></Page>;

  async function pick(file: File) {
    setErr(null); setBundle(null); setDone(false);
    try {
      const b = JSON.parse(await file.text()) as Bundle;
      if (b.format !== "trans-speed-bundle" || !b.tables) throw new Error(tt("هذا الملف ليس ملف بيانات Trans Speed"));
      setBundle(b);
    } catch (e) { setErr((e as Error).message); }
  }

  async function run() {
    if (!bundle) return;
    if ((runs.data ?? []).some((r: any) => r.label === bundle.label) &&
      !confirm(tt("هذا الملف مستورد مسبقًا، وقد تتكرر البيانات عند إعادة استيراده. هل أنت متأكد؟"))) return;
    setBusy(true); setErr(null);
    const tables = ORDER.filter((t) => bundle.tables[t]?.length);
    const l = tables.map((t) => ({ t, n: bundle.tables[t].length, done: 0 }));
    setLog(l);
    try {
      for (let k = 0; k < tables.length; k++) {
        const t = tables[k], rows = bundle.tables[t];
        for (let i = 0; i < rows.length; i += 400) {
          const chunk = rows.slice(i, i + 400);
          // same file imported twice → rows with the same id are skipped, nothing is duplicated
          const { error } = await sb.from(t).upsert(chunk, { onConflict: "id", ignoreDuplicates: true });
          if (error) {
            if (/duplicate key|unique/i.test(error.message))
              throw new Error(tf("{0}: هذه البيانات موجودة في البرنامج مسبقًا (استُورد ملف آخر من قبل)، فلا داعي لإعادة الاستيراد.", LABELS[t]));
            throw new Error(`${LABELS[t]}: ${tr(error.message)}`);
          }
          l[k].done = Math.min(i + 400, rows.length); setLog([...l]);
        }
      }
      must(await sb.from("import_runs").insert({ label: bundle.label, stats: Object.fromEntries(tables.map((t) => [t, bundle.tables[t].length])), created_by: profile?.user_id }));
      setDone(true); runs.reload();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  return (
    <Page title={tt("استيراد البيانات")}>
      <Card title={tt("1. اختر ملف البيانات")}>
        <p className="muted small">{tt("ملف البيانات المُعدّ من ملفات Excel لسنة 2026 (بامتداد ‎.json). تُستورد البيانات كما هي في الملفات، وتظهر الأخطاء في صفحة «ملاحظات الاستيراد».")}</p>
        <input type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} disabled={busy} />
      </Card>
      <ErrorBox msg={err} />
      {bundle && (
        <Card title={tf("2. محتوى الملف: {0}", bundle.label)}>
          <table><tbody>
            {ORDER.filter((t) => bundle.tables[t]?.length).map((t) => {
              const g = log.find((x) => x.t === t);
              return (<tr key={t}><td>{LABELS[t]}</td><td className="num">{int(bundle.tables[t].length)}</td>
                <td style={{ width: "40%" }}>{g && <progress max={g.n} value={g.done} style={{ width: "100%" }} />}</td></tr>);
            })}
          </tbody></table>
          {done ? <div className="alert ok" style={{ marginTop: 12 }}>{tt("✓ تم الاستيراد بنجاح.")}</div> :
            <button className="btn" style={{ marginTop: 12 }} onClick={run} disabled={busy}>{busy ? tt("جارٍ الاستيراد… لا تغلق الصفحة") : tt("3. ابدأ الاستيراد")}</button>}
        </Card>
      )}
      {(runs.data ?? []).length > 0 && (
        <Card title={tt("الاستيرادات السابقة")}>
          <table><tbody>{runs.data!.map((r: any) => <tr key={r.id}><td>{r.label}</td><td className="ltr">{new Date(r.created_at).toLocaleString("fr-DZ")}</td></tr>)}</tbody></table>
        </Card>
      )}
    </Page>
  );
}
