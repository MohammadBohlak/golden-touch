/* eslint-disable @typescript-eslint/no-explicit-any */
import type { AppConfig } from '../../config/app-config'
import type { PrismaService } from '../../prisma/prisma.service'
import type { PushSenderService } from '../push/push-sender.service'
import { BATCH_SIZE, BOOT_DELAY_MS, CustomerInboxPushService } from './customer-inbox-push.service'

const NOW = new Date('2027-01-02T09:00:00Z')
const MINUTE = 60_000
const FAILED = { sent: 0, removed: 0, failed: 1 }

let serial = 0
const row = (over: Record<string, any> = {}): any => ({
  id: `n${String(++serial).padStart(4, '0')}`,
  type: 'ANNOUNCEMENT',
  customerId: 'c1',
  title: 'عطلة',
  body: 'الصالون مغلق غداً.',
  tag: 'announcement-1',
  url: '/book/notifications',
  expiresAt: new Date(NOW.getTime() + 60 * MINUTE),
  createdAt: NOW,
  claimedBy: null,
  claimedAt: null,
  attempts: 0,
  pushedAt: null,
  ...over,
})
const ORDER = ['ANNOUNCEMENT', 'BOOKING_CHANGED', 'BOOKING_REMINDER']
const phone = (customerId: string, name = customerId) => ({
  endpoint: `https://fcm.googleapis.com/${name}`,
  p256dh: 'p',
  auth: 'a',
  session: { registration: { customerId } },
})

/** جدول في الذاكرة بشروط المُرسِل الفعلية؛ تتشاركه أكثر من نسخة خادم */
function setup(table: any[], devices: any[] = [phone('c1')], enabled = true) {
  const open = (n: any, where: any) =>
    n.pushedAt === null &&
    n.attempts < where.attempts.lt &&
    n.expiresAt > where.expiresAt.gt &&
    n.createdAt >= where.createdAt.gte &&
    (n.claimedAt === null || n.claimedAt < where.OR[1].claimedAt.lt)
  const customerNotification = {
    findMany: jest.fn(async ({ where, take }: any) =>
      where.claimedBy
        ? table.filter((n) => n.claimedBy === where.claimedBy)
        : table
            .filter((n) => open(n, where))
            .sort(
              (a, b) => ORDER.indexOf(b.type) - ORDER.indexOf(a.type) || a.createdAt - b.createdAt,
            )
            .slice(0, take),
    ),
    updateMany: jest.fn(async ({ where, data: { attempts, ...data } }: any) => {
      const rows = table.filter(
        (n) => where.id.in.includes(n.id) && (!where.attempts || open(n, where)),
      )
      for (const n of rows) {
        Object.assign(n, data)
        if (attempts) n.attempts += attempts.increment
      }
      return { count: rows.length }
    }),
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
  }
  const customerPushSubscription = {
    findMany: jest.fn(async ({ where }: any) =>
      devices.filter((d) =>
        where.session.registration.customerId.in.includes(d.session.registration.customerId),
      ),
    ),
  }
  const send = jest.fn(async (..._args: any[]) => ({ sent: 1, removed: 0, failed: 0 }))
  const make = (isTest = false) =>
    new CustomerInboxPushService(
      { isTest } as AppConfig,
      { customerNotification, customerPushSubscription } as unknown as PrismaService,
      { enabled, send } as unknown as PushSenderService,
    )
  return { service: make(), make, send, customerNotification, customerPushSubscription }
}
const later = (minutes: number) => jest.setSystemTime(NOW.getTime() + minutes * MINUTE)

beforeEach(() => jest.useFakeTimers({ now: NOW }))
afterEach(() => jest.useRealTimers())

