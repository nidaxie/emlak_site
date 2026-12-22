import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { SAFE_NEIGHBORHOOD_PILOT } from '../analysis/access-presentation';

export const DEMOGRAPHIC_CATEGORIES = [
  'AGE_DISTRIBUTION',
  'GENDER_DISTRIBUTION',
  'FOREIGN_POPULATION',
  'EDUCATION_DISTRIBUTION',
  'LITERACY_RATE',
  'AVERAGE_HOUSEHOLD_SIZE',
  'HOUSEHOLD_TYPE',
  'INTERNAL_MIGRATION',
] as const;

/**
 * Aşama 2: ilçe düzeyi demografi (TÜİK MEDAS 2025). Mahalleye KOPYALANMAZ,
 * dağıtılmaz; puan, kategori, sınıf, K-Means, sıralama ve öneride KULLANILMAZ.
 */
export const DEMOGRAPHICS_LEVEL = 'DISTRICT' as const;

export type DistrictDemographicRow = {
  metricKey: string;
  dimensionKey: string;
  value: number;
  unit: string;
  periodYear: number;
  universe: string | null;
  denominatorMetric: string | null;
  validationStatus: 'VERIFIED' | 'UNEXPLAINED_DIFFERENCE' | 'NOT_VERIFIED';
  notes: string | null;
  /** Yalnız hesabına kanıtla türetilmiş bir hücre giren satırlarda dolu. */
  qualityFlag?: 'DERIVED_ZERO_FROM_VERIFIED_TOTAL' | null;
};

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Aşama 3: kaynaktaki 5 yıllık yaş gruplarının birebir toplamıyla geniş gruplar
 * (tahmin/dağıtım yok). Bir alt grup eksikse geniş grup null kalır.
 */
export const AGE_BANDS = [
  { key: '0-14', label: '0–14 yaş', parts: ['0-4', '5-9', '10-14'] },
  { key: '15-24', label: '15–24 yaş', parts: ['15-19', '20-24'] },
  {
    key: '25-44',
    label: '25–44 yaş',
    parts: ['25-29', '30-34', '35-39', '40-44'],
  },
  {
    key: '45-64',
    label: '45–64 yaş',
    parts: ['45-49', '50-54', '55-59', '60-64'],
  },
  {
    key: '65+',
    label: '65 yaş ve üzeri',
    parts: ['65-69', '70-74', '75-79', '80-84', '85-89', '90+'],
  },
] as const;

/** Arayüz sırası ve sade Türkçe adlar (TÜİK sınıflaması değişmeden). */
export const EDUCATION_LEVELS = [
  { key: 'Okuma Yazma Bilmeyen', label: 'Okuma yazma bilmeyen' },
  {
    key: 'Okuma Yazma Bilen Fakat Bir Okul Bitirmeyen',
    label: 'Okuma yazma bilen, okul bitirmeyen',
  },
  { key: 'İlkokul', label: 'İlkokul' },
  { key: 'İlköğretim', label: 'İlköğretim' },
  { key: 'Ortaokul Veya Dengi Meslek Ortaokul', label: 'Ortaokul ve dengi' },
  { key: 'Lise Ve Dengi Meslek Okulu', label: 'Lise ve dengi' },
  { key: 'Yüksekokul Veya Fakülte', label: 'Yüksekokul veya fakülte' },
  {
    key: 'Yüksek Lisans (5 Veya 6 Yıllık Fakülteler Dahil)',
    label: 'Yüksek lisans (5–6 yıllık fakülteler dahil)',
  },
  { key: 'Doktora', label: 'Doktora' },
] as const;

export function ageBands(byAge5: Array<{ key: string; value: number | null }>) {
  const total = byAge5.reduce((sum, r) => sum + (r.value ?? 0), 0);
  return AGE_BANDS.map((band) => {
    const parts = band.parts.map(
      (p) => byAge5.find((r) => r.key === p)?.value ?? null,
    );
    const value = parts.some((v) => v === null)
      ? null
      : parts.reduce<number>((sum, v) => sum + (v ?? 0), 0);
    return {
      key: band.key,
      label: band.label,
      value,
      share: value === null || !total ? null : value / total,
    };
  });
}

