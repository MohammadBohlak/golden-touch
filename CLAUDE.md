# CLAUDE.md — اتفاقيات مشروع Golden Touch

نظام مواعيد داخلي لصالون حلاقة. Monorepo بـ npm workspaces: `apps/api` (NestJS + Prisma + Supabase PostgreSQL) و `apps/web` (Nuxt 4 + Pinia + Tailwind 4). الواجهة عربية RTL، ثيم فاتح فقط، Mobile-first (أغلب المستخدمين على الموبايل).

## قواعد صارمة

- **لا تنفّذ** `git add` أو `git commit` أو `git push`.
- **لا Docker** إطلاقاً. قاعدة البيانات على Supabase.
- بيئة التطوير Windows 11: السكربتات بلا أوامر bash فقط (استخدم `cross-env` أو Node).
- لا مكتبات UI جاهزة، ولا axios (استخدم `$api` المبني على ofetch). لا مكتبات تواريخ — استخدم `Intl` عبر الأدوات الموجودة.
- لا ثيم داكن.

## العقد بين الواجهة والـ API

- **Swagger هو العقد**: `http://localhost:4000/api/docs`. أنواع الواجهة في `apps/web/app/types/api.ts` يجب أن تطابقه.
- كل استدعاء API في الواجهة عبر `$api` (plugin) و `useApiState` للحالة (loading/error/data، إلغاء تلقائي، كاش اختياري). اعرض الحالات بـ `LoadingState` / `ErrorState` / `EmptyState`.
- شكل الأخطاء الموحّد: `{ statusCode, message, errors? }` برسائل عربية. حوّلها في الواجهة بـ `toApiError()` و `fieldErrors()` ثم `setErrors` في vee-validate.

## الـ Backend

- بنية حسب الوحدات `src/modules/<name>/` (controller + service + dto + module). المنطق النقي القابل للاختبار في ملفات منفصلة (`schedule.ts`، `stats.calc.ts`).
- الصلاحيات بصيغة `resource.action` (مثل `bookings.complete`) تُعرَّف في `prisma/permissions.ts` (يستوردها الـ seed والاختبارات) وتُفرض بـ `@RequirePermissions(...)`. كل المسارات محمية افتراضياً إلا `@Public()`. **الإنتاج لا يشغّل `db:seed`**: أي صلاحية جديدة أو تغيير لصلاحيات دور يحتاج migration بيانات idempotent بجانب تعديل `permissions.ts`.
- **المال والسجل (قرار صاحب المشروع — `docs/STAFF_RESTRICTIONS_PLAN.md`):** `finance.read` يتحكم بالأسعار والمبالغ (`price`، `paidAmount`، `revenue`، `totalSpent`…) و`bookings.history` بما قبل بداية اليوم وسجل الزبون. من لا يملكهما **لا تُرسَل له الحقول أصلاً** (المفتاح غائب لا `null`)، عبر `booking.visibility.ts` و`customer.visibility.ts` و`service.visibility.ts`؛ والحجب في الخادم لا في الواجهة وحدها. أي حقل مالي أو تاريخي جديد يمرّ بهذه الدوال. المشرف يؤكّد الحجز بلا مبلغ (يُسجَّل سعر الحجز) ويُرفض أي `price`/`paidAmount` منه. `staff-surface.spec.ts` يثبّت مسارات المشرف بالضبط فيفشل عند إضافة مسار مكشوف.
- **زبائن (قرار صاحب المشروع):** تعديل بيانات الزبون (`customers.update`) للمدير وحده؛ المشرف يضيف فقط (`customers.create`). **الهاتف غير فريد**: يُطابَق بصيغ `0` و`963` و`+963` و`00963` كرقم واحد (`phoneVariants` في `common/utils/phone.ts`؛ التخزين كما أُدخل). تكراره مع زبون آخر يرجع 409 + `code: 'PHONE_DUPLICATE'` + `data.customers` (الأسماء)، ولا يُحفظ إلا بإعادة الإرسال بـ `confirmDuplicatePhone: true` بعد موافقة المستخدم في `CustomerFormDialog`. التعديل بلا تغيير الهاتف لا ينبّه. الـ migration `20261120000000_customer_phone_shared` تُسقط القيد الفريد وتسحب `customers.update` من المشرف.
- اختبار e2e للمشرف (`test/staff.e2e-spec.ts`) يعمل بـ Prisma وهمي ويغيّر `DATABASE_URL` إلى عنوان ميت — **لا تجعل اختبارات الكتابة تعمل على قاعدة الإنتاج** (القاعدة حقيقية وفيها بيانات زبائن).
- **التجربة الحية على `npm run trial`** (`scripts/trial.mjs`): قاعدة محلية في `.trial/` بالمنفذ 5433، والواجهة على 3100، برابط ثابت في السكربت لا من `.env`. لا تُجرَّب الكتابة على قاعدة الصالون.
- رسائل class-validator بالعربية دائماً.
- **منع تداخل الحجوزات**: فحص في `BookingsService.assertNoOverlap` + قيد `bookings_no_overlap` (EXCLUDE gist) في migration الأولى. الحالة `CANCELLED` لا تحجز الوقت. لا تحذف القيد.
- الأوقات UTC في القاعدة؛ "اليوم" وساعات الدوام بتوقيت `ShopSettings.timezone` عبر `common/utils/time.ts`.
- المبالغ أعداد صحيحة بالليرة السورية. الحجز يحفظ لقطة من الخدمة (`serviceName`, `price`, `durationMinutes`).
- الخدمات المرتبطة بحجوزات تُؤرشف (`archivedAt`) ولا تُحذف.

