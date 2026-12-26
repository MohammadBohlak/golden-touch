-- بوابة الزبون: طلبات التسجيل (docs/CUSTOMER_PORTAL_PLAN.md — المرحلة 1)
-- additive فقط: ثلاثة جداول جديدة + عمودان في shop_settings، ولا حذف ولا تغيير لأي عمود موجود.
-- الكود القديم يتجاهل ما أُضيف فيبقى متوافقاً للخلف. لا يمسّ bookings ولا bookings_no_overlap.
-- البوابة مغلقة افتراضياً (customerPortalEnabled = false) ورقم واتساب هو رقم الصالون: لا أثر ظاهر بعد التطبيق.
-- الجزء الأول مولَّد بـ `prisma migrate diff` (بلا اتصال بالقاعدة)؛ الباقي مكتوب يدوياً.

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED');

-- AlterTable
ALTER TABLE "shop_settings" ADD COLUMN     "customerPortalEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "portalWhatsapp" TEXT DEFAULT '+963988122608';

-- CreateTable
CREATE TABLE "customer_registrations" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "passwordHash" TEXT,
    "customerId" UUID,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "requestedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customer_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_sessions" (
    "id" UUID NOT NULL,
    "registrationId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_push_subscriptions" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_registrations_status_requestedAt_idx" ON "customer_registrations"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "customer_registrations_customerId_idx" ON "customer_registrations"("customerId");

-- CreateIndex
CREATE INDEX "customer_registrations_phone_idx" ON "customer_registrations"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "customer_sessions_tokenHash_key" ON "customer_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "customer_sessions_registrationId_idx" ON "customer_sessions"("registrationId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_push_subscriptions_endpoint_key" ON "customer_push_subscriptions"("endpoint");

-- CreateIndex
CREATE INDEX "customer_push_subscriptions_sessionId_idx" ON "customer_push_subscriptions"("sessionId");

-- AddForeignKey
ALTER TABLE "customer_registrations" ADD CONSTRAINT "customer_registrations_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_registrations" ADD CONSTRAINT "customer_registrations_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_sessions" ADD CONSTRAINT "customer_sessions_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "customer_registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_push_subscriptions" ADD CONSTRAINT "customer_push_subscriptions_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "customer_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────
-- قيود إضافية لا يعبّر عنها مخطط Prisma (مكتوبة يدوياً)
-- ─────────────────────────────────────────────────────────────

-- المقبول مربوط بزبون دائماً: لا جلسة مقبولة بلا صاحب
ALTER TABLE "customer_registrations" ADD CONSTRAINT "customer_registrations_approved_has_customer"
  CHECK ("status" <> 'APPROVED' OR "customerId" IS NOT NULL);
-- المرفوض له سبب دائماً: الزبون يجب أن يعرف لماذا
ALTER TABLE "customer_registrations" ADD CONSTRAINT "customer_registrations_rejected_has_reason"
  CHECK ("status" <> 'REJECTED' OR ("rejectReason" IS NOT NULL AND btrim("rejectReason") <> ''));

-- RLS بلا سياسات: يمنع القراءة عبر Data API في Supabase (مفتاح anon). الـ API يتصل بمالك الجدول فلا يتأثر.
ALTER TABLE "customer_registrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_push_subscriptions" ENABLE ROW LEVEL SECURITY;

-- ─────────────────────────────────────────────────────────────
-- الصلاحية (data migration idempotent — الإنتاج لا يشغّل db:seed)
-- على قاعدة جديدة لا توجد أدوار بعد فتنشئ صف الصلاحية فقط ثم يكمل الـ seed.
-- ─────────────────────────────────────────────────────────────

INSERT INTO "permissions" ("key", "description") VALUES
    ('registrations.review', 'مراجعة طلبات تسجيل الزبائن')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

-- المدير والمشرف يراجعان الطلبات (قرار D1)
INSERT INTO "_PermissionToRole" ("A", "B")
SELECT p."id", r."id"
FROM "permissions" p
CROSS JOIN "roles" r
WHERE r."name" IN ('admin', 'staff')
  AND p."key" = 'registrations.review'
ON CONFLICT DO NOTHING;
