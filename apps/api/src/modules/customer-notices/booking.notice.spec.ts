import { bookingNotice, BookingState, seriesNotice } from './booking.notice'

const TZ = 'Asia/Damascus'
const NOW = new Date('2026-12-24T09:00:00Z')
const at = (iso: string) => new Date(iso)
const booking = (over: Partial<BookingState> = {}): BookingState => ({
  id: 'b1',
  customerId: 'c1',
  serviceName: 'شعر',
  startAt: at('2026-12-26T13:30:00Z'),
  status: 'ACTIVE',
  ...over,
})
const of = (before: BookingState, after: BookingState | null) =>
  bookingNotice(before, after, NOW, TZ)

describe('bookingNotice: الأثر الصافي على الزبون', () => {
  it('إلغاء، أو حذف، أو نقل إلى زبون آخر: موعده لم يعد له', () => {
    for (const after of [
      booking({ status: 'CANCELLED' }),
      null,
      booking({ customerId: 'c2', startAt: at('2026-12-27T13:30:00Z') }),
    ]) {
      const notice = of(booking(), after)!
      expect(notice).toMatchObject({
        title: 'ألغى الصالون موعدك',
        tag: 'my-booking-b1',
        url: '/book',
      })
      expect(notice.body).toMatch(/^شعر · السبت.*4:30/)
      expect(notice.expiresAt).toEqual(booking().startAt)
    }
  })

  it('نقل: الوقت الجديد أولاً ثم القديم، ويُختصر القديم في اليوم نفسه', () => {
    const sameDay = of(booking(), booking({ startAt: at('2026-12-26T15:00:00Z') }))!
    expect(sameDay.title).toBe('تغيّر وقت موعدك')
    expect(sameDay.body).toMatch(/^شعر · السبت.*6:00.*\nبدلاً من 4:30/)
    const otherDay = of(booking(), booking({ startAt: at('2026-12-28T13:30:00Z') }))!
    expect(otherDay.body).toMatch(/^شعر · الاثنين.*\nبدلاً من السبت.*4:30/)
  })

  it('ملغى أُعيد: يُبلَّغ بوقته الحالي', () => {
    const notice = of(booking({ status: 'CANCELLED' }), booking())!
    expect(notice.title).toBe('أعاد الصالون موعدك')
  })

  it('ما لا يعنيه: بلا تغيير، وإكمال، وخدمة أخرى، وموعد مضى', () => {
    const past = at('2026-12-24T08:00:00Z')
    expect(of(booking(), booking())).toBeNull()
    expect(of(booking(), booking({ status: 'COMPLETED' }))).toBeNull()
    expect(of(booking(), booking({ serviceName: 'ذقن' }))).toBeNull()
    expect(of(booking({ status: 'COMPLETED' }), booking())).toBeNull()
    expect(of(booking({ status: 'CANCELLED' }), null)).toBeNull()
    expect(
      of(booking({ startAt: past }), booking({ startAt: past, status: 'CANCELLED' })),
    ).toBeNull()
    expect(of(booking(), booking({ startAt: past }))).toBeNull()
  })
})

describe('seriesNotice: إشعار واحد للسلسلة', () => {
  const [a, b, c] = ['2026-12-26', '2027-01-02', '2027-01-09'].map((d) => at(`${d}T10:00:00Z`))
  const before = { id: 'r1', customerId: 'c1', times: [a, b] }

  it('المقارنة بالأوقات: إعادة إنشاء المواعيد نفسها أو زيادتها لا تعنيه', () => {
    expect(seriesNotice(before, [new Date(a), new Date(b), c], NOW)).toBeNull()
  })

  it('تغيّر بعضها أو زالت كلها، وعمره حتى أول موعد زال', () => {
    const changed = seriesNotice(before, [a, c], NOW)!
    expect(changed.title).toBe('تغيّرت مواعيدك الدورية')
    expect(changed.expiresAt).toEqual(b)
    expect(seriesNotice(before, [], NOW)!.title).toBe('ألغى الصالون مواعيدك الدورية')
  })

  it('موعد بدأ قبل الإرسال لا يُعدّ مفقوداً', () => {
    const started = at('2026-12-24T08:59:59Z')
    expect(seriesNotice({ ...before, times: [started] }, [], NOW)).toBeNull()
  })
})
