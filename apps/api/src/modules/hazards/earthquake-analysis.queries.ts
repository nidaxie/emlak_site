import { Prisma } from '../../generated/prisma/client';

// Deprem analizinin PostGIS sorguları. Tümü enlem/boylamı (WGS84) alır ve
// noktayı ST_MakePoint(boylam, enlem) ile kurar.

export const TDTH_SOURCE_CODE = 'AFAD_TDTH_2018';
export const MTA_FAULT_SOURCE_CODE = 'MTA_TDFH_2026';
export const HISTORY_RADII_KM = [10, 25, 50] as const;
export const HISTORY_WINDOWS_YEARS = [1, 5, 10, 30] as const;
/** Karşılaştırmalı sayımlarda kullanılan büyüklük eşiği (rapor §14). */
export const COMPARABLE_MIN_MAGNITUDE = 3.0;
export const NEAREST_FAULT_COUNT = 3;
/** Haritada en çok bu kadar deprem noktası döner. */
export const MAP_EVENT_LIMIT = 500;

export const DESIGN_LEVELS = [
  { level: 'DD-1', returnPeriodYears: 2475, exceedance: '50 yılda %2' },
  { level: 'DD-2', returnPeriodYears: 475, exceedance: '50 yılda %10' },
  { level: 'DD-3', returnPeriodYears: 72, exceedance: '50 yılda %50' },
  { level: 'DD-4', returnPeriodYears: 43, exceedance: '50 yılda %68' },
] as const;

export const TDTH_PARAMETERS = [
  { parameter: 'PGA', unit: 'g', label: 'En büyük yer ivmesi' },
  { parameter: 'PGV', unit: 'cm/s', label: 'En büyük yer hızı' },
  { parameter: 'SS', unit: 'g', label: 'Kısa periyot (0,2 s) spektral ivme' },
  { parameter: 'S1', unit: 'g', label: '1,0 s periyot spektral ivme' },
] as const;

function point(lat: number, lon: number) {
  return Prisma.sql`ST_SetSRID(ST_MakePoint(${lon}::float8, ${lat}::float8), 4326)`;
}

/** 4 parametre × 4 deprem düzeyi, çift doğrusal enterpolasyon. */
export function tdthValuesSql(lat: number, lon: number) {
  return Prisma.sql`
    SELECT v.parameter, v.rp AS "returnPeriodYears",
      hazard_tdth_value(${lon}::float8, ${lat}::float8, v.parameter::"HazardParameter", v.rp, ${TDTH_SOURCE_CODE}) AS value
    FROM (VALUES ('PGA'), ('PGV'), ('SS'), ('S1')) AS p(parameter)
    CROSS JOIN (VALUES (2475), (475), (72), (43)) AS r(rp)
    CROSS JOIN LATERAL (SELECT p.parameter, r.rp) v
  `;
}

/**
 * MTA verisinde boş alanlar '' veya '<Null>' metni olarak gelir; ikisi de
 * "değer yok" sayılır.
 */
export function mtaText(alias: string, key: string) {
  return Prisma.raw(
    `NULLIF(NULLIF(${alias}.properties->>'${key}', ''), '<Null>')`,
  );
}

/**
 * Fay kimliği: MTA FAY_NO; yoksa (boş veya '<Null>') fay adı. Aynı fayın
 * segmentleri tek fay sayılır (486 kimlik / 12.965 segment, rapor §12).
 */
export function faultKey(alias: string) {
  return Prisma.raw(
    `COALESCE(NULLIF(NULLIF(${alias}.properties->>'FAY_NO', ''), '<Null>'), 'AD:' || (${alias}.properties->>'FAY_ADI'))`,
  );
}

