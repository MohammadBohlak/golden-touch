import { Module } from '@nestjs/common'
import { CustomerInboxModule } from '../customer-inbox/customer-inbox.module'
import { CustomerNoticesModule } from '../customer-notices/customer-notices.module'
import { PushModule } from '../push/push.module'
import { SettingsModule } from '../settings/settings.module'
import { StaffEventsModule } from '../staff-events/staff-events.module'
import { CustomerLoginService } from './customer-login.service'
import { CustomerPushService } from './customer-push.service'
import { CustomerGuard } from './customer.guard'
import { PortalBookingsController } from './portal-bookings.controller'
import { PortalBookingsService } from './portal-bookings.service'
import { PortalNotificationsController } from './portal-notifications.controller'
import { PortalController } from './portal.controller'
import { PortalService } from './portal.service'
import { PortalSessionService } from './portal-session.service'
import { ShopRouteService } from './shop-route.service'

/**
 * بوابة الزبون: التسجيل وجلسته، وحجزه لنفسه، وإشعاراته — docs/CUSTOMER_PORTAL_PLAN.md
 * وCUSTOMER_BOOKING_PLAN.md وCUSTOMER_NOTIFICATIONS_PLAN.md
 */
@Module({
  imports: [
    SettingsModule,
    PushModule,
    StaffEventsModule,
    CustomerNoticesModule,
    CustomerInboxModule,
  ],
  controllers: [PortalController, PortalBookingsController, PortalNotificationsController],
  providers: [
    PortalService,
    PortalBookingsService,
    PortalSessionService,
    CustomerLoginService,
    CustomerPushService,
    CustomerGuard,
    ShopRouteService,
  ],
  exports: [PortalSessionService, CustomerPushService, CustomerGuard],
})
export class PortalModule {}
