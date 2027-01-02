import { randomUUID } from 'node:crypto'
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common'
import type { CustomerNotification } from '@prisma/client'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../prisma/prisma.service'
import { DAY_MS, SESSION_MAX_IDLE_DAYS } from '../portal/portal.session'
import { PushSenderService, type PushTarget, type SendSummary } from '../push/push-sender.service'
import { pushTtl, RETENTION_MS } from './inbox.calc'

/** أول فحص بعد الإقلاع بقليل كي لا يزاحم تهيئة الخادم والاتصال الأول بالقاعدة */
export const BOOT_DELAY_MS = 20_000
export const POLL_MS = 60_000
/** يشفّر الخادم لكل جهاز على حدة، ومعالج Render المجاني عُشر نواة: دفعات لا دفعة واحدة */
export const BATCH_SIZE = 20
/** محاولة فورية ثم اثنتان */
export const MAX_ATTEMPTS = 3
/** أطول من أبطأ إرسال ممكن (مهل PushSenderService): بعدها تُعدّ النسخة التي حجزته متوقفة */
export const CLAIM_MS = 2 * 60_000
/** خادم توقف طويلاً أو ضُبطت مفاتيحه حديثاً: القديم في الجرس ولا يُغرق الهاتف */
export const PUSH_MAX_AGE_MS = DAY_MS

type Row = Pick<
  CustomerNotification,
  'id' | 'customerId' | 'title' | 'body' | 'tag' | 'url' | 'expiresAt'
>

/**
 * إشعار الهاتف من جدول إشعارات الزبائن: `run()` بعد الحفظ مباشرة، وحلقة كل دقيقة تلتقط ما فات.
 * بلا مفاتيح VAPID لا إرسال، والجرس يعمل. السجل أعداد فقط.
 */
