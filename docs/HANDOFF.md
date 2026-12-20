# تسليم بين الجلسات

> **اقرأه أولاً، وحدّثه في نهاية كل جلسة.** مختصر عمداً: الحالة، وأين الكود، والفخاخ.
> **لتوفير التوكنز:** اقرأ فقط ما تحتاجه المهمة. `HANDOFF-HISTORY.md` (~70KB) ابحث فيه بـ `grep` ولا تقرأه كاملاً، و`API.md` و`BANK-SMS.md` و`DESIGN.md` اقرأ منها القسم المطلوب فقط (`grep -n "^#"` أولاً). خريطة الكود في القسم 4 تغني عن الاستكشاف.
> آخر تحديث: 2026-12-20 (D-54).

## 1. المالك وطريقة العمل

- **العربي الخليجي**: الشرح بالعربي البسيط، والمصطلحات التقنية بالإنجليزي. يعرف Java وSpring وAngular وFlyway، وليس خبيراً في السيرفرات.
- **Claude يتحكم في كل شيء ممكن.** بيد المالك فقط: تسجيل الدخول للخدمات، وإنشاء الحسابات، والدفع، والموافقة على الشروط، وإعدادات Windows. لا يحب البحث في واجهات المواقع: استخرج القيم بأوامر.
- **commit وpush على `main` فقط بطلبه** (عادة: "نعم، commit push"). `main` ينشر التطبيق والسيرفر مباشرة.
- **كل نشر للواجهة يرفع الإصدار** (MAJOR.MINOR.PATCH): `version` في `frontend/package.json` (و`package-lock.json`)، ومدخل جديد **أول** `frontend/src/changelog.json` بالتاريخ و1–3 ملاحظات عربية قصيرة للمستخدم. ميزة = MINOR، وإصلاح = PATCH. إذا اختلفا يفشل البناء. بدون رفع لا يظهر شريط التحديث.
- **أي تصميم جديد:** نقاش ونماذج مرئية قبل الكود (النماذج فكرة، لا الشكل النهائي). **طلب صغير وواضح منه** (مثل B-21) يُنفَّذ مباشرة ويُكتب قراره.
- **يجرّب على الآيفون ويرسل صوراً.** اشرح خطوات الآيفون واحدة واحدة بالأسماء الإنجليزية كما تظهر عنده.
- **الأسرار** في `.env` يضعها بنفسه: لا تطلبها ولا تطبعها. **المستودع عام:** لا أرقام ولا أسماء من بياناته الحقيقية في `docs/` أو الاختبارات أو الكود.

## 2. الحالة الآن

