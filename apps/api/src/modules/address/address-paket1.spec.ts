import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AddressKind, PropertyType } from '../../generated/prisma/enums';
import { UpdatePropertyDto } from '../properties/dto/update-property.dto';
import {
  ADDRESS_FINGERPRINT_VERSION,
  computeAddressFingerprint,
  noteIdentifiesAddress,
} from './address-fingerprint';
import {
  AddressRuleContext,
  emptyStructuredAddress,
  forbiddenAddressFields,
  structuredAddressProblems,
  StructuredAddressValues,
} from './address-rules';

const CITY = '11111111-1111-4111-8111-111111111111';
const DISTRICT = '22222222-2222-4222-8222-222222222222';
const HOOD = '33333333-3333-4333-8333-333333333333';

const values = (
  patch: Partial<StructuredAddressValues>,
): StructuredAddressValues => ({
  ...emptyStructuredAddress(),
  ...patch,
});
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
  problems.map((p) => p.field);
const fp = (patch: Record<string, unknown>) =>
  computeAddressFingerprint({
    cityId: CITY,
    districtId: DISTRICT,
    neighborhoodId: HOOD,
    addressKind: AddressKind.BUILDING,
    street: 'Örnek Sokak',
    buildingNo: '5',
    ...patch,
  });

describe('Paket 1 address rule fixes', () => {
  it('lets land carry an optional street; ada/parsel stay required', () => {
    expect(
      forbiddenAddressFields('property', AddressKind.PARCEL, false),
    ).not.toContain('street');
    expect(
      structuredAddressProblems(
        values({
          addressKind: AddressKind.PARCEL,
          street: 'Tarla Yolu',
          cadastralBlock: '12',
          parcelNumber: '3',
        }),
        ctx({ propertyType: PropertyType.LAND }),
      ),
    ).toEqual([]);
    expect(
      fields(
        structuredAddressProblems(
          values({ addressKind: AddressKind.PARCEL, street: 'Tarla Yolu' }),
          ctx({ propertyType: PropertyType.LAND }),
        ),
      ),
    ).toEqual(['cadastralBlock', 'parcelNumber']);
  });

  it('requires a block for a multi-block site even without a project', () => {
    const site = values({
      addressKind: AddressKind.BUILDING,
      street: 'A Sokak',
      buildingNo: '1',
      siteName: 'Yuva Sitesi',
      siteHasMultipleBlocks: true,
    });
    expect(
      fields(structuredAddressProblems(site, ctx({ inSite: true }))),
    ).toEqual(['blockName']);
    expect(
      structuredAddressProblems(
        { ...site, blockName: 'C' },
        ctx({ inSite: true }),
      ),
    ).toEqual([]);
    expect(
      structuredAddressProblems(
        { ...site, siteHasMultipleBlocks: false },
        ctx({ inSite: true }),
      ),
    ).toEqual([]);
    // Project block count still applies.
    expect(
      fields(
        structuredAddressProblems(
          { ...site, siteHasMultipleBlocks: null },
          ctx({ inSite: true, projectBlockCount: 2 }),
        ),
      ),
    ).toEqual(['blockName']);
  });

  it('forbids the multi-block flag outside a site, for land and for projects', () => {
    expect(
      forbiddenAddressFields('property', AddressKind.BUILDING, false),
    ).toContain('siteHasMultipleBlocks');
    expect(
      forbiddenAddressFields('property', AddressKind.PARCEL, true),
    ).toContain('siteHasMultipleBlocks');
    expect(
      forbiddenAddressFields('project', AddressKind.BUILDING, false),
    ).toContain('siteHasMultipleBlocks');
    expect(
      forbiddenAddressFields('property', AddressKind.BUILDING, true),
    ).not.toContain('siteHasMultipleBlocks');
  });

  it('accepts only a boolean multi-block flag in the DTO', () => {
    const ok = plainToInstance(UpdatePropertyDto, {
      siteHasMultipleBlocks: true,
    });
    expect(
      validateSync(ok, { whitelist: true, forbidNonWhitelisted: true }),
    ).toEqual([]);
    const bad = plainToInstance(UpdatePropertyDto, {
      siteHasMultipleBlocks: 'yes',
    });
    expect(validateSync(bad).length).toBeGreaterThan(0);
  });
});

describe('address fingerprint v2', () => {
  it('is versioned', () => {
    expect(ADDRESS_FINGERPRINT_VERSION).toBe('yuva-address-v2');
  });

  it('uses the note when it identifies an unnumbered address', () => {
    const unnumbered = {
      cityId: CITY,
      districtId: DISTRICT,
      neighborhoodId: HOOD,
      addressKind: AddressKind.UNNUMBERED,
      street: null,
      buildingNo: null,
    };
    expect(noteIdentifiesAddress(unnumbered)).toBe(true);
    expect(
      fp({ ...unnumbered, addressNote: 'Camii karşısındaki müstakil ev' }),
    ).not.toBe(
      fp({ ...unnumbered, addressNote: 'Okulun arkasındaki yeşil ev' }),
    );
    // Whitespace / case only: same place.
    expect(
      fp({ ...unnumbered, addressNote: 'Camii  karşısındaki müstakil EV' }),
    ).toBe(
      fp({ ...unnumbered, addressNote: 'camii karşısındaki müstakil ev' }),
    );
  });

  it('ignores the note when ada/parsel identify the unnumbered address', () => {
    const withParcel = {
      cityId: CITY,
      districtId: DISTRICT,
      neighborhoodId: HOOD,
      addressKind: AddressKind.UNNUMBERED,
      street: null,
      buildingNo: null,
      cadastralBlock: '12',
      parcelNumber: '3',
    };
    expect(noteIdentifiesAddress(withParcel)).toBe(false);
    expect(fp({ ...withParcel, addressNote: 'birinci not metni' })).toBe(
      fp({ ...withParcel, addressNote: 'ikinci not metni' }),
    );
  });

  it('ignores note edits on numbered addresses', () => {
    expect(fp({ addressNote: 'zil 3, kapı kodu yok' })).toBe(
      fp({ addressNote: 'arka kapıdan girin' }),
    );
    expect(fp({ addressNote: 'zil 3' })).toBe(fp({}));
  });
});
