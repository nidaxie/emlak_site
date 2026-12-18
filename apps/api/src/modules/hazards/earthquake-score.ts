// FAZ 6 / Paket 2 — Göreli Deprem Tehlike Skoru (saf fonksiyonlar).
//
// Skor, konumun AFAD TDTH DD-2 (475 yıl, 50 yılda %10 aşılma) PGA değerinin
// Türkiye kara alanı üzerindeki eşit alanlı referans dağılımındaki yüzdelik
// sırasıdır:
//
//   S(x) = 100 × |{ i : p_i < x }| / N
//
// p_i: referans örnekleri (6 ondalığa yuvarlanmış PGA, g), N: örnek sayısı,
// x: konumun PGA değeri (aynı 6 ondalık hassasiyette karşılaştırılır).
// Eşitlikler "küçük" sayılmaz (katı küçük-sayımı): x en küçük örneğe eşitse
// S = 0, x tüm örneklerden büyükse S = 100. S, x'e göre azalmayan bir
// fonksiyondur. Skor 2 ondalığa yuvarlanır ve sınıf yuvarlanmış skordan
// türetilir. Bu sınıflar YUVA'nın göreli kategorileridir; AFAD'ın resmî
// sınıflandırması değildir.

export const EARTHQUAKE_ALGORITHM_VERSION = 'yuva-eq-2.0.1';

export const HAZARD_CLASSES = [
  { code: 'VERY_LOW', label: 'Çok düşük', min: 0, max: 20 },
  { code: 'LOW', label: 'Düşük', min: 20, max: 40 },
  { code: 'MODERATE', label: 'Orta', min: 40, max: 60 },
  { code: 'HIGH', label: 'Yüksek', min: 60, max: 80 },
  { code: 'VERY_HIGH', label: 'Çok yüksek', min: 80, max: 100 },
] as const;

export type HazardClassCode = (typeof HAZARD_CLASSES)[number]['code'];

export type PercentileInput = {
  /** Değeri x'ten kesin küçük referans örneği sayısı. */
  below: number;
  /** Değeri x'e eşit referans örneği sayısı (yalnız raporlama için). */
  equal: number;
  /** Referans örnek sayısı (N). */
  total: number;
};

/** 2 ondalığa yarım-yukarı yuvarlama (kayan nokta hatasına dayanıklı). */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function percentileScore(input: PercentileInput): number {
  const { below, total } = input;
  if (!Number.isInteger(total) || total <= 0) {
    throw new RangeError('Referans dağılımı boş olamaz.');
  }
  if (!Number.isInteger(below) || below < 0 || below > total) {
    throw new RangeError('Geçersiz yüzdelik sayımı.');
  }
  return round2((100 * below) / total);
}

export function classifyScore(score: number) {
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    throw new RangeError('Skor 0 ile 100 arasında olmalıdır.');
  }
  // Son sınıf 100'ü de kapsar: [80, 100].
  const found =
    HAZARD_CLASSES.find((c) => score >= c.min && score < c.max) ??
    HAZARD_CLASSES[HAZARD_CLASSES.length - 1];
  return { code: found.code, label: found.label };
}

/**
 * Referans dağılımdan yüzdelik sıra; bellekteki sıralı dizi üzerinde ikili
 * arama. Veritabanı fonksiyonu (hazard_percentile_rank) ile aynı tanımı
 * kullanır; birim testleri ve tutarlılık kontrolü içindir.
 */
export function percentileFromSorted(
  sortedValues: readonly number[],
  x: number,
): PercentileInput {
  const key = Math.round(x * 1e6) / 1e6;
  const lowerBound = (target: number, strict: boolean) => {
    let lo = 0;
    let hi = sortedValues.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const v = sortedValues[mid];
      if (strict ? v < target : v <= target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const below = lowerBound(key, true);
  const notAbove = lowerBound(key, false);
  return { below, equal: notAbove - below, total: sortedValues.length };
}

export function relativeHazardScore(
  pga: number | null,
  rank: PercentileInput | null,
) {
  if (pga == null || !Number.isFinite(pga) || rank == null) return null;
  const score = percentileScore(rank);
  return { score, hazardClass: classifyScore(score) };
}
