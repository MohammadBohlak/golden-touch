import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import {
  paginated,
  type PaginatedResponse,
  type PaginationQueryDto,
} from '../../common/dto/pagination-query.dto'
import { dayRangeUtc, toDateString } from '../../common/utils/time'
import { PrismaService } from '../../prisma/prisma.service'
import { CustomerInboxPushService } from '../customer-inbox/customer-inbox-push.service'
import { CustomerInboxService } from '../customer-inbox/customer-inbox.service'
import { announcementDrafts, DAILY_ANNOUNCEMENTS, RETENTION_MS } from '../customer-inbox/inbox.calc'
import { DAY_MS, SESSION_MAX_IDLE_DAYS } from '../portal/portal.session'
import { SettingsService } from '../settings/settings.service'
import type { CreateAnnouncementDto } from './dto/announcement.dto'

const viewSelect = {
  id: true,
  title: true,
  body: true,
  audience: true,
  recipients: true,
  withdrawnAt: true,
  createdAt: true,
  createdBy: { select: { name: true } },
  _count: { select: { notifications: { where: { readAt: { not: null } } } } },
} satisfies Prisma.AnnouncementSelect

type Row = Prisma.AnnouncementGetPayload<{ select: typeof viewSelect }>

export interface AnnouncementView {
  id: string
  title: string
  body: string
  audience: Row['audience']
  recipients: number
  /** كم زبوناً قرأه. null = حُذفت نسخه (سُحب أو مضى عليه 90 يوماً) فلا يُعرف */
  read: number | null
  withdrawnAt: Date | null
  createdAt: Date
  createdBy: string | null
}

export interface AnnouncementAudienceView {
  customers: { id: string; name: string; phone: string | null; push: boolean }[]
  remainingToday: number
  dailyLimit: number
}

/** إشعارات المدير للزبائن أصحاب الحسابات المقبولة. السجل أعداد فقط، بلا نص ولا أسماء */
@Injectable()
export class AnnouncementsService {
  private readonly logger = new Logger(AnnouncementsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly inbox: CustomerInboxService,
    private readonly inboxPush: CustomerInboxPushService,
  ) {}

  async findAll(query: PaginationQueryDto): Promise<PaginatedResponse<AnnouncementView>> {
    const [rows, total] = await Promise.all([
      this.prisma.announcement.findMany({
        select: viewSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.announcement.count(),
    ])
    return paginated(rows.map(toView), total, query)
  }

  /** من يمكن أن يصله إشعار، ومن منهم له جهاز يستقبله. ومنها الأعداد قبل الإرسال */
  async audience(): Promise<AnnouncementAudienceView> {
    const activeSince = new Date(Date.now() - SESSION_MAX_IDLE_DAYS * DAY_MS)
    const [customers, sentToday] = await Promise.all([
      this.prisma.customer.findMany({
        where: { registrations: { some: { status: 'APPROVED' } } },
        select: {
          id: true,
          name: true,
          phone: true,
          registrations: {
            where: {
              status: 'APPROVED',
              sessions: {
                some: { lastSeenAt: { gte: activeSince }, pushSubscriptions: { some: {} } },
              },
            },
            select: { id: true },
            take: 1,
          },
        },
        orderBy: { name: 'asc' },
      }),
      this.sentToday(this.prisma),
    ])
    return {
      customers: customers.map(({ registrations, ...customer }) => ({
        ...customer,
        push: registrations.length > 0,
      })),
      remainingToday: Math.max(0, DAILY_ANNOUNCEMENTS - sentToday),
      dailyLimit: DAILY_ANNOUNCEMENTS,
    }
  }

  /**
   * القفل يجعل الإرسالات تتابع: نقرتان معاً ترجعان الإشعار نفسه، ومديران معاً لا يتجاوزان حد اليوم.
   * والإشعار ونسخ الزبائن معاملة واحدة، ثم يُرسَل للهواتف.
   */
  async create(dto: CreateAnnouncementDto, userId: string): Promise<AnnouncementView> {
    // يضمن وجود صف الإعدادات الذي يُقفل
    await this.settings.get()
    const { requestId, title, body, audience } = dto
    const { row, isNew } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "shop_settings" WHERE "id" = 1 FOR NO KEY UPDATE`
      const sent = await tx.announcement.findUnique({ where: { requestId }, select: viewSelect })
      if (sent) return { row: sent, isNew: false }
      if ((await this.sentToday(tx)) >= DAILY_ANNOUNCEMENTS) {
        throw new ConflictException({
          code: 'DAILY_LIMIT',
          message: `أُرسل اليوم ${DAILY_ANNOUNCEMENTS} إشعارات، وهو الحد الأقصى. أرسله غداً`,
        })
      }
      const customers = await tx.customer.findMany({
        where: {
          registrations: { some: { status: 'APPROVED' } },
          ...(audience === 'SELECTED' && { id: { in: dto.customerIds } }),
        },
        select: { id: true },
      })
      if (!customers.length) {
        throw new BadRequestException({
          code: 'NO_RECIPIENTS',
          message: 'لا يوجد زبون بحساب مقبول يصله الإشعار',
        })
      }
      const created = await tx.announcement.create({
        data: {
          title,
          body,
          audience,
          requestId,
          recipients: customers.length,
          createdById: userId,
        },
        select: viewSelect,
      })
      await this.inbox.addAll(
        announcementDrafts(
          created,
          customers.map((customer) => customer.id),
        ),
        tx,
      )
      return { row: created, isNew: true }
    })
    if (isNew) {
      this.logger.log(`Announcement saved: recipients=${row.recipients}`)
      void this.inboxPush.run()
    }
    return toView(row)
  }

  /** يُحذف من الجرس عند الجميع، ولا يُرسَل لمن لم يصله بعد. وما ظهر على الهواتف لا يُسترد */
  async withdraw(id: string): Promise<AnnouncementView> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.announcement.updateMany({
        where: { id, withdrawnAt: null },
        data: { withdrawnAt: new Date() },
      })
      if (count) await tx.customerNotification.deleteMany({ where: { announcementId: id } })
      const row = await tx.announcement.findUnique({ where: { id }, select: viewSelect })
      if (!row) throw new NotFoundException('الإشعار غير موجود')
      return toView(row)
    })
  }

  /** المسحوب محسوب: ظهر على الهواتف. واليوم بتوقيت الصالون */
  private async sentToday(db: Prisma.TransactionClient): Promise<number> {
    const { timezone } = await this.settings.get()
    const { start } = dayRangeUtc(toDateString(new Date(), timezone), timezone)
    return db.announcement.count({ where: { createdAt: { gte: start } } })
  }
}

function toView({ _count, createdBy, ...row }: Row): AnnouncementView {
  const gone = row.withdrawnAt !== null || row.createdAt.getTime() < Date.now() - RETENTION_MS
  return {
    ...row,
    read: gone ? null : _count.notifications,
    createdBy: createdBy?.name ?? null,
  }
}
