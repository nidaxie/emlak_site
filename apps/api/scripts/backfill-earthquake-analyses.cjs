#!/usr/bin/env node
// FAZ 6 / Paket 2 — Mevcut ilan ve projeler için toplu deprem analizi.
//
// Gerçek EarthquakeAnalysisService.backfill() akışını derlenmiş uygulama
// bağlamıyla (dist) çalıştırır: yalnız yayında ve konumu doğrulanmış
// kayıtlar; güncel analizler atlanır (idempotent); eş zamanlı tekrar
// hesaplama advisory lock ile engellenir; yalnız yerel veritabanı kullanılır.
//
// Varsayılan DRY-RUN (yalnız sayım):
//   node scripts/backfill-earthquake-analyses.cjs
//   node scripts/backfill-earthquake-analyses.cjs --apply [--force] [--kind=property|project] [--limit=N]
// Önce `npm run build` gerekir. DATABASE_URL ve uygulama ortam değişkenleri
// API ile aynı olmalıdır.
'use strict';

const path = require('node:path');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);

(async () => {
  const dist = path.resolve(__dirname, '../dist');
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require(path.join(dist, 'app.module.js'));
  const { EarthquakeAnalysisService } = require(
    path.join(dist, 'modules/hazards/earthquake-analysis.service.js'),
  );
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  let summary;
  try {
    const service = app.get(EarthquakeAnalysisService);
    summary = await service.backfill({
      dryRun: !args.apply,
      force: Boolean(args.force),
      kind: args.kind === 'property' || args.kind === 'project' ? args.kind : undefined,
      limit: args.limit ? Number(args.limit) : undefined,
    });
  } finally {
    await app.close();
  }
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (summary.failed > 0) process.exitCode = 1;
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
