import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common'
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger'
import { CurrentUser } from '../../common/decorators/current-user.decorator'
import { RequirePermissions } from '../../common/decorators/permissions.decorator'
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto'
import type { AuthUser } from '../../common/types/auth-user'
import { AnnouncementsService } from './announcements.service'
import { CreateAnnouncementDto } from './dto/announcement.dto'

/** إشعارات يكتبها المدير للزبائن — docs/CUSTOMER_NOTIFICATIONS_PLAN.md (المرحلة 4) */
@ApiTags('announcements')
@ApiCookieAuth()
@Controller('announcements')
@RequirePermissions('announcements.manage')
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  @ApiOperation({
    summary: 'ما أُرسل سابقاً، الأحدث أولاً',
    description: 'read: كم زبوناً قرأه، وnull لما سُحب أو مضى عليه 90 يوماً.',
  })
  findAll(@Query() query: PaginationQueryDto) {
    return this.announcements.findAll(query)
  }

  @Get('audience')
  @ApiOperation({
    summary: 'الزبائن أصحاب الحسابات المقبولة، وما بقي من إرسالات اليوم',
    description: 'push: له جهاز مفعّلة عليه الإشعارات. من ليس له يجد الإشعار في صفحته.',
  })
  audience() {
    return this.announcements.audience()
  }

  @Post()
  @ApiOperation({ summary: 'إرسال إشعار: إلى الجرس فوراً، وإلى الهواتف بعده' })
  @ApiBadRequestResponse({ description: 'حقل غير صالح، أو لا مستلمين (code=NO_RECIPIENTS)' })
  @ApiConflictResponse({ description: 'بلغ حد اليوم (code=DAILY_LIMIT)' })
  create(@Body() dto: CreateAnnouncementDto, @CurrentUser() user: AuthUser) {
    return this.announcements.create(dto, user.id)
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiOperation({ summary: 'سحب الإشعار من الجرس. ما ظهر على الهواتف لا يُسترد' })
  @ApiNotFoundResponse({ description: 'الإشعار غير موجود' })
  withdraw(@Param('id', ParseUUIDPipe) id: string) {
    return this.announcements.withdraw(id)
  }
}