## الحجوزات الدورية

الخطة والسجل والقرارات في `docs/RECURRING_BOOKINGS_PLAN.md` (D1–D14). السلسلة **قالب** (`RecurringBooking`: أول موعد، وقت HH:mm، كل N أسبوع، قائمة خدمات تتناوب)، وتُولَّد منه **حجوزات عادية** مسبقاً ضمن أفق متحرّك (`RECURRING_HORIZON_DAYS`، افتراضي 56 يوماً) — فتعمل كل الشاشات وقيد `bookings_no_overlap` دون تعديل.

- **المنطق النقي** في `modules/recurring/recurrence.ts` (المواعيد، التناوب `k mod n`، المشكلات، `planSeriesChange`) و`recurring.validation.ts` و`recurring.view.ts`؛ الكتابة في `RecurringService` (التوليد) و`RecurringBookingsService` (الواجهة). «اليوم» = **يوم الدوام** كما في `shopWindow` (دوام بعد منتصف الليل: 01:00 يتبع يوم الدوام السابق).
- **المولّد يسدّ الفراغات فقط وidempotent:** قيد فريد `(recurringId, occurrenceDate)` + `createMany({ skipDuplicates })`، ولا يُنشئ أبداً موعداً بدايته ≤ الآن، ولا يزيح حجزاً قائماً. ما تعذّر (عطلة/خارج الدوام/خدمة غير متاحة/تعارض) **«مشكلة» تُحسب عند الطلب** لا تُخزَّن ولا تُفشل العملية.
- `Booking.recurringEdited`: أي `PATCH` لموعد دوري يضعه فلا تعيد كتابته تعديلات السلسلة. تعديل/إيقاف السلسلة يعيد كتابة **القادم، قيد العمل، غير المعدّل** فقط (شروط `where` الوقائية مكرّرة في الحذف).
- **لا حذف نهائي لموعد دوري قادم** لسلسلة فعّالة (`blocksHardDelete` ← 409): يُلغى أو تُوقف السلسلة، وإلا أعاد المولّد إنشاءه. حذف الزبون/الخدمة المرتبطَين بسلسلة محروس (409 / أرشفة).
- **المال:** القالب والـ API الدوري **بلا أي حقل مالي** (لا سعر مخصص)؛ كل حجز يأخذ سعر خدمته وقت التوليد. عروض السلسلة مختارة الحقول صراحةً (لا spread). الحجوزات المرفقة بالتفاصيل تمرّ بـ `toBookingView` كالمعتاد.
- **المزامنة** `RecurringSyncService` (`setInterval` كل `RECURRING_SYNC_MINUTES`، 0 = معطّلة) معطّلة في الاختبارات (`NODE_ENV=test`)؛ سجلّها أعداد فقط بلا أسماء/هواتف.
- الصلاحيتان `recurring.read` / `recurring.manage` للمدير والمشرف (D12) بـ migration idempotent؛ `staff-surface.spec.ts` يثبّت 6 مسارات الدوري للمشرف.
- **الواجهة:** `/recurring` (قائمة) · `/new` · `/[id]` · `/[id]/edit`؛ المنطق النقي في `utils/recurrence.ts`. التعديل يرسل **المتغيّر فقط** (`patchBody`/`previewBody`) — إرسال `startDate` دون تغيير يُخضع سلسلة بدأت سابقاً لفحص «من اليوم» فيُرفض.

