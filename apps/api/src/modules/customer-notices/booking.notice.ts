/**
 * إشعار الزبون بما فعله الصالون بموعده — منطق نقي بلا قاعدة ولا شبكة
 * (docs/CUSTOMER_BOOKING_PLAN.md — المرحلة 6).
 */
import type { BookingStatus } from '@prisma/client'
import { formatDayTime, formatTime, toDateString } from '../../common/utils/time'
import { AlertPayload, ttlSeconds } from '../push/push-alert.calc'

/** أقصى عمر تقبله خدمات Push (28 يوماً)؛ وموعد يسجّله الصالون قد يكون أبعد منه */
export const MAX_TTL_SECONDS = 28 * 86_400

/** ما يعني الزبون من موعده. بلا سبب إلغاء ولا سعر، فلا يمكن أن يصلا إلى النص */
export interface BookingState {
  id: string
  customerId: string
  serviceName: string
  startAt: Date
  status: BookingStatus
}

export interface SeriesState {
  id: string
  customerId: string
  /** مواعيد السلسلة القادمة القائمة */
  times: Date[]
}

export interface CustomerNotice {
  payload: AlertPayload
  ttl: number
}

const notice = (
  tag: string,
  title: string,
  body: string,
  /** بعدها لا قيمة للإشعار */
  until: Date,
  now: Date,
): CustomerNotice => ({
  payload: { title, body, tag: `my-booking-${tag}`, url: '/book' },
  ttl: Math.min(ttlSeconds(until, now), MAX_TTL_SECONDS),
})

/**
 * الفرق بين حال الموعد قبل فعل الصالون وحاله الآن (null = حُذف)، أو null إن لم يعنِ الزبون:
 * تعديل خدمة أو ملاحظة، أو إكمال، أو تصحيح سجل موعد مضى.
 * بلا اسم ولا هاتف: الهاتف قد يكون مقفلاً وأمام غيره. الوسم للموعد: الأحدث يستبدل ما قبله.
 */
export function bookingNotice(
  before: BookingState,
  after: BookingState | null,
  now: Date,
  timezone: string,
): CustomerNotice | null {
  const when = (date: Date) => formatDayTime(date, timezone)
  const his = after?.customerId === before.customerId ? after : null

  if (before.status === 'CANCELLED') {
    if (his?.status !== 'ACTIVE' || his.startAt <= now) return null
    const body = `${his.serviceName} · ${when(his.startAt)}`
    return notice(before.id, 'أعاد الصالون موعدك', body, his.startAt, now)
  }
  if (before.status !== 'ACTIVE') return null

  if (!his || his.status === 'CANCELLED') {
    if (before.startAt <= now) return null
    const body = `${before.serviceName} · ${when(before.startAt)}`
    return notice(before.id, 'ألغى الصالون موعدك', body, before.startAt, now)
  }
  const moved = his.startAt.getTime() !== before.startAt.getTime()
  if (his.status !== 'ACTIVE' || !moved || his.startAt <= now) return null
  const sameDay = toDateString(his.startAt, timezone) === toDateString(before.startAt, timezone)
  const old = sameDay ? formatTime(before.startAt, timezone) : when(before.startAt)
  const body = `${his.serviceName} · ${when(his.startAt)}\nبدلاً من ${old}`
  return notice(before.id, 'تغيّر وقت موعدك', body, his.startAt, now)
}

/**
 * إشعار **واحد** لتعديل سلسلة أو إيقافها مهما كثرت مواعيدها. المقارنة بالأوقات لا بالمعرّفات:
 * التعديل يحذف المواعيد ويعيد إنشاءها، فما بقي وقته لم يتغيّر على الزبون.
 */
export function seriesNotice(
  before: SeriesState,
  /** مواعيد السلسلة القائمة الآن لهذا الزبون */
  after: Date[],
  now: Date,
): CustomerNotice | null {
  const kept = new Set(after.map(Number))
  const lost = before.times.filter((t) => t > now && !kept.has(Number(t)))
  if (!lost.length) return null
  const until = new Date(Math.min(...lost.map(Number)))
  const title = after.some((t) => t > now)
    ? 'تغيّرت مواعيدك الدورية'
    : 'ألغى الصالون مواعيدك الدورية'
  return notice(before.id, title, 'اضغط لرؤية مواعيدك.', until, now)
}
