import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  AddressKind,
  PropertyType,
  SettlementType,
} from '../../generated/prisma/enums';
import { UpdateProjectDto } from '../projects/dto/save-project.dto';
import { UpdatePropertyDto } from '../properties/dto/update-property.dto';
import { publicationProblems } from '../properties/property-publication';
import { projectPublicationProblems } from '../projects/project-rules';
import { computeAddressFingerprint } from './address-fingerprint';
import { formatStandardAddress } from './address-format';
import {
  addressSearchKey,
  BUILDING_NO_PATTERN,
  cleanAddressText,
  normalizeBuildingNo,
  normalizeCadastralNo,
  normalizePostalCode,
  POSTAL_CODE_PATTERN,
} from './address-normalizer';
import {
  allowedAddressKinds,
  AddressRuleContext,
  emptyStructuredAddress,
  structuredAddressProblems,
  StructuredAddressValues,
} from './address-rules';
import {
  pickStructuredInput,
  presentStructuredAddress,
  resolveStructuredAddress,
  ResolveStructuredAddressParams,
} from './structured-address';

const CITY = '11111111-1111-4111-8111-111111111111';
const DISTRICT = '22222222-2222-4222-8222-222222222222';
const NEIGHBORHOOD = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';

const base = {
  city: 'Konya',
  district: 'Selçuklu',
  neighborhood: 'Yazır',
  settlementType: SettlementType.NEIGHBORHOOD,
};

const values = (
  patch: Partial<StructuredAddressValues>,
): StructuredAddressValues => ({ ...emptyStructuredAddress(), ...patch });

const ctx = (patch: Partial<AddressRuleContext> = {}): AddressRuleContext => ({
  target: 'property',
  propertyType: PropertyType.APARTMENT,
  inSite: false,
  hasLocation: true,
  cityCode: '42',
  projectBlockCount: null,
  ...patch,
});

const fields = (problems: Array<{ field: string }>) =>
  problems.map((problem) => problem.field);

const fp = (patch: Record<string, unknown> = {}) =>
  computeAddressFingerprint({
    cityId: CITY,
    districtId: DISTRICT,
    neighborhoodId: NEIGHBORHOOD,
    addressKind: AddressKind.BUILDING,
    street: 'Örnek Sokak',
    buildingNo: '24/B',
    buildingName: 'Yuva Apartmanı',
    siteName: null,
    blockName: null,
    cadastralBlock: null,
    parcelNumber: null,
    postalCode: '42050',
    ...patch,
  });

