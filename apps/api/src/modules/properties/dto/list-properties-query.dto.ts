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
  ValidateBy,
} from 'class-validator';
import { parseCreatedBound } from '../../users/admin-user-query';
import {
  DeveloperProfileType,
  ListingType,
  ModerationStatus,
  PropertySellerType,
  PropertyStatus,
  PropertyType,
} from '../../../generated/prisma/enums';
import { WithMapArea } from '../../geocoding/map-search';

const sorts = ['newest', 'oldest', 'price_asc', 'price_desc'] as const;

// Public seller filter. CONTRACTOR and CONSTRUCTION_COMPANY are the two
// developer profile types behind sellerType DEVELOPER.
export const publicSellerFilters = [
  'INDIVIDUAL',
  'AGENT',
  'CONTRACTOR',
  'CONSTRUCTION_COMPANY',
] as const;

export type PublicSellerFilter = (typeof publicSellerFilters)[number];

export class ListPublicPropertiesQueryDto {
  @IsOptional()
  @IsIn(publicSellerFilters)
  sellerType?: PublicSellerFilter;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  })
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(ListingType)
  listingType?: ListingType;

  @IsOptional()
  @IsEnum(PropertyType)
  propertyType?: PropertyType;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  district?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  neighborhood?: string;

  @IsOptional()
  @Type(() => String)
  @Matches(/^\d+(\.\d{1,2})?$/)
  minPrice?: string;

  @IsOptional()
  @Type(() => String)
  @Matches(/^\d+(\.\d{1,2})?$/)
  maxPrice?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(50)
  rooms?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(20)
  livingRooms?: number;

  @IsOptional()
  @Type(() => String)
  @Matches(/^\d+(\.\d{1,2})?$/)
  minArea?: string;

  @IsOptional()
  @Type(() => String)
  @Matches(/^\d+(\.\d{1,2})?$/)
  maxArea?: string;

  @IsOptional()
  @IsIn(sorts)
  sort?: (typeof sorts)[number];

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

export class ListMyPropertiesQueryDto {
  @IsOptional()
  @IsEnum(PropertyStatus)
  status?: PropertyStatus;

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

const agentSorts = ['newest', 'oldest', 'price_asc', 'price_desc'] as const;

export class ListAgentPropertiesQueryDto extends ListMyPropertiesQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(ListingType)
  listingType?: ListingType;

  @IsOptional()
  @IsEnum(PropertyType)
  propertyType?: PropertyType;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsEnum(ModerationStatus)
  moderationStatus?: ModerationStatus;

  @IsOptional()
  @IsIn(['true', 'false'])
  publiclyVisible?: 'true' | 'false';

  @IsOptional()
  @IsIn(agentSorts)
  sort?: (typeof agentSorts)[number];
}

export class ListDeveloperPropertiesQueryDto extends ListAgentPropertiesQueryDto {
  @IsOptional()
  @IsUUID()
  projectId?: string;
}

function IsAdminDateBound(edge: 'start' | 'end') {
  return ValidateBy({
    name: 'isAdminDateBound',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && parseCreatedBound(value, edge) !== null,
      defaultMessage: () => 'Invalid date',
    },
  });
}

export class ListAdminPropertiesQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(PropertySellerType)
  sellerType?: PropertySellerType;

  @IsOptional()
  @IsEnum(PropertyStatus)
  status?: PropertyStatus;

  @IsOptional()
  @IsEnum(ModerationStatus)
  moderationStatus?: ModerationStatus;

  @IsOptional()
  @IsIn(['true', 'false'])
  publiclyVisible?: 'true' | 'false';

  @IsOptional()
  @IsEnum(ListingType)
  listingType?: ListingType;

  @IsOptional()
  @IsEnum(PropertyType)
  propertyType?: PropertyType;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsUUID()
  cityId?: string;

  @IsOptional()
  @IsUUID()
  districtId?: string;

  @IsOptional()
  @IsUUID()
  neighborhoodId?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  deleted?: 'true' | 'false';

  @IsOptional()
  @IsUUID()
  ownerUserId?: string;

  @IsOptional()
  @IsUUID()
  agentUserId?: string;

  @IsOptional()
  @IsUUID()
  agentProfileId?: string;

  @IsOptional()
  @IsUUID()
  developerProfileId?: string;

  @IsOptional()
  @IsUUID()
  developerUserId?: string;

  @IsOptional()
  @IsEnum(DeveloperProfileType)
  developerProfileType?: DeveloperProfileType;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsAdminDateBound('start')
  createdFrom?: string;

  @IsOptional()
  @IsAdminDateBound('end')
  createdTo?: string;

  @IsOptional()
  @Type(() => String)
  @Matches(/^\d+(\.\d{1,2})?$/)
  minPrice?: string;

  @IsOptional()
  @Type(() => String)
  @Matches(/^\d+(\.\d{1,2})?$/)
  maxPrice?: string;

  @IsOptional()
  @IsIn(['newest'])
  sort?: 'newest';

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

/** GET /properties/map: the public list filters plus the map area (PAKET 3). */
export class PropertyMapQueryDto extends WithMapArea(
  ListPublicPropertiesQueryDto,
) {}
