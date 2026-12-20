import type { NeighborhoodContext } from '../../spatial/spatial-query.service';
import {
  BOUNDARY_TOLERANCE_M,
  CLUSTER_MODELS,
  matchNeighborhood,
  presentNeighborhoodAnalysis,
  SERVICE_LABELS,
  type StoredNeighborhoodAnalysis,
  unavailableCategories,
} from './access-presentation';
import {
  buildNeighborhoodRecord,
  carryProfile,
  type SamplingInput,
  type ServiceDistances,
} from './neighborhood-features';
import { CATEGORIES, SERVICE_TYPES } from './service-access-scoring';

const VERSION = 'nbv-test';
const input = (over: Partial<SamplingInput> = {}): SamplingInput => ({
  neighborhoodId: 'n1',
  basis: 'SETTLEMENT',
  gridM: 250,
  usedStepM: 250,
  pointCount: 2,
  coreUrban: true,
  settlementRepresentation: 0.91234,
  settlementAreaM2: 1_234_567,
  boundarySource: 'OpenStreetMap',
  qualityFlags: [],
  areaM2: 2_000_000,
  ...over,
});
/** Her tür için: ilk nokta eşiğin yarısında, ikincisi eşiğin 3 katında. */
const half = (): Record<string, ServiceDistances> =>
  Object.fromEntries(
    SERVICE_TYPES.map((s) => [
      s.type,
      {
        distances: [s.thresholdM / 2, s.thresholdM * 3],
        outside: [true, false],
        countInside: 1,
      },
    ]),
  );
const row = (
  over: Partial<SamplingInput> = {},
  services = half(),
): StoredNeighborhoodAnalysis => ({
  id: 'a1',
  calculatedAt: new Date('2026-12-19T00:00:00Z'),
  ...buildNeighborhoodRecord(input(over), services, VERSION),
});

describe('buildNeighborhoodRecord', () => {
  it('scores every type from its own threshold and keeps raw features', () => {
    const r = row();
    expect(r.overallScore).toBe(50);
    expect(r.dataCoverage).toBe(100);
    expect(r.indicators.status).toBe('COMPLETED');
    expect(r.indicators.accessClass).toBe('MODERATE');
    expect(r.indicators.features.pharmacy).toEqual({
      countInside: 1,
      medianM: 1312.5,
      meanM: 1312.5,
      farPct: 50,
      neighborServedPct: 100,
    });
    expect(r.indicators.sampling.settlementRepresentation).toBe(0.912);
  });

  it('returns no index (not zero) when market coverage is unverified', () => {
    const r = row({ coreUrban: false });
    expect(r.overallScore).toBeNull();
    expect(r.indicators.status).toBe('PARTIAL_DATA');
    expect(r.indicators.categoryScores.DAILY_NEEDS).toBeNull();
    expect(r.indicators.categoryScores.TRANSPORT).toBe(50);
    expect(r.indicators.serviceScores.grocery).toBeNull();
    expect(r.indicators.bounds).not.toBeNull();
  });

  it('keeps a real zero distinct from missing data', () => {
    const services = half();
    services.park = {
      distances: [9000, 9000],
      outside: [null],
      countInside: 0,
    };
    const r = row({}, services);
    expect(r.indicators.serviceScores.park).toBe(0);
    expect(r.indicators.status).toBe('COMPLETED');
  });

  it('produces no index for area-based sampling', () => {
    const r = row({ basis: 'AREA_FALLBACK' });
    expect(r.overallScore).toBeNull();
    expect(r.indicators.accessClass).toBeNull();
    expect(r.indicators.bounds).toBeNull();
    expect(r.indicators.status).toBe('PARTIAL_DATA');
  });
});

describe('carryProfile', () => {
  const scores = row().indicators.categoryScores;
  const clusterProfile = {
    modelVersion: 'yuva-nbh-kmeans-v1',
    clusterId: 0,
    silhouette: 0.6,
  };

  it('keeps the stored profile only for identical category scores', () => {
    const previous = { categoryScores: scores, clusterProfile };
    expect(carryProfile(previous, { categoryScores: { ...scores } })).toEqual(
      clusterProfile,
    );
    expect(
      carryProfile(previous, {
        categoryScores: { ...scores, TRANSPORT: 50.01 },
      }),
    ).toBeNull();
    expect(carryProfile(null, { categoryScores: scores })).toBeNull();
  });
});