describe('address normalization', () => {
  it('trims, collapses spaces and drops invisible characters', () => {
    expect(cleanAddressText('  Örnek   Sokak ​ ')).toBe('Örnek Sokak');
    expect(cleanAddressText('Örnek\tSokak\nNo')).toBe('Örnek Sokak No');
  });

  it('keeps Turkish characters and normalizes unicode to NFC', () => {
    const decomposed = 'Selçuklu'; // c + combining cedilla
    expect(cleanAddressText(decomposed)).toBe('Selçuklu');
    expect(addressSearchKey(decomposed)).toBe(addressSearchKey('Selçuklu'));
    expect(cleanAddressText('Selçuklu')).not.toBe('Selcuklu');
  });

  it('treats empty, blank and missing values alike', () => {
    expect(cleanAddressText('')).toBeNull();
    expect(cleanAddressText('   ')).toBeNull();
    expect(cleanAddressText(null)).toBeNull();
    expect(cleanAddressText(undefined)).toBeNull();
  });

  it('lower-cases the Turkish way and expands abbreviations', () => {
    expect(addressSearchKey('İSTİKLAL CAD.')).toBe('istiklal caddesi');
    expect(addressSearchKey('Istiklal Cd')).toBe('ıstiklal caddesi');
    expect(addressSearchKey('Örnek Sk.')).toBe(addressSearchKey('örnek sokak'));
    expect(addressSearchKey('Atatürk Blv.')).toBe('atatürk bulvarı');
    expect(addressSearchKey('Yazır Mah.')).toBe('yazır mahallesi');
  });

  it('does not merge different real names', () => {
    expect(addressSearchKey('Selçuklu')).not.toBe(addressSearchKey('Selcuklu'));
    expect(addressSearchKey('Cumhuriyet Caddesi')).not.toBe(
      addressSearchKey('Cumhuriyet Sokak'),
    );
  });

  it('normalizes building numbers and keeps letters', () => {
    expect(normalizeBuildingNo(' No: 24 / b ')).toBe('24/B');
    expect(normalizeBuildingNo('24 a')).toBe('24A');
    expect(normalizeBuildingNo('18 - 20')).toBe('18-20');
    expect(normalizeBuildingNo('2l')).toBe('2L');
    for (const ok of ['24', '24A', '12/B', '18-20', '135/1', '10']) {
      expect(BUILDING_NO_PATTERN.test(normalizeBuildingNo(ok)!)).toBe(true);
    }
    for (const bad of ['0', '-', 'yok', 'bilinmiyor', '00', 'A']) {
      const normalized = normalizeBuildingNo(bad);
      expect(normalized && BUILDING_NO_PATTERN.test(normalized)).toBeFalsy();
    }
  });

  it('keeps postal code leading zeros', () => {
    expect(normalizePostalCode(' 01 720 ')).toBe('01720');
    expect(POSTAL_CODE_PATTERN.test('01720')).toBe(true);
    expect(POSTAL_CODE_PATTERN.test('1720')).toBe(false);
    expect(POSTAL_CODE_PATTERN.test('99000')).toBe(false);
    expect(POSTAL_CODE_PATTERN.test('00123')).toBe(false);
  });

  it('normalizes ada/parsel numbers without inventing values', () => {
    expect(normalizeCadastralNo('0125')).toBe('125');
    expect(normalizeCadastralNo('0')).toBe('0');
    expect(normalizeCadastralNo(' 12 / 03 ')).toBe('12/3');
    expect(normalizeCadastralNo('abc')).toBe('abc');
  });
});

describe('standard address generation', () => {
  const format = (patch: Record<string, unknown>) =>
    formatStandardAddress({
      ...base,
      kind: AddressKind.BUILDING,
      ...patch,
    });

  it('formats a numbered apartment / house / villa / workplace', () => {
    expect(
      format({
        street: 'Örnek Sokak',
        buildingName: 'Yuva Apartmanı',
        buildingNo: '24/B',
      }),
    ).toBe(
      'Yazır Mahallesi, Örnek Sokak, Yuva Apartmanı, No: 24/B, Selçuklu/Konya',
    );
    expect(format({ street: 'Örnek Sokak', buildingNo: '7' })).toBe(
      'Yazır Mahallesi, Örnek Sokak, No: 7, Selçuklu/Konya',
    );
  });

  it('formats a site address with block', () => {
    expect(
      format({
        street: 'Örnek Caddesi',
        siteName: 'Yuva Sitesi',
        blockName: 'B',
        buildingNo: '15',
      }),
    ).toBe(
      'Yazır Mahallesi, Örnek Caddesi, Yuva Sitesi, B Blok, No: 15, Selçuklu/Konya',
    );
    expect(
      format({ street: 'X Sokak', blockName: 'C Blok', buildingNo: '1' }),
    ).toContain('C Blok, No: 1');
  });

  it('formats land with ada/parsel', () => {
    expect(
      formatStandardAddress({
        ...base,
        district: 'Meram',
        neighborhood: 'Örnek',
        kind: AddressKind.PARCEL,
        cadastralBlock: '125',
        parcelNumber: '8',
      }),
    ).toBe('Örnek Mahallesi, Ada: 125, Parsel: 8, Meram/Konya');
  });

  it('formats a village address', () => {
    expect(
      formatStandardAddress({
        ...base,
        neighborhood: 'Örnek',
        settlementType: SettlementType.VILLAGE,
        district: 'Seydişehir',
        kind: AddressKind.PARCEL,
        cadastralBlock: '42',
        parcelNumber: '7',
      }),
    ).toBe('Örnek Köyü, Ada: 42, Parsel: 7, Seydişehir/Konya');
  });

  it('formats an unnumbered property and a project', () => {
    expect(
      format({
        kind: AddressKind.UNNUMBERED,
        street: 'Çevre Yolu',
        cadastralBlock: '0',
        parcelNumber: '12',
      }),
    ).toBe('Yazır Mahallesi, Çevre Yolu, Ada: 0, Parsel: 12, Selçuklu/Konya');
    expect(
      format({
        kind: AddressKind.UNNUMBERED,
        siteName: 'Yuva Park Evleri',
      }),
    ).toBe('Yazır Mahallesi, Yuva Park Evleri, Selçuklu/Konya');
  });

  it('skips empty parts without stray commas or "null"', () => {
    const text = format({
      street: '  ',
      buildingNo: '3',
      buildingName: null,
      siteName: undefined,
    });
    expect(text).toBe('Yazır Mahallesi, No: 3, Selçuklu/Konya');
    expect(text).not.toMatch(/null|undefined|, ,|,,/);
  });

  it('does not repeat neighborhood/street/block suffixes', () => {
    expect(
      format({
        neighborhood: 'Yazır Mahallesi',
        street: 'A Sokak Sokak',
        buildingNo: '1',
      }),
    ).toBe('Yazır Mahallesi, A Sokak, No: 1, Selçuklu/Konya');
    expect(
      format({ blockName: 'B Blok', street: 'A', buildingNo: '1' }),
    ).not.toContain('Blok Blok');
  });

  it('adds the postal code before district/city', () => {
    expect(
      format({ street: 'A Sokak', buildingNo: '1', postalCode: '42050' }),
    ).toBe('Yazır Mahallesi, A Sokak, No: 1, 42050 Selçuklu/Konya');
  });

  it('does not show a missing ada as 0', () => {
    expect(
      format({
        kind: AddressKind.PARCEL,
        parcelNumber: '8',
        cadastralBlock: null,
      }),
    ).toBe('Yazır Mahallesi, Parsel: 8, Selçuklu/Konya');
  });
});

