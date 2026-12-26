/** منطق حجز الزبون لنفسه (docs/CUSTOMER_BOOKING_PLAN.md §6) — ملف نقي يُختبر عبر node --test */
import type { PortalBookings, PortalDay, PortalService } from '~/types/api'
import { dateInTz, formatDateLong, timeInTz } from './datetime.ts'
import type { ApiError } from './handle-error.ts'

export type BookingStep = 'home' | 'service' | 'time' | 'confirm' | 'done'

/** ترتيب الشاشات لاتجاه الحركة */
export const STEP_ORDER: readonly BookingStep[] = ['home', 'service', 'time', 'confirm', 'done']

/** كم رجوعاً يفصل الشاشة عن «مواعيدي». شاشة النجاح: رجوع واحد، لا عودة إلى تأكيد انتهى */
export const STEP_DEPTH: Record<BookingStep, number> = {
  home: 0,
  service: 1,
  time: 2,
  confirm: 3,
  done: 1,
}

/** الشاشة بعد الرجوع إلى هذا العمق */
export function stepAtDepth(depth: number): BookingStep {
  return STEP_ORDER[Math.min(Math.max(depth, 0), 3)]!
}

/** المحدَّدة مسبقاً: آخر ما حجزه إن بقي متاحاً، أو الخدمة الوحيدة */
export function initialService(
  services: readonly PortalService[],
  lastServiceId: string | null,
): string | null {
  if (services.some((s) => s.id === lastServiceId)) return lastServiceId
  return services.length === 1 ? services[0]!.id : null
}

export type DayState = 'open' | 'closed' | 'full'

export function dayState(day: PortalDay): DayState {
  if (day.closed) return 'closed'
  return day.times.length ? 'open' : 'full'
}

/** اليوم المعروض: ما اختاره الزبون ما دام فيه وقت، وإلا أول يوم متاح */
export function activeDay(days: readonly PortalDay[], chosen: string | null): PortalDay | null {
  const open = days.filter((d) => dayState(d) === 'open')
  return open.find((d) => d.date === chosen) ?? open[0] ?? null
}

export interface TimeGroup {
  label: string
  times: string[]
}

/** أوقات اليوم حسب الفترة. ما بعد منتصف الليل يتبع يوم الدوام لكنه في تاريخ اليوم التالي، فيُسمّى به */
export function groupTimes(day: PortalDay, timezone: string): TimeGroup[] {
  const groups: TimeGroup[] = []
  for (const time of day.times) {
    const date = dateInTz(time, timezone)
    const hour = Number(timeInTz(time, timezone).slice(0, 2))
    const label =
      date > day.date
        ? `بعد منتصف الليل، ${formatDateLong(date)}`
        : hour >= 17
          ? 'المساء'
          : hour >= 12
            ? 'بعد الظهر'
            : 'الصباح'
    const last = groups[groups.length - 1]
    if (last?.label === label) last.times.push(time)
    else groups.push({ label, times: [time] })
  }
  return groups
}

/** آخر لحظة يستطيع فيها إلغاء الموعد، أو null إن فاتت قبل أن يحجز */
export function cancelDeadline(
  startAt: string,
  leadMinutes: number,
  now = new Date(),
): Date | null {
  const deadline = new Date(new Date(startAt).getTime() - leadMinutes * 60_000)
  return deadline > now ? deadline : null
}

/** محاولة حجز: المعرّف نفسه لكل إعادة إرسال، فلا يُنشأ حجزان */
export interface BookingAttempt {
  requestId: string
  serviceId: string
  startAt: string
  /** انقطع الاتصال قبل الرد: قد يكون الحجز تم */
  uncertain: boolean
}

/**
 * المحاولة السابقة نفسها ما دام الاختيار نفسه، وإلا معرّف جديد: الخادم يعيد الحجز الأول للمعرّف
 * المكرر ولو تغيّر الوقت.
 */
export function nextAttempt(
  previous: BookingAttempt | null,
  choice: { serviceId: string; startAt: string },
  newId: () => string,
): BookingAttempt {
  const same = previous?.serviceId === choice.serviceId && previous.startAt === choice.startAt
  return { requestId: same ? previous.requestId : newId(), ...choice, uncertain: false }
}

/** الحجز الذي أنشأته محاولة لم يصل ردّها، إن كان قد تم */
export function findAttempt(list: PortalBookings, attempt: BookingAttempt) {
  const start = new Date(attempt.startAt).getTime()
  return list.items.find((b) => new Date(b.startAt).getTime() === start)
}

/** UUID v4. `crypto.randomUUID` غائبة على http وفي متصفحات أقدم */
export function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

/**
 * أين يذهب الزبون بعد فشل الحجز: وقت آخر، أو خدمة أخرى، أو «مواعيدي» حيث يظهر السبب، أو جلب حالته
 * من جديد (أُوقف وصوله)، أو يبقى ويعيد المحاولة.
 */
export function failureTarget(
  error: Pick<ApiError, 'status' | 'code'>,
): 'time' | 'service' | 'home' | 'session' | 'retry' {
  if (error.code === 'SLOT_TAKEN') return 'time'
  if (['BOOKING_LIMIT', 'DAILY_LIMIT', 'BOOKING_DISABLED'].includes(error.code ?? '')) return 'home'
  if (error.status === 401 || error.status === 403) return 'session'
  return error.status === 404 ? 'service' : 'retry'
}

/** لا رد من الخادم أو فشل في منتصف الطريق: لا يُعرف هل حُفظ الحجز */
export const isUncertain = (error: Pick<ApiError, 'status' | 'code'>): boolean =>
  !error.code && (error.status === 0 || error.status >= 500)
