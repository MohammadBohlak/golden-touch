import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { AnnouncementAudience } from '@prisma/client'
import { Transform } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator'
import { BODY_MAX, cleanBody, cleanTitle, TITLE_MAX } from '../../customer-inbox/inbox.calc'

/** يبقى جسم الطلب تحت حد الخادم (100 كيلوبايت)؛ ولأكثر منهم «كل الزبائن» */
const MAX_SELECTED = 2000

const clean =
  (fn: (value: string) => string) =>
  ({ value }: { value: unknown }) =>
    typeof value === 'string' ? fn(value) : value

export class CreateAnnouncementDto {
  @ApiProperty({
    format: 'uuid',
    description: 'معرّف يولّده الجهاز لكل إشعار: إعادة الإرسال به تعيد الأول ولا ترسل ثانية',
  })
  @IsUUID(undefined, { message: 'معرّف الإرسال غير صالح' })
  requestId: string

  @ApiProperty({ example: 'عطلة يوم الخميس', maxLength: TITLE_MAX })
  @Transform(clean(cleanTitle))
  @IsString({ message: 'العنوان مطلوب' })
  @IsNotEmpty({ message: 'العنوان مطلوب' })
  @MaxLength(TITLE_MAX, { message: `العنوان لا يتجاوز ${TITLE_MAX} حرفاً` })
  title: string

  @ApiProperty({ example: 'الصالون مغلق يوم الخميس، ونعود يوم الجمعة.', maxLength: BODY_MAX })
  @Transform(clean(cleanBody))
  @IsString({ message: 'نص الإشعار مطلوب' })
  @IsNotEmpty({ message: 'نص الإشعار مطلوب' })
  @MaxLength(BODY_MAX, { message: `نص الإشعار لا يتجاوز ${BODY_MAX} حرف` })
  body: string

  @ApiProperty({
    enum: AnnouncementAudience,
    description: 'ALL = كل أصحاب الحسابات المقبولة، SELECTED = المذكورون في customerIds',
  })
  @IsEnum(AnnouncementAudience, { message: 'حدّد لمن يُرسَل الإشعار' })
  audience: AnnouncementAudience

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'مع SELECTED فقط. من أُوقف حسابه منهم لا يصله شيء ولا يُحسب في recipients',
  })
  @ValidateIf((dto: CreateAnnouncementDto) => dto.audience === 'SELECTED')
  @IsArray({ message: 'اختر زبوناً واحداً على الأقل' })
  @ArrayNotEmpty({ message: 'اختر زبوناً واحداً على الأقل' })
  @ArrayMaxSize(MAX_SELECTED, { message: 'العدد كبير، أرسل إلى كل الزبائن' })
  @IsUUID(undefined, { each: true, message: 'أحد الزبائن المختارين غير صالح' })
  customerIds?: string[]
}
