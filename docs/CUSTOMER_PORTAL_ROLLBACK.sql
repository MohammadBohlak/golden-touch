-- تراجع عن 20261224000000_customer_portal (docs/CUSTOMER_PORTAL_PLAN.md)
-- يزيل جداول طلبات التسجيل وجلسات الزبائن واشتراكاتهم، وعمودي الإعدادات، وصلاحية registrations.review.
-- ⚠ يحذف طلبات التسجيل كلها فيخرج كل الزبائن من البوابة (يسجّلون من جديد لاحقاً).
-- الزبائن الذين أُنشئوا عند القبول يبقون في جدول customers، ولا يُمسّ أي حجز.
-- بعد التراجع يجب إعادة الكود السابق (الجديد يقرأ الجداول والعمودين).
BEGIN;

-- (1) الصلاحية (حذفها يحذف روابطها تلقائياً: _PermissionToRole مفتاحه الأجنبي ON DELETE CASCADE)
DELETE FROM "permissions" WHERE "key" = 'registrations.review';

-- (2) الجداول والأعمدة والنوع
DROP TABLE IF EXISTS "customer_push_subscriptions";
DROP TABLE IF EXISTS "customer_sessions";
DROP TABLE IF EXISTS "customer_registrations";
DROP TYPE IF EXISTS "RegistrationStatus";
ALTER TABLE "shop_settings"
  DROP COLUMN IF EXISTS "customerPortalEnabled",
  DROP COLUMN IF EXISTS "portalWhatsapp";

-- تحقق قبل COMMIT: لا يجوز أن يختفي قيد منع التداخل
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') THEN
    RAISE EXCEPTION 'bookings_no_overlap missing — aborting rollback';
  END IF;
END $$;

-- (3) إزالة سجل الـ migration كي لا تعتبرها Prisma مطبَّقة
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261224000000_customer_portal';

COMMIT;
