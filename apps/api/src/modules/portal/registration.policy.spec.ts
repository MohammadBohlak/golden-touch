import type { RegistrationStatus } from '@prisma/client'
import {
  byLoginPriority,
  canApply,
  isDialablePhone,
  isPhoneAsPassword,
  RegistrationAction,
  toPortalMe,
  TRANSITIONS,
  whatsappFor,
} from './registration.policy'

const STATUSES: RegistrationStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'REVOKED']
const ACTIONS: RegistrationAction[] = ['approve', 'reject', 'resubmit', 'revoke']

describe('انتقالات الطلب', () => {
  /** مكتوبة حرفياً عمداً: أي انتقال جديد قرار صريح */
  const ALLOWED = ['approve PENDING', 'reject PENDING', 'resubmit REJECTED', 'revoke APPROVED']

  it.each(ACTIONS.flatMap((action) => STATUSES.map((status) => [action, status] as const)))(
    '%s من %s',
    (action, status) => {
      expect(canApply(action, status)).toBe(ALLOWED.includes(`${action} ${status}`))
    },
  )

  it('حالة الوصول لكل إجراء', () => {
    expect(ACTIONS.map((action) => TRANSITIONS[action].to)).toEqual([
      'APPROVED',
      'REJECTED',
      'PENDING',
      'REVOKED',
    ])
  })

  it('الموقوف نهائي: لا يعود من تلقاء نفسه ولا بإعادة الإرسال', () => {
    expect(ACTIONS.some((action) => canApply(action, 'REVOKED'))).toBe(false)
  })
})

describe('isDialablePhone', () => {
  it.each([
    '0991234567',
    '0991 234 567',
    '٠٩٩١٢٣٤٥٦٧',
    '963991234567',
    '+963991234567',
    '00963991234567',
    '+963 11 222 3333', // هاتف أرضي (واتساب أعمال يقبله)
    '+971501234567',
    '00971501234567',
  ])('يقبل %s', (value) => {
    expect(isDialablePhone(value)).toBe(true)
  })

  it.each([
    '991234567', // بلا صفر ولا مفتاح دولة
    '971501234567', // غير سوري بلا + أو 00: الدولة غير مؤكدة
    '+9630991234567', // صفر زائد بعد المفتاح
    '0099', // قصير
    '099123', // ناقص
    '099123456', // موبايل ناقص خانة
    '------', // يمرّ من PHONE_PATTERN وحده
    'هاتف 0991234567',
    '09912345678', // خانة زائدة
    '+0991234567',
    '+1234567890123456', // أطول من E.164
    'واتساب',
    '',
    '   ',
  ])('يرفض «%s»', (value) => {
    expect(isDialablePhone(value)).toBe(false)
  })
})

describe('whatsappFor', () => {
  it('الزر للطلب المعلّق مع رقم محدّد فقط', () => {
    expect(whatsappFor('PENDING', '0991234567')).toBe('0991234567')
    for (const status of STATUSES.filter((s) => s !== 'PENDING')) {
      expect(whatsappFor(status, '0991234567')).toBeUndefined()
    }
  })

  it('بلا رقم لا زر', () => {
    expect(whatsappFor('PENDING', null)).toBeUndefined()
    expect(whatsappFor('PENDING', '')).toBeUndefined()
  })
})

describe('toPortalMe', () => {
  const row = { name: 'أحمد', phone: '0991234567', rejectReason: 'الرقم غير صحيح' }

  it('السبب للمرفوض وحده، وواتساب للمعلّق وحده', () => {
    expect(toPortalMe({ ...row, status: 'REJECTED' }, '0999999999')).toEqual({
      name: 'أحمد',
      phone: '0991234567',
      status: 'REJECTED',
      rejectReason: 'الرقم غير صحيح',
    })
    expect(toPortalMe({ ...row, status: 'PENDING' }, '0999999999')).toEqual({
      name: 'أحمد',
      phone: '0991234567',
      status: 'PENDING',
      whatsapp: '0999999999',
    })
  })

  it('أعمدة الجدول الداخلية لا تتسرّب', () => {
    const full = { ...row, status: 'APPROVED' as const, tokenHash: 'h', customerId: 'c', id: 'i' }
    expect(Object.keys(toPortalMe(full, null)).sort()).toEqual(['name', 'phone', 'status'])
  })
})

describe('الدخول', () => {
  it('رقم الهاتف بأي صيغة ليس كلمة مرور، وما يحوي حرفاً أو رقماً آخر مقبول', () => {
    for (const password of ['0991234567', '963991234567', '+963 991-234-567', '00963991234567']) {
      expect(isPhoneAsPassword(password, '+963991234567')).toBe(true)
    }
    for (const password of ['0991234568', 'a0991234567', '12345678', '991234567x']) {
      expect(isPhoneAsPassword(password, '0991234567')).toBe(false)
    }
  })

  it('المقبول أولاً ثم الأحدث', () => {
    const row = (status: RegistrationStatus, day: number) => ({
      status,
      requestedAt: new Date(2026, 0, day),
    })
    const rows = [
      row('REVOKED', 9),
      row('PENDING', 8),
      row('APPROVED', 1),
      row('REJECTED', 7),
      row('APPROVED', 2),
    ]
    expect(rows.sort(byLoginPriority)).toEqual([
      row('APPROVED', 2),
      row('APPROVED', 1),
      row('PENDING', 8),
      row('REJECTED', 7),
      row('REVOKED', 9),
    ])
  })
})
