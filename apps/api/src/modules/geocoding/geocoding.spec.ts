import { HttpStatus } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import {
  AddressKind,
  GeocodeMatchLevel,
  LocationStatus,
} from '../../generated/prisma/enums';
import {
  readCandidate,
  signCandidate,
  CandidatePayload,
} from './candidate-token';
import { inTurkeyBox, parseCoordinates } from './coordinates';
import { locationPublishMode, readGeocodingConfig } from './geocoding.config';
import { GeoException } from './geocoding-errors';
import { GeocodingService } from './geocoding.service';
import {
  assertLocationPublishable,
  assertPublishedAddressUnchanged,
  isLocationConfirmed,
  publicCoordinates,
} from './location-state';
import { adminChecks, analysePlace, buildingCheck, compareKey } from './match';
import {
  FixtureGeocodingProvider,
  fixturePlace,
} from './providers/fixture.provider';
import { GeoapifyProvider, toPlace } from './providers/geoapify.provider';
import { ProviderError } from './providers/geocoding-provider';
import type { PrismaService } from '../../database/prisma/prisma.service';
import type { GeocodingConfig } from './geocoding.config';

const SECRET = 'test-secret-value-for-tokens-only';
const names = {
  province: 'İstanbul',
  district: 'Fatih',
  neighborhood: 'Alemdar',
};

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof GeoException ? error.code : 'OTHER';
  }
  return null;
};

describe('Turkish admin field mapping', () => {
  it('reads province from county and district from city', () => {
    const place = fixturePlace({
      county: 'İstanbul',
      city: 'Fatih',
      suburb: 'Alemdar Mahallesi',
    });
    expect(adminChecks(place, names)).toEqual({
      province: 'MATCH',
      district: 'MATCH',
      neighborhood: 'MATCH',
    });
  });

  it('treats a missing district as MISSING, not a mismatch', () => {
    // city holds the province name, district only in address_line2 or absent
    const place = fixturePlace({ county: 'İstanbul', city: 'İstanbul' });
    expect(adminChecks(place, names).district).toBe('MISSING');
    expect(adminChecks(place, names).neighborhood).toBe('MISSING');
    const textOnly = fixturePlace({
      county: 'İstanbul',
      city: 'İstanbul',
      addressLine2: '34134 Fatih, İstanbul',
    });
    expect(adminChecks(textOnly, names).district).toBe('MATCH');
  });

  it('flags an explicit other district or province', () => {
    expect(
      adminChecks(fixturePlace({ county: 'İstanbul', city: 'Kadıköy' }), names)
        .district,
    ).toBe('MISMATCH');
    expect(
      adminChecks(fixturePlace({ county: 'Ankara', city: 'Çankaya' }), names)
        .province,
    ).toBe('MISMATCH');
  });

  it('folds Turkish letters and suffixes for comparison only', () => {
    expect(compareKey('Alemdar Mah.')).toBe(compareKey('ALEMDAR MAHALLESİ'));
    expect(compareKey('Şişli')).toBe('sisli');
  });

  it('compares building numbers after normalization', () => {
    expect(buildingCheck(fixturePlace({ housenumber: '24 b' }), '24/B')).toBe(
      'MISMATCH',
    );
    expect(buildingCheck(fixturePlace({ housenumber: '24/B' }), '24/b')).toBe(
      'MATCH',
    );
    expect(buildingCheck(fixturePlace({ housenumber: null }), '24')).toBe(
      'MISSING',
    );
    expect(buildingCheck(fixturePlace(), null)).toBe('NOT_APPLICABLE');
  });

  it('does not trust an echoed house number without building evidence', () => {
    // FAZ 5.1 NEG-02: non-existent number returned as a building with
    // confidence_building_level 0.
    const echoed = analysePlace(
      fixturePlace({
        county: 'İstanbul',
        city: 'Fatih',
        housenumber: '987',
        confidenceBuilding: 0,
      }),
      names,
      AddressKind.BUILDING,
      '987',
    );
    expect(echoed).toMatchObject({
      level: GeocodeMatchLevel.STREET,
      confirmable: false,
    });
    expect(echoed.checks.buildingNo).toBe('MATCH');
    const missing = analysePlace(
      fixturePlace({
        county: 'İstanbul',
        city: 'Fatih',
        housenumber: '5',
        confidenceBuilding: null,
      }),
      names,
      AddressKind.BUILDING,
      '5',
    );
    expect(missing.confirmable).toBe(false);
  });

  it('confirms only building-level results with matching number', () => {
    const ok = analysePlace(
      fixturePlace({ county: 'İstanbul', city: 'Fatih', housenumber: '5' }),
      names,
      AddressKind.BUILDING,
      '5',
    );
    expect(ok).toMatchObject({
      level: GeocodeMatchLevel.BUILDING,
      confirmable: true,
      rejected: false,
    });
    const street = analysePlace(
      fixturePlace({ county: 'İstanbul', city: 'Fatih', resultType: 'street' }),
      names,
      AddressKind.BUILDING,
      '5',
    );
    expect(street).toMatchObject({
      level: GeocodeMatchLevel.STREET,
      confirmable: false,
    });
    const wrongNumber = analysePlace(
      fixturePlace({ county: 'İstanbul', city: 'Fatih', housenumber: '7' }),
      names,
      AddressKind.BUILDING,
      '5',
    );
    expect(wrongNumber.confirmable).toBe(false);
    const abroad = analysePlace(
      fixturePlace({ countryCode: 'gr', housenumber: '5' }),
      names,
      AddressKind.BUILDING,
      '5',
    );
    expect(abroad.rejected).toBe(true);
    const otherDistrict = analysePlace(
      fixturePlace({ county: 'İstanbul', city: 'Beşiktaş', housenumber: '5' }),
      names,
      AddressKind.BUILDING,
      '5',
    );
    expect(otherDistrict).toMatchObject({ rejected: true, confirmable: false });
  });
});

