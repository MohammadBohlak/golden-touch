/** شريط «حجوزات جديدة من الزبائن» (docs/CUSTOMER_BOOKING_PLAN.md — المرحلة 5) — ملف نقي */
import type { Booking, NewStaffEvents } from '~/types/api'

export interface CustomerActivity {
  booking: Booking
  /** آخر ما فعله الزبون بهذا الحجز */
  cancelled: boolean
}

/** صف واحد لكل حجز (حجزه ثم ألغاه = ملغى)، والأقرب موعداً أولاً */
export function customerActivity(events: NewStaffEvents | null): CustomerActivity[] {
  const byBooking = new Map<string, CustomerActivity>()
  // الأقدم أولاً: الأحدث يحلّ محلّ ما قبله
  for (const { type, booking } of events?.items ?? []) {
    byBooking.set(booking.id, { booking, cancelled: type === 'CUSTOMER_BOOKING_CANCELLED' })
  }
  return [...byBooking.values()].sort((a, b) => a.booking.startAt.localeCompare(b.booking.startAt))
}

/** «+» حين يبقى جديد لم يصل بعد (الخادم يرسل 20 حدثاً على الأكثر) */
export function activityTitle(rows: readonly CustomerActivity[], more: boolean): string {
  const cancelled = rows.filter((r) => r.cancelled).length
  const subject = !cancelled
    ? 'حجوزات جديدة من الزبائن'
    : cancelled === rows.length
      ? 'مواعيد ألغاها الزبائن'
      : 'حجوزات وإلغاءات من الزبائن'
  return `${subject} (${rows.length}${more ? '+' : ''})`
}

/** ما يُعلَّم مقروءاً: حتى آخر حدث وصل، فلا يضيع ما حدث أثناء القراءة */
export function lastEventAt(events: NewStaffEvents | null): string | null {
  return events?.items.at(-1)?.createdAt ?? null
}