@Injectable()
export class CustomerInboxPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CustomerInboxPushService.name)
  private timers: NodeJS.Timeout[] = []
  private current: Promise<void> | null = null
  private again = false
  private stopping = false

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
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
      setInterval(() => void this.purge(), DAY_MS),
    ]
    for (const timer of this.timers) timer.unref()
  }

  /** الدفعة الجارية تكتمل وتُعلَّم، وإلا أعادتها النسخة التالية فوصلت مرتين. والباقي لها */
  async onModuleDestroy(): Promise<void> {
    this.stopping = true
    for (const timer of this.timers) clearInterval(timer)
    await this.current
  }

  /** **لا يرمي أبداً**. استدعاء أثناء دورة جارية يعيدها بعدها، فلا ينتظر إشعار جديد دقيقة كاملة */
  run(): Promise<void> {
    if (!this.sender.enabled || this.stopping) return Promise.resolve()
    this.again = true
    this.current ??= this.loop().finally(() => (this.current = null))
    return this.current
  }

  private async loop(): Promise<void> {
    try {
      while (this.again && !this.stopping) {
        this.again = false
        await this.process()
      }
    } catch (error) {
      this.logger.warn(`Customer inbox failed: ${error instanceof Error ? error.message : error}`)
    }
  }

  private async process(): Promise<void> {
    const total: SendSummary = { sent: 0, removed: 0, failed: 0 }
    let claimed = 0
    for (let rows = await this.claim(); rows; rows = await this.claim()) {
      claimed += rows.length
      for (const summary of await this.deliver(rows)) {
        total.sent += summary.sent
        total.removed += summary.removed
        total.failed += summary.failed
      }
      if (this.stopping) break
    }
    if (!claimed) return
    this.logger.log(
      `Customer inbox: claimed=${claimed} sent=${total.sent} removed=${total.removed} failed=${total.failed}`,
    )
  }

  /**
   * يحجز الدفعة التالية لهذه النسخة وحدها، أو null إن لم يبق شيء. الشرط يُعاد عند الكتابة: نسختان قرأتا
   * الصف نفسه تفوز إحداهما، وقد ترجع الأخرى بقائمة فارغة وتتابع. والمحجوز يخرج من الاستعلام التالي.
   */
  private async claim(): Promise<Row[] | null> {
    const now = new Date()
    const pending = {
      pushedAt: null,
      attempts: { lt: MAX_ATTEMPTS },
      expiresAt: { gt: now },
      createdAt: { gte: new Date(now.getTime() - PUSH_MAX_AGE_MS) },
      OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(now.getTime() - CLAIM_MS) } }],
    }
    const due = await this.prisma.customerNotification.findMany({
      where: pending,
      select: { id: true },
      // ترتيب النوع كما في المخطط معكوساً: التذكير، ثم تغيّر الموعد، ثم الإعلان الذي لا يضرّه الانتظار
      orderBy: [{ type: 'desc' }, { createdAt: 'asc' }],
      take: BATCH_SIZE,
    })
    if (!due.length) return null
    const claimedBy = randomUUID()
    await this.prisma.customerNotification.updateMany({
      where: { ...pending, id: { in: due.map((row) => row.id) } },
      data: { claimedBy, claimedAt: now, attempts: { increment: 1 } },
    })
    return this.prisma.customerNotification.findMany({
      where: { claimedBy },
      select: {
        id: true,
        customerId: true,
        title: true,
        body: true,
        tag: true,
        url: true,
        expiresAt: true,
      },
    })
  }

  private async deliver(rows: Row[]): Promise<SendSummary[]> {
    const devices = await this.devicesOf(rows.map((row) => row.customerId))
    // بلا جهاز: انتهى أمر الهاتف. لا يُعاد فحصه كل دقيقة، ومن يفعّل لاحقاً يجده في الجرس
    const silent = rows.filter((row) => !devices.has(row.customerId))
    if (silent.length) await this.finish(silent)
    return Promise.all(
      rows.map(async (row) => {
        const targets = devices.get(row.customerId)
        if (!targets) return { sent: 0, removed: 0, failed: 0 }
        const { title, body, tag, url, expiresAt } = row
        const ttl = pushTtl(expiresAt, new Date())
        const summary = await this.sender.send(targets, { title, body, tag, url }, ttl)
        // وصل لجهاز على الأقل، أو سقطت أجهزته كلها. وإلا بقي محجوزاً ويُعاد بعد CLAIM_MS
        if (summary.sent > 0 || summary.removed === targets.length) await this.finish([row])
        return summary
      }),
    )
  }

  /** أجهزة الحسابات المقبولة وحدها: الموقوف والخارج حُذف اشتراكهما، والجلسة المنتهية لا يصلها شيء */
  private async devicesOf(customerIds: string[]): Promise<Map<string, PushTarget[]>> {
    const rows = await this.prisma.customerPushSubscription.findMany({
      where: {
        session: {
          lastSeenAt: { gte: new Date(Date.now() - SESSION_MAX_IDLE_DAYS * DAY_MS) },
          registration: { customerId: { in: customerIds }, status: 'APPROVED' },
        },
      },
      select: {
        endpoint: true,
        p256dh: true,
        auth: true,
        session: { select: { registration: { select: { customerId: true } } } },
      },
    })
    const devices = new Map<string, PushTarget[]>()
    for (const { session, ...target } of rows) {
      const { customerId } = session.registration
      if (!customerId) continue
      devices.set(customerId, [...(devices.get(customerId) ?? []), target])
    }
    return devices
  }

  private async finish(rows: Row[]): Promise<void> {
    await this.prisma.customerNotification.updateMany({
      where: { id: { in: rows.map((row) => row.id) } },
      data: { pushedAt: new Date() },
    })
  }

  async purge(): Promise<void> {
    try {
      const { count } = await this.prisma.customerNotification.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } },
      })
      if (count) this.logger.log(`Customer inbox purged: ${count}`)
    } catch (error) {
      this.logger.warn(
        `Customer inbox purge failed: ${error instanceof Error ? error.message : error}`,
      )
    }
  }
}
