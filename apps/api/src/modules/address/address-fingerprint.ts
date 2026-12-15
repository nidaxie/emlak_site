import { createHash } from 'node:crypto';
import { AddressKind } from '../../generated/prisma/enums';
import {
  addressSearchKey,
  normalizeBuildingNo,
  normalizeCadastralNo,
  normalizePostalCode,
} from './address-normalizer';

// Bump when the inputs or their normalization change, so old and new
// fingerprints never compare equal by accident.
// v2 (Paket 1): the address note takes part when it is the only identifier
// of an unnumbered address. No structured record existed in dev when the
// version changed; stored v1 values are simply recomputed on the next
// address change or location confirmation.
export const ADDRESS_FINGERPRINT_VERSION = 'yuva-address-v2';

export type FingerprintInput = {
  cityId: string;
  districtId: string;
  neighborhoodId: string;
  addressKind: AddressKind;
  street?: string | null;
  buildingNo?: string | null;
  buildingName?: string | null;
  siteName?: string | null;
  blockName?: string | null;
  cadastralBlock?: string | null;
  parcelNumber?: string | null;
  postalCode?: string | null;
  addressNote?: string | null;
};

// For UNNUMBERED addresses without ada/parsel the note is what tells the
// place apart, so editing it must invalidate a location confirmation. For
// all other addresses the note is free description and is left out, so
// editing it never triggers a new geocoding round.
export function noteIdentifiesAddress(input: FingerprintInput) {
  return (
    input.addressKind === AddressKind.UNNUMBERED &&
    !(input.cadastralBlock && input.parcelNumber)
  );
}

// Server-side identity of "where this address points". Only fields that can
// move the location take part (see noteIdentifiesAddress for the note).
// Price, photos, rooms etc. are never inputs. A fixed-order array is
// serialized, so the result does not depend on object key order.
export function computeAddressFingerprint(input: FingerprintInput): string {
  const payload = [
    ADDRESS_FINGERPRINT_VERSION,
    'TR',
    input.cityId.toLowerCase(),
    input.districtId.toLowerCase(),
    input.neighborhoodId.toLowerCase(),
    input.addressKind,
    addressSearchKey(input.street),
    normalizeBuildingNo(input.buildingNo),
    addressSearchKey(input.buildingName),
    addressSearchKey(input.siteName),
    addressSearchKey(input.blockName),
    normalizeCadastralNo(input.cadastralBlock),
    normalizeCadastralNo(input.parcelNumber),
    normalizePostalCode(input.postalCode),
    noteIdentifiesAddress(input) ? addressSearchKey(input.addressNote) : null,
  ];

  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
