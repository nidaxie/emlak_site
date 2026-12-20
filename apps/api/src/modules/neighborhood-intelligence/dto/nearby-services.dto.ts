import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { RADII_M, SERVICE_LABELS } from '../analysis/access-presentation';
import {
  CATEGORIES,
  type CategoryKey,
  SERVICE_TYPES,
} from '../analysis/service-access-scoring';

/** Harita/filtre kapsamı. Varsayılan: 1000 m, bütün kategoriler, mesafeye göre. */
export class NearbyServicesDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([...RADII_M])
  radiusM?: (typeof RADII_M)[number];

  @IsOptional()
  @IsIn([...CATEGORIES])
  category?: CategoryKey;

  /** Genel hizmet türü (school, grocery…); counts.byServiceType ile aynı. */
  @IsOptional()
  @IsIn(Object.keys(SERVICE_LABELS))
  serviceType?: string;

  /** Endekste puanlanan tür (primary_school, grocery…); yakın hizmet kartlarıyla aynı sayım. */
  @IsOptional()
  @IsIn(SERVICE_TYPES.map((s) => s.type))
  scoringType?: string;

  @IsOptional()
  @IsIn(['distance', 'name'])
  sort?: 'distance' | 'name';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}
