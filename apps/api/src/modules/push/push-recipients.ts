import type { PrismaService } from '../../prisma/prisma.service'
import { SUBSCRIPTION_MAX_IDLE_DAYS } from './push-alert.calc'
import type { PushTarget } from './push-sender.service'

const DAY_MS = 86_400_000

/**
 * أجهزة المستخدمين الفعّالين الذين يملك دورهم `permission`، ممن فُتح تطبيقهم خلال عمر الجلسة
 * (جهاز لا يُفتح 30 يوماً لا يُرسَل إليه).
 */
export function staffRecipients(
  prisma: PrismaService,
  permission: string,
  now: Date,
): Promise<PushTarget[]> {
  return prisma.pushSubscription.findMany({
    where: {
      lastSeenAt: { gte: new Date(now.getTime() - SUBSCRIPTION_MAX_IDLE_DAYS * DAY_MS) },
      user: { isActive: true, role: { permissions: { some: { key: permission } } } },
    },
    select: { endpoint: true, p256dh: true, auth: true },
  })
}
