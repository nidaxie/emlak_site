#!/usr/bin/env node
/**
 * Mahalle Endeksi / Aşama 2 — yeni hizmetler için erişim eşiği duyarlılığı ve
 * Senaryo A / B / C karşılaştırması. SALT OKUR (geçici tablolar + ROLLBACK);
 * aktif endeks (neighborhood_analyses) DEĞİŞMEZ. Sonuçlar yalnız rapor dosyasıdır.
 *
 *   node --env-file=.env apps/api/prisma/mahalle-endeksi-a2-scenarios.mjs
 *
 * A: neighborhood_analysis_archive ('scenario-a-pre-a2'): karma sınır, 14 hizmet, v1.
 * B: neighborhood_analyses (güncel): KBB 2024 sınırı, 14 hizmet, v1, yeni örnekleme.
 * C: B + Ulaşım kategorisine akaryakıt ve halka açık şarj (aday eşiklerle).
 *    İbadet yeri puana girmez (bilgi amaçlı ayrı gösterge).
 * EPDK şarj verisi YEREL işlenmiş dosyadan geçici tabloya okunur; veri tabanına
 * kalıcı yazılmaz (yayın/saklama izni doğrulanmadı).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROOT = resolve(import.meta.dirname, '../../..');
const Y = resolve(ROOT, 'yuvaveriler');
const REP = resolve(Y, 'reports/mahalle-endeksi-a2');
mkdirSync(REP, { recursive: true });
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const q = async (s, p = []) => (await db.query(s, p)).rows;
const CATS = ['HEALTH_EMERGENCY', 'TRANSPORT', 'EDUCATION_SOCIAL', 'GREEN_ENVIRONMENT', 'DAILY_NEEDS'];
const TRANSPORT_V1 = ['transit_stop', 'frequent_transit_stop'];
// Duyarlılık için denenen eşikler (kuş uçuşu metre).
const GRID = { fuel: [1000, 2000, 3000, 5000, 10000], ev: [1000, 2000, 3000, 5000, 10000], worship: [150, 250, 400, 500, 800, 1000] };
// Aday eşikler (gerekçe raporda): akaryakıt 3 km, şarj 5 km (DC hızlı şarj için ayrıca), ibadet 400 m
// (Mekânsal Planlar Yapım Yönetmeliği semt camii etki alanı; yalnız bilgi, puana girmez).
export const CANDIDATE = { fuel: 3000, ev: 5000, worship: 400 };
const r2 = (x, n = 2) => (x === null || x === undefined || Number.isNaN(x) ? null : Number(x.toFixed(n)));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const quant = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = p * (s.length - 1); const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
function ranks(a) { const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]); const r = new Array(a.length);
  for (let i = 0; i < idx.length;) { let j = i; while (j < idx.length && idx[j][0] === idx[i][0]) j++; for (let k = i; k < j; k++) r[idx[k][1]] = (i + j - 1) / 2; i = j; } return r; }
function pearson(a, b) { const [ma, mb] = [mean(a), mean(b)]; let n = 0, x = 0, y = 0;
  a.forEach((v, i) => { n += (v - ma) * (b[i] - mb); x += (v - ma) ** 2; y += (b[i] - mb) ** 2; }); return n / Math.sqrt(x * y); }
const spearman = (a, b) => pearson(ranks(a), ranks(b));

async function loadFacilities() {
  // Akaryakıt: tüm aday (647) ve doğrulanmış güncellik (KBB 2023-yalnız hariç).
  await q(`create temp table fac as
    select 'fuel_all' t, s.location::geometry g from neighborhood_service_points s where s."serviceType" = 'fuel_station'
    union all select 'fuel_verified', s.location::geometry from neighborhood_service_points s
      where s."serviceType" = 'fuel_station' and not ('KBB_2023_ONLY_CURRENCY_UNVERIFIED' = any(s."qualityFlags"))
    union all select 'worship', s.location::geometry from neighborhood_service_points s where s."serviceType" = 'worship_place'`);
  const ev = JSON.parse(readFileSync(resolve(Y, 'processed/mahalle-endeksi-a1/epdk-api/konya-sarj-istasyonlari.geojson'), 'utf8')).features;
  const rows = ev.map((f) => ({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], access: f.properties.access,
    dc: f.properties.dcSocketCount, low: f.properties.qualityFlags.includes('LOW_COORD_PRECISION_LE_3_DECIMALS') }));
  // Aynı koordinattaki istasyonlar tek konum (yapay avantaj yok).
  await q(`insert into fac select distinct on (t, lon, lat) t, ST_SetSRID(ST_MakePoint(lon, lat), 4326) from (
      select 'ev_public' t, x.* from jsonb_to_recordset($1::jsonb) x(lon float8, lat float8, access text, dc int, low boolean) where x.access = 'public'
      union all select 'ev_public_dc', x.* from jsonb_to_recordset($1::jsonb) x(lon float8, lat float8, access text, dc int, low boolean) where x.access = 'public' and x.dc > 0
      union all select 'ev_public_precise', x.* from jsonb_to_recordset($1::jsonb) x(lon float8, lat float8, access text, dc int, low boolean) where x.access = 'public' and not x.low
      union all select 'ev_all_incl_private', x.* from jsonb_to_recordset($1::jsonb) x(lon float8, lat float8, access text, dc int, low boolean)) z`,
  [JSON.stringify(rows)]);
  await q(`create index on fac using gist (g)`);
  await q(`create index on fac (t)`);
  await q(`analyze fac`);
  return { evStations: rows.length, evPublic: rows.filter((r) => r.access === 'public').length,
    evPublicLocations: (await q(`select count(*)::int n from fac where t = 'ev_public'`))[0].n,
    counts: Object.fromEntries((await q(`select t, count(*)::int n from fac group by 1`)).map((r) => [r.t, r.n])) };
}

async function nearest() {
  await q(`create temp table sp as select s."neighborhoodId" nid, d.path[1] pid, d.geom g from neighborhood_sampling_inputs s
    join pilot_neighborhoods p on p.id = s."neighborhoodId", lateral ST_Dump(s.points) d`);
  await q(`create index on sp using gist (g)`);
  const types = (await q(`select distinct t from fac order by t`)).map((r) => r.t);
  const out = new Map();
  for (const t of types) {
    const rows = await q(`select sp.nid, sp.pid, (select min(ST_Distance(f.g::geography, sp.g::geography)) from (
        select f.g from fac f where f.t = $1 order by f.g <-> sp.g limit 8) f) d from sp`, [t]);
    for (const r of rows) {
      if (!out.has(r.nid)) out.set(r.nid, {});
      (out.get(r.nid)[t] ??= []).push(r.d);
    }
  }
  return out;
}

const score = (ds, th) => (ds?.length ? (100 * ds.filter((d) => d !== null && d <= th).length) / ds.length : null);

function scoreC(ind, extra, basis) {
  const ss = { ...ind.serviceScores, ...extra };
  const cat = {};
  for (const c of CATS) {
    if (c !== 'TRANSPORT') { cat[c] = ind.categoryScores[c]; continue; }
    const v = [...TRANSPORT_V1.map((t) => ss[t]), ...Object.values(extra)];
    cat[c] = v.some((x) => x === null || x === undefined) ? null : mean(v);
  }
  const valid = CATS.filter((c) => cat[c] !== null).length;
  // Mevcut kural (neighborhood-features.ts): AREA_FALLBACK mahallede genel puan üretilmez.
  const fallback = basis === 'AREA_FALLBACK';
  const overall = valid === 5 && !fallback ? mean(CATS.map((c) => cat[c])) : null;
  return { overall, cat, status: overall !== null ? 'COMPLETED' : fallback && valid > 0 ? 'PARTIAL_DATA' : valid >= 3 ? 'PARTIAL_DATA' : valid > 0 ? 'INSUFFICIENT_DATA' : 'DATA_UNAVAILABLE' };
}

async function main() {
  await db.connect();
  await q('begin transaction isolation level repeatable read');
  const out = { generatedAt: new Date().toISOString(), dbWrites: 'none (temp tables + ROLLBACK)', candidateThresholdsM: CANDIDATE, testedThresholdsM: GRID };
  try {
    out.facilities = await loadFacilities();
    const D = await nearest();
    const base = await q(`select p.id, p.name, p."districtName" district, b."areaM2" area, 'RURAL_NEIGHBORHOOD' = any(b."qualityFlags") rural,
        s."coreUrban" core, s.basis, s."pointCount" pc, a."overallScore"::float8 b_overall, a.indicators b_ind,
        x."overallScore"::float8 a_overall, x.indicators a_ind, ab."areaM2" a_area
      from pilot_neighborhoods p join neighborhood_boundaries b on b."neighborhoodId" = p.id
      join neighborhood_sampling_inputs s on s."neighborhoodId" = p.id
      join neighborhood_analyses a on a."neighborhoodId" = p.id
      join neighborhood_analysis_archive x on x."neighborhoodId" = p.id and x."archiveLabel" = 'scenario-a-pre-a2'
      join neighborhood_boundary_archive ab on ab."neighborhoodId" = p.id and ab."boundaryVersion" = 'mixed-osm-kbb-pre-a2'
      order by p."districtName", p.name`);

    // --- Eşik duyarlılığı: nokta düzeyi en yakın mesafe dağılımı ve kapsanma oranı
    const groups = { all: () => true, urbanCore: (n) => n.core, nonCore: (n) => !n.core, rural: (n) => n.rural };
    out.nearestDistanceM = {};
    out.sensitivity = {};
    for (const [key, grid] of [['fuel_all', GRID.fuel], ['fuel_verified', GRID.fuel], ['ev_public', GRID.ev], ['ev_public_dc', GRID.ev],
      ['ev_public_precise', GRID.ev], ['ev_all_incl_private', GRID.ev], ['worship', GRID.worship]]) {
      out.nearestDistanceM[key] = {}; out.sensitivity[key] = {};
      for (const [g, f] of Object.entries(groups)) {
        const ns = base.filter(f);
        const pts = ns.flatMap((n) => D.get(n.id)?.[key] ?? []).filter((d) => d !== null);
        out.nearestDistanceM[key][g] = { neighborhoods: ns.length, points: pts.length, p25: r2(quant(pts, 0.25), 0), median: r2(quant(pts, 0.5), 0),
          p75: r2(quant(pts, 0.75), 0), p90: r2(quant(pts, 0.9), 0) };
        out.sensitivity[key][g] = Object.fromEntries(grid.map((th) => {
          const sc = ns.map((n) => score(D.get(n.id)?.[key], th));
          return [th, { meanServiceScore: r2(mean(sc)), neighborhoodsZero: sc.filter((s) => s === 0).length, neighborhoodsFull: sc.filter((s) => s === 100).length }];
        }));
      }
    }

    // --- Senaryolar
    const rows = base.map((n) => {
      const extra = { fuel_station: score(D.get(n.id)?.fuel_all, CANDIDATE.fuel), ev_charging_public: score(D.get(n.id)?.ev_public, CANDIDATE.ev) };
      const c = scoreC(n.b_ind, extra, n.basis);
      const cv = scoreC(n.b_ind, { fuel_station: score(D.get(n.id)?.fuel_verified, CANDIDATE.fuel), ev_charging_public: extra.ev_charging_public }, n.basis);
      const cf = scoreC(n.b_ind, { fuel_station: extra.fuel_station }, n.basis);
      return { id: n.id, name: n.name, district: n.district, rural: n.rural, core: n.core, basis: n.basis,
        areaOldKm2: r2(n.a_area / 1e6, 4), areaNewKm2: r2(n.area / 1e6, 4), areaChangePct: r2(100 * (n.area - n.a_area) / n.a_area),
        A: { status: n.a_ind.status, overall: n.a_overall, cat: n.a_ind.categoryScores }, B: { status: n.b_ind.status, overall: n.b_overall, cat: n.b_ind.categoryScores },
        C: { status: c.status, overall: r2(c.overall), cat: c.cat, fuelScore: r2(extra.fuel_station), evScore: r2(extra.ev_charging_public) },
        C_verifiedFuel: { status: cv.status, overall: r2(cv.overall) }, C_fuelOnly: { status: cf.status, overall: r2(cf.overall) },
        worshipInfo: { score400: r2(score(D.get(n.id)?.worship, CANDIDATE.worship)), medianM: r2(quant((D.get(n.id)?.worship ?? []).filter((d) => d !== null), 0.5), 0) } };
    });
    const summ = (key) => {
      const full = rows.filter((r) => r[key].status === 'COMPLETED');
      return { completed: full.length, partial: rows.filter((r) => r[key].status === 'PARTIAL_DATA').length,
        other: rows.filter((r) => !['COMPLETED', 'PARTIAL_DATA'].includes(r[key].status)).length,
        overallMean: r2(mean(full.map((r) => r[key].overall))),
        categoryMeans: Object.fromEntries(CATS.map((c) => [c, r2(mean(rows.map((r) => r[key].cat?.[c]).filter((v) => v !== null && v !== undefined)))])),
        byDistrict: Object.fromEntries(['Karatay', 'Meram', 'Selçuklu'].map((d) => [d, r2(mean(full.filter((r) => r.district === d).map((r) => r[key].overall)))])),
        urbanCoreMean: r2(mean(full.filter((r) => r.core).map((r) => r[key].overall))), ruralMean: r2(mean(full.filter((r) => r.rural).map((r) => r[key].overall))) };
    };
    out.scenarios = { A: summ('A'), B: summ('B'), C: summ('C') };
    out.scenarios.C_verifiedFuel = { completed: rows.filter((r) => r.C_verifiedFuel.status === 'COMPLETED').length,
      overallMean: r2(mean(rows.filter((r) => r.C_verifiedFuel.status === 'COMPLETED').map((r) => r.C_verifiedFuel.overall))) };
    out.scenarios.C_fuelOnly = { completed: rows.filter((r) => r.C_fuelOnly.status === 'COMPLETED').length,
      overallMean: r2(mean(rows.filter((r) => r.C_fuelOnly.status === 'COMPLETED').map((r) => r.C_fuelOnly.overall))) };
    const cmp = (x, y) => {
      const both = rows.filter((r) => r[x].status === 'COMPLETED' && r[y].status === 'COMPLETED');
      const d = both.map((r) => ({ name: r.name, district: r.district, from: r2(r[x].overall), to: r2(r[y].overall), delta: r2(r[y].overall - r[x].overall) }));
      const rx = ranks(both.map((r) => -r[x].overall)), ry = ranks(both.map((r) => -r[y].overall));
      const shifts = both.map((r, i) => Math.abs(rx[i] - ry[i]));
      return { comparable: both.length, statusChanged: rows.filter((r) => r[x].status !== r[y].status).length,
        meanAbsDelta: r2(mean(d.map((v) => Math.abs(v.delta)))), maxAbsDelta: r2(Math.max(0, ...d.map((v) => Math.abs(v.delta)))),
        spearman: both.length > 2 ? r2(spearman(both.map((r) => r[x].overall), both.map((r) => r[y].overall)), 4) : null,
        meanRankShift: r2(mean(shifts)), maxRankShift: Math.max(0, ...shifts),
        topMovers: d.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 10) };
    };
    out.comparisons = { A_vs_B: cmp('A', 'B'), B_vs_C: cmp('B', 'C') };
    const ac = rows.map((r) => Math.abs(r.areaChangePct));
    out.areaChange = { meanAbsPct: r2(mean(ac)), over1pct: ac.filter((v) => v > 1).length, over5pct: ac.filter((v) => v > 5).length,
      top: [...rows].sort((a, b) => Math.abs(b.areaChangePct) - Math.abs(a.areaChangePct)).slice(0, 10)
        .map((r) => ({ name: r.name, district: r.district, oldKm2: r.areaOldKm2, newKm2: r.areaNewKm2, pct: r.areaChangePct })) };
    out.rows = rows;
  } finally {
    await q('rollback');
    await db.end();
  }
  writeFileSync(resolve(REP, 'scenarios.json'), JSON.stringify(out, null, 1));
  // Aşama 3: deneysel Senaryo C kaldırıldı; sonuçları artık veri tabanına yazılmaz
  // (--store-scenario-c seçeneği kaldırıldı). Bu betik A2 tarihsel kanıtını yeniden üretir.
  if (process.argv.includes('--store-scenario-c')) throw new Error('Senaryo C Aşama 3 ile kaldırıldı.');
  const { rows, ...brief } = out;
  console.log(JSON.stringify({ ...brief, comparisons: Object.fromEntries(Object.entries(out.comparisons).map(([k, v]) => [k, { ...v, topMovers: v.topMovers.slice(0, 3) }])) }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
