import { Module } from '@nestjs/common'
import { SettingsModule } from '../settings/settings.module'
import { PushAlertService } from './push-alert.service'
import { PushSenderService } from './push-sender.service'
import { PushController } from './push.controller'
import { PushService } from './push.service'
import { StaffPushService } from './staff-push.service'

/** Web Push: قناة الإرسال، وإشعارات الطاقم (المواعيد وطلبات التسجيل) — docs/PUSH_NOTIFICATIONS_PLAN.md */
@Module({
  imports: [SettingsModule],
  controllers: [PushController],
  providers: [PushService, PushSenderService, PushAlertService, StaffPushService],
  exports: [PushService, PushSenderService, StaffPushService],
})
export class PushModule {}
