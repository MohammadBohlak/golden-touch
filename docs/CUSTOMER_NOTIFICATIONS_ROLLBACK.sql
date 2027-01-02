-- تراجع عن 20270102000000_customer_notifications (docs/CUSTOMER_NOTIFICATIONS_PLAN.md)
-- يزيل جدولي الإعلانات وإشعارات الزبائن، ومدة التذكير، وصلاحية announcements.manage.
-- ⚠ يضيع سجل ما أُرسل للزبائن وما قرؤوه. لا يمسّ أي حجز أو زبون أو اشتراك هاتف.
-- الكود السابق يُنشر أولاً (الجديد يقرأ هذه الجداول).
BEGIN;

-- روابط الصلاحية تُحذف معها (_PermissionToRole مفتاحه الأجنبي ON DELETE CASCADE)
DELETE FROM "permissions" WHERE "key" = 'announcements.manage';

DROP TABLE IF EXISTS "customer_notifications";
DROP TABLE IF EXISTS "announcements";
DROP TYPE IF EXISTS "CustomerNotificationType";
DROP TYPE IF EXISTS "AnnouncementAudience";

ALTER TABLE "shop_settings" DROP COLUMN IF EXISTS "customerReminderMinutes";

-- تحقق قبل COMMIT: لا يجوز أن يختفي قيد منع التداخل
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') THEN
    RAISE EXCEPTION 'bookings_no_overlap missing — aborting rollback';
  END IF;
END $$;

-- إزالة سجل الـ migration كي لا تعتبرها Prisma مطبَّقة
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20270102000000_customer_notifications';

COMMIT;
