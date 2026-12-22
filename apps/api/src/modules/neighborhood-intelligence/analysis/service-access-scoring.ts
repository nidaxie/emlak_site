/**
 * YUVA yaşam ve hizmet erişim endeksi — saf puanlama çekirdeği (FAZ 7 / Paket 2).
 *
 * Endeks suç güvenliği, bina güvenliği veya kesin yaşam güvenliği ölçümü
 * değildir; deprem puanını ve demografiyi içermez. Mesafeler kuş uçuşudur.
 *
 * Bu dosya bağımlılıksızdır: toplu betik (prisma/analyze-neighborhood-access.mjs)
 * ve Paket 3 servisleri aynı kodu kullanır. Eşik, tür listesi veya ağırlık
 * değişirse ALGORITHM_VERSION artırılmalıdır.
 */
export const ALGORITHM_VERSION = 'yuva-nbh-access-v2';

/**
 * Aşama 3: v2, v1'in 14 türüne akaryakıt (Ulaşım, 3 km) ve ibadet yeri (Eğitim ve
 * sosyal yaşam, 400 m) ekler. Eşikler YUVA yöntem varsayımıdır, resmî standart
 * değildir (duyarlılık: yuvaveriler/reports/mahalle-endeksi-a3/sensitivity.json).
 * K-Means v1 modeli v1 kategori puanlarıyla eğitildi; profil uyumu için v1 tür
 * kümesiyle hesaplanan kategori puanları ayrıca saklanır (kmeansV1Inputs).
 */
export const V1_ALGORITHM_VERSION = 'yuva-nbh-access-v1';
export const V2_ADDED_TYPES = ['fuel_station', 'worship_place'] as const;

export type CategoryKey =
  | 'HEALTH_EMERGENCY'
  | 'TRANSPORT'
  | 'EDUCATION_SOCIAL'
  | 'GREEN_ENVIRONMENT'
  | 'DAILY_NEEDS';

/**
 * Kaynak türü: OFFICIAL = resmî belgede verilen yürüme etki alanı,
 * LITERATURE = uluslararası gösterge/akademik çalışma, YUVA = proje varsayımı.
 */
export type ThresholdBasis = 'OFFICIAL' | 'LITERATURE' | 'YUVA';

export interface ServiceTypeConfig {
  readonly type: string;
  readonly category: CategoryKey;
  readonly thresholdM: number;
  readonly basis: ThresholdBasis;
  /**
   * CORE_URBAN: veri kapsamı yalnız ana kentsel dokuda doğrulandı (market:
   * birini dışarıda bırakma isabeti 1 km'de içeride 0,97, dışarıda 0,68).
   */
  readonly coverage: 'ALL' | 'CORE_URBAN';
}

/** Puanlanan türlerin tamamı zorunludur; diğer türler yalnız bilgi amaçlıdır. */
export const SERVICE_TYPES: readonly ServiceTypeConfig[] = [
  svc('hospital', 'HEALTH_EMERGENCY', 3000, 'YUVA'),
  svc('family_health_center', 'HEALTH_EMERGENCY', 500, 'OFFICIAL'),
  svc('pharmacy', 'HEALTH_EMERGENCY', 750, 'YUVA'),
  svc('emergency_station', 'HEALTH_EMERGENCY', 3000, 'YUVA'),
  svc('transit_stop', 'TRANSPORT', 500, 'LITERATURE'),
  svc('frequent_transit_stop', 'TRANSPORT', 500, 'LITERATURE'),
  svc('fuel_station', 'TRANSPORT', 3000, 'YUVA'),
  svc('primary_school', 'EDUCATION_SOCIAL', 500, 'OFFICIAL'),
  svc('middle_school', 'EDUCATION_SOCIAL', 1000, 'OFFICIAL'),
  svc('high_school', 'EDUCATION_SOCIAL', 2500, 'OFFICIAL'),
  svc('worship_place', 'EDUCATION_SOCIAL', 400, 'YUVA'),
  svc('park', 'GREEN_ENVIRONMENT', 500, 'OFFICIAL'),
  svc('playground', 'GREEN_ENVIRONMENT', 500, 'OFFICIAL'),
  svc('grocery', 'DAILY_NEEDS', 1000, 'LITERATURE', 'CORE_URBAN'),
  svc('street_market', 'DAILY_NEEDS', 1000, 'YUVA'),
  svc('banking', 'DAILY_NEEDS', 1000, 'YUVA'),
];

