// FAZ 5.2A — marks location rows that come from the trusted dataset
// (TurkiyeAPI 2025, files in prisma/data/turkey) and fills neighborhood postal
// codes. Matching is by source relation, never by name similarity alone:
//   city          = same name AND plate code
//   district      = same name under a matched city
//   neighborhood  = same name under a matched district
// Rows that do not match keep sourceId NULL and are excluded from the public
// catalog and from new addresses. IDs of existing rows are never changed.
//
// Usage (DATABASE_URL must be set):
//   node prisma/sync-location-catalog.mjs                 dry run (default)
//   node prisma/sync-location-catalog.mjs --apply         write sourceId/postal
//   node prisma/sync-location-catalog.mjs --apply --cleanup-unreferenced
//        also deletes non-catalog rows that nothing references (one tx)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = dirname(fileURLToPath(import.meta.url));
const dataDir = join(root, 'data', 'turkey');
const read = (name) => JSON.parse(readFileSync(join(dataDir, name), 'utf8'));
const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const cleanup = args.has('--cleanup-unreferenced');
const reportArg = process.argv.find((a) => a.startsWith('--report='));

if (cleanup && !apply) {
  console.error('--cleanup-unreferenced requires --apply');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const provinces = read('provinces.json');
const districts = read('districts.json');
const neighborhoods = read('neighborhoods.json');
const STATUS = { official: 'OFFICIAL', estimated: 'ESTIMATED', derived: 'DERIVED' };

// Source neighborhoods can repeat a name inside one district (different
// municipalities). One DB row stands for the whole group; the postal code is
// kept only when every member agrees on it.
function postalFor(group) {
  const codes = new Set(group.map((n) => n.postalCode).filter(Boolean));
  if (codes.size !== 1) return { postalCode: null, postalCodeStatus: null, conflict: codes.size > 1 };
  const statuses = new Set(group.map((n) => STATUS[n.postalCodeStatus]).filter(Boolean));
  const postalCodeStatus = statuses.size === 1 ? [...statuses][0] : statuses.has('ESTIMATED') ? 'ESTIMATED' : 'DERIVED';
  const postalCode = [...codes][0];
  if (!/^\d{5}$/.test(postalCode)) return { postalCode: null, postalCodeStatus: null, conflict: false };
  return { postalCode, postalCodeStatus, conflict: false };
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const dbName = (await client.query('select current_database() as d')).rows[0].d;

try {
  await client.query('BEGIN');
  const cities = (await client.query('select id, name, code, "sourceId" from cities')).rows;
  const dists = (await client.query('select id, "cityId", name, "sourceId" from districts')).rows;
  const neighs = (
    await client.query('select id, "districtId", name, "sourceId", "settlementType", "postalCode", "postalCodeStatus" from neighborhoods')
  ).rows;

  const report = { database: dbName, mode: apply ? 'apply' : 'dry-run', cities: {}, districts: {}, neighborhoods: {}, conflicts: [] };

  // ---- cities
  const cityByKey = new Map(cities.map((c) => [`${c.name}|${c.code}`, c]));
  const citySource = new Map(); // db city id -> province id
  const cityUpdates = [];
  for (const p of provinces) {
    const row = cityByKey.get(`${p.name}|${String(p.id).padStart(2, '0')}`);
    if (!row) continue;
    citySource.set(row.id, p.id);
    if (row.sourceId === p.id) continue;
    if (row.sourceId !== null) report.conflicts.push({ table: 'cities', id: row.id, current: row.sourceId, source: p.id });
    else cityUpdates.push([row.id, p.id]);
  }
  report.cities = { db: cities.length, source: provinces.length, matched: citySource.size, toUpdate: cityUpdates.length };

  // ---- districts
  const provinceToCity = new Map([...citySource].map(([id, src]) => [src, id]));
  const distByKey = new Map(dists.map((d) => [`${d.cityId}|${d.name}`, d]));
  const districtSource = new Map(); // db district id -> source district id
  const districtUpdates = [];
  let districtMissing = 0;
  for (const d of districts) {
    const cityId = provinceToCity.get(d.provinceId);
    const row = cityId ? distByKey.get(`${cityId}|${d.name}`) : null;
    if (!row) { districtMissing += 1; continue; }
    districtSource.set(row.id, d.id);
    if (row.sourceId === d.id) continue;
    if (row.sourceId !== null) report.conflicts.push({ table: 'districts', id: row.id, current: row.sourceId, source: d.id });
    else districtUpdates.push([row.id, d.id]);
  }
  report.districts = { db: dists.length, source: districts.length, matched: districtSource.size, sourceMissingInDb: districtMissing, toUpdate: districtUpdates.length };

  // ---- neighborhoods
  const sourceDistrictToDb = new Map([...districtSource].map(([id, src]) => [src, id]));
  const groups = new Map();
  for (const n of neighborhoods) {
    const districtId = sourceDistrictToDb.get(n.districtId);
    if (!districtId) continue;
    const key = `${districtId}|${n.name}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(n);
  }
  const neighByKey = new Map(neighs.map((n) => [`${n.districtId}|${n.name}`, n]));
  const neighUpdates = [];
  let neighMatched = 0;
  let neighMissing = 0;
  let postalConflicts = 0;
  const postalStatus = { OFFICIAL: 0, ESTIMATED: 0, DERIVED: 0, none: 0 };
  for (const [key, group] of groups) {
    const row = neighByKey.get(key);
    if (!row) { neighMissing += 1; continue; }
    neighMatched += 1;
    const sourceId = Math.min(...group.map((n) => n.id));
    const postal = postalFor(group);
    if (postal.conflict) postalConflicts += 1;
    postalStatus[postal.postalCodeStatus ?? 'none'] += 1;
    if (row.sourceId !== null && row.sourceId !== sourceId) {
      report.conflicts.push({ table: 'neighborhoods', id: row.id, current: row.sourceId, source: sourceId });
      continue;
    }
    if (row.sourceId === sourceId && row.postalCode === postal.postalCode && row.postalCodeStatus === postal.postalCodeStatus && row.settlementType === 'NEIGHBORHOOD') continue;
    neighUpdates.push([row.id, sourceId, postal.postalCode, postal.postalCodeStatus]);
  }
  report.neighborhoods = {
    db: neighs.length, sourceRows: neighborhoods.length, sourceGroups: groups.size, matched: neighMatched,
    sourceMissingInDb: neighMissing, postalConflictGroups: postalConflicts, postalStatus, toUpdate: neighUpdates.length,
  };

  if (apply) {
    if (cityUpdates.length) await client.query(
      `UPDATE cities c SET "sourceId" = u.s FROM unnest($1::uuid[], $2::int[]) u(id, s) WHERE c.id = u.id AND c."sourceId" IS NULL`,
      [cityUpdates.map((u) => u[0]), cityUpdates.map((u) => u[1])]);
    if (districtUpdates.length) await client.query(
      `UPDATE districts d SET "sourceId" = u.s FROM unnest($1::uuid[], $2::int[]) u(id, s) WHERE d.id = u.id AND d."sourceId" IS NULL`,
      [districtUpdates.map((u) => u[0]), districtUpdates.map((u) => u[1])]);
    for (let i = 0; i < neighUpdates.length; i += 2000) {
      const part = neighUpdates.slice(i, i + 2000);
      await client.query(
        `UPDATE neighborhoods n SET "sourceId" = u.s, "postalCode" = u.pc, "postalCodeStatus" = u.ps::"PostalCodeStatus"
         FROM unnest($1::uuid[], $2::int[], $3::varchar[], $4::text[]) u(id, s, pc, ps)
         WHERE n.id = u.id AND (n."sourceId" IS NULL OR n."sourceId" = u.s)`,
        [part.map((u) => u[0]), part.map((u) => u[1]), part.map((u) => u[2]), part.map((u) => u[3])]);
    }
  }

  // ---- non-catalog rows and what references them (computed after the update)
  const nonCatalogSql = (table, extraRefs, extraCols) => `
      SELECT t.id, t.name${extraCols}, ${extraRefs.map(([alias, q]) => `(${q}) AS "${alias}"`).join(', ')}
      FROM ${table} t
      WHERE t.id = ANY($1::uuid[])`;
  const neighMatchedIds = new Set(neighUpdates.map((u) => u[0]));
  for (const n of neighs) if (n.sourceId !== null) neighMatchedIds.add(n.id);
  for (const [key, group] of groups) { const row = neighByKey.get(key); if (row && group.length) neighMatchedIds.add(row.id); }
  const cityIds = cities.filter((c) => !citySource.has(c.id) && c.sourceId === null).map((c) => c.id);
  const distIds = dists.filter((d) => !districtSource.has(d.id) && d.sourceId === null).map((d) => d.id);
  const neighIds = neighs.filter((n) => !neighMatchedIds.has(n.id) && n.sourceId === null).map((n) => n.id);

  const refs = {
    cities: [
      ['properties', 'select count(*) from properties p where p."cityId" = t.id'],
      ['projects', 'select count(*) from projects p where p."cityId" = t.id'],
      ['districts', 'select count(*) from districts d where d."cityId" = t.id'],
      ['catalogDistricts', 'select count(*) from districts d where d."cityId" = t.id and d."sourceId" is not null'],
    ],
    districts: [
      ['properties', 'select count(*) from properties p where p."districtId" = t.id'],
      ['projects', 'select count(*) from projects p where p."districtId" = t.id'],
      ['neighborhoods', 'select count(*) from neighborhoods n where n."districtId" = t.id'],
      ['catalogNeighborhoods', 'select count(*) from neighborhoods n where n."districtId" = t.id and n."sourceId" is not null'],
      ['cityIsCatalog', 'select count(*) from cities c where c.id = t."cityId" and c."sourceId" is not null'],
    ],
    neighborhoods: [
      ['properties', 'select count(*) from properties p where p."neighborhoodId" = t.id'],
      ['projects', 'select count(*) from projects p where p."neighborhoodId" = t.id'],
      ['pois', 'select count(*) from neighborhood_pois x where x."neighborhoodId" = t.id'],
      ['demographics', 'select count(*) from neighborhood_demographics x where x."neighborhoodId" = t.id'],
      ['analyses', 'select count(*) from neighborhood_analyses x where x."neighborhoodId" = t.id'],
      ['boundaries', 'select count(*) from neighborhood_boundaries x where x."neighborhoodId" = t.id'],
    ],
  };
  const detail = {};
  for (const [table, ids] of [['cities', cityIds], ['districts', distIds], ['neighborhoods', neighIds]]) {
    const extra = table === 'districts' ? ', t."cityId"' : table === 'neighborhoods' ? ', t."districtId"' : '';
    const sql = nonCatalogSql(table, refs[table], extra);
    const rows = ids.length ? (await client.query(sql, [ids])).rows : [];
    for (const r of rows) for (const [k] of refs[table]) r[k] = Number(r[k]);
    detail[table] = rows;
  }
  const refKeys = { cities: ['properties', 'projects'], districts: ['properties', 'projects'], neighborhoods: ['properties', 'projects', 'pois', 'demographics', 'analyses', 'boundaries'] };
  const referenced = (table, r) => refKeys[table].some((k) => r[k] > 0);
  report.nonCatalog = Object.fromEntries(Object.entries(detail).map(([t, rows]) => [t, {
    total: rows.length,
    referenced: rows.filter((r) => referenced(t, r)).length,
    underCatalogParent: t === 'districts' ? rows.filter((r) => r.cityIsCatalog > 0).length : undefined,
  }]));
  report.referencedNonCatalog = Object.fromEntries(Object.entries(detail).map(([t, rows]) => [t, rows.filter((r) => referenced(t, r))]));
  report.nonCatalogUnderCatalogCity = detail.districts.filter((r) => r.cityIsCatalog > 0);

  if (cleanup) {
    // Children first; a parent is removed only when it has no rows left and
    // nothing else references it. FK RESTRICT/CASCADE are never relied on.
    const delNeigh = detail.neighborhoods.filter((r) => !referenced('neighborhoods', r)).map((r) => r.id);
    const n1 = delNeigh.length ? (await client.query(
      `DELETE FROM neighborhoods n WHERE n.id = ANY($1::uuid[]) AND n."sourceId" IS NULL
         AND NOT EXISTS (SELECT 1 FROM properties p WHERE p."neighborhoodId" = n.id)
         AND NOT EXISTS (SELECT 1 FROM projects p WHERE p."neighborhoodId" = n.id)
         AND NOT EXISTS (SELECT 1 FROM neighborhood_pois x WHERE x."neighborhoodId" = n.id)
         AND NOT EXISTS (SELECT 1 FROM neighborhood_demographics x WHERE x."neighborhoodId" = n.id)
         AND NOT EXISTS (SELECT 1 FROM neighborhood_analyses x WHERE x."neighborhoodId" = n.id)
         AND NOT EXISTS (SELECT 1 FROM neighborhood_boundaries x WHERE x."neighborhoodId" = n.id)`, [delNeigh])).rowCount : 0;
    const n2 = distIds.length ? (await client.query(
      `DELETE FROM districts d WHERE d.id = ANY($1::uuid[]) AND d."sourceId" IS NULL
         AND NOT EXISTS (SELECT 1 FROM neighborhoods n WHERE n."districtId" = d.id)
         AND NOT EXISTS (SELECT 1 FROM properties p WHERE p."districtId" = d.id)
         AND NOT EXISTS (SELECT 1 FROM projects p WHERE p."districtId" = d.id)`, [distIds])).rowCount : 0;
    const n3 = cityIds.length ? (await client.query(
      `DELETE FROM cities c WHERE c.id = ANY($1::uuid[]) AND c."sourceId" IS NULL
         AND NOT EXISTS (SELECT 1 FROM districts d WHERE d."cityId" = c.id)
         AND NOT EXISTS (SELECT 1 FROM properties p WHERE p."cityId" = c.id)
         AND NOT EXISTS (SELECT 1 FROM projects p WHERE p."cityId" = c.id)`, [cityIds])).rowCount : 0;
    report.deleted = { neighborhoods: n1, districts: n2, cities: n3 };
  }

  if (apply) await client.query('COMMIT');
  else await client.query('ROLLBACK');

  const counts = (await client.query(`SELECT
    (SELECT count(*) FROM cities) cities, (SELECT count(*) FROM cities WHERE "sourceId" IS NOT NULL) catalog_cities,
    (SELECT count(*) FROM districts) districts, (SELECT count(*) FROM districts WHERE "sourceId" IS NOT NULL) catalog_districts,
    (SELECT count(*) FROM neighborhoods) neighborhoods, (SELECT count(*) FROM neighborhoods WHERE "sourceId" IS NOT NULL) catalog_neighborhoods,
    (SELECT count(*) FROM neighborhoods WHERE "postalCode" IS NOT NULL) with_postal`)).rows[0];
  report.after = counts;

  const summary = { ...report, referencedNonCatalog: Object.fromEntries(Object.entries(report.referencedNonCatalog).map(([k, v]) => [k, v.length])) };
  console.log(JSON.stringify(summary, null, 2));
  if (reportArg) writeFileSync(reportArg.split('=')[1], JSON.stringify(report, null, 2));
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
