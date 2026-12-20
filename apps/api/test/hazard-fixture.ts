import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../src/database/prisma/prisma.service';

// FAZ 6 Paket 2 E2E fikstürü (yalnız emlak_test; e2e-guard.ts). Küçük, elle
// hesaplanabilir deprem verisi kurar ve yalnız kendi oluşturduğu satırları
// siler. Gerçek AFAD/MTA/USGS verisi içermez.
//
// Nokta P = (37.87 K, 32.49 D) — strict-location TEST_PIN'e yakın:
//  * TDTH DD-2 PGA düğümleri (0,1° grid, x.x5): 0.30 / 0.34 / 0.32 / 0.36.
//    Çift doğrusal: fx = 0.4, fy = 0.2 → PGA(P) = 0.32 g.
//  * Referans dağılım: 0.01, 0.02, …, 1.00 (100 örnek). 0.32'den küçük 31
//    örnek → S = 31.00 (Düşük).
//  * Faylar (doğu-batı çizgiler, P'nin kuzey/güneyinde): mesafe meridyen
//    yayıdır (WGS84, φ≈37.9°: 0.1° ≈ 11.099 km).
//      9001-A1 0.10° K (11.10 km), 9001-A2 0.15° K (aynı fay), 9002 0.20° G,
//      FAY_NO'suz "E2E C FAYI" 0.30° K, 9004 0.50° K.
//  * Depremler P'nin kuzeyinde: 5, 9.9, 10.1, 20, 40, 60 km + e1'in
//    kanonik olmayan kopyası (sayılmamalı).
export const P = { latitude: 37.87, longitude: 32.49 } as const;
export const P2 = { latitude: 37.94, longitude: 32.54 } as const; // PGA 0.354
export const NO_PGA = { latitude: 38.47, longitude: 33.47 } as const;

const KM_PER_DEG_LAT = 111.0;
const PREFIX = 'e2e-p2-';

type Db = Pick<PrismaService, '$executeRawUnsafe' | '$queryRawUnsafe'>;

export type HazardFixture = {
  createdSources: string[];
  referenceId: string;
  eventIds: Record<string, string>;
};