describe('presentNeighborhoodAnalysis', () => {
  it('presents five labelled categories and the class', () => {
    const view = presentNeighborhoodAnalysis(row(), VERSION);
    expect(view).toMatchObject({
      status: 'COMPLETED',
      fresh: true,
      score: 50,
      classification: { code: 'MODERATE', label: 'Orta düzey erişim' },
      profile: null,
    });
    expect(view.categories.map((c) => c.key)).toEqual(CATEGORIES);
    expect(view.categories[0].diversity).toEqual({ present: 4, total: 4 });
    expect(view.categories[0].classification?.code).toBe('MODERATE');
    expect(view.dataCoverage?.gridM).toBe(250);
  });

  it('explains why an index is missing', () => {
    const market = presentNeighborhoodAnalysis(
      row({ coreUrban: false }),
      VERSION,
    );
    expect(market.score).toBeNull();
    expect(market.dataCoverage?.missingReasons.map((r) => r.code)).toEqual([
      'SERVICE_COVERAGE_NOT_VERIFIED',
    ]);
    expect(market.dataCoverage?.missingServiceTypes).toEqual(['grocery']);
    const settlement = presentNeighborhoodAnalysis(
      row({ basis: 'AREA_FALLBACK' }),
      VERSION,
    );
    expect(settlement.dataCoverage).toMatchObject({
      comparable: false,
      missingReasons: [{ code: 'SETTLEMENT_DATA_INSUFFICIENT' }],
    });
  });

  it('never presents a stale result as valid', () => {
    const stale = presentNeighborhoodAnalysis(row(), 'nbv-other');
    expect(stale).toMatchObject({ status: 'STALE', score: null, fresh: false });
    expect(stale.categories).toEqual([]);
    const admin = presentNeighborhoodAnalysis(row(), 'nbv-other', {
      includeStale: true,
    });
    expect(admin).toMatchObject({ status: 'STALE', score: 50, fresh: false });
    expect(presentNeighborhoodAnalysis(null, VERSION).status).toBe(
      'DATA_UNAVAILABLE',
    );
  });

  it('describes the K-Means profile as experimental without changing the score', () => {
    const plain = row();
    const withProfile = row();
    withProfile.indicators.clusterProfile = {
      modelVersion: 'yuva-nbh-kmeans-v1',
      clusterId: 1,
      silhouette: 0.4,
    };
    const a = presentNeighborhoodAnalysis(plain, VERSION);
    const b = presentNeighborhoodAnalysis(withProfile, VERSION);
    expect({ ...b, profile: null }).toEqual(a);
    expect(b.profile).toMatchObject({
      experimental: true,
      affectsScore: false,
      label: CLUSTER_MODELS['yuva-nbh-kmeans-v1'].labels[1],
    });
  });

  it('reports demographics and environmental risks as unavailable', () => {
    const missing = unavailableCategories();
    expect(missing.demographics.status).toBe('DATA_UNAVAILABLE');
    expect(missing.environmentalRisks.status).toBe('DATA_UNAVAILABLE');
  });

  it('labels every scored service type', () => {
    for (const s of SERVICE_TYPES) expect(SERVICE_LABELS[s.type]).toBeTruthy();
  });
});

describe('matchNeighborhood', () => {
  const place = (id: string, districtName = 'Meram', cityName = 'Konya') => ({
    id,
    name: id,
    districtName,
    cityName,
  });
  const ctx = (
    own: ReturnType<typeof place> | null,
    catalog: ReturnType<typeof place> | null,
    distanceM: number | null = 0,
  ): NeighborhoodContext => ({
    covering: own ? [{ ...own, boundaryDistanceM: 5 }] : [],
    catalog: catalog ? { ...catalog, distanceM } : null,
  });

  it.each([
    ['MATCH', ctx(place('a'), place('a'))],
    ['MISMATCH', ctx(place('a'), place('b'), BOUNDARY_TOLERANCE_M + 1)],
    ['MISMATCH', ctx(place('a'), place('b'), null)],
    ['BOUNDARY_AMBIGUOUS', ctx(place('a'), place('b'), BOUNDARY_TOLERANCE_M)],
    ['GEOMETRIC_ONLY', ctx(place('a'), null)],
    ['NO_GEOMETRY', ctx(null, place('b'), 400)],
    ['OUTSIDE_PILOT_AREA', ctx(null, place('b', 'Çankaya', 'Ankara'), null)],
    ['OUTSIDE_PILOT_AREA', ctx(place('a', 'Çankaya', 'Ankara'), place('a'))],
  ])('%s', (expected, context) => {
    expect(matchNeighborhood(context)).toBe(expected);
  });
});