/** K-Means v1 girdisi için v1'in 14 türü (değiştirilmez). */
export const V1_SERVICE_TYPES: readonly ServiceTypeConfig[] =
  SERVICE_TYPES.filter(
    (s) => !(V2_ADDED_TYPES as readonly string[]).includes(s.type),
  );

function svc(
  type: string,
  category: CategoryKey,
  thresholdM: number,
  basis: ThresholdBasis,
  coverage: ServiceTypeConfig['coverage'] = 'ALL',
): ServiceTypeConfig {
  return { type, category, thresholdM, basis, coverage };
}

export const CATEGORY_WEIGHTS: Readonly<Record<CategoryKey, number>> = {
  HEALTH_EMERGENCY: 0.2,
  TRANSPORT: 0.2,
  EDUCATION_SOCIAL: 0.2,
  GREEN_ENVIRONMENT: 0.2,
  DAILY_NEEDS: 0.2,
};
export const CATEGORIES = Object.keys(CATEGORY_WEIGHTS) as CategoryKey[];

/** Alt sınırlar dahil. YUVA erişim sınıflarıdır; resmî güvenlik sınıfı değildir. */
export const ACCESS_CLASSES = [
  { key: 'VERY_LIMITED', label: 'Çok sınırlı erişim', min: 0 },
  { key: 'LIMITED', label: 'Sınırlı erişim', min: 20 },
  { key: 'MODERATE', label: 'Orta düzey erişim', min: 40 },
  { key: 'GOOD', label: 'İyi erişim', min: 60 },
  { key: 'VERY_GOOD', label: 'Çok iyi erişim', min: 80 },
] as const;
export type AccessClass = (typeof ACCESS_CLASSES)[number]['key'];

/** Paket 3 sözleşmesi: mahalle ve ilan/proje sonuçlarının durumları. */
export type AccessStatus =
  | 'COMPLETED'
  | 'PARTIAL_DATA'
  | 'INSUFFICIENT_DATA'
  | 'OUTSIDE_PILOT_AREA'
  | 'LOCATION_NOT_CONFIRMED'
  | 'NEIGHBORHOOD_MISMATCH'
  | 'DATA_UNAVAILABLE';

export interface NeighborhoodScore {
  status: AccessStatus;
  overallScore: number | null;
  accessClass: AccessClass | null;
  /** Eksik türler 0 veya 100 olsaydı endeksin alacağı uç değerler. */
  bounds: { min: number; max: number } | null;
  categoryScores: Record<CategoryKey, number | null>;
  serviceScores: Record<string, number | null>;
  missingServiceTypes: string[];
  /** Kapsamı doğrulanmış puanlanan tür oranı, 0–100. */
  dataCoverage: number;
}

/**
 * Hizmet puanı = 100 × eşik içindeki nokta / geçerli nokta.
 * `distances[i]`: i. örnek noktanın en yakın tesise mesafesi; arama
 * yarıçapında tesis yoksa null (eşik dışında sayılır — bu gerçek yokluktur).
 * Veri kapsamı doğrulanmamışsa bu fonksiyon çağrılmaz, puan null kalır.
 */
export function serviceScore(
  distances: readonly (number | null)[],
  thresholdM: number,
): number | null {
  if (distances.length === 0) return null;
  let covered = 0;
  for (const d of distances) if (d !== null && d <= thresholdM) covered += 1;
  return (100 * covered) / distances.length;
}

