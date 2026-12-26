import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator'
import { IsInstant } from '../../../common/validators/is-instant.validator'

/** يرفض رموز التحكّم (ومنها \0 الذي ترفضه القاعدة) وقلب اتجاه النص، ويسمح بسطر جديد */
const PLAIN_TEXT = /^(?:[^\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]|[\n\r\t])*$/u

export class PortalAvailabilityDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'اختر الخدمة' })
  serviceId: string
}

/** لا حقل غيرها: whitelist يحذف أي customerId أو price أو durationMinutes يُرسَل */
export class CreatePortalBookingDto {
  @ApiProperty({
    format: 'uuid',
    description: 'يولّده الجهاز لكل محاولة حجز. إعادة الإرسال به تعيد الحجز نفسه',
  })
  @IsUUID('all', { message: 'معرّف الطلب غير صالح' })
  requestId: string

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'اختر الخدمة' })
  serviceId: string

  @ApiProperty({ example: '2026-12-26T13:00:00.000Z', description: 'وقت من times في availability' })
  @IsInstant({ message: 'اختر وقت الموعد' })
  startAt: string

  @ApiPropertyOptional({ maxLength: 300 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString({ message: 'الملاحظة غير صالحة' })
  @MaxLength(300, { message: 'الملاحظة طويلة جداً' })
  @Matches(PLAIN_TEXT, { message: 'الملاحظة تحوي رموزاً غير مسموحة' })
  notes?: string
}
