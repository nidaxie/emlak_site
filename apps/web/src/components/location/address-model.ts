import type {
  AddressKind,
  LocationAddressInput,
  LocationState,
  PropertyStructuredAddress,
  PropertyType,
} from '@/types/api';

// Structured address as the editors hold it. The backend (Paket 1 / FAZ
// 5.2A) owns the rules; this file only decides which inputs are shown and
// builds payloads that never carry hidden or stale values.

export type AddressTarget = 'property' | 'project';

export interface AddressFormValues {
  cityId: string;
  districtId: string;
  neighborhoodId: string;
  addressKind: AddressKind | '';
  street: string;
  buildingNo: string;
  buildingName: string;
  inSite: boolean;
  siteName: string;
  siteHasMultipleBlocks: boolean;
  blockName: string;
  postalCode: string;
  addressNote: string;
  cadastralBlock: string;
  parcelNumber: string;
}

export const emptyAddress: AddressFormValues = {
  cityId: '',
  districtId: '',
  neighborhoodId: '',
  addressKind: '',
  street: '',
  buildingNo: '',
  buildingName: '',
  inSite: false,
  siteName: '',
  siteHasMultipleBlocks: false,
  blockName: '',
  postalCode: '',
  addressNote: '',
  cadastralBlock: '',
  parcelNumber: '',
};

type StoredAddress = PropertyStructuredAddress & {
  cityId?: string | null;
  districtId?: string | null;
  neighborhoodId?: string | null;
  inSite?: boolean;
};

export function addressFromRecord(record: StoredAddress | null | undefined): AddressFormValues {
  if (!record) return { ...emptyAddress };
  const s = (value: string | null | undefined) => value ?? '';
  return {
    cityId: s(record.cityId),
    districtId: s(record.districtId),
    neighborhoodId: s(record.neighborhoodId),
    addressKind: record.addressKind ?? '',
    street: s(record.street),
    buildingNo: s(record.buildingNo),
    buildingName: s(record.buildingName),
    inSite: Boolean(record.inSite),
    siteName: s(record.siteName),
    siteHasMultipleBlocks: Boolean(record.siteHasMultipleBlocks),
    blockName: s(record.blockName),
    postalCode: s(record.postalCode),
    addressNote: s(record.addressNote),
    cadastralBlock: s(record.cadastralBlock),
    parcelNumber: s(record.parcelNumber),
  };
}

export function allowedKinds(target: AddressTarget, propertyType?: PropertyType | ''): AddressKind[] {
  if (target === 'property' && propertyType === 'LAND') return ['PARCEL'];
  return ['BUILDING', 'UNNUMBERED'];
}

/** The kind to use for the current type: keeps a valid choice, else the first allowed. */
export function effectiveKind(target: AddressTarget, propertyType: PropertyType | '' | undefined, kind: AddressKind | ''): AddressKind {
  const allowed = allowedKinds(target, propertyType);
  return kind && allowed.includes(kind) ? kind : allowed[0];
}

export type FieldName = Exclude<keyof AddressFormValues, 'cityId' | 'districtId' | 'neighborhoodId' | 'addressKind'>;

/** Inputs shown for the address. Hidden ones are sent as null (cleared). */
export function visibleFields(target: AddressTarget, kind: AddressKind, inSite: boolean): Set<FieldName> {
  const fields = new Set<FieldName>(['street', 'postalCode', 'addressNote']);
  if (kind === 'BUILDING') {
    fields.add('buildingNo');
    if (target === 'property') fields.add('buildingName');
  }
  if (kind !== 'BUILDING') {
    fields.add('cadastralBlock');
    fields.add('parcelNumber');
  }
  if (target === 'property' && kind !== 'PARCEL') {
    fields.add('inSite');
    if (inSite) {
      fields.add('siteName');
      fields.add('siteHasMultipleBlocks');
      fields.add('blockName');
    }
  }
  if (target === 'project') {
    fields.add('siteName');
    fields.add('blockName');
  }
  return fields;
}

export type AddressContext = {
  target: AddressTarget;
  propertyType?: PropertyType | '';
  /** Blocks of the linked project (listings); >1 makes the block required. */
  projectBlockCount?: number | null;
};

const text = (value: string) => {
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed === '' ? null : trimmed;
};

/**
 * Structured fields for a create/PATCH/search/confirmation body. Hidden
 * fields go as null so stale values are cleared, never resent. Project
 * bodies leave out the listing-only fields (the API rejects them).
 */
