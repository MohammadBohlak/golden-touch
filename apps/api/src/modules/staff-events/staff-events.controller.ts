import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common'
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { RequirePermissions } from '../../common/decorators/permissions.decorator'
import type { AuthUser } from '../../common/types/auth-user'
import { SeenEventsDto } from './dto/staff-events.dto'
import { StaffEventsService } from './staff-events.service'

@ApiTags('staff-events')
@ApiCookieAuth()
@Controller('staff-events')
@RequirePermissions('notifications.receive', 'bookings.read')
export class StaffEventsController {
  constructor(private readonly events: StaffEventsService) {}

  @Get('new')
  @ApiOperation({
    summary: 'حجوزات الزبائن وإلغاءاتهم التي لم يرها الموظف بعد',
    description:
      '{ items: [{ id, type, createdAt, booking }], total }. الأقدم أولاً وبحد أقصى 20. type: CUSTOMER_BOOKING_CREATED أو CUSTOMER_BOOKING_CANCELLED. الحجز بلا سعر لمن لا يملك finance.read، وبلا مواعيد ما قبل اليوم لمن لا يملك bookings.history.',
  })
  findNew(@CurrentUser() user: AuthUser) {
    return this.events.findNew(user)
  }

  @Post('seen')
  @HttpCode(200)
  @ApiOperation({ summary: 'تعليم الأحداث حتى وقت معيّن كمقروءة للموظف وحده' })
  seen(@Body() dto: SeenEventsDto, @CurrentUser() user: AuthUser) {
    return this.events.markSeen(user.id, new Date(dto.upTo))
  }
}