- **المراحل 0 إلى 11 مكتملة ومنشورة.** آخرها رسائل البنك ([BANK-SMS.md](BANK-SMS.md))، و**جرّبها المالك على الآيفون بعملية حقيقية ونجحت** (2026-11-08). بعدها B-21 (تغيير يوم الطلب) وحقل الكلمة داخل الفئة (`e03eb2e`)، وإصلاح نسب "حسب الفئة" في الإحصاءات (`4e639cd`، تعارض كلاس `.pc`). ثم **D-40 "الوقت ضد الفلوس"** (حلقتان في "تقدر تصرف"، و"الراتب باجر"، `b645469`)، وحذف الخط المنقّط تحت "اليوم" (`.day-tog`، D-23): جُرّب في المتصفح المدمج بمقاس الآيفون، فاتح وداكن، **ولم يُجرَّب على الآيفون ولم يُرفع بعد**.
- **التقرير الأكاديمي** (`docs/report/`، إنجليزي وعربي، `.md` و`.docx` و`.pdf`) مكتوب حتى المرحلة 11. **خاص بالمالك: محلي فقط (`.gitignore`)، لا يُرفع.** لا يُقرأ في العمل العادي. التحويل لـ Word: `node docs/report/tools/to-docx.mjs jobs`، ثم `preview_start` باسم `report-tools` (يرسم المخططات والمعادلات، انتظر `DONE`)، ثم `node docs/report/tools/to-docx.mjs` و`to-pdf.mjs` (PDF عبر Edge headless). المعاينة: `preview.html?f=...docx` و`pdfview.html?f=...pdf&from=1&n=4` على المنفذ 4310. لا نص عربي داخل معادلة `$$` (MathJax يقطّع الحروف): رموز لاتينية ثم شرحها بالعربي.
- **بيد المالك الآن:** إضافة كلمات التصنيف من الإعدادات ← رسائل البنك (`CHARITY`، و`CAFE`...). بدون كلمات كل الطلبات "اختر الفئة".
- **B-22 الرقم على الأيقونة** (2026-11-14): كل طلب جديد يرسل Web Push باسم التطبيق وفيه عدد الطلبات (`PendingPush`)، والتطبيق يعيد الرقم = `pendingTotal`. **بيد المالك:** يطفئ التنبيهات ويبقي الشارات في إعدادات الآيفون، ويقرر حذف Show Notification من الاختصار (B-08). **يعمل على الآيفون (2026-11-14).** بعده **D-41 قسم "الإشعارات"** في الإعدادات (مفتاح الجهاز `DevicePush`، و`bankSmsPush` في `V10`، والتذكير لم يعد يلغي تسجيل الجهاز): جُرّب في المتصفح، **ولم يُجرَّب على الآيفون**. وقلنا له يطفئ **Notify When Run** لإخفاء "Running your automation".
- **B-24 مطابقة رصيد البنك** (2026-11-29، الإصدار **1.6.0**، **مرفوع ومنشور** (`6338220`، والسيرفر بنشر يدوي، `V11` مطبّق)، **لم يُجرَّب على الآيفون**): الرسالة تُقرأ برصيدها، والفرق = (المتبقي في الدورة المفتوحة − الطلبات المعلّقة − فرق "تخطَّ") − رصيد آخر رسالة. سطر في الإشعار، وشريط `app-bank-diff-bar` في الرئيسية والمراجعة، و"سجّل الفرق" عملية عملية. `V11`، و`BalanceCheck` و`BankBalances` و`BalanceSettleService`، والتفاصيل في [BANK-SMS.md](BANK-SMS.md) B-24 و4.10. جُرّب بالـ mock في المتصفح (فاتح وداكن و320px، والدخل، وتغيّر الفرق والنافذة مفتوحة). **فحص الاحتمالات** (`BankBalanceScenariosTest`) كشف 8 زلات وأُصلحت (الرصيد مربوط بدورته، واللصق فقط إذا يتبع المحفوظ، والرسالة بدون رصيد).
- **D-43 الأداء** (2026-11-29، الإصدار **1.6.2**، **لم يُجرَّب على الآيفون**): الخلفية ثابتة تحت الزجاج، والحفظ يتسكّر عند الضغط (`EntrySheet.send`، وعند الفشل `EntrySheets.retry`)، و"اعتماد" و"تجاهل" في المراجعة فوريان (`CardDone.request`، والبطاقة `gone` ترجع عند الفشل)، والإحصاءات تُجلب بعد الرئيسية (`ExpensesStore.stats`)، ومفاتيح JWKS دافئة (`SecurityConfig.jwkSource`)، و`keepalive-time`، وإشعار البنك بعد الرد. التفاصيل في [DESIGN.md](DESIGN.md) D-43. عرض آخر أرقام محفوظة عند الفتح: **رفضه المالك**، لا يُقترح مرة ثانية.
- **D-44 + D-45 الحركة والهيدر** (2026-12-18، الإصدار **1.7.0**، **مرفوع، ولم يُجرَّب على الآيفون**): المراجعة تنزلق بدل القفزة (`PendingView.closeGap`) وترجع للرئيسية مباشرة، وبطاقة الذكر والإشعار وقائمة الاسم تختفي بتلاشي (`animate.leave`)، ومستمع `touchstart` فارغ في `main.ts` لضغطة Safari. **الهيدر سطر واحد يختفي مع السكرول** (`Shell.away`)، والدورة في `expenses-layout` (`cyc-row`)، وحبة تنزلق في الشريط السفلي (`ExpensesLayout.placePill`). ضبابية البطاقات في الرئيسية فقط (`html.x-wallet`)، و`PreloadAllModules`. شاشة البداية رجعت لسرعتها الأصلية (2.9 ثانية) في 1.7.1 بطلب المالك: **لا تُسرَّع**. جُرّب بالـ mock (فاتح وداكن و320px). التفاصيل في [DESIGN.md](DESIGN.md) D-44 وD-45.
- **D-46 وD-47 النسخ والحذف بالسحب فوريان** (2026-12-18): النسخ في **1.7.1** (مرفوع، **جرّبه المالك وأعجبه**: "بيرفكت وسموث")، والحذف و"تراجع" في **1.7.2** (مرفوع، **ولم يُجرَّب على الآيفون**). القوائم = رد السيرفر + ما حدث هنا (`day-lists.ts`، و`ExpensesStore.recent` و`shownDays`، `extras` و`hidden`)، والحركة في `row-motion.ts`. جُرّب بالـ mock بتأخير 400ms: الفشل، والتراجع قبل الرد وبعده، وحذفان معاً، وآخر مصروف في يوم، والبحث، ويوم آخر في الرئيسية. التفاصيل في [DESIGN.md](DESIGN.md) D-46 وD-47.
- **D-48 حركة الاعتماد** (2026-12-19، الإصدار **1.7.3**، **مرفوع، ولم يُجرَّب على الآيفون**): البطاقة ← الكوين ← الرئيسية بأرقامها الجديدة ← بطاقة الذكر، كل خطوة بعد اللي قبلها (`PendingView.goHome`، و`ExpensesStore.nextHome`، والحركة `to-home`). قيست إطاراً بإطار: آخر طلب، و3 طلبات، واعتمادان ورا بعض، والفشل، والشبكة البطيئة. التفاصيل في [DESIGN.md](DESIGN.md) D-48.
- **D-49 إيقاع هادي لكل التطبيق** (2026-12-19، الإصدار **1.8.0**، **مرفوع، ولم يُجرَّب على الآيفون**): المنحنيات في `tokens.scss`، والكوين قوس ناعم والأرقام تنتظر هبوطه، ولا شيء يفتح أو يختفي بقفزة. سُجّلت كل حركة بـ `scripts/measure-motion.mjs`. **يُنتبه له على الآيفون:** بطاقة "تقدر تصرف" الزجاجية عند فتح شريط الأيام (تنزلق بـ `transform`). **ومعه D-50:** شاشة البداية قطعها عناصر HTML على الـ GPU (كانت داخل SVG تتقطع على الآيفون)، والشغل تحتها مؤجل (`core/boot.ts`). التفاصيل في [DESIGN.md](DESIGN.md) D-49 وD-50.
- **D-51 تحديث واضح** (2026-12-19، الإصدار **1.8.1**، **مرفوع، ولم يُجرَّب على الآيفون**): `AppUpdate` يفحص عند كل فتح، وشريط "يتحمّل" ثم "جاهز"، ورسالة "تم التحديث إلى X" مع "شو الجديد"، وصف "التحديث" في الإعدادات. جُرّب محلياً بتحديثين حقيقيين (بضغطة، وبإغلاق وفتح) وبدون اتصال. التفاصيل في [DESIGN.md](DESIGN.md) D-51.
- **D-52 النسخ والحذف بنفس الإيقاع** (2026-12-19، الإصدار **1.8.2**، **مرفوع، ولم يُجرَّب على الآيفون**): نفس الشكل وأهدأ (`row-motion.ts`، والمدد في أوله). **ومعه D-53:** مراجعة نصوص الذكر، اختارها المالك نصاً نصاً (73، وكلها مُتحقَّق منها). التفاصيل في [DESIGN.md](DESIGN.md) D-52 وD-53.
- **D-54 الشريط السفلي يطلع لنص الشاشة** (2026-12-20، الإصدار **1.8.3**، **مرفوع، ولم يُجرَّب على الآيفون**): iOS يحسب كيبورداً تسكّر. `core/pwa/keyboard.ts` يسكّر الكيبورد قبل حذف أي خانة، ويرجّع العناصر الثابتة إذا علّق. السبب مستنتج من فيديو المالك ولم يُعَد على الكمبيوتر (جُرّب بـ `visualViewport` وهمي فقط). إذا رجعت المشكلة: اسأله عن إصدار iOS وآخر شيء كتبه. التفاصيل في [DESIGN.md](DESIGN.md) D-54.
- **التالي: المرحلة 12 (دعوة الأهل والأصدقاء).** قرار معلّق: (1) **زر "مشاركة الدعوة"** في S-30 (`navigator.share` ونسخ) برسالة جاهزة: الرابط، والتثبيت، و"ادخل بإيميلك واكتب الرمز" **(الاقتراح، بدون أسرار جديدة)**، أو (2) إيميل دعوة عبر `POST /auth/v1/invite` بقالب عربي (يحتاج توكن Supabase). الآن الدعوة تُنشئ مستخدم Supabase بدون إيميل (`SupabaseAuthAdmin.createUser`). بعد القرار: شخص واحد أولاً. **وقرار ثانٍ معلّق: رابط أقصر قبل دعوة الأهل** (`github.io/M-SAL2.0` "شكله سيء"): `m-sal.app` (حوالي 14–20$ بالسنة، يشتريه المالك، ويبقى على GitHub Pages بنطاق خاص) أو `m-sal.pages.dev` (مجاني، نقل الواجهة لـ Cloudflare Pages). الاثنان بدَوا متاحين (2026-11-08)، و`msal.pages.dev` محجوز. أي تغيير: إعادة التثبيت والدخول والصور، وتحديث CORS وSupabase Site URL، ولـ `og:image` لمعاينة واتساب.
- **لم يُجرَّب على الآيفون:** صورة البطاقة من الألبوم، وشاشة القفل مع Face ID، ومصاريف الفئة في الإحصاءات (D-39)، وصفحة المراجعة بالكامل (الاعتماد وB-21).
- **D-40 ثلاث حالات للحلقة** (2026-11-21): أخضر إذا الصرف ≤ الوقت، وأصفر "صرفك أسرع بشوي" لفرق 1–5 نقاط، وبرتقالي فوق 5 (`pace()` يرجع `level`). **لم يُجرَّب على الآيفون.**
- **B-23 لصق رسالة فاتت** (2026-11-21، مرفوع `33bc3e0`، **لم يُجرَّب على الآيفون**): `POST /sms/paste` (JWT، نفس `SmsIngestService.ingest`)، و`paste-sms-sheet.ts` و`paste-sms.ts`، وزر في نافذة المصروف ورابط في المراجعة. السبب: رسالة ضاعت بخطأ `-1009` (الجوال بدون إنترنت). المالك عنده كلمة `FESCO SUPERMARKET LLC` ← بقالة، وليس `SUPERMARKET` عامة.
- **D-42 الذكر والشكر بعد الإضافة** (2026-11-14): **مرفوع (`5bac512`)، والخلفية الضبابية معه. لم يُجرَّب على الآيفون.** `features/gratitude/` (`Gratitude` و`GratitudeHost` في الـ shell، والنصوص `gratitude-texts.json` تُحمَّل عند أول استخدام في ملف منفصل). بعد كل إضافة (مصروف، ودخل، واختصار، ونسخ) بطاقة في الوسط بعد الكوين والشاشة خلفها ضبابية (`.gr-float`، و"تراجع" فوقها)، وفي مراجعة البنك بعد آخر طلب فقط، وبطاقة "وصل الراتب" لدورة جديدة مفتوحة. 73 نصاً (D-53: 61 آية من Tanzil، و12 ذكراً ودعاءً من البخاري ومسلم، باختيار المالك: لا يُضاف ولا يُحذف نص بدونه). الألفاظ والأرقام مُتحقَّق منها (2026-12-19). صفحة المراجعة `docs/GRATITUDE-TEXTS.md` تُولَّد بـ `node scripts/gratitude/review.mjs`، وأي آية جديدة بـ `scripts/gratitude/verse.mjs` (لا تُكتب يدوياً).
- **الإصدارات وشريط التحديث** (2026-11-27، الإصدار **1.5.0**): التاريخ من 1.0.0 (الإطلاق 11-01) إلى 1.5.0، باختيار المالك. `scripts/write-env.mjs` يفحص الإصدار ويكتب `public/version.json` (مستثنى من git، ولا يدخل كاش الـ worker). الفحص في `AppUpdate` (D-51)، وشريط "تحديث X جاهز" و"حدّث" في الـ shell يظهر فقط بدون نافذة أو بطاقة شكر مفتوحة، وفي الرئيسية والمصاريف والإحصاءات والميزانية (لا في المراجعة ولا الإدارة)، ويحفظ الميزانية قبل إعادة التحميل. وقسم "عن التطبيق" آخر الإعدادات (الإصدار، وما الجديد، والإصدارات السابقة، والبناء). **جُرّب محلياً بنسخ مؤقتة 1.5.1–1.5.3، ولم يُجرَّب على الآيفون.**
- **اقتراحات لاحقة (غير ضرورية):** تنبيهات Dependabot، وRLS على `flyway_schema_history` (في `V11`)، ومسح أرقام بياناته القديمة من تاريخ git (يحتاج `push --force`: قراره).

