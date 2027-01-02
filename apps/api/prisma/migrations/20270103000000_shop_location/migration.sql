-- موقع الصالون (docs/SHOP_LOCATION_PLAN.md)
-- additive فقط: عمودان فارغان في shop_settings. الكود القديم يعمل معهما.
-- لا يمسّ أي حجز ولا زبون ولا bookings_no_overlap. لا أثر ظاهر حتى يحدّد المدير الموقع.

-- AlterTable
ALTER TABLE "shop_settings" ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;

-- مكتوب يدوياً: الاثنان معاً أو لا شيء، وضمن المدى
ALTER TABLE "shop_settings" ADD CONSTRAINT "shop_settings_location"
  CHECK (
    ("latitude" IS NULL AND "longitude" IS NULL)
    OR ("latitude" IS NOT NULL AND "longitude" IS NOT NULL
        AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
  );
