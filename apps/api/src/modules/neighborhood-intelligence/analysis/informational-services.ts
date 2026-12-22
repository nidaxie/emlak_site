/**
 * Mahalle Endeksi / Aşama 2 — akaryakıt, halka açık elektrikli araç şarj
 * istasyonu ve ibadet yeri için en yakın tesis + yarıçap sayıları.
 *
 * - Aşama 3: akaryakıt ve ibadet yeri yuva-nbh-access-v2 ile puanlanır (puan
 *   service-access-scoring.ts'te üretilir; bu uç yalnız ayrıntı sunar).
 *   EV şarj puanlanmaz.
 * - Şarj verisi (EPDK) yayın/saklama koşulları doğrulanana kadar yayımlanmaz:
 *   EV_CHARGING_PUBLICATION_APPROVED=true verilmedikçe yanıt NOT_PUBLISHED döner.
 * - Yarıçaplar mevcut 500 m / 1 km / 2 km ile aynıdır (RADII_M).
 */
export const INFORMATIONAL_SERVICE_TYPES = [
  'fuel_station',
  'ev_charging_public',
  'worship_place',
] as const;
export type InformationalServiceType =
  (typeof INFORMATIONAL_SERVICE_TYPES)[number];

export const INFORMATIONAL_LABELS: Record<InformationalServiceType, string> = {
  fuel_station: 'Akaryakıt istasyonu',
  ev_charging_public: 'Halka açık şarj istasyonu',
  worship_place: 'İbadethane',
};

/** En yakın tesisin aranacağı azami kuş uçuşu mesafe. */
export const INFORMATIONAL_MAX_M = 20_000;

export function evChargingPublicationAllowed(
  env: NodeJS.ProcessEnv = process.env,
) {
  return env.EV_CHARGING_PUBLICATION_APPROVED === 'true';
}

export type InformationalRow = {
  serviceType: string;
  nearestId: string | null;
  nearestName: string | null;
  nearestLongitude: number | null;
  nearestLatitude: number | null;
  nearestDistanceM: number | null;
  nearestSource: string | null;
  nearestDetails: Record<string, unknown> | null;
  counts: Record<string, { items: number; locations: number }> | null;
};

const round1 = (v: number) => Math.round(v * 10) / 10;

export function presentInformationalServices(
  rows: InformationalRow[],
  radii: readonly number[],
  env: NodeJS.ProcessEnv = process.env,
) {
  const evAllowed = evChargingPublicationAllowed(env);
  return INFORMATIONAL_SERVICE_TYPES.map((type) => {
    const row = rows.find((r) => r.serviceType === type);
    const base = {
      serviceType: type,
      label: INFORMATIONAL_LABELS[type],
      includedInIndex: false as const,
    };
    if (type === 'ev_charging_public' && !evAllowed) {
      return {
        ...base,
        status: 'NOT_PUBLISHED' as const,
        reason:
          'EPDK şarj verisinin saklama ve yeniden yayın koşulları doğrulanmadı.',
        nearest: null,
        radiusCounts: [],
      };
    }
    const nearest =
      row?.nearestId && row.nearestDistanceM !== null
        ? {
            id: row.nearestId,
            // Adı olmayan kayıtlar için ad üretilmez.
            name: row.nearestName ? row.nearestName : null,
            latitude: row.nearestLatitude,
            longitude: row.nearestLongitude,
            distanceM: round1(row.nearestDistanceM),
            sourceKey: row.nearestSource,
            ...(type === 'ev_charging_public'
              ? { charging: pickCharging(row.nearestDetails) }
              : {}),
            qualityFlags:
              (row.nearestDetails?.qualityFlags as string[] | undefined) ?? [],
          }
        : null;
    return {
      ...base,
      status: nearest ? ('AVAILABLE' as const) : ('NONE_WITHIN_RANGE' as const),
      maxSearchM: INFORMATIONAL_MAX_M,
      nearest,
      // items: kayıt sayısı; locations: aynı koordinattaki kayıtlar tek konum.
      radiusCounts: radii.map((r) => ({
        radiusM: r,
        items: row?.counts?.[String(r)]?.items ?? 0,
        locations: row?.counts?.[String(r)]?.locations ?? 0,
      })),
    };
  });
}

function pickCharging(d: Record<string, unknown> | null) {
  if (!d) return null;
  return {
    brand: (d.brand as string | null) ?? null,
    socketCount: (d.socketCount as number | null) ?? null,
    dcSocketCount: (d.dcSocketCount as number | null) ?? null,
    acSocketCount: (d.acSocketCount as number | null) ?? null,
    maxSocketKw: (d.maxSocketKw as number | null) ?? null,
    dataDate: (d.dataDate as string | null) ?? null,
  };
}

export const INFORMATIONAL_DISCLAIMER =
  'Bilgi amaçlıdır; kuş uçuşu mesafedir, yolculuk süresi değildir. Mahalle endeksine, kategori puanlarına ve sıralamaya katılmaz.';
