import { Injectable } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { PrismaService } from '../../prisma/prisma.service'
import { DAY_MS, SESSION_MAX_IDLE_DAYS } from './portal.session'
import { generatePortalToken, hashPortalToken, isPortalToken } from './portal.token'

/** أجهزة الحساب الواحد: دخول جديد فوق الحدّ يُخرج الأقدم استعمالاً */
export const MAX_SESSIONS = 10

const registrationSelect = {
  id: true,
  name: true,
  phone: true,
  status: true,
  rejectReason: true,
  customerId: true,
} satisfies Prisma.CustomerRegistrationSelect

/** جلسة الزبون في الطلب الحالي: صف التسجيل (`id`) ومعرّف جلسة هذا الجهاز. بصمة الرمز ليست منها */
export type PortalSession = Prisma.CustomerRegistrationGetPayload<{
  select: typeof registrationSelect
}> & { sessionId: string }

@Injectable()
export class PortalSessionService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * الجلسة صاحبة الرمز، أو null. تُقرأ في كل طلب فيسري القبول والإيقاف فوراً.
   * `lastSeenAt` يُحدَّث مرة في اليوم على الأكثر كي لا يكتب كل طلب في القاعدة.
   */
  async resolve(token: unknown, now: Date = new Date()): Promise<PortalSession | null> {
    if (!isPortalToken(token)) return null
    const session = await this.prisma.customerSession.findUnique({
      where: { tokenHash: hashPortalToken(token) },
      select: { id: true, lastSeenAt: true, registration: { select: registrationSelect } },
    })
    if (!session) return null
    const idle = now.getTime() - session.lastSeenAt.getTime()
    if (idle > SESSION_MAX_IDLE_DAYS * DAY_MS) return null
    if (idle > DAY_MS) {
      await this.prisma.customerSession.updateMany({
        where: { id: session.id },
        data: { lastSeenAt: now },
      })
    }
    return { ...session.registration, sessionId: session.id }
  }

  /** جلسة لجهاز جديد. يعيد رمزها: يُرسَل في الكوكي مرة واحدة ولا يُحفظ */
  async open(registrationId: string): Promise<string> {
    const token = generatePortalToken()
    await this.prisma.customerSession.create({
      data: { registrationId, tokenHash: hashPortalToken(token) },
    })
    const extra = await this.prisma.customerSession.findMany({
      where: { registrationId },
      orderBy: { lastSeenAt: 'desc' },
      skip: MAX_SESSIONS,
      select: { id: true },
    })
    if (extra.length) {
      await this.prisma.customerSession.deleteMany({
        where: { id: { in: extra.map((s) => s.id) } },
      })
    }
    return token
  }

  /** يبطل الرمز ولو نُسخ الكوكي، ويحذف اشتراك إشعارات الجهاز معه (ON DELETE CASCADE) */
  async close(token: unknown): Promise<void> {
    if (!isPortalToken(token)) return
    await this.prisma.customerSession.deleteMany({ where: { tokenHash: hashPortalToken(token) } })
  }
}