describe('address rules', () => {
  it('limits address kinds by property type and target', () => {
    expect(allowedAddressKinds('property', PropertyType.LAND)).toEqual([
      AddressKind.PARCEL,
    ]);
    expect(allowedAddressKinds('property', PropertyType.VILLA)).not.toContain(
      AddressKind.PARCEL,
    );
    expect(allowedAddressKinds('project', null)).not.toContain(
      AddressKind.PARCEL,
    );
  });

  it('requires location', () => {
    expect(
      fields(
        structuredAddressProblems(
          values({
            addressKind: AddressKind.BUILDING,
            street: 'A',
            buildingNo: '1',
          }),
          ctx({ hasLocation: false }),
        ),
      ),
    ).toEqual(['location']);
  });

  it('requires street and building number for numbered buildings', () => {
    expect(
      fields(
        structuredAddressProblems(
          values({ addressKind: AddressKind.BUILDING }),
          ctx(),
        ),
      ),
    ).toEqual(['street', 'buildingNo']);
    for (const type of [
      PropertyType.APARTMENT,
      PropertyType.HOUSE,
      PropertyType.VILLA,
      PropertyType.WORKPLACE,
    ]) {
      expect(
        structuredAddressProblems(
          values({
            addressKind: AddressKind.BUILDING,
            street: 'A',
            buildingNo: '1',
          }),
          ctx({ propertyType: type }),
        ),
      ).toEqual([]);
    }
  });

  it('accepts an unnumbered address only with an alternative identifier', () => {
    expect(
      fields(
        structuredAddressProblems(
          values({ addressKind: AddressKind.UNNUMBERED }),
          ctx(),
        ),
      ),
    ).toEqual(['addressNote']);
    expect(
      fields(
        structuredAddressProblems(
          values({ addressKind: AddressKind.UNNUMBERED, addressNote: 'kısa' }),
          ctx(),
        ),
      ),
    ).toEqual(['addressNote']);
    expect(
      structuredAddressProblems(
        values({
          addressKind: AddressKind.UNNUMBERED,
          addressNote: 'Köy girişindeki camiden sonra ikinci ev',
        }),
        ctx({ propertyType: PropertyType.HOUSE }),
      ),
    ).toEqual([]);
    expect(
      structuredAddressProblems(
        values({
          addressKind: AddressKind.UNNUMBERED,
          cadastralBlock: '101',
          parcelNumber: '5',
        }),
        ctx(),
      ),
    ).toEqual([]);
  });

  it('requires ada and parsel for land, ada 0 is the explicit no-ada case', () => {
    expect(
      fields(
        structuredAddressProblems(
          values({ addressKind: AddressKind.PARCEL, cadastralBlock: '125' }),
          ctx({ propertyType: PropertyType.LAND }),
        ),
      ),
    ).toEqual(['parcelNumber']);
    expect(
      fields(
        structuredAddressProblems(
          values({ addressKind: AddressKind.PARCEL, parcelNumber: '8' }),
          ctx({ propertyType: PropertyType.LAND }),
        ),
      ),
    ).toEqual(['cadastralBlock']);
    expect(
      structuredAddressProblems(
        values({
          addressKind: AddressKind.PARCEL,
          cadastralBlock: '0',
          parcelNumber: '8',
        }),
        ctx({ propertyType: PropertyType.LAND }),
      ),
    ).toEqual([]);
    expect(
      fields(
        structuredAddressProblems(
          values({
            addressKind: AddressKind.PARCEL,
            cadastralBlock: '1',
            parcelNumber: '0',
          }),
          ctx({ propertyType: PropertyType.LAND }),
        ),
      ),
    ).toEqual(['parcelNumber']);
  });

  it('rejects a kind that does not fit the property type', () => {
    expect(
      fields(
        structuredAddressProblems(
          values({
            addressKind: AddressKind.BUILDING,
            street: 'A',
            buildingNo: '1',
          }),
          ctx({ propertyType: PropertyType.LAND }),
        ),
      ),
    ).toEqual(['addressKind']);
  });

  it('requires a site name inside a site and a block for multi-block projects', () => {
    const building = values({
      addressKind: AddressKind.BUILDING,
      street: 'A',
      buildingNo: '1',
    });
    expect(
      fields(structuredAddressProblems(building, ctx({ inSite: true }))),
    ).toEqual(['siteName']);
    expect(
      fields(
        structuredAddressProblems(
          { ...building, siteName: 'Yuva Sitesi' },
          ctx({ inSite: true, projectBlockCount: 3 }),
        ),
      ),
    ).toEqual(['blockName']);
    expect(
      structuredAddressProblems(
        { ...building, siteName: 'Yuva Sitesi' },
        ctx({ inSite: true, projectBlockCount: 1 }),
      ),
    ).toEqual([]);
  });

  it('rejects a postal code of another city', () => {
    expect(
      fields(
        structuredAddressProblems(
          values({
            addressKind: AddressKind.BUILDING,
            street: 'A',
            buildingNo: '1',
            postalCode: '06100',
          }),
          ctx(),
        ),
      ),
    ).toEqual(['postalCode']);
  });

  it('lets a project skip the building number when unnumbered', () => {
    expect(
      structuredAddressProblems(
        values({
          addressKind: AddressKind.UNNUMBERED,
          siteName: 'Yuva Park',
          cadastralBlock: '1200',
          parcelNumber: '4',
        }),
        ctx({ target: 'project', propertyType: null }),
      ),
    ).toEqual([]);
  });
});

