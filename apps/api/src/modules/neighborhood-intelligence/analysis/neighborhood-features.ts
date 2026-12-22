import type { AccessIndicators } from './access-presentation';
import {
  ALGORITHM_VERSION,
  CATEGORIES,
  CATEGORY_WEIGHTS,
  scoreNeighborhood,
  SERVICE_TYPES,
  serviceScore,
  V1_ALGORITHM_VERSION,
  V1_SERVICE_TYPES,
} from './service-access-scoring';

// Örnek nokta mesafelerinden neighborhood-access/1 kaydı. Paket 2 toplu
// betiğiyle (prisma/analyze-neighborhood-access.mjs) aynı formüller ve
// yuvarlama; eşitlik gerçek veriyle doğrulanır.

export type SamplingInput = {
  neighborhoodId: string;
  basis: 'SETTLEMENT' | 'AREA_FALLBACK';
  gridM: number;
  usedStepM: number;
  pointCount: number;
  coreUrban: boolean;
  settlementRepresentation: number | null;
  settlementAreaM2: number | null;
  boundarySource: string;
  qualityFlags: string[];
  areaM2: number | null;
};

export type ServiceDistances = {
  /** Her örnek noktanın en yakın tesise mesafesi (m). */
  distances: Array<number | null>;
  /** En yakın tesis mahalle dışında mı? */
  outside: Array<boolean | null>;
  countInside: number;
};

function round(x: number, n?: number): number;
function round(x: number | null | undefined, n?: number): number | null;
function round(x: number | null | undefined, n = 2) {
  return x === null || x === undefined ? null : Number(x.toFixed(n));
}

function median(values: number[]) {
  const s = [...values].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const mean = (values: number[]) =>
  values.reduce((sum, x) => sum + x, 0) / values.length;

export function buildNeighborhoodRecord(
  input: SamplingInput,
  services: Readonly<Record<string, ServiceDistances>>,
  dataVersion: string,
) {
  const raw = Object.fromEntries(
    SERVICE_TYPES.map((s) => [
      s.type,
      serviceScore(services[s.type]?.distances ?? [], s.thresholdM),
    ]),
  );
  const result = scoreNeighborhood(raw, input.coreUrban);
  // K-Means v1 girdisi: v1'in 14 türüyle kategori puanları (v2 puanı değildir).
  const v1 = scoreNeighborhood(
    raw,
    input.coreUrban,
    CATEGORY_WEIGHTS,
    V1_SERVICE_TYPES,
  );
  // Yerleşim geometrisi yoksa puan alan ağırlıklıdır: endeks üretilmez.
  const fallback = input.basis === 'AREA_FALLBACK';
  const features: AccessIndicators['features'] = {};
  for (const s of SERVICE_TYPES) {
    const e = services[s.type];
    const d = e?.distances ?? [];
    const known = d.filter((x): x is number => x !== null);
    const within = d.map((x) => x !== null && x <= s.thresholdM);
    const covered = within.filter(Boolean).length;
    const far = d.filter((x) => x === null || x > 2 * s.thresholdM).length;
    features[s.type] = {
      countInside: e?.countInside ?? 0,
      medianM: known.length ? round(median(known), 1) : null,
      meanM: known.length ? round(mean(known), 1) : null,
      farPct: d.length ? round((100 * far) / d.length) : null,
      neighborServedPct: covered
        ? round(
            (100 * within.filter((w, i) => w && e.outside[i]).length) / covered,
          )
        : null,
    };
  }
  const indicators: AccessIndicators & Record<string, unknown> = {
    schema: 'neighborhood-access/1',
    status:
      fallback && result.status === 'COMPLETED'
        ? 'PARTIAL_DATA'
        : result.status,
    accessClass: fallback ? null : result.accessClass,
    dataVersion,
    categoryScores: Object.fromEntries(
      CATEGORIES.map((c) => [c, round(result.categoryScores[c])]),
    ) as AccessIndicators['categoryScores'],
    serviceScores: Object.fromEntries(
      SERVICE_TYPES.map((s) => [s.type, round(result.serviceScores[s.type])]),
    ),
    bounds:
      result.bounds && !fallback
        ? { min: round(result.bounds.min), max: round(result.bounds.max) }
        : null,
    missingServiceTypes: result.missingServiceTypes,
    weights: CATEGORY_WEIGHTS,
    thresholdsM: Object.fromEntries(
      SERVICE_TYPES.map((s) => [s.type, s.thresholdM]),
    ),
    sampling: {
      basis: input.basis,
      gridM: input.gridM,
      usedStepM: input.usedStepM,
      validPoints: input.pointCount,
      coreUrban: input.coreUrban,
      settlementRepresentation: round(input.settlementRepresentation, 3),
      crs: 'EPSG:3035',
    },
    features,
    boundary: {
      source: input.boundarySource,
      qualityFlags: input.qualityFlags,
      areaKm2: input.areaM2 === null ? null : round(input.areaM2 / 1e6, 4),
      settlementKm2:
        input.settlementAreaM2 === null
          ? null
          : round(input.settlementAreaM2 / 1e6, 4),
    },
    clusterProfile: null,
    kmeansV1Inputs: {
      algorithmVersion: V1_ALGORITHM_VERSION,
      categoryScores: Object.fromEntries(
        CATEGORIES.map((c) => [c, round(v1.categoryScores[c])]),
      ) as AccessIndicators['categoryScores'],
    },
    // Aşama 2: demografi yalnız ilçe düzeyinde ayrı uçtan sunulur; puana girmez.
    demographics: { status: 'DATA_UNAVAILABLE', districtLevelAvailable: true },
    // Aşama 2: Çevresel Riskler Mahalle Endeksi kapsamından çıkarıldı (deprem modülü ayrıdır).
    environmentalRisk: { status: 'OUT_OF_SCOPE' },
    disclaimer:
      'Kuş uçuşu hizmet erişimi; suç, bina veya yaşam güvenliği ölçümü değildir.',
  };
  return {
    methodologyVersion: ALGORITHM_VERSION,
    overallScore: fallback ? null : round(result.overallScore),
    dataCoverage: round(result.dataCoverage),
    indicators,
  };
}

/**
 * K-Means v1 profili yalnız modelin girdisi (v1 tür kümesiyle beş kategori
 * puanı) birebir aynıysa taşınır; değiştiyse profil düşer, API içinde yeni
 * eğitim yapılmaz. v1 kaydında girdi `categoryScores`, v2 kaydında
 * `kmeansV1Inputs.categoryScores` alanıdır.
 */
export function carryProfile(
  previous:
    | (Pick<AccessIndicators, 'categoryScores' | 'clusterProfile'> & {
        kmeansV1Inputs?: AccessIndicators['kmeansV1Inputs'];
      })
    | null,
  next: Pick<AccessIndicators, 'categoryScores'> & {
    kmeansV1Inputs?: AccessIndicators['kmeansV1Inputs'];
  },
) {
  if (!previous?.clusterProfile) return null;
  const before =
    previous.kmeansV1Inputs?.categoryScores ?? previous.categoryScores;
  const after = next.kmeansV1Inputs?.categoryScores ?? next.categoryScores;
  return CATEGORIES.every((c) => before[c] === after[c])
    ? previous.clusterProfile
    : null;
}