/**
 * En yakın N farklı fay. Segmentler fay kimliğine göre gruplanır, böylece
 * aynı fayın farklı segment geometrileri ayrı fay sayılmaz. Mesafe geography
 * (WGS84 elipsoidi) üzerinde kesin hesaplanır.
 *
 * (1) geometry GiST KNN ile `candidateLimit` aday segment; bunlardan N'inci
 *     farklı fayın jeodezik mesafesi D (gerçek N'inci mesafenin üst sınırı).
 * (2) D'yi kesin kapsayan derece kutusu (boylam genişliği enleme göre
 *     büyütülür) ile GiST && filtresi; kutudaki tüm segmentler için kesin
 *     jeodezik mesafe; fay başına en küçük mesafe.
 * Yalnız mesafesi ≤ D olan faylar döner (bu faylar için sonuç kesindir).
 * Adaylar N farklı faya yetmezse daha az satır döner; çağıran taraf
 * `candidateLimit`'i büyüterek yeniden sorar.
 */
export function nearestFaultsSql(
  lat: number,
  lon: number,
  count: number,
  candidateLimit = 64,
) {
  const p = point(lat, lon);
  return Prisma.sql`
    WITH p AS (SELECT ${p} AS g),
    knn AS (
      SELECT f.id, f.properties, f.geometry
      FROM fault_segments f, p
      WHERE f.geometry IS NOT NULL
      ORDER BY f.geometry <-> p.g
      LIMIT ${candidateLimit}
    ),
    knn_fault AS (
      SELECT ${faultKey('knn')} AS fault_key,
        min(ST_Distance(knn.geometry::geography, (SELECT g FROM p)::geography)) AS d
      FROM knn GROUP BY 1 ORDER BY d LIMIT ${count}
    ),
    radius AS (
      SELECT COALESCE(max(d), 0) AS m FROM knn_fault
    ),
    box AS (
      -- 1° enlem ≥ 110,5 km; 1° boylam ≥ 111,3·cos(φmax) km.
      SELECT
        (radius.m / 1000.0 / (111.3 * cos(radians(LEAST(89.0, abs(${lat}::float8) + radius.m / 110500.0 + 0.01))))) + 0.001 AS dlon,
        (radius.m / 110500.0) + 0.001 AS dlat
      FROM radius
    ),
    cand AS (
      SELECT f.id, f."externalId", f.properties,
        ${faultKey('f')} AS fault_key,
        ST_Distance(f.geometry::geography, p.g::geography) AS d,
        ST_ClosestPoint(f.geometry, p.g) AS cp
      FROM fault_segments f, p, box
      WHERE f.geometry && ST_MakeEnvelope(
        ${lon}::float8 - box.dlon, ${lat}::float8 - box.dlat,
        ${lon}::float8 + box.dlon, ${lat}::float8 + box.dlat, 4326)
    ),
    ranked AS (
      SELECT *, row_number() OVER (PARTITION BY fault_key ORDER BY d, id) AS rn
      FROM cand
    ),
    per_fault AS (
      SELECT ranked.fault_key, ranked.d, ranked.id, ranked."externalId", ranked.properties, ranked.cp
      FROM ranked, radius
      WHERE ranked.rn = 1 AND ranked.d <= radius.m + 0.001
      ORDER BY ranked.d, ranked.fault_key
      LIMIT ${count}
    )
    SELECT
      pf.fault_key AS "faultKey",
      pf.properties->>'FAY_ADI' AS "faultName",
      ${mtaText('pf', 'FAY_NO')} AS "faultNo",
      ${mtaText('pf', 'SEGMENT_ADI')} AS "segmentName",
      ${mtaText('pf', 'SEGMENT_NO')} AS "segmentNo",
      pf.id::text AS "segmentId",
      pf."externalId" AS "sourceSegmentId",
      ${mtaText('pf', 'AKTIVITE')} AS "activityCode",
      ${mtaText('pf', 'FAY_TIPI')} AS "faultTypeCode",
      ${mtaText('pf', 'KAYMA_TURU')} AS "slipTypeCode",
      ${mtaText('pf', 'SON_DEPREM_TARIHI')} AS "lastEarthquakeDate",
      ${mtaText('pf', 'SON_DEPREM_BUYUKLUGU')} AS "lastEarthquakeMagnitude",
      round((pf.d / 1000.0)::numeric, 3)::float8 AS "distanceKm",
      round(ST_Y(pf.cp)::numeric, 6)::float8 AS "closestLatitude",
      round(ST_X(pf.cp)::numeric, 6)::float8 AS "closestLongitude",
      (SELECT count(*)::int FROM fault_segments f2
        WHERE ${faultKey('f2')} = pf.fault_key) AS "segmentCount"
    FROM per_fault pf
    ORDER BY pf.d, pf.fault_key
  `;
}

