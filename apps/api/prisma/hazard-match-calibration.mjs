#!/usr/bin/env node
/**
 * FAZ 6 / Paket 1 — AFAD–USGS eşleştirme eşiklerinin veriden kalibrasyonu.
 *
 * Yalnız OKUR. AFAD zamanları, ön işleme hattıyla aynı kuralla UTC'ye çevrilir
 * (CSV kayıtları: Türkiye yerel saati -> UTC; API kayıtları zaten UTC).
 *
 * Yöntem (zaman kaydırmalı boş model / "time-shift null test"):
 *   - Her USGS olayı için ±W saniye ve D km içindeki AFAD adayları bulunur.
 *   - Aynı işlem USGS zamanları ±1 sa, ±2 sa, ±3 sa ve ±1 gün kaydırılarak
 *     tekrarlanır. Kaydırılmış veride bulunan "eşleşmeler" tesadüfidir ve
 *     gerçek veride aynı pencerede beklenen rastgele çakışma yoğunluğunu verir.
 *   - Her (dt, mesafe) penceresi için tahmini yanlış eşleşme oranı:
 *       FDR ≈ ortalama(kaydırılmış eşleşme) / gerçek eşleşme
 *
 *   node prisma/hazard-match-calibration.mjs --out=calibration.json
 */
import { writeFileSync } from 'node:fs';
import pg from 'pg';

pg.types.setTypeParser(1114, (v) => v);
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('schema');
const client = new pg.Client({ connectionString: url.toString() });

const R = 6371.0088;
const rad = Math.PI / 180;
function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

const UTC_AFAD = `
  case when "rawPayload"->>'date' ~ '^\\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}:\\d{2}$'
    then extract(epoch from (to_timestamp("rawPayload"->>'date','DD/MM/YYYY HH24:MI:SS')::timestamp at time zone 'Europe/Istanbul'))
    else extract(epoch from (coalesce("occurredAtOriginal_x", "occurredAt") at time zone 'UTC')) end`;

