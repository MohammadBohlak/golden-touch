import { Module } from '@nestjs/common'
import { CustomerNoticesModule } from '../customer-notices/customer-notices.module'
import { PushModule } from '../push/push.module'
import { SettingsModule } from '../settings/settings.module'
import { StaffEventsModule } from '../staff-events/staff-events.module'
import { CustomerLoginService } from './customer-login.service'
import { CustomerPushService } from './customer-push.service'
import { CustomerGuard } from './customer.guard'
import { PortalBookingsController } from './portal-bookings.controller'
import { PortalBookingsService } from './portal-bookings.service'
import { PortalController } from './portal.controller'
import { PortalService } from './portal.service'
import { PortalSessionService } from './portal-session.service'

/** بوابة الزبون: التسجيل وجلسته، وحجزه لنفسه — docs/CUSTOMER_PORTAL_PLAN.md وCUSTOMER_BOOKING_PLAN.md */
@Module({
  imports: [SettingsModule, PushModule, StaffEventsModule, CustomerNoticesModule],
  controllers: [PortalController, PortalBookingsController],
  providers: [
    PortalService,
    PortalBookingsService,
    PortalSessionService,
    CustomerLoginService,
    CustomerPushService,
    CustomerGuard,
  ],
  exports: [PortalSessionService, CustomerPushService, CustomerGuard],
})
export class PortalModule {}
