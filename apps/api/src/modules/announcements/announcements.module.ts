import { Module } from '@nestjs/common'
import { CustomerInboxModule } from '../customer-inbox/customer-inbox.module'
import { SettingsModule } from '../settings/settings.module'
import { AnnouncementsController } from './announcements.controller'
import { AnnouncementsService } from './announcements.service'

@Module({
  imports: [CustomerInboxModule, SettingsModule],
  controllers: [AnnouncementsController],
  providers: [AnnouncementsService],
})
export class AnnouncementsModule {}
