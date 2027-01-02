import type { PrismaService } from '../../prisma/prisma.service'
import type { CustomerInboxPushService } from '../customer-inbox/customer-inbox-push.service'
import type { CustomerInboxService } from '../customer-inbox/customer-inbox.service'
import type { SettingsService } from '../settings/settings.service'
import type { BookingState } from './booking.notice'
import { CustomerNoticesService, SETTLE_MS } from './customer-notices.service'

const NOW = new Date('2026-12-24T09:00:00Z')
const booking = (over: Partial<BookingState> = {}): BookingState => ({
  id: 'b1',
  customerId: 'c1',
  serviceName: 'شعر',
  startAt: new Date('2026-12-26T13:30:00Z'),
  status: 'ACTIVE',
  ...over,
})
const later = booking({ startAt: new Date('2026-12-26T15:00:00Z') })
const cancelled = booking({ status: 'CANCELLED' })

function setup() {
  const prisma = { booking: { findUnique: jest.fn(), findMany: jest.fn() } }
  const inbox = {
    addBookingChange: jest.fn().mockResolvedValue(undefined),
    dropPush: jest.fn().mockResolvedValue(undefined),
  }
  const push = { run: jest.fn().mockResolvedValue(undefined) }
  const service = new CustomerNoticesService(
    prisma as unknown as PrismaService,
    {
      get: jest.fn().mockResolvedValue({ timezone: 'Asia/Damascus' }),
    } as unknown as SettingsService,
    inbox as unknown as CustomerInboxService,
    push as unknown as CustomerInboxPushService,
  )
  const titles = () => inbox.addBookingChange.mock.calls.map(([, notice]) => notice.title)
  return { service, prisma, inbox, push, titles }
}

beforeEach(() => jest.useFakeTimers().setSystemTime(NOW))
afterEach(() => jest.useRealTimers())

describe('CustomerNoticesService: الانتظار ثم الأثر الصافي', () => {
  it('يقارن بالحال الأول بعد SETTLE_MS من آخر تغيير: نقل ثم إلغاء إشعار واحد', async () => {
    const { service, prisma, titles } = setup()
    prisma.booking.findUnique.mockResolvedValue({ ...later, status: 'CANCELLED' })
    service.bookingChanged(booking())
    await jest.advanceTimersByTimeAsync(SETTLE_MS - 1)
    service.bookingChanged(later)
    await jest.advanceTimersByTimeAsync(SETTLE_MS - 1)
    expect(titles()).toEqual([])
    await jest.advanceTimersByTimeAsync(1)
    expect(titles()).toEqual(['ألغى الصالون موعدك'])
    await jest.advanceTimersByTimeAsync(SETTLE_MS * 2)
    expect(titles()).toHaveLength(1)
  })

  it('يُحفظ لصاحب الموعد قبل التغيير، ثم يُرسَل للهاتف فوراً', async () => {
    const { service, prisma, inbox, push } = setup()
    prisma.booking.findUnique.mockResolvedValue({ ...later, customerId: 'c2' })
    inbox.addBookingChange.mockImplementation(async () => {
      expect(push.run).not.toHaveBeenCalled()
    })
    service.bookingChanged(booking())
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(inbox.addBookingChange.mock.calls[0][0]).toBe('c1')
    expect(push.run).toHaveBeenCalledTimes(1)
  })

  it('عاد إلى ما كان عليه: لا إشعار', async () => {
    const { service, prisma, titles } = setup()
    prisma.booking.findUnique.mockResolvedValue(booking())
    service.bookingChanged(booking())
    service.bookingChanged(cancelled)
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(titles()).toEqual([])
  })

  it('إلغاء الزبون بنفسه يُسقط ما ينتظر عن موعده وحده', async () => {
    const { service, prisma, inbox, titles } = setup()
    prisma.booking.findUnique.mockResolvedValue(cancelled)
    service.bookingChanged(booking())
    service.bookingChanged(booking({ id: 'b2' }))
    inbox.dropPush.mockRejectedValue(new Error('db'))
    service.forget('b1')
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(titles()).toHaveLength(1)
    expect(inbox.dropPush.mock.calls).toEqual([['my-booking-b1']])
  })

  it('إيقاف الخادم يحفظ ما ينتظر بلا إرسال، ولا يعيده المؤقّت', async () => {
    const { service, prisma, push, titles } = setup()
    prisma.booking.findUnique.mockResolvedValue(null)
    service.bookingChanged(booking())
    await service.onModuleDestroy()
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(titles()).toEqual(['ألغى الصالون موعدك'])
    expect(push.run).not.toHaveBeenCalled()
  })

  it('فشل القاعدة لا يصل إلى فعل الطاقم', async () => {
    const { service, prisma, titles } = setup()
    prisma.booking.findMany.mockRejectedValue(new Error('db'))
    prisma.booking.findUnique.mockRejectedValue(new Error('db'))
    expect(await service.seriesBefore('r1')).toBeNull()
    service.bookingChanged(booking())
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(titles()).toEqual([])
  })
})