/** En yakın N farklı fay; adaylar yetmezse aday sayısı kademeli büyütülür. */
export const FAULT_CANDIDATE_STEPS = [64, 512, 4096, 100000] as const;

/** Harita: en yakın fayların noktaya 50 km içindeki segment geometrileri. */
export function faultGeometriesSql(
  lat: number,
  lon: number,
  faultKeys: string[],
  radiusM: number,
) {
  const p = point(lat, lon);
  return Prisma.sql`
    WITH p AS (SELECT ${p} AS g)
    SELECT
      ${faultKey('f')} AS "faultKey",
      f.id::text AS "segmentId",
      f.properties->>'FAY_ADI' AS "faultName",
      ${mtaText('f', 'SEGMENT_ADI')} AS "segmentName",
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(f.geometry, 0.0002), 5) AS geometry
    FROM fault_segments f, p
    WHERE f.geometry && ST_Expand(p.g, ${radiusM / 1000 / 75}::float8)
      AND ${faultKey('f')} = ANY(${faultKeys}::text[])
      AND ST_DWithin(f.geometry::geography, p.g::geography, ${radiusM}::float8)
    ORDER BY 1, 2
  `;
}

/**
 * Tarihsel deprem istatistikleri tek sorguda (JSON). Yalnız kanonik
 * (tekilleştirilmiş) kayıtlar sayılır; yarıçaplar birikimlidir (10 ⊂ 25 ⊂ 50
 * km). Zaman pencereleri katalog bitiş tarihine (cutoff) göre ölçülür.
 */
