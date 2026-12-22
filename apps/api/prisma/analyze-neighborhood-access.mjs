#!/usr/bin/env node
/**
 * FAZ 7 / Paket 2 — Konya pilot mahalleleri için hizmet erişim analizi.
 *
 * 1. Örnekleme: EPSG:3035 (eşit alan) genel başlangıçlı kare ızgara merkezleri;
 *    yerleşim odaklı (OSM landuse=residential ∩ mahalle) ve alan ağırlıklı.
 *    20'den az noktada adım yarılanır (en çok 3 kez) → deterministik.
 * 2. Mesafe: her nokta × hizmet türü için PostGIS'te en yakın gerçek jeodezik
 *    mesafe (KNN adayları + ST_Distance sıralaması). Komşu mahalle hizmeti sayılır.
 * 3. Puanlama: src/.../service-access-scoring.ts (API ile aynı kod).
 * 4. Duyarlılık: ızgara, eşik ±%20, ağırlık, belirsiz tekrar, alan/yerleşim, sınıf.
 * 5. --apply: sonuçları neighborhood_analyses'a yazar (aynı sürümün önceki
 *    satırlarını değiştirir). Varsayılan salt okunur.
 *
 * 6. --store-inputs: örnek noktaları ve yerleşim girdisini neighborhood_sampling_inputs'a
 *    yazar; API (FAZ 7 / Paket 3) endeksi ham dosya olmadan buradan yeniden hesaplar.
 *    --apply sonuçları API'nin veri sürümünü taşımaz: ardından yönetim ucundan
 *    (POST /neighborhood-intelligence/admin/recompute) yeniden hesaplanmalıdır.
 *
 *   node prisma/analyze-neighborhood-access.mjs [--quick] [--apply | --store-inputs] [--confirm-target=emlak]
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import {
  ALGORITHM_VERSION, CATEGORIES, CATEGORY_WEIGHTS, SERVICE_TYPES, ACCESS_CLASSES, classify, scoreNeighborhood, serviceScore,
} from '../src/modules/neighborhood-intelligence/analysis/service-access-scoring.ts';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : true];
}));
const ROOT = resolve(import.meta.dirname, '../../..');
// Aşama 2: --out-dir / --report-dir ile FAZ 7 çıktılarının üzerine yazılmaz (varsayılan değişmedi).
const OUT = resolve(ROOT, args['out-dir'] ?? 'yuvaveriler/processed/neighborhood');
const REP = resolve(ROOT, args['report-dir'] ?? 'yuvaveriler/reports/faz7-paket2');
mkdirSync(OUT, { recursive: true });
mkdirSync(REP, { recursive: true });
const MIN_POINTS = 20;
const MIN_SETTLEMENT_M2 = 10000;
const MIN_REPRESENTATION = 0.5;
const MIN_CORE_SHARE = 0.5;
const PRIMARY = 'settlement-250';
const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('schema');
const target = url.pathname.slice(1);
if ((args.apply || args['store-inputs']) && args['confirm-target'] !== target) throw new Error(`Yazma için --confirm-target=${target} gerekli.`);
const db = new pg.Client({ connectionString: url.toString() });
const q = async (s, p = []) => (await db.query(s, p)).rows;
const TYPES = SERVICE_TYPES.map((s) => s.type);
const T = Object.fromEntries(SERVICE_TYPES.map((s) => [s.type, s.thresholdM]));
const round = (x, n = 2) => (x === null || x === undefined ? null : Number(x.toFixed(n)));
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function ranks(a) {
  const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
  const r = new Array(a.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j < idx.length && idx[j][0] === idx[i][0]) j++;
    for (let k = i; k < j; k++) r[idx[k][1]] = (i + j - 1) / 2;
    i = j;
  }
  return r;
}
function pearson(a, b) {
  const [ma, mb] = [mean(a), mean(b)];
  let [n, x, y] = [0, 0, 0];
  a.forEach((v, i) => { n += (v - ma) * (b[i] - mb); x += (v - ma) ** 2; y += (b[i] - mb) ** 2; });
  return n / Math.sqrt(x * y);
}
const spearman = (a, b) => pearson(ranks(a), ranks(b));

async function loadBase() {
  await q('set max_parallel_workers_per_gather = 0');
  const src = resolve(ROOT, 'yuvaveriler/raw/osm_overpass_konya/landuse-residential.json');
  const buf = readFileSync(src);
  const j = JSON.parse(buf);
  await q('create temp table res_part (g geometry)');
  for (const e of j.elements) {
    const lines = e.type === 'way' ? [e.geometry] : e.type === 'relation' ? e.members.filter((m) => m.geometry).map((m) => m.geometry) : [];
    if (!lines.length) continue;
    await q(`insert into res_part select ST_CollectionExtract(ST_MakeValid(ST_BuildArea(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326))), 3)`,
      [JSON.stringify({ type: 'MultiLineString', coordinates: lines.map((l) => l.map((p) => [p.lon, p.lat])) })]);
  }
  await q(`create temp table nb as
    select n.id, n.name, d.name district, b.geometry g4326, ST_MakeValid(ST_Transform(b.geometry, 3035)) g, b."areaM2" area,
      'RURAL_NEIGHBORHOOD' = any(b."qualityFlags") rural, b."qualityFlags" flags, b.source
    from neighborhood_boundaries b join neighborhoods n on n.id = b."neighborhoodId" join districts d on d.id = n."districtId"
    join cities c on c.id = d."cityId" where c.name = 'Konya' and d.name in ('Karatay', 'Meram', 'Selçuklu')`);
  await q(`create temp table res as select ST_Union(ST_Transform(g, 3035)) g from res_part where g is not null and not ST_IsEmpty(g)`);
  await q(`alter table nb add sg geometry, add sarea float8`);
  await q(`update nb set sg = ST_CollectionExtract(ST_Intersection(nb.g, res.g), 3) from res`);
  await q(`update nb set sarea = ST_Area(sg)`);
  // Ana kentsel doku: 250 m tamponlu yerleşim alanlarının en büyük bağlı parçası.
  await q(`create temp table agg as select g from (select (ST_Dump(ST_Union(ST_Buffer(g, 250)))).geom g from (select (ST_Dump(g)).geom g from res) r) x
    order by ST_Area(g) desc limit 1`);
  await q(`alter table nb add core_share float8, add sp_n int, add sp_in float8`);
  await q(`update nb set core_share = case when sarea > 0 then ST_Area(ST_Intersection(nb.sg, agg.g)) / sarea else 0 end from agg`);
  // Yerleşim poligonu temsil denetimi: mahalledeki sağlık/eğitim/günlük ihtiyaç/ibadet
  // noktalarının yerleşim alanına ≤100 m olan payı.
  await q(`create temp table rb as select ST_Buffer(g, 100) g from res`);
  await q(`update nb set sp_n = x.n, sp_in = x.r from (select nb.id, count(*)::int n, avg(ST_Covers(rb.g, ST_Transform(s.location::geometry, 3035))::int)::float8 r
    from rb, nb join neighborhood_service_points s on ST_Covers(nb.g4326, s.location::geometry)
    where s."analysisCategory" in ('HEALTH_EMERGENCY', 'EDUCATION_SOCIAL', 'DAILY_NEEDS') or s."serviceType" = 'worship' group by 1) x where x.id = nb.id`);
  await q(`alter table nb add settled boolean`);
  await q(`update nb set settled = sarea >= ${MIN_SETTLEMENT_M2} and not (coalesce(sp_n, 0) >= 5 and sp_in < ${MIN_REPRESENTATION})`);
  await q(`create temp table svc as select distinct s.id, s."scoringType" t, s."accessGeometry" ag, s.location, p."sourceId", s."normalizedName" nn
    from neighborhood_scoring_services s join neighborhood_pois p on p.id = s.id,
      (select ST_Buffer(ST_Union(g4326)::geography, 20000)::geometry b from nb) x where ST_Covers(x.b, s.location::geometry)`);
  // Belirsiz/olası tekrar çiftlerinin ikinci üyesi (duyarlılık için)
  await q(`create temp table pend as select greatest(d."poiAId", d."poiBId") id from poi_duplicate_candidates d where d.status = 'PENDING'`);
  for (const t of TYPES) {
    await q(`create temp table svc_${t} as select id, ag, location, id in (select id from pend) pending from svc where t = '${t}'`);
    await q(`create index on svc_${t} using gist (ag)`);
    await q(`analyze svc_${t}`);
  }
  const [{ h, n }] = await q(`select md5(string_agg(t || id::text || md5(ST_AsEWKB(location::geometry)::text), '' order by t, id)) h, count(*)::int n from svc`);
  return { settlementFile: { path: 'yuvaveriler/raw/osm_overpass_konya/landuse-residential.json', bytes: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'), snapshot: j.osm3s.timestamp_osm_base }, servicesMd5: h, serviceRows: n };
}

async function sample(basis, step) {
  const tbl = `pts_${basis}_${step}`;
  await q(`create temp table ${tbl} (pid serial, nid uuid, gg geography, used_step int)`);
  const geom = basis === 'settlement' ? 'case when settled then sg else g end' : 'g';
  let s = step;
  for (let i = 0; i < 4; i++, s /= 2) {
    await q(`with n as (select id, ${geom} g from nb where id not in (select nid from ${tbl})),
        c as (select n.id, ST_Centroid(sq.geom) p, n.g from n cross join lateral ST_SquareGrid(${s}, n.g) sq where ST_Intersects(sq.geom, n.g)),
        k as (select id, p from c where ST_Covers(g, p)),
        ok as (select id from k group by id having count(*) >= ${i === 3 ? 1 : MIN_POINTS})
      insert into ${tbl} (nid, gg, used_step) select k.id, ST_Transform(p, 4326)::geography, ${Math.round(s)} from k join ok using (id) order by k.id, ST_X(p), ST_Y(p)`);
  }
  await q(`insert into ${tbl} (nid, gg, used_step) select id, ST_Transform(ST_PointOnSurface(${geom}), 4326)::geography, 0 from nb where id not in (select nid from ${tbl})`);
  await q(`analyze ${tbl}`);
  return tbl;
}

/** Map nid → { step, dist: {type: number[]}, out: {type: boolean[]} } */
async function distances(tbl, { excludePending = false } = {}) {
  const res = new Map((await q(`select nid, count(*)::int n, min(used_step) step from ${tbl} group by 1`))
    .map((r) => [r.nid, { n: r.n, step: r.step, dist: {}, out: {} }]));
  for (const t of TYPES) {
    const rows = await q(`select p.nid, k.d, not ST_Covers(nb.g4326, k.location::geometry) o
      from ${tbl} p join nb on nb.id = p.nid left join lateral (
        select ST_Distance(c.ag, p.gg) d, c.location from (
          select s.ag, s.location from svc_${t} s ${excludePending ? 'where not s.pending' : ''} order by s.ag <-> p.gg limit 8) c order by 1 limit 1) k on true
      order by p.pid`);
    for (const r of rows) {
      const e = res.get(r.nid);
      (e.dist[t] ??= []).push(r.d);
      (e.out[t] ??= []).push(r.o);
    }
  }
  return res;
}