## 3. أين كل شيء

| الشيء | أين |
|---|---|
| التطبيق | https://abdullahaltaher.github.io/M-SAL2.0/ (GitHub Pages، `pages.yml` عند push على `main` في `frontend/**`) |
| السيرفر | https://m-sal2.onrender.com (Render Starter، Singapore، `render.yaml`، ينشر بعد نجاح CI على `main`، حوالي 3 دقائق) |
| قاعدة البيانات والدخول | Supabase مشروع `M-SAL2.0` (ref `bzdzveckpxmmdoqcfewv`)، Session pooler `aws-0-ap-southeast-1.pooler.supabase.com:5432` |
| الإيميلات (رمز الدخول) | Gmail المالك بـ App Password عبر `scripts/apply-auth-email.mjs`، والقالب `docs/supabase/otp-email.html` |
| النسخ الاحتياطي | مستودع خاص `M-SAL2.0-backups`، يومياً 03:30 دبي ([BACKUP.md](BACKUP.md)). القالب `ops/backup/` |
| CI | `ci.yml` على `main` وطلبات الدمج: `./mvnw -B -q verify`، و`npm test`، و`npm run build` |
| M-SAL القديم | لا يُلمس. نسخة للقراءة في `C:\Users\User\IdeaProjects\M-SAL` |

