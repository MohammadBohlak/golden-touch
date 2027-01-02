import { Module } from '@nestjs/common'
import { PushModule } from '../push/push.module'
import { SettingsModule } from '../settings/settings.module'
import { CustomerInboxPushService } from './customer-inbox-push.service'
import { CustomerInboxService } from './customer-inbox.service'
import { CustomerRemindersService } from './customer-reminders.service'

/** إشعارات الزبون: الجرس في صفحته وإشعار هاتفه — docs/CUSTOMER_NOTIFICATIONS_PLAN.md */
@Module({
  imports: [PushModule, SettingsModule],
  providers: [CustomerInboxService, CustomerInboxPushService, CustomerRemindersService],
  exports: [CustomerInboxService, CustomerInboxPushService],
})
export class CustomerInboxModule {}