async function source(
  db: Db,
  code: string,
  type: string,
  created: string[],
): Promise<string> {
  const rows = await db.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id::text FROM hazard_data_sources WHERE code = $1`,
    code,
  );
  if (rows[0]) return rows[0].id;
  const id = randomUUID();
  await db.$executeRawUnsafe(
    `INSERT INTO hazard_data_sources (id, code, name, "sourceType", "datasetVersion", "updatedAt")
     VALUES ($1::uuid, $2, $3, $4::"HazardDataSourceType", 'e2e-1', now())`,
    id,
    code,
    `${PREFIX}${code}`,
    type,
  );
  created.push(id);
  return id;
}

export async function installHazardFixture(db: Db): Promise<HazardFixture> {
  await removeHazardFixture(db);
  const created: string[] = [];
  const tdth = await source(db, 'AFAD_TDTH_2018', 'AFAD_TDTH', created);
  const mta = await source(db, 'MTA_TDFH_2026', 'MTA', created);
  const usgs = await source(db, 'USGS_EARTHQUAKE_API', 'USGS', created);
  const afad = await source(db, 'AFAD_EVENT_API', 'AFAD_EVENT', created);

  // TDTH: 4 düğüm × 16 parametre/dönem (PGA 475 bilinen değerler).
  const nodes: Array<[number, number, number]> = [
    [32.45, 37.85, 0.3],
    [32.55, 37.85, 0.34],
    [32.45, 37.95, 0.32],
    [32.55, 37.95, 0.36],
  ];
  for (const [lon, lat, pga] of nodes) {
    for (const parameter of ['PGA', 'PGV', 'SS', 'S1']) {
      for (const rp of [2475, 475, 72, 43]) {
        const scale =
          rp === 2475 ? 1.6 : rp === 475 ? 1 : rp === 72 ? 0.4 : 0.3;
        const base =
          parameter === 'PGV'
            ? pga * 60
            : parameter === 'SS'
              ? pga * 2.3
              : parameter === 'S1'
                ? pga * 0.6
                : pga;
        await db.$executeRawUnsafe(
          `INSERT INTO hazard_location_values (id, "sourceId", "gridCellId", parameter, "returnPeriodYears", latitude, longitude, value, unit)
           VALUES ($1::uuid, $2::uuid, $3, $4::"HazardParameter", $5, $6, $7, $8, $9)
           ON CONFLICT ("sourceId", "gridCellId", parameter, "returnPeriodYears") DO NOTHING`,
          randomUUID(),
          tdth,
          `${lon.toFixed(2)}_${lat.toFixed(2)}`,
          parameter,
          rp,
          lat,
          lon,
          Math.round(base * scale * 1e6) / 1e6,
          parameter === 'PGV' ? 'cm/s' : 'g',
        );
      }
    }
  }

  // Referans dağılım (etkin): 0.01 … 1.00.
  await db.$executeRawUnsafe(
    `UPDATE hazard_reference_distributions SET "isActive" = false
     WHERE parameter = 'PGA' AND "returnPeriodYears" = 475 AND code LIKE $1`,
    `${PREFIX}%`,
  );
  const referenceId = randomUUID();
  await db.$executeRawUnsafe(
    `INSERT INTO hazard_reference_distributions (id, code, parameter, "returnPeriodYears", "valueSourceId",
       "boundaryDataset", "samplingMethod", projection, "gridSpacingM", interpolation, "sampleCount",
       "valuesChecksum", "isActive", metadata)
     VALUES ($1::uuid, $2, 'PGA', 475, $3::uuid, 'e2e', 'E2E_FIXTURE', 'e2e', 1000, 'e2e', 100, $4, false,
       '{"quantiles":{"p20":0.2,"p40":0.4,"p60":0.6,"p80":0.8}}'::jsonb)`,
    referenceId,
    `${PREFIX}ref-${referenceId.slice(0, 8)}`,
    tdth,
    `e2e-${referenceId}`,
  );
  await db.$executeRawUnsafe(
    `INSERT INTO hazard_reference_samples ("distributionId", "sampleNo", longitude, latitude, value)
     SELECT $1::uuid, i, 32.0, 37.0, round(i / 100.0, 6) FROM generate_series(1, 100) i`,
    referenceId,
  );
  // Gerçek bir etkin dağılım varsa (olmamalı) fikstür onu bozmaz: yalnız
  // etkin dağılım yoksa fikstür etkinleşir.
  await db.$executeRawUnsafe(
    `UPDATE hazard_reference_distributions SET "isActive" = true
     WHERE id = $1::uuid AND NOT EXISTS (
       SELECT 1 FROM hazard_reference_distributions
       WHERE parameter = 'PGA' AND "returnPeriodYears" = 475 AND "isActive")`,
    referenceId,
  );

  // Faylar.
  const line = (dLat: number) =>
    `ST_Multi(ST_MakeLine(ST_MakePoint(${P.longitude - 0.3}, ${P.latitude + dLat}), ST_MakePoint(${P.longitude + 0.3}, ${P.latitude + dLat})))`;
  const faults: Array<[string, number, Record<string, string | null>]> = [
    [
      'A1',
      0.1,
      { FAY_NO: '9001', FAY_ADI: 'E2E A FAYI', SEGMENT_ADI: 'A1 Segmenti' },
    ],
    [
      'A2',
      0.15,
      { FAY_NO: '9001', FAY_ADI: 'E2E A FAYI', SEGMENT_ADI: 'A2 Segmenti' },
    ],
    ['B', -0.2, { FAY_NO: '9002', FAY_ADI: 'E2E B FAYI', SEGMENT_ADI: '' }],
    ['C', 0.3, { FAY_NO: '', FAY_ADI: 'E2E C FAYI', SEGMENT_ADI: '' }],
    // MTA verisindeki '<Null>' metni de "numara yok" sayılmalı: C ile aynı fay.
    [
      'C2',
      0.32,
      { FAY_NO: '<Null>', FAY_ADI: 'E2E C FAYI', SEGMENT_ADI: '<Null>' },
    ],
    ['D', 0.5, { FAY_NO: '9004', FAY_ADI: 'E2E D FAYI', SEGMENT_ADI: '' }],
  ];
  for (const [key, dLat, props] of faults) {
    await db.$executeRawUnsafe(
      `INSERT INTO fault_segments (id, "sourceId", "externalId", name, "faultType", properties, geometry, "updatedAt")
       VALUES ($1::uuid, $2::uuid, $3, $4, '2', $5::jsonb, ST_SetSRID(${line(dLat)}, 4326), now())`,
      randomUUID(),
      mta,
      `${PREFIX}${key}`,
      props.FAY_ADI,
      JSON.stringify({ ...props, AKTIVITE: 'H', FAY_TIPI: '2' }),
    );
  }

  // Depremler (P'nin kuzeyinde).
  const events: Array<[string, number, number, string, string, boolean]> = [
    ['e1', 5, 4.0, '2026-06-01T00:00:00Z', 'AFAD', true],
    ['e2', 9.9, 2.5, '2025-01-01T00:00:00Z', 'AFAD', true],
    ['e3', 10.1, 3.5, '2020-01-01T00:00:00Z', 'USGS', true],
    ['e4', 20, 5.1, '2000-05-05T00:00:00Z', 'AFAD', true],
    ['e5', 40, 3.0, '1999-01-01T00:00:00Z', 'AFAD', true],
    ['e6', 60, 6.0, '2010-01-01T00:00:00Z', 'AFAD', true],
    ['e7', 5, 4.1, '2026-06-01T00:00:02Z', 'USGS', false],
  ];
  const eventIds: Record<string, string> = {};
  for (const [key, km, mag, at, provider, canonical] of events) {
    const id = randomUUID();
    eventIds[key] = id;
    await db.$executeRawUnsafe(
      `INSERT INTO earthquake_events (id, "sourceId", "externalId", provider, "occurredAt", latitude, longitude,
         "depthKm", magnitude, "magnitudeType", "magnitudeTypeStd", "isCanonical", "canonicalEventId", "updatedAt", "preprocessedAt")
       VALUES ($1::uuid, $2::uuid, $3, $4::"EarthquakeEventProvider", $5::timestamptz AT TIME ZONE 'UTC',
         $6, $7, 7.5, $8, 'ML', 'ML', $9, $10::uuid, now(), now())`,
      id,
      provider === 'AFAD' ? afad : usgs,
      `${PREFIX}${key}`,
      provider,
      at,
      Math.round((P.latitude + km / KM_PER_DEG_LAT) * 1e6) / 1e6,
      P.longitude,
      mag,
      canonical,
      canonical ? null : eventIds.e1,
    );
  }
  await db.$executeRawUnsafe(
    `INSERT INTO earthquake_event_matches ("afadEventId", "usgsEventId", "matchClass", "timeDiffSeconds",
       "distanceKm", "afadCandidateCount", "usgsCandidateCount", "methodVersion")
     VALUES ($1::uuid, $2::uuid, 'CERTAIN', 2, 0, 1, 1, 'e2e')`,
    eventIds.e1,
    eventIds.e7,
  );

  return { createdSources: created, referenceId, eventIds };
}

/** Fikstürün bıraktığı her şeyi siler (önceki yarım kalmış çalışmalar dahil). */
export async function removeHazardFixture(db: Db) {
  await db.$executeRawUnsafe(
    `DELETE FROM earthquake_events WHERE "externalId" LIKE $1 AND "isCanonical" = false`,
    `${PREFIX}%`,
  );
  await db.$executeRawUnsafe(
    `DELETE FROM earthquake_events WHERE "externalId" LIKE $1`,
    `${PREFIX}%`,
  );
  await db.$executeRawUnsafe(
    `DELETE FROM fault_segments WHERE "externalId" LIKE $1`,
    `${PREFIX}%`,
  );
  await db.$executeRawUnsafe(
    `DELETE FROM hazard_reference_distributions WHERE code LIKE $1`,
    `${PREFIX}%`,
  );
  // Yalnız fikstürün oluşturduğu kaynaklar (ad öneki) ve onların değerleri.
  await db.$executeRawUnsafe(
    `DELETE FROM hazard_location_values WHERE "sourceId" IN (
       SELECT id FROM hazard_data_sources WHERE name LIKE $1)`,
    `${PREFIX}%`,
  );
  await db.$executeRawUnsafe(
    `DELETE FROM hazard_data_sources WHERE name LIKE $1
       AND NOT EXISTS (SELECT 1 FROM earthquake_events e WHERE e."sourceId" = hazard_data_sources.id)
       AND NOT EXISTS (SELECT 1 FROM fault_segments f WHERE f."sourceId" = hazard_data_sources.id)`,
    `${PREFIX}%`,
  );
}
