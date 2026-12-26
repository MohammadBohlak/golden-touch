/* eslint-disable @typescript-eslint/no-explicit-any */
import type { AppConfig } from '../../config/app-config'
import type { PrismaService } from '../../prisma/prisma.service'
import type { PushSenderService } from '../push/push-sender.service'
import type { SettingsService } from '../settings/settings.service'
import { BOOT_DELAY_MS, POLL_MS, StaffEventPushService } from './staff-event-push.service'

const NOW = new Date('2026-12-24T09:00:00Z')
const MINUTE = 60_000
const PHONE = { endpoint: 'https://fcm.googleapis.com/x', p256dh: 'p', auth: 'a' }
const SETTINGS = {
  openTime: '14:00',
  closeTime: '01:00',
  daysOff: [],
  timezone: 'Asia/Damascus',
}

const event = (over: Record<string, any> = {}): any => ({
  id: 'e1',
  type: 'CUSTOMER_BOOKING_CREATED',
  createdAt: new Date(Date.now()),
  claimedAt: null,
  pushedAt: null,
  attempts: 0,
  ...over,
  booking: {
    id: 'b1',
    startAt: new Date('2026-12-26T13:30:00Z'),
    status: 'ACTIVE',
    serviceName: 'قص شعر',
    customer: { name: 'أحمد' },
    ...over.booking,
  },
})

/** جدول أحداث في الذاكرة بشروط المُرسِل الفعلية؛ تتشاركه أكثر من نسخة خادم */
function setup(events: any[], options: { enabled?: boolean; recipients?: unknown[] } = {}) {
  const recipients = options.recipients ?? [PHONE]
  const table = events
  const staffEvent = {
    findMany: jest.fn(async ({ where }: any) =>
      table
        .filter(
          (e) =>
            e.pushedAt === null &&
            e.attempts < where.attempts.lt &&
            e.createdAt >= where.createdAt.gte &&
            (e.claimedAt === null || e.claimedAt < where.OR[1].claimedAt.lt),
        )
        .map(({ id, attempts }) => ({ id, attempts })),
    ),
    findUnique: jest.fn(async ({ where }: any) => table.find((e) => e.id === where.id) ?? null),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const row = table.find((e) => e.id === where.id)
      if (!row || (where.attempts !== undefined && row.attempts !== where.attempts)) {
        return { count: 0 }
      }
      if (data.attempts) row.attempts += data.attempts.increment
      if (data.claimedAt) row.claimedAt = data.claimedAt
      if (data.pushedAt) row.pushedAt = data.pushedAt
      return { count: 1 }
    }),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
  }
  const prisma = { staffEvent, pushSubscription: { findMany: jest.fn(async () => recipients) } }
  const send = jest.fn().mockResolvedValue({ sent: 1, removed: 0, failed: 0 })
  const make = (isTest = false) =>
    new StaffEventPushService(
      { isTest } as AppConfig,
      prisma as unknown as PrismaService,
      { get: async () => SETTINGS } as unknown as SettingsService,
      { enabled: options.enabled ?? true, send } as unknown as PushSenderService,
    )
  return { service: make(), make, send, prisma, recipients }
}
const FAILED = { sent: 0, removed: 0, failed: 1 }
const later = (minutes: number) => jest.setSystemTime(NOW.getTime() + minutes * MINUTE)

beforeEach(() => jest.useFakeTimers({ now: NOW }))
afterEach(() => jest.useRealTimers())