describe('address DTO validation', () => {
  const errors = (dto: object, Klass: new () => object = UpdatePropertyDto) =>
    validateSync(plainToInstance(Klass, dto), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }).map((error) => error.property);

  it('accepts structured fields and normalizes them', () => {
    const dto = plainToInstance(UpdatePropertyDto, {
      addressKind: 'BUILDING',
      street: '  Örnek   Sokak ',
      buildingNo: 'no: 24 / b',
      postalCode: 42050,
      cadastralBlock: '0125',
    });
    expect(validateSync(dto)).toEqual([]);
    expect(dto.street).toBe('Örnek Sokak');
    expect(dto.buildingNo).toBe('24/B');
    expect(dto.postalCode).toBe('42050');
    expect(dto.cadastralBlock).toBe('125');
  });

  it('rejects placeholders, bad postal codes, markup and long values', () => {
    expect(errors({ buildingNo: '0' })).toContain('buildingNo');
    expect(errors({ buildingNo: 'bilinmiyor' })).toContain('buildingNo');
    expect(errors({ postalCode: '4205' })).toContain('postalCode');
    expect(errors({ street: '<script>x</script>' })).toContain('street');
    expect(errors({ addressNote: 'a'.repeat(301) })).toContain('addressNote');
    expect(errors({ street: 'a'.repeat(101) })).toContain('street');
    expect(errors({ parcelNumber: 'abc' })).toContain('parcelNumber');
    expect(errors({ addressKind: 'HOUSE' })).toContain('addressKind');
  });

  it('turns blank strings into null and never accepts a client fingerprint', () => {
    const dto = plainToInstance(UpdatePropertyDto, { street: '   ' });
    expect(validateSync(dto)).toEqual([]);
    expect(dto.street).toBeNull();
    expect(errors({ addressFingerprint: 'a'.repeat(64) })).toContain(
      'addressFingerprint',
    );
  });

  it('does not offer buildingName on projects', () => {
    expect(errors({ buildingName: 'X' }, UpdateProjectDto)).toContain(
      'buildingName',
    );
    expect(errors({ siteName: 'Yuva Park' }, UpdateProjectDto)).toEqual([]);
  });
});

