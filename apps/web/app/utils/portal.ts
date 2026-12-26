/** منطق بوابة الزبون (docs/CUSTOMER_PORTAL_PLAN.md) — ملف نقي يُختبر عبر node --test */
import type { PortalInfo, PortalMe } from '~/types/api'
import { toLatinDigits, whatsappLink } from './format.ts'

/** تحديث الحالة والصفحة ظاهرة والطلب معلّق */
export const PORTAL_POLL_MS = 20_000

/** كوكي الزبون (httpOnly): وجوده على الخادم يوجّه الرابط الرئيسي إلى صفحته. القيمة لا تُقرأ */
export const PORTAL_COOKIE = 'customer_token'

/** صفحات الزبون: بلا جلسة طاقم ولا توجيه إلى /login. `/bookings` ليست منها */
export function isPortalPath(path: string): boolean {
  return path === '/book' || path.startsWith('/book/')
}

/** مسارات الـ API الخاصة بالزبون: 401 فيها يعني «لا طلب على هذا الجهاز» لا انتهاء جلسة الطاقم */
export function isPortalRequest(url: string): boolean {
  return /(^|\/)portal\//.test(url)
}

const INTERNATIONAL = /^[1-9]\d{7,14}$/
const SYRIAN = /^963(9\d{8}|[1-8]\d{7,8})$/

/**
 * رقم كامل معروف الدولة (0… أو 963… أو +… أو 00…) بأي أرقام. مرآة `isDialablePhone` في الـ API
 * (portal/registration.policy.ts) كي يظهر الخطأ قبل الإرسال؛ والحكم للخادم.
 */
export function isDialablePhone(value: string): boolean {
  const latin = toLatinDigits(value).trim()
  if (!/^\+?[\d\s\-()]{6,20}$/.test(latin)) return false
  const digits = latin.replace(/\D/g, '')
  let full: string
  if (latin.startsWith('+')) full = digits
  else if (digits.startsWith('00')) full = digits.slice(2)
  else if (digits.startsWith('0')) full = `963${digits.slice(1)}`
  else if (digits.startsWith('963')) full = digits
  else return false
  return (full.startsWith('963') ? SYRIAN : INTERNATIONAL).test(full)
}

/** مرآة قواعد الاسم في الـ API: حروف وأرقام ومسافات و . ' - وفيه حرف واحد على الأقل */
export const PORTAL_NAME_PATTERN = /^(?=.*\p{L})[\p{L}\p{M}\p{N} .'’-]+$/u

/** رابط واتساب برسالة جاهزة، أو null فيغيب الزر (المدير لم يحدّد رقماً أو الطلب ليس معلّقاً) */
export function approvalRequestLink(me: PortalMe, shopName: string): string | null {
  if (!me.whatsapp) return null
  return whatsappLink(
    me.whatsapp,
    `مرحباً، أنا ${me.name}. قدّمت طلب تسجيل في ${shopName} برقم ${me.phone}، وأرجو قبول طلبي.`,
  )
}

export type PortalView =
  'loading' | 'error' | 'closed' | 'form' | 'pending' | 'approved' | 'rejected' | 'revoked'

const STATUS_VIEW = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  REVOKED: 'revoked',
} as const satisfies Record<PortalMe['status'], PortalView>

/**
 * الشاشة المعروضة. `session` = null قبل الجواب الأول، و`{ me: null }` = لا طلب على هذا الجهاز.
 * صاحب الطلب يرى حالته ولو كانت البوابة مغلقة، وفشل تحديث لاحق لا يمحو ما يراه.
 */
export function portalView(state: {
  session: { me: PortalMe | null } | null
  info: PortalInfo | null
  failed: boolean
}): PortalView {
  if (state.session?.me) return STATUS_VIEW[state.session.me.status]
  if (state.session && state.info) return state.info.enabled ? 'form' : 'closed'
  return state.failed ? 'error' : 'loading'
}
