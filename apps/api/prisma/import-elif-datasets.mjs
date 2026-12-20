// Elif'in veri arşivini (yuvaveriler/tumveriler.zip) YUVA şemasına aktarır.
//
// Kaynak: Elif'in pg_dump yedeğinden YALNIZCA coğrafi/afet tabloları geri
// yüklenmiş ayrı bir veritabanı (SOURCE_DATABASE_URL, örn. .../emlak_elif_import).
// Hedef: DATABASE_URL. Kullanıcı, ilan, proje, profil, favori, başvuru ve
// dosya tablolarına hiç yazılmaz; bu tabloların satır sayıları ve tam içerik
// parmak izleri transaction içinde önce/sonra karşılaştırılır, değişirse ROLLBACK yapılır.
//
//   node prisma/import-elif-datasets.mjs                 dry run: her şeyi tek transaction'da
//                                                        dener, doğrular, ROLLBACK eder
//   node prisma/import-elif-datasets.mjs --apply         aynı adımlar + COMMIT
//   --only=earthquakes,faults,country,boundaries,pois    yalnız seçilen veri setleri
//   --report=<file>                                      JSON raporu dosyaya da yaz
//   --confirm-target=<db>                                *_rehearsal dışındaki bir hedefe
//                                                        --apply için zorunlu (örn. emlak)
//
// Kurallar:
// - Elif'in mahalle UUID'leri aktarılmaz. Her mahalle hedef katalogda
//   TurkiyeAPI sourceId ile bulunur ve il/ilçe sourceId ile normalize ad da
//   eşleşmek zorundadır; eşleşmeyen sınır atlanır, eşleşmeyen POI mahallesiz
//   (neighborhoodId NULL) kalır. Hepsi raporlanır.
// - Veri kaynakları doğal anahtarla eşlenir (hazard: code, mahalle: sourceKey);
//   hedefte varsa hedefteki kayıt kullanılır ve değiştirilmez.
// - Idempotent: kaynak kimlikleri (AFAD eventID, USGS id, MTA OBJECTID,
//   OSM feature id) benzersiz anahtarlarla korunur; ON CONFLICT DO NOTHING ile
//   tekrar çalıştırma yeni satır eklemez, mevcut satırı da ezmez.
// - Puan, analiz veya demografi üretmez.
import { writeFileSync } from 'node:fs';
import pg from 'pg';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const arg = (name) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const reportPath = arg('report');
const confirmTarget = arg('confirm-target');
const DATASETS = ['earthquakes', 'faults', 'country', 'boundaries', 'pois'];
const only = arg('only')
  ? arg('only')
      .split(',')
      .map((s) => s.trim())
  : DATASETS;
const unknown = only.filter((d) => !DATASETS.includes(d));
if (unknown.length) fail(`Bilinmeyen veri seti: ${unknown.join(', ')}`);

// Elif'in yedeğinde doğrulanan sayılar (yuvaveriler/manifest.json ve
// YUVA-ELIF-VERI-INCELEME-VE-AKTARIM-RAPORU.md). Kaynak farklıysa durur.
const EXPECTED_SOURCE = {
  'earthquake_events/AFAD': 392246,
  'earthquake_events/USGS': 13458,
  fault_segments: 12965,
  hazard_country_boundaries: 1,
  neighborhood_boundaries: 12091,
  neighborhood_pois: 197255,
};

// Bu tablolara aktarım dokunmamalı: satır sayıları ve tam içerik parmak
// izleri (her satırın metninin md5'i) transaction içinde önce/sonra eşit olmalı.
const PROTECTED = [
  '_prisma_migrations',
  'users',
  'auth_sessions',
  'audit_logs',
  'properties',
  'property_images',
  'projects',
  'project_images',
  'favorites',
  'project_favorites',
  'agent_profiles',
  'developer_profiles',
  'agent_applications',
  'agent_application_documents',
  'agent_showcase_properties',
  'developer_showcase_projects',
  'developer_showcase_properties',
  'project_unit_types',
  'project_floor_plans',
  'stored_files',
  'cities',
  'districts',
  'neighborhoods',
  'admin_boundaries',
  'location_boundaries',
  'neighborhood_analyses',
  'neighborhood_demographics',
  'hazard_location_values',
  'property_hazard_assessments',
  'poi_duplicate_candidates',
];
const TARGET_TABLES = [
  'hazard_data_sources',
  'earthquake_events',
  'fault_segments',
  'hazard_country_boundaries',
  'neighborhood_data_sources',
  'neighborhood_boundaries',
  'neighborhood_pois',
];

