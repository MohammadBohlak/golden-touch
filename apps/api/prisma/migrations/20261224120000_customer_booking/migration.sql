-- حجز الزبون من حسابه وأحداث الطاقم (docs/CUSTOMER_BOOKING_PLAN.md — المرحلة 1)
-- additive فقط: جدول جديد + عمودان في bookings وعمود في كل من users وshop_settings. الكود القديم يتجاهلها.
-- الحجوزات القائمة كلها تصير source = STAFF بالقيمة الافتراضية (بلا إعادة كتابة للجدول).
-- لا يمسّ bookings_no_overlap. الحجز عبر الموقع مغلق افتراضياً: لا أثر ظاهر بعد التطبيق.
-- مولَّد بـ `prisma migrate diff` (بلا اتصال بالقاعدة) عدا RLS في آخره.

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('STAFF', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "StaffEventType" AS ENUM ('CUSTOMER_BOOKING_CREATED', 'CUSTOMER_BOOKING_CANCELLED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "eventsSeenAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "shop_settings" ADD COLUMN     "customerBookingEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "clientRequestId" UUID,
ADD COLUMN     "source" "BookingSource" NOT NULL DEFAULT 'STAFF';

-- CreateTable
CREATE TABLE "staff_events" (
    "id" UUID NOT NULL,
    "type" "StaffEventType" NOT NULL,
    "bookingId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMPTZ(3),
    "pushedAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "staff_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "staff_events_createdAt_idx" ON "staff_events"("createdAt");

-- CreateIndex
CREATE INDEX "staff_events_pushedAt_createdAt_idx" ON "staff_events"("pushedAt", "createdAt");

-- CreateIndex
CREATE INDEX "staff_events_bookingId_idx" ON "staff_events"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_customerId_clientRequestId_key" ON "bookings"("customerId", "clientRequestId");

-- AddForeignKey
ALTER TABLE "staff_events" ADD CONSTRAINT "staff_events_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- RLS بلا سياسات: يمنع القراءة عبر Data API في Supabase (مفتاح anon). الـ API يتصل بمالك الجدول فلا يتأثر.
ALTER TABLE "staff_events" ENABLE ROW LEVEL SECURITY;
