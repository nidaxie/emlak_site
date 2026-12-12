import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  ConstructionStatus,
  DeveloperProfileType,
  ModerationStatus,
  ProjectAmenity,
  ProjectStatus,
  ProjectType,
} from '../../../generated/prisma/enums';
import { WithMapArea } from '../../geocoding/map-search';

const trimmedOrUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

export const publicProjectSorts = [
  'newest',
  'oldest',
  'price_asc',
  'price_desc',
  'delivery_asc',
] as const;

class PageQuery {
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

export class ListPublicProjectsQueryDto extends PageQuery {
  @IsOptional()
  @Transform(trimmedOrUndefined)
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @Transform(trimmedOrUndefined)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @Transform(trimmedOrUndefined)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  district?: string;

  @IsOptional()
  @Transform(trimmedOrUndefined)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  neighborhood?: string;

  @IsOptional()
  @IsEnum(ProjectType)
  projectType?: ProjectType;

  // Comma-separated or repeated; a project must declare every amenity.
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    const list = (Array.isArray(value) ? value : [value])
      .flatMap((item) => (typeof item === 'string' ? item.split(',') : []))
      .map((item) => item.trim())
      .filter(Boolean);
    return list.length > 0 ? [...new Set(list)] : undefined;
  })
  @ArrayMaxSize(20)
  @IsEnum(ProjectAmenity, { each: true })
  amenities?: ProjectAmenity[];

  @IsOptional()
  @IsEnum(ConstructionStatus)
  constructionStatus?: ConstructionStatus;

  @IsOptional()
  @IsEnum(DeveloperProfileType)
  developerType?: DeveloperProfileType;

  // rooms, minPrice, and maxPrice must all match the same unit type.
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  rooms?: number;

  @IsOptional()
  @Type(() => String)
  @Matches(/^\d+(\.\d{1,2})?$/)
  minPrice?: string;

  @IsOptional()
  @Type(() => String)
  @Matches(/^\d+(\.\d{1,2})?$/)
  maxPrice?: string;

  @IsOptional()
  @IsIn(publicProjectSorts)
  sort?: (typeof publicProjectSorts)[number];
}

export class ListOwnProjectsQueryDto extends PageQuery {
  @IsOptional()
  @Transform(trimmedOrUndefined)
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(ProjectStatus)
  status?: ProjectStatus;

  @IsOptional()
  @IsEnum(ModerationStatus)
  moderationStatus?: ModerationStatus;

  @IsOptional()
  @IsEnum(ConstructionStatus)
  constructionStatus?: ConstructionStatus;

  @IsOptional()
  @IsUUID()
  cityId?: string;

  @IsOptional()
  @IsUUID()
  districtId?: string;

  @IsOptional()
  @IsIn(['newest', 'oldest'])
  sort?: 'newest' | 'oldest';
}

export class ListAdminProjectsQueryDto extends ListOwnProjectsQueryDto {
  @IsOptional()
  @IsUUID()
  developerProfileId?: string;

  @IsOptional()
  @IsEnum(DeveloperProfileType)
  developerType?: DeveloperProfileType;

  @IsOptional()
  @IsIn(['true', 'false'])
  publiclyVisible?: 'true' | 'false';

  @IsOptional()
  @IsIn(['true', 'false'])
  deleted?: 'true' | 'false';
}

/** GET /projects/map: the public project filters plus the map area (PAKET 3). */
export class ProjectMapQueryDto extends WithMapArea(
  ListPublicProjectsQueryDto,
) {}
