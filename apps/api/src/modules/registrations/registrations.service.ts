import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { paginated, PaginatedResponse } from '../../common/dto/pagination-query.dto'
import type { AuthUser } from '../../common/types/auth-user'
import { matchingIds } from '../../common/utils/name-search'
import { phoneSearchFilters, phoneVariants } from '../../common/utils/phone'
import { PrismaService } from '../../prisma/prisma.service'
import { PhoneOwner, phoneDuplicateError } from '../customers/phone-owners'
import { CustomerPushService } from '../portal/customer-push.service'
import { RegistrationAction, TRANSITIONS } from '../portal/registration.policy'
import type { ApproveRegistrationDto, RegistrationsQueryDto } from './dto/registrations.dto'

/** حقول مختارة صراحةً: بصمة كلمة المرور لا تخرج من القاعدة */
const reviewSelect = {
  id: true,
  name: true,
  phone: true,
  status: true,
  rejectReason: true,
  requestedAt: true,
  reviewedAt: true,
  customer: { select: { id: true, name: true } },
  reviewedBy: { select: { id: true, name: true } },
} satisfies Prisma.CustomerRegistrationSelect

type ReviewRow = Prisma.CustomerRegistrationGetPayload<{ select: typeof reviewSelect }>

/** `matches`: زبائن مسجّلون بهاتف الطلب نفسه — للمراجِع وحده (T3) */
export type RegistrationItem = ReviewRow & { matches: PhoneOwner[] }

const MSG_NOT_FOUND = 'طلب التسجيل غير موجود'
const MSG_CONFLICT: Record<'approve' | 'reject' | 'revoke', string> = {
  approve: 'تمت مراجعة هذا الطلب مسبقاً',
  reject: 'تمت مراجعة هذا الطلب مسبقاً',
  revoke: 'لا يمكن إيقاف الوصول إلا لطلب مقبول',
}

