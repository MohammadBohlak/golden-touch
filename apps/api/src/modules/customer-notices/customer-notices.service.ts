import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import { bookingTag, type NotificationContent } from '../customer-inbox/inbox.calc'
import { CustomerInboxPushService } from '../customer-inbox/customer-inbox-push.service'
import { CustomerInboxService } from '../customer-inbox/customer-inbox.service'
import { SettingsService } from '../settings/settings.service'
import { bookingNotice, BookingState, seriesNotice, SeriesState } from './booking.notice'

/** أطول من مهلة زر «تراجع» في شاشة الطاقم (4 ثوانٍ): ما تُراجع عنه لا يصل الزبون */
export const SETTLE_MS = 10_000

const bookingSelect = {
  id: true,
  customerId: true,
  serviceName: true,
  startAt: true,
  status: true,
} as const

type Change = { booking: BookingState } | { series: SeriesState }

/**
 * إشعار الزبون بما فعله الصالون بمواعيده. يُستدعى **بعد** حفظ التغيير بحال الموعد **قبله**، ثم ينتظر
 * SETTLE_MS بعد آخر تغيير ويرسل الأثر الصافي وحده: إلغاء تُراجع عنه لا إشعار له، ونقل مرتين إشعار واحد.
 *
 * بعد الانتظار يُحفظ في الجرس ثم يُرسَل للهاتف (modules/customer-inbox).
 *
 * الانتظار في الذاكرة: الإيقاف العادي للخادم (نشر جديد) يحفظه فوراً وترسله النسخة التالية، والتوقف
 * المفاجئ خلاله يضيّع الإشعار ولا يضيّع الموعد، فصفحة الزبون تعرض الحال دائماً. لا شيء هنا يرمي أو
 * يؤخّر فعل الطاقم.
 */
@Injectable()
export class CustomerNoticesService implements OnModuleDestroy {
  private readonly logger = new Logger(CustomerNoticesService.name)
  private readonly pending = new Map<string, { change: Change; timer: NodeJS.Timeout }>()

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly inbox: CustomerInboxService,
    private readonly inboxPush: CustomerInboxPushService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.flush()
  }

  bookingChanged({ id, customerId, serviceName, startAt, status }: BookingState): void {
    // حقول مختارة: الصف الممرَّر يحمل السعر والملاحظات واسم الزبون
    this.schedule(id, { booking: { id, customerId, serviceName, startAt, status } })
  }

  /** الزبون ألغى موعده بنفسه: لا إشعار عن فعله، ولو سبقه تغيير من الطاقم بثوانٍ */
  forget(bookingId: string): void {
    clearTimeout(this.pending.get(bookingId)?.timer)
    this.pending.delete(bookingId)
    // ما حُفظ ولم يصل هاتفه بعد: يبقى في الجرس ولا يُعاد إرساله
    this.inbox.dropPush(bookingTag(bookingId)).catch((error) => this.warn(error))
  }

  /** مواعيد السلسلة قبل تعديلها؛ تُمرَّر إلى `seriesChanged` بعد نجاحه */
  async seriesBefore(id: string): Promise<SeriesState | null> {
    try {
      const rows = await this.prisma.booking.findMany({
        where: { recurringId: id, status: 'ACTIVE', startAt: { gt: new Date() } },
        select: { customerId: true, startAt: true },
      })
      if (!rows.length) return null
      return { id, customerId: rows[0].customerId, times: rows.map((r) => r.startAt) }
    } catch (error) {
      this.warn(error)
      return null
    }
  }

  seriesChanged(before: SeriesState | null): void {
    if (before) this.schedule(before.id, { series: before })
  }

  /** يحفظ كل ما ينتظر الآن، بلا إرسال: إيقاف الخادم في منتصف الإرسال قد يوصله مرتين */
  async flush(): Promise<void> {
    await Promise.all([...this.pending.keys()].map((key) => this.settle(key)))
  }

  /** تغيير ثانٍ خلال الانتظار يمدّده ويُبقي الحال **الأول**، فالمقارنة بآخر ما يعرفه الزبون */
  private schedule(key: string, change: Change): void {
    const waiting = this.pending.get(key)
    clearTimeout(waiting?.timer)
    const timer = setTimeout(
      () => void this.settle(key).then(() => this.inboxPush.run()),
      SETTLE_MS,
    )
    timer.unref()
    this.pending.set(key, { change: waiting?.change ?? change, timer })
  }

  private async settle(key: string): Promise<void> {
    const entry = this.pending.get(key)
    if (!entry) return
    clearTimeout(entry.timer)
    this.pending.delete(key)
    try {
      const { change } = entry
      if ('booking' in change) {
        await this.save(change.booking.customerId, await this.ofBooking(change.booking))
      } else {
        await this.save(change.series.customerId, await this.ofSeries(change.series))
      }
    } catch (error) {
      this.warn(error)
    }
  }

  private async ofBooking(before: BookingState): Promise<NotificationContent | null> {
    const [after, { timezone }] = await Promise.all([
      this.prisma.booking.findUnique({ where: { id: before.id }, select: bookingSelect }),
      this.settings.get(),
    ])
    return bookingNotice(before, after, new Date(), timezone)
  }

  private async ofSeries(before: SeriesState): Promise<NotificationContent | null> {
    const rows = await this.prisma.booking.findMany({
      where: {
        recurringId: before.id,
        customerId: before.customerId,
        status: { not: 'CANCELLED' },
      },
      select: { startAt: true },
    })
    return seriesNotice(
      before,
      rows.map((r) => r.startAt),
      new Date(),
    )
  }

  private async save(customerId: string, notice: NotificationContent | null): Promise<void> {
    if (notice) await this.inbox.addBookingChange(customerId, notice)
  }

  private warn(error: unknown): void {
    this.logger.warn(`Customer notice failed: ${error instanceof Error ? error.message : error}`)
  }
}
