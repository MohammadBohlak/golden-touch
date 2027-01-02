import { ApiProperty } from '@nestjs/swagger'
import { IsNumber, Max, Min } from 'class-validator'

const LATITUDE = { message: 'خط العرض غير صالح' }
const LONGITUDE = { message: 'خط الطول غير صالح' }

export class CoordinatesDto {
  @ApiProperty({ example: 33.5138, minimum: -90, maximum: 90 })
  @IsNumber({}, LATITUDE)
  @Min(-90, LATITUDE)
  @Max(90, LATITUDE)
  latitude: number

  @ApiProperty({ example: 36.2765, minimum: -180, maximum: 180 })
  @IsNumber({}, LONGITUDE)
  @Min(-180, LONGITUDE)
  @Max(180, LONGITUDE)
  longitude: number
}