describe('address fingerprint', () => {
  it('is deterministic for the same address', () => {
    expect(fp()).toBe(fp());
    expect(fp()).toMatch(/^[0-9a-f]{64}$/);
  });

  it('ignores whitespace, case and abbreviation differences', () => {
    expect(fp({ street: '  örnek   sk. ' })).toBe(fp());
    expect(fp({ buildingNo: '24 / b' })).toBe(fp());
    expect(fp({ cityId: CITY.toUpperCase() })).toBe(fp());
  });

  it.each([
    ['city', { cityId: OTHER }],
    ['district', { districtId: OTHER }],
    ['neighborhood', { neighborhoodId: OTHER }],
    ['street', { street: 'Başka Sokak' }],
    ['building number', { buildingNo: '26' }],
    ['block', { blockName: 'C' }],
    ['site', { siteName: 'Yuva Sitesi' }],
    ['building name', { buildingName: 'Başka Apartmanı' }],
    ['ada', { cadastralBlock: '125' }],
    ['parsel', { parcelNumber: '9' }],
    ['postal code', { postalCode: '42060' }],
    ['kind', { addressKind: AddressKind.UNNUMBERED }],
  ])('changes when the %s changes', (_name, patch) => {
    expect(fp(patch)).not.toBe(fp());
  });

  it('does not depend on non-location data or the address note', () => {
    const withExtra = computeAddressFingerprint({
      cityId: CITY,
      districtId: DISTRICT,
      neighborhoodId: NEIGHBORHOOD,
      addressKind: AddressKind.BUILDING,
      street: 'Örnek Sokak',
      buildingNo: '24/B',
      buildingName: 'Yuva Apartmanı',
      postalCode: '42050',
      ...({ price: '1', photos: ['a'], addressNote: 'zil 3' } as object),
    });
    expect(withExtra).toBe(fp());
  });
});

