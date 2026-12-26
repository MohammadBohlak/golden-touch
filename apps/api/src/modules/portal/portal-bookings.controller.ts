import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger'
import { type ApprovedSession, ApprovedCustomerRoute } from './approved-customer.decorator'
import { CurrentPortal } from './customer-route.decorator'
import { CreatePortalBookingDto, PortalAvailabilityDto } from './dto/portal-booking.dto'
import { PortalBookingsService } from './portal-bookings.service'

const MINUTE = 60_000
const BOOKING_SHAPE = '{ id, serviceName, startAt, endAt, durationMinutes, status, canCancel }'

/** حجز الزبون المقبول لنفسه (docs/CUSTOMER_BOOKING_PLAN.md): بلا مال، وبلا أي شيء عن غيره */
@ApiTags('portal')
@Controller('portal')
export class PortalBookingsController {
  constructor(private readonly bookings: PortalBookingsService) {}

  @ApprovedCustomerRoute(60, MINUTE)
  @Get('services')
  @ApiOperation({ summary: 'الخدمات المتاحة للحجز' })
  @ApiOkResponse({ description: '[{ id, name, durationMinutes }]' })
  services() {
    return this.bookings.services()
  }

  @ApprovedCustomerRoute(60, MINUTE)
  @Get('availability')
  @ApiOperation({
    summary: 'الأوقات المتاحة لخدمة في كل الأيام المسموحة',
    description:
      '{ timezone, durationMinutes, cancelLeadMinutes, days: [{ date, closed, times }] }. يوم مفتوح بلا أوقات = ممتلئ. يوم انتهى وقته لا يظهر.',
  })
  @ApiServiceUnavailableResponse({ description: 'code=BOOKING_DISABLED' })
  availability(@Query() query: PortalAvailabilityDto) {
    return this.bookings.availability(query.serviceId)
  }

  @ApprovedCustomerRoute(60, MINUTE)
  @Get('bookings')
  @ApiOperation({
    summary: 'مواعيد الزبون القادمة',
    description: `{ timezone, items: [${BOOKING_SHAPE}], lastServiceId, blocked? }. blocked = { code, message } حين لا يستطيع الحجز الآن: BOOKING_DISABLED أو BOOKING_LIMIT أو DAILY_LIMIT.`,
  })
  list(@CurrentPortal() session: ApprovedSession) {
    return this.bookings.list(session)
  }

  @ApprovedCustomerRoute(20, 10 * MINUTE)
  @Post('bookings')
  @ApiOperation({ summary: 'حجز موعد. requestId مكرر يعيد الحجز نفسه' })
  @ApiCreatedResponse({ description: BOOKING_SHAPE })
  @ApiConflictResponse({ description: 'code=SLOT_TAKEN أو BOOKING_LIMIT أو DAILY_LIMIT' })
  @ApiServiceUnavailableResponse({ description: 'code=BOOKING_DISABLED' })
  create(@CurrentPortal() session: ApprovedSession, @Body() dto: CreatePortalBookingDto) {
    return this.bookings.create(session, dto)
  }

  @ApprovedCustomerRoute(20, 10 * MINUTE)
  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'إلغاء موعد حجزه الزبون بنفسه (يعمل والحجز متوقف)' })
  @ApiOkResponse({ description: BOOKING_SHAPE })
  @ApiConflictResponse({
    description: 'code=CANCEL_TOO_LATE أو NOT_CANCELLABLE أو BOOKING_CHANGED',
  })
  cancel(@CurrentPortal() session: ApprovedSession, @Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.cancel(session, id)
  }
}
