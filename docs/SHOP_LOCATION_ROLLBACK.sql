-- تراجع عن 20270103000000_shop_location (docs/SHOP_LOCATION_PLAN.md)
-- يزيل موقع الصالون وحده. لا يمسّ أي حجز أو زبون أو إعداد آخر.
-- الكود السابق يُنشر أولاً (الجديد يقرأ العمودين).
BEGIN;

ALTER TABLE "shop_settings" DROP CONSTRAINT IF EXISTS "shop_settings_location";
ALTER TABLE "shop_settings" DROP COLUMN IF EXISTS "latitude", DROP COLUMN IF EXISTS "longitude";

-- تحقق قبل COMMIT: لا يجوز أن يختفي قيد منع التداخل
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') THEN
    RAISE EXCEPTION 'bookings_no_overlap missing — aborting rollback';
  END IF;
END $$;

-- إزالة سجل الـ migration كي لا تعتبرها Prisma مطبَّقة
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270103000000_shop_location';

COMMIT;
