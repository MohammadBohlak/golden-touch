import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CustomerInboxService } from '../customer-inbox/customer-inbox.service'
import { parseCursor } from '../customer-inbox/inbox.calc'
import { type ApprovedSession, ApprovedCustomerRoute } from './approved-customer.decorator'
import { CurrentPortal } from './customer-route.decorator'
import { NotificationsQueryDto, ReadAllDto } from './dto/portal-notification.dto'

const MINUTE = 60_000
const UNREAD = { description: '{ unread } العدد بعد التعليم' }

/** جرس الزبون المقبول (docs/CUSTOMER_NOTIFICATIONS_PLAN.md). القراءة للزبون لا للجهاز */
@ApiTags('portal')
@Controller('portal/notifications')
export class PortalNotificationsController {
  constructor(private readonly inbox: CustomerInboxService) {}

  @ApprovedCustomerRoute(60, MINUTE)
  @Get()
  @ApiOperation({
    summary: 'إشعارات الزبون، الأحدث أولاً (20 في الصفحة)',
    description:
      '{ items: [{ id, type, title, body, url, createdAt, read }], unread, next }. type: ANNOUNCEMENT أو BOOKING_CHANGED أو BOOKING_REMINDER. url مسار داخلي. next تُمرَّر في before لجلب الأقدم، وnull = لا أقدم.',
  })
  list(@CurrentPortal() session: ApprovedSession, @Query() query: NotificationsQueryDto) {
    return this.inbox.list(session.customerId, parseCursor(query.before))
  }

  @ApprovedCustomerRoute(60, MINUTE)
  @Get('unread-count')
  @ApiOperation({ summary: 'عدد غير المقروء (للجرس)' })
  @ApiOkResponse({ description: '{ unread }' })
  async unreadCount(@CurrentPortal() session: ApprovedSession) {
    return { unread: await this.inbox.unread(session.customerId) }
  }

  @ApprovedCustomerRoute(20, MINUTE)
  @Post('read-all')
  @HttpCode(200)
  @ApiOperation({ summary: 'تعليم كل ما عُرض كمقروء. ما وصل بعد upTo يبقى غير مقروء' })
  @ApiOkResponse(UNREAD)
  readAll(@CurrentPortal() session: ApprovedSession, @Body() dto: ReadAllDto) {
    return this.inbox.markAllRead(session.customerId, new Date(dto.upTo))
  }

  @ApprovedCustomerRoute(120, MINUTE)
  @Post(':id/read')
  @HttpCode(200)
  @ApiOperation({ summary: 'تعليم إشعار كمقروء (تكراره بلا أثر)' })
  @ApiOkResponse(UNREAD)
  @ApiNotFoundResponse({ description: 'غير موجود، أو لزبون آخر' })
  read(@CurrentPortal() session: ApprovedSession, @Param('id', ParseUUIDPipe) id: string) {
    return this.inbox.markRead(session.customerId, id)
  }
}
