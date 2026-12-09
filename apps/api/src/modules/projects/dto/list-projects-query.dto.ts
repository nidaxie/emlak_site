import { Transform, Type } from 'class-transformer';
import {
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
  ProjectStatus,
  ProjectType,
} from '../../../generated/prisma/enums';

const trimmedOrUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

export const publicProjectSorts = [
  'newest',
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
  @IsEnum(ProjectType)
  projectType?: ProjectType;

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
}

export class ListAdminProjectsQueryDto extends ListOwnProjectsQueryDto {
  @IsOptional()
  @IsUUID()
  developerProfileId?: string;

  @IsOptional()
  @IsEnum(DeveloperProfileType)
  developerType?: DeveloperProfileType;

  @IsOptional()
  @IsUUID()
  cityId?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  publiclyVisible?: 'true' | 'false';

  @IsOptional()
  @IsIn(['true', 'false'])
  deleted?: 'true' | 'false';
}
