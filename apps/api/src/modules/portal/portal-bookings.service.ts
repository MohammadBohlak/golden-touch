import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import type { Prisma, Service, ShopSettings } from '@prisma/client'
import { isBookingOverlapError } from '../../common/filters/all-exceptions.filter'
import { PrismaService } from '../../prisma/prisma.service'
import { bookingSnapshot, findBusy } from '../bookings/booking.mapper'
import { shopWindow } from '../bookings/schedule'
import { CustomerNoticesService } from '../customer-notices/customer-notices.service'
import { SettingsService } from '../settings/settings.service'
import { StaffEventPushService } from '../staff-events/staff-event-push.service'
import { StaffEventsService } from '../staff-events/staff-events.service'
import type { ApprovedSession } from './approved-customer.decorator'
import {
  atBookingLimit,
  atDailyLimit,
  BOOKING_POLICY,
  bookingDates,
  bookingDays,
  BookingTimesInput,
  canCancel,
  DAILY_WINDOW_MS,
  isBookable,
} from './booking.policy'
import type { CreatePortalBookingDto } from './dto/portal-booking.dto'

type BlockCode = 'BOOKING_DISABLED' | 'BOOKING_LIMIT' | 'DAILY_LIMIT'

/** النص نفسه في الخطأ وفي `blocked` فلا يختلف ما يراه الزبون قبل المحاولة وبعدها */
const BLOCKED: Record<BlockCode, string> = {
  BOOKING_DISABLED: 'الحجز عبر الموقع متوقف حالياً، تواصل مع الصالون',
  BOOKING_LIMIT: 'لديك موعدان قادمان، وهو الحد الأقصى',
  DAILY_LIMIT: 'بلغت الحد الأقصى للحجوزات خلال 24 ساعة، حاول لاحقاً أو تواصل مع الصالون',
}
const CANCEL_REASON = 'ألغاه الزبون'

const conflict = (code: string, message: string) => new ConflictException({ code, message })
const slotTaken = () => conflict('SLOT_TAKEN', 'هذا الوقت لم يعد متاحاً، اختر وقتاً آخر')

const bookingSelect = {
  id: true,
  serviceId: true,
  serviceName: true,
  startAt: true,
  endAt: true,
  durationMinutes: true,
  status: true,
  source: true,
  createdAt: true,
  clientRequestId: true,
} satisfies Prisma.BookingSelect

type OwnBooking = Prisma.BookingGetPayload<{ select: typeof bookingSelect }>

export interface PortalBooking {
  id: string
  serviceName: string
  startAt: Date
  endAt: Date
  durationMinutes: number
  status: OwnBooking['status']
  canCancel: boolean
}

/** حقول مختارة صراحةً: بلا سعر ولا سبب إلغاء ولا ملاحظات (قد يكتب الطاقم فيها شيئاً داخلياً) */
const toPortalBooking = (b: OwnBooking, now: Date): PortalBooking => ({
  id: b.id,
  serviceName: b.serviceName,
  startAt: b.startAt,
  endAt: b.endAt,
  durationMinutes: b.durationMinutes,
  status: b.status,
  canCancel: canCancel(b, now, BOOKING_POLICY),
})

/**
 * حجز الزبون لنفسه — docs/CUSTOMER_BOOKING_PLAN.md §4. الزبون من الجلسة دائماً، والسعر والمدة من
 * الخدمة، والوقت مما تعرضه `availability` بالضبط.
 */
