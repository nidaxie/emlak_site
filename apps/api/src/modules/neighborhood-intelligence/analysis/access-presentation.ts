import type { NeighborhoodContext } from '../../spatial/spatial-query.service';
import {
  ACCESS_CLASSES,
  ALGORITHM_VERSION,
  CATEGORIES,
  CATEGORY_WEIGHTS,
  classify,
  SERVICE_TYPES,
  type AccessClass,
  type AccessStatus,
  type CategoryKey,
} from './service-access-scoring';

// Güvenli Muhit API sözleşmesinin saf (yan etkisiz) kısmı: etiketler, kayıtlı
// mahalle analizinin sunumu ve mahalle eşleşme kuralı. Puan üretmez.

/** Pilot alan. SQL karşılığı: pilot_neighborhoods görünümü. */
export const SAFE_NEIGHBORHOOD_PILOT = {
  city: 'Konya',
  districts: ['Karatay', 'Meram', 'Selçuklu'],
} as const;

/** İlan/proje konum analizi (mesafe, sayım, eşleşme kuralı) sürümü. */
export const LOCATION_ACCESS_ALGORITHM_VERSION = 'yuva-loc-access-v1';

export const RADII_M = [500, 1000, 2000] as const;

/**
 * Mahalle sınırı belirsizliği. 149 pilot OSM sınırının Konya BB 2024 sınırına
 * uzaklığının %95'lik değeri 22,6 m'dir; 25 m'ye yuvarlandı.
 */
export const BOUNDARY_TOLERANCE_M = 25;

export const CATEGORY_LABELS: Record<CategoryKey, string> = {
  HEALTH_EMERGENCY: 'Sağlık ve acil durum',
  TRANSPORT: 'Ulaşım',
  EDUCATION_SOCIAL: 'Eğitim ve sosyal yaşam',
  GREEN_ENVIRONMENT: 'Yeşil alan ve çevre',
  DAILY_NEEDS: 'Günlük ihtiyaçlar',
};

export const SERVICE_LABELS: Record<string, string> = {
  hospital: 'Hastane',
  family_health_center: 'Aile sağlığı merkezi',
  pharmacy: 'Eczane',
  emergency_station: 'Acil durum istasyonu (itfaiye/ambulans)',
  transit_stop: 'Toplu taşıma durağı',
  frequent_transit_stop: 'Sık seferli durak',
  primary_school: 'İlkokul',
  middle_school: 'Ortaokul',
  high_school: 'Lise',
  park: 'Park',
  playground: 'Çocuk oyun alanı',
  grocery: 'Market ve bakkal',
  street_market: 'Semt pazarı',
  banking: 'Banka ve ATM',
  fuel_station: 'Akaryakıt istasyonu',
  worship_place: 'İbadethane',
  // Endekste puanlanmayan, harita ve yakın hizmet listesinde gösterilen türler
  primary_care: 'Poliklinik ve muayenehane',
  dental: 'Diş sağlığı',
  bus_stop: 'Otobüs durağı',
  bus_terminal: 'Otobüs terminali',
  rail_transit_stop: 'Tramvay/raylı sistem durağı',
  school: 'Okul',
  preschool: 'Anaokulu',
  higher_education: 'Üniversite ve yüksekokul',
  library: 'Kütüphane',
  culture: 'Kültür ve sanat',
  sport: 'Spor tesisi',
  nature: 'Doğal alan',
  bakery: 'Fırın',
  market: 'Pazar yeri',
  postal: 'PTT',
};

export const STATUS_LABELS = {
  COMPLETED: 'Tamamlandı',
  PARTIAL_DATA: 'Kısmi veri',
  INSUFFICIENT_DATA: 'Yetersiz veri',
  DATA_UNAVAILABLE: 'Veri mevcut değil',
  STALE: 'Güncelliğini kaybetmiş',
  COMPUTING: 'Hesaplanıyor',
  FAILED: 'Başarısız',
  NEIGHBORHOOD_MISMATCH: 'Adres ile konum farklı mahallelerde',
  BOUNDARY_AMBIGUOUS: 'Konum mahalle sınırında',
  NO_GEOMETRY: 'Mahalle sınırı bulunamadı',
  LOCATION_NOT_CONFIRMED: 'Konum doğrulanmadı',
  OUTSIDE_PILOT_AREA: 'Pilot bölge dışında',
} as const;
export type NeighborhoodApiStatus = keyof typeof STATUS_LABELS;

