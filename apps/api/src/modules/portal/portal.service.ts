import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common'
import type { ShopSettings } from '@prisma/client'
import { normalizePhone } from '../../common/utils/phone'
import { type Coordinates, shopLocation } from '../../common/utils/geo'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../prisma/prisma.service'
import { StaffPushService } from '../push/staff-push.service'
import { SettingsService } from '../settings/settings.service'
import { CustomerLoginService } from './customer-login.service'
import type { CreateRegistrationDto, CustomerLoginDto, RegistrationDto } from './dto/portal.dto'
import { PortalSession, PortalSessionService } from './portal-session.service'
import { NOTICE_TTL_SECONDS, registrationNotice, REVIEW_PERMISSION } from './registration.notice'
import { PortalMe, toPortalMe, TRANSITIONS } from './registration.policy'

/** سقف الطلبات المعلّقة: إغراق البوابة لا يملأ القاعدة ولا قائمة المراجعة بلا حدّ */
export const MAX_PENDING = 100

const MSG_CLOSED = 'التسجيل عبر الموقع متوقف حالياً، تواصل مع الصالون'
const MSG_FULL = 'لا يمكن استقبال طلبات جديدة الآن، حاول لاحقاً أو تواصل مع الصالون'
const MSG_NOT_REJECTED = 'لا يمكن إعادة إرسال الطلب في حالته الحالية'

export interface PortalInfo {
  shopName: string
  enabled: boolean
  /** موقع الصالون، أو null قبل أن يحدّده المدير */
  location: Coordinates | null
  /** null = رسم الطريق غير متاح */
  contactEmail: string | null
}

@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly sessions: PortalSessionService,
    private readonly logins: CustomerLoginService,
    private readonly staffPush: StaffPushService,
    private readonly config: AppConfig,
  ) {}

  async info(): Promise<PortalInfo> {
    const settings = await this.settings.get()
    return {
      shopName: settings.shopName,
      enabled: settings.customerPortalEnabled,
      location: shopLocation(settings),
      contactEmail: this.config.contactEmail ?? null,
    }
  }

  /**
   * طلب تسجيل جديد. **لا يبحث عن الهاتف بين الزبائن ولا يلمّح إليه**: الرد واحد لكل رقم، والمطابقة
   * للمراجِع وحده (T3). جهاز له جلسة قائمة يستلم حالتها بلا طلب ثانٍ، و`token` غائب حينها.
   */
  async register(
    dto: CreateRegistrationDto,
    currentToken: unknown,
  ): Promise<{ me: PortalMe; token?: string }> {
    const settings = await this.openSettings()
    const existing = await this.sessions.resolve(currentToken)
    if (existing) return { me: toPortalMe(existing, settings.portalWhatsapp) }

    await this.assertCapacity()
    const passwordHash = await this.logins.hash(dto.password, dto.phone)
    const created = await this.prisma.customerRegistration.create({
      data: { name: dto.name, phone: normalizePhone(dto.phone)!, passwordHash },
    })
    const token = await this.sessions.open(created.id)
    this.announce(dto.name)
    return { me: toPortalMe(created, settings.portalWhatsapp), token }
  }

  /** يعمل والتسجيل مغلق: لصاحب الحساب حالته ومواعيده. جلسة هذا الجهاز السابقة تُستبدل */
  async login(
    dto: CustomerLoginDto,
    currentToken: unknown,
  ): Promise<{ me: PortalMe; token: string }> {
    const registrationId = await this.logins.verify(dto.phone, dto.password)
    await this.sessions.close(currentToken)
    const token = await this.sessions.open(registrationId)
    const session = await this.sessions.resolve(token)
    if (!session) throw new UnauthorizedException() // حُذف التسجيل في هذه اللحظة
    return { me: await this.me(session), token }
  }

  async me(session: PortalSession): Promise<PortalMe> {
    const { portalWhatsapp } = await this.settings.get()
    return toPortalMe(session, portalWhatsapp)
  }

  /** تعديل طلب مرفوض وإعادته للمراجعة. سبب الرفض ومراجِعه يبقيان في الجدول ليراهما المراجِع */
  async resubmit(session: PortalSession, dto: RegistrationDto): Promise<PortalMe> {
    const settings = await this.openSettings()
    await this.assertCapacity()
    const data = { name: dto.name, phone: normalizePhone(dto.phone)! }
    const { from, to } = TRANSITIONS.resubmit
    const { count } = await this.prisma.customerRegistration.updateMany({
      where: { id: session.id, status: from },
      data: { ...data, status: to, requestedAt: new Date() },
    })
    if (!count) throw new ConflictException(MSG_NOT_REJECTED)
    this.announce(dto.name)
    return toPortalMe({ ...session, ...data, status: to }, settings.portalWhatsapp)
  }

  /** بلا انتظار: الزبون لا ينتظر خدمات الإشعار، وnotify لا يرمي */
  private announce(name: string): void {
    void this.staffPush.notify(REVIEW_PERMISSION, registrationNotice(name), NOTICE_TTL_SECONDS)
  }

  /** الإعدادات والبوابة مفتوحة، وإلا 503 */
  async openSettings(): Promise<ShopSettings> {
    const settings = await this.settings.get()
    if (!settings.customerPortalEnabled) throw new ServiceUnavailableException(MSG_CLOSED)
    return settings
  }

  private async assertCapacity(): Promise<void> {
    const pending = await this.prisma.customerRegistration.count({ where: { status: 'PENDING' } })
    if (pending >= MAX_PENDING) throw new ServiceUnavailableException(MSG_FULL)
  }
}
