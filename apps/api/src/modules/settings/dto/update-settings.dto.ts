import { ApiPropertyOptional } from '@nestjs/swagger'
import { Transform, Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'
import { CoordinatesDto } from '../../../common/dto/coordinates.dto'
import { IsDialablePhone } from '../../../common/validators/is-dialable-phone.validator'
import { TIME_PATTERN } from '../../../common/validators/is-date-only.validator'
import { REMINDER_OPTIONS } from '../../customer-inbox/inbox.calc'

export const SLOT_OPTIONS = [5, 10, 15, 20, 30, 60]

export class UpdateSettingsDto {
  @ApiPropertyOptional({ example: 'Golden Touch' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'اسم الصالون مطلوب' })
  @MaxLength(60)
  shopName?: string

  @ApiPropertyOptional({ example: '10:00' })
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'وقت بداية الدوام يجب أن يكون بصيغة HH:mm' })
  openTime?: string

  @ApiPropertyOptional({
    example: '22:00',
    description: 'إن كان أصغر من البداية فهو بعد منتصف الليل',
  })
  @IsOptional()
  @Matches(TIME_PATTERN, { message: 'وقت نهاية الدوام يجب أن يكون بصيغة HH:mm' })
  closeTime?: string

  @ApiPropertyOptional({ enum: SLOT_OPTIONS, example: 15 })
  @IsOptional()
  @Type(() => Number)
  @IsIn(SLOT_OPTIONS, { message: 'دقة المواعيد غير مدعومة' })
  slotMinutes?: number

  @ApiPropertyOptional({ example: 'Asia/Damascus' })
  @IsOptional()
  @IsString()
  timezone?: string

  @ApiPropertyOptional({ type: [Number], example: [5], description: '0 = الأحد … 6 = السبت' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(6, { message: 'لا يمكن أن تكون كل الأيام عطلة' })
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  daysOff?: number[]

  @ApiPropertyOptional({ description: 'فتح بوابة تسجيل الزبائن أو إغلاقها' })
  @IsOptional()
  @IsBoolean({ message: 'قيمة تفعيل البوابة غير صالحة' })
  customerPortalEnabled?: boolean

  @ApiPropertyOptional({
    description: 'حجز الزبائن المقبولين لأنفسهم. الإغلاق يمنع الحجز الجديد فقط',
  })
  @IsOptional()
  @IsBoolean({ message: 'قيمة تفعيل الحجز غير صالحة' })
  customerBookingEnabled?: boolean

  @ApiPropertyOptional({
    enum: REMINDER_OPTIONS,
    example: 30,
    description: 'تذكير الزبون صاحب الحساب قبل موعده بالدقائق؛ 0 = متوقف',
  })
  @IsOptional()
  @IsIn(REMINDER_OPTIONS, { message: 'مدة التذكير غير مدعومة' })
  customerReminderMinutes?: number

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '0991234567',
    description: 'رقم واتساب لطلبات التسجيل، يراه كل من يقدّم طلباً. فارغ أو null = لا يظهر الزر',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsOptional()
  @IsDialablePhone({ message: 'اكتب رقم واتساب كاملاً، مثل 0991234567 أو +963991234567' })
  portalWhatsapp?: string | null

  @ApiPropertyOptional({
    type: CoordinatesDto,
    nullable: true,
    description: 'موقع الصالون، يراه الجميع بلا دخول. null = إزالته',
  })
  @IsOptional()
  @IsObject({ message: 'موقع الصالون غير صالح' })
  @ValidateNested()
  @Type(() => CoordinatesDto)
  location?: CoordinatesDto | null
}