export function historySql(lat: number, lon: number, cutoff: Date) {
  const p = point(lat, lon);
  const m = COMPARABLE_MIN_MAGNITUDE;
  return Prisma.sql`
    WITH p AS (SELECT ${p}::geography AS g),
    e AS MATERIALIZED (
      SELECT ev.id, ev.provider::text AS provider, ev."occurredAt" AS t,
        ev.magnitude::float8 AS mag, ev."depthKm"::float8 AS depth,
        COALESCE(ev."magnitudeTypeStd", ev."magnitudeType", 'UNKNOWN') AS mtype,
        ev."qualityFlags" AS flags,
        ST_Distance(ev.location, p.g) / 1000.0 AS km,
        ST_Y(ev.location::geometry) AS lat, ST_X(ev.location::geometry) AS lon
      FROM earthquake_events ev, p
      WHERE ev."isCanonical" AND ev.location IS NOT NULL
        AND ST_DWithin(ev.location, p.g, 50000)
    ),
    links AS MATERIALIZED (
      SELECT e.id,
        COALESCE(
          (SELECT max(mt."matchClass"::text) FROM earthquake_event_matches mt
            WHERE mt."afadEventId" = e.id AND mt."matchClass" IN ('CERTAIN', 'PROBABLE')),
          (SELECT max(mt."matchClass"::text) FROM earthquake_event_matches mt
            WHERE mt."usgsEventId" = e.id AND mt."matchClass" IN ('CERTAIN', 'PROBABLE'))
        ) AS merged_class
      FROM e
    ),
    ee AS (
      SELECT e.*, l.merged_class FROM e JOIN links l USING (id)
    ),
    r AS (SELECT unnest(ARRAY[10, 25, 50]) AS radius),
    w AS (SELECT unnest(ARRAY[1, 5, 10, 30]) AS years)
    SELECT json_build_object(
      'radii', (
        SELECT json_agg(json_build_object(
          'radiusKm', r.radius,
          'total', (SELECT count(*) FROM ee WHERE km <= r.radius),
          'comparableTotal', (SELECT count(*) FROM ee WHERE km <= r.radius AND mag >= ${m}),
          'nearestKm', (SELECT round(min(km)::numeric, 3) FROM ee WHERE km <= r.radius),
          'windows', (
            SELECT json_agg(json_build_object(
              'years', w.years,
              'total', (SELECT count(*) FROM ee WHERE km <= r.radius AND t > ${cutoff}::timestamp - make_interval(years => w.years)),
              'comparableTotal', (SELECT count(*) FROM ee WHERE km <= r.radius AND mag >= ${m} AND t > ${cutoff}::timestamp - make_interval(years => w.years))
            ) ORDER BY w.years) FROM w),
          'largest', (
            SELECT json_build_object('magnitude', mag, 'magnitudeType', mtype, 'occurredAt', t,
              'distanceKm', round(km::numeric, 3), 'depthKm', depth, 'provider', provider,
              'latitude', round(lat::numeric, 4), 'longitude', round(lon::numeric, 4))
            FROM ee WHERE km <= r.radius AND mag IS NOT NULL
            ORDER BY mag DESC, t DESC LIMIT 1),
          'sources', json_build_object(
            'afadOnly', (SELECT count(*) FROM ee WHERE km <= r.radius AND provider = 'AFAD' AND merged_class IS NULL),
            'usgsOnly', (SELECT count(*) FROM ee WHERE km <= r.radius AND provider = 'USGS' AND merged_class IS NULL),
            'afadAndUsgs', (SELECT count(*) FROM ee WHERE km <= r.radius AND merged_class IS NOT NULL)),
          'uncertainty', json_build_object(
            'probableMerged', (SELECT count(*) FROM ee WHERE km <= r.radius AND merged_class = 'PROBABLE'),
            'crossSourceAmbiguous', (SELECT count(*) FROM ee WHERE km <= r.radius AND 'CROSS_SOURCE_AMBIGUOUS' = ANY(flags)),
            'possibleInternalDuplicate', (SELECT count(*) FROM ee WHERE km <= r.radius AND 'POSSIBLE_INTERNAL_DUPLICATE' = ANY(flags)))
        ) ORDER BY r.radius) FROM r),
      'yearly', (
        SELECT COALESCE(json_agg(json_build_object(
          'year', y, 'r10', c10, 'r25', c25, 'r50', c50,
          'r10Comparable', m10, 'r25Comparable', m25, 'r50Comparable', m50,
          'maxMagnitude', mx) ORDER BY y), '[]'::json)
        FROM (
          SELECT extract(year FROM t)::int AS y,
            count(*) FILTER (WHERE km <= 10) AS c10,
            count(*) FILTER (WHERE km <= 25) AS c25,
            count(*) AS c50,
            count(*) FILTER (WHERE km <= 10 AND mag >= ${m}) AS m10,
            count(*) FILTER (WHERE km <= 25 AND mag >= ${m}) AS m25,
            count(*) FILTER (WHERE mag >= ${m}) AS m50,
            max(mag) AS mx
          FROM ee GROUP BY 1
        ) yy),
      'magnitudeBins', (
        SELECT COALESCE(json_agg(json_build_object('from', b, 'to', b + 0.5,
          'r10', c10, 'r25', c25, 'r50', c50) ORDER BY b), '[]'::json)
        FROM (
          SELECT floor(mag * 2) / 2 AS b,
            count(*) FILTER (WHERE km <= 10) AS c10,
            count(*) FILTER (WHERE km <= 25) AS c25,
            count(*) AS c50
          FROM ee WHERE mag IS NOT NULL GROUP BY 1
        ) mb),
      'depthBins', (
        SELECT COALESCE(json_agg(json_build_object('band', band, 'r10', c10, 'r25', c25, 'r50', c50) ORDER BY o), '[]'::json)
        FROM (
          SELECT CASE WHEN depth IS NULL THEN 'Bilinmiyor'
                      WHEN depth < 10 THEN '0-10 km' WHEN depth < 20 THEN '10-20 km'
                      WHEN depth < 30 THEN '20-30 km' WHEN depth < 50 THEN '30-50 km'
                      WHEN depth < 100 THEN '50-100 km' ELSE '100+ km' END AS band,
                 CASE WHEN depth IS NULL THEN 9 WHEN depth < 10 THEN 1 WHEN depth < 20 THEN 2
                      WHEN depth < 30 THEN 3 WHEN depth < 50 THEN 4 WHEN depth < 100 THEN 5 ELSE 6 END AS o,
            count(*) FILTER (WHERE km <= 10) AS c10,
            count(*) FILTER (WHERE km <= 25) AS c25,
            count(*) AS c50
          FROM ee GROUP BY 1, 2
        ) db),
      'magnitudeTypes', (
        SELECT COALESCE(json_agg(json_build_object('type', mtype, 'r10', c10, 'r25', c25, 'r50', c50) ORDER BY c50 DESC, mtype), '[]'::json)
        FROM (
          SELECT mtype,
            count(*) FILTER (WHERE km <= 10) AS c10,
            count(*) FILTER (WHERE km <= 25) AS c25,
            count(*) AS c50
          FROM ee GROUP BY 1
        ) mtt)
    ) AS history
  `;
}

