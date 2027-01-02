import { Module } from '@nestjs/common'
import { CustomerInboxModule } from '../customer-inbox/customer-inbox.module'
import { SettingsModule } from '../settings/settings.module'
import { CustomerNoticesService } from './customer-notices.service'

/** إشعار الزبون حين يلغي الصالون موعده أو ينقله — docs/CUSTOMER_BOOKING_PLAN.md (المرحلة 6) */
@Module({
  imports: [CustomerInboxModule, SettingsModule],
  providers: [CustomerNoticesService],
  exports: [CustomerNoticesService],
})
export class CustomerNoticesModule {}