**المراجع:** `BUSINESS_RULES.md` (القسم 11 = أين يُختبر كل قاعدة)، و`API.md` (القسم 3 الأخطاء، و4 المسارات، و9 قرارات التنفيذ)، و`SCREENS.md` (أوله: فروق التصميم ورسائل البنك)، و`DESIGN.md` (`D-01` إلى `D-39`)، و`BANK-SMS.md` (القرارات `B-01` إلى `B-21` في القسم 3، والتنفيذ في 4.9).

## 4. خريطة الكود

- **السيرفر** `backend/src/main/java/com/abdullah/msal2/`، وحدة لكل خدمة (Controller ← Service ← Repository):
  `me` (SRV-000) · `expenses` (SRV-001، و`EntryService.home` فيها `pendingCount`) · `budget` (002) · `cycles` (003، الحسابات في `Cycles` و`CycleSummary`) · `accounts` (004) · `categories` (005) · `stats` (006) · `importer` (007) · `receipt` (008) · `users` (009) · `push` (التذكير اليومي، و`UserPush` يرسل لكل أجهزة المستخدم) · `banksms` (011، و`PendingPush` للرقم على الأيقونة، و`BalanceCheck` فرق البنك B-24).
  `system/`: `security/SecurityConfig` (JWT)، و`access/ServiceAccessInterceptor` (الصلاحية والحدود)، و`error/ErrorCode` (كل الأكواد)، و`audit/AuditService`، و`time/Today` (اليوم بتوقيت المستخدم)، و`web/Inputs` (تحليل المبالغ والتواريخ)، و`web/RequestSizeFilter`.
  الجداول: `src/main/resources/db/migration/V1`–`V11`. **التالي `V12`.**
