import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common'
import webpush from 'web-push'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../prisma/prisma.service'
import type { AlertPayload } from './push-alert.calc'

export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}

export interface SendSummary {
  sent: number
  /** اشتراكات سقطت (404/410) فحُذفت */
  removed: number
  failed: number
}

/** بلا مهلة يبقى اتصال متعثّر معلّقاً دقائق، فيتأخر إنذار الموعد ولا تُعاد المحاولة */
const SEND_TIMEOUT_MS = 10_000

/**
 * FCM ترفض أحياناً اشتراكاً **جديداً** بـ 410 لثوانٍ ثم تقبله (قيس في المتصفح 2026-12-24). فحذفه عندها
 * يُسكت الجهاز نهائياً: خلال هذه المدة من إنشائه تُعاد المحاولة ولا يُحذف.
 */
const SETTLING_MS = 10 * 60_000
export const SETTLE_DELAYS_MS = [4_000, 8_000]

const isGone = (status: number) => status === 404 || status === 410
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** استجابات تُعاد محاولتها مرة واحدة فوراً: ضغط الخدمة أو عطل مؤقت أو شبكة (status 0) */
const isTransient = (status: number) => status === 0 || status === 429 || status >= 500

/**
 * قناة الإرسال الوحيدة لـ Web Push (التشفير الطرفي وتوقيع VAPID في مكتبة web-push).
 * بلا مفاتيح VAPID تبقى معطّلة بهدوء ولا تمسّ الإقلاع. السجل أعداد ورموز حالة فقط.
 */
@Injectable()
export class PushSenderService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PushSenderService.name)
  private ready = false

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  onApplicationBootstrap(): void {
    const vapid = this.config.vapid
    if (!vapid) {
      this.logger.log('Web Push disabled: VAPID keys not set')
      return
    }
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey)
    this.ready = true
    this.logger.log('Web Push enabled')
  }

  get enabled(): boolean {
    return this.ready
  }

  get publicKey(): string | undefined {
    return this.ready ? this.config.vapid?.publicKey : undefined
  }

  /** يرسل الحمولة لكل الأجهزة؛ لا يرمي أبداً (الفشل يُحصى فقط) */
  async send(
    targets: PushTarget[],
    payload: AlertPayload,
    ttlSeconds: number,
  ): Promise<SendSummary> {
    const summary: SendSummary = { sent: 0, removed: 0, failed: 0 }
    if (!this.ready || targets.length === 0) return summary
    const body = JSON.stringify(payload)

    await Promise.all(
      targets.map(async (target) => {
        let status = await this.attempt(target, body, ttlSeconds)
        if (isTransient(status)) status = await this.attempt(target, body, ttlSeconds)
        for (const delay of SETTLE_DELAYS_MS) {
          if (!isGone(status) || !(await this.isSettling(target.endpoint))) break
          await sleep(delay)
          // حُذف أثناء الانتظار (خروج أو إيقاف وصول): لا إشعار بعده
          if (!(await this.isSettling(target.endpoint))) break
          status = await this.attempt(target, body, ttlSeconds)
        }

        if (status >= 200 && status < 300) summary.sent++
        else if (isGone(status) && !(await this.isSettling(target.endpoint))) {
          // الاشتراك انتهى (حُذف التطبيق أو أُلغي الإذن): نحذفه ويعيد المستخدم التفعيل.
          // للمتصفح اشتراك واحد يتشاركه حساب الطاقم وبوابة الزبون، فيسقط من الجدولين معاً
          const where = { endpoint: target.endpoint }
          await this.prisma.pushSubscription.deleteMany({ where })
          await this.prisma.customerPushSubscription.deleteMany({ where })
          summary.removed++
        } else {
          if (status === 403) this.logger.warn('Push rejected (403): check VAPID keys')
          summary.failed++
        }
      }),
    )
    return summary
  }

  /** اشتراك قائم أُنشئ للتو، في أي من الجدولين */
  private async isSettling(endpoint: string): Promise<boolean> {
    const where = { endpoint, createdAt: { gte: new Date(Date.now() - SETTLING_MS) } }
    return (
      (await this.prisma.pushSubscription.count({ where })) > 0 ||
      (await this.prisma.customerPushSubscription.count({ where })) > 0
    )
  }

  /** محاولة واحدة؛ ترجع رمز الحالة (0 = فشل شبكة) */
  private async attempt(target: PushTarget, body: string, ttl: number): Promise<number> {
    try {
      const res = await webpush.sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        body,
        { TTL: ttl, urgency: 'high', timeout: SEND_TIMEOUT_MS },
      )
      return res.statusCode
    } catch (error) {
      return error instanceof webpush.WebPushError ? error.statusCode : 0
    }
  }
}