## إشعارات المواعيد (Web Push)

الخطة والقرارات في `docs/PUSH_NOTIFICATIONS_PLAN.md` (D1–D4). إشعار على هاتف **المدير والمشرف** قبل بداية كل حجز بـ `PUSH_ALERT_MINUTES` (15): «الاسم · الخدمة · الوقت». قنوات خارجية مجانية (FCM/APNs)، التشفير طرفي، بلا طرف ثالث.

- **الصلاحية:** `notifications.receive` للمدير والمشرف بـ migration idempotent. المسارات `/push/*` (4) تدخل في `staff-surface.spec.ts`.
- **المُرسِل** `modules/push/`: `PushAlertService` (`setInterval` كل 60ث، معطّل في الاختبارات وبـ `PUSH_ALERT_MINUTES=0` وبلا VAPID)، `PushSenderService` (مكتبة `web-push`، لا تكتب التشفير يدوياً)، والمنطق النقي في `push-alert.calc.ts`. السجل أعداد فقط بلا أسماء.
- **مرة واحدة على الأكثر:** `Booking.startAlertSentAt` يُحجز بـ `updateMany({ where: { id, startAlertSentAt: null, startAt } })` قبل الإرسال (ينجو من نشر متداخل). `BookingsService.update` عند تغيّر `startAt` و`reopen` يصفّرانه. **`toBookingView` يحذفه دائماً** — لا يدخل استجابة API ولا Swagger.
- **قرار D2:** حجز أُنشئ داخل نافذة الإنذار لا يُشعَر به. بلا مستلمين لا يُحجز الإنذار.
- **المحتوى بلا مال ولا هاتف ولا سجل** (يصل المشرف أيضاً): مفاتيح الحمولة `title/body/tag` و`url` الاختياري (مسار داخلي فقط، و`sw.js` يهمل غيره).
- **الأمان:** `push-endpoint.ts` يقبل `https` ومضيفي خدمات Push المعروفة فقط (SSRF). المفتاحان `VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY` في Render (`sync: false`) — **تغيير المفتاح الخاص يبطل كل الاشتراكات**. الـ DTO المتداخل يحتاج `@IsObject` مع `@ValidateNested` وإلا صار الجسم الناقص 500 لا 400.
- **المُرسِل:** مهلة 10 ثوانٍ لكل إرسال، واشتراك عمره أقل من 10 دقائق لا يُحذف عند 404/410 بل يُعاد له (FCM يرفض الاشتراك الجديد ثوانيَ ثم يقبله).
- **`KeepAliveService` حرج لها:** نوم الخادم يعني ضياع الإشعارات.
- **الواجهة:** `public/sw.js` (بلا fetch ولا كاش؛ يعرض إشعاراً لكل push دائماً)، و`composables/usePush.ts` (الحالات `off/on/denied/needs-install/unsupported/server-off`؛ `init()` يُستدعى من `layouts/default.vue` عند كل فتح فيجدّد `lastSeenAt` ويعيد الاشتراك إن ضاع)، وقسم `PushSettings` في صفحة الحساب. **تسجيل الخروج** (`useAuth().logout`) يفك اشتراك الجهاز قبل `/auth/logout`. على iPhone يتطلب Web Push إضافة الموقع للشاشة الرئيسية؛ على Poco/Xiaomi يلزم إعداد البطارية (يُعرض في القسم). طلب الإذن أول `await` بعد النقرة (شرط iOS) ومفتاح VAPID يُجلب قبلها.

## بوابة الزبون

