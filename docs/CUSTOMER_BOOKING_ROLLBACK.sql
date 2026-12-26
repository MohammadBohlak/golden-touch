-- تراجع عن 20261224120000_customer_booking (docs/CUSTOMER_BOOKING_PLAN.md)
-- يزيل جدول أحداث الطاقم وأعمدة حجز الزبون.
-- ⚠ حجوزات الزبائن تبقى حجوزات عادية، ويضيع التمييز بين ما حجزه الزبون وما سجّله الطاقم.
-- الكود السابق يُنشر أولاً (الجديد يقرأ هذه الأعمدة).
BEGIN;

DROP TABLE IF EXISTS "staff_events";
DROP TYPE IF EXISTS "StaffEventType";

DROP INDEX IF EXISTS "bookings_customerId_clientRequestId_key";
ALTER TABLE "bookings"
  DROP COLUMN IF EXISTS "clientRequestId",
  DROP COLUMN IF EXISTS "source";
DROP TYPE IF EXISTS "BookingSource";

ALTER TABLE "users" DROP COLUMN IF EXISTS "eventsSeenAt";
ALTER TABLE "shop_settings" DROP COLUMN IF EXISTS "customerBookingEnabled";

-- تحقق قبل COMMIT: لا يجوز أن يختفي قيد منع التداخل
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') THEN
    RAISE EXCEPTION 'bookings_no_overlap missing — aborting rollback';
  END IF;
END $$;

-- إزالة سجل الـ migration كي لا تعتبرها Prisma مطبَّقة
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261224120000_customer_booking';

COMMIT;