/** Harita: 50 km içindeki karşılaştırılabilir (M ≥ eşik) depremler. */
export function mapEventsSql(
  lat: number,
  lon: number,
  radiusM: number,
  minMagnitude: number,
  limit: number,
) {
  const p = point(lat, lon);
  return Prisma.sql`
    WITH p AS (SELECT ${p}::geography AS g)
    SELECT ev.id::text AS id, ev.provider::text AS provider,
      ev."occurredAt" AS "occurredAt", ev.magnitude::float8 AS magnitude,
      COALESCE(ev."magnitudeTypeStd", ev."magnitudeType") AS "magnitudeType",
      ev."depthKm"::float8 AS "depthKm",
      round(ST_Y(ev.location::geometry)::numeric, 4)::float8 AS latitude,
      round(ST_X(ev.location::geometry)::numeric, 4)::float8 AS longitude,
      round((ST_Distance(ev.location, p.g) / 1000.0)::numeric, 3)::float8 AS "distanceKm"
    FROM earthquake_events ev, p
    WHERE ev."isCanonical" AND ev.location IS NOT NULL
      AND ST_DWithin(ev.location, p.g, ${radiusM}::float8)
      AND ev.magnitude >= ${minMagnitude}
    ORDER BY ev.magnitude DESC, ev."occurredAt" DESC
    LIMIT ${limit}
  `;
}

/** Geçmiş deprem filtrelerinde izin verilen büyüklük eşikleri (0 = tümü). */
export const HISTORY_MIN_MAGNITUDES = [0, 3, 4, 5] as const;

/**
 * Tek bir kapsam (yarıçap × dönem × büyüklük) için tarihsel istatistik ve
 * harita noktaları. Kayıtlı analizi ve skoru değiştirmez; arayüzdeki
 * filtrelerin özet, grafik ve haritayı AYNI kayıt kümesinden göstermesi
 * için tek sorguda üretilir. Yalnız kanonik (tekil) olaylar sayılır.
 * Dönem, kataloğun son olayına (cutoff) göre ölçülür; years null = tüm
 * katalog. minMagnitude 0 ise büyüklüğü bilinmeyen olaylar da sayılır.
 */
