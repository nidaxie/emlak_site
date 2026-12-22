import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
  Validate,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';

export const ADMIN_MAP_EVENT_LIMIT = 1000;
export const ADMIN_MAP_EVENT_MAX = 2000;

/** Üst/sağ sınır alt/sol sınırdan büyük olmalıdır. */
@ValidatorConstraint({ name: 'greaterThanField', async: false })
class GreaterThanField implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments) {
    const other = (args.object as Record<string, unknown>)[
      args.constraints[0] as string
    ];
    return typeof value === 'number' && value > Number(other);
  }

  defaultMessage(args: ValidationArguments) {
    return `${args.property}, ${args.constraints[0]} değerinden büyük olmalıdır.`;
  }
}

/** Yönetim haritalarının görünür alanı (WGS84). Bütün alanlar zorunludur. */
export class MapBoundsDto {
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  minLat!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  @Validate(GreaterThanField, ['minLat'])
  maxLat!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  minLng!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  @Validate(GreaterThanField, ['minLng'])
  maxLng!: number;
}

export class AdminMapEventsDto extends MapBoundsDto {
  /** 0 = bütün büyüklükler. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(10)
  minMagnitude?: number;

  /** Katalog bitişinden geriye yıl; verilmezse bütün dönem. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 5, 10, 30])
  years?: number;

  @IsOptional()
  @IsIn(['AFAD', 'USGS'])
  provider?: 'AFAD' | 'USGS';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ADMIN_MAP_EVENT_MAX)
  limit?: number;
}

export class AdminMapFaultsDto extends MapBoundsDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(22)
  zoom!: number;
}
