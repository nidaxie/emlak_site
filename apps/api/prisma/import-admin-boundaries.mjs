// PAKET 3: loads geoBoundaries gbOpen TUR ADM0/ADM1/ADM2 into admin_boundaries
// and links them to the existing city/district catalog (catalog ids are never
// changed). Source, licence and checksums: data/boundaries/geoBoundaries-TUR.metadata.json
//
// Safe by default:
//   node prisma/import-admin-boundaries.mjs              dry run (rolls back, prints report)
//   node prisma/import-admin-boundaries.mjs --apply      import + activate atomically
//   --report=<file>                                      also write the JSON report
// DATABASE_URL must be set. Re-running is idempotent: rows of the same dataset
// are replaced inside the transaction and the active flag is switched only
// after every check passed, so a failed import leaves the previous data active.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = dirname(fileURLToPath(import.meta.url));
const dir = join(root, 'data', 'boundaries');
const meta = JSON.parse(
  readFileSync(join(dir, 'geoBoundaries-TUR.metadata.json'), 'utf8'),
);
const apply = process.argv.includes('--apply');
const reportArg = process.argv.find((a) => a.startsWith('--report='));

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const problems = [];
const levels = {};
for (const level of ['ADM0', 'ADM1', 'ADM2']) {
  const info = meta.files[level];
  const raw = readFileSync(join(dir, info.file));
  const sha = createHash('sha256').update(raw).digest('hex');
  if (sha !== info.sha256)
    problems.push(`${level}: checksum ${sha} != ${info.sha256}`);
  const json = JSON.parse(raw.toString('utf8'));
  if (json.features.length !== info.features)
    problems.push(
      `${level}: ${json.features.length} features, expected ${info.features}`,
    );
  const bad = json.features.filter(
    (f) =>
      !['Polygon', 'MultiPolygon'].includes(f.geometry?.type) ||
      f.properties?.shapeType !== level,
  );
  if (bad.length)
    problems.push(
      `${level}: ${bad.length} features with unexpected geometry/type`,
    );
  levels[level] = { info, features: json.features };
}
if (problems.length) {
  console.error(JSON.stringify({ ok: false, problems }, null, 2));
  process.exit(1);
}

