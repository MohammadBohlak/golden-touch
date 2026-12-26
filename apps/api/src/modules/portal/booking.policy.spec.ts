import type { BusyInterval, ShopHours } from '../bookings/schedule'
import {
  atBookingLimit,
  atDailyLimit,
  BOOKING_POLICY,
  bookingDates,
  bookingDays,
  BookingTimesInput,
  canCancel,
  CustomerBooking,
  isBookable,
} from './booking.policy'

/** وقت بتوقيت دمشق (UTC+3). 2026-12-24 يوم خميس */
const at = (day: string, time: string) => new Date(`2026-12-${day}T${time}:00+03:00`)
const busy = (start: Date, end: Date): BusyInterval => ({ id: 'secret-booking', start, end })
const times = (list: Date[]) =>
  list.map((d) => new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(11, 16))

const DAY: ShopHours = {
  openTime: '10:00',
  closeTime: '14:00',
  daysOff: [5], // الجمعة
  timezone: 'Asia/Damascus',
}
const NIGHT: ShopHours = { ...DAY, openTime: '20:00', closeTime: '02:00' }

const input = (over: Partial<BookingTimesInput> = {}): BookingTimesInput => ({
  hours: DAY,
  stepMinutes: 30,
  durationMinutes: 60,
  busy: [],
  now: at('24', '08:00'),
  policy: BOOKING_POLICY,
  ...over,
})
const day = (date: string, over: Partial<BookingTimesInput> = {}) =>
  bookingDays(input(over)).find((d) => d.date === date)

describe('سياسة الحجز', () => {
  it('الحدود كما وافق عليها صاحب المشروع (D5 وD6)', () => {
    expect(BOOKING_POLICY).toEqual({
      minLeadMinutes: 60,
      maxDaysAhead: 14,
      maxUpcoming: 2,
      maxCreatedPerDay: 5,
      cancelLeadMinutes: 120,
    })
  })
})

describe('مهلة الساعة قبل الموعد', () => {
  it('قبل ساعة تماماً مسموح، وأقل منها بميلي ثانية مرفوض', () => {
    const start = at('24', '12:00')
    expect(isBookable(start, input({ now: at('24', '11:00') }))).toBe(true)
    const late = new Date(at('24', '11:00').getTime() + 1)
    expect(isBookable(start, input({ now: late }))).toBe(false)
  })

  it('الوقت الجاري والماضي لا يُعرضان للزبون ولو كانا متاحين للطاقم', () => {
    expect(times(day('2026-12-24', { now: at('24', '10:40') })!.times)).toEqual([
      '12:00',
      '12:30',
      '13:00',
    ])
  })

  it('يوم لم يعد فيه وقت كافٍ يغيب ولا يظهر «ممتلئاً»', () => {
    expect(times(day('2026-12-24', { now: at('24', '12:00') })!.times)).toEqual(['13:00'])
    expect(day('2026-12-24', { now: at('24', '12:01') })).toBeUndefined()
  })
})

describe('مدى الأيام', () => {
  it('من يوم الدوام الحالي حتى اليوم الرابع عشر شاملاً', () => {
    const dates = bookingDates(at('24', '08:00'), DAY, BOOKING_POLICY)
    expect(dates).toHaveLength(15)
    expect([dates[0], dates[14]]).toEqual(['2026-12-24', '2027-01-07'])
  })

  it('آخر يوم مسموح يُحجز، وما بعده لا', () => {
    expect(isBookable(new Date('2027-01-07T13:00:00+03:00'), input())).toBe(true)
    expect(isBookable(new Date('2027-01-09T10:00:00+03:00'), input())).toBe(false)
  })

  it('أمس مرفوض', () => {
    expect(isBookable(at('23', '12:00'), input())).toBe(false)
  })
})

describe('العطلة', () => {
  it('تظهر مغلقة بلا أوقات، ولا يُحجز فيها', () => {
    expect(day('2026-12-25')).toEqual({ date: '2026-12-25', closed: true, times: [] })
    expect(isBookable(at('25', '12:00'), input())).toBe(false)
  })
})

describe('دوام يتجاوز منتصف الليل', () => {
  const now = at('24', '00:30') // ما زال دوام الأربعاء 23

  it('الوقت الآن 00:30: اليوم الأول هو يوم الدوام السابق ولا تختفي بقيته', () => {
    const night = { hours: NIGHT, now: at('24', '00:00') }
    expect(bookingDates(now, NIGHT, BOOKING_POLICY)[0]).toBe('2026-12-23')
    expect(times(day('2026-12-23', night)!.times)).toEqual(['01:00'])
    // 00:30 + ساعة + خدمة ساعة = 02:30 بعد الإغلاق
    expect(day('2026-12-23', { hours: NIGHT, now })).toBeUndefined()
    expect(day('2026-12-24', { hours: NIGHT, now })!.times).toHaveLength(11)
  })

  it('01:00 بعد منتصف ليل الخميس يتبع الخميس لا الجمعة العطلة', () => {
    expect(isBookable(at('25', '01:00'), input({ hours: NIGHT, now }))).toBe(true)
  })

  it('01:00 بعد منتصف ليل الجمعة العطلة مرفوض ولو كان تاريخه السبت', () => {
    expect(isBookable(at('26', '01:00'), input({ hours: NIGHT, now }))).toBe(false)
  })

  it('آخر يوم مسموح يشمل ما بعد منتصف ليله', () => {
    const last = { hours: NIGHT, now: at('24', '19:00') } // آخر يوم: 2027-01-07
    expect(isBookable(new Date('2027-01-08T01:00:00+03:00'), input(last))).toBe(true)
    expect(isBookable(new Date('2027-01-09T20:00:00+03:00'), input(last))).toBe(false)
  })
})

