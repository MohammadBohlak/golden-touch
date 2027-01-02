import { Injectable, NotFoundException } from '@nestjs/common'
import type { CustomerNotificationType, Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import {
  encodeCursor,
  type InboxCursor,
  type NotificationContent,
  type NotificationDraft,
} from './inbox.calc'

export const PAGE_SIZE = 20

/** حقول الرد مختارة صراحةً: حال الإرسال والوسم داخليان */
const viewSelect = {
  id: true,
  type: true,
  title: true,
  body: true,
  url: true,
  createdAt: true,
  readAt: true,
} satisfies Prisma.CustomerNotificationSelect

export interface PortalNotification {
  id: string
  type: CustomerNotificationType
  title: string
  body: string
  url: string
  createdAt: Date
  read: boolean
}

/** ما وصل كل زبون، وما قرأه منه. الزبون من جلسته دائماً */
@Injectable()
export class CustomerInboxService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * تغيّر موعد. يُحفظ لصاحب حساب مقبول وحده: من لا حساب له لا جرس له ولا جهاز.
   * ويُسقط ما لم يصل هاتفه بعد عن الموعد نفسه، فلا تصل «نُقل» المُعادة بعد «أُلغي».
   * له وحده: صاحب الموعد السابق لم يعلم بعد أنه لم يعد له.
   */
  async addBookingChange(customerId: string, content: NotificationContent): Promise<void> {
    const account = await this.prisma.customerRegistration.findFirst({
      where: { customerId, status: 'APPROVED' },
      select: { id: true },
    })
    if (!account) return
    const { title, body, url, tag, expiresAt } = content
    await this.prisma.$transaction([
      this.prisma.customerNotification.updateMany({
        where: { customerId, tag, pushedAt: null },
        data: { pushedAt: new Date() },
      }),
      this.prisma.customerNotification.create({
        data: { type: 'BOOKING_CHANGED', customerId, title, body, url, tag, expiresAt },
      }),
    ])
  }

  /** دفعة واحدة، وما سبق حفظه بمفتاحه يُتخطّى. يعيد عدد الجديد */
  async addAll(
    drafts: NotificationDraft[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    if (!drafts.length) return 0
    const { count } = await db.customerNotification.createMany({
      data: drafts,
      skipDuplicates: true,
    })
    return count
  }

  /** لم يعد لإرساله للهاتف معنى. ويبقى في الجرس */
  async dropPush(tag: string): Promise<void> {
    await this.prisma.customerNotification.updateMany({
      where: { tag, pushedAt: null },
      data: { pushedAt: new Date() },
    })
  }

  /** الأحدث أولاً. `next` تُمرَّر كما هي لجلب ما قبلها، وnull = لا أقدم */
  async list(
    customerId: string,
    before: InboxCursor | null,
  ): Promise<{ items: PortalNotification[]; unread: number; next: string | null }> {
    const [rows, unread] = await Promise.all([
      this.prisma.customerNotification.findMany({
        where: {
          customerId,
          ...(before && {
            OR: [
              { createdAt: { lt: before.createdAt } },
              { createdAt: before.createdAt, id: { lt: before.id } },
            ],
          }),
        },
        select: viewSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: PAGE_SIZE + 1,
      }),
      this.unread(customerId),
    ])
    const page = rows.slice(0, PAGE_SIZE)
    return {
      items: page.map(({ readAt, ...row }) => ({ ...row, read: readAt !== null })),
      unread,
      next: rows.length > PAGE_SIZE ? encodeCursor(page[PAGE_SIZE - 1]) : null,
    }
  }

  unread(customerId: string): Promise<number> {
    return this.prisma.customerNotification.count({ where: { customerId, readAt: null } })
  }

  /** المقروء يبقى بوقت قراءته الأول. وإشعار زبون آخر كأنه غير موجود */
  async markRead(customerId: string, id: string): Promise<{ unread: number }> {
    const { count } = await this.prisma.customerNotification.updateMany({
      where: { id, customerId, readAt: null },
      data: { readAt: new Date() },
    })
    if (!count) {
      const own = await this.prisma.customerNotification.findFirst({
        where: { id, customerId },
        select: { id: true },
      })
      if (!own) throw new NotFoundException('الإشعار غير موجود')
    }
    return { unread: await this.unread(customerId) }
  }

  /** حتى آخر ما عُرض: ما وصل بعده لم يره صاحبه فيبقى غير مقروء */
  async markAllRead(customerId: string, upTo: Date): Promise<{ unread: number }> {
    await this.prisma.customerNotification.updateMany({
      where: { customerId, readAt: null, createdAt: { lte: upTo } },
      data: { readAt: new Date() },
    })
    return { unread: await this.unread(customerId) }
  }
}
