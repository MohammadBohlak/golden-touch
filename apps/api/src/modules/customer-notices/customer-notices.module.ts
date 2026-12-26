import { Module } from '@nestjs/common'
import { PushModule } from '../push/push.module'
import { SettingsModule } from '../settings/settings.module'
import { CustomerNoticesService } from './customer-notices.service'

/** إشعار الزبون حين يلغي الصالون موعده أو ينقله — docs/CUSTOMER_BOOKING_PLAN.md (المرحلة 6) */
@Module({
  imports: [PushModule, SettingsModule],
  providers: [CustomerNoticesService],
  exports: [CustomerNoticesService],
})
export class CustomerNoticesModule {}
