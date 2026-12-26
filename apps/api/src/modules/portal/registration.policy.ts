/**
 * قواعد طلب تسجيل الزبون — منطق نقي بلا قاعدة بيانات (docs/CUSTOMER_PORTAL_PLAN.md §4).
 */
import type { RegistrationStatus } from '@prisma/client'
import { normalizePhone, phoneVariants } from '../../common/utils/phone'
import { PHONE_PATTERN } from '../customers/dto/customer.dto'

/** approve / reject / revoke للمراجِع، وresubmit للزبون */
export type RegistrationAction = 'approve' | 'reject' | 'resubmit' | 'revoke'

/**
 * الانتقالات المسموحة، ولا غيرها. `from` يُستعمل شرطاً في `updateMany` أيضاً،
 * فمن راجع طلباً سبقه إليه زميله لا يكتب فوق قراره.
 */
export const TRANSITIONS: Readonly<
  Record<RegistrationAction, Readonly<{ from: RegistrationStatus; to: RegistrationStatus }>>
> = {
  approve: { from: 'PENDING', to: 'APPROVED' },
  reject: { from: 'PENDING', to: 'REJECTED' },
  resubmit: { from: 'REJECTED', to: 'PENDING' },
  revoke: { from: 'APPROVED', to: 'REVOKED' },
}

export function canApply(action: RegistrationAction, status: RegistrationStatus): boolean {
  return TRANSITIONS[action].from === status
}

// ───────────────────────── الهاتف ─────────────────────────

/** رقم دولي بلا «+»: مفتاح الدولة لا يبدأ بصفر، والطول حسب E.164 */
const INTERNATIONAL = /^[1-9]\d{7,14}$/
/** سوري: موبايل `9` + 8 خانات، أو أرضي 8–9 خانات. بلا صفر بعد المفتاح (`+9630991…` خطأ شائع) */
const SYRIAN = /^963(9\d{8}|[1-8]\d{7,8})$/

/** الرقم الدولي الذي سيفتحه رابط wa.me أو الاتصال، أو null إن لم تدلّ الصيغة على الدولة */
function internationalDigits(normalized: string): string | null {
  if (normalized.startsWith('+')) return normalized.slice(1)
  if (normalized.startsWith('00')) return normalized.slice(2)
  if (normalized.startsWith('0')) return `963${normalized.slice(1)}`
  return normalized.startsWith('963') ? normalized : null
}

/**
 * رقم كامل معروف الدولة: `0…` و`963…` و`+…` و`00…` بالأرقام العربية أو اللاتينية.
 * `991234567` يُرفض: رابط واتساب يفتحه في دولة أخرى، و`phoneVariants` لا يطابقه مع صيغه الأخرى
 * فلا يُكتشف أن الهاتف مسجّل عند مراجعة الطلب.
 */
export function isDialablePhone(value: unknown): value is string {
  if (typeof value !== 'string' || !PHONE_PATTERN.test(value)) return false
  const normalized = normalizePhone(value)
  const digits = normalized && internationalDigits(normalized)
  if (!digits) return false
  return (digits.startsWith('963') ? SYRIAN : INTERNATIONAL).test(digits)
}

// ───────────────────────── الدخول ─────────────────────────

/** أول ما يخمّنه من يعرف رقم الزبون: الرقم نفسه بأي صيغة */
export function isPhoneAsPassword(password: string, phone: string): boolean {
  const digits = (value: string) => value.replace(/\D/g, '')
  if (/[^\d\s()+-]/.test(password)) return false
  return phoneVariants(normalizePhone(phone)!).some((v) => digits(v) === digits(password))
}

const LOGIN_ORDER: RegistrationStatus[] = ['APPROVED', 'PENDING', 'REJECTED', 'REVOKED']

/** للهاتف أكثر من تسجيل بكلمة المرور نفسها: المقبول أولاً ثم الأحدث */
export function byLoginPriority(
  a: { status: RegistrationStatus; requestedAt: Date },
  b: { status: RegistrationStatus; requestedAt: Date },
): number {
  return (
    LOGIN_ORDER.indexOf(a.status) - LOGIN_ORDER.indexOf(b.status) ||
    b.requestedAt.getTime() - a.requestedAt.getTime()
  )
}

/**
 * الرقم الذي يُرسَل للزبون كي يظهر زر «اطلب القبول عبر واتساب»: للطلب المعلّق وحده وحين يحدّد
 * المدير رقماً. undefined = المفتاح غائب من الاستجابة فلا يظهر الزر.
 */
export function whatsappFor(
  status: RegistrationStatus,
  shopNumber: string | null,
): string | undefined {
  return status === 'PENDING' && shopNumber ? shopNumber : undefined
}

// ───────────────────────── ما يراه الزبون ─────────────────────────

export interface PortalRegistration {
  name: string
  phone: string
  status: RegistrationStatus
  rejectReason: string | null
}

/** حالة الطلب كما تُرسَل لصاحبه. المفتاحان الاختياريان غائبان لا null */
export interface PortalMe {
  name: string
  phone: string
  status: RegistrationStatus
  rejectReason?: string
  whatsapp?: string
}

/** حقول مختارة صراحةً: لا معرّف زبون ولا مراجِع ولا بصمة رمز ولو أُضيفت إلى الجدول */
export function toPortalMe(row: PortalRegistration, shopNumber: string | null): PortalMe {
  const whatsapp = whatsappFor(row.status, shopNumber)
  return {
    name: row.name,
    phone: row.phone,
    status: row.status,
    // بعد إعادة الإرسال يبقى السبب في الجدول للمراجِع، ولا يراه الزبون وطلبه معلّق
    ...(row.status === 'REJECTED' && row.rejectReason ? { rejectReason: row.rejectReason } : {}),
    ...(whatsapp ? { whatsapp } : {}),
  }
}
