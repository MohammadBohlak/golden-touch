import { ApiProperty } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator'
import { IsDialablePhone } from '../../../common/validators/is-dialable-phone.validator'

/**
 * حروف وأرقام ومسافات و . ' - فقط. النص من زائر مجهول ويظهر للطاقم في القائمة والإشعار،
 * فلا روابط ولا رموز تحكّم باتجاه النص تغيّر شكله.
 */
const NAME_PATTERN = /^[\p{L}\p{M}\p{N} .'’-]+$/u
const HAS_LETTER = /\p{L}/u

const cleanName = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value)

/**
 * «٠٩٩» و«099» كلمة مرور واحدة: لوحة مفاتيح جهاز آخر قد تكتب الأرقام بصيغة أخرى.
 * المسافات تبقى كما هي.
 */
const cleanPassword = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .normalize('NFC')
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    : value

const PHONE_MESSAGE = 'اكتب رقم الهاتف كاملاً، مثل 0991234567'

/** تعديل طلب مرفوض. لا حقل غيرهما: whitelist يحذف أي customerId أو status يُرسَل */
export class RegistrationDto {
  @ApiProperty({ example: 'أحمد العلي' })
  @Transform(cleanName)
  @IsString({ message: 'الاسم مطلوب' })
  @MinLength(2, { message: 'الاسم قصير جداً' })
  @MaxLength(80, { message: 'الاسم طويل جداً' })
  @Matches(NAME_PATTERN, { message: 'الاسم يحوي رموزاً غير مسموحة' })
  @Matches(HAS_LETTER, { message: 'اكتب اسمك بالحروف' })
  name: string

  @ApiProperty({ example: '0991234567' })
  @Transform(trim)
  @IsDialablePhone({ message: PHONE_MESSAGE })
  phone: string
}

export class CreateRegistrationDto extends RegistrationDto {
  @ApiProperty({ example: 'password', minLength: 8 })
  @Transform(cleanPassword)
  @IsString({ message: 'كلمة المرور مطلوبة' })
  @MinLength(8, { message: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل' })
  @MaxLength(72, { message: 'كلمة المرور طويلة جداً' })
  password: string
}

export class CustomerLoginDto {
  @ApiProperty({ example: '0991234567' })
  @Transform(trim)
  @IsDialablePhone({ message: PHONE_MESSAGE })
  phone: string

  @ApiProperty({ example: 'password' })
  @Transform(cleanPassword)
  @IsString({ message: 'كلمة المرور مطلوبة' })
  @IsNotEmpty({ message: 'كلمة المرور مطلوبة' })
  @MaxLength(128, { message: 'كلمة المرور طويلة جداً' })
  password: string
}