الخطة والقرارات في `docs/CUSTOMER_PORTAL_PLAN.md`، والتطبيق على الإنتاج في `docs/CUSTOMER_PORTAL_ROLLOUT.md`. الرابط واحد للجميع (`/`) والموقع يوجّه. الزبون يسجّل من `/book/register` باسمه وهاتفه وكلمة مرور، والمدير أو المشرف (`registrations.review`) يقبل أو يرفض بسبب يراه الزبون. **مغلقة افتراضياً** (`customerPortalEnabled`).

- **الزبون ليس `User`:** جلسته رمز عشوائي في كوكي `customer_token` (httpOnly)، وفي القاعدة بصمته فقط (`customer_sessions`، صف لكل جهاز). تُقرأ في كل طلب فيسري الإيقاف فوراً.
- **الدخول** صفحة واحدة بحقل «رقم الهاتف» يقبل بريد الطاقم (`utils/login.ts`): البريد إلى `/auth/login` والرقم إلى `/portal/login` (`CustomerLoginService`). لا تفرّق رسالته ولا زمنه ولا حدّه بين رقم مجهول وكلمة خاطئة. من نسيها يسجّل من جديد، والقبول يلغي القديمة، والإيقاف يشمل كل تسجيلات الزبون.
- **مسار جديد للزبون** يأخذ `@CustomerRoute()` (لا العلامة وحدها)، ويُضاف إلى القائمة الحرفية في `staff-surface.spec.ts`. حقول الرد مختارة صراحةً في `toPortalMe`.
- **لا يُلمَّح للزائر أن الهاتف مسجّل:** البوابة لا تبحث في `customers` إطلاقاً. المطابقة (`matches`) للمراجِع وحده، وتُعاد لحظة القبول.
- **الانتقالات** في `TRANSITIONS` (`registration.policy.ts`) وكلها `updateMany` بشرط الحالة: الخاسر 409. القبول وإنشاء الزبون معاملة واحدة.
- **الإغراق:** حدّ لكل عنوان + سقف 100 طلب معلّق. عنوان الزائر من `event.context.clientIp` (`server/middleware/client-ip.ts`) ويُرسَل في التمرير **وفي طلبات SSR**. لا تثق بـ `X-Forwarded-For` الوارد.
- **بيانات البوابة من المتصفح وحده** (`usePortal`)، لا SSR. و401 في مسارات `portal/` لا يوجّه إلى `/login`.
- **إشعار النتيجة** (`CustomerPushService`): اشتراك واحد لكل جهاز، يُحذف بالخروج والإيقاف. للمتصفح اشتراك واحد يتشاركه الطاقم والزبون (`utils/push-browser.ts`)، فلا تلغِه من جهة الزبون.
- `test/portal.e2e-spec.ts` بـ Prisma وهمي يرمي عند أي جدول غير معرَّف. يُشغَّل مع `staff` و`announcements` بالاسم من `apps/api`: `npx jest --config ./test/jest-e2e.json --runInBand portal staff announcements` (**لا** `npm run test:e2e`: يشمل اختباراً يكتب على الإنتاج).

## حجز الزبون

الخطة والقرارات في `docs/CUSTOMER_BOOKING_PLAN.md` (D3–D6)، ويُنشر مع البوابة. الزبون المقبول يحجز لنفسه من `/book` فيُؤكَّد فوراً ويُشعَر الطاقم. **مغلق افتراضياً** (`customerBookingEnabled`، مستقل عن مفتاح التسجيل).