- **الاختبارات** `backend/src/test/...`: `IntegrationTest` (الأساس: Testcontainers، والساعة ثابتة 2026-11-11 08:00Z، و`signUp`، و`budgetOf`، و`accountOf`، و`categoryOf`)، و`system/IsolationTest`، و`banksms/FakeSms` (رسائل وهمية).
- **الواجهة** `frontend/src/app/`: `app.routes.ts` · `core/api/api.ts` و`models.ts` (كل المسارات والأشكال) · `core/session/session-store.ts` · `features/expenses/` (`home-view`، و`entries-view`، و`entry-sheet` + `entry-sheets.ts` تفتح كل النوافذ، و`expenses-store.ts`، و`pending-view.ts`، و`pace-rings.ts` حلقتا D-40 ونص الأيام الباقية، و`bank-diff-bar.ts` و`bank-diff-sheet.ts` فرق البنك B-24) · `core/pwa/app-status.ts` (عدم الاتصال) و`app-update.ts` (التحديث، D-51) و`app-badge.ts` (الرقم على الأيقونة، B-22) و`device-push.ts` (مفتاح الجهاز، D-41) و`keyboard.ts` (كيبورد الآيفون والعناصر الثابتة، D-54) · `features/gratitude/` (D-42) · `features/budget/` · `features/stats/` · `features/settings/` (`settings-sheet.ts`، و`bank-sms-sheet.ts`، و`shortcut-setup.ts`) · `shared/components/icon.ts` (الأيقونات) · `shared/sheet/` (النوافذ، و`Dialogs` تستبدل النافذة الحالية).
  الإصدارات: `frontend/src/changelog.json` (الأحدث أولاً)، ويُعرض في `settings-sheet.ts`.
  الأنماط: `styles/tokens.scss` (الألوان فاتح وداكن)، و`styles/glass.css` (كل الشكل، والأقسام الجديدة في آخره).

## 5. التشغيل والتجربة

