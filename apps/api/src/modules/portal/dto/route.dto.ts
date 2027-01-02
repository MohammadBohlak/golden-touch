import { ApiProperty } from '@nestjs/swagger'
import { IsIn } from 'class-validator'
import { CoordinatesDto } from '../../../common/dto/coordinates.dto'
import { ROUTE_MODES, type RouteMode } from '../shop-route.calc'

export class RouteDto extends CoordinatesDto {
  @ApiProperty({ enum: ROUTE_MODES, example: 'foot', description: 'foot = مشياً، car = بالسيارة' })
  @IsIn(ROUTE_MODES, { message: 'وسيلة التنقل غير مدعومة' })
  mode: RouteMode
}
