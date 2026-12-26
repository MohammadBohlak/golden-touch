import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../prisma/prisma.service'
import { shopDay } from '../bookings/schedule'
import { ttlSeconds } from '../push/push-alert.calc'
import { staffRecipients } from '../push/push-recipients'
import { PushSenderService, PushTarget, SendSummary } from '../push/push-sender.service'
import { SettingsService } from '../settings/settings.service'
import {
  CLAIM_MS,
  eventNotice,
  MAX_ATTEMPTS,
  PUSH_MAX_AGE_MS,
  RETENTION_MS,
} from './staff-event.notice'

/** أول فحص بعد الإقلاع بقليل كي لا يزاحم تهيئة الخادم والاتصال الأول بالقاعدة */
export const BOOT_DELAY_MS = 20_000
export const POLL_MS = 60_000
export const PURGE_MS = 86_400_000

/**
 * إشعار الهاتف من جدول الأحداث: `run()` بعد تسجيل الحدث مباشرة، وحلقة كل دقيقة تلتقط ما فات.
 * بلا مفاتيح VAPID لا إرسال، والشريط في الشاشة الرئيسية يعمل. السجل أعداد فقط.
 */
@Injectable()
export class StaffEventPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(StaffEventPushService.name)
  private timers: NodeJS.Timeout[] = []
  private running = false
  private again = false

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly sender: PushSenderService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.isTest) return
    const start = () => {
      void this.run()
      void this.purge()
    }
    this.timers = [
      setTimeout(start, BOOT_DELAY_MS),
      setInterval(() => void this.run(), POLL_MS),
      setInterval(() => void this.purge(), PURGE_MS),
    ]
    for (const timer of this.timers) timer.unref()
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearInterval(timer)
  }

  /** **لا يرمي أبداً**. استدعاء أثناء دورة جارية يعيدها بعدها، فلا ينتظر حدث جديد دقيقة كاملة */
  async run(): Promise<void> {
    if (!this.sender.enabled) return
    if (this.running) {
      this.again = true
      return
    }
    this.running = true
    try {
      do {
        this.again = false
        await this.process()
      } while (this.again)
    } catch (error) {
      this.logger.warn(`Staff events failed: ${error instanceof Error ? error.message : error}`)
    } finally {
      this.running = false
    }
  }

  private async process(): Promise<void> {
    const now = new Date()
    const due = await this.prisma.staffEvent.findMany({
      where: {
        pushedAt: null,
        attempts: { lt: MAX_ATTEMPTS },
        createdAt: { gte: new Date(now.getTime() - PUSH_MAX_AGE_MS) },
        OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(now.getTime() - CLAIM_MS) } }],
      },
      select: { id: true, attempts: true },
      orderBy: { createdAt: 'asc' },
    })
    if (!due.length) return
    // بلا مستلمين لا تُستهلك المحاولات: من يفعّل الإشعارات خلال نصف ساعة يصله الحدث
    const recipients = await staffRecipients(this.prisma, 'notifications.receive', now)
    if (!recipients.length) return

    const total: SendSummary = { sent: 0, removed: 0, failed: 0 }
    for (const event of due) {
      const summary = await this.deliver(event, recipients)
      total.sent += summary?.sent ?? 0
      total.removed += summary?.removed ?? 0
      total.failed += summary?.failed ?? 0
    }
    this.logger.log(
      `Staff events: due=${due.length} sent=${total.sent} removed=${total.removed} failed=${total.failed}`,
    )
  }

  private async deliver(
    event: { id: string; attempts: number },
    recipients: PushTarget[],
  ): Promise<SendSummary | null> {
    // عدّاد المحاولات ضمن الشرط: نسختان قرأتا الحدث نفسه تفوز إحداهما فقط
    const now = new Date()
    const claim = await this.prisma.staffEvent.updateMany({
      where: { id: event.id, pushedAt: null, attempts: event.attempts },
      data: { claimedAt: now, attempts: { increment: 1 } },
    })
    if (claim.count !== 1) return null

    // يُقرأ بعد الحجز لا قبله: قد يكون الموعد نُقل أو أُلغي منذ تسجيل الحدث
    const row = await this.prisma.staffEvent.findUnique({
      where: { id: event.id },
      select: {
        type: true,
        booking: {
          select: {
            id: true,
            startAt: true,
            status: true,
            serviceName: true,
            customer: { select: { name: true } },
          },
        },
      },
    })
    if (!row) return null // حُذف الحجز فحُذف حدثه
    const settings = await this.settings.get()
    const { customer, ...booking } = row.booking
    const notice = eventNotice(
      row.type,
      { ...booking, customerName: customer.name },
      shopDay(booking.startAt, settings),
      settings.timezone,
    )
    const summary =
      notice && (await this.sender.send(recipients, notice, ttlSeconds(booking.startAt, now)))
    // وصل لجهاز واحد على الأقل، أو لم يعد له معنى. وإلا بقي محجوزاً ويُعاد بعد CLAIM_MS
    if (!summary || summary.sent > 0) {
      await this.prisma.staffEvent.updateMany({
        where: { id: event.id },
        data: { pushedAt: new Date() },
      })
    }
    return summary
  }

  async purge(): Promise<void> {
    try {
      const { count } = await this.prisma.staffEvent.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } },
      })
      if (count) this.logger.log(`Staff events purged: ${count}`)
    } catch (error) {
      this.logger.warn(
        `Staff events purge failed: ${error instanceof Error ? error.message : error}`,
      )
    }
  }
}
