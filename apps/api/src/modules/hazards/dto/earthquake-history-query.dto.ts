import { Type } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import {
  HISTORY_MIN_MAGNITUDES,
  HISTORY_RADII_KM,
  HISTORY_WINDOWS_YEARS,
} from '../earthquake-analysis.queries';

/** Geçmiş deprem kapsamı. Varsayılan: 50 km, son 10 yıl, M ≥ 3. */
export class EarthquakeHistoryQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([...HISTORY_RADII_KM])
  radiusKm?: number;

  /** Son N yıl; verilmezse 10. */
  @IsOptional()
  @Type(() => Number)
  @IsIn([...HISTORY_WINDOWS_YEARS])
  years?: number;

  /** 0 = tüm büyüklükler. */
  @IsOptional()
  @Type(() => Number)
  @IsIn([...HISTORY_MIN_MAGNITUDES])
  minMagnitude?: number;
}