/** مراجعة طلبات تسجيل الزبائن — docs/CUSTOMER_PORTAL_PLAN.md §4 */
@Injectable()
export class RegistrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customerPush: CustomerPushService,
  ) {}

  async findAll(query: RegistrationsQueryDto): Promise<PaginatedResponse<RegistrationItem>> {
    const { status, search } = query
    const pending = status === 'PENDING'
    const nameIds = search ? await matchingIds(this.prisma, 'registrations', search) : []
    const where: Prisma.CustomerRegistrationWhereInput = {
      status: status === 'REVIEWED' ? { not: 'PENDING' } : status,
      ...(search
        ? {
            OR: [
              { id: { in: nameIds } },
              ...phoneSearchFilters(search).map((phone) => ({ phone })),
            ],
          }
        : {}),
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customerRegistration.findMany({
        where,
        select: reviewSelect,
        // المعلّق: الأقدم انتظاراً أولاً. المراجَع: الأحدث قراراً أولاً. والمعرّف يثبّت الترقيم
        orderBy: pending
          ? [{ requestedAt: 'asc' }, { id: 'asc' }]
          : [{ reviewedAt: 'desc' }, { id: 'asc' }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.customerRegistration.count({ where }),
    ])
    return paginated(await this.withMatches(rows), total, query)
  }

  async pendingCount(): Promise<{ count: number }> {
    return { count: await this.prisma.customerRegistration.count({ where: { status: 'PENDING' } }) }
  }

  /**
   * القبول وإنشاء الزبون في معاملة واحدة. الهاتف يُطابَق **الآن** لا من القائمة المعروضة، والربط
   * مسموح فقط بزبون يحمل هاتف الطلب. الربط لا يغيّر هاتف الزبون، ولا اسمه إلا بـ `useRequestName`
   * ممن يملك `customers.update` (T4). ومن نسي كلمة مروره يسجّل من جديد: القبول يلغي القديمة،
   * وتبقى أجهزته الداخلة أصلاً.
   */
  async approve(id: string, dto: ApproveRegistrationDto, reviewer: AuthUser) {
    if (dto.customerId && dto.createNew) {
      throw new BadRequestException('اختر زبوناً موجوداً أو إنشاء زبون جديد، لا الاثنين معاً')
    }
    if (dto.useRequestName) {
      if (!dto.customerId) throw new BadRequestException('اختيار الاسم يلزمه زبون موجود')
      if (!reviewer.permissions.includes('customers.update')) {
        throw new ForbiddenException('تعديل اسم الزبون للمدير فقط')
      }
    }
    await this.prisma.$transaction(async (tx) => {
      const { from, to } = TRANSITIONS.approve
      const request = await tx.customerRegistration.findUnique({
        where: { id },
        select: { name: true, phone: true, status: true },
      })
      if (!request) throw new NotFoundException(MSG_NOT_FOUND)
      if (request.status !== from) throw new ConflictException(MSG_CONFLICT.approve)

      const owners = await tx.customer.findMany({
        where: { phone: { in: phoneVariants(request.phone) } },
        select: { id: true, name: true },
        orderBy: { createdAt: 'asc' },
      })
      let customerId = dto.customerId
      if (customerId) {
        if (!owners.some((o) => o.id === customerId)) {
          throw new BadRequestException('هاتف الزبون المختار لا يطابق هاتف الطلب')
        }
      } else {
        if (owners.length && !dto.createNew) throw phoneDuplicateError(owners)
        const created = await tx.customer.create({
          data: { name: request.name, phone: request.phone },
        })
        customerId = created.id
      }

      // الهاتف ضمن الشرط: طلب رُفض ثم أُعيد برقم آخر بين القراءة والكتابة لا يُقبل برقمه القديم.
      // الرمي هنا يتراجع عن إنشاء الزبون أيضاً
      const { count } = await tx.customerRegistration.updateMany({
        where: { id, status: from, phone: request.phone },
        data: { status: to, customerId, reviewedById: reviewer.id, reviewedAt: new Date() },
      })
      if (!count) throw new ConflictException(MSG_CONFLICT.approve)
      await tx.customerRegistration.updateMany({
        where: { customerId, id: { not: id } },
        data: { passwordHash: null },
      })
      if (dto.useRequestName) {
        await tx.customer.update({ where: { id: customerId }, data: { name: request.name } })
      }
    })
    void this.customerPush.notifyResult(id) // بلا انتظار، ولا يرمي
    return this.findOne(id)
  }

  async reject(id: string, reason: string, reviewerId: string) {
    const rejected = await this.decide('reject', id, reviewerId, { rejectReason: reason })
    void this.customerPush.notifyResult(id)
    return rejected
  }

  /**
   * يوقف وصول الزبون من كل أجهزته فوراً (الجلسة تُقرأ في كل طلب)، ومعه أي تسجيل أقدم له، ويحذف
   * اشتراكات إشعاراته. سجلّه وحجوزاته لا تُمسّ.
   */
  async revoke(id: string, reviewerId: string) {
    const revoked = await this.decide('revoke', id, reviewerId)
    const customerId = revoked.customer!.id // قيد CHECK: المقبول مربوط بزبون دائماً
    const { from, to } = TRANSITIONS.revoke
    await this.prisma.customerRegistration.updateMany({
      where: { customerId, status: from },
      data: { status: to, reviewedById: reviewerId, reviewedAt: new Date() },
    })
    await this.prisma.customerPushSubscription.deleteMany({
      where: { session: { registration: { customerId, status: to } } },
    })
    return revoked
  }

  private async decide(
    action: Extract<RegistrationAction, 'reject' | 'revoke'>,
    id: string,
    reviewerId: string,
    data: { rejectReason?: string } = {},
  ): Promise<RegistrationItem> {
    const { from, to } = TRANSITIONS[action]
    const { count } = await this.prisma.customerRegistration.updateMany({
      where: { id, status: from },
      data: { ...data, status: to, reviewedById: reviewerId, reviewedAt: new Date() },
    })
    // findOne يرمي 404 إن لم يوجد الطلب أصلاً
    const current = await this.findOne(id)
    if (!count) throw new ConflictException(MSG_CONFLICT[action])
    return current
  }

  private async findOne(id: string): Promise<RegistrationItem> {
    const row = await this.prisma.customerRegistration.findUnique({
      where: { id },
      select: reviewSelect,
    })
    if (!row) throw new NotFoundException(MSG_NOT_FOUND)
    return (await this.withMatches([row]))[0]
  }

  /** استعلام واحد لكل الصفحة مهما كان عدد الطلبات */
  private async withMatches(rows: ReviewRow[]): Promise<RegistrationItem[]> {
    if (!rows.length) return []
    const variants = rows.map((r) => phoneVariants(r.phone))
    const customers = await this.prisma.customer.findMany({
      where: { phone: { in: [...new Set(variants.flat())] } },
      select: { id: true, name: true, phone: true },
      orderBy: { createdAt: 'asc' },
    })
    return rows.map((row, i) => ({
      ...row,
      matches: customers
        .filter((c) => c.phone && variants[i].includes(c.phone))
        .map(({ id, name }) => ({ id, name })),
    }))
  }
}
