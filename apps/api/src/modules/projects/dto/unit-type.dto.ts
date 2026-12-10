import { Transform } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { trimValue } from '../../../common/dto/trim';
import { normalizeDecimal } from '../../properties/property-rules';

const notNull = (_object: unknown, value: unknown) => value !== null;
const decimal2 = ({ value }: { value: unknown }) =>
  value === null || value === undefined ? value : normalizeDecimal(value, 2);

export class UpdateUnitTypeDto {
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  rooms?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  livingRooms?: number;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  grossAreaMinM2?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  grossAreaMaxM2?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  netAreaMinM2?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  netAreaMaxM2?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  totalUnits?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  availableUnits?: number;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  minPrice?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  maxPrice?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(trimValue)
  @IsString()
  @MaxLength(1000)
  description?: string | null;
}

export class CreateUnitTypeDto {
  @Transform(trimValue)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsInt()
  @Min(0)
  @Max(50)
  rooms!: number;

  @IsInt()
  @Min(0)
  @Max(20)
  livingRooms!: number;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  grossAreaMinM2?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  grossAreaMaxM2?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  netAreaMinM2?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  netAreaMaxM2?: string | null;

  @IsInt()
  @Min(1)
  @Max(100000)
  totalUnits!: number;

  @IsInt()
  @Min(0)
  @Max(100000)
  availableUnits!: number;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  minPrice?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(decimal2)
  @Matches(/^\d+\.\d{2}$/)
  maxPrice?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(trimValue)
  @IsString()
  @MaxLength(1000)
  description?: string | null;
}

export class OrderIdsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  ids!: string[];
}