export function presentDistrictDemographics(
  district: { id: string; name: string },
  rows: DistrictDemographicRow[],
  source: { sourceKey: string; name: string; license: string | null } | null,
) {
  const one = (key: string) =>
    rows.find((r) => r.metricKey === key && r.dimensionKey === '');
  const series = (key: string) =>
    rows
      .filter((r) => r.metricKey === key)
      .map((r) => ({ key: r.dimensionKey, value: num(r.value) }));
  const metric = (key: string) => {
    const r = one(key);
    return r
      ? {
          value: num(r.value),
          unit: r.unit,
          denominator: r.denominatorMetric,
          validationStatus: r.validationStatus,
        }
      : null;
  };
  const edu = one('education_population_6plus');
  // Aşama 3: tek eğitim kaynağı MEDAS 2025; yalnız VERIFIED ilçede yayımlanır.
  const eduVerified = edu?.validationStatus === 'VERIFIED';
  const eduFlag = edu?.qualityFlag ?? null;
  const levels = series('education_by_level_6plus');
  const unknown = levels.find((l) => l.key === 'Bilinmeyen')?.value ?? null;
  const eduTotal = num(edu?.value);
  const known =
    eduTotal === null || unknown === null ? null : eduTotal - unknown;
  return {
    geographicLevel: DEMOGRAPHICS_LEVEL,
    levelLabel: 'İlçe düzeyi (mahalle düzeyinde yayımlanmıyor)',
    district,
    periodYear: rows[0]?.periodYear ?? null,
    source,
    informationalOnly: true,
    usedInScoring: false,
    status: rows.length ? 'AVAILABLE' : 'DATA_UNAVAILABLE',
    population: {
      total: metric('population_total'),
      male: metric('population_male'),
      female: metric('population_female'),
      maleShare: metric('population_male_share'),
      femaleShare: metric('population_female_share'),
      byAge5: series('population_by_age5'),
      maleByAge5: series('population_male_by_age5'),
      femaleByAge5: series('population_female_by_age5'),
    },
    ageBands: ageBands(series('population_by_age5')),
    education: {
      universe: edu?.universe ?? '6 ve daha yukarı yaş',
      source: 'TÜİK Ulusal Eğitim İstatistikleri (MEDAS), 2025',
      validationStatus: edu?.validationStatus ?? null,
      /** Kaynaktaki boş hücre resmî toplamdan türetildiyse kalite bayrağı. */
      qualityFlag: eduFlag,
      published: eduVerified,
      validationNote: !edu
        ? null
        : eduVerified
          ? `Oranlar, eğitim durumu bilinen 6 yaş ve üzeri nüfusa göre hesaplanır.${
              eduFlag
                ? ' Kaynakta boş bırakılan bir değer, TÜİK’in aynı yıla ait toplamından hesaplanmıştır.'
                : ''
            }`
          : 'Bu ilçenin kaynak tablosunda boş hücreler bulunduğundan eğitim bilgisi gösterilmiyor.',
      population6plus: eduVerified
        ? metric('education_population_6plus')
        : null,
      knownPopulation6plus: eduVerified ? known : null,
      unknownPopulation6plus: eduVerified ? unknown : null,
      byLevel: eduVerified
        ? levels
            .filter((l) => l.key !== 'Bilinmeyen')
            .map((l) => ({
              ...l,
              label:
                EDUCATION_LEVELS.find((e) => e.key === l.key)?.label ?? l.key,
              order: EDUCATION_LEVELS.findIndex((e) => e.key === l.key),
              share: l.value === null || !known ? null : l.value / known,
            }))
            .sort((a, b) => a.order - b.order)
        : [],
      literacyRateKnown: eduVerified
        ? metric('literacy_rate_6plus_known')
        : null,
    },
    foreignPopulation: { status: 'NOT_ACTIVATED' as const },
  };
}

@Injectable()
export class DemographicsService {
  constructor(private readonly prisma: PrismaService) {}

  async forNeighborhood(neighborhoodId: string) {
    const nb = await this.prisma.$queryRaw<
      Array<{ districtId: string; districtName: string }>
    >`SELECT d.id AS "districtId", d.name AS "districtName"
      FROM neighborhoods n JOIN districts d ON d.id = n."districtId"
      WHERE n.id = ${neighborhoodId}::uuid`;
    if (!nb.length) throw new NotFoundException('Mahalle bulunamadı.');
    const { rows, source } = await this.districtRows(nb[0].districtId);
    return {
      neighborhoodId,
      ...presentDistrictDemographics(
        { id: nb[0].districtId, name: nb[0].districtName },
        rows,
        source,
      ),
    };
  }

  /** Yönetim: pilot ilçelerin demografisi, doğrulama durumu ve kapsamı. */
  async adminOverview() {
    const districts = await this.prisma.$queryRaw<
      Array<{ id: string; name: string }>
    >`SELECT d.id, d.name FROM districts d JOIN cities c ON c.id = d."cityId"
      WHERE c.name = ${SAFE_NEIGHBORHOOD_PILOT.city}
        AND d.name = ANY(${[...SAFE_NEIGHBORHOOD_PILOT.districts]}::text[])
      ORDER BY d.name`;
    return {
      items: await Promise.all(
        districts.map(async (district) => {
          const { rows, source } = await this.districtRows(district.id);
          const count = (status: string) =>
            rows.filter((r) => r.validationStatus === status).length;
          return {
            ...presentDistrictDemographics(district, rows, source),
            quality: {
              values: rows.length,
              verified: count('VERIFIED'),
              unexplainedDifference: count('UNEXPLAINED_DIFFERENCE'),
              notVerified: count('NOT_VERIFIED'),
              derived: rows.filter((r) => r.qualityFlag).length,
              /** Doğrulanamayan veya türetilen değerlerin kayıtlı gerekçeleri. */
              notes: [
                ...new Set(
                  rows
                    .filter(
                      (r) =>
                        (r.validationStatus !== 'VERIFIED' || r.qualityFlag) &&
                        r.notes,
                    )
                    .map((r) => r.notes as string),
                ),
              ],
            },
          };
        }),
      ),
    };
  }

  private async districtRows(districtId: string) {
    const rows = await this.prisma.$queryRaw<
      Array<
        DistrictDemographicRow & {
          sourceKey: string;
          sourceName: string;
          license: string | null;
        }
      >
    >`SELECT g."metricKey", g."dimensionKey", g.value::float8 AS value, g.unit, g."periodYear",
        g.universe, g."denominatorMetric", g."validationStatus", g.notes,
        g."qualityFlag",
        s."sourceKey", s.name AS "sourceName", s.license
      FROM district_demographics g JOIN neighborhood_data_sources s ON s.id = g."sourceId"
      WHERE g."districtId" = ${districtId}::uuid AND g."geographicLevel" = 'DISTRICT'
      ORDER BY g."metricKey", g."dimensionKey"`;
    return {
      rows,
      source: rows[0]
        ? {
            sourceKey: rows[0].sourceKey,
            name: rows[0].sourceName,
            license: rows[0].license,
          }
        : null,
    };
  }

  categories() {
    return {
      total: DEMOGRAPHIC_CATEGORIES.length,
      categories: DEMOGRAPHIC_CATEGORIES,
    };
  }
}
