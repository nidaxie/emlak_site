import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const text = fs.readFileSync(path.join(root, '.env'), 'utf8');
const line = text.split(/\r?\n/).find((item) => item.startsWith('DATABASE_URL='));
if (!line) throw new Error('DATABASE_URL missing');
let raw = line.slice('DATABASE_URL='.length).trim();
if (
  (raw.startsWith('"') && raw.endsWith('"')) ||
  (raw.startsWith("'") && raw.endsWith("'"))
) {
  raw = raw.slice(1, -1);
}
const url = new URL(raw);
url.pathname = '/emlak_test';
const storage = path.resolve(import.meta.dirname, 'yuva-e2e-storage');
fs.mkdirSync(storage, { recursive: true });
if (url.pathname !== '/emlak_test') throw new Error('refusing database');
console.log('database=emlak_test');

const child = spawn(
  process.execPath,
  [
    '--experimental-vm-modules',
    '../../node_modules/jest/bin/jest.js',
    '--config',
    './test/jest-e2e.json',
    '--runInBand',
  ],
  {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      DATABASE_URL: url.toString(),
      STORAGE_LOCAL_ROOT: storage,
    },
    stdio: 'inherit',
  },
);

child.on('exit', (code) => process.exit(code ?? 1));
