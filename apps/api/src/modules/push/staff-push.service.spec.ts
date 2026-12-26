import type { PrismaService } from '../../prisma/prisma.service'
import type { PushSenderService } from './push-sender.service'
import { StaffPushService } from './staff-push.service'

const PAYLOAD = { title: 'ع', body: 'ن', tag: 't' }

describe('StaffPushService', () => {
  it('بلا مفاتيح VAPID: لا استعلام ولا إرسال', async () => {
    const findMany = jest.fn()
    const send = jest.fn()
    await new StaffPushService(
      { pushSubscription: { findMany } } as unknown as PrismaService,
      { enabled: false, send } as unknown as PushSenderService,
    ).notify('registrations.review', PAYLOAD, 60)
    expect(findMany).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('لا يرمي عند فشل القاعدة أو الإرسال', async () => {
    const findMany = jest.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue([])
    const send = jest.fn().mockRejectedValue(new Error('push down'))
    const service = new StaffPushService(
      { pushSubscription: { findMany } } as unknown as PrismaService,
      { enabled: true, send } as unknown as PushSenderService,
    )
    await expect(service.notify('x', PAYLOAD, 60)).resolves.toBeUndefined()
    await expect(service.notify('x', PAYLOAD, 60)).resolves.toBeUndefined()
  })
})
