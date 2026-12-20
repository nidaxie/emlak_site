import {
  buildLocationAccess,
  CATEGORIES,
  CATEGORY_WEIGHTS,
  categoryScore,
  classify,
  overallIndex,
  scoreNeighborhood,
  SERVICE_TYPES,
  serviceScore,
  type CategoryKey,
  type LocationContext,
  type ServiceAccessRow,
} from './service-access-scoring';

const all = (value: number | null) =>
  Object.fromEntries(SERVICE_TYPES.map((s) => [s.type, value]));

describe('service access scoring', () => {
  describe('configuration', () => {
    it('weights the five categories equally and covers each with a type', () => {
      const sum = Object.values(CATEGORY_WEIGHTS).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 12);
      expect(new Set(Object.values(CATEGORY_WEIGHTS)).size).toBe(1);
      for (const c of CATEGORIES)
        expect(SERVICE_TYPES.some((s) => s.category === c)).toBe(true);
      expect(new Set(SERVICE_TYPES.map((s) => s.type)).size).toBe(
        SERVICE_TYPES.length,
      );
    });
  });

  describe('serviceScore', () => {
    it('is the share of points within the threshold, inclusive', () => {
      expect(serviceScore([100, 500, 500.01, 900], 500)).toBe(50);
    });
    it('counts "no facility found" as outside, not as missing', () => {
      expect(serviceScore([null, 100], 500)).toBe(50);
      expect(serviceScore([null, null], 500)).toBe(0);
    });
    it('is null without valid points', () => {
      expect(serviceScore([], 500)).toBeNull();
    });
    it('never drops when a facility gets closer', () => {
      const base = [300, 700, 1200, 2500, null];
      const before = serviceScore(base, 1000)!;
      for (let i = 0; i < base.length; i++) {
        const closer = base.map((d, j) => (j === i ? (d ?? 5000) / 2 : d));
        expect(serviceScore(closer, 1000)!).toBeGreaterThanOrEqual(before);
      }
    });
  });

  describe('category and overall', () => {
    it('averages types so a dense type cannot dominate', () => {
      expect(categoryScore([100, 0])).toBe(50);
    });
    it('is null when a mandatory type or category is missing', () => {
      expect(categoryScore([100, null])).toBeNull();
      expect(categoryScore([])).toBeNull();
      const cats = Object.fromEntries(CATEGORIES.map((c) => [c, 80])) as Record<
        CategoryKey,
        number | null
      >;
      expect(overallIndex(cats)).toBeCloseTo(80, 10);
      cats.TRANSPORT = null; // ağırlık diğerlerine dağıtılmaz
      expect(overallIndex(cats)).toBeNull();
    });
    it('rejects weights that do not sum to one', () => {
      const cats = Object.fromEntries(CATEGORIES.map((c) => [c, 80])) as Record<
        CategoryKey,
        number
      >;
      expect(() =>
        overallIndex(cats, { ...CATEGORY_WEIGHTS, TRANSPORT: 0.5 }),
      ).toThrow();
    });
    it('classifies on inclusive lower bounds', () => {
      expect([0, 19.99, 20, 40, 60, 79.99, 80, 100].map(classify)).toEqual([
        'VERY_LIMITED',
        'VERY_LIMITED',
        'LIMITED',
        'MODERATE',
        'GOOD',
        'GOOD',
        'VERY_GOOD',
        'VERY_GOOD',
      ]);
      expect(classify(null)).toBeNull();
    });
  });

  describe('scoreNeighborhood', () => {
    it('stays in 0–100 and is deterministic', () => {
      expect(scoreNeighborhood(all(0), true).overallScore).toBe(0);
      const full = scoreNeighborhood(all(100), true);
      expect(full).toMatchObject({
        status: 'COMPLETED',
        overallScore: 100,
        accessClass: 'VERY_GOOD',
        dataCoverage: 100,
        bounds: null,
      });
      expect(scoreNeighborhood(all(37.5), true)).toEqual(
        scoreNeighborhood(all(37.5), true),
      );
    });
    it('treats unverified grocery coverage as missing, not zero', () => {
      const r = scoreNeighborhood({ ...all(60), grocery: 0 }, false);
      expect(r.status).toBe('PARTIAL_DATA');
      expect(r.overallScore).toBeNull();
      expect(r.accessClass).toBeNull();
      expect(r.categoryScores.DAILY_NEEDS).toBeNull();
      expect(r.categoryScores.TRANSPORT).toBe(60);
      expect(r.missingServiceTypes).toEqual(['grocery']);
      // Uçlar: market 0 veya 100 olsaydı (100/3 × 0,20 genişlik)
      expect(r.bounds!.max - r.bounds!.min).toBeCloseTo(100 / 15, 8);
    });
    it('reports insufficient and unavailable data without a score', () => {
      const few = scoreNeighborhood(
        { ...all(null), park: 50, playground: 50 },
        true,
      );
      expect(few.status).toBe('INSUFFICIENT_DATA');
      expect(few.overallScore).toBeNull();
      const none = scoreNeighborhood(all(null), true);
      expect(none.status).toBe('DATA_UNAVAILABLE');
      expect(none.bounds).toBeNull();
      expect(none.dataCoverage).toBe(0);
    });
    it('ignores service types outside the configuration', () => {
      expect(
        scoreNeighborhood({ ...all(50), police: 100 }, true).overallScore,
      ).toBeCloseTo(50, 10);
    });
  });

  describe('buildLocationAccess', () => {
    const row = (type: string, d: number | null): ServiceAccessRow => ({
      scoringType: type,
      analysisCategory: SERVICE_TYPES.find((s) => s.type === type)!.category,
      nearestPoiId: d === null ? null : 'id',
      nearestName: null,
      nearestRawCategory: null,
      nearestSourceKey: null,
      nearestLongitude: null,
      nearestLatitude: null,
      nearestDistanceM: d,
      nearestOutsideOwnNeighborhood: null,
      counts: { '500': 0, '1000': d !== null && d <= 1000 ? 1 : 0, '2000': 1 },
      outsideCounts: null,
    });
    const ctx: LocationContext = {
      locationConfirmed: true,
      insidePilot: true,
      agreement: 'MATCH',
      coreUrban: true,
    };
    const rows = [
      row('hospital', 2900),
      row('transit_stop', 501),
      row('grocery', null),
    ];

    it('reports thresholds met without turning them into a score', () => {
      const r = buildLocationAccess(ctx, rows);
      expect(r.status).toBe('COMPLETED');
      expect(r.thresholdsMet).toEqual({ met: 1, evaluated: 3 });
      expect(r.diversityWithin1Km).toEqual({ TRANSPORT: 1 });
      expect(r).not.toHaveProperty('score');
    });
    it('does not read absence as evidence where coverage is unverified', () => {
      const r = buildLocationAccess({ ...ctx, coreUrban: false }, rows);
      expect(r.status).toBe('PARTIAL_DATA');
      expect(
        r.services.find((s) => s.scoringType === 'grocery')!.withinThreshold,
      ).toBeNull();
      expect(r.thresholdsMet).toEqual({ met: 1, evaluated: 2 });
    });
    it.each([
      [{ locationConfirmed: false }, 'LOCATION_NOT_CONFIRMED'],
      [{ insidePilot: false }, 'OUTSIDE_PILOT_AREA'],
    ] as const)('returns no services for %j', (patch, status) => {
      const r = buildLocationAccess({ ...ctx, ...patch }, rows);
      expect(r.status).toBe(status);
      expect(r.services).toEqual([]);
      expect(r.thresholdsMet).toBeNull();
    });
    it('keeps coordinate-based distances on neighborhood mismatch', () => {
      const r = buildLocationAccess({ ...ctx, agreement: 'MISMATCH' }, rows);
      expect(r.status).toBe('NEIGHBORHOOD_MISMATCH');
      expect(r.services).toHaveLength(3);
    });
  });
});
