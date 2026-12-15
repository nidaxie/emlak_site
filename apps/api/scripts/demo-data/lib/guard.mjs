// YUVA demo data tooling: development-only guard shared by every script.
// Nothing here is imported by the application. The scripts refuse to run
// unless every check below passes.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, '../../../../..');
export const API_DIR = resolve(REPO, 'apps/api');
export const WORK_DIR = resolve(API_DIR, 'tmp/demo-data'); // git-ignored
export const IMAGE_DIR = resolve(WORK_DIR, 'images');

export const ADMIN_EMAIL = 'admin@mail.com';
export const DEV_DB = { host: ['127.0.0.1', 'localhost'], port: '5433', name: 'emlak' };
export const API_CONTAINER = 'emlak-site-api-1';
export const DB_CONTAINER = 'emlak-site-postgres-1';
export const WEB_BASE = process.env.YUVA_DEMO_WEB_BASE ?? 'http://localhost:3002';
export const API_BASE = `${WEB_BASE}/api/v1`;

export function loadEnv() {
  const text = readFileSync(resolve(REPO, '.env'), 'utf8');
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

export function args() {
  const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')));
  const value = (name) => {
    const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : null;
  };
  return { has: (name) => flags.has(`--${name}`), value };
}

function fail(message) {
  console.error(`\n[guard] DURDURULDU: ${message}\n`);
  process.exit(2);
}

export function dockerEnv(container) {
  const out = execFileSync('docker', ['inspect', '--format', '{{json .Config.Env}}', container], {
    encoding: 'utf8',
  });
  return Object.fromEntries(
    JSON.parse(out).map((entry) => {
      const at = entry.indexOf('=');
      return [entry.slice(0, at), entry.slice(at + 1)];
    }),
  );
}

// Every check must pass: .env points at the local dev database `emlak`
// (never emlak_test, never a remote host), NODE_ENV is development in .env and
// in the running API container, the container's DATABASE_URL names the same
// database, and the database answers as `emlak` with the admin row present.
export async function assertDevelopment({ needApi = true } = {}) {
  const env = loadEnv();
  if (env.NODE_ENV !== 'development') fail(`.env NODE_ENV=${env.NODE_ENV} (development bekleniyor)`);
  let url;
  try {
    url = new URL(env.DATABASE_URL);
  } catch {
    fail('.env DATABASE_URL okunamadı');
  }
  const dbName = url.pathname.replace(/^\//, '');
  if (!DEV_DB.host.includes(url.hostname)) fail(`DB host ${url.hostname} yerel değil`);
  if (url.port !== DEV_DB.port) fail(`DB port ${url.port} (5433 bekleniyor)`);
  if (dbName !== DEV_DB.name) fail(`DB adı ${dbName} (yalnız "emlak" kabul edilir)`);

  const containerEnv = dockerEnv(API_CONTAINER);
  if (containerEnv.NODE_ENV !== 'development') fail(`API konteyneri NODE_ENV=${containerEnv.NODE_ENV}`);
  const containerDb = new URL(containerEnv.DATABASE_URL).pathname.replace(/^\//, '');
  if (containerDb !== DEV_DB.name) fail(`API konteyneri DB=${containerDb}`);

  const client = new pg.Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  const { rows } = await client.query('select current_database() as db');
  if (rows[0].db !== DEV_DB.name) fail(`bağlanılan DB ${rows[0].db}`);
  const admin = await client.query('select id, role from users where email = $1', [ADMIN_EMAIL]);
  if (admin.rowCount !== 1 || admin.rows[0].role !== 'ADMIN') fail(`${ADMIN_EMAIL} ADMIN olarak bulunamadı`);

  if (needApi) {
    const health = await fetch(`${API_BASE}/health`).catch(() => null);
    if (!health?.ok) fail(`API ${API_BASE}/health yanıt vermiyor`);
  }

  return {
    env,
    client,
    adminId: admin.rows[0].id,
    publishMode: containerEnv.LOCATION_PUBLISH_MODE ?? 'strict',
    resultStorage: containerEnv.GEOCODING_RESULT_STORAGE ?? 'disabled',
  };
}

// Admin row fingerprint: every column, so any change is visible.
export async function adminSnapshot(client) {
  const { rows } = await client.query(
    `select id, email, "passwordHash", "firstName", "lastName", phone, role,
            "isActive", "tokenVersion", "createdAt", "updatedAt"
       from users where email = $1`,
    [ADMIN_EMAIL],
  );
  return JSON.stringify(rows[0]);
}

// Tables that belong to Elif's modules, the location catalog and the schema
// history. The scripts compare these counts before and after.
export const PROTECTED_TABLES = [
  'cities',
  'districts',
  'neighborhoods',
  'location_boundaries',
  'hazard_data_sources',
  'earthquake_events',
  'fault_segments',
  'hazard_location_values',
  'hazard_country_boundaries',
  'property_hazard_assessments',
  'neighborhood_data_sources',
  'neighborhood_pois',
  'neighborhood_demographics',
  'neighborhood_analyses',
  'neighborhood_boundaries',
  'geocoding_cache',
  'geocoding_usage_daily',
  '_prisma_migrations',
  'audit_logs',
];

export async function protectedCounts(client) {
  const out = {};
  for (const table of PROTECTED_TABLES) {
    const { rows } = await client.query(`select count(*)::int as n from "${table}"`);
    out[table] = rows[0].n;
  }
  return out;
}

export function storageExec(script, input) {
  return execFileSync('docker', ['exec', '-i', API_CONTAINER, 'sh', '-c', script], {
    encoding: 'utf8',
    input,
    env: { ...process.env, MSYS_NO_PATHCONV: '1' },
  });
}

const SAFE_KEY =
  /^(?:agents|properties|developers|projects)\/[0-9a-f-]+\/(?:logo|cover|documents|images|floor-plans)\/[0-9a-f-]+\.(?:jpg|png|webp|pdf)$/;

export function assertSafeKey(key) {
  if (!SAFE_KEY.test(key) || key.includes('..')) throw new Error(`unsafe storage key ${key}`);
  return key;
}
