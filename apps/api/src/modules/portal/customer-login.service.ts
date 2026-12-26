import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common'
import { ThrottlerException, ThrottlerStorage } from '@nestjs/throttler'
import bcrypt from 'bcrypt'
import { normalizePhone, phoneVariants, syrianNational } from '../../common/utils/phone'
import { PrismaService } from '../../prisma/prisma.service'
import { byLoginPriority, isPhoneAsPassword } from './registration.policy'

/** أقل من الطاقم (12): الحساب بلا صلاحيات، والخادم المجاني بطيء */
const ROUNDS = 10
/** الهاتف غير فريد (عائلة برقم واحد، أو تسجيل جديد لمن نسي): تُجرَّب كلمة المرور على هذا العدد */
export const MAX_ACCOUNTS = 4
/** لكل هاتف مهما تغيّر العنوان. الأجهزة الداخلة أصلاً لا يمسّها الحدّ */
export const PHONE_LIMIT = { attempts: 10, ttlMs: 15 * 60_000 }

const MSG_INVALID = 'رقم الهاتف أو كلمة المرور غير صحيحة'
const MSG_PHONE_PASSWORD = 'لا تجعل رقم هاتفك كلمة المرور'

/** كلمة مرور الزبون — docs/CUSTOMER_PORTAL_PLAN.md (D5) */
@Injectable()
export class CustomerLoginService {
  private readonly dummyHash = bcrypt.hash('golden-touch-dummy', ROUNDS)

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ThrottlerStorage) private readonly storage: ThrottlerStorage,
  ) {}

  hash(password: string, phone: string): Promise<string> {
    if (isPhoneAsPassword(password, phone)) {
      throw new BadRequestException({
        message: MSG_PHONE_PASSWORD,
        errors: { password: [MSG_PHONE_PASSWORD] },
      })
    }
    return bcrypt.hash(password, ROUNDS)
  }

  /**
   * معرّف التسجيل صاحب كلمة المرور. الخطأ واحد لهاتف مجهول ولكلمة خاطئة، وعدد المقارنات عند الفشل
   * ثابت: لا الرسالة ولا زمن الرد يدلّان على أن الهاتف مسجّل.
   */
  async verify(rawPhone: string, password: string): Promise<string> {
    const phone = normalizePhone(rawPhone)!
    await this.assertAttempts(syrianNational(phone) ?? phone)
    const rows = await this.prisma.customerRegistration.findMany({
      where: { phone: { in: phoneVariants(phone) }, passwordHash: { not: null } },
      select: { id: true, status: true, requestedAt: true, passwordHash: true },
    })
    const accounts = rows.sort(byLoginPriority).slice(0, MAX_ACCOUNTS)
    const dummy = await this.dummyHash
    for (let i = 0; i < MAX_ACCOUNTS; i++) {
      const account = accounts[i]
      const same = await bcrypt.compare(password, account?.passwordHash ?? dummy)
      if (account && same) return account.id
    }
    throw new UnauthorizedException(MSG_INVALID)
  }

  private async assertAttempts(key: string): Promise<void> {
    const { attempts, ttlMs } = PHONE_LIMIT
    const { isBlocked } = await this.storage.increment(
      `customer-login:${key}`,
      ttlMs,
      attempts,
      ttlMs,
      'customer-login',
    )
    if (isBlocked) throw new ThrottlerException()
  }
}
