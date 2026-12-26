import { ConflictException, Injectable, Logger } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import type { SubscribeDto } from '../push/dto/push.dto'
import { assertAllowedPushEndpoint } from '../push/push-endpoint'
import { PushSenderService } from '../push/push-sender.service'
import { PushService } from '../push/push.service'
import { SettingsService } from '../settings/settings.service'
import { PortalService } from './portal.service'
import type { PortalSession } from './portal-session.service'
import { NOTICE_TTL_SECONDS, resultNotice } from './registration.notice'

const MSG_ENDED = 'انتهت جلسة هذا الجهاز، حدّث الصفحة'

/** اشتراك جهاز الزبون، وإشعاره بنتيجة طلبه — docs/CUSTOMER_PORTAL_PLAN.md (المرحلة 6) */
@Injectable()
export class CustomerPushService {
  private readonly logger = new Logger(CustomerPushService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly portal: PortalService,
    private readonly push: PushService,
    private readonly sender: PushSenderService,
    private readonly settings: SettingsService,
  ) {}

  async publicKey(session: PortalSession): Promise<{ publicKey: string }> {
    await this.assertOpen(session)
    return this.push.publicKey()
  }

  /**
   * لكل جهاز (جلسة) اشتراك واحد: الجديد يحلّ محلّ ما قبله. التحديث الأول يقفل صف الجلسة ويتحقق
   * أنها قائمة، فاشتراك يتزامن مع الخروج لا يبقى بعده. والموقوف لا يُرسَل له شيء بحكم حالته.
   */
  async subscribe(session: PortalSession, dto: SubscribeDto) {
    await this.assertOpen(session)
    this.push.publicKey() // 503 إن لم تُضبط المفاتيح
    assertAllowedPushEndpoint(dto.endpoint)
    const { sessionId } = session
    const data = { sessionId, p256dh: dto.keys.p256dh, auth: dto.keys.auth }
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.customerSession.updateMany({
        where: { id: sessionId, registration: { status: { not: 'REVOKED' } } },
        data: { lastSeenAt: new Date() },
      })
      if (!count) throw new ConflictException(MSG_ENDED)
      await tx.customerPushSubscription.upsert({
        where: { endpoint: dto.endpoint },
        create: { endpoint: dto.endpoint, ...data },
        update: data,
      })
      await tx.customerPushSubscription.deleteMany({
        where: { sessionId, endpoint: { not: dto.endpoint } },
      })
    })
    return { success: true }
  }

  /** إغلاق التسجيل لا يمسّ المقبول: مواعيده قائمة وقد يغيّرها الصالون */
  private async assertOpen(session: PortalSession): Promise<void> {
    if (session.status !== 'APPROVED') await this.portal.openSettings()
  }

  /** يعمل والبوابة مغلقة أيضاً: إيقاف الإشعارات حقّ دائم */
  async unsubscribe(session: PortalSession, endpoint: string) {
    await this.prisma.customerPushSubscription.deleteMany({
      where: { endpoint, sessionId: session.sessionId },
    })
    return { success: true }
  }

  /**
   * يرسل نتيجة الطلب كما هي في القاعدة الآن، لكل أجهزة صاحبه. **لا يرمي أبداً**: يُستدعى بلا انتظار بعد القرار،
   * وفشله لا يُفشل المراجعة.
   */
  async notifyResult(registrationId: string): Promise<void> {
    if (!this.sender.enabled) return
    try {
      const row = await this.prisma.customerRegistration.findUnique({
        where: { id: registrationId },
        select: {
          status: true,
          rejectReason: true,
          sessions: {
            select: { pushSubscriptions: { select: { endpoint: true, p256dh: true, auth: true } } },
          },
        },
      })
      const targets = row?.sessions.flatMap((s) => s.pushSubscriptions) ?? []
      if (!row || !targets.length) return
      const { customerBookingEnabled } = await this.settings.get()
      const notice = resultNotice(row, customerBookingEnabled)
      if (!notice) return
      const result = await this.sender.send(targets, notice, NOTICE_TTL_SECONDS)
      this.logger.log(
        `Customer push: sent=${result.sent} removed=${result.removed} failed=${result.failed}`,
      )
    } catch (error) {
      this.logger.warn(`Customer push failed: ${error instanceof Error ? error.message : error}`)
    }
  }
}
