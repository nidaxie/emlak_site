import { BadRequestException } from '@nestjs/common';
import {
  parseMapArea,
  MAP_DEFAULT_LIMIT,
  MAP_MAX_CANDIDATES,
  MAP_MAX_CANDIDATE_BATCHES,
  matchingCandidates,
} from './map-search';
import { checkAdminArea, checkTurkeyBoundary } from './turkey-boundary.service';
import { assertAdminArea } from './location.service';
import { GeoException } from './geocoding-errors';

const fakeDb = (...answers: unknown[][]) => {
  const queue = [...answers];
  return {
    $queryRaw: jest.fn(() => Promise.resolve(queue.shift() ?? [])),
  } as never;
};

describe('parseMapArea', () => {
  it('accepts a bbox, a circle or both', () => {
    expect(parseMapArea({ north: 38, south: 37, east: 33, west: 32 })).toEqual({
      bbox: { north: 38, south: 37, east: 33, west: 32 },
      circle: null,
      limit: MAP_DEFAULT_LIMIT,
    });
    expect(
      parseMapArea({ centerLat: 37.9, centerLng: 32.5, radius: 1000 }).circle,
    ).toEqual({ lat: 37.9, lng: 32.5, meters: 1000 });
    const both = parseMapArea({
      north: 38,
      south: 37,
      east: 33,
      west: 32,
      centerLat: 37.5,
      centerLng: 32.5,
      radius: 500,
      markerLimit: 50,
    });
    expect(both.bbox).not.toBeNull();
    expect(both.circle).not.toBeNull();
    expect(both.limit).toBe(50);
  });

  it.each([
    [{}],
    [{ north: 38, south: 37, east: 33 }],
    [{ north: 37, south: 38, east: 33, west: 32 }],
    [{ north: 38, south: 37, east: 32, west: 33 }],
    [{ north: 50, south: 30, east: 33, west: 32 }],
    [{ north: 38, south: 37, east: 60, west: 20 }],
    [{ centerLat: 37.9, centerLng: 32.5 }],
  ])('rejects %j', (query) => {
    expect(() => parseMapArea(query)).toThrow(BadRequestException);
  });
});

describe('checkTurkeyBoundary', () => {
  it('is UNAVAILABLE, never INSIDE, when no boundary data is loaded', async () => {
    // No active ADM0, no Natural Earth TUR row.
    const db = fakeDb(
      [],
      [{ inside: false, other: false, distance: null, loaded: false }],
    );
    await expect(
      checkTurkeyBoundary(db, { latitude: 37.87, longitude: 32.49 }),
    ).resolves.toEqual({ status: 'UNAVAILABLE', distanceM: null });
  });

  it('prefers the active ADM0 polygon and keeps piers uncertain', async () => {
    const inside = fakeDb([{ inside: true, other: false, distance: 0 }]);
    await expect(
      checkTurkeyBoundary(inside, { latitude: 39.339, longitude: 26.663 }),
    ).resolves.toEqual({ status: 'INSIDE', distanceM: 0 });
    const pier = fakeDb([{ inside: false, other: false, distance: 2 }]);
    await expect(
      checkTurkeyBoundary(pier, { latitude: 40.9925, longitude: 29.0233 }),
    ).resolves.toEqual({ status: 'UNCERTAIN', distanceM: 2 });
    const meis = fakeDb([{ inside: false, other: false, distance: 2334 }]);
    await expect(
      checkTurkeyBoundary(meis, { latitude: 36.15, longitude: 29.59 }),
    ).resolves.toEqual({ status: 'OUTSIDE', distanceM: 2334 });
  });

  it('rejects points outside the Turkey box without a query', async () => {
    const db = fakeDb();
    await expect(
      checkTurkeyBoundary(db, { latitude: 48.85, longitude: 2.35 }),
    ).resolves.toEqual({ status: 'OUTSIDE', distanceM: null });
  });
});

describe('checkAdminArea', () => {
  const row = (level: string, over: Record<string, unknown>) => ({
    level,
    loaded: true,
    selected: true,
    covers: true,
    distance: 0,
    other_id: null,
    in_any: true,
    ...over,
  });
  const point = { latitude: 37.9, longitude: 32.5 };

  it('matches, mismatches and tolerates border slop', async () => {
    const db = fakeDb([
      row('ADM1', {}),
      row('ADM2', { covers: false, distance: 3200, other_id: 'meram' }),
    ]);
    await expect(
      checkAdminArea(db, point, 'konya', 'selcuklu'),
    ).resolves.toEqual({
      province: 'MATCH',
      district: 'MISMATCH',
      actualCityId: null,
      actualDistrictId: 'meram',
    });
    const border = fakeDb([
      row('ADM1', {}),
      row('ADM2', { covers: false, distance: 20 }),
    ]);
    expect((await checkAdminArea(border, point, 'a', 'b')).district).toBe(
      'UNCERTAIN',
    );
    // In no polygon at all (coast): a wider tolerance applies.
    const coast = fakeDb([
      row('ADM1', { covers: false, distance: 300, in_any: false }),
      row('ADM2', { covers: false, distance: 300, in_any: false }),
    ]);
    const c = await checkAdminArea(coast, point, 'a', 'b');
    expect([c.province, c.district]).toEqual(['UNCERTAIN', 'UNCERTAIN']);
  });

  it('separates missing data from a missing polygon', async () => {
    const none = fakeDb([
      row('ADM1', { loaded: false }),
      row('ADM2', { loaded: false }),
    ]);
    expect(await checkAdminArea(none, point, 'a', 'b')).toMatchObject({
      province: 'NOT_LOADED',
      district: 'NOT_LOADED',
    });
    const unmatched = fakeDb([
      row('ADM1', {}),
      row('ADM2', { selected: false, covers: null, distance: null }),
    ]);
    expect((await checkAdminArea(unmatched, point, 'a', 'b')).district).toBe(
      'UNAVAILABLE',
    );
  });
});

