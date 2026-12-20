#!/usr/bin/env node
// FAZ 7 / Paket 3 — Mahalle endeksi ve ilan/proje Güvenli Muhit analizlerinin
// toplu hesaplanması. API'nin kendi servislerini derlenmiş uygulama
// bağlamıyla (dist) çalıştırır; güncel kayıtlar atlanır (idempotent).
//
// Varsayılan DRY-RUN (yalnız liste):
//   node scripts/backfill-neighborhood-analyses.cjs [--scope=neighborhoods|locations|all]
//   ... --apply [--force]
// Önce `npm run build` gerekir. DATABASE_URL API ile aynı olmalıdır.
'use strict';

const path = require('node:path');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
const scope = args.scope ?? 'all';
const BATCH = 25;

(async () => {
  const dist = path.resolve(__dirname, '../dist');
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require(path.join(dist, 'app.module.js'));
  const dir = path.join(dist, 'modules/neighborhood-intelligence');
  const { NeighborhoodIndexService } = require(path.join(dir, 'neighborhood-index.service.js'));
  const { LocationNeighborhoodService } = require(path.join(dir, 'location-neighborhood.service.js'));
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const force = Boolean(args.force);
  const out = { dryRun: !args.apply, force, database: new URL(process.env.DATABASE_URL).pathname.slice(1) };
  try {
    if (scope !== 'locations') {
      const index = app.get(NeighborhoodIndexService);
      const targets = await index.recomputeTargets({ force });
      out.neighborhoods = { targets: targets.length, computed: 0, failures: [] };
      const started = Date.now();
      for (let i = 0; args.apply && i < targets.length; i += BATCH) {
        const ids = targets.slice(i, i + BATCH).map((t) => t.id);
        try {
          const done = await index.recompute(ids);
          out.neighborhoods.computed += done.computed.length;
          if (done.missingInput.length) out.neighborhoods.failures.push({ ids: done.missingInput, error: 'SAMPLING_INPUT_MISSING' });
        } catch (error) {
          out.neighborhoods.failures.push({ ids, error: String(error.message).slice(0, 200) });
        }
      }
      out.neighborhoods.elapsedMs = Date.now() - started;
    }
    if (scope !== 'neighborhoods') {
      const locations = app.get(LocationNeighborhoodService);
      const { summary, targets } = await locations.recomputeTargets({ force });
      out.locations = { ...summary, targets: targets.length, computed: 0, byStatus: {}, failures: [] };
      const started = Date.now();
      for (const target of args.apply ? targets : []) {
        try {
          const record = await locations.recompute(target, force);
          if (!record) continue;
          out.locations.computed += 1;
          const key = `${target.kind}:${record.result.match.status}:${record.status}`;
          out.locations.byStatus[key] = (out.locations.byStatus[key] ?? 0) + 1;
        } catch (error) {
          out.locations.failures.push({ ...target, error: String(error.message).slice(0, 200) });
        }
      }
      out.locations.elapsedMs = Date.now() - started;
    }
  } finally {
    await app.close();
  }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  if (out.neighborhoods?.failures.length || out.locations?.failures.length) process.exitCode = 1;
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
