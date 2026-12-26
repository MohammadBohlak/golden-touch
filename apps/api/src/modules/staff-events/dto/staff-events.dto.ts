import { ApiProperty } from '@nestjs/swagger'
import { IsInstant } from '../../../common/validators/is-instant.validator'

export class SeenEventsDto {
  @ApiProperty({
    example: '2026-12-24T13:00:00.000Z',
    description: 'createdAt لآخر حدث معروض فعلاً',
  })
  @IsInstant({ message: 'وقت آخر حدث غير صالح' })
  upTo: string
}
