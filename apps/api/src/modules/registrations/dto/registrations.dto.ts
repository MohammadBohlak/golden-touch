import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { RegistrationStatus } from '@prisma/client'
import { Transform } from 'class-transformer'
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator'
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto'

/** REVIEWED = كل ما ليس معلّقاً (تبويب «تمت مراجعتها») */
export const LIST_STATUSES = [...Object.values(RegistrationStatus), 'REVIEWED'] as const
export type ListStatus = (typeof LIST_STATUSES)[number]

export class RegistrationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: LIST_STATUSES, default: 'PENDING' })
  @IsOptional()
  @IsIn(LIST_STATUSES, { message: 'حالة الطلب غير صالحة' })
  status: ListStatus = 'PENDING'
}

export class ApproveRegistrationDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'ربط بزبون موجود، ويجب أن يطابق هاتفه هاتف الطلب',
  })
  @IsOptional()
  @IsUUID(undefined, { message: 'الزبون المختار غير صالح' })
  customerId?: string

  @ApiPropertyOptional({
    description:
      'إنشاء زبون جديد ولو كان الهاتف مسجّلاً. تُرسَل بعد اختيار صريح فقط: جسم فارغ يُنشئ زبوناً إن لم يكن الهاتف مسجّلاً، وإلا 409 (code=PHONE_DUPLICATE).',
  })
  @IsOptional()
  @IsBoolean({ message: 'قيمة الاختيار غير صالحة' })
  createNew?: boolean

  @ApiPropertyOptional({
    description:
      'مع customerId فقط: اعتماد الاسم الذي كتبه الزبون بدل المسجّل. يتطلب customers.update. الغياب يُبقي الاسم المسجّل.',
  })
  @IsOptional()
  @IsBoolean({ message: 'قيمة اختيار الاسم غير صالحة' })
  useRequestName?: boolean
}

export class RejectRegistrationDto {
  @ApiProperty({ example: 'الرقم غير صحيح', description: 'يراه الزبون كما هو' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString({ message: 'سبب الرفض مطلوب' })
  @MinLength(3, { message: 'اكتب سبب الرفض (3 أحرف على الأقل)' })
  @MaxLength(200, { message: 'سبب الرفض طويل جداً' })
  reason: string
}