export function historyScopeSql(
  lat: number,
  lon: number,
  radiusKm: number,
  cutoff: Date,
  years: number | null,
  minMagnitude: number,
  eventLimit: number,
) {
  const p = point(lat, lon);
  const from = years
    ? Prisma.sql`AND ev."occurredAt" > ${cutoff}::timestamp - make_interval(years => ${years}::int)`
    : Prisma.empty;
  const mag =
    minMagnitude > 0
      ? Prisma.sql`AND ev.magnitude >= ${minMagnitude}::numeric`
      : Prisma.empty;
  return Prisma.sql`
    WITH p AS (SELECT ${p}::geography AS g),
    ee AS MATERIALIZED (
      SELECT ev.id, ev.provider::text AS provider, ev."occurredAt" AS t,
        ev.magnitude::float8 AS mag, ev."depthKm"::float8 AS depth,
        COALESCE(ev."magnitudeTypeStd", ev."magnitudeType", 'UNKNOWN') AS mtype,
        ST_Distance(ev.location, p.g) / 1000.0 AS km,
        ST_Y(ev.location::geometry) AS lat, ST_X(ev.location::geometry) AS lon
      FROM earthquake_events ev, p
      WHERE ev."isCanonical" AND ev.location IS NOT NULL
        AND ST_DWithin(ev.location, p.g, ${radiusKm * 1000}::float8)
        AND ev."occurredAt" <= ${cutoff}::timestamp
        ${from} ${mag}
    )
    SELECT json_build_object(
      'total', (SELECT count(*) FROM ee),
      'nearestKm', (SELECT round(min(km)::numeric, 3) FROM ee),
      'firstEventAt', (SELECT min(t) FROM ee),
      'lastEventAt', (SELECT max(t) FROM ee),
      'largest', (
        SELECT json_build_object('id', id::text, 'magnitude', mag, 'magnitudeType', mtype,
          'occurredAt', t, 'distanceKm', round(km::numeric, 3), 'depthKm', depth,
          'provider', provider, 'latitude', round(lat::numeric, 4), 'longitude', round(lon::numeric, 4))
        FROM ee WHERE mag IS NOT NULL ORDER BY mag DESC, t DESC LIMIT 1),
      'yearly', (
        SELECT COALESCE(json_agg(json_build_object('year', y, 'count', c, 'maxMagnitude', mx) ORDER BY y), '[]'::json)
        FROM (SELECT extract(year FROM t)::int AS y, count(*) AS c, max(mag) AS mx FROM ee GROUP BY 1) yy),
      'magnitudeBins', (
        SELECT COALESCE(json_agg(json_build_object('from', b, 'to', b + 0.5, 'count', c) ORDER BY b), '[]'::json)
        FROM (SELECT floor(mag * 2) / 2 AS b, count(*) AS c FROM ee WHERE mag IS NOT NULL GROUP BY 1) mb),
      'unknownMagnitude', (SELECT count(*) FROM ee WHERE mag IS NULL),
      'depthBins', (
        SELECT COALESCE(json_agg(json_build_object('band', band, 'count', c) ORDER BY o), '[]'::json)
        FROM (
          SELECT CASE WHEN depth IS NULL THEN 'Bilinmiyor'
                      WHEN depth < 10 THEN '0-10 km' WHEN depth < 20 THEN '10-20 km'
                      WHEN depth < 30 THEN '20-30 km' WHEN depth < 50 THEN '30-50 km'
                      WHEN depth < 100 THEN '50-100 km' ELSE '100+ km' END AS band,
                 CASE WHEN depth IS NULL THEN 9 WHEN depth < 10 THEN 1 WHEN depth < 20 THEN 2
                      WHEN depth < 30 THEN 3 WHEN depth < 50 THEN 4 WHEN depth < 100 THEN 5 ELSE 6 END AS o,
                 count(*) AS c
          FROM ee GROUP BY 1, 2) db),
      'magnitudeTypes', (
        SELECT COALESCE(json_agg(json_build_object('type', mtype, 'count', c) ORDER BY c DESC, mtype), '[]'::json)
        FROM (SELECT mtype, count(*) AS c FROM ee GROUP BY 1) mt),
      'providers', (
        SELECT COALESCE(json_agg(json_build_object('provider', provider, 'count', c) ORDER BY c DESC), '[]'::json)
        FROM (SELECT provider, count(*) AS c FROM ee GROUP BY 1) pv),
      'events', (
        SELECT COALESCE(json_agg(json_build_object('id', id::text, 'provider', provider,
          'occurredAt', t, 'magnitude', mag, 'magnitudeType', mtype, 'depthKm', depth,
          'latitude', round(lat::numeric, 4), 'longitude', round(lon::numeric, 4),
          'distanceKm', round(km::numeric, 3)) ORDER BY mag DESC NULLS LAST, t DESC), '[]'::json)
        FROM (SELECT * FROM ee ORDER BY mag DESC NULLS LAST, t DESC LIMIT ${eventLimit}) top)
    ) AS scope
  `;
}