describe('assertAdminArea', () => {
  const base = {
    province: 'MATCH' as const,
    district: 'MATCH' as const,
    actualCityId: null,
    actualDistrictId: null,
  };
  const code = (fn: () => void) => {
    try {
      fn();
      return null;
    } catch (error) {
      return (error as GeoException).code;
    }
  };

  it('fails closed with the user-facing message when data is missing', () => {
    try {
      assertAdminArea(
        { ...base, province: 'NOT_LOADED', district: 'NOT_LOADED' },
        'c',
        'd',
      );
      throw new Error('expected a GeoException');
    } catch (error) {
      const body = (error as GeoException).getResponse() as Record<
        string,
        unknown
      >;
      expect((error as GeoException).getStatus()).toBe(503);
      expect(body.message).toBe(
        'Konum doğrulama hizmeti şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.',
      );
      expect(body.reason).toBe('ADMIN_BOUNDARY_NOT_LOADED');
    }
  });

  it('maps the outcome to the error contract', () => {
    expect(code(() => assertAdminArea(base, 'c', 'd'))).toBeNull();
    expect(
      code(() => assertAdminArea({ ...base, province: 'MISMATCH' }, 'c', 'd')),
    ).toBe('LOCATION_PROVINCE_MISMATCH');
    expect(
      code(() => assertAdminArea({ ...base, district: 'MISMATCH' }, 'c', 'd')),
    ).toBe('LOCATION_DISTRICT_MISMATCH');
    expect(
      code(() =>
        assertAdminArea({ ...base, district: 'UNAVAILABLE' }, 'c', 'd'),
      ),
    ).toBe('LOCATION_VALIDATION_UNAVAILABLE');
    expect(
      code(() =>
        assertAdminArea(
          { ...base, province: 'NOT_LOADED', district: 'NOT_LOADED' },
          'c',
          'd',
        ),
      ),
    ).toBe('LOCATION_VALIDATION_UNAVAILABLE');
    // Each level is checked on its own: province data alone is not enough.
    expect(
      code(() =>
        assertAdminArea({ ...base, district: 'NOT_LOADED' }, 'c', 'd'),
      ),
    ).toBe('LOCATION_VALIDATION_UNAVAILABLE');
    expect(
      code(() =>
        assertAdminArea({ ...base, province: 'NOT_LOADED' }, 'c', 'd'),
      ),
    ).toBe('LOCATION_VALIDATION_UNAVAILABLE');
    // No selected unit: nothing to verify against.
    expect(code(() => assertAdminArea(base, 'c', null))).toBe(
      'STRUCTURED_ADDRESS_REQUIRED',
    );
    expect(code(() => assertAdminArea(base, null, 'd'))).toBe(
      'STRUCTURED_ADDRESS_REQUIRED',
    );
    expect(
      code(() => assertAdminArea({ ...base, district: 'UNCERTAIN' }, 'c', 'd')),
    ).toBeNull();
  });
});

describe('matchingCandidates', () => {
  const area = {
    bbox: { north: 38, south: 37, east: 33, west: 32 },
    circle: null,
    limit: 300,
  };
  const batch = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: `${prefix}${i}`,
      distance: null,
    }));

  it('filters every candidate batch before the cap, so matches behind 5000 non-matching rows are found', async () => {
    // Batch 1: 5000 candidates that fail the filter (+1 = more exist);
    // batch 2: the only matching record.
    const pages = [
      batch('x', MAP_MAX_CANDIDATES + 1),
      [{ id: 'hit', distance: null }],
    ];
    const db = {
      $queryRaw: jest.fn(() => Promise.resolve(pages.shift() ?? [])),
    };
    const match = jest.fn((ids: string[]) =>
      Promise.resolve(ids.filter((id) => id === 'hit')),
    );
    const res = await matchingCandidates(
      db as never,
      'properties',
      area,
      match,
    );
    expect([...res.distance.keys()]).toEqual(['hit']);
    expect(res.truncated).toBe(false);
    expect(db.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('reports a lower bound after the batch budget instead of "no results"', async () => {
    const db = {
      $queryRaw: jest.fn(() =>
        Promise.resolve(batch('y', MAP_MAX_CANDIDATES + 1)),
      ),
    };
    const res = await matchingCandidates(db as never, 'properties', area, () =>
      Promise.resolve([]),
    );
    expect(res.distance.size).toBe(0);
    expect(res.truncated).toBe(true);
    expect(db.$queryRaw).toHaveBeenCalledTimes(MAP_MAX_CANDIDATE_BATCHES);
  });

  it('stops at MAP_MAX_CANDIDATES matches and flags truncation', async () => {
    const db = {
      $queryRaw: jest.fn(() =>
        Promise.resolve(batch('z', MAP_MAX_CANDIDATES + 1)),
      ),
    };
    const res = await matchingCandidates(
      db as never,
      'properties',
      area,
      (ids) => Promise.resolve(ids),
    );
    expect(res.distance.size).toBe(MAP_MAX_CANDIDATES);
    expect(res.truncated).toBe(true);
  });
});
