/** حقل الدخول الواحد: رقم هاتف للزبون أو بريد للطاقم — ملف نقي يُختبر عبر node --test */
import { isDialablePhone } from './portal.ts'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** حرف لاتيني أو @ يدل على البريد، وما عداه رقم هاتف: الحقل يطلب رقماً */
export function loginKind(value: string): 'phone' | 'email' {
  return /[a-z@]/i.test(value) ? 'email' : 'phone'
}

/** رسالة الخطأ بقاعدة ما كُتب، أو null للصالح */
export function loginError(value: string): string | null {
  const text = value.trim()
  if (!text) return 'رقم الهاتف مطلوب'
  if (loginKind(text) === 'email') return EMAIL.test(text) ? null : 'البريد الإلكتروني غير صالح'
  return isDialablePhone(text) ? null : 'اكتب الرقم كاملاً، مثل 0991234567'
}

/**
 * وجهة ما بعد دخول الطاقم. يمنع التوجيه إلى مواقع خارجية عبر ?redirect=
 * المتصفح يقرأ `\` كـ `/` ويحذف محارف التحكم، فـ `/\x.com` و`/⇥/x.com` تساويان `//x.com`.
 */
export function safeRedirect(value: unknown): string {
  // eslint-disable-next-line no-control-regex -- محارف التحكم هي المقصودة
  return typeof value === 'string' && /^\/(?!\/)[^\\\x00-\x1f]*$/.test(value) ? value : '/'
}
