/**
 * إشعارات الزبون (الجرس والهاتف) — منطق نقي بلا قاعدة ولا شبكة (docs/CUSTOMER_NOTIFICATIONS_PLAN.md).
 */
import type { CustomerNotificationType } from '@prisma/client'
import { addMinutes, formatDayTime } from '../../common/utils/time'
import { isInstant } from '../../common/validators/is-instant.validator'
import { alertWindow, createdInsideWindow, ttlSeconds } from '../push/push-alert.calc'

/** خيارات المدير لتذكير الزبون بالدقائق؛ 0 = متوقف */
export const REMINDER_OPTIONS = [0, 15, 30, 60]

/** يظهران كاملين على شاشة هاتف عادية، وبعيدان عن حد حمولة Push (4 كيلوبايت) */
export const TITLE_MAX = 60
export const BODY_MAX = 300
/** إعلانات اليوم الواحد: كثرتها تدفع الزبون إلى إيقاف الإشعارات فيخسر التذكير (N5) */
export const DAILY_ANNOUNCEMENTS = 3
/** من فتح هاتفه بعد يوم يجد الإعلان في الجرس، لا إشعاراً قديماً على الشاشة */
export const ANNOUNCEMENT_TTL_MINUTES = 24 * 60
export const RETENTION_MS = 90 * 86_400_000

/** أقصى عمر تقبله خدمات Push (28 يوماً)؛ وموعد يسجّله الصالون قد يكون أبعد منه */
export const MAX_TTL_SECONDS = 28 * 86_400

/** نص الإشعار ووجهته، بلا صاحبه */
export interface NotificationContent {
  title: string
  body: string
  /** مسار داخلي */
  url: string
  tag: string
  /** بعدها لا قيمة له على الهاتف، ويبقى في الجرس */
  expiresAt: Date
}

/** ما يُحفظ لزبون واحد. الحقول نفسها تُرسَل إلى هاتفه */
export interface NotificationDraft extends NotificationContent {
  type: CustomerNotificationType
  customerId: string
  dedupeKey: string | null
  announcementId: string | null
}

/** مدة بقاء الإشعار لدى خدمة Push بانتظار هاتف مغلق */
export const pushTtl = (expiresAt: Date, now: Date) =>
  Math.min(ttlSeconds(expiresAt, now), MAX_TTL_SECONDS)

// ───────────────────────── صفحات الجرس ─────────────────────────

export interface InboxCursor {
  createdAt: Date
  id: string
}

const CURSOR = /^(.+)_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/

/** بالوقت والمعرّف معاً: إشعاران حُفظا في اللحظة نفسها لا يضيع أحدهما بين صفحتين */
export const encodeCursor = ({ createdAt, id }: InboxCursor) => `${createdAt.toISOString()}_${id}`

/** null = قيمة لم يُصدرها الخادم */
export function parseCursor(value: unknown): InboxCursor | null {
  const match = typeof value === 'string' ? CURSOR.exec(value) : null
  return match && isInstant(match[1]) ? { createdAt: new Date(match[1]), id: match[2] } : null
}

// ───────────────────────── التذكير ─────────────────────────

export interface ReminderBooking {
  id: string
  customerId: string
  serviceName: string
  startAt: Date
  createdAt: Date
}

/** وسم الموعد نفسه في إشعارات تغيّره (booking.notice.ts): الأحدث يستبدل ما قبله على الهاتف */
export const bookingTag = (bookingId: string) => `my-booking-${bookingId}`

/** المواعيد التي يحين تذكيرها الآن، أو null إن أوقفه المدير */
export function reminderWindow(now: Date, minutes: number): { from: Date; to: Date } | null {
  return minutes > 0 ? alertWindow(now, minutes) : null
}

/**
 * لا تذكير لمن عرف بموعده للتو: حُجز داخل النافذة، أو وصله خلالها إشعار بنقله أو إعادته.
 * @param changedAt آخر إشعار وصل صاحبه عن تغيّر هذا الموعد
 */
export function needsReminder(
  booking: Pick<ReminderBooking, 'startAt' | 'createdAt'>,
  changedAt: Date | null,
  minutes: number,
): boolean {
  if (createdInsideWindow(booking, minutes)) return false
  return !changedAt || !createdInsideWindow({ ...booking, createdAt: changedAt }, minutes)
}

/**
 * بالتاريخ والساعة لا بالمدة المتبقية: النص نفسه يبقى في الجرس، و«بعد 30 دقيقة» تصير خطأ بعد دقائق.
 * بلا اسم ولا هاتف ولا سعر: الهاتف قد يكون مقفلاً وأمام غيره.
 * المفتاح يحمل الوقت: الموعد المنقول يُذكَّر به بوقته الجديد. ويحمل الزبون: الحجز قد يُنقل إلى غيره.
 */
export function reminderDraft(booking: ReminderBooking, timezone: string): NotificationDraft {
  const { id, customerId, startAt } = booking
  return {
    type: 'BOOKING_REMINDER',
    customerId,
    title: 'اقترب موعدك',
    body: `${booking.serviceName} · ${formatDayTime(startAt, timezone)}`,
    url: '/book',
    tag: bookingTag(id),
    expiresAt: startAt,
    dedupeKey: `reminder:${id}:${customerId}:${startAt.getTime()}`,
    announcementId: null,
  }
}

// ───────────────────────── إعلان المدير ─────────────────────────

/** محارف تحكم غير مرئية تصل مع اللصق، عدا السطر الجديد */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/g

/** سطر واحد بمسافات مفردة */
export const cleanTitle = (value: string) => value.replace(/\s+/g, ' ').replace(CONTROL, '').trim()

/** يحفظ الأسطر، وبحد أقصى سطر فارغ واحد بين الفقرات */
export const cleanBody = (value: string) =>
  value
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(CONTROL, '')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/** نسخة الإعلان لكل زبون؛ المعرّف المكرر في القائمة نسخة واحدة */
export function announcementDrafts(
  announcement: { id: string; title: string; body: string; createdAt: Date },
  customerIds: string[],
): NotificationDraft[] {
  const { id, title, body, createdAt } = announcement
  return [...new Set(customerIds)].map((customerId) => ({
    type: 'ANNOUNCEMENT',
    customerId,
    title,
    body,
    url: '/book/notifications',
    tag: `announcement-${id}`,
    expiresAt: addMinutes(createdAt, ANNOUNCEMENT_TTL_MINUTES),
    dedupeKey: `announcement:${id}:${customerId}`,
    announcementId: id,
  }))
}
