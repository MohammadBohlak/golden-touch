import type { RegistrationStatus } from '@prisma/client'
import type { AlertPayload } from '../push/push-alert.calc'

export const REVIEW_PERMISSION = 'registrations.review'
/** الطلب ينتظر المراجعة ولا يفوت وقته كالموعد: يصل لمن فتح هاتفه خلال يوم */
export const NOTICE_TTL_SECONDS = 86_400

/**
 * الاسم فقط، بلا هاتف. الوسم **واحد لكل الطلبات**: الجديد يستبدل السابق على الهاتف، فلا يملؤه
 * زائر يرسل طلبات متتالية، ولا يضيع شيء لأن النقر يفتح القائمة كلها.
 */
export const registrationNotice = (name: string): AlertPayload => ({
  title: 'طلب تسجيل جديد',
  body: name,
  tag: 'registrations',
  url: '/registrations',
})

/**
 * نتيجة الطلب لصاحبه، أو null إن لم تكن له نتيجة (معلّق أو موقوف). بلا اسم ولا هاتف: الهاتف قد
 * يكون مقفلاً وأمام غيره. الوسم واحد فالنتيجة الأحدث تستبدل ما قبلها.
 */
export function resultNotice(
  row: { status: RegistrationStatus; rejectReason: string | null },
  bookingOpen: boolean,
): AlertPayload | null {
  const common = { tag: 'registration-result', url: '/book' }
  if (row.status === 'APPROVED') {
    const body = bookingOpen ? 'اضغط لحجز موعدك.' : 'لحجز موعد تواصل مع الصالون.'
    return { title: 'تم قبول تسجيلك', body, ...common }
  }
  if (row.status === 'REJECTED') {
    return { title: 'لم يُقبل طلبك', body: row.rejectReason ?? 'افتح الصفحة للتفاصيل', ...common }
  }
  return null
}