@Injectable()
export class PortalBookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly events: StaffEventsService,
    private readonly eventPush: StaffEventPushService,
    private readonly notices: CustomerNoticesService,
  ) {}

  async services() {
    return this.prisma.service.findMany({
      where: { archivedAt: null, isActive: true },
      select: { id: true, name: true, durationMinutes: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    })
  }

  /** كل الأيام المسموحة في رد واحد. لا يحوي شيئاً عن حجوزات الآخرين */
  async availability(serviceId: string) {
    const settings = await this.openSettings()
    const service = await this.bookableService(serviceId)
    const input = await this.timesInput(this.prisma, settings, service, new Date())
    return {
      timezone: settings.timezone,
      durationMinutes: service.durationMinutes,
      cancelLeadMinutes: BOOKING_POLICY.cancelLeadMinutes,
      days: bookingDays(input),
    }
  }

  /** مواعيده القادمة، ومنها ما سجّله الصالون. يعمل والحجز متوقف */
  async list({ customerId }: ApprovedSession) {
    const now = new Date()
    const [settings, upcoming, own, last] = await Promise.all([
      this.settings.get(),
      this.prisma.booking.findMany({
        where: { customerId, status: 'ACTIVE', endAt: { gt: now } },
        select: bookingSelect,
        orderBy: { startAt: 'asc' },
        take: 50,
      }),
      this.ownRecent(this.prisma, customerId, now),
      this.prisma.booking.findFirst({
        where: { customerId, status: { not: 'CANCELLED' } },
        select: { serviceId: true },
        orderBy: { createdAt: 'desc' },
      }),
    ])
    const code = settings.customerBookingEnabled ? this.limitOf(own, now) : 'BOOKING_DISABLED'
    return {
      timezone: settings.timezone,
      items: upcoming.map((b) => toPortalBooking(b, now)),
      lastServiceId: last?.serviceId ?? null,
      ...(code ? { blocked: { code, message: BLOCKED[code] } } : {}),
    }
  }

  async create({ customerId }: ApprovedSession, dto: CreatePortalBookingDto) {
    const settings = await this.settings.get()
    const startAt = new Date(dto.startAt)
    const { booking, created } = await this.guardOverlap(() =>
      this.prisma.$transaction(async (tx) => {
        await this.lockCustomer(tx, customerId)
        const now = new Date()
        const own = await this.ownRecent(tx, customerId, now, dto.requestId)
        // ضغطة مزدوجة أو إعادة إرسال بعد انقطاع: الحجز نفسه، ولو أُغلق الحجز بعده
        const existing = own.find((b) => b.clientRequestId === dto.requestId)
        if (existing) return { booking: existing, created: false }

        this.assertOpen(settings)
        const limit = this.limitOf(own, now)
        if (limit) throw conflict(limit, BLOCKED[limit])
        const service = await this.bookableService(dto.serviceId, tx)
        const input = await this.timesInput(tx, settings, service, now)
        if (!isBookable(startAt, input)) throw slotTaken()

        const booking = await tx.booking.create({
          data: {
            ...bookingSnapshot(service, startAt),
            customerId,
            notes: dto.notes || null,
            source: 'CUSTOMER',
            clientRequestId: dto.requestId,
          },
          select: bookingSelect,
        })
        await this.events.record(tx, 'CUSTOMER_BOOKING_CREATED', booking.id)
        return { booking, created: true }
      }),
    )
    if (created) void this.eventPush.run() // بلا انتظار، ولا يرمي
    return toPortalBooking(booking, new Date())
  }

  /** يعمل والحجز متوقف. إلغاء الملغي يعيد حالته بلا حدث ثانٍ (ضغطة مزدوجة) */
  async cancel({ customerId }: ApprovedSession, id: string) {
    const { booking, changed } = await this.prisma.$transaction(async (tx) => {
      await this.lockCustomer(tx, customerId) // الضغطة الثانية ترى الموعد ملغى، لا خطأ
      const now = new Date()
      // موعد غيره «غير موجود»، فلا يُكشف وجوده
      const booking = await tx.booking.findFirst({
        where: { id, customerId },
        select: bookingSelect,
      })
      if (!booking) throw new NotFoundException('الموعد غير موجود')
      if (booking.status === 'CANCELLED') return { booking, changed: false }
      if (!canCancel(booking, now, BOOKING_POLICY)) {
        throw booking.source === 'CUSTOMER'
          ? conflict('CANCEL_TOO_LATE', 'انتهت مهلة الإلغاء، تواصل مع الصالون')
          : conflict('NOT_CANCELLABLE', 'هذا الموعد سجّله الصالون، تواصل معه لإلغائه')
      }
      // الشرط يحمي من تعديل الطاقم بين القراءة والكتابة (نقل الموعد أو إكماله)
      const { count } = await tx.booking.updateMany({
        where: { id, customerId, status: 'ACTIVE', startAt: booking.startAt },
        data: { status: 'CANCELLED', cancelledAt: now, cancelReason: CANCEL_REASON },
      })
      if (!count) throw conflict('BOOKING_CHANGED', 'تغيّر الموعد للتو، حدّث الصفحة')
      await this.events.record(tx, 'CUSTOMER_BOOKING_CANCELLED', id)
      return { booking: { ...booking, status: 'CANCELLED' as const }, changed: true }
    })
    if (changed) {
      this.notices.forget(id)
      void this.eventPush.run()
    }
    return toPortalBooking(booking, new Date())
  }

  // ───────────────────────── مساعدات ─────────────────────────

  /**
   * طلبات الزبون الواحد تتتابع فلا يتجاوز طلبان متزامنان الحد. `NO KEY` كي لا ينتظره الطاقم حين
   * يسجّل موعداً للزبون نفسه (المفتاح الأجنبي يأخذ KEY SHARE).
   */
  private async lockCustomer(tx: Prisma.TransactionClient, customerId: string): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM "customers" WHERE "id" = ${customerId}::uuid FOR NO KEY UPDATE`
  }

  /** ما يلزم للحدّين ولمنع التكرار في استعلام واحد: حجوزاته بنفسه القادمة أو المنشأة حديثاً */
  private ownRecent(
    db: Prisma.TransactionClient,
    customerId: string,
    now: Date,
    requestId?: string,
  ): Promise<OwnBooking[]> {
    return db.booking.findMany({
      where: {
        customerId,
        source: 'CUSTOMER',
        OR: [
          { status: 'ACTIVE', startAt: { gt: now } },
          { createdAt: { gt: new Date(now.getTime() - DAILY_WINDOW_MS) } },
          ...(requestId ? [{ clientRequestId: requestId }] : []),
        ],
      },
      select: bookingSelect,
    })
  }

  private limitOf(own: OwnBooking[], now: Date): BlockCode | null {
    if (atBookingLimit(own, now, BOOKING_POLICY)) return 'BOOKING_LIMIT'
    return atDailyLimit(own, now, BOOKING_POLICY) ? 'DAILY_LIMIT' : null
  }

  private async bookableService(
    id: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Service> {
    const service = await db.service.findFirst({ where: { id, archivedAt: null, isActive: true } })
    if (!service) throw new NotFoundException('هذه الخدمة لم تعد متاحة')
    return service
  }

  private async timesInput(
    db: Prisma.TransactionClient,
    settings: ShopSettings,
    service: Service,
    now: Date,
  ): Promise<BookingTimesInput> {
    const dates = bookingDates(now, settings, BOOKING_POLICY)
    return {
      hours: settings,
      stepMinutes: settings.slotMinutes,
      durationMinutes: service.durationMinutes,
      busy: await findBusy(db, {
        start: shopWindow(dates[0], settings).start,
        end: shopWindow(dates[dates.length - 1], settings).end,
      }),
      now,
      policy: BOOKING_POLICY,
    }
  }

  private assertOpen(settings: ShopSettings): void {
    if (settings.customerBookingEnabled) return
    const code = 'BOOKING_DISABLED'
    throw new ServiceUnavailableException({ code, message: BLOCKED[code] })
  }

  private async openSettings(): Promise<ShopSettings> {
    const settings = await this.settings.get()
    this.assertOpen(settings)
    return settings
  }

  /** قيد القاعدة يحسم حجزين متزامنين للوقت نفسه من زبونين أو من زبون والطاقم */
  private async guardOverlap<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run()
    } catch (error) {
      throw isBookingOverlapError(error) ? slotTaken() : error
    }
  }
}
