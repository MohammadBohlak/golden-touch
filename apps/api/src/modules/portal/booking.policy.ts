/**
 * قواعد حجز الزبون لنفسه — منطق نقي بلا قاعدة بيانات (docs/CUSTOMER_BOOKING_PLAN.md §2 وD5 وD6).
 *
 * «اليوم» هو يوم الدوام كما في `shopWindow`: 00:30 في دوام ينتهي 01:00 يتبع اليوم السابق.
 */
import type { BookingSource, BookingStatus } from '@prisma/client'
import { addDays, addMinutes } from '../../common/utils/time'
import {
  BusyInterval,
  computeSlots,
  overlaps,
  shopDay,
  ShopHours,
  shopWindow,
} from '../bookings/schedule'

export interface BookingPolicy {
  /** أقل مدة بين لحظة الحجز وبداية الموعد */
  minLeadMinutes: number
  /** آخر يوم يُحجز = يوم الدوام الحالي + هذا العدد */
  maxDaysAhead: number
  /** مواعيد قادمة حجزها الزبون بنفسه */
  maxUpcoming: number
  /** حجوزات ينشئها خلال 24 ساعة ولو ألغاها: لا يُغرَق الطاقم بإشعارات حجز وإلغاء */
  maxCreatedPerDay: number
  /** أقل مدة بين لحظة الإلغاء وبداية الموعد */
  cancelLeadMinutes: number
}

export const BOOKING_POLICY: Readonly<BookingPolicy> = {
  minLeadMinutes: 60,
  maxDaysAhead: 14,
  maxUpcoming: 2,
  maxCreatedPerDay: 5,
  cancelLeadMinutes: 120,
}

// ───────────────────────── الأيام والأوقات ─────────────────────────

export interface BookingTimesInput {
  hours: ShopHours
  /** شبكة المواعيد (ShopSettings.slotMinutes) */
  stepMinutes: number
  durationMinutes: number
  /** ما يحجز الوقت (كل ما عدا الملغي) ضمن الأيام المطلوبة */
  busy: readonly BusyInterval[]
  now: Date
  policy: BookingPolicy
}

export interface BookingDay {
  /** YYYY-MM-DD — يوم الدوام */
  date: string
  closed: boolean
  /** بدايات المواعيد المتاحة. فارغة في يوم مفتوح = ممتلئ */
  times: Date[]
}

/** أيام الدوام المسموح الحجز فيها، من الحالي حتى آخر يوم (شامل) */
export function bookingDates(now: Date, hours: ShopHours, policy: BookingPolicy): string[] {
  const today = shopDay(now, hours)
  return Array.from({ length: policy.maxDaysAhead + 1 }, (_, i) => addDays(today, i))
}

/** null = لم يعد في اليوم وقت يتّسع للخدمة بعد المهلة ولو كان فارغاً: انتهى، وليس ممتلئاً */
function bookingDay(date: string, input: BookingTimesInput): BookingDay | null {
  const { hours, stepMinutes, durationMinutes, now, policy } = input
  const window = shopWindow(date, hours)
  if (window.closed) return { date, closed: true, times: [] }

  const earliest = addMinutes(now, policy.minLeadMinutes)
  if (addMinutes(earliest, durationMinutes) > window.end) return null
  const slots = computeSlots({
    window,
    busy: input.busy.filter((b) => overlaps(b, window)),
    durationMinutes,
    stepMinutes,
    now,
  })
  return {
    date,
    closed: false,
    times: slots.filter((s) => s.state === 'available' && s.start >= earliest).map((s) => s.start),
  }
}

/** كل الأيام المسموحة بأوقاتها المتاحة. لا يحوي شيئاً عن حجوزات الآخرين */
export function bookingDays(input: BookingTimesInput): BookingDay[] {
  return bookingDates(input.now, input.hours, input.policy)
    .map((date) => bookingDay(date, input))
    .filter((day) => day !== null)
}

/** فحص الخادم قبل الإدراج: الوقت واحد مما تعرضه `bookingDays` بالضبط */
export function isBookable(startAt: Date, input: BookingTimesInput): boolean {
  const date = shopDay(startAt, input.hours)
  if (!bookingDates(input.now, input.hours, input.policy).includes(date)) return false
  const times = bookingDay(date, input)?.times ?? []
  return times.some((time) => time.getTime() === startAt.getTime())
}

// ───────────────────────── الحد والإلغاء ─────────────────────────

export interface CustomerBooking {
  source: BookingSource
  status: BookingStatus
  startAt: Date
}

const isOwnActive = (b: CustomerBooking) => b.source === 'CUSTOMER' && b.status === 'ACTIVE'

/**
 * يُحسب ما حجزه الزبون بنفسه فقط: زبون له موعد أسبوعي سجّله الصالون عنده 8 مواعيد قادمة دائماً،
 * ولو حُسبت لما استطاع الحجز أبداً.
 */
export function atBookingLimit(
  bookings: readonly CustomerBooking[],
  now: Date,
  policy: BookingPolicy,
): boolean {
  return bookings.filter((b) => isOwnActive(b) && b.startAt > now).length >= policy.maxUpcoming
}

export const DAILY_WINDOW_MS = 86_400_000

export function atDailyLimit(
  bookings: readonly (Pick<CustomerBooking, 'source'> & { createdAt: Date })[],
  now: Date,
  policy: BookingPolicy,
): boolean {
  const since = now.getTime() - DAILY_WINDOW_MS
  const recent = bookings.filter((b) => b.source === 'CUSTOMER' && b.createdAt.getTime() > since)
  return recent.length >= policy.maxCreatedPerDay
}

/** ما حجزه بنفسه وما زال قائماً، والمهلة لم تنتهِ */
export function canCancel(booking: CustomerBooking, now: Date, policy: BookingPolicy): boolean {
  return isOwnActive(booking) && booking.startAt >= addMinutes(now, policy.cancelLeadMinutes)
}