export const ACCESS_DISCLAIMER =
  'Mahallenin hizmetlere kuş uçuşu erişimini gösterir. Suç, bina veya yaşam güvenliği ölçümü değildir; deprem skorunu içermez.';

export const DISTANCE_METHOD = 'STRAIGHT_LINE_GEODESIC' as const;

/**
 * Deneysel K-Means profilleri. Etiketler kümelerin Paket 2'de incelenen
 * özelliklerini anlatır; sıralı bir kalite veya güvenlik sınıfı değildir.
 */
export const CLUSTER_MODELS: Record<
  string,
  { labels: Record<number, string>; silhouette: number; trainedOn: number }
> = {
  'yuva-nbh-kmeans-v1': {
    labels: {
      0: 'Kent içi: dengeli yüksek erişim',
      1: 'Kent çeperi: sağlık ve günlük ihtiyaç sınırlı',
    },
    silhouette: 0.581,
    trainedOn: 96,
  },
};

export type MissingReason =
  | 'SERVICE_COVERAGE_NOT_VERIFIED'
  | 'SETTLEMENT_DATA_INSUFFICIENT'
  | 'SERVICE_DATA_UNAVAILABLE';

export const MISSING_REASON_LABELS: Record<MissingReason, string> = {
  SERVICE_COVERAGE_NOT_VERIFIED:
    'Market verisinin kapsamı bu mahallede doğrulanmadı; düşük erişim anlamına gelmez.',
  SETTLEMENT_DATA_INSUFFICIENT:
    'Yerleşim alanı verisi yetersiz; puanlar mahalle alanına göre hesaplandı ve diğer mahallelerle karşılaştırılamaz.',
  SERVICE_DATA_UNAVAILABLE: 'Hizmet verisi yok.',
};

export type NeighborhoodMatchStatus =
  | 'MATCH'
  | 'GEOMETRIC_ONLY'
  | 'MISMATCH'
  | 'BOUNDARY_AMBIGUOUS'
  | 'NO_GEOMETRY'
  | 'OUTSIDE_PILOT_AREA'
  | 'LOCATION_NOT_CONFIRMED';

export function isPilot(n: { cityName: string; districtName: string }) {
  return (
    n.cityName === SAFE_NEIGHBORHOOD_PILOT.city &&
    (SAFE_NEIGHBORHOOD_PILOT.districts as readonly string[]).includes(
      n.districtName,
    )
  );
}

/**
 * Adres mahallesi ile geometrik mahalle. Farklılık sınır belirsizliği
 * içindeyse BOUNDARY_AMBIGUOUS, dışındaysa MISMATCH; iki durumda da mahalle
 * endeksi gösterilmez (hangi mahallenin geçerli olduğu doğrulanmamıştır).
 */
export function matchNeighborhood(
  ctx: NeighborhoodContext,
): NeighborhoodMatchStatus {
  const own = ctx.covering.at(0);
  const catalog = ctx.catalog;
  if (!own) {
    return catalog && isPilot(catalog) ? 'NO_GEOMETRY' : 'OUTSIDE_PILOT_AREA';
  }
  if (!isPilot(own)) return 'OUTSIDE_PILOT_AREA';
  if (!catalog) return 'GEOMETRIC_ONLY';
  if (catalog.id === own.id) return 'MATCH';
  const close =
    catalog.distanceM !== null && catalog.distanceM <= BOUNDARY_TOLERANCE_M;
  return close ? 'BOUNDARY_AMBIGUOUS' : 'MISMATCH';
}

