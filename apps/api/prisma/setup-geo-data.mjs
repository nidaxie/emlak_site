// PAKET 4: one entry point for the location data a fresh database needs, in
// the only valid order:
//   1. import-turkey-locations.mjs     city/district/neighbourhood catalog
//   2. sync-location-catalog.mjs       trusted-source ids + postal codes
//   3. import-location-boundaries.mjs  Natural Earth countries (fallback,
//                                      neighbour-country signal)
//   4. import-admin-boundaries.mjs     geoBoundaries ADM0/ADM1/ADM2 (sha256
//                                      checked, atomic activation)
// Each step runs only when its readiness check fails, so re-running (or
// running it on every container start) is cheap and never re-imports data
// that is already in place. Migrations must have been applied first
// (prisma migrate deploy).
//
// Usage (DATABASE_URL must be set):
//   node prisma/setup-geo-data.mjs           run missing steps, then verify
//   node prisma/setup-geo-data.mjs --check   verify only, never writes
// Exit code 0 only when location confirmation can work: 81 catalog
// provinces, 973 catalog districts, every one of them with an active
// polygon, and the active dataset is the one in the metadata file.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = dirname(fileURLToPath(import.meta.url));
const checkOnly = process.argv.includes('--check');
const EXPECTED_CITIES = 81;
const EXPECTED_DISTRICTS = 973;
const dataset = JSON.parse(
  readFileSync(
    join(root, 'data', 'boundaries', 'geoBoundaries-TUR.metadata.json'),
    'utf8',
  ),
).dataset;

if (!process.env.DATABASE_URL) {
  console.error('setup-geo-data: DATABASE_URL is required');
  process.exit(1);
}

async function status() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT
         (SELECT count(*)::int FROM cities WHERE "sourceId" IS NOT NULL AND "sourceId" > 0) AS cities,
         (SELECT count(*)::int FROM districts WHERE "sourceId" IS NOT NULL AND "sourceId" > 0) AS districts,
         EXISTS (SELECT 1 FROM location_boundaries WHERE code = 'TUR') AS natural_earth,
         EXISTS (SELECT 1 FROM admin_boundaries WHERE level = 'ADM0' AND "isActive" AND dataset = $1) AS adm0,
         (SELECT count(*)::int FROM cities c WHERE c."sourceId" > 0 AND NOT EXISTS (
            SELECT 1 FROM admin_boundaries b WHERE b.level = 'ADM1' AND b."isActive"
               AND b."matchStatus" = 'MATCHED' AND b."cityId" = c.id AND b.dataset = $1)) AS cities_without_polygon,
         (SELECT count(*)::int FROM districts d WHERE d."sourceId" > 0 AND NOT EXISTS (
            SELECT 1 FROM admin_boundaries b WHERE b.level = 'ADM2' AND b."isActive"
               AND b."matchStatus" = 'MATCHED' AND b."districtId" = d.id AND b.dataset = $1)) AS districts_without_polygon,
         (SELECT count(*)::int FROM admin_boundaries WHERE "isActive" AND dataset <> $1) AS other_active`,
      [dataset],
    );
    const s = rows[0];
    s.catalog =
      s.cities >= EXPECTED_CITIES && s.districts >= EXPECTED_DISTRICTS;
    s.boundaries =
      s.adm0 &&
      s.cities_without_polygon === 0 &&
      s.districts_without_polygon === 0 &&
      s.other_active === 0;
    s.ready = s.catalog && s.natural_earth && s.boundaries;
    return s;
  } finally {
    await client.end();
  }
}

function step(script, args = []) {
  console.log(`setup-geo-data: running ${script} ${args.join(' ')}`.trim());
  const result = spawnSync(process.execPath, [join(root, script), ...args], {
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    console.error(
      `setup-geo-data: ${script} failed (exit ${result.status}). Nothing after it was run; the previously active boundary data, if any, stays active.`,
    );
    process.exit(result.status ?? 1);
  }
}

const summary = (s) =>
  `catalog ${s.cities}/${EXPECTED_CITIES} provinces, ${s.districts}/${EXPECTED_DISTRICTS} districts; ` +
  `Natural Earth ${s.natural_earth ? 'yes' : 'no'}; ADM0 ${s.adm0 ? 'yes' : 'no'}; ` +
  `provinces without polygon ${s.cities_without_polygon}; districts without polygon ${s.districts_without_polygon}; ` +
  `other active datasets ${s.other_active}`;

let s = await status();
if (!checkOnly && !s.ready) {
  if (!s.catalog) {
    step('import-turkey-locations.mjs');
    step('sync-location-catalog.mjs', ['--apply']);
  }
  if (!s.natural_earth) step('import-location-boundaries.mjs');
  s = await status();
  if (!s.boundaries) step('import-admin-boundaries.mjs', ['--apply']);
  s = await status();
}
console.log(`setup-geo-data: ${summary(s)}`);
if (!s.ready) {
  console.error(
    checkOnly
      ? 'setup-geo-data: NOT READY. Run `npm run db:setup-geo` (see docs/FAZ-5-HARITA-KURULUM.md). Location confirmation stays unavailable (503) until then.'
      : 'setup-geo-data: NOT READY after the import steps; see the messages above.',
  );
  process.exit(1);
}
console.log('setup-geo-data: READY');
