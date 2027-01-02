import type { PrismaService } from '../../prisma/prisma.service'
import { CustomerInboxService } from './customer-inbox.service'

const CONTENT = {
  title: 'تغيّر وقت موعدك',
  body: 'قص شعر · السبت، 2/1، 4:30 م',
  tag: 'my-booking-b1',
  url: '/book',
  expiresAt: new Date('2027-01-02T13:30:00Z'),
}

function setup(account: { id: string } | null) {
  const table = { updateMany: jest.fn(), create: jest.fn() }
  const prisma = {
    customerRegistration: { findFirst: jest.fn().mockResolvedValue(account) },
    customerNotification: table,
    $transaction: jest.fn().mockResolvedValue([]),
  }
  return { table, inbox: new CustomerInboxService(prisma as unknown as PrismaService) }
}

describe('CustomerInboxService.addBookingChange', () => {
  it('يُسقط ما لم يصل عن الموعد نفسه لهذا الزبون وحده: صاحبه السابق ينتظر خبر إلغائه', async () => {
    const { table, inbox } = setup({ id: 'r1' })
    await inbox.addBookingChange('c2', CONTENT)
    expect(table.updateMany.mock.calls[0][0].where).toEqual({
      customerId: 'c2',
      tag: 'my-booking-b1',
      pushedAt: null,
    })
    expect(table.create.mock.calls[0][0].data).toEqual({
      type: 'BOOKING_CHANGED',
      customerId: 'c2',
      ...CONTENT,
    })
  })

  it('بلا حساب مقبول لا يُحفظ شيء', async () => {
    const { table, inbox } = setup(null)
    await inbox.addBookingChange('c2', CONTENT)
    expect(table.updateMany).not.toHaveBeenCalled()
    expect(table.create).not.toHaveBeenCalled()
  })
})
