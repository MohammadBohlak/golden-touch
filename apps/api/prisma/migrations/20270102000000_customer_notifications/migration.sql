-- إشعارات الزبائن والجرس (docs/CUSTOMER_NOTIFICATIONS_PLAN.md — المرحلة 1)
-- additive فقط: جدولان جديدان + عمود في shop_settings + صلاحية للمدير. الكود القديم يتجاهلها.
-- لا يمسّ أي حجز ولا زبون ولا bookings_no_overlap. لا أثر ظاهر بعد التطبيق حتى يُنشر الكود.
-- الجزء الأول مولَّد بـ `prisma migrate diff` (بلا اتصال بالقاعدة)؛ القيود وRLS والصلاحية في آخره مكتوبة يدوياً.

-- CreateEnum
CREATE TYPE "AnnouncementAudience" AS ENUM ('ALL', 'SELECTED');

-- CreateEnum
CREATE TYPE "CustomerNotificationType" AS ENUM ('ANNOUNCEMENT', 'BOOKING_CHANGED', 'BOOKING_REMINDER');

-- AlterTable
ALTER TABLE "shop_settings" ADD COLUMN     "customerReminderMinutes" INTEGER NOT NULL DEFAULT 30;

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" "AnnouncementAudience" NOT NULL,
    "requestId" UUID NOT NULL,
    "recipients" INTEGER NOT NULL,
    "createdById" UUID,
    "withdrawnAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_notifications" (
    "id" UUID NOT NULL,
    "type" "CustomerNotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "customerId" UUID NOT NULL,
    "announcementId" UUID,
    "dedupeKey" TEXT,
    "readAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "claimedBy" UUID,
    "claimedAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "pushedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "announcements_requestId_key" ON "announcements"("requestId");

-- CreateIndex
CREATE INDEX "announcements_createdAt_idx" ON "announcements"("createdAt");

-- CreateIndex
CREATE INDEX "announcements_createdById_idx" ON "announcements"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "customer_notifications_dedupeKey_key" ON "customer_notifications"("dedupeKey");

-- CreateIndex
CREATE INDEX "customer_notifications_customerId_createdAt_idx" ON "customer_notifications"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "customer_notifications_announcementId_idx" ON "customer_notifications"("announcementId");

-- CreateIndex
CREATE INDEX "customer_notifications_pushedAt_expiresAt_idx" ON "customer_notifications"("pushedAt", "expiresAt");

-- CreateIndex
CREATE INDEX "customer_notifications_createdAt_idx" ON "customer_notifications"("createdAt");

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_notifications" ADD CONSTRAINT "customer_notifications_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_notifications" ADD CONSTRAINT "customer_notifications_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────
-- قيود إضافية لا يعبّر عنها مخطط Prisma (مكتوبة يدوياً)
-- ─────────────────────────────────────────────────────────────

-- ما كتبه المدير مربوط بإعلانه دائماً، فسحبه يزيله من كل الأجراس؛ وغيره ليس له إعلان
ALTER TABLE "customer_notifications" ADD CONSTRAINT "customer_notifications_announcement_link"
  CHECK (("type" = 'ANNOUNCEMENT') = ("announcementId" IS NOT NULL));

-- RLS بلا سياسات: يمنع القراءة عبر Data API في Supabase (مفتاح anon). الـ API يتصل بمالك الجدول فلا يتأثر.
ALTER TABLE "announcements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_notifications" ENABLE ROW LEVEL SECURITY;

-- ─────────────────────────────────────────────────────────────
-- الصلاحية (data migration idempotent — الإنتاج لا يشغّل db:seed)
-- على قاعدة جديدة لا توجد أدوار بعد فتنشئ صف الصلاحية فقط ثم يكمل الـ seed.
-- ─────────────────────────────────────────────────────────────

INSERT INTO "permissions" ("key", "description") VALUES
    ('announcements.manage', 'إرسال إشعارات للزبائن وسحبها')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";

-- المدير وحده (قرار N1)
INSERT INTO "_PermissionToRole" ("A", "B")
SELECT p."id", r."id"
FROM "permissions" p
CROSS JOIN "roles" r
WHERE r."name" = 'admin'
  AND p."key" = 'announcements.manage'
ON CONFLICT DO NOTHING;