- **Git Bash:** `export PATH="$PATH:/c/Program Files/Docker/Docker/resources/bin:/c/Program Files/GitHub CLI"`، و`MSYS_NO_PATHCONV=1` قبل `docker run`. **لا Python:** استخدم Node. للمسارات مع Node استخدم `C:/Users/...` وليس `/c/Users/...`.
- **Docker Desktop** غالباً متوقف في جلسة جديدة: `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"` (PowerShell)، وانتظر `docker info`. الاختبارات تحتاجه. `docker compose up -d --build`: قاعدة على **5433** وسيرفر على **8080** (5432 لـ Postgres آخر، لا تلمسه).
- **الاختبارات:** `backend/./mvnw -q -o test` (277، ~3 دقائق، شغّلها في الخلفية)، و`frontend/npx ng test --watch=false` (145)، و`npm run build` (الحزمة الأولى ~487KB، الحد 500KB). لاختبار واحد: `-Dtest='BankSmsApiTest'`.
- **الواجهة بدون دخول (الأسرع):** `preview_start` باسم `frontend`، ثم `resize_window` بـ `mobile`، ثم افتح `/login` ونفّذ بـ javascript_exec:
  `window.__mockGo = '/expenses/home'; await import('/dev/mock-api.js?' + Date.now())`
  الملف `frontend/dev/mock-api.js`: API وجلسة وهميان (`ng serve` فقط، ليس في البناء)، وحالته في `window.__mock` (`pending`، و`settings`، و`groups` بنود الميزانية، و`entries` مع الحذف والتراجع، و`last` = آخر جسم أُرسل)، ودورتان (`cy0` سابقة) لتجربة أسهم الدورة. **`__mock.delay = 400`** يعطي إحساس السيرفر الحقيقي، و`__mock.failNext = true` يفشّل النسخ أو الحذف أو الاعتماد التالي. أي إعادة تحميل (تعديل ملف) تمسحه: نفّذه مرة ثانية. مسار غير موجود فيه ← 404 و`mock: unmocked` في الـ console.
- **تجربة شريط التحديث محلياً:** مؤقتاً `enabled: true` في `provideServiceWorker` (`app.config.ts`)، ثم `MSYS_NO_PATHCONV=1 npx ng build -c development --output-hashing all --service-worker ngsw-config.json --base-href /M-SAL2.0/` (فيه `dev/mock-api.js`؛ وبدون `--output-hashing all` يعيد المتصفح `main.js` القديم فيبان أن التحديث ما اشتغل)، وانسخ الناتج لمجلد في scratchpad وشغّل `node scripts/serve-pages.mjs <المجلد>` (المنفذ 4321، عبر `launch.json` و`preview_start`). ادخل بالـ mock (`import('/M-SAL2.0/dev/mock-api.js?...')`)، ثم ابنِ نسخة أعلى وانسخها فوق المجلد، ثم `document.dispatchEvent(new Event('visibilitychange'))`. حالة الـ worker: `/M-SAL2.0/ngsw/state`. أرجع كل شيء بعدها.
- **المتصفح المخفي** لا يرسم ويبطئ المؤقتات: `show_pane preview` قبل الصور، ولا تنتظر طويلاً داخل javascript_exec (يتوقف بعد 45 ثانية).
- **الدخول الحقيقي محلياً:** المالك بإيميله، أو `node scripts/dev-sign-in-link.mjs` **يشغّله المالك بنفسه**.
- **رسائل البنك بـ curl محلياً:** مستخدم وهمي في قاعدة Docker مع `sms_tokens.token_hash` = SHA-256 لرمز تولّده بـ Node (لا تطبعه)، ثم `POST http://localhost:8080/api/v1/sms/ingest`، ثم احذفه (`audit_log` ← `sms_tokens` ← `budgets` ← `user_roles` ← `app_users`).
- **بعد push:** `gh run list --limit 4` ثم `gh run watch <id>` (فلتر `--commit` بالـ SHA القصير لا يعمل).
- **Render MCP (للقراءة):** الخدمة `srv-dbj78fe7bikc73ek7mh0`، ومساحة العمل `tea-d84no0rtqb8s73fgvsu0` (مرّرها `workspaceId`). `list_deploys` (هل النسخة live)، و`list_logs` (Flyway والأخطاء)، و`get_metrics` (الذاكرة). **السيرفر ينشر فقط إذا تغيّر `backend/**` أو `render.yaml`**، فتعديلات الواجهة وحدها لا تنشره. **وRender يفحص آخر commit في الـ push فقط** (2026-11-29): commit سيرفر ثم commit واجهة في نفس الـ push = **لا نشر للسيرفر**. اجعل commit السيرفر الأخير، أو انشر يدوياً (Manual Deploy). أي تغيير في الإعدادات يحتاج موافقة المالك.

