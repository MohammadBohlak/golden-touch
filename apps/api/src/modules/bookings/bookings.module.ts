import { Module } from '@nestjs/common'
import { CustomerNoticesModule } from '../customer-notices/customer-notices.module'
import { SettingsModule } from '../settings/settings.module'
import { BookingsController } from './bookings.controller'
import { BookingsService } from './bookings.service'

@Module({
  imports: [SettingsModule, CustomerNoticesModule],
  controllers: [BookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