async function main() {
  await client.connect();
  const hasOrig = (
    await client.query(
      `select count(*)::int n from information_schema.columns where table_name='earthquake_events' and column_name='occurredAtOriginal'`,
    )
  ).rows[0].n;
  // occurredAtOriginal varsa (ön işleme uygulanmışsa) ham değer oradan okunur.
  const afadExpr = UTC_AFAD.replace(
    'coalesce("occurredAtOriginal_x", "occurredAt")',
    hasOrig ? 'coalesce("occurredAtOriginal", "occurredAt")' : '"occurredAt"',
  );
  const afad = (
    await client.query(`
      select ${afadExpr}::float8 t, latitude::float8 lat, longitude::float8 lon, magnitude::float8 mag,
        "depthKm"::float8 dep, "magnitudeType" mt
      from earthquake_events where provider = 'AFAD' order by 1`)
  ).rows;
  const usgs = (
    await client.query(`
      select (("rawPayload"->'properties'->>'time')::bigint / 1000.0)::float8 t, latitude::float8 lat,
        longitude::float8 lon, magnitude::float8 mag, "depthKm"::float8 dep, "magnitudeType" mt
      from earthquake_events where provider = 'USGS'`)
  ).rows;
  await client.end();

  const times = Float64Array.from(afad.map((a) => a.t));
  const lower = (x) => {
    let lo = 0,
      hi = times.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (times[m] < x) lo = m + 1;
      else hi = m;
    }
    return lo;
  };

  const W = 120; // s
  const D = 150; // km
  const shifts = [0, 1, -1, 2, -2, 3, -3, 86400, -86400].map((h) =>
    Math.abs(h) === 86400 ? h : h * 3600,
  );
  const pairsByShift = new Map();
  for (const s of shifts) {
    const pairs = [];
    for (const u of usgs) {
      const t = u.t + s;
      for (let i = lower(t - W); i < times.length && times[i] <= t + W; i++) {
        const a = afad[i];
        const d = haversineKm(u.lat, u.lon, a.lat, a.lon);
        if (d <= D)
          pairs.push({
            dt: a.t - t,
            d,
            dmag: a.mag - u.mag,
            ddep: a.dep - u.dep,
            umt: u.mt,
            amt: a.mt,
            umag: u.mag,
          });
      }
    }
    pairsByShift.set(s, pairs);
  }
  const real = pairsByShift.get(0);
  const nulls = shifts.filter((s) => s !== 0).map((s) => pairsByShift.get(s));
  const count = (arr, f) => arr.reduce((n, p) => n + (f(p) ? 1 : 0), 0);
  const nullMean = (f) =>
    nulls.reduce((n, arr) => n + count(arr, f), 0) / nulls.length;

  const dtBins = [];
  for (let b = 0; b < 60; b += 1) {
    const f = (p) => Math.abs(p.dt) >= b && Math.abs(p.dt) < b + 1 && p.d <= 60;
    dtBins.push({
      from: b,
      to: b + 1,
      real: count(real, f),
      null: nullMean(f),
    });
  }
  const dBins = [];
  for (let b = 0; b < 150; b += 5) {
    const f = (p) => p.d >= b && p.d < b + 5 && Math.abs(p.dt) <= 5;
    dBins.push({ from: b, to: b + 5, real: count(real, f), null: nullMean(f) });
  }
  const grid = [];
  for (const T of [2, 3, 5, 8, 10, 16, 20, 30, 60]) {
    for (const Dk of [10, 20, 30, 50, 60, 80, 100]) {
      const f = (p) => Math.abs(p.dt) <= T && p.d <= Dk;
      const r = count(real, f);
      const n = nullMean(f);
      grid.push({
        seconds: T,
        km: Dk,
        realPairs: r,
        nullPairs: +n.toFixed(2),
        estFalseRate: r ? +(n / r).toFixed(4) : null,
      });
    }
  }
  const pct = (arr, q) => {
    const s = [...arr].sort((a, b) => a - b);
    return s.length
      ? s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))]
      : null;
  };
  const core = real.filter((p) => Math.abs(p.dt) <= 5 && p.d <= 30);
  const result = {
    database: url.pathname.slice(1),
    afad: afad.length,
    usgs: usgs.length,
    searchWindow: { seconds: W, km: D },
    shiftsSeconds: shifts,
    pairsPerShift: Object.fromEntries(
      [...pairsByShift].map(([s, p]) => [s, p.length]),
    ),
    core: {
      definition: '|dt| <= 5 s ve d <= 30 km (gerçek veri)',
      pairs: core.length,
      signedDtMedian: pct(
        core.map((p) => p.dt),
        0.5,
      ),
      absDt: [0.5, 0.9, 0.95, 0.99].map((q) =>
        pct(
          core.map((p) => Math.abs(p.dt)),
          q,
        ),
      ),
      km: [0.5, 0.9, 0.95, 0.99].map((q) =>
        pct(
          core.map((p) => p.d),
          q,
        ),
      ),
      absDmag: [0.5, 0.9, 0.95, 0.99].map((q) =>
        pct(
          core
            .filter((p) => p.dmag != null && !isNaN(p.dmag))
            .map((p) => Math.abs(p.dmag)),
          q,
        ),
      ),
      absDdep: [0.5, 0.9].map((q) =>
        pct(
          core
            .filter((p) => p.ddep != null && !isNaN(p.ddep))
            .map((p) => Math.abs(p.ddep)),
          q,
        ),
      ),
    },
    dtHistogram: dtBins,
    distanceHistogram: dBins,
    windowGrid: grid,
  };
  writeFileSync(
    args.out ?? 'calibration.json',
    JSON.stringify(result, null, 1),
  );
  console.log(
    JSON.stringify(
      {
        afad: result.afad,
        usgs: result.usgs,
        pairsPerShift: result.pairsPerShift,
        core: result.core,
      },
      null,
      1,
    ),
  );
  console.log('seconds km real null falseRate');
  for (const g of grid)
    console.log(g.seconds, g.km, g.realPairs, g.nullPairs, g.estFalseRate);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