describe('resolveStructuredAddress', () => {
  const catalogRow = {
    name: 'Yazır',
    districtId: DISTRICT,
    sourceId: 1,
    settlementType: SettlementType.NEIGHBORHOOD,
    postalCode: '42050',
    postalCodeStatus: 'OFFICIAL',
    district: {
      name: 'Selçuklu',
      cityId: CITY,
      sourceId: 2,
      city: { name: 'Konya', code: '42', sourceId: 42 },
    },
  };
  const db = (row: unknown = catalogRow) =>
    ({
      neighborhood: { findUnique: jest.fn().mockResolvedValue(row) },
    }) as never;

  const params = (
    patch: Partial<ResolveStructuredAddressParams>,
  ): ResolveStructuredAddressParams => ({
    target: 'property',
    current: null,
    input: {},
    addressGiven: false,
    location: {
      cityId: CITY,
      districtId: DISTRICT,
      neighborhoodId: NEIGHBORHOOD,
    },
    contextChanged: true,
    propertyType: PropertyType.APARTMENT,
    inSite: false,
    projectBlockCount: null,
    requireComplete: false,
    ...patch,
  });

  const stored = {
    addressKind: AddressKind.BUILDING,
    street: 'Örnek Sokak',
    buildingNo: '24/B',
    buildingName: null,
    siteName: null,
    blockName: null,
    postalCode: null,
    addressNote: null,
    cadastralBlock: null,
    parcelNumber: null,
    addressFingerprint: 'x'.repeat(64),
  };

  it('leaves legacy records alone', async () => {
    await expect(
      resolveStructuredAddress(db(), params({})),
    ).resolves.toBeNull();
  });

  it('generates address and fingerprint from catalog names', async () => {
    const data = await resolveStructuredAddress(
      db(),
      params({
        input: {
          addressKind: AddressKind.BUILDING,
          street: 'Örnek Sokak',
          buildingNo: '24/B',
        },
      }),
    );
    expect(data?.address).toBe(
      'Yazır Mahallesi, Örnek Sokak, No: 24/B, Selçuklu/Konya',
    );
    expect(data?.addressFingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('keeps the fingerprint out of non-address updates', async () => {
    await expect(
      resolveStructuredAddress(
        db(),
        params({ current: stored, input: {}, contextChanged: false }),
      ),
    ).resolves.toBeNull();
  });

  it('merges a partial update with the stored address', async () => {
    const data = await resolveStructuredAddress(
      db(),
      params({ current: stored, input: { buildingNo: '26' } }),
    );
    expect(data?.street).toBe('Örnek Sokak');
    expect(data?.buildingNo).toBe('26');
    expect(data?.address).toContain('No: 26');
  });

  it('refuses a client address on structured records and implicit opt-in', async () => {
    await expect(
      resolveStructuredAddress(
        db(),
        params({ current: stored, addressGiven: true }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      resolveStructuredAddress(db(), params({ input: { street: 'A' } })),
    ).rejects.toThrow('addressKind is required');
    await expect(
      resolveStructuredAddress(
        db(),
        params({ current: stored, input: { addressKind: null } }),
      ),
    ).rejects.toThrow('addressKind cannot be cleared');
  });

  it('clears site fields when the listing leaves the site, rejects them when sent', async () => {
    const inSite = { ...stored, siteName: 'Yuva Sitesi', blockName: 'B' };
    const data = await resolveStructuredAddress(
      db(),
      params({ current: inSite, inSite: false }),
    );
    expect(data?.siteName).toBeNull();
    expect(data?.blockName).toBeNull();
    await expect(
      resolveStructuredAddress(
        db(),
        params({ current: stored, input: { siteName: 'X' }, inSite: false }),
      ),
    ).rejects.toThrow('siteName is not allowed');
  });

  it('allows incomplete drafts but not incomplete published records', async () => {
    const draft = await resolveStructuredAddress(
      db(),
      params({ input: { addressKind: AddressKind.BUILDING } }),
    );
    expect(draft?.addressKind).toBe(AddressKind.BUILDING);
    await expect(
      resolveStructuredAddress(
        db(),
        params({
          input: { addressKind: AddressKind.BUILDING },
          requireComplete: true,
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a kind that does not match the type even in drafts', async () => {
    await expect(
      resolveStructuredAddress(
        db(),
        params({
          propertyType: PropertyType.LAND,
          input: { addressKind: AddressKind.BUILDING },
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects non-catalog and mismatched locations', async () => {
    await expect(
      resolveStructuredAddress(
        db({ ...catalogRow, sourceId: null }),
        params({ input: { addressKind: AddressKind.BUILDING } }),
      ),
    ).rejects.toThrow('Invalid location');
    await expect(
      resolveStructuredAddress(
        db({ ...catalogRow, districtId: OTHER }),
        params({ input: { addressKind: AddressKind.BUILDING } }),
      ),
    ).rejects.toThrow('Invalid location');
    await expect(
      resolveStructuredAddress(
        db(null),
        params({ input: { addressKind: AddressKind.BUILDING } }),
      ),
    ).rejects.toThrow('Invalid location');
  });

  it('keeps a structured draft without location address-less', async () => {
    const data = await resolveStructuredAddress(
      db(),
      params({
        location: { cityId: null, districtId: null, neighborhoodId: null },
        input: { addressKind: AddressKind.BUILDING, street: 'A' },
      }),
    );
    expect(data?.address).toBeNull();
    expect(data?.addressFingerprint).toBeNull();
  });

  it('picks only sent structured keys', () => {
    expect(
      pickStructuredInput('project', {
        street: 'A',
        buildingName: 'X',
        postalCode: '',
        siteName: undefined,
      }),
    ).toEqual({ street: 'A', postalCode: null });
  });

  it('hides note and fingerprint from the public view', () => {
    const view = presentStructuredAddress(
      { ...stored, addressNote: 'zil 3' },
      'public',
    );
    expect(view).not.toHaveProperty('addressNote');
    expect(view).not.toHaveProperty('addressFingerprint');
    expect(presentStructuredAddress(stored, 'owner')).toHaveProperty(
      'addressFingerprint',
    );
  });
});

describe('publication rules with structured addresses', () => {
  const listing = {
    title: 'Satılık daire',
    description: 'Geniş ve aydınlık, merkezi konumda daire.',
    listingType: 'SALE',
    propertyType: PropertyType.APARTMENT,
    price: { lte: () => false },
    grossAreaM2: { lte: () => false },
    netAreaM2: null,
    rooms: 3,
    livingRooms: 1,
    floor: null,
    totalFloors: null,
    heatingType: null,
    cityId: CITY,
    districtId: DISTRICT,
    neighborhoodId: NEIGHBORHOOD,
    address: 'Yazır Mahallesi, A Sokak, No: 1, Selçuklu/Konya',
  } as unknown as Parameters<typeof publicationProblems>[0];
  const cover = [{ isCover: true }];

  it('keeps legacy listings publishable in legacy mode only', () => {
    const previous = process.env.LOCATION_PUBLISH_MODE;
    try {
      process.env.LOCATION_PUBLISH_MODE = 'legacy';
      expect(publicationProblems(listing, cover)).toEqual([]);
      delete process.env.LOCATION_PUBLISH_MODE; // default: strict
      expect(publicationProblems(listing, cover)).toEqual([
        'Structured address is required',
      ]);
    } finally {
      if (previous === undefined) delete process.env.LOCATION_PUBLISH_MODE;
      else process.env.LOCATION_PUBLISH_MODE = previous;
    }
  });

  it('blocks an incomplete structured listing', () => {
    expect(
      publicationProblems(
        {
          ...listing,
          structured: {
            addressKind: AddressKind.BUILDING,
            addressFingerprint: null,
          },
        },
        cover,
      ),
    ).toEqual(
      expect.arrayContaining([
        'Street is required',
        'Structured address is incomplete',
      ]),
    );
  });

  it('passes a complete structured listing', () => {
    expect(
      publicationProblems(
        {
          ...listing,
          structured: {
            addressKind: AddressKind.BUILDING,
            street: 'A Sokak',
            buildingNo: '1',
            addressFingerprint: 'f'.repeat(64),
          },
        },
        cover,
      ),
    ).toEqual([]);
  });

  it('reports structured project gaps by field', () => {
    const project = {
      name: 'Yuva Park',
      projectType: 'RESIDENTIAL_PROJECT',
      description: 'Bahçeli konut projesi, sosyal tesisli.',
      constructionStatus: 'PLANNED',
      cityId: CITY,
      districtId: DISTRICT,
      neighborhoodId: NEIGHBORHOOD,
      address: 'Yazır Mahallesi, Selçuklu/Konya',
      addressKind: AddressKind.UNNUMBERED,
      addressFingerprint: 'f'.repeat(64),
    };
    expect(projectPublicationProblems(project, 1, 1)).toEqual(['addressNote']);
    expect(
      projectPublicationProblems(
        { ...project, cadastralBlock: '1', parcelNumber: '2' },
        1,
        1,
      ),
    ).toEqual([]);
  });
});