- **القواعد** في `portal/booking.policy.ts` (نقي): قبل الموعد بساعة على الأقل، وحتى 14 يوماً، وموعدان قادمان، و5 حجوزات في 24 ساعة، والإلغاء حتى ساعتين قبله ولما حجزه بنفسه فقط. لا تكرّر رقماً منها في الواجهة: الخادم يرسل `canCancel` و`blocked` و`cancelLeadMinutes`.
- **مسارات الحجز** بـ `@ApprovedCustomerRoute(limit, ttl)`: زبون مقبول، وحدّ محاولات لحسابه. الزبون من الجلسة، والسعر والمدة من الخدمة، والوقت مما تعرضه `availability` بالضبط. موعد غيره 404.
- **الرد** حقول مختارة في `toPortalBooking`: بلا سعر ولا ملاحظات ولا سبب إلغاء، ولا أي شيء عن حجوزات غيره. `clientRequestId` داخلي (يمنع التكرار)، و`toBookingView` يحذفه دائماً. `source` هو ما يميّز حجز الزبون.
- **قفل صف الزبون** `FOR NO KEY UPDATE` في أول المعاملة: `FOR UPDATE` يوقف الطاقم حين يسجّل لنفس الزبون.
- **إشعار الطاقم** `modules/staff-events/`: الحدث يُسجَّل **داخل معاملة الحجز** (`record(tx, …)`)، ثم `void eventPush.run()`. مصدر واحد لإشعار الهاتف وشريط `CustomerBookingsBanner`، و`User.eventsSeenAt` لكل موظف وحده.
- **إشعار الزبون** `modules/customer-notices/` (يحفظ في الجرس ثم يُرسَل، انظر القسم التالي): **أي مسار جديد يلغي موعداً أو ينقله أو يحذفه يستدعي `CustomerNoticesService.bookingChanged` بالحال السابق بعد نجاح الحفظ** (وللسلسلة `seriesBefore` ثم `seriesChanged`). ينتظر 10 ثوانٍ ويرسل الأثر الصافي، فلا يصل ما تُراجع عنه. وفعل الزبون نفسه يستدعي `forget`.
- **الواجهة:** المنطق النقي في `utils/portal-booking.ts` و`utils/staff-events.ts`، والحالة في `usePortalBooking`. خطوات الحجز طبقات رجوع عبر `useStepBack`. الصفحة المفتوحة تتحدّث عند وصول إشعار بـ `usePushMessages(بداية الوسم)`: `customer-booking-` للطاقم و`my-booking-` للزبون.
- `GET /push/devices` (‏`settings.update`) عدد أجهزة الطاقم التي تصلها الإشعارات، لتنبيه الإعدادات.
- **التطبيق على الإنتاج** بـ `scripts/customer-portal-rollout.mjs` وحده (الـ migrationان معاً في معاملة) **قبل** دفع الكود.

## إشعارات الزبائن

الخطة والقرارات في `docs/CUSTOMER_NOTIFICATIONS_PLAN.md` (N1–N6، T1–T7). المدير يكتب إشعاراً من `/announcements`، ويصل الزبون تذكير تلقائي قبل موعده (`customerReminderMinutes`، ‏0 = متوقف)، وكل ذلك على الهاتف وفي جرس `/book`.

- **جدول واحد** `customer_notifications`، صف لكل زبون: **يُحفظ أولاً ثم يُرسَل**. أي إشعار جديد للزبون يمرّ بـ `CustomerInboxService` ثم `void inboxPush.run()`، لا بـ `PushSenderService` مباشرة. والحفظ لا يعتمد على مفاتيح VAPID. (نتيجة التسجيل مستثناة: صاحبها ليس زبوناً بعد.)
- **المستلم** صاحب حساب `APPROVED` وحده، والقراءة للزبون لا للجهاز.
- **الإرسال** (`customer-inbox-push.service.ts`): حجز ذري ودفعات 20 و3 محاولات. ترتيبه من ترتيب قيم `CustomerNotificationType` في المخطط، فلا يُغيَّر.
- **منع التكرار:** `dedupeKey` للتذكير (يشمل وقت البداية، فالمنقول يُذكَّر به من جديد) وللإعلان، و`requestId` للإرسال من المتصفح. والإرسال يقفل صف `shop_settings` ليثبت حد 3 في اليوم، والمسحوب محسوب منه.
- **المحتوى** نص فقط، بلا سعر ولا هاتف، و`url` مسار داخلي. السجل أعداد فقط.
- **الواجهة:** المنطق النقي في `utils/portal-inbox.ts` و`utils/announcements.ts`، والحالة في `usePortalInbox`. التفعيل في `PortalPush` (صفحة «مواعيدي»)، والإيقاف في `PortalPushStop` (آخر صفحة الإشعارات) بكتابة كلمة: قرار صاحب المشروع، فلا زر إيقاف في الواجهة الأولى.
- **التطبيق على الإنتاج** بـ `scripts/customer-notifications-rollout.mjs` وحده **قبل** دفع الكود (`docs/CUSTOMER_NOTIFICATIONS_ROLLOUT.md`).

## موقع الصالون