describe('CustomerInboxPushService.run', () => {
  it('مرة واحدة لكل أجهزة صاحبه، بالحقول التي يعرضها sw.js وحدها', async () => {
    const n = row()
    const { service, send, customerPushSubscription } = setup(
      [n],
      [phone('c1', 'a'), phone('c1', 'b'), phone('c2')],
    )
    await service.run()
    later(5)
    await service.run()
    expect(send).toHaveBeenCalledTimes(1)
    const [targets, payload, ttl] = send.mock.calls[0]
    expect(targets).toEqual(
      ['a', 'b'].map((x) => ({
        endpoint: `https://fcm.googleapis.com/${x}`,
        p256dh: 'p',
        auth: 'a',
      })),
    )
    expect(Object.keys(payload).sort()).toEqual(['body', 'tag', 'title', 'url'])
    expect(ttl).toBe(3600)
    expect(n).toMatchObject({ attempts: 1, pushedAt: NOW })
    const { session } = customerPushSubscription.findMany.mock.calls[0][0].where
    expect(session.registration.status).toBe('APPROVED')
    expect(session.lastSeenAt.gte).toBeInstanceOf(Date)
  })

  it('نسختان متزامنتان: كل إشعار مرة واحدة، والدفعات تغطي الكل', async () => {
    const table = Array.from({ length: BATCH_SIZE * 2 + 5 }, (_, i) =>
      row({ customerId: `c${i}`, tag: `t${i}` }),
    )
    const { make, send } = setup(
      table,
      table.map((n) => phone(n.customerId)),
    )
    await Promise.all([make().run(), make().run(), make().run()])
    expect(send.mock.calls.map(([, p]) => p.tag).sort()).toEqual(table.map((n) => n.tag).sort())
    expect(table.every((n) => n.pushedAt && n.attempts === 1)).toBe(true)
  })

  it('التذكير وتغيّر الموعد قبل الإعلان، ولو سبقهما', async () => {
    const table = Array.from({ length: BATCH_SIZE }, (_, i) => row({ customerId: `c${i}` }))
    const urgent = [
      row({ type: 'BOOKING_CHANGED', tag: 'changed' }),
      row({ type: 'BOOKING_REMINDER', tag: 'reminder' }),
    ]
    const { service, send } = setup(
      [...table, ...urgent],
      table.map((n) => phone(n.customerId)),
    )
    await service.run()
    const tags = send.mock.calls.map(([, p]) => p.tag)
    expect(tags).toHaveLength(BATCH_SIZE + 2)
    expect(tags.indexOf('reminder')).toBeLessThan(BATCH_SIZE)
    expect(tags.indexOf('changed')).toBeLessThan(BATCH_SIZE)
  })

  it('بلا جهاز: ينتهي أمر الهاتف فوراً ولا يُفحص كل دقيقة', async () => {
    const n = row()
    const { service, send, customerPushSubscription } = setup([n], [])
    await service.run()
    await service.run()
    expect(send).not.toHaveBeenCalled()
    expect(customerPushSubscription.findMany).toHaveBeenCalledTimes(1)
    expect(n.pushedAt).toEqual(NOW)
  })

  it('الفشل يُعاد بعد دقيقتين لا قبلها، ولا يتجاوز 3 محاولات', async () => {
    const n = row()
    const { service, send } = setup([n])
    send.mockResolvedValue(FAILED)
    for (let minute = 0; minute <= 29; minute++) {
      later(minute)
      await service.run()
      if (minute === 2) expect(send).toHaveBeenCalledTimes(1)
      if (minute === 3) expect(send).toHaveBeenCalledTimes(2)
    }
    expect(send).toHaveBeenCalledTimes(3)
    expect(n.pushedAt).toBeNull()
  })

  it('وصوله لجهاز واحد يكفي، وسقوط أجهزته كلها ينهيه', async () => {
    for (const summary of [
      { sent: 1, removed: 0, failed: 1 },
      { sent: 0, removed: 2, failed: 0 },
    ]) {
      const n = row()
      const { service, send } = setup([n], [phone('c1', 'a'), phone('c1', 'b')])
      send.mockResolvedValue(summary)
      await service.run()
      expect(n.pushedAt).toEqual(NOW)
    }
  })

  it('لا يُرسَل ما انتهت صلاحيته، ولا ما مضى عليه أكثر من يوم', async () => {
    const day = 24 * 60 * MINUTE
    const { service, send } = setup([
      row({ expiresAt: NOW }),
      row({
        createdAt: new Date(NOW.getTime() - day - 1),
        expiresAt: new Date(NOW.getTime() + day),
      }),
    ])
    await service.run()
    expect(send).not.toHaveBeenCalled()
  })

  it('إشعار يُحفظ أثناء دورة جارية يُرسَل بعدها مباشرة', async () => {
    const table = [row({ tag: 'first' })]
    const { service, send } = setup(table)
    send.mockImplementationOnce(async () => {
      table.push(row({ tag: 'second' }))
      void service.run()
      return { sent: 1, removed: 0, failed: 0 }
    })
    await service.run()
    expect(send.mock.calls.map(([, p]) => p.tag)).toEqual(['first', 'second'])
  })

  it('بلا مفاتيح لا استعلام، وفشل القاعدة لا يرمي ويعمل بعده', async () => {
    const off = setup([row()], undefined, false)
    await off.service.run()
    expect(off.customerNotification.findMany).not.toHaveBeenCalled()

    const { service, send, customerNotification } = setup([row()])
    customerNotification.findMany.mockRejectedValueOnce(new Error('db'))
    await expect(service.run()).resolves.toBeUndefined()
    await service.run()
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('الإيقاف والمؤقّتات', () => {
  it('الإيقاف ينتظر الدفعة الجارية حتى تُعلَّم، ولا يبدأ أخرى', async () => {
    const table = Array.from({ length: BATCH_SIZE + 1 }, (_, i) => row({ customerId: `c${i}` }))
    const { service, send } = setup(
      table,
      table.map((n) => phone(n.customerId)),
    )
    send.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      return { sent: 1, removed: 0, failed: 0 }
    })
    void service.run()
    await jest.advanceTimersByTimeAsync(1_000)
    const stopped = jest.fn()
    void service.onModuleDestroy().then(stopped)
    await jest.advanceTimersByTimeAsync(1_000)
    expect(stopped).not.toHaveBeenCalled()
    await jest.advanceTimersByTimeAsync(5_000)
    expect(stopped).toHaveBeenCalled()
    expect(table.filter((n) => n.pushedAt)).toHaveLength(BATCH_SIZE)
    await service.run()
    expect(send).toHaveBeenCalledTimes(BATCH_SIZE)
  })

  it('يبدأ بعد الإقلاع بقليل ويحذف القديم، ولا يعمل في الاختبارات', async () => {
    const { make, send, customerNotification } = setup([row()])
    make(true).onApplicationBootstrap()
    await jest.advanceTimersByTimeAsync(BOOT_DELAY_MS * 2)
    expect(send).not.toHaveBeenCalled()

    const service = make()
    service.onApplicationBootstrap()
    await jest.advanceTimersByTimeAsync(BOOT_DELAY_MS)
    expect(send).toHaveBeenCalledTimes(1)
    const [[{ where }]] = customerNotification.deleteMany.mock.calls
    const days = (Date.now() - where.createdAt.lt.getTime()) / (24 * 60 * MINUTE)
    expect(days).toBe(90)
    await service.onModuleDestroy()
    await jest.advanceTimersByTimeAsync(10 * MINUTE)
    expect(send).toHaveBeenCalledTimes(1)
  })
})