function scoreAll(nbs, D, { thresholds = T, weights = CATEGORY_WEIGHTS } = {}) {
  return new Map(nbs.map((n) => [n.id, scoreNeighborhood(
    Object.fromEntries(TYPES.map((t) => [t, serviceScore(D.get(n.id).dist[t], thresholds[t])])), n.core, weights)]));
}

/** Temel çözümle karşılaştırma: yalnız iki çözümde de endeksi olan mahalleler. */
function compare(nbs, base, alt) {
  const ids = nbs.map((n) => n.id).filter((i) => base.get(i).overallScore !== null && alt.get(i).overallScore !== null);
  const a = ids.map((i) => base.get(i).overallScore);
  const b = ids.map((i) => alt.get(i).overallScore);
  const diff = a.map((x, i) => b[i] - x);
  return { n: ids.length, meanChange: round(mean(diff)), meanAbsChange: round(mean(diff.map(Math.abs))), maxAbsChange: round(Math.max(...diff.map(Math.abs))),
    spearman: round(spearman(a, b), 4), classChanges: a.filter((x, i) => classify(x) !== classify(b[i])).length };
}

const csvEsc = (v) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
const writeCsv = (file, rows) => {
  const cols = Object.keys(rows[0]);
  writeFileSync(file, [cols.join(','), ...rows.map((r) => cols.map((c) => csvEsc(r[c])).join(','))].join('\n') + '\n');
};