describe('الأوقات المتاحة', () => {
  it('خدمة أطول من الفراغ لا تُعرض فيه، والمساوية له تُعرض', () => {
    const booked = [
      busy(at('24', '10:00'), at('24', '11:00')),
      busy(at('24', '12:00'), at('24', '14:00')),
    ]
    expect(times(day('2026-12-24', { busy: booked })!.times)).toEqual(['11:00'])
    expect(day('2026-12-24', { busy: booked, durationMinutes: 90 })!.times).toEqual([])
  })

  it('يوم ممتلئ: مفتوح بلا أوقات', () => {
    const full = [busy(at('24', '09:00'), at('24', '15:00'))]
    expect(day('2026-12-24', { busy: full })).toEqual({
      date: '2026-12-24',
      closed: false,
      times: [],
    })
  })

  it('لا تتجاوز الخدمة نهاية الدوام', () => {
    expect(isBookable(at('24', '13:00'), input())).toBe(true)
    expect(isBookable(at('24', '13:30'), input())).toBe(false)
  })

  it('وقت خارج الشبكة أو خارج الدوام أو محجوز مرفوض', () => {
    expect(isBookable(at('24', '12:10'), input())).toBe(false)
    expect(isBookable(at('24', '09:30'), input({ now: at('24', '01:00') }))).toBe(false)
    const taken = [busy(at('24', '12:00'), at('24', '13:00'))]
    expect(isBookable(at('24', '12:00'), input({ busy: taken }))).toBe(false)
  })

  it('لا يتسرّب شيء عن حجوزات الآخرين', () => {
    const days = bookingDays(input({ busy: [busy(at('24', '12:00'), at('24', '13:00'))] }))
    expect(JSON.stringify(days)).not.toContain('secret-booking')
    for (const d of days) expect(Object.keys(d).sort()).toEqual(['closed', 'date', 'times'])
  })

  it('كل وقت معروض مقبول عند الحجز', () => {
    const context = input({ hours: NIGHT, now: at('24', '00:00') })
    const offered = bookingDays(context).flatMap((d) => d.times)
    expect(offered.length).toBeGreaterThan(100)
    expect(offered.every((time) => isBookable(time, context))).toBe(true)
  })
})

describe('حد المواعيد والإلغاء', () => {
  const now = at('24', '10:00')
  const own = (over: Partial<CustomerBooking> = {}): CustomerBooking => ({
    source: 'CUSTOMER',
    status: 'ACTIVE',
    startAt: at('26', '12:00'),
    ...over,
  })

  it('موعدان قادمان هما الحد', () => {
    expect(atBookingLimit([own()], now, BOOKING_POLICY)).toBe(false)
    expect(atBookingLimit([own(), own()], now, BOOKING_POLICY)).toBe(true)
  })

  it('لا يُحسب الملغي ولا المكتمل ولا ما بدأ ولا ما سجّله الصالون', () => {
    const others = [
      own({ status: 'CANCELLED' }),
      own({ status: 'COMPLETED' }),
      own({ startAt: now }),
      own({ source: 'STAFF' }),
      own({ source: 'STAFF' }),
    ]
    expect(atBookingLimit([own(), ...others], now, BOOKING_POLICY)).toBe(false)
  })

  it('5 حجوزات منشأة خلال 24 ساعة، ولو أُلغيت. ما سجّله الصالون وما قبلها لا يُحسب', () => {
    const made = (over: object = {}) => ({ source: 'CUSTOMER' as const, createdAt: now, ...over })
    const four = Array.from({ length: 4 }, () => made())
    const old = made({ createdAt: new Date(now.getTime() - 86_400_000) })
    const staff = made({ source: 'STAFF' })
    expect(atDailyLimit([...four, old, staff], now, BOOKING_POLICY)).toBe(false)
    expect(atDailyLimit([...four, made()], now, BOOKING_POLICY)).toBe(true)
  })

  it('الإلغاء قبل ساعتين تماماً مسموح، وأقل منهما بميلي ثانية مرفوض', () => {
    const booking = own({ startAt: at('24', '12:00') })
    expect(canCancel(booking, now, BOOKING_POLICY)).toBe(true)
    expect(canCancel(booking, new Date(now.getTime() + 1), BOOKING_POLICY)).toBe(false)
  })

  it('لا يلغي ما سجّله الصالون ولا ما انتهى أمره', () => {
    expect(canCancel(own({ source: 'STAFF' }), now, BOOKING_POLICY)).toBe(false)
    expect(canCancel(own({ status: 'CANCELLED' }), now, BOOKING_POLICY)).toBe(false)
    expect(canCancel(own({ status: 'COMPLETED' }), now, BOOKING_POLICY)).toBe(false)
  })
})