## 6. فخاخ

- **الهيدر والضبابية (D-45):** أي صفحة جديدة فيها المحفظة الطايرة تحتاج `x-wallet` على `html` (`Shell`) وإلا تبان المحفظة واضحة من ورا البطاقات. والهيدر `sticky` يتحرك بـ `transform` فقط (لا `padding` ولا ارتفاع)، و`body::before` يغطي منطقة ساعة الآيفون.
- **خانة كتابة تنحذف والكيبورد مفتوح (D-54):** نادِ `dropKeyboard()` قبل حذفها (النوافذ والصفحات مغطاة). وأي عنصر `position:fixed` جديد يُضاف لقواعد `html.vv-stuck` في آخر `glass.css`.
- **فيديو من المالك:** لا `ffmpeg` على الجهاز، وويندوز يقطّعه: `MediaComposition.GetThumbnailAsync` من PowerShell (WinRT)، و`Clips.Add` عبر reflection. الصور فيها بياناته: في scratchpad فقط.
- **قوائم المصاريف:** تُعرض من `store.recent()` و`store.shownDays()` و`track store.keyOf(e.id)`، وليس من رد السيرفر مباشرة، وإلا تختفي النسخة الفورية أو يرجع المحذوف أو ينعاد رسم الصف (D-46، D-47).
- **لا تحرّك عنصراً داخل SVG وقت شغل كثير:** Safari يرسمه على الـ main thread (Chrome وEdge لا، فلا يظهر التقطيع على الكمبيوتر). حرّك عنصر HTML حوله (D-50).
- **حركة الخروج:** `animate.leave` (Angular 22) يقيس حركات العنصر نفسه فقط (`getAnimations()` بدون أبنائه): خلّ حركة الأب أطول من حركة الابن (`.gr-out`). **ولقياس أي حركة:** سجّل كل إطار بـ `requestAnimationFrame` داخل javascript_exec (المواقع والشفافية)، أدق من الصور. المتصفح المدمج قد يرسم 4 إطارات بالثانية فقط: استخدم `node scripts/measure-motion.mjs <الحركة>` (Edge مخفي: `add`، و`approve`، و`more`، و`swap`، و`menu`، و`days`، و`pick`، و`tab`، و`section`، و`stats`، و`copy`، و`delete`، و`undo`؛ يطبع كل إطار ويحفظ `sheet.png` فيها الإطارات جنب بعض). **المنحنيات من `tokens.scss` فقط** (D-49): لا `cubic-bezier(.23,1,.32,1)` (يبان "انفجار"). وما يُفتح داخل بطاقة: `.x-grow` مع `animate.leave="x-shrink"`.
- **`view-transition-name` يقطع الضبابية:** الاسم `page` على `.view` فقط أثناء الحركة. و`skipInitialTransition` لازم، والتغيير بلا حركة يُتخطى (`page-motion.ts`). "Transition was skipped" في الـ console طبيعي في التطوير.
- **الآيفون و`backdrop-filter`:** لا تكبّر عنصراً فوق بطاقة زجاجية بحركة طي (`Collapse`): أظهره مباشرة (`@if`).
- **أسماء كلاسات عامة** (`sheet`، و`row`، و`panel`، و`field`) مستخدمة في `ledger.css` و`glass.css`: استخدم بادئة (`pc-`، و`bs-`...). و`.g-hero` فيها `overflow:hidden`. **قبل أي كلاس جديد في `glass.css`:** `grep -rn '\.NAME\b\|"NAME"' frontend/src` (كلاس `.pc` لبطاقة رسائل البنك كسر نسب الإحصاءات، والحل كان `g-pct`).
- **أيقونة داخل `app-icon`** (`display: contents`): للتدوير استهدف `app-icon:last-child svg`، وليس `svg:last-child` (يطابق كل الأيقونات).
- **Spring:** `@Transactional` من service أخرى ثم التقاط الاستثناء يجعلها rollback-only (لذلك `CategoryService.find` يرجع `Optional`).
- **الارتداد فوق وتحت** (2026-11-29، في 1.6.0): `overscroll-behavior:none` على `html` و`body` في `base.css` (الصفحة نفسها هي اللي تسكرول، ما في حاوية ثانية). النوافذ تبقى `contain`. **لم يُجرَّب على الآيفون** (Chrome على الكمبيوتر ما يرتد أصلاً).
- **السحب الجانبي:** `header.top` يمتد بهامش سالب = حشوة `.wrap` (12px في `glass.css`)؛ أي فرق يجعل الصفحة تتحرك جانبياً في الآيفون. للفحص: عنصر داخل `.wrap` يتجاوز `clientWidth` بمقاس 320 و375.
- **Guards:** `inject()` لا يعمل بعد `await`.
- **قوالب Angular:** المسافة في آخر كتلة `@if {... }` تُحذف: استخدم `&nbsp;`. و`in` كلمة محجوزة، فلا تسمِّ خاصية `in` وتستخدمها في القالب (خطأ `NG5002`).
- **CSP في `index.html`:** أي عنوان خارجي جديد يُضاف لها.
- **التخزين في الجهاز:** مفاتيح `msal2.*` فقط، والصور في IndexedDB `msal2.photos`. **ممنوع أي `mizaniya`.**
- **`backend/mvnw`** يبقى `100755` في git. و**`docker --env-file`** يأخذ القيم حرفياً.
- **`SmsSecurityConfig`:** فلتر الرمز ليس `@Component` (وإلا يعمل على كل طلب)، ويمسح أي مصادقة، فـ `jwt()` في MockMvc لا يمر من `/sms/ingest`.
- **`fetch` في الواجهة بنص وليس `URL`:** `dev/mock-api.js` يقرأ `input.url`، فكائن `URL` يكسره.
- **إشعار رسالة البنك يُرسل في thread منفصل** (`PendingPush`، D-43)، والاختبارات تشغّله مباشرة بـ `msal.push-async=false` في `IntegrationTest`، وإلا `verify(webPush…)` يفشل أحياناً.
- **`Instant.now()` في الاختبارات:** السيرفر في الاختبارات على 2026-11-11 (`NOW`)، فأي تاريخ مبني على الوقت الحقيقي ينكسر مع مرور الأيام. استخدم `NOW`.
- **الساعة الثابتة في الاختبارات:** كل الطلبات بنفس `received_at`، فابحث بالجهة (`byMerchant`) لا بالترتيب. وحد `@StrictRateLimit` 10 في الدقيقة لكل مستخدم يشمل `/sms/ingest` و`/sms/token`.
- **ملفات CRLF** (`API.md`، و`CLAUDE.md`، و`SCREENS.md`، و`DATABASE.md`، و`angular.json`): التعديل بسكربت Node يحوّل لـ LF ثم يرجع، أو بأداة Edit. `sed` و`node -e` مع `\n` لا يطابقان.
- **السكربتات الطويلة:** لا تضعها في `node -e "..."` فيها backticks أو علامات تنصيص عربية: استخدم `node - <<'EOF'` أو ملفاً في scratchpad.
- **قاعدة Docker المحلية فيها `V9`** (`V10` و`V11` يُطبَّقان مع أول تشغيل): لا يُعدَّل أي migration مطبَّق؛ الجديد `V12`، ويُضاف رقمه في `MigrationTest`.
- **`FakeSms.debit` رصيدها 4321.00:** مع دورة مفتوحة يُضاف للرسالة سطر فرق (B-24). لرسالة برصيد محدد: `FakeSms.debitLeaving`.

## 7. الأسرار والتوكنات

- **توكن Supabase** (`SUPABASE_ACCESS_TOKEN`) عند الحاجة فقط (إعدادات Auth): ينشئه المالك من https://supabase.com/dashboard/account/tokens بصلاحيتي **Project Settings** و**Auth Config** (Read and write)، محصوراً على M-SAL2.0، في `.env`، و**يُحذف بعد الاستخدام**.
- **مفاتيح VAPID** لا تُنشأ مرة ثانية (تلغي اشتراك كل الأجهزة). `VAPID_SUBJECT` = عنوان التطبيق.
- **إذا تغيّرت كلمة مرور Google أو أُلغي App Password:** تتوقف رموز الدخول. الحل: App Password جديد في `.env`، ثم `scripts/apply-auth-email.mjs`.
- **رمز الاختصار** (رسائل البنك) عند المالك فقط، وفي القاعدة بصمته SHA-256. إذا ضاع: "إنشاء رمز جديد" وتحديث الاختصار.
- **ذاكرة Render:** حوالي 320 إلى 365MB من 512MB (2026-11-14 بعد `V10`) (محلياً 309MB بعد المرحلة 11). عند 450MB تُضبط Java قبل أي تغيير للاستضافة (القاعدة 13).
