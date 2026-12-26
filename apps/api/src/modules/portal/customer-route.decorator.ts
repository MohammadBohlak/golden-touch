import {
  applyDecorators,
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
  UseGuards,
} from '@nestjs/common'
import { ApiUnauthorizedResponse } from '@nestjs/swagger'
import { IS_CUSTOMER_KEY } from '../../common/decorators/public.decorator'
import { CustomerGuard, PortalRequest } from './customer.guard'

/**
 * مسار لجلسة الزبون: يتجاوز حارس الطاقم ويركّب CustomerGuard معاً — العلامة وحدها تفتح المسار للجميع،
 * فلا تُستعمل منفصلة (يثبّته staff-surface.spec.ts).
 */
export const CustomerRoute = () =>
  applyDecorators(
    SetMetadata(IS_CUSTOMER_KEY, true),
    UseGuards(CustomerGuard),
    ApiUnauthorizedResponse({ description: 'لا جلسة زبون على هذا الجهاز' }),
  )

export const CurrentPortal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<PortalRequest>().portal,
)
