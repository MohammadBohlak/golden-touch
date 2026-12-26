/**
 * أحداث الطاقم — منطق نقي بلا قاعدة ولا شبكة (docs/CUSTOMER_BOOKING_PLAN.md §4).
 */
import type { BookingStatus, StaffEventType } from '@prisma/client'
import { formatDayTime } from '../../common/utils/time'
import type { AlertPayload } from '../push/push-alert.calc'

/** محاولة فورية ثم اثنتان */
export const MAX_ATTEMPTS = 3
/** أطول من أبطأ إرسال ممكن (مهل PushSenderService): بعدها تُعدّ النسخة التي حجزت الحدث متوقفة */
export const CLAIM_MS = 2 * 60_000
/** أقدم من هذا لا يُرسَل للهاتف، ويبقى في شريط الشاشة الرئيسية */
export const PUSH_MAX_AGE_MS = 30 * 60_000
export const RETENTION_MS = 90 * 86_400_000

const TITLES: Record<StaffEventType, string> = {
  CUSTOMER_BOOKING_CREATED: 'حجز جديد من زبون',
  CUSTOMER_BOOKING_CANCELLED: 'ألغى زبون موعده',
}

/** حالة الحجز التي يبقى معها الإشعار صحيحاً */
const RELEVANT: Record<StaffEventType, BookingStatus> = {
  CUSTOMER_BOOKING_CREATED: 'ACTIVE',
  CUSTOMER_BOOKING_CANCELLED: 'CANCELLED',
}

export interface EventBooking {
  id: string
  customerName: string
  serviceName: string
  startAt: Date
  status: BookingStatus
}

/**
 * «الاسم · الخدمة · السبت، 26/12، 4:30 م» بلا هاتف ولا مال (يصل للمشرف أيضاً).
 * null = تجاوزه الواقع: حجز أُلغي قبل وصول إشعاره، أو إلغاء أعاد الطاقم فتحه.
 * الوسم للحجز الواحد: إشعار الإلغاء يستبدل إشعار الحجز، ولا يمسّ إنذار «موعد بعد 15 دقيقة».
 */
export function eventNotice(
  type: StaffEventType,
  booking: EventBooking,
  /** يوم الدوام الذي يقع فيه الموعد */
  day: string,
  timezone: string,
): AlertPayload | null {
  if (booking.status !== RELEVANT[type]) return null
  return {
    title: TITLES[type],
    body: `${booking.customerName} · ${booking.serviceName} · ${formatDayTime(booking.startAt, timezone)}`,
    tag: `customer-booking-${booking.id}`,
    url: `/?date=${day}`,
  }
}
