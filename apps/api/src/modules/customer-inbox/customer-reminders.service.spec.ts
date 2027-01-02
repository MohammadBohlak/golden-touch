/* eslint-disable @typescript-eslint/no-explicit-any */
import type { AppConfig } from '../../config/app-config'
import type { PrismaService } from '../../prisma/prisma.service'
import type { SettingsService } from '../settings/settings.service'
import type { CustomerInboxPushService } from './customer-inbox-push.service'
import type { CustomerInboxService } from './customer-inbox.service'
import { CustomerRemindersService, SETTLE_MS } from './customer-reminders.service'
import { bookingTag } from './inbox.calc'

const NOW = new Date('2027-01-02T09:00:00Z')
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)
const booking = (over: Record<string, any> = {}): any => ({
  id: 'b1',
  customerId: 'c1',
  serviceName: 'قص شعر',
  startAt: at(25),
  createdAt: at(-600),
  ...over,
})

function setup(bookings: any[], minutes = 30, changes: any[] = []) {
  const saved = new Map<string, any>()
  const findMany = jest.fn(async (_args: any) => bookings)
  const groupBy = jest.fn(async (_args: any) => changes)
  const addAll = jest.fn(async (drafts: any[]) => {
    const fresh = drafts.filter((d) => !saved.has(d.dedupeKey))
    fresh.forEach((d) => saved.set(d.dedupeKey, d))
    return fresh.length
  })
  const push = jest.fn().mockResolvedValue(undefined)
  const make = (isTest = true) =>
    new CustomerRemindersService(
      { isTest } as AppConfig,
      { booking: { findMany }, customerNotification: { groupBy } } as unknown as PrismaService,
      {
        get: async () => ({ customerReminderMinutes: minutes, timezone: 'Asia/Damascus' }),
      } as unknown as SettingsService,
      { addAll } as unknown as CustomerInboxService,
      { run: push } as unknown as CustomerInboxPushService,
    )
  return { service: make(), make, saved, findMany, groupBy, addAll, push }
}

describe('CustomerRemindersService', () => {
  it('القائم داخل النافذة ولصاحب حساب مقبول، ولم يتغيّر للتو', async () => {
    const { service, saved, findMany, push } = setup([booking()])
    await service.run(NOW)
    expect(findMany.mock.calls[0][0].where).toEqual({
      status: 'ACTIVE',
      startAt: { gt: at(1), lte: at(30) },
      updatedAt: { lt: new Date(NOW.getTime() - SETTLE_MS) },
      customer: { registrations: { some: { status: 'APPROVED' } } },
    })
    expect([...saved.values()]).toEqual([
      expect.objectContaining({ type: 'BOOKING_REMINDER', customerId: 'c1', url: '/book' }),
    ])
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('مرة واحدة لكل وقت: الدورة التالية لا تكرّره، والمنقول يُذكَّر بوقته الجديد', async () => {
    const row = booking()
    const { service, saved, push } = setup([row])
    await service.run(NOW)
    await service.run(at(1))
    expect(saved.size).toBe(1)
    expect(push).toHaveBeenCalledTimes(1)
    row.startAt = at(28)
    await service.run(at(2))
    expect(saved.size).toBe(2)
  })

  it('لا تذكير لما حُجز داخل النافذة، ولا لمن وصله خلالها إشعار بنقله', async () => {
    const change = (customerId: string, minutes: number) => ({
      customerId,
      tag: bookingTag('b1'),
      _max: { createdAt: at(minutes) },
    })
    for (const [row, changes, count] of [
      [booking({ createdAt: at(-4) }), [], 0],
      [booking(), [change('c1', -2)], 0],
      [booking(), [change('c1', -60)], 1],
      // الحجز نُقل إلى زبون آخر: إشعار السابق لا يعني الجديد
      [booking(), [change('c0', -2)], 1],
    ] as const) {
      const { service, saved } = setup([row], 30, [...changes])
      await service.run(NOW)
      expect(saved.size).toBe(count)
    }
  })

  it('أوقفه المدير: لا استعلام ولا إرسال', async () => {
    const { service, findMany, push } = setup([booking()], 0)
    await service.run(NOW)
    expect(findMany).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('لا يرمي عند عطل القاعدة، والدورة التالية تعمل', async () => {
    const { service, findMany, saved } = setup([booking()])
    findMany.mockRejectedValueOnce(new Error('انقطاع'))
    await expect(service.run(NOW)).resolves.toBeUndefined()
    await service.run(NOW)
    expect(saved.size).toBe(1)
  })

  it('لا حلقة في الاختبارات، وتتوقف عند إيقاف الخادم', async () => {
    jest.useFakeTimers({ now: NOW })
    try {
      const { make, findMany } = setup([])
      make(true).onApplicationBootstrap()
      await jest.advanceTimersByTimeAsync(200_000)
      expect(findMany).not.toHaveBeenCalled()
      const live = make(false)
      live.onApplicationBootstrap()
      await jest.advanceTimersByTimeAsync(130_000)
      expect(findMany).toHaveBeenCalledTimes(3)
      live.onModuleDestroy()
      await jest.advanceTimersByTimeAsync(200_000)
      expect(findMany).toHaveBeenCalledTimes(3)
    } finally {
      jest.useRealTimers()
    }
  })
})