function fail(message) {
  console.error(`HATA: ${message}`);
  process.exit(1);
}
const log = (m) => console.error(`[${new Date().toISOString()}] ${m}`);

if (!process.env.DATABASE_URL) fail('DATABASE_URL gerekli (hedef).');
if (!process.env.SOURCE_DATABASE_URL)
  fail(
    'SOURCE_DATABASE_URL gerekli (Elif yedeğinin geri yüklendiği ayrı veritabanı).',
  );

const dbInfo = (url) => {
  const u = new URL(url);
  return {
    host: `${u.hostname}:${u.port || 5432}`,
    db: decodeURIComponent(u.pathname.replace(/^\//, '')),
  };
};
const target = dbInfo(process.env.DATABASE_URL);
const source = dbInfo(process.env.SOURCE_DATABASE_URL);
if (target.host === source.host && target.db === source.db)
  fail('Kaynak ve hedef aynı veritabanı olamaz.');
if (['emlak', 'emlak_test'].includes(source.db))
  fail(
    `Kaynak "${source.db}" olamaz; Elif yedeğinin ayrı geri yüklendiği DB'yi verin.`,
  );
if (target.db === 'emlak_test')
  fail('emlak_test E2E veritabanıdır; aktarım hedefi olamaz.');
const isRehearsal = /_rehearsal$/.test(target.db);
if (apply && !isRehearsal && confirmTarget !== target.db)
  fail(
    `"${target.db}" prova veritabanı değil. --apply için --confirm-target=${target.db} gerekir.`,
  );

/** Türkçe duyarlı ad anahtarı: küçük harf, ASCII, noktalama yok. */
const key = (value) =>
  String(value ?? '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[ıi̇]/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[âà]/g, 'a')
    .replace(/[îì]/g, 'i')
    .replace(/[ûù]/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const src = new pg.Client({
  connectionString: process.env.SOURCE_DATABASE_URL,
});
const tgt = new pg.Client({ connectionString: process.env.DATABASE_URL });

const report = {
  mode: apply ? 'apply' : 'dry-run',
  source: source.db,
  target: target.db,
  datasets: only,
  startedAt: new Date().toISOString(),
  sourceCounts: {},
  mapping: {},
  dataSources: {},
  results: {},
  countsBefore: {},
  countsAfter: {},
  protectedFingerprintsChecked: 0,
  checks: {},
  problems: [],
  ok: false,
  committed: false,
};

async function tableCounts(client, tables) {
  const out = {};
  for (const t of tables) {
    const exists = await client.query(
      'select to_regclass($1) is not null as e',
      [`public.${t}`],
    );
    out[t] = exists.rows[0].e
      ? Number(
          (await client.query(`select count(*)::bigint as n from "${t}"`))
            .rows[0].n,
        )
      : null;
  }
  return out;
}

/** Tablonun tüm satırlarının içerik parmak izi (sıra bağımsız md5). */
async function tableFingerprints(client, tables) {
  const out = {};
  for (const t of tables) {
    const exists = await client.query(
      'select to_regclass($1) is not null as e',
      [`public.${t}`],
    );
    out[t] = exists.rows[0].e
      ? (
          await client.query(
            `select md5(coalesce(string_agg(md5(t::text), '' order by md5(t::text)), '')) as h from "${t}" t`,
          )
        ).rows[0].h
      : null;
  }
  return out;
}

async function checkSource() {
  const q = async (sql) => Number((await src.query(sql)).rows[0].n);
  const counts = {
    'earthquake_events/AFAD': await q(
      `select count(*) n from earthquake_events where provider = 'AFAD'`,
    ),
    'earthquake_events/USGS': await q(
      `select count(*) n from earthquake_events where provider = 'USGS'`,
    ),
    fault_segments: await q('select count(*) n from fault_segments'),
    hazard_country_boundaries: await q(
      'select count(*) n from hazard_country_boundaries',
    ),
    neighborhood_boundaries: await q(
      'select count(*) n from neighborhood_boundaries',
    ),
    neighborhood_pois: await q('select count(*) n from neighborhood_pois'),
  };
  report.sourceCounts = counts;
  for (const [k, expected] of Object.entries(EXPECTED_SOURCE))
    if (counts[k] !== expected)
      report.problems.push(
        `Kaynak ${k}: ${counts[k]} satır, beklenen ${expected}`,
      );
}

async function buildNeighborhoodMap() {
  const sql = `
    select n.id::text, n."sourceId" as sid, n.name, d."sourceId" as dsid, c."sourceId" as csid
    from neighborhoods n
    join districts d on d.id = n."districtId"
    join cities c on c.id = d."cityId"`;
  const [s, t] = await Promise.all([src.query(sql), tgt.query(sql)]);
  const bySid = new Map();
  for (const row of t.rows) {
    if (row.sid == null || row.sid <= 0) continue; // test fikstürleri (-1) ve sourceId'siz kayıtlar
    if (bySid.has(row.sid))
      bySid.set(row.sid, null); // hedefte tekrar eden sourceId: belirsiz
    else bySid.set(row.sid, row);
  }
  const map = new Map();
  const stats = {
    source: s.rowCount,
    target: t.rowCount,
    mapped: 0,
    noSourceId: 0,
    notInTarget: 0,
    ambiguous: 0,
    conflict: 0,
  };
  const conflicts = [];
  for (const row of s.rows) {
    if (row.sid == null || row.sid <= 0) {
      stats.noSourceId++;
      continue;
    }
    if (!bySid.has(row.sid)) {
      stats.notInTarget++;
      continue;
    }
    const hit = bySid.get(row.sid);
    if (!hit) {
      stats.ambiguous++;
      continue;
    }
    if (
      hit.dsid !== row.dsid ||
      hit.csid !== row.csid ||
      key(hit.name) !== key(row.name)
    ) {
      stats.conflict++;
      if (conflicts.length < 25)
        conflicts.push({
          sourceId: row.sid,
          elif: row.name,
          yuva: hit.name,
          elifDistrict: row.dsid,
          yuvaDistrict: hit.dsid,
        });
      continue;
    }
    map.set(row.id, hit.id);
    stats.mapped++;
  }
  report.mapping = {
    ...stats,
    method: 'sourceId + il/ilçe sourceId + normalize ad',
    conflictSamples: conflicts,
  };
  return map;
}

/** Kaynak veri kaynağı kaydını doğal anahtarla hedefe eşler (gerekirse ekler). */
async function mapHazardSource(code) {
  const s = await src.query(
    `select id::text, code, name, "sourceType"::text as "sourceType", "sourceUrl", "datasetVersion",
            "retrievedAt"::text as "retrievedAt_text", "licenseText", "usageNotes", checksum, metadata,
            "createdAt"::text as "createdAt_text", "updatedAt"::text as "updatedAt_text"
     from hazard_data_sources where code = $1`,
    [code],
  );
  if (!s.rowCount)
    throw new Error(`Kaynakta hazard_data_sources.code=${code} yok`);
  const row = s.rows[0];
  const t = await tgt.query(
    'select id::text from hazard_data_sources where code = $1',
    [code],
  );
  if (t.rowCount) {
    report.dataSources[code] = {
      action: 'existing',
      sourceId: row.id,
      targetId: t.rows[0].id,
    };
    return { from: row.id, to: t.rows[0].id };
  }
  const ins = await tgt.query(
    `insert into hazard_data_sources
       (id, code, name, "sourceType", "sourceUrl", "datasetVersion", "retrievedAt", "licenseText",
        "usageNotes", checksum, metadata, "createdAt", "updatedAt")
     values ($1, $2, $3, $4::"HazardDataSourceType", $5, $6, $7::timestamp, $8, $9, $10, $11::jsonb,
             $12::timestamp, $13::timestamp)
     on conflict (id) do nothing
     returning id::text`,
    [
      row.id,
      row.code,
      row.name,
      row.sourceType,
      row.sourceUrl,
      row.datasetVersion,
      row.retrievedAt_text,
      row.licenseText,
      row.usageNotes,
      row.checksum,
      row.metadata == null ? null : JSON.stringify(row.metadata),
      row.createdAt_text,
      row.updatedAt_text,
    ],
  );
  if (!ins.rowCount)
    throw new Error(`hazard_data_sources id çakışması (${code})`);
  report.dataSources[code] = {
    action: 'inserted',
    sourceId: row.id,
    targetId: row.id,
  };
  return { from: row.id, to: row.id };
}

async function mapNeighborhoodSource(sourceKey) {
  const s = await src.query(
    `select id::text, "sourceKey", name, provider, "sourceUrl", license, "isActive",
            "lastFetchedAt"::text as "lastFetchedAt", "createdAt"::text as "createdAt", "updatedAt"::text as "updatedAt"
     from neighborhood_data_sources where "sourceKey" = $1`,
    [sourceKey],
  );
  if (!s.rowCount)
    throw new Error(
      `Kaynakta neighborhood_data_sources.sourceKey=${sourceKey} yok`,
    );
  const row = s.rows[0];
  const t = await tgt.query(
    'select id::text from neighborhood_data_sources where "sourceKey" = $1',
    [sourceKey],
  );
  if (t.rowCount) {
    report.dataSources[sourceKey] = {
      action: 'existing',
      sourceId: row.id,
      targetId: t.rows[0].id,
    };
    return { from: row.id, to: t.rows[0].id };
  }
  const ins = await tgt.query(
    `insert into neighborhood_data_sources
       (id, "sourceKey", name, provider, "sourceUrl", license, "isActive", "lastFetchedAt", "createdAt", "updatedAt")
     values ($1, $2, $3, $4, $5, $6, $7, $8::timestamp, $9::timestamp, $10::timestamp)
     on conflict (id) do nothing
     returning id::text`,
    [
      row.id,
      row.sourceKey,
      row.name,
      row.provider,
      row.sourceUrl,
      row.license,
      row.isActive,
      row.lastFetchedAt,
      row.createdAt,
      row.updatedAt,
    ],
  );
  if (!ins.rowCount)
    throw new Error(`neighborhood_data_sources id çakışması (${sourceKey})`);
  report.dataSources[sourceKey] = {
    action: 'inserted',
    sourceId: row.id,
    targetId: row.id,
  };
  return { from: row.id, to: row.id };
}

/**
 * Kaynaktan id sırasıyla sayfa sayfa okur, her sayfayı jsonb olarak hedefe
 * tek INSERT ile yazar. transform null dönerse satır atlanır (sebebiyle).
 */
async function transfer({ name, select, insert, transform, batch }) {
  const res = { read: 0, inserted: 0, skippedExisting: 0, skipped: {} };
  let last = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const page = await src.query(
      `${select} and t.id > $1::uuid order by t.id limit ${batch}`,
      [last],
    );
    if (!page.rowCount) break;
    last = page.rows[page.rowCount - 1].id;
    res.read += page.rowCount;
    const rows = [];
    for (const row of page.rows) {
      const out = transform(row);
      if (typeof out === 'string')
        res.skipped[out] = (res.skipped[out] ?? 0) + 1;
      else rows.push(out);
    }
    if (rows.length) {
      const r = await tgt.query(
        `with ins as (${insert} returning 1) select count(*)::int as n from ins`,
        [JSON.stringify(rows)],
      );
      res.inserted += r.rows[0].n;
      res.skippedExisting += rows.length - r.rows[0].n;
    }
    if (res.read % (batch * 20) < batch)
      log(`${name}: ${res.read} okundu, ${res.inserted} eklendi`);
  }
  log(
    `${name}: bitti — ${res.read} okundu, ${res.inserted} eklendi, ${res.skippedExisting} zaten vardı`,
  );
  report.results[name] = res;
}

async function importEarthquakes() {
  const sources = {};
  for (const code of ['AFAD_EVENT_API', 'USGS_EARTHQUAKE_API']) {
    const m = await mapHazardSource(code);
    sources[m.from] = m.to;
  }
  await transfer({
    name: 'earthquake_events',
    batch: 5000,
    select: `select t.id::text, t."sourceId"::text as sid, t."externalId", t.provider::text,
               t."occurredAt"::text as "occurredAt", t.latitude::text, t.longitude::text,
               t."depthKm"::text as "depthKm", t.magnitude::text, t."magnitudeType", t."eventType",
               t."locationText", t."rawPayload", t."isReviewed", t."importedAt"::text as "importedAt",
               t."updatedAt"::text as "updatedAt"
             from earthquake_events t where t.provider in ('AFAD','USGS')`,
    transform: (r) =>
      sources[r.sid] ? { ...r, sid: sources[r.sid] } : 'bilinmeyen kaynak',
    insert: `insert into earthquake_events
               (id, "sourceId", "externalId", provider, "occurredAt", latitude, longitude, "depthKm",
                magnitude, "magnitudeType", "eventType", "locationText", "rawPayload", "isReviewed",
                "importedAt", "updatedAt")
             select r.id, r.sid, r."externalId", r.provider::"EarthquakeEventProvider", r."occurredAt",
                    r.latitude, r.longitude, r."depthKm", r.magnitude, r."magnitudeType", r."eventType",
                    r."locationText", r."rawPayload", coalesce(r."isReviewed", false), r."importedAt", r."updatedAt"
             from jsonb_to_recordset($1::jsonb) as r(
               id uuid, sid uuid, "externalId" text, provider text, "occurredAt" timestamp,
               latitude numeric, longitude numeric, "depthKm" numeric, magnitude numeric,
               "magnitudeType" text, "eventType" text, "locationText" text, "rawPayload" jsonb,
               "isReviewed" boolean, "importedAt" timestamp, "updatedAt" timestamp)
             on conflict ("sourceId", "externalId") do nothing`,
  });
}

async function importFaults() {
  const m = await mapHazardSource('MTA_TDFH_2026');
  await transfer({
    name: 'fault_segments',
    batch: 1000,
    select: `select t.id::text, t."sourceId"::text as sid, t."externalId", t.name, t."faultType",
               t."lengthKm"::text as "lengthKm", t.properties,
               encode(ST_AsEWKB(t.geometry), 'hex') as geom,
               t."importedAt"::text as "importedAt", t."updatedAt"::text as "updatedAt"
             from fault_segments t where true`,
    transform: (r) =>
      r.sid === m.from ? { ...r, sid: m.to } : 'bilinmeyen kaynak',
    insert: `insert into fault_segments
               (id, "sourceId", "externalId", name, "faultType", "lengthKm", properties, geometry,
                "importedAt", "updatedAt")
             select r.id, r.sid, r."externalId", r.name, r."faultType", r."lengthKm", r.properties,
                    ST_GeomFromEWKB(decode(r.geom, 'hex')), r."importedAt", r."updatedAt"
             from jsonb_to_recordset($1::jsonb) as r(
               id uuid, sid uuid, "externalId" text, name text, "faultType" text, "lengthKm" numeric,
               properties jsonb, geom text, "importedAt" timestamp, "updatedAt" timestamp)
             on conflict ("sourceId", "externalId") do nothing`,
  });
}

async function importCountry() {
  await transfer({
    name: 'hazard_country_boundaries',
    batch: 10,
    select: `select t.id::text, t."countryCode", t.name, encode(ST_AsEWKB(t.geometry), 'hex') as geom,
               t."createdAt"::text as "createdAt", t."updatedAt"::text as "updatedAt"
             from hazard_country_boundaries t where true`,
    transform: (r) => r,
    insert: `insert into hazard_country_boundaries (id, "countryCode", name, geometry, "createdAt", "updatedAt")
             select r.id, r."countryCode", r.name, ST_GeomFromEWKB(decode(r.geom, 'hex')), r."createdAt", r."updatedAt"
             from jsonb_to_recordset($1::jsonb) as r(
               id uuid, "countryCode" text, name text, geom text, "createdAt" timestamp, "updatedAt" timestamp)
             on conflict do nothing`,
  });
}

async function importBoundaries(nbMap) {
  await transfer({
    name: 'neighborhood_boundaries',
    batch: 500,
    select: `select t.id::text, t."neighborhoodId"::text as nid, t."osmFeatureId", t.source,
               t."sourceLicense", t."lastVerifiedAt"::text as "lastVerifiedAt",
               encode(ST_AsEWKB(t.geometry), 'hex') as geom,
               t."createdAt"::text as "createdAt", t."updatedAt"::text as "updatedAt"
             from neighborhood_boundaries t where true`,
    transform: (r) => {
      const to = nbMap.get(r.nid);
      return to ? { ...r, nid: to } : 'mahalle hedef katalogda eşleşmedi';
    },
    // Hedefte aynı mahalle veya aynı OSM nesnesi için sınır varsa dokunulmaz.
    insert: `insert into neighborhood_boundaries
               (id, "neighborhoodId", "osmFeatureId", source, "sourceLicense", "lastVerifiedAt",
                geometry, "createdAt", "updatedAt")
             select r.id, r.nid, r."osmFeatureId", r.source, r."sourceLicense", r."lastVerifiedAt",
                    ST_GeomFromEWKB(decode(r.geom, 'hex')), r."createdAt", r."updatedAt"
             from jsonb_to_recordset($1::jsonb) as r(
               id uuid, nid uuid, "osmFeatureId" text, source text, "sourceLicense" text,
               "lastVerifiedAt" timestamp, geom text, "createdAt" timestamp, "updatedAt" timestamp)
             on conflict do nothing`,
  });
}

async function importPois(nbMap) {
  const m = await mapNeighborhoodSource('OPENSTREETMAP');
  let unmappedNeighborhood = 0;
  await transfer({
    name: 'neighborhood_pois',
    batch: 5000,
    select: `select t.id::text, t."sourceId"::text as sid, t."externalId", t.category, t.name, t.address,
               t.latitude::text, t.longitude::text, t."neighborhoodId"::text as nid, t."isActive",
               t."lastVerifiedAt"::text as "lastVerifiedAt", t."createdAt"::text as "createdAt",
               t."updatedAt"::text as "updatedAt"
             from neighborhood_pois t where true`,
    transform: (r) => {
      if (r.sid !== m.from) return 'bilinmeyen kaynak';
      let nid = null;
      if (r.nid) {
        nid = nbMap.get(r.nid) ?? null;
        if (!nid) unmappedNeighborhood++;
      }
      return { ...r, sid: m.to, nid };
    },
    insert: `insert into neighborhood_pois
               (id, "sourceId", "externalId", category, name, address, latitude, longitude,
                "neighborhoodId", "isActive", "lastVerifiedAt", "createdAt", "updatedAt")
             select r.id, r.sid, r."externalId", r.category, r.name, r.address, r.latitude, r.longitude,
                    r.nid, coalesce(r."isActive", true), r."lastVerifiedAt", r."createdAt", r."updatedAt"
             from jsonb_to_recordset($1::jsonb) as r(
               id uuid, sid uuid, "externalId" text, category text, name text, address text,
               latitude numeric, longitude numeric, nid uuid, "isActive" boolean,
               "lastVerifiedAt" timestamp, "createdAt" timestamp, "updatedAt" timestamp)
             on conflict ("sourceId", "externalId") do nothing`,
  });
  report.results.neighborhood_pois.neighborhoodUnmappedSetNull =
    unmappedNeighborhood;
}

async function verify() {
  const one = async (sql) => (await tgt.query(sql)).rows[0];
  const c = report.checks;
  if (only.includes('earthquakes')) {
    c.earthquakesWithoutLocation = Number(
      (
        await one(
          `select count(*) n from earthquake_events where location is null`,
        )
      ).n,
    );
    c.earthquakesByProvider = (
      await tgt.query(`select provider::text, count(*)::int n, min("occurredAt")::text min, max("occurredAt")::text max
                       from earthquake_events group by 1 order by 1`)
    ).rows;
  }
  if (only.includes('faults'))
    c.faultsInvalidGeometry = Number(
      (
        await one(
          `select count(*) n from fault_segments where geometry is null or not ST_IsValid(geometry)`,
        )
      ).n,
    );
  if (only.includes('boundaries')) {
    c.boundariesInvalidOrWrongSrid = Number(
      (
        await one(`select count(*) n from neighborhood_boundaries
                  where geometry is null or not ST_IsValid(geometry) or ST_SRID(geometry) <> 4326`)
      ).n,
    );
    c.konyaPilot = (
      await tgt.query(`select d.name as district, count(*)::int as neighborhoods, count(b.id)::int as with_boundary
                       from neighborhoods n join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
                       left join neighborhood_boundaries b on b."neighborhoodId" = n.id
                       where c."sourceId" = 42 and d."sourceId" in (1814, 1827, 1839)
                       group by d.name order by d.name`)
    ).rows;
  }
  if (only.includes('pois'))
    c.poisWithoutLocation = Number(
      (
        await one(
          `select count(*) n from neighborhood_pois where location is null`,
        )
      ).n,
    );
  for (const [k, v] of Object.entries(c))
    if (typeof v === 'number' && v !== 0)
      report.problems.push(`Kontrol ${k} = ${v}`);
}

async function main() {
  await src.connect();
  await tgt.connect();
  // Kaynak salt okunur kullanılır.
  await src.query('set default_transaction_read_only = on');
  log(`Kaynak: ${source.db} → Hedef: ${target.db} (${report.mode})`);

  await checkSource();
  if (report.problems.length)
    throw new Error('Kaynak sayıları beklenenle uyuşmuyor');

  // REPEATABLE READ: önce/sonra karşılaştırması yalnız bu aktarımın kendi
  // değişikliklerini görür; uygulamadaki eşzamanlı oturumlar yanlış alarm üretmez.
  await tgt.query('begin isolation level repeatable read');
  await tgt.query(`set local statement_timeout = 0`);
  await tgt.query(`set local lock_timeout = '10s'`);
  report.countsBefore = await tableCounts(tgt, [
    ...PROTECTED,
    ...TARGET_TABLES,
  ]);

  const fingerprintsBefore = await tableFingerprints(tgt, PROTECTED);

  const nbMap = await buildNeighborhoodMap();
  log(
    `Mahalle eşlemesi: ${report.mapping.mapped}/${report.mapping.source} eşleşti`,
  );

  if (only.includes('earthquakes')) await importEarthquakes();
  if (only.includes('faults')) await importFaults();
  if (only.includes('country')) await importCountry();
  if (only.includes('boundaries')) await importBoundaries(nbMap);
  if (only.includes('pois')) await importPois(nbMap);

  report.countsAfter = await tableCounts(tgt, [...PROTECTED, ...TARGET_TABLES]);
  for (const t of PROTECTED)
    if (report.countsBefore[t] !== report.countsAfter[t])
      report.problems.push(
        `Korunan tablo değişti: ${t} ${report.countsBefore[t]} → ${report.countsAfter[t]}`,
      );
  const fingerprintsAfter = await tableFingerprints(tgt, PROTECTED);
  for (const t of PROTECTED)
    if (fingerprintsBefore[t] !== fingerprintsAfter[t])
      report.problems.push(`Korunan tablonun içeriği değişti: ${t}`);
  report.protectedFingerprintsChecked = PROTECTED.length;
  await verify();

  report.ok = report.problems.length === 0;
  if (apply && report.ok) {
    await tgt.query('commit');
    report.committed = true;
  } else {
    await tgt.query('rollback');
  }
}

let code = 0;
try {
  await main();
} catch (error) {
  report.problems.push(String(error?.message ?? error));
  try {
    await tgt.query('rollback');
  } catch {
    /* bağlantı yoksa transaction zaten yok */
  }
  code = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await src.end().catch(() => {});
  await tgt.end().catch(() => {});
}
if (!report.ok) code = 1;
const text = JSON.stringify(report, null, 2);
if (reportPath) writeFileSync(reportPath, `${text}\n`);
console.log(text);
process.exit(code);
