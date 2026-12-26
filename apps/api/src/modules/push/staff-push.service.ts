import { Injectable, Logger } from '@nestjs/common'
import { PrismaService } from '../../prisma/prisma.service'
import type { AlertPayload } from './push-alert.calc'
import { staffRecipients } from './push-recipients'
import { PushSenderService } from './push-sender.service'

/** إشعار فوري لأصحاب صلاحية معيّنة. **لا يرمي أبداً**: فشل الإشعار لا يُفشل العملية التي أطلقته */
@Injectable()
export class StaffPushService {
  private readonly logger = new Logger(StaffPushService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: PushSenderService,
  ) {}

  async notify(permission: string, payload: AlertPayload, ttlSeconds: number): Promise<void> {
    if (!this.sender.enabled) return
    try {
      const targets = await staffRecipients(this.prisma, permission, new Date())
      const { sent, removed, failed } = await this.sender.send(targets, payload, ttlSeconds)
      if (targets.length) {
        this.logger.log(
          `Staff push (${permission}): sent=${sent} removed=${removed} failed=${failed}`,
        )
      }
    } catch (error) {
      this.logger.warn(`Staff push failed: ${error instanceof Error ? error.message : error}`)
    }
  }
}
