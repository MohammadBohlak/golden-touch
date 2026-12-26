import { Injectable } from '@nestjs/common'
import { Prisma, StaffEventType } from '@prisma/client'
import type { AuthUser } from '../../common/types/auth-user'
import { PrismaService } from '../../prisma/prisma.service'
import { bookingInclude } from '../bookings/booking.mapper'
import { BookingView, capsOf, historyCutoff, toBookingView } from '../bookings/booking.visibility'
import { SettingsService } from '../settings/settings.service'

export const NEW_EVENTS_LIMIT = 20

export interface StaffEventView {
  id: string
  type: StaffEventType
  createdAt: Date
  booking: BookingView
}

/** أحداث تهمّ الطاقم: تسجيلها، وما لم يره كل موظف منها — docs/CUSTOMER_BOOKING_PLAN.md §4 */
@Injectable()
export class StaffEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * داخل معاملة الحجز نفسها: يُحفظان معاً أو لا يُحفظ شيء.
   * وبعد نجاح المعاملة: `void staffEventPush.run()`.
   */
  async record(
    tx: Prisma.TransactionClient,
    type: StaffEventType,
    bookingId: string,
  ): Promise<void> {
    await tx.staffEvent.create({ data: { type, bookingId } })
  }

  /** الأقدم أولاً: ما زاد عن الحد يظهر بعد تعليم المعروض، ولا يُعلَّم شيء لم يُعرض */
  async findNew(actor: AuthUser): Promise<{ items: StaffEventView[]; total: number }> {
    const [{ timezone }, user] = await Promise.all([
      this.settings.get(),
      this.prisma.user.findUniqueOrThrow({
        where: { id: actor.id },
        select: { eventsSeenAt: true, createdAt: true },
      }),
    ])
    const caps = capsOf(actor)
    const where: Prisma.StaffEventWhereInput = {
      // حساب جديد لا تعنيه أحداث ما قبله
      createdAt: { gt: user.eventsSeenAt ?? user.createdAt },
      ...(caps.history
        ? {}
        : { booking: { startAt: { gte: historyCutoff(new Date(), timezone) } } }),
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.staffEvent.findMany({
        where,
        select: { id: true, type: true, createdAt: true, booking: { include: bookingInclude } },
        orderBy: { createdAt: 'asc' },
        take: NEW_EVENTS_LIMIT,
      }),
      this.prisma.staffEvent.count({ where }),
    ])
    return { items: rows.map((r) => ({ ...r, booking: toBookingView(r.booking, caps) })), total }
  }

  /** لا يرجع إلى الوراء (جهازان للموظف نفسه)، ولا يتقدّم على الآن فيخفي ما لم يحدث بعد */
  async markSeen(userId: string, upTo: Date): Promise<{ success: true }> {
    const now = new Date()
    const eventsSeenAt = upTo < now ? upTo : now
    await this.prisma.user.updateMany({
      where: { id: userId, OR: [{ eventsSeenAt: null }, { eventsSeenAt: { lt: eventsSeenAt } }] },
      data: { eventsSeenAt },
    })
    return { success: true }
  }
}
