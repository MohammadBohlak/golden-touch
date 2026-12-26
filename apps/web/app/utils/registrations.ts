/** عرض طلبات التسجيل للمراجِع (docs/CUSTOMER_PORTAL_PLAN.md) — ملف نقي يُختبر عبر node --test */
import type { ApproveRegistrationBody, RegistrationStatus } from '~/types/api'
import type { IconName } from './icons.ts'

/** الحالة بنص وأيقونة معاً، لا باللون وحده */
export const REGISTRATION_STATUS: Record<
  RegistrationStatus,
  { label: string; icon: IconName; tone: 'gold' | 'success' | 'danger' | 'neutral' }
> = {
  PENDING: { label: 'معلّق', icon: 'hourglass', tone: 'gold' },
  APPROVED: { label: 'مقبول', icon: 'check', tone: 'success' },
  REJECTED: { label: 'مرفوض', icon: 'x', tone: 'danger' },
  REVOKED: { label: 'موقوف', icon: 'ban', tone: 'neutral' },
}

/** أسباب جاهزة يعدّلها المراجِع قبل الإرسال؛ يقرؤها الزبون كما هي */
export const REJECT_PRESETS = [
  'الاسم غير واضح، اكتب اسمك الكامل',
  'رقم الهاتف غير صحيح',
  'لم نتمكّن من التواصل معك على هذا الرقم',
]

export const NEW_CUSTOMER = 'new'

/** «محمد» و«أحمد» — أسماء أصحاب الهاتف نفسه */
export function ownerNames(owners: { name: string }[]): string {
  return owners.map((o) => `«${o.name}»`).join(' و')
}

/**
 * جسم القبول. `createNew` موافقة على تكرار الهاتف: تُرسَل فقط حين رأى المراجِع أصحابه واختارها،
 * وإلا يُرسَل جسم فارغ فيرفضه الخادم إن سُجّل الهاتف بعد فتح القائمة.
 * يعيد null حين يلزم اختيار لم يحدث. `useRequestName` يُرسَل مع الربط فقط، وبلا إرساله يبقى الاسم المسجّل.
 */
export function approveBody(
  owners: { id: string }[],
  choice: string,
  useRequestName = false,
): ApproveRegistrationBody | null {
  if (!owners.length) return {}
  if (choice === NEW_CUSTOMER) return { createNew: true }
  if (!owners.some((o) => o.id === choice)) return null
  return useRequestName ? { customerId: choice, useRequestName: true } : { customerId: choice }
}

/** الاسم المسجّل لمن اختير ربطه إن خالف ما كتبه الزبون (فيُسأل المدير أيهما يعتمد)، وإلا null */
export function differingName(
  owners: { id: string; name: string }[],
  choice: string,
  requestName: string,
): string | null {
  const name = owners.find((o) => o.id === choice)?.name
  const clean = (s: string) => s.trim().replace(/\s+/g, ' ')
  return name && clean(name) !== clean(requestName) ? name : null
}