export function addressPayload(values: AddressFormValues, context: AddressContext): LocationAddressInput {
  const kind = effectiveKind(context.target, context.propertyType, values.addressKind);
  const inSite = context.target === 'property' && kind !== 'PARCEL' && values.inSite;
  const shown = visibleFields(context.target, kind, inSite);
  const pick = (field: FieldName) => (shown.has(field) ? text(String(values[field])) : null);
  const body: LocationAddressInput = {
    addressKind: kind,
    street: pick('street'),
    buildingNo: pick('buildingNo'),
    siteName: pick('siteName'),
    blockName: pick('blockName'),
    postalCode: pick('postalCode'),
    addressNote: pick('addressNote'),
    cadastralBlock: pick('cadastralBlock'),
    parcelNumber: pick('parcelNumber'),
  };
  if (context.target === 'property') {
    body.buildingName = pick('buildingName');
    body.siteHasMultipleBlocks = inSite ? values.siteHasMultipleBlocks : null;
  }
  return body;
}

export function locationIds(values: AddressFormValues) {
  return values.cityId && values.districtId && values.neighborhoodId
    ? { cityId: values.cityId, districtId: values.districtId, neighborhoodId: values.neighborhoodId }
    : null;
}

const key = (value: string | null | undefined) =>
  (value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');

/**
 * Client-side mirror of the backend fingerprint inputs: any change means the
 * confirmed location no longer belongs to the address. The backend
 * fingerprint stays the authority; this only drives the UI.
 */
export function addressKey(values: AddressFormValues, context: AddressContext) {
  const body = addressPayload(values, context);
  const noteIdentifies = body.addressKind === 'UNNUMBERED' && !(body.cadastralBlock && body.parcelNumber);
  return JSON.stringify([
    values.cityId,
    values.districtId,
    values.neighborhoodId,
    body.addressKind,
    key(body.street),
    key(body.buildingNo).replace(/^(no|numara)\s*[:.]?\s*/, '').replace(/\s+/g, ''),
    key(body.buildingName),
    key(body.siteName),
    key(body.blockName),
    key(body.cadastralBlock),
    key(body.parcelNumber),
    key(body.postalCode),
    noteIdentifies ? key(body.addressNote) : null,
  ]);
}

export const BUILDING_NO_PATTERN = /^(?=.*[1-9])[0-9A-ZÇĞİÖŞÜ]+(?:[/-][0-9A-ZÇĞİÖŞÜ]+)*$/u;
export const UNNUMBERED_NOTE_MIN = 10;

/**
 * Problems the user can fix before asking for a location. Same rules as the
 * backend (address-rules.ts); the backend re-checks everything.
 */
export function addressProblems(values: AddressFormValues, context: AddressContext): Partial<Record<keyof AddressFormValues | 'location', string>> {
  const problems: Partial<Record<keyof AddressFormValues | 'location', string>> = {};
  if (!locationIds(values)) problems.location = 'Şehir, ilçe ve mahalle/köy seçin.';
  const body = addressPayload(values, context);
  const kind = body.addressKind;
  if (kind === 'BUILDING') {
    if (!body.street) problems.street = 'Cadde/sokak zorunludur.';
    if (!body.buildingNo) problems.buildingNo = 'Dış kapı numarası zorunludur.';
    else if (!BUILDING_NO_PATTERN.test(body.buildingNo.replace(/^(no|numara)\s*[:.]?\s*/i, '').replace(/\s+/g, '').toLocaleUpperCase('tr-TR'))) {
      problems.buildingNo = 'Geçerli bir kapı numarası girin (ör. 24, 10A, 24/B). Numara yoksa “Numarasız” seçin.';
    }
  }
  if (kind === 'PARCEL') {
    if (!body.cadastralBlock) problems.cadastralBlock = 'Ada zorunludur.';
    if (!body.parcelNumber) problems.parcelNumber = 'Parsel zorunludur.';
  }
  if (kind !== 'PARCEL' && Boolean(body.cadastralBlock) !== Boolean(body.parcelNumber)) {
    problems.parcelNumber = 'Ada ve parsel birlikte girilmelidir.';
  }
  if (body.parcelNumber && /^0+$/.test(body.parcelNumber)) problems.parcelNumber = 'Parsel numarası 0 olamaz.';
  if (body.cadastralBlock && !/^[0-9]+(?:[/-][0-9]+)?$/.test(body.cadastralBlock.replace(/\s+/g, ''))) problems.cadastralBlock = 'Ada yalnız rakamlardan oluşur.';
  if (body.parcelNumber && !/^[0-9]+(?:[/-][0-9]+)?$/.test(body.parcelNumber.replace(/\s+/g, ''))) problems.parcelNumber = 'Parsel yalnız rakamlardan oluşur.';
  if (kind === 'UNNUMBERED' && !(body.cadastralBlock && body.parcelNumber) && (body.addressNote ?? '').length < UNNUMBERED_NOTE_MIN) {
    problems.addressNote = `Numarasız adreste ada/parsel girin veya en az ${UNNUMBERED_NOTE_MIN} karakterlik bir adres tarifi yazın.`;
  }
  if (context.target === 'property' && kind !== 'PARCEL' && values.inSite) {
    if (!body.siteName) problems.siteName = 'Site içindeki taşınmazda site adı zorunludur.';
    const multi = values.siteHasMultipleBlocks || (context.projectBlockCount ?? 0) > 1;
    if (multi && !body.blockName) problems.blockName = 'Çok bloklu sitede blok bilgisi zorunludur.';
  }
  if (body.postalCode && !/^\d{5}$/.test(body.postalCode)) problems.postalCode = 'Posta kodu 5 haneli olmalıdır.';
  return problems;
}

// Backend validation messages (English, address-rules.ts) shown in Turkish.
const backendText: Record<string, string> = {
  'Street is required': 'Cadde/sokak zorunludur.',
  'Building number is required': 'Dış kapı numarası zorunludur.',
  'Unnumbered addresses need ada/parsel or an address description': 'Numarasız adreste ada/parsel veya adres tarifi gerekir.',
  'Ada is required (use 0 for a parcel without ada)': 'Ada zorunludur.',
  'Parcel number is required': 'Parsel zorunludur.',
  'Ada and parcel must be given together': 'Ada ve parsel birlikte girilmelidir.',
  'Parcel number must be greater than zero': 'Parsel numarası 0 olamaz.',
  'Site name is required': 'Site adı zorunludur.',
  'Block is required for a multi-block site': 'Çok bloklu sitede blok bilgisi zorunludur.',
  'Postal code does not belong to the selected city': 'Posta kodu seçilen şehre ait değil.',
  'Address kind is required': 'Adres türünü seçin.',
  'Address kind is not allowed for this property type': 'Bu emlak tipi için adres türü uygun değil.',
  'Location is required': 'Şehir, ilçe ve mahalle seçin.',
  'Structured address is incomplete': 'Adres bilgileri eksik.',
  'Structured address is required': 'Yayın için yapılandırılmış adres (cadde/sokak, kapı no veya ada/parsel) gerekir.',
  'address is generated from the structured address fields': 'Açık adres sistem tarafından üretilir.',
  'addressKind cannot be cleared': 'Adres türü kaldırılamaz.',
  'Invalid location': 'Seçilen şehir, ilçe ve mahalle birbiriyle uyumlu değil.',
};

export function addressMessageText(message: string) {
  if (backendText[message]) return backendText[message];
  const notAllowed = /^(\w+) is not allowed for this address$/.exec(message);
  if (notAllowed) return 'Bu adres türünde kullanılmayan bir alan gönderildi. Sayfayı yenileyip tekrar deneyin.';
  return message;
}

export type LocationView =
  | 'NONE'
  | 'CONFIRMED'
  | 'NEEDS_RECONFIRM'
  | 'LEGACY_UNVERIFIED';

/** Human status of the stored location for the address now in the form. */
export function locationView(
  record: (LocationState & { latitude?: string | null; addressKind?: AddressKind | null }) | null | undefined,
  addressChanged: boolean,
): LocationView {
  if (!record) return 'NONE';
  if (record.locationStatus === 'CONFIRMED' && record.locationConfirmedForCurrentAddress) {
    return addressChanged ? 'NEEDS_RECONFIRM' : 'CONFIRMED';
  }
  if (record.locationStatus === 'CONFIRMED') return 'NEEDS_RECONFIRM';
  if (!record.addressKind && record.latitude) return 'LEGACY_UNVERIFIED';
  return 'NONE';
}

export const locationViewText: Record<LocationView, string> = {
  NONE: 'Konum henüz belirlenmedi',
  CONFIRMED: 'Konum doğrulandı',
  NEEDS_RECONFIRM: 'Adres değişti, konum yeniden doğrulanmalı',
  LEGACY_UNVERIFIED: 'Eski kayıt: konum doğrulanmamış',
};

/** Location ids + structured fields (+ inSite for listings) for a save body. */
export function addressSaveBody(values: AddressFormValues, context: AddressContext) {
  const body: Record<string, unknown> = { ...(locationIds(values) ?? {}), ...addressPayload(values, context) };
  if (context.target === 'property') {
    body.inSite = context.propertyType !== 'LAND' && values.inSite;
  }
  return body;
}

/** Changes when anything the save body carries changes (dirty check). */
export function addressSignature(values: AddressFormValues, context: AddressContext) {
  return JSON.stringify(addressSaveBody(values, context));
}