describe('coordinates', () => {
  it('accepts a valid pair and rounds to 6 decimals', () => {
    expect(parseCoordinates(41.0123456789, '28.9')).toEqual({
      latitude: 41.012346,
      longitude: 28.9,
    });
  });

  it.each([
    [0, 0],
    [91, 28],
    [41, 181],
    [Number.NaN, 28],
    [41, Number.POSITIVE_INFINITY],
    [undefined, 28],
    ['abc', 28],
  ])('rejects %p,%p', (lat, lon) => {
    expect(codeOf(() => parseCoordinates(lat, lon))).toBe(
      'INVALID_COORDINATES',
    );
  });

  it('has a bounding-box pre-check only', () => {
    expect(inTurkeyBox({ latitude: 39.9, longitude: 32.8 })).toBe(true);
    expect(inTurkeyBox({ latitude: 48.8, longitude: 2.3 })).toBe(false);
  });
});

describe('candidate token', () => {
  const payload = (
    patch: Partial<CandidatePayload> = {},
  ): CandidatePayload => ({
    v: 1,
    target: 'property',
    id: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    fingerprint: 'a'.repeat(64),
    lat: 41,
    lon: 29,
    level: GeocodeMatchLevel.BUILDING,
    confidence: 0.9,
    provider: 'fixture',
    issuedAt: 1000,
    expiresAt: Date.now() + 60_000,
    ...patch,
  });

  it('round-trips a signed candidate', () => {
    const token = signCandidate(payload(), SECRET);
    expect(readCandidate(token, SECRET)).toMatchObject({ lat: 41, lon: 29 });
  });

  it('rejects tampering, another secret and expiry', () => {
    const token = signCandidate(payload(), SECRET);
    const [body, mac] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...payload(), lat: 40 }),
    ).toString('base64url');
    expect(readCandidate(`${forged}.${mac}`, SECRET)).toBeNull();
    expect(readCandidate(`${body}.${mac}x`, SECRET)).toBeNull();
    expect(readCandidate(token, 'other-secret')).toBeNull();
    expect(
      readCandidate(signCandidate(payload({ expiresAt: 5 }), SECRET), SECRET),
    ).toBeNull();
    expect(readCandidate('garbage', SECRET)).toBeNull();
  });
});