/** neighborhood_analyses.indicators (schema neighborhood-access/1). */
export type AccessIndicators = {
  schema: string;
  status: AccessStatus;
  accessClass: AccessClass | null;
  dataVersion: string;
  categoryScores: Record<CategoryKey, number | null>;
  serviceScores: Record<string, number | null>;
  bounds: { min: number; max: number } | null;
  missingServiceTypes: string[];
  sampling: {
    basis: 'SETTLEMENT' | 'AREA_FALLBACK';
    gridM: number;
    usedStepM: number;
    validPoints: number;
    coreUrban: boolean;
    settlementRepresentation: number | null;
    crs: string;
  };
  features: Record<
    string,
    {
      countInside: number;
      medianM: number | null;
      meanM: number | null;
      farPct: number | null;
      neighborServedPct: number | null;
    }
  >;
  boundary: {
    source: string;
    qualityFlags: string[];
    areaKm2: number | null;
    settlementKm2: number | null;
  };
  clusterProfile: {
    modelVersion: string;
    clusterId: number;
    silhouette: number;
  } | null;
  /** v2: K-Means v1 uyumlu girdi (v1 tür kümesiyle kategori puanları). */
  kmeansV1Inputs?: {
    algorithmVersion: string;
    categoryScores: Record<CategoryKey, number | null>;
  };
};

export type StoredNeighborhoodAnalysis = {
  id: string;
  overallScore: number | null;
  dataCoverage: number | null;
  methodologyVersion: string;
  indicators: AccessIndicators;
  calculatedAt: Date;
};

export function classInfo(key: AccessClass | null) {
  const found = ACCESS_CLASSES.find((c) => c.key === key);
  return found ? { code: found.key, label: found.label } : null;
}

export function isCurrentAnalysis(
  row: StoredNeighborhoodAnalysis,
  dataVersion: string,
) {
  return (
    row.methodologyVersion === ALGORITHM_VERSION &&
    row.indicators.dataVersion === dataVersion
  );
}

const UNAVAILABLE = {
  demographics: {
    status: 'DATA_UNAVAILABLE' as const,
    reason:
      'Mahalle düzeyinde demografi yayımlanmıyor; ilçe düzeyi bilgi ayrıca sunulur.',
    /** Aşama 2: ilçe düzeyi (TÜİK MEDAS 2025) bilgi; puana girmez. */
    districtLevel: {
      available: true,
      geographicLevel: 'DISTRICT' as const,
      usedInScoring: false,
    },
  },
  /**
   * Aşama 2: Çevresel Riskler Mahalle Endeksi kapsamından çıkarıldı. Alan,
   * istemciler bozulmasın diye aynı biçimde korunur (status değişmedi);
   * eksik veri gerekçesi (missingSources) sayılmaz. Deprem modülü ayrıdır.
   */
  environmentalRisks: {
    status: 'DATA_UNAVAILABLE' as const,
    reason:
      'Çevresel riskler Mahalle Endeksi kapsamından çıkarıldı. Deprem analizi ayrı sunulur.',
    inScope: false,
    deprecated: true,
  },
};
export const unavailableCategories = () => structuredClone(UNAVAILABLE);

export function presentProfile(ind: AccessIndicators) {
  const p = ind.clusterProfile;
  if (!p) return null;
  const model = CLUSTER_MODELS[p.modelVersion];
  return {
    experimental: true as const,
    affectsScore: false as const,
    modelVersion: p.modelVersion,
    clusterId: p.clusterId,
    label: model?.labels[p.clusterId] ?? `Profil ${p.clusterId}`,
    silhouette: p.silhouette,
    note: 'Beş kategori puanının örüntüsünü özetleyen deneysel gruplama; puan, sıralama veya güvenlik sınıfı değildir.',
  };
}

