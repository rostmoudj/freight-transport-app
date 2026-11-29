import { useState } from "react";
import { Modal } from "../lib/ui";

export const APP_VERSION = "1.2.0";

const NOTES: { v: string; date: string; items: string[] }[] = [
  {
    v: "1.2.0",
    date: "29/11/2026",
    items: [
      "خط عربي جديد: Noto Kufi Arabic، أوضح في الحروف والأرقام.",
      "الأرقام والمبالغ بنفس الخط، مرتبة تحت بعضها في الجداول.",
      "الخط راهو داخل التطبيق، يتحمل حتى إذا الإنترنت ضعيفة.",
    ],
  },
  {
    v: "1.1.0",
    date: "29/11/2026",
    items: [
      "تصميم جديد كامل على شكل Halwa Trans: قائمة جانبية بلون الطريق، أزرار باللون الأصفر، وأيقونات خطية في بلاصة الإيموجي.",
      "خطوط جديدة: Readex Pro للعناوين، IBM Plex Sans Arabic للنصوص، والأرقام بخط ثابت باش يتقراو مليح.",
      "على التيليفون: الجداول تولي بطاقات سهلة القراءة، شريط علوي فيه اسم الصفحة، وأيقونات في الشريط السفلي.",
      "صفحة دخول جديدة، ونوافذ بعنوان داكن.",
      "الصناديق: بطاقات أوضح، والرصيد الكلي بلون مميز.",
    ],
  },
  {
    v: "1.0.0",
    date: "29/11/2026",
    items: [
      "إطلاق Trans Speed: قاعدة بيانات واحدة للقرارة والجزائر.",
      "القوائم: إنشاء قائمة، إضافة الكوليات، حالة الدفع والتوزيع، والطباعة.",
      "الزبائن: حساب كل زبون (BON TRANSPORT) مع الرصيد وكل العمليات.",
      "الديون: كل الكوليات المرفوعة أو اللي تدفع عند الوصول، مع تسجيل الدفع.",
      "الصناديق: صندوق القرارة، صندوق الجزائر، الصندوق العام، والرصيد الكلي — مع التحويل بين الصناديق والعدّ بالفئات.",
      "الحوالات، الرحلات ومصاريف السائقين، وحسابات العمال.",
      "الدخول برقم الهاتف والرمز، وكل واحد يشوف واش يخصو.",
      "صفحة استيراد بيانات 2026 وصفحة ملاحظات الاستيراد.",
    ],
  },
];

export default function WhatsNew() {
  const key = "ts-seen-version";
  const [show, setShow] = useState(() => {
    try { return localStorage.getItem(key) !== APP_VERSION; } catch { return false; }
  });
  if (!show) return null;
  const close = () => { try { localStorage.setItem(key, APP_VERSION); } catch { /* ignore */ } setShow(false); };
  const n = NOTES[0];
  return (
    <Modal title={`ما الجديد — الإصدار ${n.v}`} onClose={close}>
      <p className="muted small">{n.date}</p>
      <ul style={{ lineHeight: 1.9, paddingInlineStart: 18 }}>{n.items.map((t) => <li key={t}>{t}</li>)}</ul>
      <button className="btn" onClick={close}>فهمت</button>
    </Modal>
  );
}
