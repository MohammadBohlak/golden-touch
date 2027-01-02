import { bookingNotice } from '../customer-notices/booking.notice'
import {
  announcementDrafts,
  BODY_MAX,
  cleanBody,
  cleanTitle,
  encodeCursor,
  MAX_TTL_SECONDS,
  needsReminder,
  parseCursor,
  pushTtl,
  reminderDraft,
  REMINDER_OPTIONS,
  reminderWindow,
  TITLE_MAX,
} from './inbox.calc'

const TZ = 'Asia/Damascus'
const NOW = new Date('2027-01-02T12:00:00.000Z')
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)

const booking = {
  id: 'b1',
  customerId: 'c1',
  serviceName: 'قص شعر',
  startAt: new Date('2027-01-02T13:30:00.000Z'),
  createdAt: new Date('2027-01-01T09:00:00.000Z'),
}

describe('pushTtl', () => {
  it('حتى نهاية صلاحيته، وبحد أقصى ما تقبله خدمات Push', () => {
    expect(pushTtl(at(10), NOW)).toBe(600)
    expect(pushTtl(at(60 * 24 * 90), NOW)).toBe(MAX_TTL_SECONDS)
  })
})

describe('موضع الصفحة', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e'

  it('يعود كما أُصدر، بالميلي ثانية', () => {
    const cursor = { createdAt: new Date('2027-01-02T12:00:00.123Z'), id }
    expect(parseCursor(encodeCursor(cursor))).toEqual(cursor)
  })

  it.each([
    undefined,
    '',
    id,
    `_${id}`,
    `2027-W01-1_${id}`,
    `2027-01-02T12:00:00.000Z_x`,
    `2027-01-02T12:00:00.000Z_${id}' OR 1=1`,
    ['a', 'b'],
  ])('ما لم يُصدره الخادم ← null: %j', (value) => {
    expect(parseCursor(value)).toBeNull()
  })
})

describe('reminderWindow', () => {
  it('من بعد دقيقة إلى المدة التي اختارها المدير', () => {
    expect(reminderWindow(NOW, 30)).toEqual({ from: at(1), to: at(30) })
  })

  it('0 = متوقف', () => {
    expect(REMINDER_OPTIONS).toContain(0)
    expect(reminderWindow(NOW, 0)).toBeNull()
  })
})

describe('needsReminder', () => {
  const startAt = at(30)
  const old = at(-600)

  it('موعد حُجز قبل النافذة، أو عند حدّها بالضبط', () => {
    expect(needsReminder({ startAt, createdAt: old }, null, 30)).toBe(true)
    expect(needsReminder({ startAt, createdAt: NOW }, null, 30)).toBe(true)
  })

  it('حُجز داخل النافذة: صاحبه يعرفه للتو', () => {
    expect(needsReminder({ startAt, createdAt: at(1) }, null, 30)).toBe(false)
  })

  it('وصله إشعار بنقله داخل النافذة: لا إشعارين متتاليين عن الوقت نفسه', () => {
    expect(needsReminder({ startAt, createdAt: old }, at(1), 30)).toBe(false)
  })

  it('نُقل قبل النافذة بكثير: يُذكَّر بوقته الجديد', () => {
    expect(needsReminder({ startAt, createdAt: old }, at(-120), 30)).toBe(true)
  })
})

