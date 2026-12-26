import { Module } from '@nestjs/common'
import { PortalModule } from '../portal/portal.module'
import { RegistrationsController } from './registrations.controller'
import { RegistrationsService } from './registrations.service'

/** مراجعة طلبات تسجيل الزبائن (للطاقم) — docs/CUSTOMER_PORTAL_PLAN.md */
@Module({
  imports: [PortalModule],
  controllers: [RegistrationsController],
  providers: [RegistrationsService],
})
export class RegistrationsModule {}
