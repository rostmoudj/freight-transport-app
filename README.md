# Trans Speed · نقل البضائع حلوى

تطبيق تسيير نقل البضائع بين **القرارة ⇄ الجزائر**: القوائم، الزبائن وحساباتهم، الديون، الصناديق (القرارة، الجزائر، العام)، الحوالات، الرحلات ومصاريف السائقين، والعمال.

- الواجهة: React + Vite (عربي، RTL، تيليفون وكمبيوتر)
- قاعدة البيانات والدخول: Supabase (مشروع `trans-speed`) — الصلاحيات عبر Row Level Security
- الاستضافة: Cloudflare Pages

## التشغيل محلياً
```bash
npm install
npm run dev
```

## النشر على Cloudflare Pages
- Build command: `npm run build`
- Build output directory: `dist`
- Node version: 22 (متغير `NODE_VERSION=22`)

## الهيكل
- `src/pages/` — صفحات التطبيق
- `supabase/migrations/` — بنية قاعدة البيانات
- `supabase/functions/users/` — إنشاء المستخدمين (رقم الهاتف + رمز 6 أرقام)

> بيانات الزبائن **لا تُرفع** إلى GitHub. الاستيراد يتم من صفحة «استيراد البيانات» داخل التطبيق.
