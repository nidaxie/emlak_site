import {
  AGE_BANDS,
  ageBands,
  presentDistrictDemographics,
} from '../demographics/demographics.service';
import { buildNeighborhoodRecord, carryProfile } from './neighborhood-features';
import {
  CATEGORIES,
  SERVICE_TYPES,
  V1_ALGORITHM_VERSION,
  V1_SERVICE_TYPES,
  scoreNeighborhood,
} from './service-access-scoring';

const V1_TYPES = [
  'hospital',
  'family_health_center',
  'pharmacy',
  'emergency_station',
  'transit_stop',
  'frequent_transit_stop',
  'primary_school',
  'middle_school',
  'high_school',
  'park',
  'playground',
  'grocery',
  'street_market',
  'banking',
];

const input = {
  neighborhoodId: 'n1',
  basis: 'SETTLEMENT' as const,
  gridM: 250,
  usedStepM: 250,
  pointCount: 4,
  coreUrban: true,
  settlementRepresentation: 1,
  settlementAreaM2: 1e6,
  boundarySource: 'KBB',
  qualityFlags: [],
  areaM2: 2e6,
};

/** Her tür için 4 noktalık mesafe; yakın=eşik içinde, uzak=eşik dışında. */
function services(near: Record<string, number>) {
  return Object.fromEntries(
    SERVICE_TYPES.map((s) => {
      const k = near[s.type] ?? 4;
      const d = [0, 1, 2, 3].map((i) =>
        i < k ? s.thresholdM / 2 : s.thresholdM * 3,
      );
      return [
        s.type,
        { distances: d, outside: d.map(() => false), countInside: 1 },
      ];
    }),
  );
}

describe('Aşama 3 — yuva-nbh-access-v2', () => {
  it('v1 tür kümesi değişmedi (14 tür, aynı sıra)', () => {
    expect(V1_SERVICE_TYPES.map((s) => s.type)).toEqual(V1_TYPES);
  });

  it('kategori içi ağırlıklar eşit ve toplamı 1; bonus yok', () => {
    for (const c of CATEGORIES) {
      const n = SERVICE_TYPES.filter((s) => s.category === c).length;
      const all = Object.fromEntries(SERVICE_TYPES.map((s) => [s.type, 100]));
      expect(scoreNeighborhood(all, true).categoryScores[c]).toBe(100);
      expect(n).toBeGreaterThan(0);
    }
    // Ulaşım: transit_stop, frequent_transit_stop, fuel_station → her biri 1/3
    const s = Object.fromEntries(SERVICE_TYPES.map((x) => [x.type, 100]));
    s.fuel_station = 0;
    expect(scoreNeighborhood(s, true).categoryScores.TRANSPORT).toBeCloseTo(
      (100 * 2) / 3,
    );
    s.fuel_station = 100;
    s.worship_place = 0;
    expect(
      scoreNeighborhood(s, true).categoryScores.EDUCATION_SOCIAL,
    ).toBeCloseTo(75);
  });

  it('eksik akaryakıt verisi 0 sayılmaz; kategori null, ağırlık dağıtılmaz', () => {
    const s: Record<string, number | null> = Object.fromEntries(
      SERVICE_TYPES.map((x) => [x.type, 100]),
    );
    s.fuel_station = null;
    const r = scoreNeighborhood(s, true);
    expect(r.categoryScores.TRANSPORT).toBeNull();
    expect(r.overallScore).toBeNull();
    expect(r.status).toBe('PARTIAL_DATA');
  });

  it('kayıt K-Means v1 girdisini v1 türleriyle ayrıca saklar', () => {
    const rec = buildNeighborhoodRecord(
      input,
      services({ fuel_station: 0, worship_place: 4 }),
      'dv',
    );
    expect(rec.methodologyVersion).toBe('yuva-nbh-access-v2');
    expect(rec.indicators.categoryScores.TRANSPORT).toBeCloseTo(66.67);
    expect(rec.indicators.kmeansV1Inputs).toEqual({
      algorithmVersion: V1_ALGORITHM_VERSION,
      categoryScores: Object.fromEntries(CATEGORIES.map((c) => [c, 100])),
    });
  });

  it('v1 profili, v1 uyumlu girdi aynıysa v2 kaydına taşınır; değilse düşer', () => {
    const profile = {
      modelVersion: 'yuva-kmeans-v1',
      clusterId: 1,
      silhouette: 0.58,
    };
    const v1Scores = Object.fromEntries(
      CATEGORIES.map((c) => [c, 100]),
    ) as never;
    const previousV1 = { categoryScores: v1Scores, clusterProfile: profile };
    const next = buildNeighborhoodRecord(
      input,
      services({ fuel_station: 0 }),
      'dv',
    ).indicators;
    expect(carryProfile(previousV1, next)).toEqual(profile);
    const changed = buildNeighborhoodRecord(
      input,
      services({ park: 0, fuel_station: 0 }),
      'dv',
    ).indicators;
    expect(carryProfile(previousV1, changed)).toBeNull();
    // v2 → v2: kmeansV1Inputs karşılaştırılır
    expect(carryProfile({ ...next, clusterProfile: profile }, next)).toEqual(
      profile,
    );
  });
});

