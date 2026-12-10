import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { AddressKind } from '../../generated/prisma/enums';
import {
  BUILDING_NO_PATTERN,
  CADASTRAL_PATTERN,
  cleanAddressText,
  normalizeBuildingNo,
  normalizeCadastralNo,
  normalizePostalCode,
  POSTAL_CODE_PATTERN,
  SAFE_ADDRESS_TEXT,
} from './address-normalizer';

// Shared structured-address request fields, mixed into the existing listing
// and project DTOs. All optional: undefined = not sent, null or "" = clear.
// The server derives `address` and `addressFingerprint`; clients cannot send
// a fingerprint (the global whitelist rejects unknown properties).

type Constructor<T = object> = new (...args: any[]) => T;

const notNull = (_object: unknown, value: unknown) => value !== null;
// Non-strings are passed through so @IsString reports them instead of them
// silently becoming null. Numbers are accepted for numeric parts.
const textTransform = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? cleanAddressText(value) : value;
const numericTransform =
  (normalize: (value: unknown) => string | null) =>
  ({ value }: { value: unknown }) =>
    typeof value === 'number' && Number.isFinite(value)
      ? normalize(String(value))
      : typeof value === 'string'
        ? normalize(value)
        : value;
const unsafeMessage = '$property contains characters that are not allowed';

export function WithProjectAddressFields<TBase extends Constructor>(
  Base: TBase,
) {
  class ProjectAddressFields extends Base {
    @IsOptional()
    @IsEnum(AddressKind)
    addressKind?: AddressKind;

    @IsOptional()
    @Transform(textTransform)
    @ValidateIf(notNull)
    @IsString()
    @MaxLength(100)
    @Matches(SAFE_ADDRESS_TEXT, { message: unsafeMessage })
    street?: string | null;

    @IsOptional()
    @Transform(numericTransform(normalizeBuildingNo))
    @ValidateIf(notNull)
    @IsString()
    @MaxLength(20)
    @Matches(BUILDING_NO_PATTERN, {
      message: 'buildingNo must be a real building number (e.g. 24, 24A, 12/B)',
    })
    buildingNo?: string | null;

    @IsOptional()
    @Transform(textTransform)
    @ValidateIf(notNull)
    @IsString()
    @MaxLength(80)
    @Matches(SAFE_ADDRESS_TEXT, { message: unsafeMessage })
    siteName?: string | null;

    @IsOptional()
    @Transform(textTransform)
    @ValidateIf(notNull)
    @IsString()
    @MaxLength(30)
    @Matches(SAFE_ADDRESS_TEXT, { message: unsafeMessage })
    blockName?: string | null;

    @IsOptional()
    @Transform(numericTransform(normalizePostalCode))
    @ValidateIf(notNull)
    @IsString()
    @Matches(POSTAL_CODE_PATTERN, {
      message: 'postalCode must be a 5-digit Turkish postal code',
    })
    postalCode?: string | null;

    @IsOptional()
    @Transform(textTransform)
    @ValidateIf(notNull)
    @IsString()
    @MaxLength(300)
    @Matches(SAFE_ADDRESS_TEXT, { message: unsafeMessage })
    addressNote?: string | null;

    @IsOptional()
    @Transform(numericTransform(normalizeCadastralNo))
    @ValidateIf(notNull)
    @IsString()
    @MaxLength(20)
    @Matches(CADASTRAL_PATTERN, { message: 'cadastralBlock must be numeric' })
    cadastralBlock?: string | null;

    @IsOptional()
    @Transform(numericTransform(normalizeCadastralNo))
    @ValidateIf(notNull)
    @IsString()
    @MaxLength(20)
    @Matches(CADASTRAL_PATTERN, { message: 'parcelNumber must be numeric' })
    parcelNumber?: string | null;
  }

  return ProjectAddressFields;
}

export function WithPropertyAddressFields<TBase extends Constructor>(
  Base: TBase,
) {
  class PropertyAddressFields extends WithProjectAddressFields(Base) {
    @IsOptional()
    @Transform(textTransform)
    @ValidateIf(notNull)
    @IsString()
    @MaxLength(80)
    @Matches(SAFE_ADDRESS_TEXT, { message: unsafeMessage })
    buildingName?: string | null;

    // The site has several blocks: blockName becomes required (inSite only).
    @IsOptional()
    @ValidateIf(notNull)
    @IsBoolean()
    siteHasMultipleBlocks?: boolean | null;
  }

  return PropertyAddressFields;
}
