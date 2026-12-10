import { BadRequestException } from '@nestjs/common';
import type { PrismaClient } from '../../generated/prisma/client';
import type { AddressKind, PropertyType } from '../../generated/prisma/enums';
import { assertCatalogLocation } from './address-catalog';
import { computeAddressFingerprint } from './address-fingerprint';
import { formatStandardAddress } from './address-format';
import {
  AddressTarget,
  emptyStructuredAddress,
  forbiddenAddressFields,
  PROJECT_ADDRESS_FIELDS,
  PROPERTY_ADDRESS_FIELDS,
  StructuredAddressField,
  structuredAddressProblems,
  StructuredAddressValues,
} from './address-rules';

type Db = Pick<PrismaClient, 'neighborhood'>;

export const structuredAddressSelect = {
  addressKind: true,
  street: true,
  buildingNo: true,
  buildingName: true,
  siteName: true,
  blockName: true,
  postalCode: true,
  addressNote: true,
  cadastralBlock: true,
  parcelNumber: true,
  siteHasMultipleBlocks: true,
  addressFingerprint: true,
} as const;

export const projectStructuredAddressSelect = {
  addressKind: true,
  street: true,
  buildingNo: true,
  siteName: true,
  blockName: true,
  postalCode: true,
  addressNote: true,
  cadastralBlock: true,
  parcelNumber: true,
  addressFingerprint: true,
} as const;

export function addressFields(target: AddressTarget) {
  return target === 'project'
    ? PROJECT_ADDRESS_FIELDS
    : PROPERTY_ADDRESS_FIELDS;
}

// Only the structured keys the request actually carried (undefined = not
// sent, null = clear).
export function pickStructuredInput(
  target: AddressTarget,
  dto: Partial<Record<StructuredAddressField, unknown>>,
): Partial<StructuredAddressValues> {
  const input: Partial<StructuredAddressValues> = {};
  for (const field of addressFields(target)) {
    const value = dto[field];
    if (value !== undefined) {
      (input as Record<string, unknown>)[field] = value === '' ? null : value;
    }
  }
  return input;
}

export type StoredAddress = Partial<StructuredAddressValues> & {
  addressFingerprint?: string | null;
};

export type ResolveStructuredAddressParams = {
  target: AddressTarget;
  current: StoredAddress | null;
  input: Partial<StructuredAddressValues>;
  // The request also sent the legacy free-text `address`.
  addressGiven: boolean;
  location: {
    cityId: string | null;
    districtId: string | null;
    neighborhoodId: string | null;
  };
  // Something that can change the address outcome changed in this request
  // (location, property type, inSite, linked project).
  contextChanged: boolean;
  propertyType: PropertyType | null;
  inSite: boolean;
  projectBlockCount: number | null;
  // Draft records may stay incomplete; anything else must be complete.
  requireComplete: boolean;
};

