import { Module } from '@nestjs/common'
import { PushModule } from '../push/push.module'
import { SettingsModule } from '../settings/settings.module'
import { StaffEventPushService } from './staff-event-push.service'
import { StaffEventsController } from './staff-events.controller'
import { StaffEventsService } from './staff-events.service'

/** أحداث حجوزات الزبائن: إشعار الهاتف وشريط الشاشة الرئيسية — docs/CUSTOMER_BOOKING_PLAN.md */
@Module({
  imports: [PushModule, SettingsModule],
  controllers: [StaffEventsController],
  providers: [StaffEventsService, StaffEventPushService],
  exports: [StaffEventsService, StaffEventPushService],
})
export class StaffEventsModule {}
