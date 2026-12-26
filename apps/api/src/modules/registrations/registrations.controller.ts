import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { RequirePermissions } from '../../common/decorators/permissions.decorator'
import type { AuthUser } from '../../common/types/auth-user'
import {
  ApproveRegistrationDto,
  RegistrationsQueryDto,
  RejectRegistrationDto,
} from './dto/registrations.dto'
import { RegistrationsService } from './registrations.service'

@ApiTags('registrations')
@ApiCookieAuth()
@Controller('registrations')
@RequirePermissions('registrations.review')
export class RegistrationsController {
  constructor(private readonly registrations: RegistrationsService) {}

  @Get()
  @ApiOperation({
    summary: 'طلبات تسجيل الزبائن (المعلّقة افتراضياً)',
    description: 'matches: الزبائن المسجّلون بهاتف الطلب نفسه بأي صيغة (0 / 963 / +963 / 00963).',
  })
  findAll(@Query() query: RegistrationsQueryDto) {
    return this.registrations.findAll(query)
  }

  @Get('pending-count')
  @ApiOperation({ summary: 'عدد الطلبات المعلّقة (شارة القائمة)' })
  pendingCount() {
    return this.registrations.pendingCount()
  }

  @Post(':id/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'قبول الطلب: ربط بزبون موجود أو إنشاء زبون جديد' })
  @ApiBadRequestResponse({ description: 'هاتف الزبون المختار لا يطابق هاتف الطلب' })
  @ApiForbiddenResponse({ description: 'useRequestName بلا الصلاحية customers.update' })
  @ApiConflictResponse({
    description:
      'راجعه موظف آخر، أو الهاتف مسجّل بلا اختيار صريح (code=PHONE_DUPLICATE مع data.customers)',
  })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveRegistrationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.registrations.approve(id, dto, user)
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiOperation({ summary: 'رفض الطلب بسبب يراه الزبون' })
  @ApiConflictResponse({ description: 'راجعه موظف آخر' })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectRegistrationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.registrations.reject(id, dto.reason, user.id)
  }

  @Post(':id/revoke')
  @HttpCode(200)
  @ApiOperation({ summary: 'إيقاف وصول زبون مقبول من كل أجهزته. سجلّه وحجوزاته لا تُمسّ' })
  @ApiConflictResponse({ description: 'الطلب ليس مقبولاً' })
  revoke(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.registrations.revoke(id, user.id)
  }
}