async function main() {
  const t0 = Date.now();
  const timings = {};
  const timed = async (k, fn) => { const s = Date.now(); const r = await fn(); timings[k] = round((Date.now() - s) / 1000, 2); return r; };
  await db.connect();
  const inputs = await timed('load', loadBase);
  const nbs = (await q(`select id, name, district, area, rural, flags, source, sarea, settled, core_share, sp_n, sp_in from nb order by district, name, id`))
    .map((n) => ({ ...n, basis: n.settled ? 'SETTLEMENT' : 'AREA_FALLBACK', core: n.core_share >= MIN_CORE_SHARE }));

  const grids = args.quick ? [['settlement', 250]] : [['settlement', 250], ['settlement', 100], ['settlement', 500], ['area', 250], ['area', 500]];
  const runs = {};
  for (const [basis, step] of grids) {
    const key = `${basis}-${step}`;
    const tbl = await timed(`${key}:sample`, () => sample(basis, step));
    const D = await timed(`${key}:distances`, () => distances(tbl));
    runs[key] = { tbl, D, scores: scoreAll(nbs, D), points: [...D.values()].reduce((s, e) => s + e.n, 0) };
    console.log(key, runs[key].points, 'nokta', timings[`${key}:distances`], 's');
  }
  const P = runs[PRIMARY];

  // Mahalle poligonu içindeki benzersiz hizmetler (ham özellikler)
  const inside = await q(`select nb.id, s.t, count(distinct s.id)::int n from nb join svc s on ST_Covers(nb.g4326, s.location::geometry) group by 1, 2`);
  const all = await q(`select nb.id, x."analysisCategory" c, count(*)::int n, count(distinct x."serviceType")::int k from nb
    join neighborhood_service_points x on x."includeInIndex" and ST_Covers(nb.g4326, x.location::geometry) group by 1, 2`);
  const cnt = new Map(inside.map((r) => [`${r.id}|${r.t}`, r.n]));
  const catN = new Map(all.map((r) => [`${r.id}|${r.c}`, r]));

  const raw = nbs.map((n) => {
    const e = P.D.get(n.id);
    const o = { neighborhoodId: n.id, district: n.district, name: n.name, rural: n.rural, areaKm2: round(n.area / 1e6, 4), settlementKm2: round(n.sarea / 1e6, 4),
      coreUrban: n.core, coreShare: round(n.core_share, 3), settlementRepresentation: round(n.sp_in, 3), samplingBasis: n.basis, samplePoints: e.n, sampleStepM: e.step };
    for (const c of CATEGORIES) {
      const r = catN.get(`${n.id}|${c}`);
      o[`${c}_poiCount`] = r?.n ?? 0;
      o[`${c}_serviceTypes`] = r?.k ?? 0;
      o[`${c}_densityPerKm2`] = round((r?.n ?? 0) / (n.area / 1e6), 3);
    }
    for (const t of TYPES) {
      const d = e.dist[t];
      const within = d.map((x) => x !== null && x <= T[t]);
      const cov = within.filter(Boolean).length;
      o[`${t}_count`] = cnt.get(`${n.id}|${t}`) ?? 0;
      o[`${t}_meanM`] = round(mean(d), 1);
      o[`${t}_medianM`] = round(median(d), 1);
      o[`${t}_withinPct`] = round((100 * cov) / d.length);
      o[`${t}_farPct`] = round((100 * d.filter((x) => x > 2 * T[t]).length) / d.length);
      // Eşik içindeki noktalardan en yakın tesisi komşu mahallede olanların payı
      o[`${t}_neighborServedPct`] = cov ? round((100 * within.filter((w, i) => w && e.out[t][i]).length) / cov) : null;
    }
    return o;
  });
  const results = nbs.map((n, i) => {
    const s = P.scores.get(n.id);
    // Yerleşim geometrisi yoksa puan alan ağırlıklıdır: diğerleriyle doğrudan karşılaştırılmaz.
    const fallback = n.basis === 'AREA_FALLBACK';
    return { ...n, ...s, status: fallback && s.status === 'COMPLETED' ? 'PARTIAL_DATA' : s.status,
      overallScore: fallback ? null : s.overallScore, accessClass: fallback ? null : s.accessClass,
      areaBasedScore: fallback ? s.overallScore : null, raw: raw[i] };
  });
  const ok = results.filter((r) => r.overallScore !== null);
  const okNbs = nbs.filter((n) => ok.some((r) => r.id === n.id));
  console.log('durum', Object.entries(Object.groupBy(results, (r) => r.status)).map(([k, v]) => `${k}=${v.length}`).join(' '), 'endeksli', ok.length);

  writeCsv(resolve(OUT, 'feature-matrix.csv'), raw);
  writeCsv(resolve(OUT, 'neighborhood-scores.csv'), results.map((r) => ({ neighborhoodId: r.id, district: r.district, name: r.name, rural: r.rural, coreUrban: r.core,
    samplingBasis: r.basis, status: r.status, overallScore: round(r.overallScore), accessClass: r.accessClass, boundMin: round(r.bounds?.min), boundMax: round(r.bounds?.max),
    ...Object.fromEntries(CATEGORIES.map((c) => [c, round(r.categoryScores[c], 4)])), ...Object.fromEntries(TYPES.map((t) => [`svc_${t}`, round(r.serviceScores[t], 4)])),
    dataCoverage: round(r.dataCoverage), missing: r.missingServiceTypes.join('|') })));
  // K-Means girdisi: yalnız beş kategorisi doğrulanmış mahalleler
  writeCsv(resolve(OUT, 'kmeans-input.csv'), ok.map((r) => ({ neighborhoodId: r.id, district: r.district, name: r.name,
    ...Object.fromEntries(CATEGORIES.map((c) => [c, round(r.categoryScores[c], 6)])),
    ...Object.fromEntries(TYPES.map((t) => [`log_median_${t}`, round(Math.log1p(r.raw[`${t}_medianM`]), 6)])),
    ...Object.fromEntries(CATEGORIES.map((c) => [`log_density_${c}`, round(Math.log1p(r.raw[`${c}_densityPerKm2`]), 6)])) })));
  const dataVersion = `konya-pilot-2026-12-19-${inputs.servicesMd5.slice(0, 8)}`;
  writeFileSync(resolve(OUT, 'kmeans-input.csv.meta.json'), JSON.stringify({ source: 'YUVA analyze-neighborhood-access.mjs', retrieved_at: new Date().toISOString(),
    synthetic: false, algorithmVersion: ALGORITHM_VERSION, dataVersion, rows: ok.length }, null, 1));

  const desc = (a) => { const s = [...a].sort((x, y) => x - y); const at = (p) => s[Math.round(p * (s.length - 1))];
    return { n: s.length, min: round(s[0]), p25: round(at(0.25)), median: round(median(s)), mean: round(mean(s)), p75: round(at(0.75)), max: round(s.at(-1)),
      sd: round(Math.sqrt(mean(s.map((x) => (x - mean(s)) ** 2)))) }; };
  const summary = {
    algorithmVersion: ALGORITHM_VERSION, dataVersion, computedAt: new Date().toISOString(), primaryGrid: PRIMARY, rules: { MIN_POINTS, MIN_SETTLEMENT_M2, MIN_REPRESENTATION, MIN_CORE_SHARE },
    thresholds: SERVICE_TYPES, weights: CATEGORY_WEIGHTS, classes: ACCESS_CLASSES, inputs, neighborhoods: nbs.length,
    status: Object.fromEntries(Object.entries(Object.groupBy(results, (r) => r.status)).map(([k, v]) => [k, v.length])),
    classCounts: Object.fromEntries(ACCESS_CLASSES.map((c) => [c.key, ok.filter((r) => r.accessClass === c.key).length])),
    overall: desc(ok.map((r) => r.overallScore)),
    categories: Object.fromEntries(CATEGORIES.map((c) => [c, desc(ok.map((r) => r.categoryScores[c]))])),
    services: Object.fromEntries(TYPES.map((t) => [t, desc(ok.map((r) => r.serviceScores[t]))])),
    nearestDistanceQuantilesM: Object.fromEntries(TYPES.map((t) => { const d = okNbs.flatMap((n) => P.D.get(n.id).dist[t]).sort((a, b) => a - b);
      return [t, [0.25, 0.5, 0.75, 0.9].map((p) => Math.round(d[Math.round(p * (d.length - 1))]))]; })),
    categoryCorrelation: Object.fromEntries(CATEGORIES.map((a) => [a, Object.fromEntries(CATEGORIES.map((b) =>
      [b, round(pearson(ok.map((r) => r.categoryScores[a]), ok.map((r) => r.categoryScores[b])), 3)]))])),
    areaFallback: results.filter((r) => r.basis === 'AREA_FALLBACK').map((r) => ({ name: r.name, district: r.district, rural: r.rural, core: r.core, areaKm2: round(r.area / 1e6), representation: round(r.sp_in), areaBasedScore: round(r.areaBasedScore) })),
  };

  if (!args.quick) {
    const sens = {};
    const S = (k, sc) => (sens[k] = compare(okNbs, P.scores, sc));
    for (const k of Object.keys(runs)) if (k !== PRIMARY) S(`grid:${k}`, runs[k].scores);
    S('threshold:-20%', scoreAll(nbs, P.D, { thresholds: Object.fromEntries(TYPES.map((t) => [t, T[t] * 0.8])) }));
    S('threshold:+20%', scoreAll(nbs, P.D, { thresholds: Object.fromEntries(TYPES.map((t) => [t, T[t] * 1.2])) }));
    S('threshold:family_health_center=1000', scoreAll(nbs, P.D, { thresholds: { ...T, family_health_center: 1000 } }));
    S('threshold:grocery=500', scoreAll(nbs, P.D, { thresholds: { ...T, grocery: 500 } }));
    S('threshold:transit=400', scoreAll(nbs, P.D, { thresholds: { ...T, transit_stop: 400, frequent_transit_stop: 400 } }));
    S('threshold:green=300', scoreAll(nbs, P.D, { thresholds: { ...T, park: 300, playground: 300 } }));
    for (const c of CATEGORIES) {
      S(`weight:${c}=40%`, scoreAll(nbs, P.D, { weights: Object.fromEntries(CATEGORIES.map((k) => [k, k === c ? 0.4 : 0.15])) }));
      S(`weight:${c}=0%`, scoreAll(nbs, P.D, { weights: Object.fromEntries(CATEGORIES.map((k) => [k, k === c ? 0 : 0.25])) }));
    }
    const Dp = await timed('pendingExcluded:distances', () => distances(P.tbl, { excludePending: true }));
    S('duplicates:pending-excluded', scoreAll(nbs, Dp));
    // Dirichlet(1,..,1) rastgele ağırlıklar (sabit tohum): sıralama kararlılığı
    let seed = 20261219;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 1) / 4294967297; };
    const rho = [];
    const base = ok.map((r) => r.overallScore);
    for (let i = 0; i < 1000; i++) {
      const g = CATEGORIES.map(() => -Math.log(rnd()));
      const s = g.reduce((a, b) => a + b, 0);
      rho.push(spearman(base, ok.map((r) => CATEGORIES.reduce((a, c, j) => a + (r.categoryScores[c] * g[j]) / s, 0))));
    }
    rho.sort((a, b) => a - b);
    sens['weight:random-dirichlet-1000'] = { spearmanP05: round(rho[50], 4), spearmanMedian: round(rho[500], 4), spearmanMin: round(rho[0], 4) };
    sens['class:cutpoints±5'] = { minus5: ok.filter((r) => classify(Math.min(100, r.overallScore + 5)) !== r.accessClass).length,
      plus5: ok.filter((r) => classify(Math.max(0, r.overallScore - 5)) !== r.accessClass).length };
    // Küçük / büyük mahallelerde ızgara etkisi (yerleşim alanına göre üçte birlik dilimler)
    const bySize = [...okNbs].sort((a, b) => a.sarea - b.sarea);
    const third = Math.ceil(bySize.length / 3);
    summary.gridBySize = Object.fromEntries(['small', 'medium', 'large'].map((k, i) => [k, { medianSettlementKm2: round(median(bySize.slice(i * third, (i + 1) * third).map((n) => n.sarea / 1e6)), 3),
      'settlement-500': compare(bySize.slice(i * third, (i + 1) * third), P.scores, runs['settlement-500'].scores),
      'vs-100': compare(bySize.slice(i * third, (i + 1) * third), runs['settlement-100'].scores, P.scores) }]));
    summary.grids = Object.fromEntries(Object.entries(runs).map(([k, r]) => [k, { points: r.points, minPoints: Math.min(...[...r.D.values()].map((e) => e.n)),
      refinedNeighborhoods: [...r.D.values()].filter((e) => e.step !== Number(k.split('-')[1])).length, sampleSeconds: timings[`${k}:sample`], distanceSeconds: timings[`${k}:distances`] }]));
    summary.sensitivity = sens;
    summary.areaVsSettlement = results.filter((r) => r.overallScore !== null).map((r) => ({ name: r.name, district: r.district, settlement: round(r.overallScore),
      area: round(runs['area-250'].scores.get(r.id).overallScore), settlementShare: round(r.sarea / r.area, 3) })).sort((a, b) => a.area - a.settlement - (b.area - b.settlement)).slice(0, 12);
  }
  // Bağımsız Python denetimi için birkaç mahallenin nokta + tesis verisi
  const audit = ok.filter((_, i) => i % Math.ceil(ok.length / 8) === 0).map((r) => r.id);
  writeFileSync(resolve(OUT, 'audit-sample.json'), JSON.stringify({
    points: await q(`select nid, ST_X(gg::geometry) x, ST_Y(gg::geometry) y from ${P.tbl} where nid = any($1) order by pid`, [audit]),
    services: await q(`select t, ST_X(location::geometry) x, ST_Y(location::geometry) y from svc where t not in ('park', 'playground')`),
    expected: ok.filter((r) => audit.includes(r.id)).map((r) => ({ id: r.id, name: r.name, serviceScores: r.serviceScores, categoryScores: r.categoryScores, overallScore: r.overallScore })),
    thresholds: T }));
  writeFileSync(resolve(OUT, 'sample-points.csv'), 'neighborhoodId,lon,lat\n' + (await q(`select nid, round(ST_X(gg::geometry)::numeric, 6) x, round(ST_Y(gg::geometry)::numeric, 6) y from ${P.tbl} order by pid`)).map((r) => `${r.nid},${r.x},${r.y}`).join('\n'));

  if (args['store-inputs']) {
    const done = await db.query(`insert into neighborhood_sampling_inputs ("neighborhoodId", basis, "gridM", "usedStepM", "pointCount", "coreUrban",
        "settlementRepresentation", "settlementAreaM2", "settlementSource", "settlementLicense", "settlementSnapshot", points)
      select nb.id, case when nb.settled then 'SETTLEMENT' else 'AREA_FALLBACK' end, 250, p.step, p.n, nb.core_share >= ${MIN_CORE_SHARE},
        nb.sp_in, nb.sarea, 'OpenStreetMap landuse=residential', 'ODbL-1.0', $1, p.points
      from nb join (select nid, min(used_step) step, count(*)::int n, ST_Multi(ST_Collect(gg::geometry order by pid)) points from ${P.tbl} group by nid) p on p.nid = nb.id
      on conflict ("neighborhoodId") do update set basis = excluded.basis, "usedStepM" = excluded."usedStepM", "pointCount" = excluded."pointCount",
        "coreUrban" = excluded."coreUrban", "settlementRepresentation" = excluded."settlementRepresentation", "settlementAreaM2" = excluded."settlementAreaM2",
        "settlementSnapshot" = excluded."settlementSnapshot", points = excluded.points, "createdAt" = now()`, [inputs.settlementFile.snapshot]);
    summary.storedInputs = done.rowCount;
    // Planlayıcı istatistiği olmadan mahalle hesabı ~3 kat yavaştır (ölçüldü: 24 sn / 8 sn, 25 mahalle).
    await db.query('ANALYZE neighborhood_boundaries, poi_category_mappings, neighborhood_sampling_inputs, neighborhood_pois');
    console.log('örnekleme girdisi', done.rowCount, 'mahalle');
  }
  if (args.apply) {
    // K-Means profili (varsa ve aynı veri sürümünden üretildiyse) bilgi olarak eklenir; puanı etkilemez.
    const mf = resolve(OUT, 'kmeans-model.json');
    const model = existsSync(mf) ? JSON.parse(readFileSync(mf, 'utf8')) : null;
    const profile = new Map(model?.input.dataVersion === dataVersion ? model.assignments.map((a) => [a.neighborhoodId, a]) : []);
    await db.query('begin');
    const del = await db.query(`delete from neighborhood_analyses where "methodologyVersion" = $1`, [ALGORITHM_VERSION]);
    for (const r of results) {
      await db.query(`insert into neighborhood_analyses (id, "neighborhoodId", "overallScore", "dataCoverage", "methodologyVersion", indicators, "calculatedAt")
        values (gen_random_uuid(), $1, $2, $3, $4, $5, now())`, [r.id, round(r.overallScore), round(r.dataCoverage), ALGORITHM_VERSION, {
        schema: 'neighborhood-access/1', status: r.status, accessClass: r.accessClass, dataVersion,
        categoryScores: Object.fromEntries(CATEGORIES.map((c) => [c, round(r.categoryScores[c])])),
        serviceScores: Object.fromEntries(TYPES.map((t) => [t, round(r.serviceScores[t])])),
        bounds: r.bounds && r.basis === 'SETTLEMENT' ? { min: round(r.bounds.min), max: round(r.bounds.max) } : null,
        missingServiceTypes: r.missingServiceTypes, weights: CATEGORY_WEIGHTS, thresholdsM: T,
        sampling: { basis: r.basis, gridM: 250, usedStepM: r.raw.sampleStepM, validPoints: r.raw.samplePoints, coreUrban: r.core, settlementRepresentation: r.raw.settlementRepresentation, crs: 'EPSG:3035' },
        features: Object.fromEntries(TYPES.map((t) => [t, { countInside: r.raw[`${t}_count`], medianM: r.raw[`${t}_medianM`], meanM: r.raw[`${t}_meanM`],
          farPct: r.raw[`${t}_farPct`], neighborServedPct: r.raw[`${t}_neighborServedPct`] }])),
        boundary: { source: r.source, qualityFlags: r.flags, areaKm2: r.raw.areaKm2, settlementKm2: r.raw.settlementKm2 },
        clusterProfile: profile.has(r.id) ? { modelVersion: model.version, clusterId: profile.get(r.id).cluster, silhouette: profile.get(r.id).silhouette } : null,
        demographics: { status: 'DATA_UNAVAILABLE' }, environmentalRisk: { status: 'DATA_UNAVAILABLE' },
        disclaimer: 'Kuş uçuşu hizmet erişimi; suç, bina veya yaşam güvenliği ölçümü değildir.',
      }]);
    }
    await db.query('commit');
    summary.stored = { deletedPrevious: del.rowCount, inserted: results.length, withClusterProfile: profile.size };
  }
  summary.timingsSeconds = { ...timings, total: round((Date.now() - t0) / 1000, 1) };
  summary.peakRssMb = Math.round(process.resourceUsage().maxRSS / 1024);
  writeFileSync(resolve(REP, args.quick ? 'analysis-summary-quick.json' : 'analysis-summary.json'), JSON.stringify(summary, null, 1));
  await db.end();
  console.log(JSON.stringify({ overall: summary.overall, classes: summary.classCounts, categories: summary.categories, total: summary.timingsSeconds.total }, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
