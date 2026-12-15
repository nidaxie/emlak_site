import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { DeveloperProfileType } from '../../../generated/prisma/enums';

const trimmedOrUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

export const publicDeveloperSorts = [
  'newest',
  'name_asc',
  'name_desc',
] as const;

class DeveloperPageQuery {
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
  @IsEnum(DeveloperProfileType)
  profileType?: DeveloperProfileType;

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

export class ListPublicDevelopersQueryDto extends DeveloperPageQuery {
  @IsOptional()
  @Transform(trimmedOrUndefined)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  district?: string;

  @IsOptional()
  @IsIn(publicDeveloperSorts)
  sort?: (typeof publicDeveloperSorts)[number];
}

export class ListAdminDevelopersQueryDto extends DeveloperPageQuery {
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: 'true' | 'false';

  @IsOptional()
  @IsIn(['true', 'false'])
  userActive?: 'true' | 'false';
}