describe('StaffEventPushService.run', () => {
  it('يرسل مرة واحدة ولا يعيد', async () => {
    const e = event()
    const { service, send, prisma } = setup([e])
    await service.run()
    later(5)
    await service.run()
    expect(send).toHaveBeenCalledTimes(1)
    const [targets, payload, ttl] = send.mock.calls[0]
    expect(targets).toEqual([PHONE])
    expect(Object.keys(payload).sort()).toEqual(['body', 'tag', 'title', 'url'])
    expect(ttl).toBe((new Date('2026-12-26T13:30:00Z').getTime() - NOW.getTime()) / 1000)
    expect(e).toMatchObject({ attempts: 1, pushedAt: NOW })
    const [{ where }] = prisma.pushSubscription.findMany.mock.calls[0] as any
    expect(where.user.role.permissions.some.key).toBe('notifications.receive')
  })

  it('نسختان متزامنتان ترسلان مرة واحدة لكل حدث', async () => {
    const { make, send } = setup([event(), event({ id: 'e2', booking: { id: 'b2' } })])
    await Promise.all([make().run(), make().run(), make().run()])
    expect(send.mock.calls.map(([, p]) => p.tag).sort()).toEqual([
      'customer-booking-b1',
      'customer-booking-b2',
    ])
  })

  it('الفشل يُعاد بعد دقيقتين لا قبلها، ولا يتجاوز 3 محاولات', async () => {
    const e = event()
    const { service, send } = setup([e])
    send.mockResolvedValue(FAILED)
    for (let minute = 0; minute <= 29; minute++) {
      later(minute)
      await service.run()
      if (minute === 2) expect(send).toHaveBeenCalledTimes(1)
      if (minute === 3) expect(send).toHaveBeenCalledTimes(2)
    }
    expect(send).toHaveBeenCalledTimes(3)
    expect(e.pushedAt).toBeNull()
  })

  it('نجاح المحاولة الثانية ينهي الأمر، ووصوله لجهاز واحد يكفي', async () => {
    const e = event()
    const { service, send } = setup([e])
    send.mockResolvedValueOnce(FAILED).mockResolvedValue({ sent: 1, removed: 0, failed: 1 })
    for (const minute of [0, 3, 6, 9]) {
      later(minute)
      await service.run()
    }
    expect(send).toHaveBeenCalledTimes(2)
    expect(e.pushedAt).not.toBeNull()
  })

  it('نسخة توقفت بعد الحجز: تُستأنف محاولتها بعد دقيقتين', async () => {
    const { service, send } = setup([event({ attempts: 1, claimedAt: NOW })])
    later(1)
    await service.run()
    expect(send).not.toHaveBeenCalled()
    later(3)
    await service.run()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('أقدم من 30 دقيقة لا يُرسَل للهاتف', async () => {
    const { service, send } = setup([event()])
    later(31)
    await service.run()
    expect(send).not.toHaveBeenCalled()
  })

  it('بلا مستلمين لا تُستهلك محاولة: من يفعّل الإشعارات بعد دقائق يصله', async () => {
    const e = event()
    const { service, send, recipients } = setup([e], { recipients: [] })
    await service.run()
    expect(e.attempts).toBe(0)
    recipients.push(PHONE)
    later(5)
    await service.run()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('حجز أُلغي قبل إعادة المحاولة: لا يصل «حجز جديد» بعد إشعار الإلغاء', async () => {
    const created = event()
    const { service, send } = setup([created])
    send.mockResolvedValueOnce(FAILED)
    await service.run()
    created.booking.status = 'CANCELLED'
    later(3)
    await service.run()
    expect(send).toHaveBeenCalledTimes(1)
    expect(created.pushedAt).not.toBeNull()
  })

  it('موعد بعد منتصف الليل يفتح يوم دوامه', async () => {
    const startAt = new Date('2026-12-26T21:30:00Z') // 00:30 الأحد = دوام السبت
    const { service, send } = setup([event({ booking: { startAt } })])
    await service.run()
    expect(send.mock.calls[0][1].url).toBe('/?date=2026-12-26')
  })

  it('حدث سُجِّل أثناء دورة جارية يُرسَل فوراً بعدها', async () => {
    const events = [event()]
    const { service, send } = setup(events)
    send.mockImplementationOnce(async () => {
      events.push(event({ id: 'e2', booking: { id: 'b2' } }))
      void service.run()
      return { sent: 1, removed: 0, failed: 0 }
    })
    await service.run()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('بلا مفاتيح VAPID لا يقرأ ولا يحجز شيئاً', async () => {
    const { service, prisma } = setup([event()], { enabled: false })
    await service.run()
    expect(prisma.staffEvent.findMany).not.toHaveBeenCalled()
  })

  it('خطأ القاعدة أو الإرسال لا يرمي ولا يعلّق ما بعده', async () => {
    const { service, prisma, send } = setup([event()])
    prisma.staffEvent.findMany.mockRejectedValueOnce(new Error('db down'))
    await expect(service.run()).resolves.toBeUndefined()
    await service.run()
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('StaffEventPushService — الحلقة', () => {
  it('أول فحص بعد 20ث ثم كل دقيقة، والتنظيف يحذف ما تجاوز 90 يوماً', () => {
    const { service, prisma } = setup([])
    const run = jest.spyOn(service, 'run').mockResolvedValue()
    service.onApplicationBootstrap()
    jest.advanceTimersByTime(BOOT_DELAY_MS)
    expect(run).toHaveBeenCalledTimes(1)
    const cutoff = new Date(NOW.getTime() + BOOT_DELAY_MS - 90 * 86_400_000)
    expect(prisma.staffEvent.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: cutoff } },
    })
    jest.advanceTimersByTime(POLL_MS)
    expect(run).toHaveBeenCalledTimes(2)
    service.onModuleDestroy()
    jest.advanceTimersByTime(10 * POLL_MS)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('معطّلة في الاختبارات', () => {
    const { make } = setup([])
    const service = make(true)
    const run = jest.spyOn(service, 'run')
    service.onApplicationBootstrap()
    jest.advanceTimersByTime(10 * POLL_MS)
    expect(run).not.toHaveBeenCalled()
  })
})
