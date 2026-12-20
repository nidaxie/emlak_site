#!/usr/bin/env node
/**
 * FAZ 7 / Paket 1 — Güvenli Muhit veri hazırlama ve ön işleme hattı.
 *
 * Adımlar (hepsi tek transaction içinde, REPEATABLE READ):
 *   1. Veri kaynakları (neighborhood_data_sources) ve sürümlü kategori eşleme
 *      sözlüğü (poi_category_mapping_versions / poi_category_mappings).
 *   2. Konya pilot (Karatay, Meram, Selçuklu) mahalle sınırları:
 *      - Konya Büyükşehir Belediyesi "Konya Mahalleleri 2024" (CC BY 4.0)
 *        poligonları katalogla ad + ilçe (belediye mahalle listesi + ADM2
 *        örtüşmesi) üzerinden eşleştirilir.
 *      - Yalnız poligonu OLMAYAN pilot mahalleler eklenir; mevcut OSM
 *        poligonları değiştirilmez, belediye poligonuyla IoU doğrulaması
 *        kaydedilir.
 *      - Tüm sınırlar için jeodezik alan ve kalite bayrakları (Türkiye
 *        geneli ilçe uyumu dahil).
 *   3. POI'ler:
 *      - Ad normalizasyonu (poi_normalize_name) ve kalite bayrakları.
 *      - Pilot kutusu için OSM (Overpass) verisinden eksik kategoriler
 *        (ulaşım, yeşil alan, günlük ihtiyaç, kültür/spor) yeni kaynak olarak
 *        eklenir; mevcut pilot POI'lerine güncel OSM etiketleri eklenir
 *        (ham alanlar değişmez).
 *      - Yeni pilot poligonlarına düşen, mahallesi boş POI'lere mahalle atanır.
 *      - Tekrar adayları (poi_duplicate_candidates): CERTAIN / PROBABLE /
 *        AMBIGUOUS. Yalnız CERTAIN (ve insan onaylı) çiftler tekilleştirilir:
 *        kayıt silinmez, isCanonical=false + canonicalPoiId.
 *   4. Doğrulamalar: değişmezler, ham alan parmak izleri, korunan tabloların
 *      tam içerik parmak izi.
 *
 * Varsayılan DRY-RUN: her şey hesaplanır ve raporlanır, sonra ROLLBACK.
 *   node prisma/preprocess-neighborhood-data.mjs --report=out.json
 *   node prisma/preprocess-neighborhood-data.mjs --apply --confirm-target=emlak --report=out.json
 *   --simulate-failure : yazmalardan sonra hata fırlatır (rollback testi).
 * emlak_test hedef olarak reddedilir (ham veri orada yoktur).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

pg.types.setTypeParser(1114, (v) => v);

export const METHOD_VERSION = 'yuva-nbh-preprocess-v1';
export const MAPPING_VERSION = 'yuva-poi-map-v1';
export const PILOT = { city: 'Konya', districts: ['Karatay', 'Meram', 'Selçuklu'] };

// Tekrar eşikleri. Gerekçe (boş model kalibrasyonu):
// YUVA-FAZ7-PAKET1-GUVENLI-MUHIT-VERI-HAZIRLAMA-VE-ON-ISLEME-RAPORU.md §10–11.
// Kimlik kuralı (mesafe/ad gerekmez): OSM dışa aktarımında kapalı yol
// way/N ayrıca alan olarak area/2N yazılmıştır → aynı nesne.
export const DEDUP = {
  searchM: 100, // ad tabanlı aday arama yarıçapı
  certainM: 50, // ayırt edici ad + nokta↔alan (node ↔ way/area/relation); boş model FP ≈ %0,8
  probableNodeAreaM: 100, // ayırt edici ad + nokta↔alan 50–100 m; FP ≈ %3
  probableSameTypeM: 25, // ayırt edici ad + aynı öğe sınıfı; FP ≤ %6
  probableGenericM: 25, // ayırt edici olmayan ad + nokta↔alan; FP ≈ %5
  crossSourceNearAreaM: 20, // belediye noktası OSM alanının dışında ama ≤20 m (PROBABLE)
  pilotBufferM: 3000, // belediye tesisleri: pilot alanı + 3 km
  nonUniqueFrequency: 10, // aynı kategoride ≥10 kez geçen ad ayırt edici değil
};
// Elif aktarımında adsız nesnelere verilmiş yer tutucu ad: "school (a123)".
export const PLACEHOLDER_NAME_RE = '^[a-z_]+ \\([anwr][0-9]+\\)$';

// Ayırt edici olmayan (genel) adlar: kategorinin kendi adı veya türü.
export const GENERIC_NAMES = new Set([
  'cami', 'mescit', 'mescid', 'okul', 'ilkokul', 'ortaokul', 'lise', 'anaokulu',
  'kres', 'eczane', 'hastane', 'saglik ocagi', 'aile sagligi merkezi', 'asm',
  'klinik', 'poliklinik', 'atm', 'banka', 'ptt', 'postane', 'karakol',
  'jandarma', 'itfaiye', 'kutuphane', 'park', 'cocuk parki', 'oyun alani',
  'oyun parki', 'yesil alan', 'bahce', 'market', 'bakkal', 'firin', 'kasap',
  'manav', 'pazar', 'pazar yeri', 'semt pazari', 'durak', 'otobus duragi',
  'tramvay duragi', 'istasyon', 'akaryakit', 'benzinlik', 'spor salonu',
  'hali saha', 'stadyum', 'havuz', 'yuzme havuzu', 'mesire alani',
]);

// Ham kategori → analiz kategorisi. Yedi analiz kategorisinin beşi POI ile
// ölçülür; DEMOGRAPHY ve ENVIRONMENTAL_RISK POI değildir (rapor §6).
// [rawCategory, analysisCategory, serviceType, osmTags, description]
export const MAPPING = [
  ['hospital', 'HEALTH_EMERGENCY', 'hospital', 'amenity=hospital', 'Hastane (acil servis bilgisi sourceAttributes.osmTags.emergency)'],
  ['clinic', 'HEALTH_EMERGENCY', 'primary_care', 'amenity=clinic', 'Klinik, sağlık merkezi, aile sağlığı merkezi'],
  ['doctors', 'HEALTH_EMERGENCY', 'primary_care', 'amenity=doctors', 'Muayenehane / hekim'],
  ['dentist', 'HEALTH_EMERGENCY', 'dental', 'amenity=dentist', 'Diş hekimi'],
  ['pharmacy', 'HEALTH_EMERGENCY', 'pharmacy', 'amenity=pharmacy', 'Eczane'],
  ['fire_station', 'HEALTH_EMERGENCY', 'emergency_station', 'amenity=fire_station', 'İtfaiye'],
  ['ambulance_station', 'HEALTH_EMERGENCY', 'emergency_station', 'emergency=ambulance_station', 'Acil sağlık (ambulans) istasyonu'],
  ['bus_stop', 'TRANSPORT', 'bus_stop', 'highway=bus_stop', 'Otobüs durağı'],
  ['tram_stop', 'TRANSPORT', 'rail_transit_stop', 'railway=tram_stop', 'Tramvay durağı'],
  ['rail_station', 'TRANSPORT', 'rail_transit_stop', 'railway=station|halt', 'Tren/raylı sistem istasyonu'],
  ['bus_station', 'TRANSPORT', 'bus_terminal', 'amenity=bus_station', 'Otogar / aktarma merkezi'],
  ['school', 'EDUCATION_SOCIAL', 'school', 'amenity=school', 'Okul (ilk/orta/lise)'],
  ['kindergarten', 'EDUCATION_SOCIAL', 'preschool', 'amenity=kindergarten', 'Kreş / anaokulu'],
  ['university', 'EDUCATION_SOCIAL', 'higher_education', 'amenity=university', 'Üniversite'],
  ['college', 'EDUCATION_SOCIAL', 'higher_education', 'amenity=college', 'Yüksekokul / meslek yüksekokulu'],
  ['library', 'EDUCATION_SOCIAL', 'library', 'amenity=library', 'Kütüphane'],
  ['community_centre', 'EDUCATION_SOCIAL', 'culture', 'amenity=community_centre', 'Kültür merkezi / toplum merkezi'],
  ['arts_centre', 'EDUCATION_SOCIAL', 'culture', 'amenity=arts_centre', 'Sanat merkezi'],
  ['theatre', 'EDUCATION_SOCIAL', 'culture', 'amenity=theatre', 'Tiyatro'],
  ['cinema', 'EDUCATION_SOCIAL', 'culture', 'amenity=cinema', 'Sinema'],
  ['sports_centre', 'EDUCATION_SOCIAL', 'sport', 'leisure=sports_centre', 'Spor merkezi'],
  ['stadium', 'EDUCATION_SOCIAL', 'sport', 'leisure=stadium', 'Stadyum'],
  ['fitness_centre', 'EDUCATION_SOCIAL', 'sport', 'leisure=fitness_centre', 'Spor salonu'],
  ['swimming_pool', 'EDUCATION_SOCIAL', 'sport', 'leisure=swimming_pool (access≠private/no)', 'Yüzme havuzu (özel havuzlar hariç)'],
  ['park', 'GREEN_ENVIRONMENT', 'park', 'leisure=park', 'Park'],
  ['garden', 'GREEN_ENVIRONMENT', 'park', 'leisure=garden (access≠private/no)', 'Bahçe / millet bahçesi'],
  ['recreation_ground', 'GREEN_ENVIRONMENT', 'park', 'leisure|landuse=recreation_ground', 'Rekreasyon alanı'],
  ['village_green', 'GREEN_ENVIRONMENT', 'park', 'landuse=village_green', 'Köy/mahalle yeşil alanı'],
  ['playground', 'GREEN_ENVIRONMENT', 'playground', 'leisure=playground', 'Çocuk oyun alanı'],
  ['nature_reserve', 'GREEN_ENVIRONMENT', 'nature', 'leisure=nature_reserve', 'Doğa koruma / mesire alanı'],
  ['supermarket', 'DAILY_NEEDS', 'grocery', 'shop=supermarket', 'Süpermarket'],
  ['convenience', 'DAILY_NEEDS', 'grocery', 'shop=convenience', 'Bakkal / market'],
  ['greengrocer', 'DAILY_NEEDS', 'grocery', 'shop=greengrocer', 'Manav'],
  ['butcher', 'DAILY_NEEDS', 'grocery', 'shop=butcher', 'Kasap'],
  ['bakery', 'DAILY_NEEDS', 'bakery', 'shop=bakery', 'Fırın'],
  ['marketplace', 'DAILY_NEEDS', 'market', 'amenity=marketplace', 'Semt pazarı / pazar yeri'],
  ['bank', 'DAILY_NEEDS', 'banking', 'amenity=bank', 'Banka şubesi'],
  ['atm', 'DAILY_NEEDS', 'banking', 'amenity=atm', 'ATM'],
  ['post_office', 'DAILY_NEEDS', 'postal', 'amenity=post_office', 'PTT / postane'],
  ['place_of_worship', 'NOT_IN_INDEX', 'worship', 'amenity=place_of_worship', 'İbadet yeri: hizmet erişim endeksine girmez'],
  ['police', 'NOT_IN_INDEX', 'police', 'amenity=police', 'Emniyet/jandarma: güvenlik çıkarımı yapılmaması için endeks dışı'],
  ['fuel', 'NOT_IN_INDEX', 'fuel', 'amenity=fuel', 'Akaryakıt istasyonu: konut hizmeti değil'],
  ['charging_station', 'NOT_IN_INDEX', 'fuel', 'amenity=charging_station', 'Elektrikli araç şarj istasyonu'],
  ['public_building', 'NOT_IN_INDEX', 'public_building', 'amenity=public_building (eski etiket)', 'Kamu binası: türü belirsiz'],
];

const NEW_POI_CATEGORIES = new Set(
  MAPPING.map((m) => m[0]).filter(
    (c) =>
      ![
        'hospital', 'clinic', 'doctors', 'pharmacy', 'fire_station', 'school',
        'kindergarten', 'university', 'library', 'bank', 'atm', 'post_office',
        'place_of_worship', 'police', 'fuel', 'charging_station', 'public_building',
      ].includes(c),
  ),
);

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
const APPLY = Boolean(args.apply);
const ROOT = resolve(import.meta.dirname, '../../..');
const RAW = (p) => resolve(ROOT, 'yuvaveriler/raw', p);
const INPUTS = {
  kbbBoundaries: RAW('konya_acikveri/mahalleler-2024.geojson'),
  kbbList: RAW('konya_acikveri/kirsal-ve-kirsal-olmayan-tum-mahalleler-2024.csv'),
  kbbParks: RAW('konya_acikveri/parklar.geojson'),
  kbbAmbulance: RAW('konya_acikveri/acil-saglik-2024.geojson'),
  osmAmenity: RAW('osm_overpass_konya/poi-amenity.json'),
  osmHealthShop: RAW('osm_overpass_konya/poi-health-shop.json'),
  osmLeisure: RAW('osm_overpass_konya/poi-leisure.json'),
  osmTransport: RAW('osm_overpass_konya/poi-transport.json'),
  osmGreenGeometry: RAW('osm_overpass_konya/pilot-green-geom.json'),
};

const SOURCES = {
  kbb: {
    sourceKey: 'KONYA_KBB_ACIKVERI',
    name: 'Konya Büyükşehir Belediyesi Açık Veri Portalı',
    provider: 'Konya Büyükşehir Belediyesi İmar ve Şehircilik Dairesi Başkanlığı',
    sourceUrl: 'https://acikveri.konya.bel.tr/dataset/konya-mahalleler',
    license: 'CC-BY-4.0',
    fetchedAt: '2026-12-18T20:32:00Z',
  },
  osm: {
    sourceKey: 'OSM_OVERPASS_KONYA_PILOT',
    name: 'OpenStreetMap (Overpass API) Konya pilot çıkarımı',
    provider: 'OpenStreetMap contributors',
    sourceUrl: 'https://overpass-api.de/api/interpreter',
    license: 'ODbL-1.0',
  },
};

// Ön işlemenin değiştirebileceği tablolar; geri kalan her public tablo korunur.
const MUTABLE = new Set([
  'neighborhood_boundaries',
  'neighborhood_pois',
  'poi_duplicate_candidates',
  'neighborhood_data_sources',
  'poi_category_mapping_versions',
  'poi_category_mappings',
]);

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL gerekli');
  process.exit(2);
}
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.searchParams.delete('schema');
const targetDb = dbUrl.pathname.replace(/^\//, '');
if (targetDb === 'emlak_test') {
  console.error('emlak_test hedef olarak kullanılamaz.');
  process.exit(2);
}
if (APPLY && args['confirm-target'] !== targetDb) {
  console.error(`--apply için --confirm-target=${targetDb} gerekli.`);
  process.exit(2);
}

const client = new pg.Client({ connectionString: dbUrl.toString() });
const report = {
  method: METHOD_VERSION,
  mappingVersion: MAPPING_VERSION,
  target: targetDb,
  mode: APPLY ? 'apply' : 'dry-run',
  startedAt: new Date().toISOString(),
  parameters: { DEDUP, pilot: PILOT },
  inputs: {},
  steps: {},
  checks: {},
  problems: [],
};
const q = async (sql, params = []) => (await client.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const exec = async (sql, params = []) => (await client.query(sql, params)).rowCount;
// CREATE TABLE AS bağlama parametresi almaz: yalnız koddaki sabitler gömülür.
const lit = (v) =>
  Array.isArray(v) ? `array[${v.map(lit).join(',')}]::text[]` : typeof v === 'number' ? String(v) : client.escapeLiteral(String(v));

function readInput(key) {
  const buf = readFileSync(INPUTS[key]);
  report.inputs[key] = {
    path: INPUTS[key].slice(ROOT.length + 1).replaceAll('\\', '/'),
    bytes: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
  };
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

async function protectedTables() {
  const rows = await q(`
    select table_name t from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`);
  return rows.map((r) => r.t).filter((t) => !MUTABLE.has(t));
}

async function fingerprints(tables) {
  const out = {};
  for (const t of tables) {
    const r = await one(
      `select count(*)::bigint n, md5(coalesce(string_agg(md5(x::text), '' order by md5(x::text)), '')) h from "${t}" x`,
    );
    out[t] = `${r.n}:${r.h}`;
  }
  return out;
}

// Ham alanların değişmediğini kanıtlayan parmak izleri (yalnız mevcut satırlar).
async function rawFingerprints(poiIds) {
  const poi = await one(
    `select count(*)::int n, md5(string_agg(md5(concat_ws('|', id, "sourceId", "externalId", category, name,
       address, latitude, longitude, "isActive", "lastVerifiedAt", "createdAt", "updatedAt")), '' order by id)) h
     from neighborhood_pois where id = any($1::uuid[])`,
    [poiIds],
  );
  const nb = await one(
    `select count(*)::int n, md5(string_agg(md5(concat_ws('|', id, "neighborhoodId", "osmFeatureId",
       md5(ST_AsEWKB(geometry)::text), source, "sourceLicense", "lastVerifiedAt", "createdAt", "updatedAt")), '' order by id)) h
     from neighborhood_boundaries where source = 'OpenStreetMap'`,
  );
  return { pois: `${poi.n}:${poi.h}`, osmBoundaries: `${nb.n}:${nb.h}` };
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split(',');
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i], v.trim()])));
}

// --- 1) Kaynaklar ve eşleme sözlüğü ----------------------------------------
async function stepSources(osmSnapshot) {
  const ids = {};
  for (const [k, s] of Object.entries(SOURCES)) {
    const fetchedAt = k === 'osm' ? osmSnapshot : s.fetchedAt;
    const r = await one(
      `insert into neighborhood_data_sources (id, "sourceKey", name, provider, "sourceUrl", license, "lastFetchedAt", "isActive", "updatedAt")
       values (gen_random_uuid(), $1, $2, $3, $4, $5, $6, true, now())
       on conflict ("sourceKey") do update set name = excluded.name
       returning id, (xmax = 0) inserted`,
      [s.sourceKey, s.name, s.provider, s.sourceUrl, s.license, fetchedAt],
    );
    ids[k] = r.id;
    report.steps.sources = { ...(report.steps.sources ?? {}), [s.sourceKey]: r.inserted ? 'inserted' : 'exists' };
  }
  ids.elif = (await one(`select id from neighborhood_data_sources where "sourceKey" = 'OPENSTREETMAP'`))?.id;
  return ids;
}

async function stepMapping() {
  const v = await one(`select version from poi_category_mapping_versions where version = $1`, [MAPPING_VERSION]);
  if (!v) {
    await exec(
      `insert into poi_category_mapping_versions (version, "isActive", description)
       values ($1, false, $2)`,
      [MAPPING_VERSION, `FAZ 7 Paket 1: ${MAPPING.length} ham kategori → 5 POI analiz kategorisi + NOT_IN_INDEX`],
    );
    for (const [raw, cat, st, tags, desc] of MAPPING) {
      await exec(
        `insert into poi_category_mappings (version, "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [MAPPING_VERSION, raw, cat, st, cat !== 'NOT_IN_INDEX', tags, desc],
      );
    }
  }
  // Yayımlanmış sürüm koddaki tanımla birebir aynı olmalı (sürüm değişmez).
  const rows = await q(
    `select "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description
     from poi_category_mappings where version = $1 order by 1`,
    [MAPPING_VERSION],
  );
  const want = [...MAPPING]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([raw, cat, st, tags, desc]) => [raw, cat, st, cat !== 'NOT_IN_INDEX', tags, desc]);
  const got = rows.map((r) => [r.rawCategory, r.analysisCategory, r.serviceType, r.includeInIndex, r.osmTags, r.description]);
  if (JSON.stringify(want) !== JSON.stringify(got))
    report.problems.push(`${MAPPING_VERSION} veritabanındaki tanımdan farklı; yeni sürüm gerekir`);
  const active = await one(`select version from poi_category_mapping_versions where "isActive"`);
  if (!active)
    await exec(`update poi_category_mapping_versions set "isActive" = true where version = $1`, [MAPPING_VERSION]);
  else if (active.version !== MAPPING_VERSION)
    report.problems.push(`Başka bir eşleme sürümü etkin: ${active.version}`);
  report.steps.mapping = { version: MAPPING_VERSION, rows: rows.length, created: !v };
}

// --- 2) Mahalle sınırları ---------------------------------------------------
async function stepBoundaries(kbbGeojson, kbbListCsv) {
  const g = JSON.parse(kbbGeojson);
  await q(`create temp table kbb (fid int primary key, name text, nn text, geom geometry(MultiPolygon, 4326)) on commit drop`);
  let fid = 0;
  for (const f of g.features) {
    fid++;
    await exec(
      `insert into kbb values ($1, $2, poi_normalize_name($2),
         ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON($3)), 4326)), 3)))`,
      [fid, f.properties.ADI_NUMARA, JSON.stringify(f.geometry)],
    );
  }
  const list = parseCsv(kbbListCsv);
  await q(`create temp table kbb_list (ilce text, mahalle text, turu text, nilce text, nmahalle text) on commit drop`);
  for (const r of list)
    await exec(
      `insert into kbb_list values ($1,$2,$3,poi_normalize_name($1),poi_normalize_name($2))`,
      [r.ILCE, r.MAHALLE, r.MAHALLE_TURU],
    );
  await q(`analyze kbb`);
  await q(`analyze kbb_list`);
  const src = await one(`select count(*)::int n, count(*) filter (where not ST_IsValid(geom))::int invalid,
    count(*) filter (where ST_IsEmpty(geom))::int empty from kbb`);
  report.steps.boundaries = { kbbFeatures: src.n, kbbInvalidAfterMakeValid: src.invalid, kbbEmpty: src.empty, kbbList: list.length };

  await q(`create temp table pilot on commit drop as
    select n.id, n.name, poi_normalize_name(n.name) nn, d.id did, d.name dname, poi_normalize_name(d.name) ndname,
      b.id bid, b.source bsource, b.geometry bgeom
    from neighborhoods n join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
    left join neighborhood_boundaries b on b."neighborhoodId" = n.id
    where c.name = ${lit(PILOT.city)} and d.name = any(${lit(PILOT.districts)})`);
  await q(`analyze pilot`);

  // Aday: aynı normalize ad + belediye listesinde aynı ilçede kayıtlı + ilçe
  // (geoBoundaries ADM2) ile örtüşen belediye poligonu; en büyük örtüşme payı.
  await q(`create temp table kbb_match on commit drop as
    select p.id, p.dname, p.name, x.fid, x.share, x.ncand,
      (select l.turu from kbb_list l where l.nilce = p.ndname and l.nmahalle = p.nn limit 1) turu,
      exists (select 1 from kbb_list l where l.nilce = p.ndname and l.nmahalle = p.nn) in_list
    from pilot p
    left join lateral (
      select z.fid, z.share, count(*) filter (where z.share >= 0.25) over () ncand from (
        select k.fid, ST_Area(ST_Intersection(k.geom, a.geom)::geography) / ST_Area(k.geom::geography) share
        from kbb k join admin_boundaries a on a.level = 'ADM2' and a."isActive" and a."districtId" = p.did
        where k.nn = p.nn and ST_Intersects(k.geom, a.geom)) z
      order by z.share desc limit 1) x on true`);
  await q(`analyze kbb_match`);
  const m = await one(`select count(*)::int total, count(fid)::int matched, count(*) filter (where in_list)::int in_list,
      count(*) filter (where ncand <> 1)::int multi, min(share)::float8 min_share from kbb_match`);
  report.steps.boundaries.pilotCatalog = m.total;
  report.steps.boundaries.pilotMatchedToKbb = m.matched;
  report.steps.boundaries.pilotInKbbList = m.in_list;
  report.steps.boundaries.multiCandidate = m.multi;
  report.steps.boundaries.minAdm2Share = m.min_share;
  if (m.matched !== m.total) report.problems.push('Belediye poligonu bulunamayan pilot mahalle var');
  if (m.in_list !== m.total) report.problems.push('Belediye listesinde olmayan pilot mahalle var');
  if (m.multi) report.problems.push('Birden çok belediye poligon adayı olan pilot mahalle var');

  const before = await one(`select count(*)::int n from neighborhood_boundaries`);
  const inserted = await exec(`
    insert into neighborhood_boundaries (id, "neighborhoodId", "osmFeatureId", geometry, source, "sourceLicense", "lastVerifiedAt", "updatedAt")
    select gen_random_uuid(), p.id,
      'konya-kbb:mahalleler-2024:' || poi_normalize_name(p.dname) || ':' || replace(p.nn, ' ', '-'),
      k.geom, 'Konya Büyükşehir Belediyesi Açık Veri (Konya Mahalleleri 2024)', 'CC-BY-4.0', $1::timestamptz, now()
    from pilot p join kbb_match km on km.id = p.id join kbb k on k.fid = km.fid
    where p.bid is null and km.ncand = 1 and km.share >= 0.25
    on conflict ("neighborhoodId") do nothing`, [SOURCES.kbb.fetchedAt]);
  report.steps.boundaries.inserted = inserted;
  report.steps.boundaries.before = before.n;

  // Pilot doğrulama öznitelikleri: belediye poligonuyla IoU (yalnız OSM
  // poligonları için anlamlı), ADM2 payı, mahalle türü, komşu çakışması.
  await q(`create temp table pilot_attr on commit drop as
    select b.id bid, b."neighborhoodId", b.source,
      km.turu, round(km.share::numeric, 4) adm2_share,
      case when b.source = 'OpenStreetMap' then round((ST_Area(ST_Intersection(b.geometry, k.geom)::geography)
        / nullif(ST_Area(ST_Union(b.geometry, k.geom)::geography), 0))::numeric, 4) end kbb_iou,
      (select round(coalesce(sum(ST_Area(ST_Intersection(b.geometry, o.geometry)::geography)), 0)::numeric
         / ST_Area(b.geometry::geography)::numeric, 4)
        from neighborhood_boundaries o join pilot po on po.id = o."neighborhoodId"
        where o.id <> b.id and ST_Intersects(b.geometry, o.geometry)
          and ST_Relate(b.geometry, o.geometry, '2********')) overlap_share,
      k.name kbb_name
    from neighborhood_boundaries b join kbb_match km on km.id = b."neighborhoodId" join kbb k on k.fid = km.fid`);
  await q(`analyze pilot_attr`);
  const pa = await one(`select count(*)::int n, min(kbb_iou)::float8 min_iou,
      percentile_cont(0.5) within group (order by kbb_iou)::float8 med_iou,
      count(*) filter (where kbb_iou < 0.95)::int iou_lt_095,
      count(*) filter (where overlap_share > 0.01)::int overlap_gt_1pct,
      max(overlap_share)::float8 max_overlap,
      count(*) filter (where turu = 'KIRSAL MAHALLE')::int rural from pilot_attr`);
  report.steps.boundaries.pilotValidation = pa;

  // Tüm sınırlar: jeodezik alan + kalite bayrakları (deterministik).
  await q(`create temp table nb_flags on commit drop as
    select b.id,
      ST_Area(b.geometry::geography) area,
      array_remove(array[
        case when b.source <> 'OpenStreetMap' then 'SOURCE_MUNICIPAL' end,
        case when a.geom is null then 'NO_ADM2_REFERENCE'
             when not ST_Covers(a.geom, ST_PointOnSurface(b.geometry)) then 'POINT_OUTSIDE_OWN_ADM2' end,
        case when pa.kbb_iou < 0.95 then 'KBB_IOU_LT_0_95' end,
        case when pa.overlap_share > 0.01 then 'OVERLAPS_NEIGHBOR_GT_1PCT' end,
        case when pa.turu = 'KIRSAL MAHALLE' then 'RURAL_NEIGHBORHOOD' end
      ], null) flags,
      case when pa.bid is not null then jsonb_strip_nulls(jsonb_build_object(
        'pilot', true, 'kbbName', pa.kbb_name, 'kbbMahalleTuru', pa.turu, 'adm2Share', pa.adm2_share,
        'kbbIou', pa.kbb_iou, 'pilotOverlapShare', pa.overlap_share,
        'validatedBy', 'konya-kbb:mahalleler-2024')) end attrs
    from neighborhood_boundaries b
    join neighborhoods n on n.id = b."neighborhoodId"
    left join admin_boundaries a on a.level = 'ADM2' and a."isActive" and a."districtId" = n."districtId"
    left join pilot_attr pa on pa.bid = b.id`);
  const upd = await exec(`update neighborhood_boundaries b
      set "areaM2" = f.area, "qualityFlags" = f.flags, "sourceAttributes" = f.attrs
    from nb_flags f where f.id = b.id and (b."areaM2" is distinct from f.area
      or b."qualityFlags" is distinct from f.flags or b."sourceAttributes" is distinct from f.attrs)`);
  report.steps.boundaries.attributeRowsUpdated = upd;
  report.steps.boundaries.flagCounts = await q(`select unnest("qualityFlags") flag, count(*)::int n
    from neighborhood_boundaries group by 1 order by 1`);
  report.steps.boundaries.pilotOutsideAdm2 = await q(`select n.name, d.name district, b."sourceAttributes"->>'adm2Share' adm2_share,
      b."sourceAttributes"->>'kbbIou' kbb_iou
    from neighborhood_boundaries b join neighborhoods n on n.id = b."neighborhoodId" join districts d on d.id = n."districtId"
    where 'POINT_OUTSIDE_OWN_ADM2' = any(b."qualityFlags") and (b."sourceAttributes"->>'pilot')::boolean order by 2, 1`);
}

// --- 3) POI'ler -------------------------------------------------------------
function osmCategory(t) {
  const priv = ['private', 'no'].includes(t.access);
  if (t.amenity && NEW_POI_CATEGORIES.has(t.amenity)) return t.amenity;
  if (t.emergency === 'ambulance_station') return 'ambulance_station';
  if (t.shop && NEW_POI_CATEGORIES.has(t.shop)) return t.shop;
  if (t.leisure === 'swimming_pool') return priv ? null : 'swimming_pool';
  if (t.leisure === 'garden') return priv ? null : 'garden';
  if (t.leisure && NEW_POI_CATEGORIES.has(t.leisure)) return t.leisure;
  if (t.landuse === 'recreation_ground' || t.landuse === 'village_green') return t.landuse;
  if (t.railway === 'tram_stop') return 'tram_stop';
  if (t.railway === 'station' || t.railway === 'halt') return 'rail_station';
  if (t.highway === 'bus_stop') return 'bus_stop';
  return null;
}

function ringGeometry(e) {
  if (e.type !== 'way' || !Array.isArray(e.geometry) || e.geometry.length < 4) return null;
  const c = e.geometry.map((p) => [p.lon, p.lat]);
  const [a, b] = [c[0], c[c.length - 1]];
  if (a[0] !== b[0] || a[1] !== b[1]) return null;
  return JSON.stringify({ type: 'Polygon', coordinates: [c] });
}

async function stepPois(src, osm, greenById, afterInsert) {
  const s = (report.steps.pois = {});
  s.before = await q(`select src."sourceKey", count(*)::int n from neighborhood_pois p
    join neighborhood_data_sources src on src.id = p."sourceId" group by 1 order by 1`);

  // 3a. Yeni kategoriler (pilot kutusu) — ayrı kaynak, ham OSM etiketleriyle.
  const seen = new Map();
  const skipped = { noCategory: 0, duplicateElement: 0, privateOrNoAccess: 0 };
  for (const e of osm.elements) {
    const id = `${e.type}/${e.id}`;
    const t = e.tags ?? {};
    const cat = osmCategory(t);
    if (!cat) {
      if (['private', 'no'].includes(t.access) && (t.leisure === 'swimming_pool' || t.leisure === 'garden'))
        skipped.privateOrNoAccess++;
      else skipped.noCategory++;
      continue;
    }
    if (seen.has(id)) {
      skipped.duplicateElement++;
      continue;
    }
    const lat = e.lat ?? e.center?.lat;
    const lon = e.lon ?? e.center?.lon;
    if (lat == null || lon == null) continue;
    seen.set(id, { id, cat, t, lat, lon, type: e.type, geom: greenById.get(id) ?? null });
  }
  let inserted = 0;
  for (const r of seen.values()) {
    const name = (r.t.name ?? r.t['name:tr'] ?? '').trim();
    inserted += await exec(
      `insert into neighborhood_pois (id, "sourceId", "externalId", category, name, address, latitude, longitude,
         "isActive", "lastVerifiedAt", "updatedAt", "normalizedName", geometry, "sourceAttributes")
       values (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, true, $8::timestamptz, now(), poi_normalize_name($4),
         case when $9::text is null then null else ST_SetSRID(ST_GeomFromGeoJSON($9), 4326) end, $10)
       on conflict ("sourceId", "externalId") do nothing`,
      [
        src.osm, r.id, r.cat, name,
        [r.t['addr:street'], r.t['addr:housenumber']].filter(Boolean).join(' ') || null,
        r.lat, r.lon, osm.snapshot, r.geom,
        { osmType: r.type, osmTags: r.t, overpassSnapshot: osm.snapshot },
      ],
    );
  }
  s.newCategoryElements = seen.size;
  s.inserted = inserted;
  s.skipped = skipped;
  s.insertedByCategory = await q(`select category, count(*)::int n, count(geometry)::int with_area,
      count(*) filter (where name = '')::int unnamed
    from neighborhood_pois where "sourceId" = $1 group by 1 order by 2 desc`, [src.osm]);
  await afterInsert();

  // 3b. Mevcut (Elif) pilot POI'lerine güncel OSM etiketleri. Ham alanlar
  // değişmez; yalnız "sourceAttributes" doldurulur.
  const existingTags = new Map();
  for (const e of osm.elements) existingTags.set(`${e.type}/${e.id}`, e);
  await q(`create temp table osm_now (externalId text primary key, tags jsonb) on commit drop`);
  for (const [id, e] of existingTags) await exec(`insert into osm_now values ($1, $2)`, [id, e.tags ?? {}]);
  await q(`analyze osm_now`);
  // area/2N kayıtları için etiket kaynağı way/N'dir.
  const enrichFrom = `case when split_part(p."externalId", '/', 1) = 'area' and split_part(p."externalId", '/', 2)::bigint % 2 = 0
      then 'way/' || (split_part(p."externalId", '/', 2)::bigint / 2) else p."externalId" end`;
  const enrichValue = `coalesce(p."sourceAttributes", '{}'::jsonb) || jsonb_build_object('osmType', split_part(p."externalId", '/', 1),
      'osmTags', o.tags, 'overpassSnapshot', $2::text, 'tagsFrom', o.externalId)`;
  s.enrichedExisting = await exec(`update neighborhood_pois p set "sourceAttributes" = ${enrichValue}
    from osm_now o where p."sourceId" = $1 and o.externalId = ${enrichFrom}
      and p."sourceAttributes" is distinct from ${enrichValue}`, [src.elif, osm.snapshot]);
  // Güncellik: Elif'in pilot kutusundaki kayıtlarından kaçı bugün OSM'de yok?
  const bbox = osm.bbox;
  s.currency = await one(`select count(*)::int elif_in_bbox,
      count(*) filter (where o.externalId is not null)::int still_in_osm,
      count(*) filter (where o.externalId is null)::int not_found_now,
      count(*) filter (where split_part(p."externalId", '/', 1) = 'area')::int area_records
    from neighborhood_pois p left join osm_now o on o.externalId = case when split_part(p."externalId", '/', 1) = 'area'
        and split_part(p."externalId", '/', 2)::bigint % 2 = 0
      then 'way/' || (split_part(p."externalId", '/', 2)::bigint / 2) else p."externalId" end
    where p."sourceId" = $1 and p.latitude between $2 and $3 and p.longitude between $4 and $5`,
    [src.elif, bbox[0], bbox[2], bbox[1], bbox[3]]);
  s.currency.inOsmNowNotInElif = (await one(`select count(*)::int n from osm_now o
    where (o.tags->>'amenity') = any($2) and not exists (select 1 from neighborhood_pois p where p."sourceId" = $1 and p."externalId" = o.externalId)`,
    [src.elif, ['place_of_worship', 'school', 'pharmacy', 'fuel', 'atm', 'bank', 'hospital', 'clinic', 'police', 'post_office',
      'university', 'kindergarten', 'library', 'fire_station', 'charging_station', 'doctors']])).n;

  // 3c. Ad normalizasyonu (tüm kayıtlar).
  // Yer tutucu adlar karşılaştırmada kullanılmaz (normalizedName = NULL).
  const nnExpr = `case when name ~ ${lit(PLACEHOLDER_NAME_RE)} then null else poi_normalize_name(name) end`;
  s.normalizedNameUpdated = await exec(`update neighborhood_pois set "normalizedName" = ${nnExpr}
    where "normalizedName" is distinct from ${nnExpr}`);
  s.placeholderNames = (await one(`select count(*)::int n from neighborhood_pois where name ~ ${lit(PLACEHOLDER_NAME_RE)}`)).n;

  // 3d. Pilot kutusunda mahallesi boş POI → onu içeren en küçük mahalle
  // poligonu (SpatialQueryService ile aynı kural). İz: sourceAttributes.
  s.neighborhoodAssigned = await exec(`update neighborhood_pois p set "neighborhoodId" = x.nid,
      "sourceAttributes" = coalesce(p."sourceAttributes", '{}'::jsonb) || jsonb_build_object(
        'neighborhoodAssignedBy', ${lit(METHOD_VERSION)}, 'neighborhoodAssignedFrom', x.bsource)
    from (select p2.id, bb."neighborhoodId" nid, bb.source bsource
          from neighborhood_pois p2
          left join lateral (select b."neighborhoodId", b.source from neighborhood_boundaries b
            where ST_Covers(b.geometry, p2.location::geometry) order by ST_Area(b.geometry) limit 1) bb on true
          where p2."neighborhoodId" is null and p2.latitude between $1 and $2 and p2.longitude between $3 and $4) x
    where x.id = p.id and x.nid is not null`, [bbox[0], bbox[2], bbox[1], bbox[3]]);

  // 3e. Kalite bayrakları (deterministik; sütun bu pakete aittir).
  await q(`create temp table name_freq on commit drop as
    select category, coalesce("normalizedName", '') nn, count(*)::int n from neighborhood_pois
    where not coalesce("sourceAttributes" ? 'supplement', false) group by 1, 2`);
  await q(`create temp table shared_coord on commit drop as
    select latitude, longitude from neighborhood_pois group by 1, 2 having count(*) > 1`);
  // Geçici tablolarda istatistik yoktur; planlayıcı iç içe döngüye düşmesin.
  await q(`analyze name_freq`);
  await q(`analyze shared_coord`);
  await q(`create temp table poi_flags on commit drop as
    select p.id, array_remove(array[
      case when p.name = '' then 'NAME_MISSING' end,
      case when p.name ~ ${lit(PLACEHOLDER_NAME_RE)} then 'NAME_PLACEHOLDER' end,
      case when p."normalizedName" = any(${lit([...GENERIC_NAMES])}) or length(coalesce(p."normalizedName", '')) between 1 and 2
             or p."normalizedName" ~ '^[0-9 ]+$' then 'GENERIC_NAME' end,
      case when p."normalizedName" is not null and f.n >= ${lit(DEDUP.nonUniqueFrequency)} then 'NON_UNIQUE_NAME' end,
      case when sc.latitude is not null then 'SHARED_COORDINATE' end,
      case when p."neighborhoodId" is null then 'NO_NEIGHBORHOOD' end,
      case when p."neighborhoodId" is not null and b.id is not null and not ST_Covers(b.geometry, p.location::geometry)
             and not ST_DWithin(b.geometry::geography, p.location, 25) then 'NEIGHBORHOOD_ID_OUTSIDE_POLYGON' end,
      -- ≈1 km: 0.009° (enlem ≈1,0 km, Türkiye boylamında ≈0,7–0,8 km). Jeodezik
      -- mesafe 256 bin köşeli ülke poligonunda satır başına saniyeler sürer.
      case when not ST_Intersects(t.geom, p.location::geometry)
             and not ST_DWithin(t.geom, p.location::geometry, 0.009) then 'OUTSIDE_TURKEY_GT_1KM' end
    ], null) flags
    from neighborhood_pois p
    left join name_freq f on f.category = p.category and f.nn = coalesce(p."normalizedName", '')
    left join shared_coord sc on sc.latitude = p.latitude and sc.longitude = p.longitude
    left join neighborhood_boundaries b on b."neighborhoodId" = p."neighborhoodId"
    cross join (select geom from admin_boundaries where level = 'ADM0' and "isActive" limit 1) t`);
  s.flagsUpdated = await exec(`update neighborhood_pois p set "qualityFlags" = f.flags
    from poi_flags f where f.id = p.id and p."qualityFlags" is distinct from f.flags`);
  s.flagCounts = await q(`select unnest("qualityFlags") flag, count(*)::int n from neighborhood_pois group by 1 order by 1`);
}

// --- 3a2. Belediye tesis katmanları (CC BY 4.0): OSM'de eksik kalanlar ------
// Acil sağlık istasyonları (ASHİ) OSM'de neredeyse yok (27'nin 2'si); parkların
// %44'ü OSM'de 250 m içinde karşılıksız. Yalnız pilot + 3 km tampon.
// lastVerifiedAt = kaynağın yayın/güncelleme tarihi (CKAN last_modified), indirme tarihi değil.
const KBB_DATASETS = {
  parks: { dataset: 'parklar', url: 'https://acikveri.konya.bel.tr/dataset/parklar', resourceModified: '2023-11-02T09:01:29Z' },
  ambulance: { dataset: 'acil-saglik-hizmetleri', url: 'https://acikveri.konya.bel.tr/dataset/acil-saglik-hizmetleri',
    resourceModified: '2025-05-09T07:02:04Z' },
};
async function stepKbbFacilities(src, parksGeojson, ambulanceGeojson) {
  const s = (report.steps.kbbFacilities = {});
  await q(`create temp table pilot_buf on commit drop as
    select ST_Buffer(ST_Union(b.geometry)::geography, ${lit(DEDUP.pilotBufferM)})::geometry g
    from neighborhood_boundaries b join neighborhoods n on n.id = b."neighborhoodId"
    join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
    where c.name = ${lit(PILOT.city)} and d.name = any(${lit(PILOT.districts)})`);
  const rows = [];
  for (const f of JSON.parse(parksGeojson).features) {
    const p = f.properties;
    const nn = (p.POI_ADI ?? '').toLocaleLowerCase('tr');
    rows.push({ id: `kbb/parklar/${p.POI_ID}`, cat: nn === 'çocuk parkı' ? 'playground' : 'park', p, g: f.geometry, ds: KBB_DATASETS.parks });
  }
  for (const f of JSON.parse(ambulanceGeojson).features)
    rows.push({ id: `kbb/acil-saglik-2024/${f.properties.POI_ID}`, cat: 'ambulance_station', p: f.properties, g: f.geometry,
      ds: KBB_DATASETS.ambulance });
  let inserted = 0;
  let outside = 0;
  for (const r of rows) {
    const [lon, lat] = r.g.coordinates;
    const n = await exec(
      `insert into neighborhood_pois (id, "sourceId", "externalId", category, name, address, latitude, longitude,
         "isActive", "lastVerifiedAt", "updatedAt", "normalizedName", "sourceAttributes")
       select gen_random_uuid(), $1, $2, $3, $4::text, null, $5::float8, $6::float8, true, $7::timestamptz, now(), poi_normalize_name($4::text), $8
       where ST_Covers((select g from pilot_buf), ST_SetSRID(ST_MakePoint($6::float8, $5::float8), 4326))
       on conflict ("sourceId", "externalId") do nothing`,
      [src.kbb, r.id, r.cat, (r.p.POI_ADI ?? '').trim(), lat, lon, r.ds.resourceModified,
        { kbbDataset: r.ds.dataset, kbbResourceUrl: r.ds.url, kbbResourceModified: r.ds.resourceModified,
          fetchedAt: SOURCES.kbb.fetchedAt, kbbProperties: r.p }],
    );
    inserted += n;
    if (!n && !(await one(`select 1 x from neighborhood_pois where "sourceId" = $1 and "externalId" = $2`, [src.kbb, r.id])))
      outside++;
  }
  s.read = rows.length;
  s.inserted = inserted;
  s.outsidePilotBuffer = outside;
  s.byCategory = await q(`select category, count(*)::int n from neighborhood_pois where "sourceId" = $1 group by 1 order by 1`, [src.kbb]);
}

// --- 3f. Tekrar tespiti ve tekilleştirme ------------------------------------
async function stepDedup() {
  const s = (report.steps.dedup = {});
  await q(`create temp table cand on commit drop as
    select a.id a_id, b.id b_id, a.category a_cat, b.category b_cat, ma."serviceType" service_type,
      split_part(a."externalId", '/', 1) a_type, split_part(b."externalId", '/', 1) b_type,
      a."normalizedName" nn, ST_Distance(a.location, b.location) d,
      ('NON_UNIQUE_NAME' = any(a."qualityFlags") or 'GENERIC_NAME' = any(a."qualityFlags")
        or 'NON_UNIQUE_NAME' = any(b."qualityFlags") or 'GENERIC_NAME' = any(b."qualityFlags")) non_unique,
      (a.geometry is not null and ST_Covers(a.geometry, b.location::geometry))
        or (b.geometry is not null and ST_Covers(b.geometry, a.location::geometry)) contained
    from neighborhood_pois a
    join poi_category_mappings ma on ma.version = ${lit(MAPPING_VERSION)} and ma."rawCategory" = a.category
    join neighborhood_pois b on b.id > a.id and b."isActive" and ST_DWithin(a.location, b.location, ${lit(DEDUP.searchM)})
    join poi_category_mappings mb on mb.version = ${lit(MAPPING_VERSION)} and mb."rawCategory" = b.category and mb."serviceType" = ma."serviceType"
    where a."isActive" and a."normalizedName" is not null and a."normalizedName" = b."normalizedName"
      -- Belediye sicili kendi içinde benzersiz POI_ID taşır; "Yeşil Alan" gibi
      -- genel etiketli iki belediye kaydı aynı tesis sayılmaz.
      and not (a."externalId" like 'kbb/%' and b."externalId" like 'kbb/%')
      -- Paket 2 resmî ekleri: eşleştirme kararını supplement betiği verir.
      and not coalesce(a."sourceAttributes" ? 'supplement', false) and not coalesce(b."sourceAttributes" ? 'supplement', false)`);
  await q(`alter table cand add column level text, add column rule text, add column identity boolean not null default false,
    add column fixed boolean not null default false`);
  // Kimlik çiftleri: area/2N ↔ way/N (aynı kaynak, aynı kategori).
  s.identityPairs = await exec(`insert into cand (a_id, b_id, a_cat, b_cat, service_type, a_type, b_type, nn, d, non_unique, contained, identity, fixed)
    select least(a.id, w.id), greatest(a.id, w.id), a.category, w.category, m."serviceType",
      case when a.id < w.id then 'area' else 'way' end, case when a.id < w.id then 'way' else 'area' end,
      coalesce(w."normalizedName", a."normalizedName"), ST_Distance(a.location, w.location), false, false, true, true
    from neighborhood_pois a
    join neighborhood_pois w on w."sourceId" = a."sourceId" and w.category = a.category
      and w."externalId" = 'way/' || (split_part(a."externalId", '/', 2)::bigint / 2)
    join poi_category_mappings m on m.version = ${lit(MAPPING_VERSION)} and m."rawCategory" = a.category
    where a."externalId" like 'area/%' and split_part(a."externalId", '/', 2)::bigint % 2 = 0`);
  await exec(`update cand set level = 'CERTAIN', rule = 'osm-area-record-of-way' where identity`);
  // Kaynaklar arası: belediye noktası, aynı hizmet türündeki bir OSM alan
  // geometrisinin içinde (CERTAIN) veya ≤20 m yakınında (PROBABLE). En küçük alan.
  s.crossSourcePairs = await exec(`insert into cand (a_id, b_id, a_cat, b_cat, service_type, a_type, b_type, nn, d, non_unique, contained, identity, fixed,
      level, rule)
    select least(k.id, o.id), greatest(k.id, o.id), k.category, o.category, mk."serviceType",
      case when k.id < o.id then 'kbb' else split_part(o."externalId", '/', 1) end,
      case when k.id < o.id then split_part(o."externalId", '/', 1) else 'kbb' end,
      coalesce(o."normalizedName", k."normalizedName"), o.dist, true, o.inside, false, true,
      case when o.inside then 'CERTAIN' else 'PROBABLE' end,
      case when o.inside then 'cross-source-point-inside-area' else 'cross-source-point-near-area-20m' end
    from neighborhood_pois k
    join poi_category_mappings mk on mk.version = ${lit(MAPPING_VERSION)} and mk."rawCategory" = k.category
    join lateral (
      select o.id, o.category, o."externalId", o."normalizedName",
        ST_Covers(o.geometry, k.location::geometry) inside, ST_Distance(o.geometry::geography, k.location) dist
      from neighborhood_pois o
      join poi_category_mappings mo on mo.version = ${lit(MAPPING_VERSION)} and mo."rawCategory" = o.category
        and mo."serviceType" = mk."serviceType"
      where o.geometry is not null and o."externalId" not like 'kbb/%'
        and ST_DWithin(o.geometry::geography, k.location, ${lit(DEDUP.crossSourceNearAreaM)})
      order by (not ST_Covers(o.geometry, k.location::geometry)), ST_Area(o.geometry) limit 1) o on true
    where k."externalId" like any(array['kbb/parklar/%', 'kbb/acil-saglik-2024/%'])`);
  // Aynı çift ad kuralıyla da gelmişse kimlik / kaynaklar arası kural geçerlidir.
  await exec(`delete from cand c using cand i where i.fixed and not c.fixed and c.a_id = i.a_id and c.b_id = i.b_id`);
  await q(`analyze cand`);
  // Kurallar. Ad tabanlı adaylar: aynı normalize ad + aynı hizmet türü.
  // "nokta↔alan": biri node, diğeri way/area/relation.
  const nodeVsArea = `((a_type in ('node', 'kbb')) <> (b_type in ('node', 'kbb')))`;
  await exec(`update cand set level = 'CERTAIN', rule = 'unique-name+node/area+<=50m'
    where level is null and not non_unique and a_cat = b_cat and ${nodeVsArea} and d <= $1`, [DEDUP.certainM]);
  await exec(`update cand set level = 'CERTAIN', rule = 'name+point-inside-area'
    where level is null and contained and a_cat = b_cat`);
  await exec(`update cand set level = 'PROBABLE', rule = 'unique-name+node/area+50-100m'
    where level is null and not non_unique and a_cat = b_cat and ${nodeVsArea} and d <= $1`, [DEDUP.probableNodeAreaM]);
  await exec(`update cand set level = 'PROBABLE', rule = 'unique-name+same-element-class+<=25m'
    where level is null and not non_unique and a_cat = b_cat and not ${nodeVsArea} and d <= $1`, [DEDUP.probableSameTypeM]);
  await exec(`update cand set level = 'PROBABLE', rule = 'generic-name+node/area+<=25m'
    where level is null and non_unique and a_cat = b_cat and ${nodeVsArea} and d <= $1`, [DEDUP.probableGenericM]);
  await exec(`update cand set level = 'PROBABLE', rule = 'cross-category-same-service+unique-name+<=50m'
    where level is null and a_cat <> b_cat and not non_unique and d <= $1`, [DEDUP.certainM]);
  await exec(`update cand set level = 'AMBIGUOUS', rule = 'other-same-name-within-100m' where level is null`);
  s.levels = await q(`select level, rule, count(*)::int n, round(avg(d)::numeric, 1) avg_m from cand group by 1, 2 order by 1, 2`);

  const before = await one(`select count(*)::int n from poi_duplicate_candidates`);
  s.candidatesUpserted = await exec(`
    insert into poi_duplicate_candidates (id, "poiAId", "poiBId", "distanceMeters", "matchScore", "matchReason", status, "updatedAt")
    select gen_random_uuid(), a_id, b_id, round(d::numeric, 2), null,
      jsonb_build_object('method', $1::text, 'level', level, 'rule', rule, 'normalizedName', nn,
        'serviceType', service_type, 'categories', jsonb_build_array(a_cat, b_cat),
        'elementTypes', jsonb_build_array(a_type, b_type), 'nonUniqueName', non_unique, 'identity', identity),
      case when level = 'CERTAIN' then 'CONFIRMED' else 'PENDING' end::"PoiDuplicateStatus", now()
    from cand
    on conflict ("poiAId", "poiBId") do update set
      "distanceMeters" = excluded."distanceMeters", "matchReason" = excluded."matchReason",
      status = excluded.status, "updatedAt" = now()
    where poi_duplicate_candidates."reviewedAt" is null
      and poi_duplicate_candidates."matchReason"->>'method' is not distinct from $1
      and (poi_duplicate_candidates."matchReason" is distinct from excluded."matchReason"
        or poi_duplicate_candidates.status is distinct from excluded.status
        or poi_duplicate_candidates."distanceMeters" is distinct from excluded."distanceMeters")`, [METHOD_VERSION]);
  s.candidatesBefore = before.n;
  s.statusCounts = await q(`select status::text, "matchReason"->>'level' level, count(*)::int n
    from poi_duplicate_candidates group by 1, 2 order by 1, 2`);

  // Kanonik seçim: CONFIRMED çiftlerin bağlı bileşenleri. Tercih: alan/bina
  // temsili; OSM'deki asıl nesne way'dir (way > relation > area > node),
  // eşitlikte en küçük id. Kayıt silinmez.
  const pairs = await q(`select "poiAId" a, "poiBId" b from poi_duplicate_candidates where status = 'CONFIRMED'`);
  const parent = new Map();
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  for (const { a, b } of pairs) {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent.set(ra, rb);
  }
  const members = [...parent.keys()];
  const info = new Map(
    (await q(`select id, case when "sourceAttributes" ? 'supplement' then 'official' else split_part("externalId", '/', 1) end t
      from neighborhood_pois where id = any($1::uuid[])`, [members])).map((r) => [r.id, r.t]),
  );
  // official: Paket 2'de eklenen resmî kayıt (supplement-neighborhood-services.mjs).
  const rank = { official: -1, way: 0, relation: 1, area: 2, node: 3, kbb: 4 };
  const groups = new Map();
  for (const m of members) {
    const r = find(m);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(m);
  }
  const desired = new Map(); // duplicate id -> canonical id
  for (const g of groups.values()) {
    g.sort((x, y) => (rank[info.get(x)] ?? 3) - (rank[info.get(y)] ?? 3) || (x < y ? -1 : 1));
    for (const d of g.slice(1)) desired.set(d, g[0]);
  }
  await q(`create temp table want_canon (id uuid primary key, canon uuid) on commit drop`);
  for (const [d, c] of desired) await exec(`insert into want_canon values ($1, $2)`, [d, c]);
  await q(`analyze want_canon`);
  s.revertedToCanonical = await exec(`update neighborhood_pois p set "isCanonical" = true, "canonicalPoiId" = null
    where not p."isCanonical" and not exists (select 1 from want_canon w where w.id = p.id)`);
  s.markedDuplicate = await exec(`update neighborhood_pois p set "isCanonical" = false, "canonicalPoiId" = w.canon
    from want_canon w where w.id = p.id and (p."isCanonical" or p."canonicalPoiId" is distinct from w.canon)`);
  s.groups = groups.size;
  s.nonCanonical = (await one(`select count(*)::int n from neighborhood_pois where not "isCanonical"`)).n;
  s.nonCanonicalByCategory = await q(`select category, count(*)::int n from neighborhood_pois
    where not "isCanonical" group by 1 order by 2 desc`);
}

// --- 4) Doğrulamalar --------------------------------------------------------
async function checks() {
  const c = report.checks;
  const pilot = await one(`select count(*)::int total, count(b.id)::int with_boundary
    from neighborhoods n join districts d on d.id = n."districtId" join cities ci on ci.id = d."cityId"
    left join neighborhood_boundaries b on b."neighborhoodId" = n.id
    where ci.name = $1 and d.name = any($2)`, [PILOT.city, PILOT.districts]);
  c.pilotBoundaryCoverage = pilot;
  if (pilot.total !== pilot.with_boundary) report.problems.push('Pilot mahalle sınır kapsamı eksik');
  const geom = await one(`select count(*) filter (where not ST_IsValid(geometry))::int invalid,
      count(*) filter (where geometry is null or ST_IsEmpty(geometry))::int empty,
      count(*) filter (where ST_SRID(geometry) <> 4326)::int bad_srid,
      count(*) - count(distinct md5(ST_AsEWKB(geometry)::text))::int duplicate_geometries
    from neighborhood_boundaries`);
  c.boundaryGeometry = geom;
  if (geom.invalid || geom.empty || geom.bad_srid) report.problems.push('Geçersiz/boş/SRID hatalı sınır geometrisi');
  const unmapped = await q(`select distinct category from neighborhood_pois p
    where not exists (select 1 from poi_category_mappings m where m.version = $1 and m."rawCategory" = p.category)`, [MAPPING_VERSION]);
  c.unmappedCategories = unmapped.map((r) => r.category);
  if (unmapped.length) report.problems.push(`Eşlenmemiş kategori: ${c.unmappedCategories.join(', ')}`);
  const canon = await one(`select count(*) filter (where not p."isCanonical" and not c."isCanonical")::int chains,
      count(*) filter (where not p."isCanonical" and c.id is null)::int dangling
    from neighborhood_pois p left join neighborhood_pois c on c.id = p."canonicalPoiId" where not p."isCanonical"`);
  c.canonicalIntegrity = canon;
  if (canon.chains || canon.dangling) report.problems.push('Kanonik zincir veya kopuk bağlantı var');
  const nonConfirmed = await one(`select count(*)::int n from neighborhood_pois p
    where not p."isCanonical" and not exists (select 1 from poi_duplicate_candidates d where d.status = 'CONFIRMED'
      and ((d."poiAId" = p.id and d."poiBId" = p."canonicalPoiId") or (d."poiBId" = p.id and d."poiAId" = p."canonicalPoiId")
        or d."poiAId" = p.id or d."poiBId" = p.id))`);
  c.duplicatesWithoutConfirmedEvidence = nonConfirmed.n;
  if (nonConfirmed.n) report.problems.push('Kanıtsız tekilleştirilmiş POI var');
}

async function main() {
  const t0 = Date.now();
  const kbbGeojson = readInput('kbbBoundaries');
  const kbbList = readInput('kbbList');
  const kbbParks = readInput('kbbParks');
  const kbbAmbulance = readInput('kbbAmbulance');
  const parts = ['osmAmenity', 'osmHealthShop', 'osmLeisure', 'osmTransport'].map((k) => JSON.parse(readInput(k)));
  const green = JSON.parse(readInput('osmGreenGeometry'));
  const greenById = new Map();
  for (const e of green.elements) {
    const gj = ringGeometry(e);
    if (gj) greenById.set(`${e.type}/${e.id}`, gj);
  }
  const snapshots = [...new Set(parts.map((p) => p.osm3s.timestamp_osm_base))].sort();
  const osm = {
    elements: parts.flatMap((p) => p.elements),
    snapshot: snapshots[snapshots.length - 1],
    snapshots,
    bbox: [37.4149, 31.9283, 38.3443, 33.4724], // [güney, batı, kuzey, doğu]
  };
  report.inputs.osmSnapshots = snapshots;
  report.inputs.osmElements = osm.elements.length;
  report.inputs.greenPolygons = greenById.size;

  await client.connect();
  try {
    await client.query('begin isolation level repeatable read');
    await client.query('set local max_parallel_workers_per_gather = 0');
    const tables = await protectedTables();
    const fpBefore = await fingerprints(tables);
    const existingPoiIds = (await q(`select id from neighborhood_pois`)).map((r) => r.id);
    const rawBefore = await rawFingerprints(existingPoiIds);
    report.counts = {
      before: await one(`select (select count(*)::int from neighborhood_pois) pois,
        (select count(*)::int from neighborhood_boundaries) boundaries,
        (select count(*)::int from poi_duplicate_candidates) candidates,
        (select count(*)::int from neighborhood_demographics) demographics,
        (select count(*)::int from neighborhood_analyses) analyses`),
    };
    const timed = async (name, fn) => {
      const t = Date.now();
      await fn();
      (report.timings ??= {})[name] = (Date.now() - t) / 1000;
    };
    let src;
    await timed('sources', async () => (src = await stepSources(osm.snapshot)));
    await timed('mapping', stepMapping);
    await timed('boundaries', () => stepBoundaries(kbbGeojson, kbbList));
    await timed('pois', () => stepPois(src, osm, greenById, () => stepKbbFacilities(src, kbbParks, kbbAmbulance)));
    await timed('dedup', stepDedup);
    await timed('checks', checks);
    if (args['simulate-failure']) throw new Error('simulate-failure: yazmalardan sonra bilinçli hata');
    report.counts.after = await one(`select (select count(*)::int from neighborhood_pois) pois,
        (select count(*)::int from neighborhood_boundaries) boundaries,
        (select count(*)::int from poi_duplicate_candidates) candidates,
        (select count(*)::int from neighborhood_demographics) demographics,
        (select count(*)::int from neighborhood_analyses) analyses`);
    const fpAfter = await fingerprints(tables);
    const changed = tables.filter((t) => fpBefore[t] !== fpAfter[t]);
    report.checks.protectedTables = tables.length;
    report.checks.protectedTablesChanged = changed;
    for (const t of changed) report.problems.push(`Korunan tablonun içeriği değişti: ${t}`);
    const rawAfter = await rawFingerprints(existingPoiIds);
    report.checks.rawPoiFieldsUnchanged = rawBefore.pois === rawAfter.pois;
    report.checks.osmBoundariesUnchanged = rawBefore.osmBoundaries === rawAfter.osmBoundaries;
    if (!report.checks.rawPoiFieldsUnchanged) report.problems.push('Mevcut POI ham alanları değişti');
    if (!report.checks.osmBoundariesUnchanged) report.problems.push('Mevcut OSM sınırları değişti');
    report.seconds = (Date.now() - t0) / 1000;
    if (report.problems.length || !APPLY) {
      await client.query('rollback');
      report.committed = false;
    } else {
      await client.query('commit');
      report.committed = true;
    }
  } catch (e) {
    await client.query('rollback').catch(() => {});
    report.problems.push(`Hata: ${e.message}`);
    report.committed = false;
  }
  report.finishedAt = new Date().toISOString();
  report.ok = report.problems.length === 0;
  if (args.report) writeFileSync(args.report, JSON.stringify(report, null, 1));
  console.log(JSON.stringify({
    ok: report.ok, mode: report.mode, target: report.target, committed: report.committed,
    problems: report.problems, seconds: report.seconds,
  }));
  await client.end();
  process.exit(report.ok ? 0 : 1);
}

main();