/** Turkish-aware name key: lower-case, ASCII fold, no punctuation. */
const key = (value) =>
  value
    .toLocaleLowerCase('tr-TR')
    .replace(/[ıi̇]/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/â/g, 'a')
    .replace(/î/g, 'i')
    .replace(/û/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Reviewed source-name differences (province → boundary name → catalog
 * district). Each one is still checked spatially against its province.
 */
const ALIASES = {
  Kırıkkale: { Karakeçeli: 'Karakeçili' },
  Rize: { 'Rize merkezi': 'Merkez' },
  Afyonkarahisar: { 'Afyonkarahisar (Merkez İlçe)': 'Merkez' },
  Ardahan: { Ardahan: 'Merkez' },
  Giresun: { 'Giresun District': 'Merkez' },
  Kütahya: { 'Gediz Merkez': 'Gediz' },
  Çanakkale: { Imbros: 'Gökçeada' },
  İstanbul: { 'Prince Islands': 'Adalar' },
};
const aliasFor = (province, name) => {
  for (const [p, map] of Object.entries(ALIASES)) {
    if (key(p) !== key(province)) continue;
    for (const [from, to] of Object.entries(map))
      if (key(from) === key(name)) return to;
  }
  return null;
};

/** "Bilecik (merkez)", "Artvin Merkez", "Merkez" → the province's Merkez district. */
const isMerkezName = (name, province) => {
  const k = key(name);
  if (!/\bmerkez\b/.test(k)) return false;
  const rest = k.replace(/\bmerkez\b/g, '').trim();
  return rest === '' || rest === key(province);
};

const dataset = meta.dataset;
const source = `${meta.provider}; ${meta.attribution}`.slice(0, 300);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const report = { dataset, apply, database: client.database, levels: {} };
try {
  await client.query('BEGIN');
  await client.query('DELETE FROM admin_boundaries WHERE dataset = $1', [
    dataset,
  ]);

  const insert = (level, f, extra) =>
    client.query(
      `INSERT INTO admin_boundaries
         (level, dataset, "sourceId", "parentSourceId", name, "isoCode", "cityId", "districtId",
          "matchStatus", "isActive", source, license, "sourceVersion", geom)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, $10, $11, $12,
         ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($13), 4326)), 3)))`,
      [
        level,
        dataset,
        f.properties.shapeID,
        extra.parent ?? null,
        f.properties.shapeName,
        f.properties.shapeISO || null,
        extra.cityId ?? null,
        extra.districtId ?? null,
        extra.status,
        source,
        levels[level].info.license,
        levels[level].info.buildDate,
        JSON.stringify(f.geometry),
      ],
    );

  // ADM0
  for (const f of levels.ADM0.features)
    await insert('ADM0', f, { status: 'NOT_APPLICABLE' });

  // ADM1: ISO 3166-2 code TR-NN ↔ catalog plate code (catalog cities only).
  const { rows: cities } = await client.query(
    `SELECT id, name, code FROM cities WHERE "sourceId" IS NOT NULL AND code ~ '^[0-9]{2}$'`,
  );
  const cityByCode = new Map(cities.map((c) => [c.code, c]));
  const provinceOf = new Map(); // ADM1 shapeID → city
  const adm1 = { matched: 0, unmatched: [] };
  for (const f of levels.ADM1.features) {
    const code = /^TR-(\d{2})$/.exec(f.properties.shapeISO ?? '')?.[1];
    const city = code ? cityByCode.get(code) : undefined;
    // The ISO code decides; the name is only a sanity check.
    const ok = city && key(city.name) === key(f.properties.shapeName);
    if (ok) {
      provinceOf.set(f.properties.shapeID, city);
      adm1.matched++;
    } else {
      adm1.unmatched.push({
        name: f.properties.shapeName,
        iso: f.properties.shapeISO,
        catalog: city?.name ?? null,
      });
    }
    await insert('ADM1', f, {
      cityId: ok ? city.id : null,
      status: ok ? 'MATCHED' : 'UNMATCHED',
      parent: f.properties.ADM0_ID,
    });
  }
  adm1.catalogWithoutBoundary = cities
    .filter((c) => ![...provinceOf.values()].some((p) => p.id === c.id))
    .map((c) => c.name);
  report.levels.ADM1 = adm1;

  // ADM2: name match inside the matched province only.
  const { rows: districts } = await client.query(
    `SELECT d.id, d.name, d."cityId" FROM districts d JOIN cities c ON c.id = d."cityId"
      WHERE c."sourceId" IS NOT NULL AND d."sourceId" IS NOT NULL`,
  );
  const byCity = new Map();
  for (const d of districts) {
    if (!byCity.has(d.cityId)) byCity.set(d.cityId, []);
    byCity.get(d.cityId).push(d);
  }
  const proposals = [];
  for (const f of levels.ADM2.features) {
    const city = provinceOf.get(f.properties.ADM1_ID);
    let match = null;
    let status = 'UNMATCHED';
    let reason = city
      ? 'no catalog district with this name'
      : 'province not matched';
    if (city) {
      const alias = aliasFor(city.name, f.properties.shapeName);
      const candidates = (byCity.get(city.id) ?? []).filter((d) =>
        alias
          ? key(d.name) === key(alias)
          : key(d.name) === 'merkez'
            ? isMerkezName(f.properties.shapeName, city.name)
            : key(d.name) === key(f.properties.shapeName),
      );
      if (candidates.length === 1) {
        match = candidates[0];
        status = 'MATCHED';
        reason = null;
      } else if (candidates.length > 1) {
        status = 'AMBIGUOUS';
        reason = 'several catalog districts match';
      }
    }
    proposals.push({ f, city, match, status, reason });
  }
  // A catalog district may own one boundary only.
  const claims = new Map();
  for (const p of proposals)
    if (p.match) claims.set(p.match.id, (claims.get(p.match.id) ?? 0) + 1);
  for (const p of proposals) {
    if (p.match && claims.get(p.match.id) > 1) {
      p.status = 'AMBIGUOUS';
      p.reason = 'two boundaries claim the same catalog district';
      p.match = null;
    }
    await insert('ADM2', p.f, {
      cityId: p.city?.id ?? null,
      districtId: p.match?.id ?? null,
      status: p.status,
      parent: p.f.properties.ADM1_ID,
    });
  }
  // Spatial sanity: a matched district must sit inside its province.
  const { rows: outside } = await client.query(
    `UPDATE admin_boundaries d SET "matchStatus" = 'UNMATCHED', "districtId" = NULL
       FROM admin_boundaries p
      WHERE d.dataset = $1 AND p.dataset = $1 AND d.level = 'ADM2' AND p.level = 'ADM1'
        AND d."parentSourceId" = p."sourceId" AND d."matchStatus" = 'MATCHED'
        AND NOT ST_Covers(p.geom, ST_PointOnSurface(d.geom))
      RETURNING d.name`,
    [dataset],
  );
  const matchedDistrictIds = new Set(
    proposals.filter((p) => p.match).map((p) => p.match.id),
  );
  report.levels.ADM2 = {
    features: proposals.length,
    matched:
      proposals.filter((p) => p.status === 'MATCHED').length - outside.length,
    spatialRejected: outside.map((r) => r.name),
    unmatched: proposals
      .filter((p) => p.status !== 'MATCHED')
      .map((p) => ({
        name: p.f.properties.shapeName,
        province: p.f.properties.ADM1_NAME,
        status: p.status,
        reason: p.reason,
      })),
    catalogWithoutBoundary: districts
      .filter((d) => !matchedDistrictIds.has(d.id))
      .map((d) => `${cities.find((c) => c.id === d.cityId)?.name}/${d.name}`),
  };

  // Geometry checks.
  const { rows: geo } = await client.query(
    `SELECT level, count(*)::int AS n, bool_and(ST_IsValid(geom)) AS valid,
            bool_and(ST_SRID(geom) = 4326) AS srid,
            round((sum(ST_Area(geom::geography)) / 1e6)::numeric)::int AS km2
       FROM admin_boundaries WHERE dataset = $1 GROUP BY level ORDER BY level`,
    [dataset],
  );
  report.geometry = geo;
  const fail = [];
  for (const g of geo)
    if (!g.valid || !g.srid) fail.push(`${g.level}: invalid geometry or SRID`);
  const adm0 = geo.find((g) => g.level === 'ADM0');
  // Turkey's area is ~783,600 km² (land + inland water); a much larger value
  // would mean territorial waters are included and sea points would pass.
  if (!adm0 || adm0.km2 < 760_000 || adm0.km2 > 800_000)
    fail.push(`ADM0 area ${adm0?.km2} km² out of range`);
  if (adm1.matched !== 81) fail.push(`ADM1 matched ${adm1.matched}/81`);
  report.checks = { ok: fail.length === 0, fail };

  if (!apply || fail.length) {
    await client.query('ROLLBACK');
    report.result = fail.length
      ? 'FAILED (rolled back, previous data unchanged)'
      : 'DRY RUN (rolled back)';
  } else {
    await client.query(
      `UPDATE admin_boundaries SET "isActive" = (dataset = $1) WHERE level IN ('ADM0', 'ADM1', 'ADM2')`,
      [dataset],
    );
    await client.query('COMMIT');
    report.result = 'APPLIED (active)';
  }
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}

const summary = {
  ...report,
  levels: {
    ADM1: { ...report.levels.ADM1 },
    ADM2: {
      ...report.levels.ADM2,
      unmatched: report.levels.ADM2.unmatched.length,
      catalogWithoutBoundary: report.levels.ADM2.catalogWithoutBoundary.length,
    },
  },
};
console.log(JSON.stringify(summary, null, 2));
if (reportArg)
  writeFileSync(
    reportArg.slice('--report='.length),
    JSON.stringify(report, null, 2),
  );
if (!report.checks.ok) process.exit(2);