describe('geocoding config', () => {
  it('defaults: Geoapify, cache off, no result storage, strict mode', () => {
    const config = readGeocodingConfig({
      NODE_ENV: 'production',
    });
    expect(config).toMatchObject({
      provider: 'geoapify',
      apiKey: null,
      cacheEnabled: false,
      resultStorageEnabled: false,
      providerRps: 4,
    });
    // Unset or misspelled never falls back to legacy (Paket 2).
    expect(locationPublishMode({})).toBe('strict');
    expect(locationPublishMode({ LOCATION_PUBLISH_MODE: 'Legacy ' })).toBe(
      'strict',
    );
    expect(locationPublishMode({ LOCATION_PUBLISH_MODE: 'legacy' })).toBe(
      'legacy',
    );
    expect(
      readGeocodingConfig({
        NODE_ENV: 'production',
        GEOCODING_RESULT_STORAGE: 'enabled',
      }).resultStorageEnabled,
    ).toBe(true);
    expect(
      readGeocodingConfig({ NODE_ENV: 'test', GEOCODING_PROVIDER: 'fixture' })
        .resultStorageEnabled,
    ).toBe(true);
  });

  it('allows the fixture provider only in tests', () => {
    expect(() =>
      readGeocodingConfig({
        GEOCODING_PROVIDER: 'fixture',
        NODE_ENV: 'development',
      }),
    ).toThrow();
    expect(
      readGeocodingConfig({
        GEOCODING_PROVIDER: 'fixture',
        NODE_ENV: 'test',
      }).provider,
    ).toBe('fixture');
  });

  it('caps the provider rate at the free plan limit', () => {
    expect(
      readGeocodingConfig({ GEOCODING_PROVIDER_RPS: '50' }).providerRps,
    ).toBe(4);
  });
});

describe('GeoapifyProvider', () => {
  const KEY = 'k'.repeat(32);
  const json = (
    status: number,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });
  const query = {
    street: 'Mevlana Cd',
    housenumber: '1',
    name: null,
    postcode: null,
    district: 'Karatay',
    province: 'Konya',
    text: 'x',
  };

  it('maps results, filters to Turkey and keeps the key out of errors', async () => {
    const urls: string[] = [];
    const fetchImpl = jest.fn((url: URL) => {
      urls.push(url.toString());
      return Promise.resolve(
        json(200, {
          results: [
            {
              lat: 37.87,
              lon: 32.5,
              country_code: 'TR',
              result_type: 'building',
              county: 'Konya',
              rank: { confidence: 0.9 },
            },
            { nope: 1 },
          ],
        }),
      );
    });
    const provider = new GeoapifyProvider(KEY, fetchImpl, () => 0);
    const places = await provider.search(query, 'structured');
    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({ countryCode: 'tr', confidence: 0.9 });
    expect(urls[0]).toContain('filter=countrycode%3Atr');
    expect(urls[0]).toContain('lang=tr');
  });

  it('retries once on 5xx and network errors, not on 4xx', async () => {
    const server = jest
      .fn()
      .mockResolvedValueOnce(json(502, {}))
      .mockResolvedValueOnce(json(200, { results: [] }));
    await expect(
      new GeoapifyProvider(
        KEY,
        server as unknown as typeof fetch,
        () => 0,
      ).reverse(41, 29),
    ).resolves.toEqual([]);
    expect(server).toHaveBeenCalledTimes(2);

    const bad = jest.fn().mockResolvedValue(json(400, {}));
    const error = await new GeoapifyProvider(
      KEY,
      bad as unknown as typeof fetch,
      () => 0,
    )
      .reverse(41, 29)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).kind).toBe('BAD_REQUEST');
    expect(bad).toHaveBeenCalledTimes(1);
    expect(String((error as Error).message)).not.toContain(KEY);
  });

  it('reads Retry-After on 429 and maps auth and timeouts', async () => {
    const limited = jest
      .fn()
      .mockResolvedValue(json(429, {}, { 'retry-after': '7' }));
    const e429 = (await new GeoapifyProvider(
      KEY,
      limited as unknown as typeof fetch,
    )
      .reverse(41, 29)
      .catch((e: unknown) => e)) as ProviderError;
    expect([e429.kind, e429.retryAfterMs]).toEqual(['RATE_LIMIT', 7000]);
    const auth = jest.fn().mockResolvedValue(json(401, {}));
    expect(
      (
        (await new GeoapifyProvider(KEY, auth as unknown as typeof fetch)
          .reverse(41, 29)
          .catch((e: unknown) => e)) as ProviderError
      ).kind,
    ).toBe('AUTH');
    const timeout = jest
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('t'), { name: 'TimeoutError' }),
      );
    expect(
      (
        (await new GeoapifyProvider(KEY, timeout as unknown as typeof fetch)
          .reverse(41, 29)
          .catch((e: unknown) => e)) as ProviderError
      ).kind,
    ).toBe('TIMEOUT');
  });

  it('is unavailable without a key and never calls out', async () => {
    const fetchImpl = jest.fn();
    const provider = new GeoapifyProvider(null, fetchImpl);
    expect(provider.available).toBe(false);
    expect(
      (
        (await provider
          .reverse(41, 29)
          .catch((e: unknown) => e)) as ProviderError
      ).kind,
    ).toBe('NO_KEY');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('ignores malformed result entries', () => {
    expect(toPlace({ lat: 'x', lon: 1 })).toBeNull();
    expect(toPlace(null)).toBeNull();
  });
});

