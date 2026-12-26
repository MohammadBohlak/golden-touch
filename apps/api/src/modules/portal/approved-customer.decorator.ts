import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { ApiForbiddenResponse, ApiTooManyRequestsResponse } from '@nestjs/swagger'
import { ThrottlerException, ThrottlerStorage } from '@nestjs/throttler'
import type { PortalRequest } from './customer.guard'
import { CustomerRoute } from './customer-route.decorator'
import type { PortalSession } from './portal-session.service'

const LIMIT_KEY = 'customerLimit'

interface CustomerLimit {
  limit: number
  ttlMs: number
}

/** جلسة زبون مقبول: له سجلّ زبون دائماً */
export type ApprovedSession = PortalSession & { customerId: string }

/** يعمل بعد CustomerGuard: القبول وحده يفتح الحجز، والموقوف يُمنع من الطلب التالي مباشرة */
@Injectable()
export class ApprovedCustomerGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const session = context.switchToHttp().getRequest<PortalRequest>().portal
    if (session?.status === 'APPROVED' && session.customerId) return true
    throw new ForbiddenException('الحجز متاح بعد قبول تسجيلك')
  }
}

/**
 * حدّ المحاولات **لكل زبون** مهما كان عدد أجهزته. الحدّ العام يعمل قبل معرفة الزبون فيحسب بالعنوان،
 * ومشتركو شبكة موبايل واحدة قد يظهرون بعنوان واحد.
 */
@Injectable()
export class CustomerLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ThrottlerStorage) private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler()
    const { limit, ttlMs } = this.reflector.get<CustomerLimit>(LIMIT_KEY, handler)
    const { customerId } = context.switchToHttp().getRequest<PortalRequest>()
      .portal as ApprovedSession
    const key = `customer:${customerId}:${handler.name}`
    const { isBlocked } = await this.storage.increment(key, ttlMs, limit, ttlMs, 'customer')
    if (isBlocked) throw new ThrottlerException()
    return true
  }
}

/** مسار لزبون مقبول وحده، بحدّ محاولات لحسابه */
export const ApprovedCustomerRoute = (limit: number, ttlMs: number) =>
  applyDecorators(
    CustomerRoute(),
    SetMetadata(LIMIT_KEY, { limit, ttlMs } satisfies CustomerLimit),
    UseGuards(ApprovedCustomerGuard, CustomerLimitGuard),
    ApiForbiddenResponse({ description: 'التسجيل غير مقبول أو أُوقف' }),
    ApiTooManyRequestsResponse({ description: 'محاولات كثيرة من هذا الحساب' }),
  )
