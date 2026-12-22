import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { MapBoundsDto } from '../../hazards/dto/admin-earthquake-map.dto';

/** Yönetim haritasının hizmet katmanları → endekste puanlanan türler. */
export const SERVICE_LAYERS = {
  health: ['hospital', 'family_health_center', 'pharmacy', 'emergency_station'],
  transport: ['transit_stop'],
  education: ['primary_school', 'middle_school', 'high_school'],
  green: ['park', 'playground'],
  daily: ['grocery', 'street_market', 'banking'],
  fuel: ['fuel_station'],
  worship: ['worship_place'],
} as const;
export type ServiceLayer = keyof typeof SERVICE_LAYERS;

export const ADMIN_SERVICE_POINT_LIMIT = 2000;

export class AdminServicePointsDto extends MapBoundsDto {
  /** Virgülle ayrılmış katmanlar. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',') : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsIn(Object.keys(SERVICE_LAYERS), { each: true })
  layers!: ServiceLayer[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_SERVICE_POINT_LIMIT)
  limit?: number;
}
