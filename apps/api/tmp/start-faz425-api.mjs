import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const env = { ...process.env };
const text = readFileSync(path.join(root, '.env'), 'utf8');
for (const rawLine of text.split(/\n/)) {
  const line = rawLine.replace(/\r$/, '');
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!match || env[match[1]] !== undefined) continue;
  let value = match[2].trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  env[match[1]] = value;
}

const databaseUrl = new URL(env.DATABASE_URL);
if (databaseUrl.pathname !== '/emlak') {
  console.error(`Refusing to start: expected /emlak, got ${databaseUrl.pathname}`);
  process.exit(1);
}
databaseUrl.pathname = '/emlak_test';
env.DATABASE_URL = databaseUrl.toString();
env.PORT = '3011';
env.NODE_ENV = 'development';
env.STORAGE_LOCAL_ROOT = path.join(root, 'apps', 'api', 'tmp', 'yuva-e2e-storage');
env.CORS_ORIGIN = 'http://localhost:3012';
env.COOKIE_SECURE = 'false';
env.COOKIE_SAMESITE = 'lax';
env.AUTH_RATE_LIMIT = '200';
env.ADMIN_EMAIL = 'faz425-admin@example.com';
env.ADMIN_PASSWORD = 'password123';
env.RUN_MIGRATIONS = 'false';

console.log(`Isolated API database path: ${new URL(env.DATABASE_URL).pathname}`);
console.log('Isolated API port: 3011');

const child = spawn('node', ['dist/main.js'], {
  cwd: path.join(root, 'apps', 'api'),
  env,
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code ?? 1));