/** Tür puanlarının eşit ağırlıklı ortalaması; zorunlu tür eksikse null. */
export function categoryScore(
  scores: readonly (number | null)[],
): number | null {
  if (scores.length === 0) return null;
  let sum = 0;
  for (const s of scores) {
    if (s === null) return null;
    sum += s;
  }
  return sum / scores.length;
}

/** Ağırlıklı toplam. Eksik kategori varsa ağırlık dağıtılmaz, sonuç null. */
export function overallIndex(
  categories: Readonly<Record<CategoryKey, number | null>>,
  weights: Readonly<Record<CategoryKey, number>> = CATEGORY_WEIGHTS,
): number | null {
  let total = 0;
  let weightSum = 0;
  for (const key of CATEGORIES) {
    const value = categories[key];
    if (value === null) return null;
    total += value * weights[key];
    weightSum += weights[key];
  }
  if (Math.abs(weightSum - 1) > 1e-9)
    throw new Error('Kategori ağırlıklarının toplamı 1 olmalıdır');
  return clamp(total);
}

export function classify(score: number | null): AccessClass | null {
  if (score === null) return null;
  let result: AccessClass = ACCESS_CLASSES[0].key;
  for (const c of ACCESS_CLASSES) if (score >= c.min) result = c.key;
  return result;
}

/**
 * Hizmet puanlarından mahalle sonucu. Ana kentsel doku dışında CORE_URBAN türlerin
 * puanı, değer verilmiş olsa bile kullanılmaz (eksik veri ≠ düşük erişim).
 */
export function scoreNeighborhood(
  rawServiceScores: Readonly<Record<string, number | null>>,
  inCoreUrban: boolean,
  weights: Readonly<Record<CategoryKey, number>> = CATEGORY_WEIGHTS,
  types: readonly ServiceTypeConfig[] = SERVICE_TYPES,
): NeighborhoodScore {
  const serviceScores: Record<string, number | null> = {};
  const missing: string[] = [];
  for (const s of types) {
    const verified = inCoreUrban || s.coverage === 'ALL';
    const value = verified ? (rawServiceScores[s.type] ?? null) : null;
    serviceScores[s.type] = value;
    if (value === null) missing.push(s.type);
  }
  const by = (fill: number | null) =>
    Object.fromEntries(
      CATEGORIES.map((key) => [
        key,
        categoryScore(
          types
            .filter((s) => s.category === key)
            .map((s) => serviceScores[s.type] ?? fill),
        ),
      ]),
    ) as Record<CategoryKey, number | null>;

  const categoryScores = by(null);
  const overallScore = overallIndex(categoryScores, weights);
  const valid = CATEGORIES.filter((k) => categoryScores[k] !== null).length;
  const min = overallIndex(by(0), weights);
  const max = overallIndex(by(100), weights);
  return {
    status:
      overallScore !== null
        ? 'COMPLETED'
        : valid >= 3
          ? 'PARTIAL_DATA'
          : valid > 0
            ? 'INSUFFICIENT_DATA'
            : 'DATA_UNAVAILABLE',
    overallScore,
    accessClass: classify(overallScore),
    bounds:
      overallScore === null && valid > 0 && min !== null && max !== null
        ? { min, max }
        : null,
    categoryScores,
    serviceScores,
    missingServiceTypes: missing,
    dataCoverage: (100 * (types.length - missing.length)) / types.length,
  };
}

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value));
}

// --- Paket 3 sözleşmesi: ilan/proje için konuma özel erişim -----------------

/** `neighborhood_service_access(lon, lat, radii, max)` SQL fonksiyonu satırı. */
export interface ServiceAccessRow {
  scoringType: string;
  analysisCategory: CategoryKey;
  nearestPoiId: string | null;
  nearestName: string | null;
  nearestRawCategory: string | null;
  nearestSourceKey: string | null;
  nearestLongitude: number | null;
  nearestLatitude: number | null;
  nearestDistanceM: number | null;
  nearestOutsideOwnNeighborhood: boolean | null;
  counts: Record<string, number>;
  outsideCounts: Record<string, number> | null;
}