/** Kategori ve hizmet türü puanları; eksik veri null kalır, 0 olmaz. */
function presentCategories(
  ind: AccessIndicators,
  missingReason: (type: string) => MissingReason,
) {
  return CATEGORIES.map((key) => {
    const types = SERVICE_TYPES.filter((s) => s.category === key);
    return {
      key,
      label: CATEGORY_LABELS[key],
      weight: CATEGORY_WEIGHTS[key],
      score: ind.categoryScores[key],
      /** Endeksle aynı sınıf aralıkları; arayüz sınıf hesaplamaz. */
      classification: classInfo(classify(ind.categoryScores[key])),
      status:
        ind.categoryScores[key] === null
          ? ('MISSING_DATA' as const)
          : ('AVAILABLE' as const),
      /** Mahalle içinde en az bir tesisi bulunan puanlanan tür sayısı. */
      diversity: {
        present: types.filter(
          (s) => (ind.features[s.type]?.countInside ?? 0) > 0,
        ).length,
        total: types.length,
      },
      services: types.map((s) => {
        const f = ind.features[s.type];
        const score = ind.serviceScores[s.type];
        return {
          type: s.type,
          label: SERVICE_LABELS[s.type],
          score,
          thresholdM: s.thresholdM,
          thresholdBasis: s.basis,
          countInside: f?.countInside ?? null,
          medianDistanceM: f?.medianM ?? null,
          meanDistanceM: f?.meanM ?? null,
          farPct: f?.farPct ?? null,
          servedByNeighborPct: f?.neighborServedPct ?? null,
          missingReason: score === null ? missingReason(s.type) : null,
        };
      }),
    };
  });
}
type CategoryView = ReturnType<typeof presentCategories>[number];

/** Değer taşımayan mahalle analizi (kayıt yok, bayat veya eşleşme yok). */
export function emptyNeighborhoodAnalysis(status: NeighborhoodApiStatus) {
  return {
    status,
    statusLabel: STATUS_LABELS[status],
    fresh: false,
    score: null,
    classification: null,
    bounds: null,
    categories: [] as CategoryView[],
    dataCoverage: null,
    profile: null,
    algorithmVersion: null,
    dataVersion: null,
    calculatedAt: null,
  };
}

/**
 * Kayıtlı mahalle analizinin API görünümü. Eski sürüme ait kayıt geçerli
 * sonuç gibi gösterilmez; yalnız admin `includeStale` ile değerleri görür.
 */
export function presentNeighborhoodAnalysis(
  row: StoredNeighborhoodAnalysis | null,
  dataVersion: string,
  options: { includeStale?: boolean } = {},
) {
  if (!row) return emptyNeighborhoodAnalysis('DATA_UNAVAILABLE');
  const fresh = isCurrentAnalysis(row, dataVersion);
  if (!fresh && !options.includeStale) {
    return emptyNeighborhoodAnalysis('STALE');
  }
  const ind = row.indicators;
  const fallback = ind.sampling.basis === 'AREA_FALLBACK';
  const missingReason = (type: string): MissingReason =>
    !ind.sampling.coreUrban &&
    SERVICE_TYPES.some((s) => s.type === type && s.coverage === 'CORE_URBAN')
      ? 'SERVICE_COVERAGE_NOT_VERIFIED'
      : 'SERVICE_DATA_UNAVAILABLE';
  const reasons = new Set<MissingReason>(
    ind.missingServiceTypes.map(missingReason),
  );
  if (fallback) reasons.add('SETTLEMENT_DATA_INSUFFICIENT');
  const status: NeighborhoodApiStatus = fresh ? ind.status : 'STALE';
  return {
    status,
    statusLabel: STATUS_LABELS[status],
    fresh,
    score: row.overallScore,
    classification: classInfo(ind.accessClass),
    bounds: ind.bounds,
    categories: presentCategories(ind, missingReason),
    dataCoverage: {
      percent: row.dataCoverage,
      usedServiceTypes: SERVICE_TYPES.length - ind.missingServiceTypes.length,
      totalServiceTypes: SERVICE_TYPES.length,
      missingServiceTypes: ind.missingServiceTypes,
      missingReasons: [...reasons].map((code) => ({
        code,
        label: MISSING_REASON_LABELS[code],
      })),
      comparable: !fallback,
      samplingBasis: ind.sampling.basis,
      gridM: ind.sampling.gridM,
      samplePoints: ind.sampling.validPoints,
      settlementRepresentation: ind.sampling.settlementRepresentation,
      coreUrban: ind.sampling.coreUrban,
    },
    profile: presentProfile(ind),
    algorithmVersion: row.methodologyVersion,
    dataVersion: ind.dataVersion,
    calculatedAt: row.calculatedAt,
  };
}
