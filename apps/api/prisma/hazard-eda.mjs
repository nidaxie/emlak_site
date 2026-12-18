#!/usr/bin/env node
/**
 * FAZ 6 / Paket 1 — Deprem verisi keşifsel veri analizi (EDA).
 *
 * Yalnız OKUR. DATABASE_URL'deki veritabanında AFAD/USGS deprem olayları,
 * MTA fay geometrileri ve AFAD TDTH parametreleri için tanımlayıcı
 * istatistikleri hesaplar ve JSON olarak yazar. Ön işleme sütunları
 * (migration 20261218120000) varsa onların özetini de ekler.
 *
 *   node prisma/hazard-eda.mjs --out=../../yuvaveriler/reports/eda-before.json
 */
import { writeFileSync } from 'node:fs';
import pg from 'pg';

// Saat dilimsiz timestamp değerleri metin olarak okunur (Node yerel saati araya girmez).
pg.types.setTypeParser(1114, (v) => v);

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL gerekli');
  process.exit(2);
}
const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('schema');
const client = new pg.Client({ connectionString: url.toString() });

const q = async (sql, params = []) => (await client.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const num = (o) =>
  Object.fromEntries(
    Object.entries(o).map(([k, v]) => [
      k,
      typeof v === 'string' && v !== '' && !isNaN(Number(v)) ? Number(v) : v,
    ]),
  );

async function hasColumn(table, column) {
  const r = await one(
    `select count(*)::int c from information_schema.columns where table_name=$1 and column_name=$2`,
    [table, column],
  );
  return r.c > 0;
}

async function earthquakeProfile(provider, canonicalOnly) {
  const where = `provider = '${provider}'${canonicalOnly ? ' and "isCanonical"' : ''}`;
  const base = num(
    await one(`
    select count(*) total,
      count(distinct "externalId") distinct_external_ids,
      count(*) filter (where "occurredAt" is null) missing_occurred_at,
      count(*) filter (where latitude is null or longitude is null) missing_coordinates,
      count(*) filter (where location is null) missing_location,
      count(*) filter (where magnitude is null) missing_magnitude,
      count(*) filter (where "magnitudeType" is null or "magnitudeType" = '') missing_magnitude_type,
      count(*) filter (where "depthKm" is null) missing_depth,
      count(*) filter (where "locationText" is null or "locationText" = '') missing_location_text,
      count(*) filter (where "eventType" is null or "eventType" = '') missing_event_type,
      count(*) filter (where latitude not between -90 and 90 or longitude not between -180 and 180) invalid_coordinates,
      count(*) filter (where latitude = 0 and longitude = 0) zero_island,
      min("occurredAt") first_event, max("occurredAt") last_event,
      min(magnitude) mag_min, max(magnitude) mag_max, round(avg(magnitude),3) mag_mean,
      percentile_cont(0.5) within group (order by magnitude) mag_median,
      round(stddev(magnitude),3) mag_std,
      min("depthKm") depth_min, max("depthKm") depth_max, round(avg("depthKm"),3) depth_mean,
      percentile_cont(0.5) within group (order by "depthKm") depth_median,
      percentile_cont(array[0.25,0.75]) within group (order by "depthKm") depth_iqr,
      percentile_cont(array[0.25,0.75]) within group (order by magnitude) mag_iqr,
      min(latitude) lat_min, max(latitude) lat_max, min(longitude) lon_min, max(longitude) lon_max,
      round(avg(latitude),4) lat_mean, round(avg(longitude),4) lon_mean,
      count(*) filter (where magnitude = 0) magnitude_zero,
      count(*) filter (where "depthKm" = 0) depth_zero,
      count(*) filter (where "depthKm" > 70) depth_over_70,
      count(*) filter (where "depthKm" > 300) depth_over_300,
      count(*) filter (where latitude = trunc(latitude) and longitude = trunc(longitude)) coord_integer_degrees,
      count(*) filter (where latitude*10 = trunc(latitude*10) and longitude*10 = trunc(longitude*10)) coord_one_decimal_or_less,
      count(*) filter (where "locationText" ~ '\\?' ) location_text_question_mark,
      count(*) filter (where "locationText" like '%' || chr(65533) || '%') location_text_replacement_char
    from earthquake_events where ${where}`),
  );
  const dupExact = await one(`
    select count(*)::int groups, coalesce(sum(c),0)::int rows from (
      select count(*) c from earthquake_events where ${where}
      group by "occurredAt", latitude, longitude, magnitude, "depthKm" having count(*) > 1) x`);
  const byYear = await q(`
    select extract(year from "occurredAt")::int as year, count(*)::int n,
      count(*) filter (where magnitude >= 3)::int n_m3, count(*) filter (where magnitude >= 4)::int n_m4,
      min(magnitude)::float8 min_mag
    from earthquake_events where ${where} group by 1 order by 1`);
  const magHist = await q(`
    select (floor(magnitude*2)/2)::float8 bin, count(*)::int n
    from earthquake_events where ${where} and magnitude is not null group by 1 order by 1`);
  const depthHist = await q(`
    select b bin, count(*)::int n from (
      select case when "depthKm" is null then 'yok'
        when "depthKm" < 5 then '0-5' when "depthKm" < 10 then '5-10' when "depthKm" < 15 then '10-15'
        when "depthKm" < 20 then '15-20' when "depthKm" < 30 then '20-30' when "depthKm" < 50 then '30-50'
        when "depthKm" < 70 then '50-70' when "depthKm" < 150 then '70-150' else '150+' end b
      from earthquake_events where ${where}) x group by 1`);
  const topDepths = await q(`
    select "depthKm"::float8 depth, count(*)::int n from earthquake_events where ${where}
    group by 1 order by 2 desc limit 8`);
  const magTypes = await q(`
    select coalesce("magnitudeType",'(yok)') type, count(*)::int n from earthquake_events where ${where}
    group by 1 order by 2 desc`);
  const geoCells = await q(`
    select floor(longitude)::int lon, floor(latitude)::int lat, count(*)::int n
    from earthquake_events where ${where} group by 1,2`);
  const tr = await one(`
    select count(*) filter (where ST_Intersects(e.location::geometry, b.geometry))::int inside_turkey,
           count(*) filter (where not ST_Intersects(e.location::geometry, b.geometry))::int outside_turkey
    from earthquake_events e cross join (select geometry from hazard_country_boundaries limit 1) b
    where ${where.replaceAll('provider', 'e.provider').replace('"isCanonical"', 'e."isCanonical"')}`);
  // IQR tabanlı aykırı değer sayımı (yalnız raporlama; silme yapılmaz)
  const [q1d, q3d] = base.depth_iqr ?? [null, null];
  const [q1m, q3m] = base.mag_iqr ?? [null, null];
  const iqr = await one(
    `select count(*) filter (where "depthKm" > $1)::int depth_upper,
            count(*) filter (where magnitude > $2)::int mag_upper,
            count(*) filter (where magnitude < $3)::int mag_lower
     from earthquake_events where ${where}`,
    [q3d + 1.5 * (q3d - q1d), q3m + 1.5 * (q3m - q1m), q1m - 1.5 * (q3m - q1m)],
  );
  return {
    ...base,
    exact_duplicate_groups: dupExact.groups,
    exact_duplicate_rows: dupExact.rows,
    iqr_outliers: {
      depth_upper_fence: q3d + 1.5 * (q3d - q1d),
      mag_upper_fence: q3m + 1.5 * (q3m - q1m),
      mag_lower_fence: q1m - 1.5 * (q3m - q1m),
      ...iqr,
    },
    inside_turkey: tr.inside_turkey,
    outside_turkey: tr.outside_turkey,
    byYear,
    magHist,
    depthHist,
    topDepths,
    magTypes,
    geoCells,
  };
}

async function faultProfile() {
  const base = num(
    await one(`
    select count(*) total, count(distinct "externalId") distinct_external_ids,
      count(*) filter (where geometry is null) null_geometry,
      count(*) filter (where ST_IsEmpty(geometry)) empty_geometry,
      count(*) filter (where not ST_IsValid(geometry)) invalid_geometry,
      count(*) filter (where ST_SRID(geometry) <> 4326) non_4326,
      count(distinct ST_GeometryType(geometry)) geometry_types,
      count(*) filter (where name is not null and name <> '') named,
      count(distinct name) distinct_names,
      count(distinct "faultType") distinct_fault_types,
      round((sum(ST_Length(geometry::geography))/1000.0)::numeric,1) total_length_km,
      round(min(ST_Length(geometry::geography))::numeric,2) min_length_m,
      round((max(ST_Length(geometry::geography))/1000.0)::numeric,3) max_length_km,
      round((percentile_cont(0.5) within group (order by ST_Length(geometry::geography)))::numeric,1) median_length_m,
      count(*) filter (where ST_Length(geometry::geography) < 10) shorter_than_10m,
      min(ST_XMin(geometry)) xmin, max(ST_XMax(geometry)) xmax, min(ST_YMin(geometry)) ymin, max(ST_YMax(geometry)) ymax,
      sum(ST_NPoints(geometry)) total_vertices,
      count(*) filter (where "lengthKm" is not null) with_length_attr
    from fault_segments`),
  );
  const dupGeom = await one(`
    select count(*)::int groups, coalesce(sum(c),0)::int rows from (
      select count(*) c from fault_segments group by md5(ST_AsBinary(ST_Normalize(geometry))) having count(*)>1) x`);
  const types = await q(
    `select ST_GeometryType(geometry) t, count(*)::int n from fault_segments group by 1`,
  );
  const topNames = await q(
    `select coalesce(name,'(adsız)') name, count(*)::int n from fault_segments group by 1 order by 2 desc limit 10`,
  );
  const faultTypes = await q(
    `select coalesce("faultType",'(yok)') t, count(*)::int n from fault_segments group by 1 order by 2 desc limit 12`,
  );
  const propKeys = await q(
    `select k, count(*)::int n from fault_segments, jsonb_object_keys(coalesce(properties,'{}'::jsonb)) k group by 1 order by 2 desc limit 20`,
  );
  const tr = await one(`
    select count(*) filter (where ST_Intersects(f.geometry, b.geometry))::int intersects_turkey,
           count(*) filter (where not ST_Intersects(f.geometry, b.geometry))::int outside_turkey
    from fault_segments f cross join (select geometry from hazard_country_boundaries limit 1) b`);
  return {
    ...base,
    duplicate_geometry_groups: dupGeom.groups,
    duplicate_geometry_rows: dupGeom.rows,
    types,
    topNames,
    faultTypes,
    propKeys,
    ...tr,
  };
}

async function main() {
  await client.connect();
  const db = (await one('select current_database() db')).db;
  const preprocessed = await hasColumn('earthquake_events', 'isCanonical');
  const out = {
    database: db,
    generatedAt: new Date().toISOString(),
    preprocessedColumns: preprocessed,
  };
  out.sources = await q(
    `select code, name, "sourceType"::text, "datasetVersion", "retrievedAt" from hazard_data_sources order by code`,
  );
  out.afad = await earthquakeProfile('AFAD', false);
  out.usgs = await earthquakeProfile('USGS', false);
  out.faults = await faultProfile();
  out.hazardValues = await q(`
    select s.code, h.parameter::text, h."returnPeriodYears", h.unit, count(*)::int n,
      min(h.value)::float8 min, max(h.value)::float8 max, avg(h.value)::float8 mean
    from hazard_location_values h join hazard_data_sources s on s.id = h."sourceId"
    group by 1,2,3,4 order by 1,2,3 desc`);
  if (preprocessed) {
    out.canonical = await q(`
      select provider::text, count(*)::int total, count(*) filter (where "isCanonical")::int canonical,
        count(*) filter (where not "isCanonical")::int linked_duplicate,
        count(*) filter (where "preprocessingVersion" is not null)::int preprocessed
      from earthquake_events group by 1 order by 1`);
    out.flags = await q(`
      select provider::text, f flag, count(*)::int n from earthquake_events, unnest("qualityFlags") f
      group by 1,2 order by 1,3 desc`);
    out.timeStandardization = await q(`
      select provider::text, coalesce("timeStandardization",'(yok)') method, count(*)::int n,
        count(*) filter (where "occurredAtOriginal" is not null and "occurredAtOriginal" <> "occurredAt")::int changed
      from earthquake_events group by 1,2 order by 1,2`);
    out.magnitudeFamilies = await q(`
      select provider::text, coalesce("magnitudeFamily",'(yok)') family, coalesce("magnitudeTypeStd",'(yok)') type_std, count(*)::int n
      from earthquake_events group by 1,2,3 order by 1,4 desc`);
    out.matches = await q(`
      select "matchClass"::text cls, count(*)::int n,
        round(avg(abs("timeDiffSeconds"))::numeric,2)::float8 mean_abs_dt,
        round(avg("distanceKm")::numeric,2)::float8 mean_km,
        round(avg(abs("magnitudeDiff"))::numeric,3)::float8 mean_abs_dmag
      from earthquake_event_matches group by 1 order by 1`);
    out.canonicalAll = await earthquakeProfileCanonical();
  }
  writeFileSync(args.out ?? 'eda.json', JSON.stringify(out, null, 1));
  console.log(
    JSON.stringify({
      database: db,
      out: args.out,
      afad: out.afad.total,
      usgs: out.usgs.total,
      faults: out.faults.total,
      hazardValues: out.hazardValues.length,
    }),
  );
  await client.end();
}

async function earthquakeProfileCanonical() {
  const byYear = await q(`
    select extract(year from "occurredAt")::int as year, count(*)::int n,
      count(*) filter (where provider='AFAD')::int afad, count(*) filter (where provider='USGS')::int usgs
    from earthquake_events where "isCanonical" group by 1 order by 1`);
  const total = await one(
    `select count(*)::int n from earthquake_events where "isCanonical"`,
  );
  return { total: total.n, byYear };
}

main().catch(async (e) => {
  console.error('EDA hatası:', e.message);
  try {
    await client.end();
  } catch {}
  process.exit(1);
});
