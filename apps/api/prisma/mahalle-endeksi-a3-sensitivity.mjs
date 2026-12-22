#!/usr/bin/env node
/**
 * Mahalle Endeksi / Aşama 3 — yeni puanlı türler için eşik duyarlılığı (SALT OKUR).
 *   node --env-file=.env apps/api/prisma/mahalle-endeksi-a3-sensitivity.mjs
 * Akaryakıt: aktif 503 kayıt (144 güncelliği belirsiz kayıt dışarıda), 1/2/3/5/10 km.
 * İbadet yeri: 3.266 kayıt, 150/250/400/500/1000 m.
 * Ayrıca ibadet yerinin Eğitim ve sosyal yaşam kategorisine etkisi (eğitim türlerini
 * bastırıp bastırmadığı) ve akaryakıtın Ulaşım kategorisine etkisi ölçülür.
 * Mesafe: örnek noktadan en yakın tesise PostGIS geography (kuş uçuşu) mesafesi,
 * mahalle sınırı dışındaki tesisler dahil — neighborhood-index.service.ts ile aynı.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROOT = resolve(import.meta.dirname, '../../..');
const REP = resolve(ROOT, 'yuvaveriler/reports/mahalle-endeksi-a3');
mkdirSync(REP, { recursive: true });
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const q = async (s, p = []) => (await db.query(s, p)).rows;
export const GRID = { fuel_station: [1000, 2000, 3000, 5000, 10000], worship_place: [150, 250, 400, 500, 1000] };
export const CANDIDATE = { fuel_station: 3000, worship_place: 400 };
const r2 = (x, n = 2) => (x === null || x === undefined || Number.isNaN(x) ? null : Number(x.toFixed(n)));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const quant = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const i = p * (s.length - 1); const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
const score = (ds, th) => (ds?.length ? (100 * ds.filter((d) => d !== null && d <= th).length) / ds.length : null);

await db.connect();
await q('begin transaction isolation level repeatable read');
const out = { generatedAt: new Date().toISOString(), dbWrites: 'none (temp tables + ROLLBACK)', grid: GRID, candidate: CANDIDATE };
try {
  out.counts = await q(`select "scoringType", count(*)::int n from neighborhood_scoring_services
    where "scoringType" in ('fuel_station', 'worship_place') group by 1 order by 1`);
  await q(`create temp table sp as select s."neighborhoodId" nid, d.path[1] pid, d.geom::geography g from neighborhood_sampling_inputs s
    join pilot_neighborhoods p on p.id = s."neighborhoodId", lateral ST_Dump(s.points) d`);
  const D = new Map();
  for (const t of Object.keys(GRID)) {
    await q(`drop table if exists fac; create temp table fac as select location g from neighborhood_scoring_services where "scoringType" = '${t}'`);
    await q(`create index on fac using gist (g); analyze fac`);
    const rows = await q(`select sp.nid, (select ST_Distance(f.g, sp.g) from (select g from fac order by g <-> sp.g limit 8) f order by 1 limit 1) d from sp order by nid, pid`);
    for (const r of rows) { if (!D.has(r.nid)) D.set(r.nid, {}); (D.get(r.nid)[t] ??= []).push(r.d); }
  }
  const nbs = await q(`select p.id, p.name, p."districtName" district, s."coreUrban" core, s.basis, 'RURAL_NEIGHBORHOOD' = any(b."qualityFlags") rural,
      a.indicators->'serviceScores' ss, a.indicators->'categoryScores' cs, a.indicators->>'status' status
    from pilot_neighborhoods p join neighborhood_sampling_inputs s on s."neighborhoodId" = p.id
    join neighborhood_boundaries b on b."neighborhoodId" = p.id
    join neighborhood_analyses a on a."neighborhoodId" = p.id and a."methodologyVersion" = 'yuva-nbh-access-v1'`);
  const groups = { all: () => true, urbanCore: (n) => n.core, nonCore: (n) => !n.core, rural: (n) => n.rural };
  out.nearestDistanceM = {}; out.sensitivity = {};
  for (const t of Object.keys(GRID)) {
    out.nearestDistanceM[t] = {}; out.sensitivity[t] = {};
    for (const [g, f] of Object.entries(groups)) {
      const ns = nbs.filter(f);
      const pts = ns.flatMap((n) => D.get(n.id)?.[t] ?? []).filter((d) => d !== null);
      out.nearestDistanceM[t][g] = { neighborhoods: ns.length, points: pts.length, p25: r2(quant(pts, 0.25), 0), median: r2(quant(pts, 0.5), 0), p75: r2(quant(pts, 0.75), 0), p90: r2(quant(pts, 0.9), 0) };
      out.sensitivity[t][g] = Object.fromEntries(GRID[t].map((th) => {
        const sc = ns.map((n) => score(D.get(n.id)?.[t], th));
        return [th, { meanServiceScore: r2(mean(sc)), neighborhoodsZero: sc.filter((s) => s === 0).length, neighborhoodsFull: sc.filter((s) => s === 100).length }];
      }));
    }
  }
  // Kategori etkisi: v1 kategori puanı ↔ yeni tür eklendiğinde (eşit ağırlık) kategori puanı
  const eff = (t, cat, types, th) => {
    const rows = nbs.filter((n) => n.cs[cat] !== null).map((n) => {
      const s = score(D.get(n.id)?.[t], th);
      const v = [...types.map((x) => n.ss[x]), s];
      return { old: n.cs[cat], new: v.some((x) => x === null) ? null : mean(v), svc: s };
    }).filter((r) => r.new !== null);
    const d = rows.map((r) => r.new - r.old);
    return { neighborhoods: rows.length, oldMean: r2(mean(rows.map((r) => r.old))), newMean: r2(mean(rows.map((r) => r.new))),
      meanDelta: r2(mean(d)), minDelta: r2(Math.min(...d)), maxDelta: r2(Math.max(...d)),
      loweredOver10: d.filter((x) => x < -10).length, raisedOver10: d.filter((x) => x > 10).length };
  };
  out.categoryEffect = {
    TRANSPORT: Object.fromEntries(GRID.fuel_station.map((th) => [th, eff('fuel_station', 'TRANSPORT', ['transit_stop', 'frequent_transit_stop'], th)])),
    EDUCATION_SOCIAL: Object.fromEntries(GRID.worship_place.map((th) => [th, eff('worship_place', 'EDUCATION_SOCIAL', ['primary_school', 'middle_school', 'high_school'], th)])),
  };
  // Eğitim türlerinin kategori içi payı: aday eşikte ibadet yeri tek başına kategoriyi ne kadar belirliyor?
  const share = nbs.filter((n) => n.cs.EDUCATION_SOCIAL !== null).map((n) => {
    const w = score(D.get(n.id)?.worship_place, CANDIDATE.worship_place);
    const edu = mean(['primary_school', 'middle_school', 'high_school'].map((x) => n.ss[x]));
    return { edu, w };
  });
  out.educationVsWorship400 = { neighborhoods: share.length, eduMean: r2(mean(share.map((s) => s.edu))), worshipMean: r2(mean(share.map((s) => s.w))),
    worshipAboveEduBy30: share.filter((s) => s.w - s.edu > 30).length, weightOfWorshipInCategory: 0.25 };
} finally {
  await q('rollback');
  await db.end();
}
writeFileSync(resolve(REP, 'sensitivity.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ counts: out.counts, nearest: out.nearestDistanceM, categoryEffect: out.categoryEffect, educationVsWorship400: out.educationVsWorship400 }, null, 1));
