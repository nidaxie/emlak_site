import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ACCESS_CLASSES } from '../analysis/service-access-scoring';

const STATUSES = [
  'COMPLETED',
  'PARTIAL_DATA',
  'INSUFFICIENT_DATA',
  'STALE',
  'DATA_UNAVAILABLE',
] as const;
const SORTS = [
  'name',
  'district',
  'score',
  'coverage',
  'calculatedAt',
] as const;

export class ListNeighborhoodAnalysesDto {
  @IsOptional()
  @IsUUID('all')
  districtId?: string;

  /** Mahalle adında arama (Türkçe karakter ve büyük/küçük harf duyarsız). */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @IsOptional()
  @IsIn([...STATUSES])
  status?: (typeof STATUSES)[number];

  @IsOptional()
  @IsIn(ACCESS_CLASSES.map((c) => c.key))
  accessClass?: string;

  /** Veri yeterliliği: endeksin üretilememe nedeni. */
  @IsOptional()
  @IsIn(['SERVICE_COVERAGE_NOT_VERIFIED', 'SETTLEMENT_DATA_INSUFFICIENT'])
  missingReason?:
    'SERVICE_COVERAGE_NOT_VERIFIED' | 'SETTLEMENT_DATA_INSUFFICIENT';

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  minScore?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  maxScore?: number;

  /** Deneysel K-Means profili. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(20)
  clusterId?: number;

  @IsOptional()
  @IsIn([...SORTS])
  sort?: (typeof SORTS)[number];

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
