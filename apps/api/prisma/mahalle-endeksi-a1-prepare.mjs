#!/usr/bin/env node
/**
 * Mahalle Endeksi — Aşama 1: konumsal zenginleştirme, tekrar ayıklama ve EDA
 * (SALT OKUR). Kalıcı tablolara hiçbir şey yazmaz: neighborhood-eda.mjs ile
 * aynı düzende tek bir REPEATABLE READ transaction içinde yalnız oturuma özel
 * geçici (temp) tablolar kullanır ve ROLLBACK ile biter (PostgreSQL READ ONLY
 * transaction'da temp tablo oluşturmaya izin vermez). Migration / veri aktarımı
 * YOKTUR; kalıcı tablolara yalnız SELECT yapılır.
 *
 * Girdi : yuvaveriler/processed/mahalle-endeksi-a1/staged/*  (mahalle_endeksi_stage.py)
 *         yuvaveriler/raw/konya_acikveri/mahalleler-2024.geojson (KBB mahalle sınırları)
 *         admin_boundaries (geoBoundaries ADM1/ADM2), neighborhood_boundaries (204 pilot)
 * Çıktı : yuvaveriler/processed/mahalle-endeksi-a1/final/{fuel,charging,worship}.geojson
 *         yuvaveriler/processed/mahalle-endeksi-a1/final/epdk-charging-stations-2025.json
 *         yuvaveriler/processed/mahalle-endeksi-a1/final/pilot-mahalle-coverage.csv
 *         yuvaveriler/reports/mahalle-endeksi-a1/eda.json
 *
 * Kullanım (repo kökünden):
 *   node --env-file=.env apps/api/prisma/mahalle-endeksi-a1-prepare.mjs
 *
 * Tekrar eşleştirme seviyeleri: CERTAIN (geometrik kapsama/örtüşme),
 * PROBABLE (yakınlık + tekil aday), AMBIGUOUS (zorla birleştirilmez, raporlanır).
 * Eşikler preprocess-neighborhood-data.mjs DEDUP değerleriyle uyumludur
 * (certainM 50, probableSameTypeM 25); o betik import edilmez çünkü içe
 * aktarıldığında main() çalışır.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROOT = resolve(import.meta.dirname, '../../..');
const STAGED = resolve(ROOT, 'yuvaveriler/processed/mahalle-endeksi-a1/staged');
const FINAL = resolve(ROOT, 'yuvaveriler/processed/mahalle-endeksi-a1/final');
const REPORT = resolve(ROOT, 'yuvaveriler/reports/mahalle-endeksi-a1');
const KBB_MAHALLE = resolve(ROOT, 'yuvaveriler/raw/konya_acikveri/mahalleler-2024.geojson');
export const PREPARE_VERSION = 'mahalle-endeksi-a1-prepare-v1';
const PILOT = ['Karatay', 'Meram', 'Selçuklu'];
const T = {
  fuelProbableM: 30, // KBB noktası ↔ OSM istasyonu: tekil aday ≤30 m
  fuelAmbiguousM: 60, // 30–60 m veya ikinci aday yakınsa → AMBIGUOUS
  chargePointOfStationM: 50, // OSM charge_point → istasyon (istasyon sayılmaz)
  stationDupM: 25, // aynı işletmeci OSM istasyon çiftleri
  worshipProbableM: 15, // KBB cami poligonu ↔ OSM (örtüşme yoksa) tekil aday
  worshipNameM: 40, // aynı normalize ad ile ≤40 m → PROBABLE
  worshipAmbiguousM: 40,
  areaOverlapRatio: 0.5, // iki alanın kesişimi küçük alanın ≥%50'si → aynı yapı
};
const GENERIC = new Set(['cami', 'camii', 'mescit', 'mescid', 'mescidi', 'merkez cami', 'merkez camii',
  'akaryakit', 'akaryakit istasyonu', 'benzinlik', 'istasyon', 'sarj istasyonu']);

pg.types.setTypeParser(1114, (v) => v);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const q = async (sql, p = []) => (await client.query(sql, p)).rows;
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

async function loadStaged() {
  await q(`create temp table stg (uid int primary key, ds text, source_key text, source_id text, category text,
    name text, nn text, brand text, operator text, access text, geom_class text, flags text[],
    pt geometry(Point,4326), geom geometry, attrs jsonb)`);
  let uid = 0;
  const sets = ['osm-fuel', 'kbb-fuel', 'osm-charging', 'osm-worship', 'kbb-worship'];
  const raw = {};
  for (const ds of sets) {
    const fc = readJson(resolve(STAGED, `${ds}.geojson`));
    raw[ds] = fc.features;
    for (let i = 0; i < fc.features.length; i += 400) {
      const rows = fc.features.slice(i, i + 400).map((f) => {
        const p = f.properties;
        return { uid: ++uid, ds, source_key: p.sourceKey, source_id: p.sourceId, category: p.category,
          name: p.name, brand: p.brand, operator: p.operator, access: p.access, geom_class: p.geomClass,
          flags: p.qualityFlags, lon: p.lon, lat: p.lat, geom: f.geometry ? JSON.stringify(f.geometry) : null,
          attrs: { ...p.attrs, address: p.address, openingHours: p.openingHours, sourceDate: p.sourceDate } };
      });
      await q(`insert into stg select r.uid, r.ds, r.source_key, r.source_id, r.category, r.name,
          case when r.name is null then null else poi_normalize_name(r.name) end, r.brand, r.operator, r.access,
          r.geom_class, r.flags, ST_SetSRID(ST_MakePoint(r.lon, r.lat), 4326),
          case when r.geom is null then null else ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(r.geom), 4326)) end, r.attrs
        from jsonb_to_recordset($1::jsonb) r(uid int, ds text, source_key text, source_id text, category text,
          name text, brand text, operator text, access text, geom_class text, flags text[], lon float8, lat float8,
          geom text, attrs jsonb)`, [JSON.stringify(rows)]);
    }
  }
  await q(`update stg set geom = pt where geom is null`);
  await q(`create index on stg using gist (pt)`);
  await q(`create index on stg using gist (geom)`);
  await q(`analyze stg`);
  return raw;
}

async function loadAdmin() {
  await q(`create temp table konya as select "sourceId" sid, geom from admin_boundaries
    where level = 'ADM1' and "isoCode" = 'TR-42' and dataset like 'geoboundaries%'`);
  await q(`create temp table adm2 as select a.name gb_name, d.name dname, a.geom from admin_boundaries a
    join konya k on a."parentSourceId" = k.sid left join districts d on d.id = a."districtId" where a.level = 'ADM2'`);
  await q(`create index on adm2 using gist (geom)`);
  const kbb = readJson(KBB_MAHALLE);
  for (let i = 0; i < kbb.features.length; i += 200) {
    const rows = kbb.features.slice(i, i + 200).map((f, j) => ({ id: i + j, adi: f.properties.ADI_NUMARA,
      geom: JSON.stringify(f.geometry) }));
    if (i === 0) await q(`create temp table kbbm (id int, adi text, geom geometry)`);
    await q(`insert into kbbm select r.id, r.adi, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(r.geom), 4326))
      from jsonb_to_recordset($1::jsonb) r(id int, adi text, geom text)`, [JSON.stringify(rows)]);
  }
  await q(`create index on kbbm using gist (geom)`);
  await q(`create temp table pilot as select b."neighborhoodId" id, n.name, d.name district, b.geometry geom
    from neighborhood_boundaries b join neighborhoods n on n.id = b."neighborhoodId"
    join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
    where c.name = 'Konya' and d.name = any($1)`, [PILOT]);
  await q(`create index on pilot using gist (geom)`);
  return (await q(`select count(*)::int n from pilot`))[0].n;
}

async function enrich() {
  await q(`alter table stg add column in_konya bool, add column district text, add column kbb_mahalle text,
    add column nb_id uuid, add column nb_name text, add column nb_district text`);
  await q(`update stg s set in_konya = ST_Intersects(s.pt, k.geom) from konya k`);
  await q(`update stg s set district = coalesce(a.dname, a.gb_name) from adm2 a where ST_Intersects(a.geom, s.pt)`);
  await q(`update stg s set kbb_mahalle = m.adi from kbbm m where ST_Intersects(m.geom, s.pt)`);
  await q(`update stg s set nb_id = p.id, nb_name = p.name, nb_district = p.district from pilot p
    where ST_Intersects(p.geom, s.pt)`);
}

// ---------------------------------------------------------------- tekrar
// Ad anahtarı: tür sözcükleri atılmış normalize ad ("yesin camii" = "yesin cami").
const nameKey = (nn) => {
  if (!nn || GENERIC.has(nn)) return null;
  const k = nn.replace(/\b(camii|camisi|cami|mescidi|mescid|mescit|akaryakit istasyonu|istasyonu)\b/g, '').replace(/\s+/g, ' ').trim();
  return k.length > 1 ? k : null;
};

// Ad çakışması korumalı birleşim kümesi: aynı kaynaktan farklı (genel olmayan)
// adlara sahip iki grup birleştirilmez → zincirleme yanlış birleşme engellenir.
class UF {
  constructor(meta) { this.p = new Map(); this.meta = meta; this.names = new Map(); }
  f(x) { if (!this.p.has(x)) this.p.set(x, x); let r = x; while (this.p.get(r) !== r) r = this.p.get(r);
    this.p.set(x, r); return r; }
  nm(r) {
    if (!this.names.has(r)) { const m = this.meta.get(r); const k = nameKey(m?.nn);
      this.names.set(r, k ? [[m.source_key, k]] : []); }
    return this.names.get(r);
  }
  conflict(ra, rb) {
    const A = this.nm(ra), B = this.nm(rb);
    return A.some(([sa, ka]) => B.some(([sb, kb]) => sa === sb && ka !== kb && !ka.includes(kb) && !kb.includes(ka)));
  }
  u(a, b) {
    const ra = this.f(a), rb = this.f(b);
    if (ra === rb) return true;
    if (this.conflict(ra, rb)) return false;
    const [lo, hi] = ra < rb ? [ra, rb] : [rb, ra];
    this.names.set(lo, [...this.nm(lo), ...this.nm(hi)]);
    this.p.set(hi, lo);
    return true;
  }
}

async function pairs() {
  const P = [];
  const add = (rows, level, rule) => rows.forEach((r) => P.push({ a: r.a, b: r.b, d: r.d == null ? null : +(+r.d).toFixed(1), level, rule, nn: r.nn ?? null }));
  // --- akaryakıt
  add(await q(`select n.uid a, a.uid b, 0 d from stg n join stg a on a.ds = 'osm-fuel' and a.geom_class = 'area'
    and n.ds = 'osm-fuel' and n.geom_class = 'node' and ST_Contains(a.geom, n.pt)`), 'CERTAIN', 'OSM_NODE_IN_OSM_AREA');
  const kf = await q(`select k.uid a, o.uid b, ST_Distance(k.pt::geography, o.geom::geography) d,
      ST_Contains(o.geom, k.pt) inside from stg k join stg o on o.ds = 'osm-fuel'
      and ST_DWithin(k.pt, o.geom, 0.001) where k.ds = 'kbb-fuel'`);
  // --- şarj
  add(await q(`select c.uid a, s.uid b, ST_Distance(c.pt::geography, s.pt::geography) d from stg c join stg s
    on s.ds = 'osm-charging' and s.category = 'charging_station' and ST_DWithin(c.pt, s.pt, 0.0007)
    where c.ds = 'osm-charging' and c.category = 'charge_point'
      and ST_Distance(c.pt::geography, s.pt::geography) <= ${T.chargePointOfStationM}`), 'CERTAIN', 'CHARGE_POINT_OF_STATION');
  add(await q(`select a.uid a, b.uid b, ST_Distance(a.pt::geography, b.pt::geography) d from stg a join stg b
    on b.ds = 'osm-charging' and b.category = 'charging_station' and b.uid > a.uid and ST_DWithin(a.pt, b.pt, 0.0004)
    where a.ds = 'osm-charging' and a.category = 'charging_station'
      and ST_Distance(a.pt::geography, b.pt::geography) <= ${T.stationDupM}
      and coalesce(a.operator, a.brand, '') = coalesce(b.operator, b.brand, '') and coalesce(a.operator, a.brand) is not null`),
  'PROBABLE', 'OSM_STATION_SAME_OPERATOR_25M');
  // --- ibadet
  add(await q(`select n.uid a, a.uid b, 0 d from stg n join stg a on a.ds = 'osm-worship' and a.geom_class = 'area'
    and n.ds = 'osm-worship' and n.geom_class = 'node' and ST_Contains(a.geom, n.pt)`), 'CERTAIN', 'OSM_NODE_IN_OSM_AREA');
  add(await q(`select a.uid a, b.uid b, 0 d from stg a join stg b on b.ds = a.ds and b.uid > a.uid
    and b.geom_class = 'area' and ST_Intersects(a.geom, b.geom)
    where a.ds in ('osm-worship', 'kbb-worship') and a.geom_class = 'area'
      and ST_Area(ST_Intersection(a.geom, b.geom)) >= ${T.areaOverlapRatio} * least(ST_Area(a.geom), ST_Area(b.geom))`),
  'CERTAIN', 'AREA_OVERLAP_SAME_SOURCE');
  add(await q(`select k.uid a, o.uid b, 0 d from stg k join stg o on o.ds = 'osm-worship' and ST_Intersects(k.geom, o.geom)
    where k.ds = 'kbb-worship' and (o.geom_class = 'node' or
      ST_Area(ST_Intersection(k.geom, o.geom)) >= ${T.areaOverlapRatio} * least(ST_Area(k.geom), ST_Area(o.geom)))`),
  'CERTAIN', 'KBB_AREA_OVERLAPS_OSM');
  const kw = await q(`select k.uid a, o.uid b, ST_Distance(k.geom::geography, o.geom::geography) d,
      k.nn = o.nn and k.nn is not null nn_eq, k.nn nn
    from stg k join stg o on o.ds = 'osm-worship' and ST_DWithin(k.geom, o.geom, 0.0006)
      and not ST_Intersects(k.geom, o.geom)
    where k.ds = 'kbb-worship'`);
  return { P, kf, kw };
}

function resolveNearest(cands, probableM, ambiguousM, uf, P, rule, nameRule) {
  // Her kaynak kaydı (a) için en yakın aday grubu; tekil ve yakınsa PROBABLE.
  const byA = new Map();
  for (const c of cands) (byA.get(c.a) ?? byA.set(c.a, []).get(c.a)).push(c);
  const amb = [];
  for (const [a, cs] of byA) {
    if (cs.some((c) => c.inside)) { // geometrik kapsama → CERTAIN
      const c = cs.find((x) => x.inside);
      if (uf.u(a, c.b)) P.push({ a, b: c.b, d: 0, level: 'CERTAIN', rule: rule + '_INSIDE_AREA' });
      else amb.push({ a, candidates: [{ b: c.b, d: 0 }], reason: 'NAME_CONFLICT' });
      continue;
    }
    const groups = new Map();
    for (const c of cs) { const g = uf.f(c.b); const d = +c.d; if (!groups.has(g) || groups.get(g).d > d) groups.set(g, { ...c, d }); }
    const sorted = [...groups.values()].sort((x, y) => x.d - y.d);
    const best = sorted[0];
    const second = sorted[1];
    const nameOk = nameRule && best.nn_eq && !GENERIC.has(best.nn ?? '');
    const lim = nameOk ? nameRule : probableM;
    if (best.d <= lim && (!second || second.d > Math.max(2 * best.d, lim))) {
      if (uf.u(a, best.b)) P.push({ a, b: best.b, d: +best.d.toFixed(1), level: 'PROBABLE', rule: nameOk && best.d > probableM ? rule + '_SAME_NAME' : rule + '_NEAREST_UNIQUE' });
      else amb.push({ a, candidates: [{ b: best.b, d: +best.d.toFixed(1) }], reason: 'NAME_CONFLICT' });
    } else if (best.d <= ambiguousM) {
      amb.push({ a, candidates: sorted.slice(0, 3).map((s) => ({ b: s.b, d: +s.d.toFixed(1) })),
        reason: best.d > lim ? 'BEYOND_PROBABLE_DISTANCE' : 'MULTIPLE_CLOSE_CANDIDATES' });
    }
  }
  return amb;
}

// ---------------------------------------------------------------- EPDK
async function epdk() {
  const st = readJson(resolve(STAGED, 'epdk-charging-2025.json')).stations;
  const names = await q(`select x.i, poi_normalize_name(x.n) nn, poi_normalize_name(x.m) mm,
      poi_normalize_name(x.o) oo from jsonb_to_recordset($1::jsonb) x(i int, n text, m text, o text)`,
  [JSON.stringify(st.map((s, i) => ({ i, n: s.name ?? '', m: s.addressMahalle ?? '', o: s.brand ?? '' })))]);
  // Adres mahalle adı: sondaki "mah" kalıntısı atılır; karşılaştırma boşluksuz yapılır
  // ("fevzi cakmak" = "fevzicakmak"). Yazım benzerliğiyle tahmini eşleştirme YAPILMAZ.
  const squash = (x) => (x ?? '').replace(/\s+mah\.?$/, '').replace(/\s+/g, '');
  names.forEach((r) => Object.assign(st[r.i], { nn: r.nn, mahalleNorm: r.mm || null, mahalleKey: squash(r.mm) || null, brandNorm: r.oo }));
  // Adres metnindeki mahalle adı → pilot mahalle (aynı ilçe + aynı normalize ad).
  const pil = await q(`select id, name, district, poi_normalize_name(name) nn,
      poi_normalize_name(regexp_replace(name, '\\s*(Mahallesi|Mah\\.?)$', '', 'i')) nn2 from pilot`);
  const kbbm = await q(`select adi, poi_normalize_name(regexp_replace(adi, '\\s*\\(.*\\)$', '')) nn from kbbm`);
  const osm = await q(`select uid, name, nn, brand, operator, district, nb_id, ST_X(pt) lon, ST_Y(pt) lat
    from stg where ds = 'osm-charging' and category = 'charging_station'`);
  const dnorm = (s) => (s ?? '').toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i')
    .replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').trim();
  // Ayırt edici olmayan belirteçler (il/ilçe adı, tesis türü) ad eşleşmesinde sayılmaz.
  const STOP = new Set(['konya', 'karatay', 'meram', 'selcuklu', 'otel', 'hotel', 'avm', 'sube', 'magaza', 'market',
    'istasyon', 'istasyonu', 'sarj', 'akaryakit', 'petrol', 'oto', 'servis', 'tesis', 'tesisleri', 'park', 'otopark']);
  const tok = (s) => new Set((s ?? '').split(/\s+/).filter((t) => t.length > 2 && !GENERIC.has(t) && !STOP.has(t)));
  for (const s of st) {
    const dd = dnorm(s.addressDistrict);
    const m = pil.filter((p) => dnorm(p.district) === dd && s.mahalleKey && (squash(p.nn) === s.mahalleKey || squash(p.nn2) === s.mahalleKey));
    s.pilotNeighborhoodId = m.length === 1 ? m[0].id : null;
    s.pilotMatch = m.length === 1 ? 'ADDRESS_NAME_UNIQUE' : m.length > 1 ? 'ADDRESS_NAME_AMBIGUOUS'
      : PILOT.map(dnorm).includes(dd) ? 'ADDRESS_NAME_NOT_FOUND_IN_PILOT' : 'OUTSIDE_PILOT_DISTRICTS';
    s.kbbMahalleNameFound = !!s.mahalleKey && kbbm.some((k) => squash(k.nn) === s.mahalleKey);
    // OSM eşleşme adayı (ad belirteci örtüşmesi + aynı ilçe). Koordinat aktarımı yalnız tekil adayda.
    const a = tok(s.nn);
    const c = osm.filter((o) => dnorm(o.district) === dd).map((o) => {
      const b = tok(o.nn);
      const inter = [...a].filter((t) => b.has(t)).length;
      const j = a.size && b.size ? inter / (a.size + b.size - inter) : 0;
      return { uid: o.uid, name: o.name, j: +j.toFixed(2), lon: o.lon, lat: o.lat };
    }).filter((x) => x.j >= 0.5).sort((x, y) => y.j - x.j);
    s.osmMatch = c.length === 1 ? { level: 'PROBABLE', ...c[0] } : c.length > 1 ? { level: 'AMBIGUOUS', candidates: c } : null;
  }
  // Bire bir koşulu: aynı OSM istasyonuna birden fazla EPDK kaydı eşleşirse hepsi AMBIGUOUS.
  const used = new Map();
  for (const s of st) if (s.osmMatch?.level === 'PROBABLE') used.set(s.osmMatch.uid, (used.get(s.osmMatch.uid) ?? 0) + 1);
  for (const s of st) if (s.osmMatch?.level === 'PROBABLE' && used.get(s.osmMatch.uid) > 1) {
    s.osmMatch = { level: 'AMBIGUOUS', reason: 'OSM_STATION_SHARED_BY_MULTIPLE_EPDK', candidates: [{ ...s.osmMatch, level: undefined }] };
  }
  return st;
}

// ---------------------------------------------------------------- EDA yardımcıları
function completeness(features, fields) {
  const n = features.length;
  const o = {};
  for (const [k, get] of Object.entries(fields)) {
    const c = features.filter((f) => { const v = get(f.properties); return v != null && v !== '' && !(Array.isArray(v) && !v.length); }).length;
    o[k] = { present: c, missing: n - c, missingPct: n ? +(100 * (n - c) / n).toFixed(1) : null };
  }
  return o;
}

function tally(arr, key) {
  const o = {};
  for (const x of arr) { const k = key(x) ?? '(yok)'; o[k] = (o[k] ?? 0) + 1; }
  return Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));
}

async function main() {
  mkdirSync(FINAL, { recursive: true });
  mkdirSync(REPORT, { recursive: true });
  await client.connect();
  await q('begin transaction isolation level repeatable read');
  const eda = { version: PREPARE_VERSION, generatedAt: new Date().toISOString(), thresholds: T, dbWrites: 'none (temp tables + ROLLBACK)' };
  try {
    const raw = await loadStaged();
    eda.pilotNeighborhoods = await loadAdmin();
    await enrich();

    // Ham sütun tamlığı
    eda.completeness = {
      'osm-fuel': completeness(raw['osm-fuel'], { name: (p) => p.name, brand: (p) => p.brand, operator: (p) => p.operator,
        address: (p) => p.address, fuelTypes: (p) => p.attrs.fuelTypes, openingHours: (p) => p.openingHours,
        accessTag: (p) => p.attrs.osmTags.access }),
      'kbb-fuel': completeness(raw['kbb-fuel'], { distinctiveName: () => null, brand: (p) => p.brand, districtLabel: (p) => p.attrs.districtLabel }),
      'osm-charging': completeness(raw['osm-charging'], { name: (p) => p.name, brand: (p) => p.brand, operator: (p) => p.operator,
        capacity: (p) => p.attrs.capacity, sockets: (p) => p.attrs.sockets, openingHours: (p) => p.openingHours,
        accessTag: (p) => p.attrs.osmTags.access, motorcar: (p) => p.attrs.motorcar }),
      'osm-worship': completeness(raw['osm-worship'], { name: (p) => p.name, religion: (p) => p.attrs.religion,
        building: (p) => p.attrs.building, accessTag: (p) => p.attrs.osmTags.access, address: (p) => p.address }),
      'kbb-worship': completeness(raw['kbb-worship'], { name: (p) => p.name }),
    };
    eda.osmGeometryClass = Object.fromEntries(['osm-fuel', 'osm-charging', 'osm-worship'].map((d) => [d, tally(raw[d], (f) => f.properties.geomClass)]));
    eda.osmReligion = tally(raw['osm-worship'], (f) => f.properties.attrs.religion);
    eda.osmChargingAccess = tally(raw['osm-charging'], (f) => `${f.properties.category}:${f.properties.access}`);
    eda.osmFuelAccess = tally(raw['osm-fuel'], (f) => f.properties.access);
    eda.osmFuelBrand = tally(raw['osm-fuel'], (f) => f.properties.brand);

    // Konum doğrulama
    eda.location = await q(`select ds, count(*)::int n, count(*) filter (where not in_konya)::int outside_konya,
        count(*) filter (where district is null)::int no_district, count(*) filter (where kbb_mahalle is null)::int no_kbb_mahalle,
        count(*) filter (where nb_id is not null)::int in_pilot, count(*) filter (where not ST_IsValid(geom))::int invalid_geom
      from stg group by ds order by ds`);
    eda.kbbFuelDistrictLabelVsSpatial = await q(`select attrs->>'districtLabel' label, district spatial, count(*)::int n
      from stg where ds = 'kbb-fuel' and poi_normalize_name(attrs->>'districtLabel') is distinct from poi_normalize_name(district)
      group by 1, 2 order by 3 desc`);
    eda.byDistrict = await q(`select district, ds, count(*)::int n from stg where in_konya group by 1, 2 order by 1, 2`);
    eda.sameSourceExactDuplicates = await q(`select a.ds, count(*)::int pairs from stg a join stg b on a.ds = b.ds and a.uid < b.uid
      and ST_Equals(a.pt, b.pt) group by a.ds`);

    // Tekrarlar
    const meta = new Map((await q(`select uid, source_key, nn from stg`)).map((r) => [r.uid, r]));
    const uf = new UF(meta);
    const { P: P0, kf, kw } = await pairs();
    // Önce aynı adlı, sonra CERTAIN, sonra yakın çiftler birleştirilir.
    const same = (p) => { const a = nameKey(meta.get(p.a)?.nn), b = nameKey(meta.get(p.b)?.nn); return a && a === b ? 0 : 1; };
    P0.sort((x, y) => same(x) - same(y) || (x.level === 'CERTAIN' ? 0 : 1) - (y.level === 'CERTAIN' ? 0 : 1) || (x.d ?? 0) - (y.d ?? 0));
    const P = [];
    const conflicts = [];
    for (const p of P0) (uf.u(p.a, p.b) ? P : conflicts).push(p);
    const ambFuel = resolveNearest(kf, T.fuelProbableM, T.fuelAmbiguousM, uf, P, 'KBB_FUEL_TO_OSM', null);
    const ambWorship = resolveNearest(kw, T.worshipProbableM, T.worshipAmbiguousM, uf, P, 'KBB_WORSHIP_TO_OSM', T.worshipNameM);
    eda.matchPairs = tally(P, (p) => `${p.level}:${p.rule}`);
    eda.groupSizes = {};
    eda.ambiguous = { fuel: ambFuel.length, worship: ambWorship.length, nameConflictPairsNotMerged: conflicts.length };

    const rows = await q(`select uid, ds, source_key, source_id, category, name, nn, brand, operator, access, geom_class,
      flags, in_konya, district, kbb_mahalle, nb_id, nb_name, nb_district, ST_X(pt) lon, ST_Y(pt) lat,
      ST_AsGeoJSON(geom, 7) g, attrs from stg`);
    const byUid = new Map(rows.map((r) => [r.uid, r]));
    // Kanonik kayıt önceliği: resmî kaynak (KBB) > OSM alan > OSM nokta; şarjda istasyon > nokta.
    const prio = (r) => (r.source_key === 'KONYA_KBB_ACIKVERI' ? 0 : 10) + (r.category === 'charge_point' ? 5 : 0)
      + (r.geom_class === 'area' ? 0 : 1);
    const groups = new Map();
    for (const r of rows) { const g = uf.f(r.uid); (groups.get(g) ?? groups.set(g, []).get(g)).push(r); }
    const pairOf = new Map();
    for (const p of P) { pairOf.set(p.a, p); if (!pairOf.has(p.b)) pairOf.set(p.b, p); }
    const ambSet = new Set([...ambFuel, ...ambWorship].map((a) => a.a));
    const out = { fuel: [], charging: [], worship: [] };
    const dsKind = { 'osm-fuel': 'fuel', 'kbb-fuel': 'fuel', 'osm-charging': 'charging', 'osm-worship': 'worship', 'kbb-worship': 'worship' };
    let gid = 0;
    const groupStats = [];
    for (const [, members] of groups) {
      members.sort((a, b) => prio(a) - prio(b) || a.uid - b.uid);
      const canon = members[0];
      const groupId = `me-a1-${dsKind[canon.ds]}-${String(++gid).padStart(5, '0')}`;
      const sources = [...new Set(members.map((m) => m.source_key))].sort();
      groupStats.push({ kind: dsKind[canon.ds], size: members.length, sources: sources.join('+'), in_konya: canon.in_konya,
        pilot: !!canon.nb_id, category: canon.category, access: canon.access, nb_id: canon.nb_id });
      for (const m of members) {
        const p = pairOf.get(m.uid);
        out[dsKind[m.ds]].push({ type: 'Feature', geometry: JSON.parse(m.g), properties: {
          groupId, isCanonical: m === canon, canonicalSourceId: canon.source_id,
          matchLevel: members.length === 1 ? 'UNIQUE' : (p?.level ?? 'TRANSITIVE'), matchRule: members.length === 1 ? null : (p?.rule ?? null),
          matchDistanceM: members.length === 1 ? null : (p?.d ?? null), ambiguousCandidate: ambSet.has(m.uid),
          groupSources: sources, sourceKey: m.source_key, sourceId: m.source_id, category: m.category,
          name: m.name, normalizedName: m.nn, brand: m.brand, operator: m.operator, access: m.access,
          geomClass: m.geom_class, lon: +(+m.lon).toFixed(7), lat: +(+m.lat).toFixed(7), inKonya: m.in_konya,
          district: m.district, kbbMahalle: m.kbb_mahalle, pilotNeighborhoodId: m.nb_id, pilotNeighborhood: m.nb_name,
          pilotDistrict: m.nb_district, qualityFlags: m.flags, attrs: m.attrs, prepareVersion: PREPARE_VERSION } });
      }
    }
    for (const [k, feats] of Object.entries(out)) {
      writeFileSync(resolve(FINAL, `${k}.geojson`), JSON.stringify({ type: 'FeatureCollection',
        name: `mahalle-endeksi-a1-${k}`, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } },
        prepareVersion: PREPARE_VERSION, features: feats }));
    }
    writeFileSync(resolve(FINAL, 'ambiguous-matches.json'), JSON.stringify({ nameConflicts: conflicts.map((p) => ({
      rule: p.rule, a: byUid.get(p.a).source_id, aName: byUid.get(p.a).name, b: byUid.get(p.b).source_id, bName: byUid.get(p.b).name })), fuel: ambFuel.map((a) => ({ ...a,
      a: byUid.get(a.a).source_id, candidates: a.candidates.map((c) => ({ sourceId: byUid.get(c.b).source_id, d: c.d })) })),
    worship: ambWorship.map((a) => ({ ...a, a: byUid.get(a.a).source_id, name: byUid.get(a.a).name,
      candidates: a.candidates.map((c) => ({ sourceId: byUid.get(c.b).source_id, name: byUid.get(c.b).name, d: c.d })) })) }, null, 1));

    eda.groupSizes = Object.fromEntries(['fuel', 'charging', 'worship'].map((k) => [k, tally(groupStats.filter((g) => g.kind === k), (g) => String(g.size))]));
    // Temizleme tablosu (B) — Konya içi kanonik kayıt
    const fin = (kind, f = () => true) => groupStats.filter((g) => g.kind === kind && g.in_konya && f(g));
    eda.cleaning = {
      fuel: { rawOsm: raw['osm-fuel'].length, rawKbb: raw['kbb-fuel'].length, finalStations: fin('fuel').length,
        bySources: tally(fin('fuel'), (g) => g.sources), outsideKonya: groupStats.filter((g) => g.kind === 'fuel' && !g.in_konya).length },
      charging: { rawOsm: raw['osm-charging'].length, finalStations: fin('charging', (g) => g.category === 'charging_station').length,
        orphanChargePoints: fin('charging', (g) => g.category === 'charge_point').length,
        byAccess: tally(fin('charging', (g) => g.category === 'charging_station'), (g) => g.access) },
      worship: { rawOsm: raw['osm-worship'].length, rawKbb: raw['kbb-worship'].length, finalPlaces: fin('worship').length,
        bySources: tally(fin('worship'), (g) => g.sources), outsideKonya: groupStats.filter((g) => g.kind === 'worship' && !g.in_konya).length },
    };

    // EPDK
    const ep = await epdk();
    writeFileSync(resolve(FINAL, 'epdk-charging-stations-2025.json'), JSON.stringify({ prepareVersion: PREPARE_VERSION,
      note: 'EPDK listesi koordinat içermez; mahalle ataması adres metnindeki mahalle adıyla yapılır (ADDRESS_BASED). Koordinat üretilmedi.',
      stations: ep }, null, 0));
    eda.epdk = { stations: ep.length, sockets: ep.reduce((s, x) => s + x.sockets.length, 0),
      byAccess: tally(ep, (s) => s.access), pilotMatch: tally(ep, (s) => s.pilotMatch),
      kbbMahalleNameFound: ep.filter((s) => s.kbbMahalleNameFound).length,
      osmMatch: tally(ep, (s) => s.osmMatch?.level ?? 'NONE'),
      byDistrict: tally(ep, (s) => s.addressDistrict),
      socketsByCurrent: tally(ep.flatMap((s) => s.sockets), (k) => k.current) };

    // Mevcut neighborhood_pois (Elif OSM aktarımı) ile karşılaştırma
    eda.existingPoisKonya = await q(`select p.category, count(*)::int total, count(*) filter (where p."isCanonical")::int canonical,
        count(*) filter (where n.id is not null)::int pilot_canonical_or_not
      from neighborhood_pois p join konya k on ST_Intersects(k.geom, p.location::geometry)
      left join pilot n on n.id = p."neighborhoodId"
      where p.category in ('fuel', 'charging_station', 'place_of_worship') group by 1 order by 1`);
    eda.existingVsNewOsmIds = await q(`with ex as (
        select p.category, p."externalId" eid from neighborhood_pois p join konya k on ST_Intersects(k.geom, p.location::geometry)
        where p.category in ('fuel', 'charging_station', 'place_of_worship')),
      nw as (select case ds when 'osm-fuel' then 'fuel' when 'osm-charging' then 'charging_station' else 'place_of_worship' end category,
          source_id, case when source_id like 'way/%' then 'area/' || (2 * split_part(source_id, '/', 2)::bigint) end alt
        from stg where ds like 'osm-%' and in_konya and category <> 'charge_point')
      select c.category, (select count(*) from ex where ex.category = c.category)::int existing,
        (select count(*) from nw where nw.category = c.category)::int new_download,
        (select count(*) from nw where nw.category = c.category and exists (select 1 from ex where ex.category = c.category
          and (ex.eid = nw.source_id or ex.eid = nw.alt)))::int new_found_in_existing
      from (values ('fuel'), ('charging_station'), ('place_of_worship')) c(category)`);

    // Pilot mahalle kapsamı (C)
    const pilots = await q(`select id, name, district from pilot order by district, name`);
    const cnt = (kind, f) => { const m = new Map(); for (const g of groupStats) if (g.kind === kind && g.nb_id && f(g)) m.set(g.nb_id, (m.get(g.nb_id) ?? 0) + 1); return m; };
    const fuelM = cnt('fuel', () => true);
    const chM = cnt('charging', (g) => g.category === 'charging_station');
    const chPubM = cnt('charging', (g) => g.category === 'charging_station' && g.access === 'public');
    const worM = cnt('worship', () => true);
    const epM = new Map(); for (const s of ep) if (s.pilotNeighborhoodId) epM.set(s.pilotNeighborhoodId, (epM.get(s.pilotNeighborhoodId) ?? 0) + 1);
    const epPubM = new Map(); for (const s of ep) if (s.pilotNeighborhoodId && s.access === 'public') epPubM.set(s.pilotNeighborhoodId, (epPubM.get(s.pilotNeighborhoodId) ?? 0) + 1);
    const lines = ['neighborhoodId,district,name,fuel_stations,osm_charging_stations,osm_charging_public,epdk_stations_address_based,epdk_public_address_based,places_of_worship,status_fuel,status_charging,status_worship'];
    const st = (n) => (n ? 'HAS_RECORD' : 'NO_RECORD_IN_COVERING_SOURCES');
    const cov = [];
    for (const p of pilots) {
      const r = { id: p.id, district: p.district, name: p.name, fuel: fuelM.get(p.id) ?? 0, osmCh: chM.get(p.id) ?? 0,
        osmChPub: chPubM.get(p.id) ?? 0, ep: epM.get(p.id) ?? 0, epPub: epPubM.get(p.id) ?? 0, wor: worM.get(p.id) ?? 0 };
      cov.push(r);
      lines.push([r.id, r.district, `"${r.name}"`, r.fuel, r.osmCh, r.osmChPub, r.ep, r.epPub, r.wor, st(r.fuel), st(r.osmCh + r.ep), st(r.wor)].join(','));
    }
    writeFileSync(resolve(FINAL, 'pilot-mahalle-coverage.csv'), '\uFEFF' + lines.join('\n') + '\n');
    const sumBy = (d) => { const c = cov.filter((r) => !d || r.district === d);
      return { neighborhoods: c.length, fuel: c.reduce((s, r) => s + r.fuel, 0), withFuel: c.filter((r) => r.fuel).length,
        osmChargingStations: c.reduce((s, r) => s + r.osmCh, 0), epdkStationsAddressBased: c.reduce((s, r) => s + r.ep, 0),
        withAnyCharging: c.filter((r) => r.osmCh + r.ep).length, worship: c.reduce((s, r) => s + r.wor, 0),
        withWorship: c.filter((r) => r.wor).length }; };
    eda.pilotCoverage = { all: sumBy(null), ...Object.fromEntries(PILOT.map((d) => [d, sumBy(d)])) };
    eda.sourceCoverage = {
      note: 'Tüm kaynaklar Konya ilinin tamamını kapsar (OSM il alanı sorgusu, KBB il geneli, EPDK il listesi). Bu nedenle 0 = "kaynaklarda kayıt yok"; OSM tamlığı doğrulanamadığından "hizmet kesin yok" anlamına gelmez.',
      kbbWorshipDistricts: (await q(`select count(distinct district)::int n from stg where ds = 'kbb-worship' and in_konya`))[0].n,
      kbbFuelDistricts: (await q(`select count(distinct district)::int n from stg where ds = 'kbb-fuel' and in_konya`))[0].n,
    };
  } finally {
    await q('rollback');
    await client.end();
  }
  writeFileSync(resolve(REPORT, 'eda.json'), JSON.stringify(eda, null, 1));
  console.log(JSON.stringify({ cleaning: eda.cleaning, ambiguous: eda.ambiguous, location: eda.location,
    pilotCoverage: eda.pilotCoverage, epdk: { ...eda.epdk, byDistrict: undefined } }, null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });
