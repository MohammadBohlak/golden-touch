import { EventBooking, eventNotice } from './staff-event.notice'

const TZ = 'Asia/Damascus'
const booking = (over: Partial<EventBooking> = {}): EventBooking => ({
  id: 'b1',
  customerName: 'أحمد العلي',
  serviceName: 'قص شعر',
  startAt: new Date('2026-12-26T13:30:00Z'),
  status: 'ACTIVE',
  ...over,
})

describe('eventNotice', () => {
  it('الحجز: الاسم والخدمة واليوم بتاريخه والوقت، ويفتح يوم الموعد', () => {
    const notice = eventNotice('CUSTOMER_BOOKING_CREATED', booking(), '2026-12-26', TZ)!
    expect({ ...notice, body: notice.body.replace(/\u200f/g, '') }).toEqual({
      title: 'حجز جديد من زبون',
      body: 'أحمد العلي · قص شعر · السبت، 26/12، 4:30 م',
      tag: 'customer-booking-b1',
      url: '/?date=2026-12-26',
    })
  })

  it('الإلغاء بوسم الحجز نفسه فيستبدل إشعاره، ولا يستبدل إنذار الـ 15 دقيقة (booking-b1)', () => {
    const cancelled = booking({ status: 'CANCELLED' })
    const notice = eventNotice('CUSTOMER_BOOKING_CANCELLED', cancelled, '2026-12-26', TZ)!
    expect(notice.title).toBe('ألغى زبون موعده')
    expect(notice.tag).toBe('customer-booking-b1')
  })

  it('لا إشعار تجاوزه الواقع', () => {
    const at = (type: Parameters<typeof eventNotice>[0], status: EventBooking['status']) =>
      eventNotice(type, booking({ status }), '2026-12-26', TZ)
    expect(at('CUSTOMER_BOOKING_CREATED', 'CANCELLED')).toBeNull()
    expect(at('CUSTOMER_BOOKING_CREATED', 'COMPLETED')).toBeNull()
    expect(at('CUSTOMER_BOOKING_CANCELLED', 'ACTIVE')).toBeNull()
  })
})
