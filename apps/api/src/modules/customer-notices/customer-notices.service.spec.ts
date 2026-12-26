import type { PrismaService } from '../../prisma/prisma.service'
import type { PushSenderService } from '../push/push-sender.service'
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

function setup(enabled = true) {
  const prisma = {
    booking: { findUnique: jest.fn(), findMany: jest.fn() },
    customerPushSubscription: {
      findMany: jest.fn().mockResolvedValue([{ endpoint: 'e', p256dh: 'p', auth: 'a' }]),
    },
  }
  const sender = { enabled, send: jest.fn().mockResolvedValue({ sent: 1, removed: 0, failed: 0 }) }
  const service = new CustomerNoticesService(
    prisma as unknown as PrismaService,
    {
      get: jest.fn().mockResolvedValue({ timezone: 'Asia/Damascus' }),
    } as unknown as SettingsService,
    sender as unknown as PushSenderService,
  )
  const titles = () => sender.send.mock.calls.map(([, payload]) => payload.title)
  return { service, prisma, sender, titles }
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

  it('عاد إلى ما كان عليه: لا إشعار ولا استعلام عن الأجهزة', async () => {
    const { service, prisma, sender } = setup()
    prisma.booking.findUnique.mockResolvedValue(booking())
    service.bookingChanged(booking())
    service.bookingChanged(cancelled)
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(sender.send).not.toHaveBeenCalled()
    expect(prisma.customerPushSubscription.findMany).not.toHaveBeenCalled()
  })

  it('إلغاء الزبون بنفسه يُسقط ما ينتظر عن موعده وحده', async () => {
    const { service, prisma, titles } = setup()
    prisma.booking.findUnique.mockResolvedValue(cancelled)
    service.bookingChanged(booking())
    service.bookingChanged(booking({ id: 'b2' }))
    service.forget('b1')
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(titles()).toHaveLength(1)
  })

  it('إيقاف الخادم يرسل ما ينتظر ولا يعيده المؤقّت', async () => {
    const { service, prisma, titles } = setup()
    prisma.booking.findUnique.mockResolvedValue(null)
    service.bookingChanged(booking())
    await service.onModuleDestroy()
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(titles()).toEqual(['ألغى الصالون موعدك'])
  })

  it('بلا مفاتيح لا يعمل شيء، وفشل القاعدة لا يصل إلى فعل الطاقم', async () => {
    const off = setup(false)
    off.service.bookingChanged(booking())
    expect(await off.service.seriesBefore('r1')).toBeNull()
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(off.prisma.booking.findUnique).not.toHaveBeenCalled()

    const { service, prisma, titles } = setup()
    prisma.booking.findMany.mockRejectedValue(new Error('db'))
    prisma.booking.findUnique.mockRejectedValue(new Error('db'))
    expect(await service.seriesBefore('r1')).toBeNull()
    service.bookingChanged(booking())
    await jest.advanceTimersByTimeAsync(SETTLE_MS)
    expect(titles()).toEqual([])
  })
})
