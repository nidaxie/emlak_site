import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { WithPropertyAddressFields } from '../../address/structured-address.dto';

class LocationIds {
  @IsOptional()
  @IsUUID()
  cityId?: string;

  @IsOptional()
  @IsUUID()
  districtId?: string;

  @IsOptional()
  @IsUUID()
  neighborhoodId?: string;
}

// Optional address change sent together with a search or confirmation.
// Location ids go together; structured fields follow the same rules as the
// listing/project PATCH (project targets refuse buildingName,
// siteHasMultipleBlocks and inSite).
export class LocationAddressDto extends WithPropertyAddressFields(LocationIds) {
  // Listing only (Paket 2): a published listing that moves into / out of a
  // site changes inSite together with its site fields and location.
  @IsOptional()
  @IsBoolean()
  inSite?: boolean;
}

export const LOCATION_TARGETS = ['property', 'project'] as const;

export class GeocodeSearchDto {
  @IsIn(LOCATION_TARGETS)
  target!: 'property' | 'project';

  @IsUUID()
  id!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => LocationAddressDto)
  address?: LocationAddressDto;
}

export class GeocodeReverseDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  latitude!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  longitude!: number;

  @IsOptional()
  @IsUUID()
  cityId?: string;

  @IsOptional()
  @IsUUID()
  districtId?: string;

  @IsOptional()
  @IsUUID()
  neighborhoodId?: string;
}

export class GeocodeAutocompleteQueryDto {
  @IsString()
  @MinLength(3)
  @MaxLength(100)
  @Matches(/^[^<>]*$/)
  text!: string;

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
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  limit?: number;
}

export class UpdateLocationDto {
  // Fingerprint of the address as the client last saw it (null for a record
  // that has none yet). A different stored value means the address changed
  // meanwhile: 409 STALE_ADDRESS_FINGERPRINT.
  @ValidateIf((dto: UpdateLocationDto) => dto.addressFingerprint !== null)
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  addressFingerprint!: string | null;

  // Either a candidate from POST /geocoding/search ...
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  candidateId?: string;

  // ... or a manually placed pin.
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  latitude?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  longitude?: number;

  // Address change applied atomically with the location.
  @IsOptional()
  @ValidateNested()
  @Type(() => LocationAddressDto)
  address?: LocationAddressDto;
}
