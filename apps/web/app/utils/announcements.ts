/** إشعارات المدير للزبائن (docs/CUSTOMER_NOTIFICATIONS_PLAN.md) - ملف نقي يُختبر عبر node --test */
import type { AnnouncementBody, AnnouncementCustomer } from '~/types/api'
import { normalizeArabic } from './arabic.ts'
import { toLatinDigits } from './format.ts'

/** مرآة حدود الـ API (customer-inbox/inbox.calc.ts) */
export const ANNOUNCEMENT_TITLE_MAX = 60
export const ANNOUNCEMENT_BODY_MAX = 300

/** بعد «إلى» أو «من»: "زبون واحد"، "زبونين"، "3 زبائن"، "43 زبوناً"، "100 زبون" */
export function customersLabel(count: number): string {
  if (count === 1) return 'زبون واحد'
  if (count === 2) return 'زبونين'
  const rest = count % 100
  if (rest >= 3 && rest <= 10) return `${count} زبائن`
  return rest >= 11 ? `${count} زبوناً` : `${count} زبون`
}

/** من يصله الإشعار على الهاتف، ومن يجده في صفحته وحدها */
export function reachLabel(customers: readonly Pick<AnnouncementCustomer, 'push'>[]): string {
  const withPush = customers.filter((c) => c.push).length
  if (!withPush) return 'يجدونه في صفحتهم، ولا أحد منهم فعّل إشعارات الهاتف'
  if (withPush === customers.length) return 'على الهاتف وفي الصفحة'
  return `${withPush} على الهاتف، والبقية في صفحتهم`
}

/** بالاسم (بتوحيد الحروف) أو بأي جزء من الهاتف */
export function searchCustomers(
  customers: readonly AnnouncementCustomer[],
  query: string,
): readonly AnnouncementCustomer[] {
  const name = normalizeArabic(query)
  if (!name) return customers
  const digits = toLatinDigits(query).replace(/\D/g, '')
  return customers.filter(
    (c) =>
      normalizeArabic(c.name).includes(name) ||
      (digits.length >= 3 && Boolean(c.phone?.replace(/\D/g, '').includes(digits))),
  )
}

/**
 * المعرّف نفسه ما دام المحتوى والمستلمون كما هم: إعادة المحاولة بعد انقطاع لا ترسل مرتين، والإشعار
 * المعدَّل إشعار جديد.
 */
export function nextAnnouncement(
  previous: AnnouncementBody | null,
  content: Omit<AnnouncementBody, 'requestId'>,
  newId: () => string,
): AnnouncementBody {
  const { requestId, ...sent } = previous ?? { requestId: '' }
  const same = JSON.stringify(sent) === JSON.stringify(content)
  return { ...content, requestId: same ? requestId : newId() }
}