describe('reminderDraft', () => {
  it('الخدمة واليوم والساعة بتوقيت الصالون، ويصلح في الجرس بعد مرور الموعد', () => {
    const draft = reminderDraft(booking, TZ)
    expect(draft.title).toBe('اقترب موعدك')
    expect(draft.body).toContain('قص شعر')
    expect(draft.body).toContain('السبت')
    expect(draft.body).toContain('4:30')
    expect(`${draft.title} ${draft.body}`).not.toMatch(/دقيقة|دقائق/)
    expect(draft).toMatchObject({
      type: 'BOOKING_REMINDER',
      customerId: 'c1',
      url: '/book',
      expiresAt: booking.startAt,
      announcementId: null,
    })
  })

  it('لا يتسرّب إليه ما يحمله صف الحجز من سعر واسم وهاتف وملاحظات', () => {
    const row = {
      ...booking,
      price: 75_000,
      notes: 'ملاحظة داخلية',
      customer: { name: 'أحمد العلي', phone: '0991234567' },
    }
    expect(JSON.stringify(reminderDraft(row, TZ))).not.toMatch(/75|أحمد|0991234567|ملاحظة/)
  })

  it('المفتاح: ثابت للموعد نفسه، ويتغيّر بنقله أو بنقل الحجز إلى زبون آخر', () => {
    const key = (change = {}) => reminderDraft({ ...booking, ...change }, TZ).dedupeKey
    expect(key()).toBe(key({ serviceName: 'حلاقة ذقن' }))
    const keys = [key(), key({ startAt: at(200) }), key({ customerId: 'c2' }), key({ id: 'b2' })]
    expect(new Set(keys).size).toBe(4)
  })

  it('وسمه وسم إشعارات تغيّر الموعد نفسه، فيستبدلها على الهاتف', () => {
    const before = { ...booking, status: 'ACTIVE' as const }
    const cancelled = bookingNotice(before, { ...before, status: 'CANCELLED' }, NOW, TZ)
    expect(reminderDraft(booking, TZ).tag).toBe(cancelled?.tag)
  })
})

describe('تنظيف نص المدير', () => {
  it('العنوان سطر واحد', () => {
    expect(cleanTitle('  عطلة \n\t  العيد  ')).toBe('عطلة العيد')
  })

  it('النص يحفظ أسطره، بسطر فارغ واحد على الأكثر وبلا فراغ حوله', () => {
    expect(cleanBody('\n سطر أول  \r\n\r\n\r\n\r\n  سطر ثانٍ\tهنا\n')).toBe(
      'سطر أول\n\nسطر ثانٍ هنا',
    )
  })

  it('محارف التحكم تُحذف (NUL ترفضه القاعدة)، والرموز التعبيرية تبقى', () => {
    expect(cleanTitle('عيد\u0000 سعيد 🎉')).toBe('عيد سعيد 🎉')
    expect(cleanBody('عيد\u0000\u001b سعيد 🎉')).toBe('عيد سعيد 🎉')
  })

  it('الفراغ وحده يصير نصاً فارغاً فيرفضه التحقق', () => {
    expect(cleanTitle(' \n ')).toBe('')
    expect(cleanBody('\u0000 \n\n ')).toBe('')
  })
})

describe('announcementDrafts', () => {
  const announcement = { id: 'a1', title: 'عطلة', body: 'الصالون مغلق غداً.', createdAt: NOW }

  it('نسخة لكل زبون بمفتاحها، وتنتهي للهاتف بعد يوم', () => {
    const drafts = announcementDrafts(announcement, ['c1', 'c2'])
    expect(drafts.map((d) => d.customerId)).toEqual(['c1', 'c2'])
    expect(new Set(drafts.map((d) => d.dedupeKey)).size).toBe(2)
    expect(drafts[0]).toMatchObject({
      type: 'ANNOUNCEMENT',
      title: 'عطلة',
      body: 'الصالون مغلق غداً.',
      url: '/book/notifications',
      tag: 'announcement-a1',
      announcementId: 'a1',
      expiresAt: at(24 * 60),
    })
  })

  it('زبون مكرر في القائمة يصله مرة واحدة، وقائمة فارغة لا شيء', () => {
    expect(announcementDrafts(announcement, ['c1', 'c1'])).toHaveLength(1)
    expect(announcementDrafts(announcement, [])).toEqual([])
  })

  it('أطول نص مسموح يبقى ضمن حد حمولة Push', () => {
    const [draft] = announcementDrafts(
      { ...announcement, title: '🎉'.repeat(TITLE_MAX / 2), body: 'ع'.repeat(BODY_MAX) },
      ['c1'],
    )
    const { title, body, tag, url } = draft
    expect(Buffer.byteLength(JSON.stringify({ title, body, tag, url }))).toBeLessThan(3000)
  })
})
