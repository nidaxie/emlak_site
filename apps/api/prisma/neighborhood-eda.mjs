#!/usr/bin/env node
/**
 * FAZ 7 / Paket 1 — Güvenli Muhit keşifsel veri analizi ve doğrulama (SALT OKUR).
 *
 * Tek REPEATABLE READ transaction içinde okur, sonunda ROLLBACK yapar (geçici
 * tablolar dahil hiçbir şey kalıcı değildir). Çıktı: JSON rapor.
 *   node prisma/neighborhood-eda.mjs --out=eda.json [--grid]
 *
 * Bölümler: Türkiye geneli eksik değer/kategori dağılımı, Konya pilot kapsamı,
 * belediye (CC BY 4.0) tesis listeleriyle OSM kapsam karşılaştırması, mahalle
 * özellik tabanı dağılımı, ilan/proje mahalle eşleşmeleri, sorgu performansı,
 * 250 m ızgara maliyet tahmini ve harita görselleri için sadeleştirilmiş
 * geometriler.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

pg.types.setTypeParser(1114, (v) => v);
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
const ROOT = resolve(import.meta.dirname, '../../..');
const KBB = (f) => resolve(ROOT, 'yuvaveriler/raw/konya_acikveri', f);
const PILOT = ['Karatay', 'Meram', 'Selçuklu'];

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const q = async (sql, p = []) => (await client.query(sql, p)).rows;
const one = async (sql, p = []) => (await q(sql, p))[0];
const out = { generatedAt: new Date().toISOString() };

async function timedMs(sql, p = []) {
  const t = process.hrtime.bigint();
  await q(sql, p);
  return Number(process.hrtime.bigint() - t) / 1e6;
}

async function main() {
  await client.connect();
  await q('begin isolation level repeatable read');
  await q('set local max_parallel_workers_per_gather = 0');

  // Pilot alanı (3 ilçenin mahalle poligonları birleşimi) ve 3 km tamponu.
  await q(`create temp table pilot_nb as
    select b."neighborhoodId" id, n.name, d.name district, b.geometry geom, b.source, b."areaM2", b."qualityFlags",
      b."sourceAttributes"->>'kbbMahalleTuru' turu
    from neighborhood_boundaries b join neighborhoods n on n.id = b."neighborhoodId"
    join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
    where c.name = 'Konya' and d.name = any($1)`, [PILOT]);
  await q(`create temp table pilot_area as select ST_Union(geom) g from pilot_nb`);
  await q(`create temp table pilot_buf as select ST_Buffer(g::geography, 3000)::geometry g from pilot_area`);

  // 1) Türkiye geneli
  out.national = {
    totals: await one(`select count(*)::int pois, count(*) filter (where "isCanonical")::int canonical,
        count("neighborhoodId")::int with_neighborhood, count(address)::int with_address,
        count(*) filter (where name = '')::int unnamed, count("externalId")::int with_external_id,
        count("sourceAttributes")::int with_source_attributes, count(geometry)::int with_area_geometry
      from neighborhood_pois`),
    bySource: await q(`select s."sourceKey", s.license, count(*)::int n from neighborhood_pois p
      join neighborhood_data_sources s on s.id = p."sourceId" group by 1, 2 order by 3 desc`),
    byCategory: await q(`select p.category, m."analysisCategory", m."serviceType", count(*)::int n,
        count(*) filter (where p."isCanonical")::int canonical,
        count(p."neighborhoodId")::int with_neighborhood, count(p.address)::int with_address
      from neighborhood_pois p left join poi_category_mappings m on m.version = 'yuva-poi-map-v1' and m."rawCategory" = p.category
      group by 1, 2, 3 order by 4 desc`),
    flags: await q(`select unnest("qualityFlags") flag, count(*)::int n from neighborhood_pois group by 1 order by 2 desc`),
    boundaryFlags: await q(`select unnest("qualityFlags") flag, count(*)::int n from neighborhood_boundaries group by 1 order by 2 desc`),
    boundaries: await one(`select count(*)::int n, count(*) filter (where source = 'OpenStreetMap')::int osm,
        count(*) filter (where source <> 'OpenStreetMap')::int municipal,
        (select count(*)::int from neighborhoods) catalog_neighborhoods from neighborhood_boundaries`),
    duplicates: await q(`select status::text, "matchReason"->>'level' level, "matchReason"->>'rule' rule, count(*)::int n,
        round(avg("distanceMeters")::numeric, 1) avg_m from poi_duplicate_candidates group by 1, 2, 3 order by 1, 2, 3`),
    duplicateByCategory: await q(`select a.category, d."matchReason"->>'level' level, count(*)::int n
      from poi_duplicate_candidates d join neighborhood_pois a on a.id = d."poiAId" group by 1, 2 order by 1, 2`),
    demographics: (await one(`select count(*)::int n from neighborhood_demographics`)).n,
    analyses: (await one(`select count(*)::int n from neighborhood_analyses`)).n,
  };

  // 2) Pilot kapsamı
  out.pilot = {
    neighborhoods: await q(`select district, count(*)::int n, count(*) filter (where source = 'OpenStreetMap')::int osm,
        count(*) filter (where source <> 'OpenStreetMap')::int municipal,
        count(*) filter (where turu = 'KIRSAL MAHALLE')::int rural,
        round((sum("areaM2") / 1e6)::numeric, 1) area_km2 from pilot_nb group by 1 order by 1`),
    catalog: await q(`select d.name district, count(*)::int n from neighborhoods n join districts d on d.id = n."districtId"
      join cities c on c.id = d."cityId" where c.name = 'Konya' and d.name = any($1) group by 1 order by 1`, [PILOT]),
    boundaryList: await q(`select district, name, source, round(("areaM2" / 1e6)::numeric, 3) km2, turu, "qualityFlags" flags
      from pilot_nb order by district, name`),
    areaStats: await q(`select coalesce(turu, '?') turu, count(*)::int n,
        round((percentile_cont(0.5) within group (order by "areaM2") / 1e6)::numeric, 2) median_km2,
        round((min("areaM2") / 1e6)::numeric, 3) min_km2, round((max("areaM2") / 1e6)::numeric, 1) max_km2
      from pilot_nb group by 1`),
    overlaps: await q(`select a.name a, b.name b, round((ST_Area(ST_Intersection(a.geom, b.geom)::geography))::numeric) m2
      from pilot_nb a join pilot_nb b on a.id < b.id and ST_Intersects(a.geom, b.geom)
      where ST_Relate(a.geom, b.geom, '2********') order by 3 desc limit 20`),
    coverageVsDistricts: await q(`select a.name district,
        round((ST_Area(ST_Intersection(a.geom, (select g from pilot_area))::geography) / ST_Area(a.geom::geography))::numeric, 4) covered_share
      from admin_boundaries a where a.level = 'ADM2' and a."isActive" and a.name = any($1)
        and a."cityId" = (select id from cities where name = 'Konya')`, [PILOT]),
    poisByCategory: await q(`select coalesce(m."analysisCategory", '?') ac, p.category,
        count(*) filter (where ST_Covers((select g from pilot_area), p.location::geometry))::int inside,
        count(*) filter (where ST_Covers((select g from pilot_area), p.location::geometry) and p."isCanonical")::int inside_canonical,
        count(*) filter (where not ST_Covers((select g from pilot_area), p.location::geometry))::int buffer_only
      from neighborhood_pois p left join poi_category_mappings m on m.version = 'yuva-poi-map-v1' and m."rawCategory" = p.category
      where ST_Covers((select g from pilot_buf), p.location::geometry) group by 1, 2 order by 1, 3 desc`),
    poisByDistrict: await q(`select nb.district, s."analysisCategory", count(*)::int n
      from neighborhood_service_points s join pilot_nb nb on ST_Covers(nb.geom, s.location::geometry)
      where s."includeInIndex" group by 1, 2 order by 1, 2`),
    missingValues: await one(`select count(*)::int n, count(*) filter (where name = '')::int unnamed,
        count(*) filter (where address is null)::int no_address, count(*) filter (where "neighborhoodId" is null)::int no_neighborhood,
        count(*) filter (where "sourceAttributes" is null)::int no_tags, count(*) filter (where geometry is null)::int no_area_geometry
      from neighborhood_pois p where ST_Covers((select g from pilot_area), p.location::geometry)`),
    flags: await q(`select unnest(p."qualityFlags") flag, count(*)::int n from neighborhood_pois p
      where ST_Covers((select g from pilot_area), p.location::geometry) group by 1 order by 2 desc`),
    duplicates: await q(`select d.status::text, d."matchReason"->>'level' level, count(*)::int n
      from poi_duplicate_candidates d join neighborhood_pois a on a.id = d."poiAId"
      where ST_Covers((select g from pilot_area), a.location::geometry) group by 1, 2 order by 1, 2`),
    duplicateSamples: await q(`select d."matchReason"->>'level' level, d."matchReason"->>'rule' rule, a.category,
        a.name a_name, b.name b_name, a."externalId" a_id, b."externalId" b_id, d."distanceMeters"::float8 m
      from poi_duplicate_candidates d join neighborhood_pois a on a.id = d."poiAId" join neighborhood_pois b on b.id = d."poiBId"
      where ST_Covers((select g from pilot_area), a.location::geometry)
      order by d."matchReason"->>'level', md5(d.id::text) limit 45`),
    emergencyTaggedHospitals: await one(`select count(*)::int hospitals,
        count(*) filter (where "sourceAttributes"->'osmTags'->>'emergency' = 'yes')::int emergency_yes
      from neighborhood_pois p where category = 'hospital' and "isCanonical" and ST_Covers((select g from pilot_area), p.location::geometry)`),
  };

  // 3) Belediye tesis listeleriyle OSM kapsam (recall) karşılaştırması
  await q(`create temp table kbb_fac (kind text, name text, g geometry)`);
  const loadGeo = async (file, kind, nameKey) => {
    const gj = JSON.parse(readFileSync(KBB(file), 'utf8'));
    for (const f of gj.features)
      await q(`insert into kbb_fac values ($1, $2, ST_SetSRID(ST_Force2D(ST_PointOnSurface(ST_GeomFromGeoJSON($3))), 4326))`,
        [kind, f.properties[nameKey] ?? null, JSON.stringify(f.geometry)]);
  };
  await loadGeo('eczaneler.geojson', 'pharmacy', 'ADI');
  await loadGeo('hastaneler.geojson', 'hospital', 'POI_ADI');
  await loadGeo('okullar.geojson', 'school', 'NITELIK_AD');
  await loadGeo('itfaiyenoktalari.geojson', 'fire_station', 'NITELIK_AD');
  await loadGeo('acil-saglik-2024.geojson', 'ambulance_station', 'POI_ADI');
  await loadGeo('parklar.geojson', 'park', 'POI_ADI');
  const csvPts = (file, latK, lonK, nameK, kind) => {
    const lines = readFileSync(KBB(file), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    const head = lines.shift().split(',');
    return lines.map((l) => {
      const v = l.split(',');
      const r = Object.fromEntries(head.map((h, i) => [h, v[i]]));
      return [kind, r[nameK], Number(r[lonK]), Number(r[latK])];
    });
  };
  for (const r of [
    ...csvPts('kutuphaneler.csv', 'lat', 'lng', 'title_tr', 'library'),
    ...csvPts('pazar_yerleri_konum.csv', 'Lat', 'Lon', 'Title', 'marketplace'),
  ])
    if (Number.isFinite(r[2]) && Number.isFinite(r[3]))
      await q(`insert into kbb_fac values ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`, r);
  const osmKinds = {
    pharmacy: ['pharmacy'], hospital: ['hospital'], school: ['school', 'kindergarten'], fire_station: ['fire_station'],
    ambulance_station: ['ambulance_station', 'hospital'], park: ['park', 'garden', 'playground', 'recreation_ground', 'village_green'],
    library: ['library'], marketplace: ['marketplace'],
  };
  out.kbbCoverage = [];
  for (const [kind, cats] of Object.entries(osmKinds)) {
    for (const r of [100, 250])
      out.kbbCoverage.push(await one(`select $1::text kind, $3::int radius_m, count(*)::int kbb_in_pilot,
          count(*) filter (where exists (select 1 from neighborhood_pois p where p.category = any($2) and p."isCanonical"
            and ST_DWithin(p.location, k.g::geography, $3)))::int matched_osm,
          (select count(*)::int from neighborhood_pois p where p.category = any($2) and p."isCanonical"
            and ST_Covers((select g from pilot_area), p.location::geometry)) osm_in_pilot
        from kbb_fac k where k.kind = $1 and ST_Covers((select g from pilot_area), k.g)`, [kind, cats, r]));
  }

  // 4) Mahalle özellik tabanı (pilot)
  out.featureBase = {
    perCategory: await q(`select f."analysisCategory", count(*)::int neighborhoods,
        count(*) filter (where f."poiCount" = 0)::int zero, round(avg(f."poiCount")::numeric, 1) mean,
        percentile_cont(0.5) within group (order by f."poiCount")::float8 median, max(f."poiCount")::int max,
        round((percentile_cont(0.5) within group (order by f."poiCount" / nullif(f."areaM2" / 1e6, 0)))::numeric, 2) median_per_km2
      from neighborhood_feature_base f join pilot_nb nb on nb.id = f."neighborhoodId" group by 1 order by 1`),
    population: await one(`select count(*) filter (where f.population is not null)::int with_population, count(*)::int n
      from neighborhood_feature_base f join pilot_nb nb on nb.id = f."neighborhoodId"`),
    byNeighborhood: await q(`select nb.district, nb.name, nb.turu, round((nb."areaM2" / 1e6)::numeric, 3) km2,
        jsonb_object_agg(f."analysisCategory", f."poiCount") counts,
        jsonb_object_agg(f."analysisCategory", f."serviceTypeCount") service_types
      from neighborhood_feature_base f join pilot_nb nb on nb.id = f."neighborhoodId"
      group by 1, 2, 3, 4 order by 1, 2`),
  };

  // 5) İlan/proje mahalle eşleşmesi (FAZ 6 Paket 2'deki 24 analiz yeniden)
  out.subjects = await q(`
    with s as (
      select la.id, case when la."propertyId" is not null then 'ilan' else 'proje' end kind,
        coalesce(p.title, pr.name) title, coalesce(p."neighborhoodId", pr."neighborhoodId") nid,
        coalesce(p."locationSource"::text, pr."locationSource"::text) src,
        coalesce(p.latitude, pr.latitude)::float8 lat, coalesce(p.longitude, pr.longitude)::float8 lon,
        la.result->'neighborhood'->>'agreement' stored_agreement,
        coalesce(u.email, u2.email, u3.email) like '%@example.com' demo_account
      from location_analyses la left join properties p on p.id = la."propertyId" left join projects pr on pr.id = la."projectId"
      left join users u on u.id = p."ownerUserId"
      left join agent_profiles ap on ap.id = p."agentProfileId" left join users u2 on u2.id = ap."userId"
      left join developer_profiles dp on dp.id = coalesce(p."developerProfileId", pr."developerProfileId") left join users u3 on u3.id = dp."userId"
    )
    select s.kind, s.title, ci.name city, d.name district, n.name catalog_neighborhood, s.src, s.demo_account, s.stored_agreement,
      sp.name spatial_neighborhood, sp.district spatial_district, sp.source spatial_source,
      (select round(ST_Distance(b.geometry::geography, ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326)::geography)::numeric)
         from neighborhood_boundaries b where b."neighborhoodId" = s.nid)::float8 dist_to_catalog_m,
      (select b.source from neighborhood_boundaries b where b."neighborhoodId" = s.nid) catalog_boundary_source,
      (select count(*)::int from properties p3 where p3.latitude = s.lat and p3.longitude = s.lon) same_point_properties
    from s left join neighborhoods n on n.id = s.nid left join districts d on d.id = n."districtId" left join cities ci on ci.id = d."cityId"
    left join lateral (select n2.name, d2.name district, b.source from neighborhood_boundaries b
      join neighborhoods n2 on n2.id = b."neighborhoodId" join districts d2 on d2.id = n2."districtId"
      where ST_Covers(b.geometry, ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326)) order by ST_Area(b.geometry) limit 1) sp on true
    order by ci.name, d.name, n.name`);
  out.subjectsAll = await one(`select
      (select count(*)::int from properties where latitude is not null) properties_with_point,
      (select count(*)::int from projects where latitude is not null) projects_with_point,
      (select count(*)::int from properties p where p.latitude is not null and exists (select 1 from neighborhood_boundaries b
        where b."neighborhoodId" = p."neighborhoodId" and ST_Covers(b.geometry, ST_SetSRID(ST_MakePoint(p.longitude::float8, p.latitude::float8), 4326)))) properties_match`);

  // 6) Sorgu performansı ve indeks kullanımı
  const pts = [
    ['Konya Selçuklu Akademi', 32.51088, 38.00412],
    ['Konya Meram Köyceğiz', 32.42206, 37.85452],
    ['Konya Karatay Aziziye', 32.50418, 37.87112],
    ['Konya Meram Harmancık (kırsal)', 32.39978, 37.86014],
  ];
  out.performance = { accessProfile: [] };
  for (const [label, lon, lat] of pts) {
    await q(`select * from poi_access_profile($1, $2)`, [lon, lat]); // ısınma
    const ms = await timedMs(`select * from poi_access_profile($1, $2)`, [lon, lat]);
    const rows = await q(`select * from poi_access_profile($1, $2)`, [lon, lat]);
    out.performance.accessProfile.push({ label, ms: Math.round(ms * 10) / 10, rows });
  }
  const plan = await q(`explain (analyze, costs off, timing off, summary on)
    select s.id from neighborhood_service_points s
    where s."analysisCategory" = 'HEALTH_EMERGENCY'
      and ST_DWithin(s.location, ST_SetSRID(ST_MakePoint(32.51088, 38.00412), 4326)::geography, 10000)
    order by s.location <-> ST_SetSRID(ST_MakePoint(32.51088, 38.00412), 4326)::geography limit 1`);
  out.performance.nearestPlan = plan.map((r) => r['QUERY PLAN']);
  const plan2 = await q(`explain (analyze, costs off, timing off, summary on)
    select count(*) from neighborhood_service_points s, pilot_nb nb
    where nb.name = 'Akademi' and ST_Covers(nb.geom, s.location::geometry)`);
  out.performance.containsPlan = plan2.map((r) => r['QUERY PLAN']);
  out.performance.featureBasePilotMs = Math.round(await timedMs(`select f.* from neighborhood_feature_base f join pilot_nb nb on nb.id = f."neighborhoodId"`));

  // 7) 250 m temsili ızgara: hücre sayısı ve örnek maliyet (LAEA eşit alan).
  if (args.grid) {
    await q(`create temp table grid as
      select row_number() over () i, ST_Transform(ST_Centroid(c.geom), 4326) g
      from ST_SquareGrid(250, (select ST_Transform(g, 3035) from pilot_area)) c
      where ST_Covers((select ST_Transform(g, 3035) from pilot_area), ST_Centroid(c.geom))`);
    const n = (await one(`select count(*)::int n from grid`)).n;
    const perNb = await q(`select nb.turu, count(g.i)::int cells from pilot_nb nb left join grid g on ST_Covers(nb.geom, g.g)
      group by 1`);
    const sample = 300;
    const ms = await timedMs(`select (select count(*) from poi_access_profile(ST_X(g.g), ST_Y(g.g), array[500, 1000]))
      from (select g from grid order by md5(i::text) limit ${sample}) g`);
    const urban = await one(`select count(*)::int n from grid g join pilot_nb nb on ST_Covers(nb.geom, g.g)
      where nb.turu = 'MAHALLE'`);
    out.grid250 = {
      cells: n, urbanCells: urban.n, byType: perNb, sampleCells: sample, sampleMs: Math.round(ms),
      msPerCell: Math.round((ms / sample) * 10) / 10,
      estimatedSecondsAllCells: Math.round(((ms / sample) * n) / 1000),
      estimatedSecondsUrbanCells: Math.round(((ms / sample) * urban.n) / 1000),
    };
  }

  // 8) Harita geometrileri (sadeleştirilmiş, yalnız görselleştirme için)
  out.maps = {
    neighborhoods: await q(`select name, district, source, turu, ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.0005), 5)::json geom from pilot_nb`),
    districts: await q(`select name, ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.001), 5)::json geom from admin_boundaries
      where level = 'ADM2' and "isActive" and name = any($1) and "cityId" = (select id from cities where name = 'Konya')`, [PILOT]),
    points: await q(`select s."analysisCategory" ac, round(ST_X(s.location::geometry)::numeric, 5)::float8 x,
        round(ST_Y(s.location::geometry)::numeric, 5)::float8 y
      from neighborhood_service_points s where s."includeInIndex" and ST_Covers((select g from pilot_area), s.location::geometry)`),
  };

  await q('rollback');
  await client.end();
  writeFileSync(args.out, JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ ok: true, out: args.out, bytes: JSON.stringify(out).length }));
}

main().catch(async (e) => {
  console.error(e);
  await client.query('rollback').catch(() => {});
  await client.end().catch(() => {});
  process.exit(1);
});
