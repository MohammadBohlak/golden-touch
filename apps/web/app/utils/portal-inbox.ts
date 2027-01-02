/** منطق إشعارات الزبون (docs/CUSTOMER_NOTIFICATIONS_PLAN.md) - ملف نقي يُختبر عبر node --test */
import type { PortalNotification, PortalNotifications } from '~/types/api'
import { normalizeArabic } from './arabic.ts'
import type { IconName } from './icons.ts'

/** تحديث العدد والقائمة والصفحة ظاهرة */
export const INBOX_POLL_MS = 60_000

/** بدايات وسوم الإشعارات التي تدخل الجرس (`sw.js` يرسل الوسم إلى الصفحة المفتوحة) */
export const INBOX_TAGS = ['my-booking-', 'announcement-'] as const

const ICONS: Record<PortalNotification['type'], IconName> = {
  ANNOUNCEMENT: 'bell',
  BOOKING_CHANGED: 'calendar',
  BOOKING_REMINDER: 'clock',
}
export const inboxIcon = (type: PortalNotification['type']): IconName => ICONS[type]

/** "3 إشعارات غير مقروءة" */
export function unreadLabel(count: number): string {
  if (count <= 0) return 'لا جديد'
  if (count === 1) return 'إشعار واحد غير مقروء'
  if (count === 2) return 'إشعاران غير مقروءين'
  const rest = count % 100
  if (rest >= 3 && rest <= 10) return `${count} إشعارات غير مقروءة`
  return rest >= 11 ? `${count} إشعاراً غير مقروء` : `${count} إشعار غير مقروء`
}

/**
 * الصفحة الأولى من جديد مع ما حُمّل من الأقدم: يبقى ما بعد آخر عنصر فيها. وإن لم يكن محمّلاً (وصل
 * الكثير، أو حُذف) بقيت وحدها، وإلا ظهرت قائمة ناقصة من وسطها.
 */
export function withFreshPage(
  current: PortalNotifications | null,
  page: PortalNotifications,
): PortalNotifications {
  const last = page.items.at(-1)
  if (!current || !last || page.next === null) return page
  const index = current.items.findIndex((item) => item.id === last.id)
  const older = index === -1 ? [] : current.items.slice(index + 1)
  if (!older.length) return page
  return { items: [...page.items, ...older], unread: page.unread, next: current.next }
}

/** صفحة أقدم في آخر القائمة. العدد من ردّها لأنه الأحدث */
export function withOlderPage(
  current: PortalNotifications,
  page: PortalNotifications,
): PortalNotifications {
  const known = new Set(current.items.map((item) => item.id))
  return {
    items: [...current.items, ...page.items.filter((item) => !known.has(item.id))],
    unread: page.unread,
    next: page.next,
  }
}

/** تبديل حال القراءة لهذه الإشعارات، والعدد كما يُعطى */
export function withRead(
  current: PortalNotifications,
  ids: readonly string[],
  read: boolean,
  unread: number,
): PortalNotifications {
  return {
    ...current,
    items: current.items.map((item) => (ids.includes(item.id) ? { ...item, read } : item)),
    unread: Math.max(0, unread),
  }
}

/** يكتبها الزبون ليوقف إشعارات جهازه */
export const STOP_WORD = 'إيقاف'

/** بلا تشدّد في الهمزة والتشكيل والمسافات: المقصود التأنّي لا الإملاء */
export const isStopWord = (text: string | undefined): boolean =>
  normalizeArabic(text ?? '') === normalizeArabic(STOP_WORD)