الخطة والقرارات في `docs/SHOP_LOCATION_PLAN.md` (L1–L5). المدير يحدّد الموقع بـ GPS أو من الخريطة في الإعدادات، والزبون يرى الطريق إليه ويتحرك موضعه في `/book/location`. **الصفحة عامة بلا دخول** (قرار صاحب المشروع).

- **الحفظ:** `latitude` و`longitude` في `shop_settings` (قيد `shop_settings_location`: الاثنان أو لا شيء)، ويخرجان حقلاً واحداً `location`. ولا يُحفظ قبل أن يراه المدير على الخريطة.
- **الطريق** `POST /portal/route` (عام) من FOSSGIS عبر `ShopRouteService`: الوجهة من الإعدادات دائماً، والسقف 10 في الدقيقة **للموقع كله** (شرط الخدمة)، وبلا `CONTACT_EMAIL` ظاهر في الصفحة يُعطَّل (شرطها أيضاً).
- **موضع الزبون لا يُحفظ ولا يُسجَّل**، ولا يدخل رابطاً ولا رسالة خطأ.
- **Leaflet** استثناء وحيد من قاعدة المكتبات، ويُستورد في `ShopMap.client.vue` وحده. بلاطات OSM تحتاج `referrerPolicy` الخاص بها (سياسة الموقع `same-origin` تجعل خادمها يرفض)، ونسب المصدر ظاهر دائماً.
- `permissions-policy` فيها `geolocation=(self)`: إغلاقها يعطّل الميزة بصمت. و GPS لا يعمل إلا على HTTPS أو localhost.
- **المنطق النقي** في `utils/shop-location.ts`. لا تُقصَّر `REROUTE_AFTER_MS`: كل إعادة حساب من السقف العام.
- **التطبيق على الإنتاج** بـ `scripts/shop-location-rollout.mjs` وحده **قبل** دفع الكود (`docs/SHOP_LOCATION_ROLLOUT.md`).

## الواجهة

- **الحقول المالية/التاريخية اختيارية في `types/api.ts`** (`price?`، `visits?`…): أخفِ العنصر بشرط غياب الحقل (`v-if="b.price !== undefined"`) لا باسم الدور، واحذفه بدل تعطيله وأعد توزيع التخطيط.
- **خصائص RTL المنطقية فقط**: `ms-/me-/ps-/pe-/start-/end-/text-start/border-s`. لا `ml/mr/left/right`.
- الأيقونات من `AppIcon` (`app/utils/icons.ts`)؛ اكتب الأيقونات الاتجاهية بمعناها في LTR (السابق = `chevron-left`) وستُعكس تلقائياً.
- الألوان من الأسماء الدلالية في `assets/css/main.css` (`canvas`, `surface`, `fg`, `fg-muted`, `line`, `gold-*`, `ink-*`) — لا قيم hex داخل المكوّنات.
- كل مكوّن UI يقبل `class` ويدمجها عبر `cn()`.
- **حالة الحوارات محلية في الصفحة** وليست في الـ store.
- **SSR:** في الـ middleware والـ plugins استدعِ المخازن وما يستعملها (`useXStore`، `usePermission`) **قبل أول `await`**؛ بعده تُقرأ حالة طلب آخر متزامن أو يقع 500.
- **زر الرجوع (موبايل):** كل حوار/ورقة/تراكب يمرّ عبر `AppModal` فقط (لا حوارات مخصّصة) — فيصير تلقائياً طبقة في سجل المتصفح (`utils/back-stack.ts`): الرجوع يغلقه ولا يغادر الصفحة، وبالرجوع من أول صفحة يظهر `ExitConfirmDialog`. أي تراكب جديد خارج `AppModal` يجب أن يستعمل `openBackLayer()` ويستدعي `release()` عند إغلاقه. لا تلمس `history.pushState/back` يدوياً، والتنقل البرمجي (`navigateTo`) آمن أثناء وجود حوارات (الحارس `prepareNavigation`). اختبار: `tests/back-stack.test.ts`.
- النماذج: vee-validate + yup، مع `FormField` (يعرض الخطأ بعد اللمس). الحقول الرقمية/المالية تقبل الأرقام العربية (`parseInteger`).
- الصفحات تعلن صلاحيتها بـ `definePageMeta({ permission })`؛ القوائم من `config/navigation.ts`؛ الأزرار بـ `v-perm` أو `usePermission().has`.
- أهداف اللمس ≥ 44px، حقول بارتفاع 48px ونص 16px (يمنع تكبير iOS).