describe('GeocodingService', () => {
  const config = (patch: Partial<GeocodingConfig> = {}): GeocodingConfig => ({
    provider: 'fixture',
    apiKey: null,
    cacheEnabled: false,
    resultStorageEnabled: true,
    backendDailyCredits: 100,
    providerRps: 5,
    userSearchPerMinute: 3,
    userAutocompletePerMinute: 3,
    ...patch,
  });
  const prismaMock = (credits = 0) => {
    const cache = new Map<string, { response: unknown; expiresAt: Date }>();
    return {
      cache,
      geocodingUsageDaily: {
        findMany: jest.fn(() =>
          Promise.resolve([
            {
              operation: 'search',
              requests: credits,
              credits: new Prisma.Decimal(credits),
            },
          ]),
        ),
      },
      $executeRaw: jest.fn(() => Promise.resolve(1)),
      geocodingCache: {
        findFirst: jest.fn(({ where }: { where: { cacheKey: string } }) =>
          Promise.resolve(cache.get(where.cacheKey) ?? null),
        ),
        update: jest.fn(() => Promise.resolve({})),
        upsert: jest.fn(
          ({
            create,
          }: {
            create: { cacheKey: string; response: unknown; expiresAt: Date };
          }) => {
            cache.set(create.cacheKey, {
              response: create.response,
              expiresAt: create.expiresAt,
            });
            return Promise.resolve();
          },
        ),
      },
    };
  };
  const make = (patch: Partial<GeocodingConfig> = {}, credits = 0) => {
    const prisma = prismaMock(credits);
    const provider = new FixtureGeocodingProvider();
    const service = new GeocodingService(
      prisma as unknown as PrismaService,
      provider,
      config(patch),
    );
    return { prisma, provider, service };
  };

  it('does not read or write the cache unless enabled', async () => {
    const { prisma, service } = make();
    await service.reverse(41, 29);
    expect(prisma.geocodingCache.findFirst).not.toHaveBeenCalled();
    expect(prisma.geocodingCache.upsert).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('serves repeated queries from the cache when enabled, never caches errors', async () => {
    const { prisma, provider, service } = make({ cacheEnabled: true });
    await service.reverse(41, 29);
    await service.reverse(41, 29);
    expect(provider.calls).toHaveLength(1);
    provider.setScript(() => 'SERVER');
    await expect(service.reverse(40, 30)).rejects.toMatchObject({
      code: 'GEOCODING_UNAVAILABLE',
    });
    expect(prisma.geocodingCache.upsert).toHaveBeenCalledTimes(1);
    const key = service.cacheKey('reverse', ['41.00000', '29.00000']);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify([...prisma.cache.keys()])).not.toContain('apiKey');
  });

  it('coalesces identical in-flight requests', async () => {
    const { provider, service } = make();
    await Promise.all([
      service.reverse(41, 29),
      service.reverse(41, 29),
      service.reverse(41, 29),
    ]);
    expect(provider.calls).toHaveLength(1);
  });

  it('limits requests per user', () => {
    const { service } = make();
    for (let i = 0; i < 3; i += 1) service.assertUserRate('u1', 'search');
    expect(codeOf(() => service.assertUserRate('u1', 'search'))).toBe(
      'GEOCODING_QUOTA_EXCEEDED',
    );
    expect(codeOf(() => service.assertUserRate('u2', 'search'))).toBeNull();
    expect(
      codeOf(() => service.assertUserRate('u1', 'search', Date.now() + 61_000)),
    ).toBeNull();
  });

  it('stops at the daily budget, autocomplete first', async () => {
    const { service: near } = make({}, 96);
    await expect(
      near.autocomplete({ text: 'abc', limit: 5 }),
    ).rejects.toMatchObject({ code: 'GEOCODING_QUOTA_EXCEEDED' });
    await expect(near.reverse(41, 29)).resolves.toBeDefined();
    const { service: full } = make({}, 100);
    await expect(full.reverse(41, 29)).rejects.toMatchObject({
      code: 'GEOCODING_QUOTA_EXCEEDED',
    });
    expect((await full.usageToday()).includesMapTiles).toBe(false);
  });

  it('opens a circuit breaker after a provider 429', async () => {
    const { provider, service } = make();
    provider.setScript(() => 'RATE_LIMIT');
    await expect(service.reverse(41, 29)).rejects.toMatchObject({
      code: 'GEOCODING_QUOTA_EXCEEDED',
    });
    provider.setScript(null);
    await expect(service.reverse(40, 30)).rejects.toMatchObject({
      code: 'GEOCODING_QUOTA_EXCEEDED',
    });
    expect(provider.calls).toHaveLength(1);
  });

  it('maps timeouts and answers unavailable without a provider key', async () => {
    const { provider, service } = make();
    provider.setScript(() => 'TIMEOUT');
    await expect(service.reverse(41, 29)).rejects.toMatchObject({
      code: 'GEOCODING_TIMEOUT',
    });
    const offline = new GeocodingService(
      prismaMock() as unknown as PrismaService,
      new GeoapifyProvider(null),
      config({ provider: 'geoapify' }),
    );
    const error = (await offline
      .reverse(41, 29)
      .catch((e: unknown) => e)) as GeoException;
    expect(error.code).toBe('GEOCODING_UNAVAILABLE');
    expect(error.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
  });
});

describe('location visibility and publication', () => {
  const FP = 'f'.repeat(64);
  const row = (patch: Record<string, unknown> = {}) => ({
    addressKind: AddressKind.BUILDING,
    addressFingerprint: FP,
    latitude: new Prisma.Decimal('41.1'),
    longitude: new Prisma.Decimal('29.1'),
    locationStatus: LocationStatus.CONFIRMED,
    confirmedAddressFingerprint: FP,
    ...patch,
  });

  it('shows only coordinates confirmed for the current address', () => {
    expect(publicCoordinates(row())).toEqual({
      latitude: '41.100000',
      longitude: '29.100000',
    });
    expect(
      publicCoordinates(row({ addressFingerprint: 'e'.repeat(64) })).latitude,
    ).toBeNull();
    expect(
      publicCoordinates(row({ locationStatus: LocationStatus.UNVERIFIED }))
        .latitude,
    ).toBeNull();
  });

  it('never shows unconfirmed legacy coordinates (Paket 2)', () => {
    const legacy = row({
      addressKind: null,
      addressFingerprint: null,
      locationStatus: LocationStatus.UNVERIFIED,
      confirmedAddressFingerprint: null,
    });
    expect(publicCoordinates(legacy).latitude).toBeNull();
  });

  it('blocks address changes of published records in strict mode', () => {
    expect(
      codeOf(() => assertPublishedAddressUnchanged(true, true, 'strict')),
    ).toBe('LOCATION_CONFIRMATION_REQUIRED');
    expect(() =>
      assertPublishedAddressUnchanged(true, false, 'strict'),
    ).not.toThrow();
    expect(() =>
      assertPublishedAddressUnchanged(false, true, 'strict'),
    ).not.toThrow();
    expect(() =>
      assertPublishedAddressUnchanged(true, true, 'legacy'),
    ).not.toThrow();
  });

  it('requires a confirmed location to publish in strict mode only', () => {
    const unconfirmed = row({ locationStatus: LocationStatus.UNVERIFIED });
    expect(isLocationConfirmed(unconfirmed)).toBe(false);
    expect(codeOf(() => assertLocationPublishable(unconfirmed, 'strict'))).toBe(
      'LOCATION_CONFIRMATION_REQUIRED',
    );
    expect(
      codeOf(() => assertLocationPublishable(unconfirmed, 'legacy')),
    ).toBeNull();
    expect(codeOf(() => assertLocationPublishable(row(), 'strict'))).toBeNull();
  });
});
