#!/usr/bin/env node
/**
 * Mahalle Endeksi / Aşama 2 — kontrollü veri aktarımı (tekrar çalıştırılabilir).
 * Her adım TEK işlemde çalışır; hata olursa hiçbir satır değişmez.
 * Varsayılan DRY-RUN (yalnız denetim + rapor, ROLLBACK). Yazmak için:
 *   node --env-file=.env apps/api/prisma/import-mahalle-endeksi-a2.mjs --step=<adım> --apply --confirm-target=emlak
 *
 * Adımlar:
 *   archive       Senaryo A arşivi: pilot sınırları, örnekleme girdisi ve analizler
 *                 (yalnız ilk kez; mevcut arşiv satırı değişmez).
 *   boundaries    204 pilot mahalle sınırı → KBB 2024 (mahalle kimliği korunur).
 *   services      Akaryakıt (647) ve ibadet yeri (3.266) kanonik kayıtları + eşleme
 *                 sürümü yuva-poi-map-v2 (yeni türler endeks dışı, bilgi amaçlı).
 *   demographics  31 ilçe, TÜİK 2025, ilçe düzeyi (mahalleye kopyalanmaz).
 * EPDK şarj verisi bu betikle YÜKLENMEZ: yayın/saklama izni doğrulanmadı
 * (bkz. src/modules/neighborhood-intelligence/ev-charging/).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : true];
}));
const ROOT = resolve(import.meta.dirname, '../../..');
const Y = resolve(ROOT, 'yuvaveriler');
const A1 = resolve(Y, 'processed/mahalle-endeksi-a1');
const REP = resolve(Y, 'reports/mahalle-endeksi-a2');
mkdirSync(REP, { recursive: true });
const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('schema');
const target = url.pathname.slice(1);
if (args.apply && args['confirm-target'] !== target) throw new Error(`Yazma için --confirm-target=${target} gerekli.`);
const db = new pg.Client({ connectionString: url.toString() });
const q = async (s, p = []) => (await db.query(s, p)).rows;
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

export const BOUNDARY_VERSION = 'kbb-mahalleler-2024';
export const PRE_BOUNDARY_VERSION = 'mixed-osm-kbb-pre-a2';
export const PRE_SAMPLING_VERSION = 'settlement-250-mixed-boundaries-pre-a2';
export const SCENARIO_A_LABEL = 'scenario-a-pre-a2';
export const MAPPING_V2 = 'yuva-poi-map-v2';
const A2_SOURCE_KEY = 'YUVA_MAHALLE_ENDEKSI_A1_CANONICAL';
const TUIK_SOURCE_KEY = 'TUIK_MEDAS_2025_ILCE';
const KEEP_FLAGS = new Set(['RURAL_NEIGHBORHOOD']);

async function registry(key, value) {
  await q(`insert into neighborhood_version_registry (key, value) values ($1, $2::jsonb)
    on conflict (key) do update set value = excluded.value, "updatedAt" = current_timestamp`, [key, JSON.stringify(value)]);
}

// ---------------------------------------------------------------- archive
async function stepArchive() {
  const b = await q(`insert into neighborhood_boundary_archive ("neighborhoodId", "boundaryVersion", "osmFeatureId", geometry, source,
      "sourceLicense", "sourceAttributes", "qualityFlags", "areaM2", "lastVerifiedAt", reason)
    select b."neighborhoodId", $1, b."osmFeatureId", b.geometry, b.source, b."sourceLicense", b."sourceAttributes", b."qualityFlags",
      b."areaM2", b."lastVerifiedAt", 'Aşama 2 KBB 2024 sınır geçişi öncesi karma (149 OSM + 55 KBB) sınır'
    from neighborhood_boundaries b join pilot_neighborhoods n on n.id = b."neighborhoodId"
    where coalesce(b."sourceAttributes"->>'boundaryVersion', '') <> $2
    on conflict ("neighborhoodId", "boundaryVersion") do nothing returning 1`, [PRE_BOUNDARY_VERSION, BOUNDARY_VERSION]);
  const s = await q(`insert into neighborhood_sampling_input_archive select s."neighborhoodId", $1, s.basis, s."gridM", s."usedStepM",
      s."pointCount", s."coreUrban", s."settlementRepresentation", s."settlementAreaM2", s."settlementSource", s."settlementLicense",
      s."settlementSnapshot", s.points, s."createdAt"
    from neighborhood_sampling_inputs s join pilot_neighborhoods n on n.id = s."neighborhoodId"
    on conflict do nothing returning 1`, [PRE_SAMPLING_VERSION]);
  const a = await q(`insert into neighborhood_analysis_archive (id, "archiveLabel", "neighborhoodId", "overallScore", "dataCoverage",
      "methodologyVersion", indicators, "calculatedAt")
    select a.id, $1, a."neighborhoodId", a."overallScore", a."dataCoverage", a."methodologyVersion", a.indicators, a."calculatedAt"
    from neighborhood_analyses a join pilot_neighborhoods n on n.id = a."neighborhoodId"
    where not exists (select 1 from neighborhood_analysis_archive x where x."archiveLabel" = $1 and x."neighborhoodId" = a."neighborhoodId"
      and x.id <> a.id)
    on conflict do nothing returning 1`, [SCENARIO_A_LABEL]);
  const counts = (await q(`select
      (select count(*)::int from neighborhood_boundary_archive where "boundaryVersion" = $1) boundaries,
      (select count(*)::int from neighborhood_sampling_input_archive where "samplingVersion" = $2) sampling,
      (select count(*)::int from neighborhood_analysis_archive where "archiveLabel" = $3) analyses`,
    [PRE_BOUNDARY_VERSION, PRE_SAMPLING_VERSION, SCENARIO_A_LABEL]))[0];
  return { inserted: { boundaries: b.length, sampling: s.length, analyses: a.length }, archiveTotals: counts };
}

// ---------------------------------------------------------------- boundaries
async function stepBoundaries() {
  const file = resolve(A1, 'boundaries/pilot-boundaries-kbb2024-candidate.geojson');
  const fc = JSON.parse(readFileSync(file, 'utf8'));
  const feats = fc.features.filter((f) => f.properties.matchMethod === 'NAME+DISTRICT_UNIQUE' && f.geometry);
  if (feats.length !== 204) throw new Error(`Beklenen 204 tekil eşleşme, bulunan ${feats.length}`);
  const archived = (await q(`select count(*)::int n from neighborhood_boundary_archive where "boundaryVersion" = $1`, [PRE_BOUNDARY_VERSION]))[0].n;
  if (archived !== 204) throw new Error(`Önce --step=archive çalıştırılmalı (arşivde ${archived}/204).`);
  const rawSha = sha(resolve(Y, 'raw/konya_acikveri/mahalleler-2024.geojson'));
  const qa = JSON.parse(readFileSync(resolve(Y, 'reports/mahalle-endeksi-a1/boundary-qa.json'), 'utf8'));
  const adm2Unverified = new Set(qa.outsideDistrictAfter.map((r) => r.id));
  await q(`create temp table cand (nid uuid primary key, kbb_name text, g geometry)`);
  await q(`insert into cand select x.nid, x.kbb, ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(x.g)), 4326)), 3))
    from jsonb_to_recordset($1::jsonb) x(nid uuid, kbb text, g text)`,
  [JSON.stringify(feats.map((f) => ({ nid: f.properties.neighborhoodId, kbb: f.properties.kbbName, g: JSON.stringify(f.geometry) })))]);
  const bad = await q(`select c.nid from cand c left join pilot_neighborhoods n on n.id = c.nid
    where n.id is null or not ST_IsValid(c.g) or ST_IsEmpty(c.g) or ST_SRID(c.g) <> 4326 or GeometryType(c.g) <> 'MULTIPOLYGON'`);
  if (bad.length) throw new Error(`Geçersiz aday geometri / kimlik: ${bad.map((r) => r.nid).join(',')}`);
  const updated = await q(`update neighborhood_boundaries b set
      geometry = c.g,
      source = 'Konya Büyükşehir Belediyesi Açık Veri (Konya Mahalleleri 2024)',
      "sourceLicense" = 'CC-BY-4.0',
      "osmFeatureId" = case when b."osmFeatureId" like 'konya-kbb:mahalleler-2024:%' then b."osmFeatureId"
                            else 'konya-kbb:mahalleler-2024:nb:' || b."neighborhoodId" end,
      "sourceAttributes" = coalesce(b."sourceAttributes", '{}'::jsonb) || jsonb_build_object(
        'boundaryVersion', $1::text, 'kbbName', c.kbb_name, 'previousSource', b.source,
        'previousBoundaryVersion', $2::text, 'rawFileSha256', $3::text, 'sourceDataDate', '2024',
        'datasetUrl', 'https://acikveri.konya.bel.tr/dataset/konya-mahalleler',
        'matchMethod', 'NAME+DISTRICT_UNIQUE', 'importedBy', 'import-mahalle-endeksi-a2.mjs'),
      "qualityFlags" = array(select distinct f from unnest(array_cat(
          array(select f from unnest(b."qualityFlags") f where f = any($4::text[])),
          array['SOURCE_MUNICIPAL'] || case when b."neighborhoodId"::text = any($5::text[]) then array['ADM2_CONTAINMENT_UNVERIFIED'] else array[]::text[] end)) f order by f),
      "areaM2" = ST_Area(c.g::geography),
      "lastVerifiedAt" = current_timestamp,
      "updatedAt" = current_timestamp
    from cand c
    where c.nid = b."neighborhoodId"
      and (coalesce(b."sourceAttributes"->>'boundaryVersion', '') <> $1 or not ST_Equals(b.geometry, c.g))
    returning b."neighborhoodId"`, [BOUNDARY_VERSION, PRE_BOUNDARY_VERSION, rawSha, [...KEEP_FLAGS], [...adm2Unverified]]);
  await registry('boundaries', { version: BOUNDARY_VERSION, source: 'Konya BB Açık Veri — Konya Mahalleleri 2024', license: 'CC-BY-4.0',
    rawFileSha256: rawSha, neighborhoods: 204, previousVersion: PRE_BOUNDARY_VERSION });
  return { candidates: feats.length, updated: updated.length, ...(await boundaryQa()) };
}

export async function boundaryQa() {
  const [r] = await q(`with p as (select b."neighborhoodId" id, b.geometry g, b.source from neighborhood_boundaries b
      join pilot_neighborhoods n on n.id = b."neighborhoodId"),
    ov as (select ST_Area(ST_CollectionExtract(ST_Intersection(a.g, b.g), 3)::geography) m2 from p a join p b
      on a.id < b.id and ST_Intersects(a.g, b.g) and not ST_Touches(a.g, b.g)),
    u as (select (ST_Dump(ST_Union(g))).geom g from p),
    holes as (select ST_Area(ST_MakePolygon(ST_InteriorRingN(g, n))::geography) m2 from u, generate_series(1, ST_NumInteriorRings(g)) n)
    select (select count(*)::int from p) count,
      (select count(*)::int from p where not ST_IsValid(g)) invalid,
      (select count(*)::int from p where g is null or ST_IsEmpty(g)) empty,
      (select count(*)::int from p where ST_SRID(g) <> 4326) wrong_srid,
      (select count(*)::int from p where source <> 'Konya Büyükşehir Belediyesi Açık Veri (Konya Mahalleleri 2024)') non_kbb,
      (select count(*)::int from ov where m2 > 0) overlap_pairs,
      (select count(*)::int from ov where m2 >= 100) overlap_pairs_ge_100,
      (select round(coalesce(sum(m2), 0)::numeric, 1)::float8 from ov) overlap_m2,
      (select count(*)::int from holes) gaps,
      (select count(*)::int from holes where m2 >= 100) gaps_ge_100,
      (select round(coalesce(sum(m2), 0)::numeric, 1)::float8 from holes) gap_m2`);
  return { qa: r };
}

// ---------------------------------------------------------------- services
async function dataSource(key, name, provider, url, license) {
  return (await q(`insert into neighborhood_data_sources (id, "sourceKey", name, provider, "sourceUrl", license, "lastFetchedAt", "updatedAt")
    values (gen_random_uuid(), $1, $2, $3, $4, $5, current_timestamp, current_timestamp)
    on conflict ("sourceKey") do update set name = excluded.name, provider = excluded.provider, "sourceUrl" = excluded."sourceUrl",
      license = excluded.license, "updatedAt" = current_timestamp returning id`, [key, name, provider, url, license]))[0].id;
}

function poiRows(file, category) {
  const fc = JSON.parse(readFileSync(resolve(A1, 'final', file), 'utf8'));
  const canon = fc.features.filter((f) => f.properties.isCanonical);
  return { total: fc.features.length, rows: canon.map((f) => {
    const p = f.properties;
    const kbbOnly = p.groupSources.length === 1 && p.groupSources[0] === 'KONYA_KBB_ACIKVERI';
    const flags = [...(p.qualityFlags ?? [])];
    if (p.ambiguousCandidate) flags.push('AMBIGUOUS_MATCH_NOT_MERGED');
    // Ad kaynakta yoksa boş metin (mevcut POI kuralı: 716 adsız kayıt); ad üretilmez.
    if (!p.name) flags.push('NAME_MISSING');
    if (category === 'a2_fuel_station' && kbbOnly) flags.push('KBB_2023_ONLY_CURRENCY_UNVERIFIED');
    return {
      ext: p.groupId, category, name: p.name ?? '', lon: p.lon, lat: p.lat,
      geom: f.geometry.type === 'Point' ? null : JSON.stringify(f.geometry),
      attrs: { a1GroupId: p.groupId, canonicalSourceId: p.canonicalSourceId, groupSources: p.groupSources, matchLevel: p.matchLevel,
        matchRule: p.matchRule, matchDistanceM: p.matchDistanceM, brand: p.brand ?? null, operator: p.operator ?? null,
        access: p.access ?? null, district: p.district, kbbMahalle: p.kbbMahalle, currencyVerified: !kbbOnly || category !== 'a2_fuel_station' },
      flags: [...new Set(flags)].sort(), nn: p.normalizedName ?? null,
    };
  }) };
}

async function stepServices() {
  const src = await dataSource(A2_SOURCE_KEY, 'Mahalle Endeksi A1 kanonik akaryakıt ve ibadet yeri kayıtları',
    'YUVA (OSM Overpass + Konya BB Açık Veri birleştirmesi)', 'yuvaveriler/processed/mahalle-endeksi-a1/final',
    'ODbL-1.0 (© OpenStreetMap katkıcıları) + CC-BY-4.0 (Konya BB)');
  // Eşleme sürümü v2 = v1'in birebir kopyası + iki endeks dışı tür. v1 değiştirilmez.
  await q(`insert into poi_category_mapping_versions (version, "isActive", description) values ($1, false,
    'Aşama 2: v1 + a2_fuel_station (Ulaşım, bilgi amaçlı) + a2_worship_place (Eğitim ve sosyal yaşam, bilgi amaçlı); endeks dışı')
    on conflict (version) do nothing`, [MAPPING_V2]);
  await q(`insert into poi_category_mappings (version, "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description)
    select $1, "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description
    from poi_category_mappings where version = 'yuva-poi-map-v1' on conflict do nothing`, [MAPPING_V2]);
  await q(`insert into poi_category_mappings (version, "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description) values
    ($1, 'a2_fuel_station', 'NOT_IN_INDEX', 'fuel_station', false, 'amenity=fuel + KBB benzin istasyonları', 'Akaryakıt istasyonu (hedef kategori: Ulaşım; puanlanmaz)'),
    ($1, 'a2_worship_place', 'NOT_IN_INDEX', 'worship_place', false, 'amenity=place_of_worship + KBB camiler', 'İbadet yeri (hedef kategori: Eğitim ve sosyal yaşam; puanlanmaz)')
    on conflict do nothing`, [MAPPING_V2]);
  const v1Rows = (await q(`select count(*)::int n from poi_category_mappings where version = 'yuva-poi-map-v1'`))[0].n;
  const v2Rows = (await q(`select count(*)::int n from poi_category_mappings where version = $1`, [MAPPING_V2]))[0].n;
  if (v2Rows !== v1Rows + 2) throw new Error(`Eşleme v2 satır sayısı beklenmedik: ${v2Rows} (v1 ${v1Rows})`);
  await q(`update poi_category_mapping_versions set "isActive" = (version = $1)`, [MAPPING_V2]);
  const out = {};
  for (const [file, cat] of [['fuel.geojson', 'a2_fuel_station'], ['worship.geojson', 'a2_worship_place']]) {
    const { total, rows } = poiRows(file, cat);
    for (let i = 0; i < rows.length; i += 500) {
      await q(`insert into neighborhood_pois (id, "sourceId", "externalId", category, name, latitude, longitude, location, "isActive",
          "lastVerifiedAt", "createdAt", "updatedAt", "normalizedName", geometry, "sourceAttributes", "qualityFlags", "isCanonical")
        select gen_random_uuid(), $1, x.ext, x.category, x.name, x.lat, x.lon, ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326)::geography, true,
          null, current_timestamp, current_timestamp, coalesce(x.nn, poi_normalize_name(x.name)),
          case when x.geom is null then null else ST_SetSRID(ST_GeomFromGeoJSON(x.geom), 4326) end, x.attrs, x.flags, true
        from jsonb_to_recordset($2::jsonb) x(ext text, category text, name text, lon float8, lat float8, geom text, attrs jsonb, flags text[], nn text)
        on conflict ("sourceId", "externalId") do update set category = excluded.category, name = excluded.name, latitude = excluded.latitude,
          longitude = excluded.longitude, location = excluded.location, geometry = excluded.geometry, "sourceAttributes" = excluded."sourceAttributes",
          "qualityFlags" = excluded."qualityFlags", "normalizedName" = excluded."normalizedName", "isActive" = true, "updatedAt" = current_timestamp`,
      [src, JSON.stringify(rows.slice(i, i + 500))]);
    }
    const [c] = await q(`select count(*)::int n, count(*) filter (where 'AMBIGUOUS_MATCH_NOT_MERGED' = any("qualityFlags"))::int ambiguous,
        count(*) filter (where 'KBB_2023_ONLY_CURRENCY_UNVERIFIED' = any("qualityFlags"))::int kbb_only,
        count(*) filter (where geometry is not null)::int with_area, count(*) filter (where not ST_IsValid(geometry))::int invalid_area
      from neighborhood_pois where "sourceId" = $1 and category = $2 and "isActive"`, [src, cat]);
    out[cat] = { prepared: total, canonical: rows.length, inDb: c };
  }
  const svc = await q(`select "serviceType", count(*)::int from neighborhood_service_points where "serviceType" in ('fuel_station', 'worship_place') group by 1`);
  await registry('services', { mappingVersion: MAPPING_V2, informationalTypes: ['fuel_station', 'ev_charging_public', 'worship_place'],
    source: A2_SOURCE_KEY, evCharging: 'NOT_LOADED_PERMISSION_PENDING' });
  return { mapping: { v1Rows, v2Rows, active: MAPPING_V2 }, pois: out, servicePoints: svc };
}

// ---------------------------------------------------------------- demographics
async function stepDemographics() {
  const file = resolve(A1, 'demographics/konya-ilce-demografi-2025.json');
  const d = JSON.parse(readFileSync(file, 'utf8'));
  const val = JSON.parse(readFileSync(resolve(Y, 'reports/mahalle-endeksi-a1/validation.json'), 'utf8'));
  const src = await dataSource(TUIK_SOURCE_KEY, 'TÜİK MEDAS 2025 ilçe göstergeleri (ADNKS + Ulusal Eğitim İstatistikleri)', 'TÜİK',
    'https://biruni.tuik.gov.tr/medas/', 'TÜİK — kaynak gösterilerek kullanılabilir');
  const districts = await q(`select d.id, d.name from districts d join cities c on c.id = d."cityId" where c.name = 'Konya'`);
  const byName = new Map(districts.map((x) => [x.name.toLocaleLowerCase('tr'), x.id]));
  const rows = [];
  const unmatched = [];
  for (const x of d.districts) {
    const id = byName.get(x.district.toLocaleLowerCase('tr'));
    if (!id) { unmatched.push(x.district); continue; }
    const P = x.population; const E = x.education;
    const pop = (metricKey, value, extra = {}) => rows.push({ districtId: id, metricKey, value, unit: 'kişi', periodYear: P.year,
      referenceDate: P.referenceDate, universe: 'Toplam nüfus (ADNKS)', denominatorMetric: null, validationStatus: 'VERIFIED', dimensionKey: '', notes: P.source, ...extra });
    pop('population_total', P.total);
    pop('population_male', P.male);
    pop('population_female', P.female);
    pop('population_male_share', P.total ? P.male / P.total : null, { unit: 'oran', denominatorMetric: 'population_total' });
    pop('population_female_share', P.total ? P.female / P.total : null, { unit: 'oran', denominatorMetric: 'population_total' });
    for (const [age, n] of Object.entries(P.byAge5)) {
      pop('population_by_age5', n, { dimensionKey: age });
      pop('population_male_by_age5', P.maleByAge5?.[age] ?? null, { dimensionKey: age });
      pop('population_female_by_age5', P.femaleByAge5?.[age] ?? null, { dimensionKey: age });
    }
    // Eğitim: TÜİK evreni 6+ yaş; il kartıyla farkı açıklanamadı → UNEXPLAINED_DIFFERENCE.
    const edu = (metricKey, value, extra = {}) => rows.push({ districtId: id, metricKey, value, unit: 'kişi', periodYear: E.year,
      referenceDate: null, universe: E.universe, denominatorMetric: null, validationStatus: 'UNEXPLAINED_DIFFERENCE', dimensionKey: '',
      notes: `${E.source}; kaynakta boş hücre: ${E.emptyCellsInSource}`, ...extra });
    edu('education_population_6plus', E.total6plus);
    for (const [level, n] of Object.entries(E.byLevel)) edu('education_by_level_6plus', n, { dimensionKey: level });
    const unknown = E.byLevel.Bilinmeyen ?? 0;
    const known = E.total6plus - unknown;
    edu('literacy_rate_6plus_known', known > 0 ? 1 - E.illiterate6plus / known : null,
      { unit: 'oran', denominatorMetric: 'education_population_6plus eksi Bilinmeyen' });
  }
  if (unmatched.length) throw new Error(`Eşleşmeyen ilçe: ${unmatched.join(', ')}`);
  for (let i = 0; i < rows.length; i += 1000) {
    await q(`insert into district_demographics ("districtId", "sourceId", "metricKey", "dimensionKey", value, unit, "periodYear",
        "referenceDate", universe, "denominatorMetric", "validationStatus", notes)
      select x."districtId", $1, x."metricKey", x."dimensionKey", x.value, x.unit, x."periodYear", x."referenceDate"::date, x.universe,
        x."denominatorMetric", x."validationStatus", x.notes
      from jsonb_to_recordset($2::jsonb) x("districtId" uuid, "metricKey" text, "dimensionKey" text, value numeric, unit text, "periodYear" int,
        "referenceDate" text, universe text, "denominatorMetric" text, "validationStatus" text, notes text)
      on conflict ("districtId", "sourceId", "metricKey", "dimensionKey", "periodYear") do update set value = excluded.value,
        unit = excluded.unit, universe = excluded.universe, "denominatorMetric" = excluded."denominatorMetric",
        "validationStatus" = excluded."validationStatus", notes = excluded.notes`, [src, JSON.stringify(rows.slice(i, i + 1000))]);
  }
  const [c] = await q(`select count(*)::int n, count(distinct "districtId")::int districts,
      count(*) filter (where "validationStatus" = 'VERIFIED')::int verified,
      count(*) filter (where "validationStatus" = 'UNEXPLAINED_DIFFERENCE')::int unexplained,
      (select sum(value)::int from district_demographics where "sourceId" = $1 and "metricKey" = 'population_total') province_total
    from district_demographics where "sourceId" = $1`, [src]);
  await registry('demographics', { source: TUIK_SOURCE_KEY, periodYear: 2025, level: 'DISTRICT', districts: c.districts,
    educationStatus: 'UNEXPLAINED_DIFFERENCE', foreignPopulation: 'NOT_ACTIVATED', a1Validation: val.summary ?? null });
  return { prepared: rows.length, ...c };
}

async function main() {
  const steps = { archive: stepArchive, boundaries: stepBoundaries, services: stepServices, demographics: stepDemographics, qa: boundaryQa };
  const fn = steps[args.step];
  if (!fn) throw new Error(`--step=${Object.keys(steps).join('|')}`);
  await db.connect();
  await q('begin');
  let out;
  try {
    out = await fn();
    await q(args.apply ? 'commit' : 'rollback');
  } catch (e) {
    await q('rollback');
    throw e;
  } finally {
    await db.end();
  }
  const res = { step: args.step, database: target, applied: Boolean(args.apply), at: new Date().toISOString(), ...out };
  writeFileSync(resolve(REP, `import-${args.step}${args.apply ? '' : '-dryrun'}.json`), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