## الحركة (Motion)

كل انتقال وظهور/اختفاء وإجراء في الواجهة بحركة سلسة. الخطة والسجل في `docs/MOTION_PLAN.md`. بلا مكتبات: CSS + `<Transition>` + WAAPI.

- **الرموز:** مدد ومنحنيات في `main.css` (`--motion-*`, `--ease-*`) ومرآتها في `app/utils/motion.ts` (`MOTION`, `EASING`) — يتحقق `tests/motion.test.ts` من تطابقهما. الخروج ≈ 65% من الدخول. لا مدد خام (`duration-200`): استعمل `duration-(--motion-base)`.
- **لا تبديل عارٍ:** أي `v-if`/`v-else` يتغيّر أثناء ظهور العنصر يُغلَّف بأحد:
  - `ExpandTransition` — عنصر `v-if` (ارتفاع/عرض + تعويض `gap` الأب). أول خيار لرسائل الخطأ والتلميحات والشرائط.
  - `Collapse` — قسم دائم الحضور يُفتح ويُطوى (`inert` عند الإغلاق). الهوامش داخله لا عليه.
  - `FadeTransition` — تبديل حالات (تحميل ⇄ محتوى ⇄ خطأ ⇄ فراغ): فرع بجذر واحد و`key`، **وبلا تعليقات HTML بين الفروع**.
  - `ListTransition` — قوائم: FLIP وتثبيت العنصر المغادر. الحاوية `relative`. للصفوف `<tr>`: `:pin="false"`.
  - `AutoHeight` — تبدّل محتوى دفعة واحدة (أوضاع). `Disclosure` بدل `<details>`.
  - ما كان ثابتاً طوال عمر النسخة (صلاحيات، slots، props) لا يحتاج غلافاً.
- **SSR:** لا تضع `ListTransition` (أو أي غلاف حول `TransitionGroup`) فيما يُرسم على الخادم — يحدث hydration mismatch؛ استعمل `TransitionGroup` مباشرة مع `pinElement` (انظر `ToastViewport`). لا `appear` على محتوى يصل مع الصفحة؛ يُستخدم فقط لما يصل بعد التركيب.
- **الصفحات:** الاتجاه من عمق المسار (`utils/route-motion.ts`)؛ الإزاحة تُضرب في `--dir-end` (RTL) و`--motion-distance`. جذر كل صفحة/تخطيط عنصر واحد بلا تعليقات.
- **تقليل الحركة:** تبقى تلاشيات قصيرة بلا إزاحة. أي حركة برمجية تتحقق من `prefersReducedMotion()`، وأي `scrollIntoView` يمرّر `behavior` حسبه.
- **الأداء:** حرّك `transform`/`opacity` فقط؛ لا `transition-all`؛ لا `will-change` دائم. الارتفاع/العرض عبر المكوّنات أعلاه حصراً.
- **تحديث بعد جلب:** `useApiState` يعرض `refreshing`؛ اعتّم المحتوى بـ `loading && !refreshing` فقط كي لا يومض التحديث الصامت.
- **الحوارات:** `AppModal` يدير الدخول/الخروج والسحب للإغلاق وقفل التمرير (عدّاد مشترك في `utils/scroll-lock.ts`) — لا تقفل التمرير يدوياً.
- لا تغيّر الألوان/التباين لأجل الحركة (قاعدة ضعاف البصر).

## النشر

- Render (الخطة المجانية) عبر `render.yaml`: خدمة واحدة يشغّلها `scripts/start-prod.mjs` (الواجهة على PORT العام، الـ API داخلياً على API_PORT).
- `KeepAliveService` يطلب `/api/health` عبر الرابط العام كل 10 دقائق لمنع إطفاء الخادم — لا تحذفه ولا تجعل `/api/health` محمياً أو خاضعاً للـ throttling.
- `build.transpile: ['pinia']` في nuxt.config ضروري: بدونه يُنتج بناء الإنتاج نسختين من Pinia (خطأ 500).

## الفحص قبل التسليم

```
npm run lint && npm run typecheck && npm test && npm run build
```
