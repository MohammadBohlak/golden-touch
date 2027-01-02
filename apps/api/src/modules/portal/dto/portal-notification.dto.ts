import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  IsOptional,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator'
import { IsInstant } from '../../../common/validators/is-instant.validator'
import { parseCursor } from '../../customer-inbox/inbox.calc'

@ValidatorConstraint({ name: 'isInboxCursor' })
class IsInboxCursor implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return parseCursor(value) !== null
  }
}

export class NotificationsQueryDto {
  @ApiPropertyOptional({ description: 'قيمة next من الصفحة السابقة كما هي' })
  @IsOptional()
  @Validate(IsInboxCursor, { message: 'موضع الصفحة غير صالح' })
  before?: string
}

export class ReadAllDto {
  @ApiProperty({
    example: '2027-01-02T13:00:00.000Z',
    description: 'createdAt لأحدث إشعار معروض فعلاً',
  })
  @IsInstant({ message: 'وقت آخر إشعار غير صالح' })
  upTo: string
}
