import { Prisma, type Service } from '@prisma/client'
import { addMinutes } from '../../common/utils/time'
import type { BusyInterval, Interval } from './schedule'

export const bookingInclude = {
  customer: { select: { id: true, name: true, phone: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.BookingInclude

export type BookingWithRelations = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>

/** الحالات التي تحجز الوقت — الملغي يحرّر مكانه */
export const BLOCKING_STATUSES = ['ACTIVE', 'COMPLETED'] as const

/** شرط الحجوزات التي تتداخل مع مدة (نهايتها غير شاملة) */
export const blockingIn = (range: Interval, excludeId?: string): Prisma.BookingWhereInput => ({
  status: { in: [...BLOCKING_STATUSES] },
  startAt: { lt: range.end },
  endAt: { gt: range.start },
  ...(excludeId ? { id: { not: excludeId } } : {}),
})

export async function findBusy(
  db: Prisma.TransactionClient,
  range: Interval,
  excludeId?: string,
): Promise<BusyInterval[]> {
  const rows = await db.booking.findMany({
    where: blockingIn(range, excludeId),
    select: { id: true, startAt: true, endAt: true },
    orderBy: { startAt: 'asc' },
  })
  return rows.map((b) => ({ id: b.id, start: b.startAt, end: b.endAt }))
}

/** لقطة الخدمة والوقت في الحجز. السعر والمدة من الخدمة ما لم يحدّدهما الطاقم */
export function bookingSnapshot(
  service: Pick<Service, 'id' | 'name' | 'price' | 'durationMinutes'>,
  startAt: Date,
  custom: { price?: number; durationMinutes?: number } = {},
) {
  const durationMinutes = custom.durationMinutes ?? service.durationMinutes
  return {
    serviceId: service.id,
    serviceName: service.name,
    price: custom.price ?? service.price,
    durationMinutes,
    startAt,
    endAt: addMinutes(startAt, durationMinutes),
  }
}
