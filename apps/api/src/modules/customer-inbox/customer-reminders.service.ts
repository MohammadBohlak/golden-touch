import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../prisma/prisma.service'
import { SettingsService } from '../settings/settings.service'
import { CustomerInboxPushService } from './customer-inbox-push.service'
import { CustomerInboxService } from './customer-inbox.service'
import { bookingTag, needsReminder, reminderDraft, reminderWindow } from './inbox.calc'

/** أول فحص بعد الإقلاع بقليل كي لا يزاحم تهيئة الخادم والاتصال الأول بالقاعدة */
export const BOOT_DELAY_MS = 20_000
export const POLL_MS = 60_000
/**
 * موعد تغيّر للتو يُترك للدورة التالية: إشعار تغيّره يُحفظ بعد مهلة التراجع (10 ثوانٍ في
 * CustomerNoticesService)، وقبلها لا يُعرف أن صاحبه سيُبلَّغ بوقته فيصله الاثنان.
 */
export const SETTLE_MS = 20_000

/**
 * كل دقيقة: تذكير لكل موعد قائم دخل النافذة وصاحبه حساب مقبول، أياً كان من سجّله. يُحفظ في الجرس
 * ثم يُرسَل للهاتف، ويعمل الجرس بلا مفاتيح VAPID. المفتاح الفريد يمنع تذكيرين بالوقت نفسه.
 */
@Injectable()
export class CustomerRemindersService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CustomerRemindersService.name)
  private timers: NodeJS.Timeout[] = []
  private running = false

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly inbox: CustomerInboxService,
    private readonly inboxPush: CustomerInboxPushService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.isTest) return
    this.timers = [
      setTimeout(() => void this.run(), BOOT_DELAY_MS),
      setInterval(() => void this.run(), POLL_MS),
    ]
    for (const timer of this.timers) timer.unref()
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearInterval(timer)
  }

  /** دورة واحدة. **لا ترمي أبداً**، ولا تتداخل دورتان */
  async run(now: Date = new Date()): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      const saved = await this.save(now)
      if (!saved) return
      this.logger.log(`Customer reminders: ${saved}`)
      void this.inboxPush.run()
    } catch (error) {
      this.logger.warn(
        `Customer reminders failed: ${error instanceof Error ? error.message : error}`,
      )
    } finally {
      this.running = false
    }
  }

  private async save(now: Date): Promise<number> {
    const { customerReminderMinutes: minutes, timezone } = await this.settings.get()
    const window = reminderWindow(now, minutes)
    if (!window) return 0
    const bookings = await this.prisma.booking.findMany({
      where: {
        status: 'ACTIVE',
        startAt: { gt: window.from, lte: window.to },
        updatedAt: { lt: new Date(now.getTime() - SETTLE_MS) },
        customer: { registrations: { some: { status: 'APPROVED' } } },
      },
      select: { id: true, customerId: true, serviceName: true, startAt: true, createdAt: true },
      orderBy: { startAt: 'asc' },
    })
    if (!bookings.length) return 0
    const changes = await this.prisma.customerNotification.groupBy({
      by: ['customerId', 'tag'],
      where: { type: 'BOOKING_CHANGED', tag: { in: bookings.map((b) => bookingTag(b.id)) } },
      _max: { createdAt: true },
    })
    const changedAt = new Map(changes.map((c) => [`${c.customerId} ${c.tag}`, c._max.createdAt]))
    const due = bookings.filter((b) =>
      needsReminder(b, changedAt.get(`${b.customerId} ${bookingTag(b.id)}`) ?? null, minutes),
    )
    return this.inbox.addAll(due.map((booking) => reminderDraft(booking, timezone)))
  }
}
