import { BadRequestException } from '@nestjs/common';
import { AddressKind, SettlementType } from '../../generated/prisma/enums';
import { cleanAddressText } from './address-normalizer';

// Upper bound for the generated text. Field limits keep the worst case below
// this; the check is a guard, the text is never cut.
export const MAX_STANDARD_ADDRESS_LENGTH = 500;

export type StandardAddressParts = {
  kind: AddressKind;
  city: string;
  district: string;
  neighborhood: string;
  settlementType: SettlementType;
  street?: string | null;
  buildingNo?: string | null;
  buildingName?: string | null;
  siteName?: string | null;
  blockName?: string | null;
  postalCode?: string | null;
  cadastralBlock?: string | null;
  parcelNumber?: string | null;
};

const lower = (value: string) => value.toLocaleLowerCase('tr-TR');

function withSuffix(name: string, suffix: string, already: RegExp) {
  return already.test(lower(name)) ? name : `${name} ${suffix}`;
}

// "Örnek Sokak Sokak" -> "Örnek Sokak": collapses an accidentally doubled
// last word only.
function dropRepeatedLastWord(value: string) {
  const words = value.split(' ');
  while (
    words.length > 1 &&
    lower(words[words.length - 1]) === lower(words[words.length - 2])
  ) {
    words.pop();
  }
  return words.join(' ');
}

export function settlementLabel(name: string, type: SettlementType) {
  return type === SettlementType.VILLAGE
    ? withSuffix(name, 'Köyü', /(^|\s)köyü$/u)
    : withSuffix(name, 'Mahallesi', /(^|\s)(mahallesi|mah\.?)$/u);
}

export function cadastralLabel(
  cadastralBlock: string | null | undefined,
  parcelNumber: string | null | undefined,
) {
  if (!parcelNumber) return null;
  // A missing ada (incomplete draft) is not shown as "0"; only an explicit
  // NO_CADASTRAL_BLOCK means the parcel has no ada.
  return cadastralBlock
    ? `Ada: ${cadastralBlock}, Parsel: ${parcelNumber}`
    : `Parsel: ${parcelNumber}`;
}

// Builds the human-readable address stored in the existing `address` column.
// City/district/neighborhood names always come from the catalog rows of the
// selected IDs, never from client text. addressNote is not part of it.
export function formatStandardAddress(parts: StandardAddressParts): string {
  const text = (value: string | null | undefined) => cleanAddressText(value);
  const street = text(parts.street);
  const block = text(parts.blockName);
  const segments: Array<string | null> = [
    settlementLabel(parts.neighborhood, parts.settlementType),
    street ? dropRepeatedLastWord(street) : null,
    text(parts.siteName),
    block ? withSuffix(block, 'Blok', /(^|\s)(blok|bloğu)$/u) : null,
    text(parts.buildingName),
    parts.buildingNo ? `No: ${parts.buildingNo}` : null,
    parts.kind === AddressKind.BUILDING
      ? null
      : cadastralLabel(parts.cadastralBlock, parts.parcelNumber),
    `${parts.postalCode ? `${parts.postalCode} ` : ''}${parts.district}/${parts.city}`,
  ];
  const address = segments
    .filter((value): value is string => !!value)
    .join(', ');

  if (address.length > MAX_STANDARD_ADDRESS_LENGTH) {
    throw new BadRequestException('Generated address is too long');
  }

  return address;
}