describe('Aşama 3 — ilçe demografisi (tek eğitim kaynağı)', () => {
  const row = (
    metricKey: string,
    value: number,
    dimensionKey = '',
    validationStatus: 'VERIFIED' | 'NOT_VERIFIED' = 'VERIFIED',
  ) => ({
    metricKey,
    dimensionKey,
    value,
    unit: 'kişi',
    periodYear: 2025,
    universe: '6+',
    denominatorMetric: null,
    validationStatus,
    notes: null,
  });
  const edu = (status: 'VERIFIED' | 'NOT_VERIFIED') => [
    row('education_population_6plus', 100, '', status),
    row('education_by_level_6plus', 10, 'Bilinmeyen', status),
    row('education_by_level_6plus', 30, 'Lise Ve Dengi Meslek Okulu', status),
    row('education_by_level_6plus', 60, 'İlkokul', status),
    row('literacy_rate_6plus_known', 0.98, '', status),
  ];

  it('doğrulanmış ilçede oranlar bilinen nüfusa göre; Bilinmeyen ayrı', () => {
    const out = presentDistrictDemographics(
      { id: 'd', name: 'Selçuklu' },
      edu('VERIFIED'),
      null,
    );
    expect(out.education.published).toBe(true);
    expect(out.education.knownPopulation6plus).toBe(90);
    expect(out.education.unknownPopulation6plus).toBe(10);
    expect(out.education.byLevel.map((l) => l.key)).toEqual([
      'İlkokul',
      'Lise Ve Dengi Meslek Okulu',
    ]);
    expect(out.education.byLevel[0].share).toBeCloseTo(60 / 90);
    expect(out.foreignPopulation.status).toBe('NOT_ACTIVATED');
  });

  it('doğrulanmamış ilçede eğitim yayımlanmaz, sıfır üretilmez', () => {
    const out = presentDistrictDemographics(
      { id: 'd', name: 'Karatay' },
      edu('NOT_VERIFIED'),
      null,
    );
    expect(out.education.published).toBe(false);
    expect(out.education.byLevel).toEqual([]);
    expect(out.education.literacyRateKnown).toBeNull();
    expect(out.education.validationNote).toMatch(/boş hücre/);
  });

  it('türetilmiş hücre ayrı bayrakla bildirilir, sayılar değişmez', () => {
    const rows = edu('VERIFIED');
    const plain = presentDistrictDemographics(
      { id: 'd', name: 'Karatay' },
      rows,
      null,
    ).education;
    const derived = presentDistrictDemographics(
      { id: 'd', name: 'Karatay' },
      rows.map((r) =>
        r.metricKey === 'education_population_6plus'
          ? { ...r, qualityFlag: 'DERIVED_ZERO_FROM_VERIFIED_TOTAL' as const }
          : r,
      ),
      null,
    ).education;
    expect(plain.qualityFlag).toBeNull();
    expect(plain.validationNote).not.toMatch(/boş bırakılan/);
    expect(derived.published).toBe(true);
    expect(derived.qualityFlag).toBe('DERIVED_ZERO_FROM_VERIFIED_TOTAL');
    expect(derived.validationNote).toMatch(/boş bırakılan/);
    expect(derived.byLevel).toEqual(plain.byLevel);
    expect(derived.population6plus).toEqual(plain.population6plus);
  });

  it('geniş yaş grupları 5 yıllık grupların birebir toplamıdır', () => {
    const keys = AGE_BANDS.flatMap((b) => [...b.parts]);
    const bands = ageBands(keys.map((k) => ({ key: k, value: 10 })));
    expect(bands.map((b) => b.value)).toEqual([30, 20, 40, 40, 60]);
    expect(bands.reduce((s, b) => s + (b.share ?? 0), 0)).toBeCloseTo(1);
    const gap = ageBands([{ key: '0-4', value: 5 }]);
    expect(gap[0].value).toBeNull();
  });
});