export interface LocationContext {
  locationConfirmed: boolean;
  /** Nokta pilot (Karatay, Meram, Selçuklu) poligonlarından birinde mi? */
  insidePilot: boolean;
  agreement: 'MATCH' | 'MISMATCH' | 'NO_BOUNDARY' | 'NO_CATALOG';
  /** Noktanın mahallesi ana kentsel dokuda mı (market kapsamı)? */
  coreUrban: boolean;
}

export interface LocationAccessResult {
  schema: 'location-access/1';
  algorithmVersion: string;
  status: AccessStatus;
  /** Mahalle endeksinden ayrıdır; 0–100 puana çevrilmez. */
  services: Array<
    ServiceAccessRow & {
      thresholdM: number;
      withinThreshold: boolean | null;
      coverageVerified: boolean;
    }
  >;
  thresholdsMet: { met: number; evaluated: number } | null;
  /** 1 km içinde en az bir tesisi olan puanlanan tür sayısı, kategori bazında. */
  diversityWithin1Km: Partial<Record<CategoryKey, number>>;
  distanceMethod: 'STRAIGHT_LINE_GEODESIC';
}

export function locationAccessStatus(ctx: LocationContext): AccessStatus {
  if (!ctx.locationConfirmed) return 'LOCATION_NOT_CONFIRMED';
  if (!ctx.insidePilot) return 'OUTSIDE_PILOT_AREA';
  if (ctx.agreement === 'MISMATCH') return 'NEIGHBORHOOD_MISMATCH';
  return ctx.coreUrban ? 'COMPLETED' : 'PARTIAL_DATA';
}

/**
 * Konumun hizmet erişimi. Onaysız veya pilot dışı konumda hizmet listesi boş
 * döner: pilot dışında veri kapsamı doğrulanmadığından "yakında yok" denemez.
 * Mahalle uyuşmazlığında mesafeler koordinata aittir ve geçerlidir; yalnız
 * adresteki mahallenin endeksi ile birlikte sunulmamalıdır.
 */
export function buildLocationAccess(
  ctx: LocationContext,
  rows: readonly ServiceAccessRow[],
): LocationAccessResult {
  const status = locationAccessStatus(ctx);
  const usable =
    status !== 'LOCATION_NOT_CONFIRMED' && status !== 'OUTSIDE_PILOT_AREA';
  const config = new Map(SERVICE_TYPES.map((s) => [s.type, s]));
  const services: LocationAccessResult['services'] = [];
  const diversity: Partial<Record<CategoryKey, number>> = {};
  if (usable) {
    for (const row of rows) {
      const c = config.get(row.scoringType);
      if (!c) continue;
      const verified = ctx.coreUrban || c.coverage === 'ALL';
      const within =
        row.nearestDistanceM !== null && row.nearestDistanceM <= c.thresholdM;
      services.push({
        ...row,
        thresholdM: c.thresholdM,
        // Kapsam doğrulanmamışsa varlık kanıttır, yokluk kanıt değildir.
        withinThreshold: within ? true : verified ? false : null,
        coverageVerified: verified,
      });
      if ((row.counts['1000'] ?? 0) > 0)
        diversity[c.category] = (diversity[c.category] ?? 0) + 1;
    }
  }
  const evaluated = services.filter((s) => s.withinThreshold !== null);
  return {
    schema: 'location-access/1',
    algorithmVersion: ALGORITHM_VERSION,
    status,
    services,
    thresholdsMet: usable
      ? {
          met: evaluated.filter((s) => s.withinThreshold).length,
          evaluated: evaluated.length,
        }
      : null,
    diversityWithin1Km: diversity,
    distanceMethod: 'STRAIGHT_LINE_GEODESIC',
  };
}