// Decides the address columns for a create/update.
//
// Legacy records (addressKind NULL) that receive no structured field are left
// alone: their free-text `address` keeps working until FAZ 5.3. A record
// becomes structured when a request sends addressKind; from then on the
// backend owns `address` (generated) and `addressFingerprint`, and a client
// `address` is rejected so the two can never disagree.
//
// Returns the columns to write, or null when nothing address-related changes
// (e.g. a price-only PATCH keeps the stored fingerprint untouched).
export async function resolveStructuredAddress(
  db: Db,
  params: ResolveStructuredAddressParams,
): Promise<Record<string, unknown> | null> {
  const fields = addressFields(params.target);
  const structuredGiven = Object.keys(params.input).length > 0;
  const wasStructured = !!params.current?.addressKind;

  if (!structuredGiven && !wasStructured) return null;

  if (params.addressGiven) {
    throw new BadRequestException(
      'address is generated from the structured address fields',
    );
  }

  if (!wasStructured && !params.input.addressKind) {
    throw new BadRequestException(
      'addressKind is required to use structured address fields',
    );
  }

  if (params.input.addressKind === null) {
    throw new BadRequestException('addressKind cannot be cleared');
  }

  if (!structuredGiven && !params.contextChanged) return null;

  const merged: StructuredAddressValues = { ...emptyStructuredAddress() };
  for (const field of fields) {
    const stored = params.current?.[field];
    (merged as Record<string, unknown>)[field] =
      params.input[field] !== undefined
        ? params.input[field]
        : (stored ?? null);
  }

  // Fields that do not fit the kind / site status. A value sent in this
  // request is an error; a stale stored value is cleared.
  for (const field of forbiddenAddressFields(
    params.target,
    merged.addressKind,
    params.inSite,
  )) {
    if (params.input[field] !== undefined && params.input[field] !== null) {
      throw new BadRequestException(`${field} is not allowed for this address`);
    }
    (merged as Record<string, unknown>)[field] = null;
  }

  const { cityId, districtId, neighborhoodId } = params.location;
  const hasLocation = !!(cityId && districtId && neighborhoodId);
  const catalog = hasLocation
    ? await assertCatalogLocation(db, cityId, districtId, neighborhoodId)
    : null;

  const problems = structuredAddressProblems(merged, {
    target: params.target,
    propertyType: params.propertyType,
    inSite: params.inSite,
    hasLocation,
    cityCode: catalog?.cityCode ?? null,
    projectBlockCount: params.projectBlockCount,
  });
  // Kind/type mismatch and a postal code from another city are wrong even in
  // a draft; missing fields only matter once the record must be complete.
  const alwaysWrong = problems.filter(
    (problem) =>
      problem.field === 'postalCode' ||
      (problem.field === 'addressKind' && merged.addressKind !== null),
  );
  const blocking = params.requireComplete ? problems : alwaysWrong;
  if (blocking.length > 0) {
    throw new BadRequestException(blocking.map((problem) => problem.message));
  }

  const kind = merged.addressKind as AddressKind;
  const address = catalog
    ? formatStandardAddress({
        city: catalog.city,
        district: catalog.district,
        neighborhood: catalog.neighborhood,
        settlementType: catalog.settlementType,
        ...merged,
        kind,
      })
    : null;
  const addressFingerprint = catalog
    ? computeAddressFingerprint({
        cityId: catalog.cityId,
        districtId: catalog.districtId,
        neighborhoodId: catalog.neighborhoodId,
        ...merged,
        addressKind: kind,
      })
    : null;

  const data: Record<string, unknown> = { address, addressFingerprint };
  for (const field of fields) data[field] = merged[field];
  return data;
}

// Publish-time view used by listing and project publication rules.
export function structuredPublishProblems(
  row: StoredAddress,
  context: Parameters<typeof structuredAddressProblems>[1],
) {
  const values = { ...emptyStructuredAddress(), ...row };
  return structuredAddressProblems(values, context);
}

export type StructuredAddressRow = {
  addressKind: AddressKind | null;
  street: string | null;
  buildingNo: string | null;
  buildingName?: string | null;
  siteName: string | null;
  blockName: string | null;
  postalCode: string | null;
  addressNote: string | null;
  cadastralBlock: string | null;
  parcelNumber: string | null;
  siteHasMultipleBlocks?: boolean | null;
  addressFingerprint: string | null;
};

// Response fields. Owners and admins get everything; the public view leaves
// out the free-text note (may hold personal directions) and the fingerprint
// (internal). Callers decide public visibility before calling this.
export function presentStructuredAddress(
  row: StructuredAddressRow,
  audience: 'owner' | 'public',
) {
  return {
    addressKind: row.addressKind,
    street: row.street,
    buildingNo: row.buildingNo,
    ...(row.buildingName !== undefined
      ? { buildingName: row.buildingName }
      : {}),
    ...(row.siteHasMultipleBlocks !== undefined
      ? { siteHasMultipleBlocks: row.siteHasMultipleBlocks }
      : {}),
    siteName: row.siteName,
    blockName: row.blockName,
    postalCode: row.postalCode,
    cadastralBlock: row.cadastralBlock,
    parcelNumber: row.parcelNumber,
    ...(audience === 'owner'
      ? {
          addressNote: row.addressNote,
          addressFingerprint: row.addressFingerprint,
        }
      : {}),
  };
}
