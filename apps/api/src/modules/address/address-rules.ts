import { AddressKind, PropertyType } from '../../generated/prisma/enums';
import { cleanAddressText, NO_CADASTRAL_BLOCK } from './address-normalizer';

export type AddressTarget = 'property' | 'project';

export type StructuredAddressValues = {
  addressKind: AddressKind | null;
  street: string | null;
  buildingNo: string | null;
  buildingName: string | null; // property only; always null for projects
  siteName: string | null;
  blockName: string | null;
  postalCode: string | null;
  addressNote: string | null;
  cadastralBlock: string | null;
  parcelNumber: string | null;
  // Listing inside a site that has several blocks (property only). Makes the
  // block name necessary even when the listing is not linked to a project.
  siteHasMultipleBlocks: boolean | null;
};

export type StructuredAddressField = keyof StructuredAddressValues;

export const PROPERTY_ADDRESS_FIELDS: readonly StructuredAddressField[] = [
  'addressKind',
  'street',
  'buildingNo',
  'buildingName',
  'siteName',
  'blockName',
  'postalCode',
  'addressNote',
  'cadastralBlock',
  'parcelNumber',
  'siteHasMultipleBlocks',
];

export const PROJECT_ADDRESS_FIELDS: readonly StructuredAddressField[] =
  PROPERTY_ADDRESS_FIELDS.filter(
    (field) => field !== 'buildingName' && field !== 'siteHasMultipleBlocks',
  );

export const emptyStructuredAddress = (): StructuredAddressValues => ({
  addressKind: null,
  street: null,
  buildingNo: null,
  buildingName: null,
  siteName: null,
  blockName: null,
  postalCode: null,
  addressNote: null,
  cadastralBlock: null,
  parcelNumber: null,
  siteHasMultipleBlocks: null,
});

// Minimum length of addressNote when it is the only identifier of an
// unnumbered address (no ada/parsel given).
export const UNNUMBERED_NOTE_MIN_LENGTH = 10;

// Publication with a structured address is required in strict mode only:
// see locationPublishMode() in geocoding/geocoding.config.ts (Paket 1).

export function allowedAddressKinds(
  target: AddressTarget,
  propertyType: PropertyType | null,
): AddressKind[] {
  if (target === 'project')
    return [AddressKind.BUILDING, AddressKind.UNNUMBERED];
  if (propertyType === PropertyType.LAND) return [AddressKind.PARCEL];
  if (propertyType === null) return Object.values(AddressKind);
  return [AddressKind.BUILDING, AddressKind.UNNUMBERED];
}

// Fields that must be empty for the given kind. Site/block belong to a site:
// on a listing they require inSite=true. Projects have no inSite flag.
export function forbiddenAddressFields(
  target: AddressTarget,
  kind: AddressKind | null,
  inSite: boolean,
): StructuredAddressField[] {
  const fields = new Set<StructuredAddressField>();
  if (target === 'project') {
    fields.add('buildingName');
    fields.add('siteHasMultipleBlocks');
  }
  if (target === 'property' && !inSite) {
    fields.add('siteName');
    fields.add('blockName');
    fields.add('siteHasMultipleBlocks');
  }
  if (kind === AddressKind.UNNUMBERED) fields.add('buildingNo');
  if (kind === AddressKind.PARCEL) {
    for (const field of [
      'buildingNo',
      'buildingName',
      'siteName',
      'blockName',
      'siteHasMultipleBlocks',
    ] as const) {
      fields.add(field);
    }
  }
  return [...fields];
}

export type AddressProblem = { field: string; message: string };

export type AddressRuleContext = {
  target: AddressTarget;
  propertyType: PropertyType | null;
  inSite: boolean;
  hasLocation: boolean;
  cityCode: string | null;
  // Blocks of the linked project (listings) — more than one block makes the
  // block name necessary for a listing inside the site.
  projectBlockCount: number | null;
};

// Completeness of a structured address. Drafts may be incomplete; these
// problems block publishing (and updates of already published records).
export function structuredAddressProblems(
  values: StructuredAddressValues,
  context: AddressRuleContext,
): AddressProblem[] {
  const problems: AddressProblem[] = [];
  const add = (field: string, message: string) =>
    problems.push({ field, message });
  const kind = values.addressKind;
  const site = context.target === 'property' && context.inSite;

  if (!context.hasLocation) add('location', 'Location is required');
  if (!kind) {
    add('addressKind', 'Address kind is required');
    return problems;
  }
  if (
    !allowedAddressKinds(context.target, context.propertyType).includes(kind)
  ) {
    add('addressKind', 'Address kind is not allowed for this property type');
  }

  if (kind === AddressKind.BUILDING) {
    if (!values.street) add('street', 'Street is required');
    if (!values.buildingNo) add('buildingNo', 'Building number is required');
  }

  if (kind === AddressKind.UNNUMBERED) {
    const note = cleanAddressText(values.addressNote) ?? '';
    const hasParcel = !!values.parcelNumber && !!values.cadastralBlock;
    if (!hasParcel && note.length < UNNUMBERED_NOTE_MIN_LENGTH) {
      add(
        'addressNote',
        'Unnumbered addresses need ada/parsel or an address description',
      );
    }
  }

  if (kind === AddressKind.PARCEL) {
    if (!values.cadastralBlock) {
      add('cadastralBlock', 'Ada is required (use 0 for a parcel without ada)');
    }
    if (!values.parcelNumber) add('parcelNumber', 'Parcel number is required');
  }

  if (kind !== AddressKind.PARCEL) {
    if (!!values.cadastralBlock !== !!values.parcelNumber) {
      add('parcelNumber', 'Ada and parcel must be given together');
    }
  }

  if (values.parcelNumber === NO_CADASTRAL_BLOCK) {
    add('parcelNumber', 'Parcel number must be greater than zero');
  }

  if (site && kind !== AddressKind.PARCEL) {
    if (!values.siteName) add('siteName', 'Site name is required');
    const multiBlock =
      values.siteHasMultipleBlocks === true ||
      (context.projectBlockCount ?? 0) > 1;
    if (multiBlock && !values.blockName) {
      add('blockName', 'Block is required for a multi-block site');
    }
  }

  if (
    values.postalCode &&
    context.cityCode &&
    !values.postalCode.startsWith(context.cityCode)
  ) {
    add('postalCode', 'Postal code does not belong to the selected city');
  }

  return problems;
}
