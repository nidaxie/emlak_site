import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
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
import {
  ConstructionStatus,
  ProjectAmenity,
  ProjectType,
} from '../../../generated/prisma/enums';
import { normalizeDecimal } from '../../properties/property-rules';
import { WithProjectAddressFields } from '../../address/structured-address.dto';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const notNull = (_object: unknown, value: unknown) => value !== null;

// Shared by draft create (POST) and update (PATCH). Every field is optional so
// a draft can be saved in parts; publishing checks completeness.
class UpdateProjectDtoFields {
  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(3)
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsEnum(ProjectType)
  projectType?: ProjectType;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(trimValue)
  @IsString()
  @MaxLength(180)
  shortDescription?: string | null;

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @MinLength(20)
  @MaxLength(5000)
  description?: string;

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
  @Transform(trimValue)
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(({ value }: { value: unknown }) => normalizeDecimal(value, 6))
  @Matches(/^-?\d+\.\d{6}$/)
  latitude?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Transform(({ value }: { value: unknown }) => normalizeDecimal(value, 6))
  @Matches(/^-?\d+\.\d{6}$/)
  longitude?: string | null;

  @IsOptional()
  @IsEnum(ConstructionStatus)
  constructionStatus?: ConstructionStatus;

  @IsOptional()
  @ValidateIf(notNull)
  @Matches(datePattern)
  startDate?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @Matches(datePattern)
  deliveryDate?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @IsInt()
  @Min(1)
  @Max(500)
  blockCount?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(Object.values(ProjectAmenity).length)
  @ArrayUnique()
  @IsEnum(ProjectAmenity, { each: true })
  amenities?: ProjectAmenity[];
}

export class UpdateProjectDto extends WithProjectAddressFields(
  UpdateProjectDtoFields,
) {}

export class SaveProjectDraftDto extends UpdateProjectDto {
  @IsOptional()
  @IsUUID()
  clientRequestId?: string;
}
