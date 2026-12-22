#!/usr/bin/env node
/**
 * Mahalle Endeksi — Aşama 1 eki: pilot mahalle sınırlarının veri kalitesi ve
 * doğruluğu (SALT OKUR). Kalıcı tablolara yalnız SELECT; oturuma özel geçici
 * tablolar + ROLLBACK (neighborhood-eda.mjs düzeni). Sınır, adres veya koordinat
 * DEĞİŞTİRİLMEZ; otomatik düzeltme yapılmaz.
 *
 *   node --env-file=.env apps/api/prisma/mahalle-sinir-kalite-a1.mjs
 *
 * Girdiler (KBB açık veri, CC BY 4.0; raw/ Git dışı):
 *   raw/konya_acikveri/mahalleler-2024.geojson               (KBB mahalle sınırları 2024, 1.143)
 *   raw/konya_acikveri/mahalle-endeksi-a1/konya-mahalleler/15_202103_mahalleler.geojson (KBB 2021, 1.160)
 *   raw/.../kirsal-ve-kirsal-olmayan-tum-mahalleler/*-2024.csv (ilçe–mahalle–tür 2024)
 *   raw/.../konya-ilce-mahalle-bazli-yapi-sayisi/2024_ilce_mahalle_istatistik.xlsx (yalnız ad listesi + yapı sayıları, ayrı betik)
 *   raw/.../mahalle-cadde-sokak-isim-listesi/mahalle-cadde-sokak-isim-listesi-2025.csv
 * Çıktılar: yuvaveriler/processed/mahalle-endeksi-a1/boundaries/*.geojson|csv,
 *           yuvaveriler/reports/mahalle-endeksi-a1/boundary-qa.json, docs/figures/mahalle-endeksi-a1/1x-*.svg
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROOT = resolve(import.meta.dirname, '../../..');
const RAW = resolve(ROOT, 'yuvaveriler/raw/konya_acikveri');
const A1 = resolve(RAW, 'mahalle-endeksi-a1');
const OUT = resolve(ROOT, 'yuvaveriler/processed/mahalle-endeksi-a1/boundaries');
const REP = resolve(ROOT, 'yuvaveriler/reports/mahalle-endeksi-a1');
const FIG = resolve(ROOT, 'docs/figures/mahalle-endeksi-a1');
const VERSION = 'mahalle-sinir-kalite-a1-v1';
const PILOT = ['Karatay', 'Meram', 'Selçuklu'];
const TOL_M = 25; // access-presentation.ts BOUNDARY_TOLERANCE_M (yalnız raporlama; değiştirilmez)
const SLIVER_M2 = 100; // bunun altındaki örtüşme/boşluk çizim kırıntısı sayılır (ayrıca raporlanır)
const FOCUS_ID = 'b8190492-8283-4452-815c-34df13ed23e3';

pg.types.setTypeParser(1114, (v) => v);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const q = async (sql, p = []) => (await client.query(sql, p)).rows;
const readText = (p) => {
  const buf = readFileSync(p);
  let t = new TextDecoder('utf-8').decode(buf);
  if (t.includes('\uFFFD')) t = new TextDecoder('windows-1254').decode(buf); // ISO-8859-9 dosyalar
  return t.replace(/^\uFEFF/, '');
};
const csv = (p) => readText(p).split(/\r?\n/).filter(Boolean).map((l) => l.split(','));

async function loadSources() {
  // Pilot mahalleler (katalog) + mevcut sınır
  await q(`create temp table cat as select n.id, n.name, d.name district, poi_normalize_name(n.name) nn
    from neighborhoods n join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
    where c.name = 'Konya' and d.name = any($1)`, [PILOT]);
  await q(`create temp table cur as select b."neighborhoodId" id, c.name, c.district, c.nn, b.source,
      b."qualityFlags" flags, b."sourceAttributes" attrs, b.geometry g
    from neighborhood_boundaries b join cat c on c.id = b."neighborhoodId"`);
  await q(`create index on cur using gist (g)`);
  await q(`create temp table konya as select geom g from admin_boundaries where level = 'ADM1' and "isoCode" = 'TR-42'`);
  await q(`create temp table adm2 as select coalesce(d.name, a.name) dname, a.geom g from admin_boundaries a
    join admin_boundaries p on p.level = 'ADM1' and p."isoCode" = 'TR-42' and a."parentSourceId" = p."sourceId"
    left join districts d on d.id = a."districtId" where a.level = 'ADM2'`);
  await q(`create index on adm2 using gist (g)`);
  // KBB 2024 ve 2021 mahalle poligonları; ilçe = en büyük ADM2 örtüşmesi
  for (const [tbl, file] of [['kbb24', resolve(RAW, 'mahalleler-2024.geojson')],
    ['kbb21', resolve(A1, 'konya-mahalleler/15_202103_mahalleler.geojson')]]) {
    const fc = JSON.parse(readFileSync(file, 'utf8'));
    await q(`create temp table ${tbl} (fid int, adi text, raw_valid bool, g geometry)`);
    for (let i = 0; i < fc.features.length; i += 150) {
      const rows = fc.features.slice(i, i + 150).map((f, j) => ({ fid: i + j, adi: f.properties.ADI_NUMARA, g: JSON.stringify(f.geometry) }));
      await q(`insert into ${tbl} select r.fid, r.adi, ST_IsValid(x.g0), ST_Multi(ST_CollectionExtract(ST_MakeValid(x.g0), 3))
        from jsonb_to_recordset($1::jsonb) r(fid int, adi text, g text),
        lateral (select ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(r.g)), 4326) g0) x`, [JSON.stringify(rows)]);
    }
    await q(`create index on ${tbl} using gist (g)`);
    await q(`alter table ${tbl} add column district text, add column nn text`);
    await q(`update ${tbl} k set nn = poi_normalize_name(regexp_replace(k.adi, '\\s*\\(.*\\)$', ''))`);
    await q(`update ${tbl} k set district = x.dname from (select distinct on (k.fid) k.fid, a.dname
      from ${tbl} k join adm2 a on ST_Intersects(a.g, k.g) order by k.fid, ST_Area(ST_Intersection(a.g, k.g)) desc) x where x.fid = k.fid`);
    // geoBoundaries ADM2 Konya merkezinde kaba (mevcut ve KBB poligonlarının ~%22'si "ilçe dışında"
    // görünür). Pilot mahalle poligonuyla ≥%50 örtüşen KBB poligonu o mahallenin katalog ilçesini alır.
    await q(`alter table ${tbl} add column district_adm2 text`);
    await q(`update ${tbl} set district_adm2 = district`);
    await q(`update ${tbl} k set district = x.district from (select distinct on (k.fid) k.fid, c.district,
        ST_Area(ST_Intersection(k.g, ST_MakeValid(c.g))) / ST_Area(k.g) sh
      from ${tbl} k join cur c on ST_Intersects(c.g, k.g) order by k.fid, 3 desc) x where x.fid = k.fid and x.sh >= 0.5`);
    await q(`analyze ${tbl}`);
  }
  await q(`analyze cur`);
}

const squash = (s) => (s ?? '').replace(/\s+/g, '');

async function officialList() {
  // Resmî listeler (KBB) → pilot ilçeler, normalize ad
  const lists = {};
  const rural = csv(resolve(A1, 'kirsal-ve-kirsal-olmayan-tum-mahalleler/kirsal-ve-kirsal-olmayan-tum-mahalleler-2024.csv')).slice(1)
    .map(([i, m, t]) => ({ d: i, m, t }));
  const streets = csv(resolve(A1, 'mahalle-cadde-sokak-isim-listesi/mahalle-cadde-sokak-isim-listesi-2025.csv')).slice(1)
    .map(([i, m, s]) => ({ d: i, m, s }));
  const kb = await q(`select district d, adi m from kbb24 where district = any($1)`, [PILOT]);
  const kb21 = await q(`select district d, adi m from kbb21 where district = any($1)`, [PILOT]);
  const all = [...rural.map((r) => [r.d, r.m]), ...streets.map((r) => [r.d, r.m]), ...kb.map((r) => [r.d, r.m]), ...kb21.map((r) => [r.d, r.m])];
  const nmap = new Map((await q(`select x, poi_normalize_name(regexp_replace(x, '\\s*\\(.*\\)$', '')) nn from unnest($1::text[]) x`,
    [[...new Set(all.flat())]])).map((r) => [r.x, squash(r.nn)]));
  const pilotDn = new Map(PILOT.map((p) => [squash(nmap.get(p.toLocaleUpperCase('tr')) ?? ''), p]));
  for (const p of PILOT) pilotDn.set(squash((await q(`select poi_normalize_name($1) n`, [p]))[0].n), p);
  const toPilot = (d) => pilotDn.get(nmap.get(d) ?? squash(d.toLocaleLowerCase('tr')));
  const build = (rows, key) => {
    const m = new Map();
    for (const [d, n] of rows) {
      const dp = PILOT.includes(d) ? d : toPilot(d);
      if (!dp) continue;
      const k = `${dp}|${nmap.get(n)}`;
      if (!m.has(k)) m.set(k, { district: dp, nn: nmap.get(n), names: new Set(), n: 0 });
      m.get(k).names.add(n); m.get(k).n++;
    }
    lists[key] = m;
  };
  build(rural.map((r) => [r.d, r.m]), 'kbbKirsalListe2024');
  build(streets.map((r) => [r.d, r.m]), 'kbbCaddeSokak2025');
  build(kb.map((r) => [r.d, r.m]), 'kbbSinir2024');
  build(kb21.map((r) => [r.d, r.m]), 'kbbSinir2021');
  const cat = await q(`select c.id, c.name, c.district, c.nn, b.id is not null has_boundary from cat c left join cur b on b.id = c.id`);
  const catKeys = new Map();
  for (const c of cat) { const k = `${c.district}|${squash(c.nn)}`; (catKeys.get(k) ?? catKeys.set(k, []).get(k)).push(c); }
  const res = { catalog: cat.length, withBoundary: cat.filter((c) => c.has_boundary).length, lists: {}, duplicatesInCatalog: [], perList: {} };
  for (const [k, arr] of catKeys) if (arr.length > 1) res.duplicatesInCatalog.push({ key: k, ids: arr.map((a) => a.id) });
  for (const [ln, m] of Object.entries(lists)) {
    const missing = [...m.values()].filter((v) => !catKeys.has(`${v.district}|${v.nn}`));
    const extra = [...catKeys.entries()].filter(([k]) => !m.has(k)).map(([, a]) => a[0]);
    // Yanlış ilçe: katalogdaki ad başka pilot ilçenin listesinde var, kendi ilçesinde yok
    const wrongDistrict = extra.filter((c) => PILOT.some((p) => p !== c.district && m.has(`${p}|${squash(c.nn)}`)))
      .map((c) => ({ name: c.name, catalogDistrict: c.district, listDistricts: PILOT.filter((p) => m.has(`${p}|${squash(c.nn)}`)) }));
    // Ad değişikliği adayı: eksik ↔ fazla aynı ilçede ve belirteç örtüşmesi (yalnız aday; doğrulanmış sayılmaz)
    const renameCandidates = [];
    for (const e of extra) for (const mi of missing.filter((x) => x.district === e.district)) {
      const a = squash(e.nn), b = mi.nn;
      if (a && b && (a.includes(b) || b.includes(a) || lev(a, b) <= 2)) renameCandidates.push({ district: e.district, catalog: e.name, list: [...mi.names][0] });
    }
    res.perList[ln] = { entries: m.size, missingInCatalog: missing.map((v) => ({ district: v.district, name: [...v.names][0] })),
      extraInCatalog: extra.map((c) => ({ district: c.district, name: c.name })), wrongDistrict, renameCandidates,
      duplicatesInList: [...m.values()].filter((v) => v.n > 1 && ln.startsWith('kbbSinir')).map((v) => ({ district: v.district, names: [...v.names], count: v.n })) };
  }
  return { res, streets };
}

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// Bir poligon kümesinde (tbl: id, name, district, g) kalite denetimleri.
async function qa(tbl, label) {
  const o = { label };
  o.count = (await q(`select count(*)::int n from ${tbl}`))[0].n;
  o.invalid = await q(`select id::text, name, district, ST_IsValidReason(g) reason from ${tbl} where not ST_IsValid(g)`);
  o.empty = (await q(`select count(*)::int n from ${tbl} where g is null or ST_IsEmpty(g)`))[0].n;
  o.duplicates = await q(`select a.name a, b.name b, a.district da, b.district db from ${tbl} a join ${tbl} b on a.id::text < b.id::text
    and a.g && b.g and ST_Equals(ST_MakeValid(a.g), ST_MakeValid(b.g))`);
  o.overlaps = await q(`with p as (select a.id::text aid, b.id::text bid, a.name a, b.name b, a.district da, b.district db,
        ST_CollectionExtract(ST_Intersection(ST_MakeValid(a.g), ST_MakeValid(b.g)), 3) x,
        ST_Area(a.g::geography) aa, ST_Area(b.g::geography) ba
      from ${tbl} a join ${tbl} b on a.id::text < b.id::text and ST_Intersects(a.g, b.g) and not ST_Touches(a.g, b.g))
    select aid, bid, a, b, da, db, round(ST_Area(x::geography)::numeric, 1)::float8 m2,
      round((100 * ST_Area(x::geography) / least(aa, ba))::numeric, 3)::float8 pct_of_smaller,
      round((100 * ST_Area(x::geography) / aa)::numeric, 3)::float8 pct_a, round((100 * ST_Area(x::geography) / ba)::numeric, 3)::float8 pct_b,
      ST_AsGeoJSON(x, 7) gj
    from p where not ST_IsEmpty(x) and ST_Area(x::geography) > 0.01 order by 7 desc`);
  // Mahalleler arası boşluk: birleşimin iç halkaları (gerçek boşluk); dış kenar ayrı.
  o.gaps = await q(`with u as (select ST_Union(ST_MakeValid(g)) g from ${tbl}),
      parts as (select (ST_Dump(g)).geom p from u),
      holes as (select ST_MakePolygon(ST_InteriorRingN(p, n)) h from parts, generate_series(1, ST_NumInteriorRings(p)) n)
    select round(ST_Area(h::geography)::numeric, 1)::float8 m2, ST_AsGeoJSON(h, 7) gj, ST_X(ST_PointOnSurface(h)) lon, ST_Y(ST_PointOnSurface(h)) lat from holes order by 1 desc`);
  o.outsideOwnDistrict = await q(`select t.id::text, t.name, t.district,
      round((100 * ST_Area(ST_Difference(ST_MakeValid(t.g), a.g)::geography) / ST_Area(t.g::geography))::numeric, 2)::float8 pct_outside
    from ${tbl} t join adm2 a on a.dname = t.district
    where ST_Area(ST_Difference(ST_MakeValid(t.g), a.g)::geography) / ST_Area(t.g::geography) > 0.01 order by 4 desc`);
  o.outsideKonya = await q(`select t.id::text, t.name, t.district,
      round(ST_Area(ST_Difference(ST_MakeValid(t.g), k.g)::geography)::numeric)::float8 m2_outside
    from ${tbl} t, konya k where not ST_CoveredBy(t.g, k.g) and ST_Area(ST_Difference(ST_MakeValid(t.g), k.g)::geography) > 1000`);
  o.summary = { count: o.count, invalid: o.invalid.length, empty: o.empty, duplicates: o.duplicates.length,
    overlapPairs: o.overlaps.length, overlapPairsOverSliver: o.overlaps.filter((x) => x.m2 >= SLIVER_M2).length,
    overlapM2: +o.overlaps.reduce((s, x) => s + x.m2, 0).toFixed(1),
    gaps: o.gaps.length, gapsOverSliver: o.gaps.filter((x) => x.m2 >= SLIVER_M2).length, gapM2: +o.gaps.reduce((s, x) => s + x.m2, 0).toFixed(1),
    outsideOwnDistrictOver1pct: o.outsideOwnDistrict.length, outsideKonyaOver1000m2: o.outsideKonya.length };
  return o;
}

async function main() {
  mkdirSync(OUT, { recursive: true }); mkdirSync(FIG, { recursive: true });
  await client.connect();
  await q('begin transaction isolation level repeatable read');
  const out = { version: VERSION, generatedAt: new Date().toISOString(), dbWrites: 'none (temp tables + ROLLBACK)', toleranceM: TOL_M, sliverM2: SLIVER_M2 };
  try {
    await loadSources();
    const { res: lists, streets } = await officialList();
    out.officialList = lists;

    // --- Kaynak karşılaştırması: mevcut sınır ↔ KBB 2024 (aynı ad + ilçe, tekil)
    await q(`create temp table kmatch as select c.id, c.name, c.district, c.source, k.fid, k.adi,
        (select count(*) from kbb24 k2 where k2.district = c.district and squash_nn(k2.nn) = squash_nn(c.nn))::int ncand
      from cur c left join lateral (select * from kbb24 k where k.district = c.district and squash_nn(k.nn) = squash_nn(c.nn)
        order by ST_Area(ST_Intersection(k.g, c.g)) desc limit 1) k on true`.replace(/squash_nn\(([^)]+)\)/g, "replace($1, ' ', '')"));
    out.sourceComparison = await q(`select m.id::text, m.name, m.district, m.source, m.adi kbb_name, m.ncand,
        round((ST_Area(ST_Intersection(ST_MakeValid(c.g), k.g)::geography) / nullif(ST_Area(ST_Union(ST_MakeValid(c.g), k.g)::geography), 0))::numeric, 4)::float8 iou,
        round(ST_HausdorffDistance(ST_Transform(ST_MakeValid(c.g), 3035), ST_Transform(k.g, 3035))::numeric, 1)::float8 hausdorff_m,
        round(ST_Area(ST_SymDifference(ST_MakeValid(c.g), k.g)::geography)::numeric)::float8 symdiff_m2,
        (select k2.adi from kbb24 k2 where ST_Intersects(k2.g, c.g) order by ST_Area(ST_Intersection(k2.g, ST_MakeValid(c.g))) desc limit 1) kbb_max_overlap
      from kmatch m join cur c on c.id = m.id left join kbb24 k on k.fid = m.fid order by iou nulls first`);
    // Kimlik eşleşmesi: en çok örtüşen KBB poligonunun adı katalog adından farklıysa şüpheli
    const nn = new Map((await q(`select x, replace(poi_normalize_name(regexp_replace(x, '\\s*\\(.*\\)$', '')), ' ', '') n
      from unnest($1::text[]) x`, [[...new Set(out.sourceComparison.flatMap((r) => [r.name, r.kbb_max_overlap].filter(Boolean)))]])).map((r) => [r.x, r.n]));
    out.idMismatch = out.sourceComparison.filter((r) => r.kbb_max_overlap && nn.get(r.kbb_max_overlap) !== nn.get(r.name));
    out.sourceSummary = {
      matchedUnique: out.sourceComparison.filter((r) => r.ncand === 1).length,
      notFoundInKbb: out.sourceComparison.filter((r) => r.ncand === 0).map((r) => ({ name: r.name, district: r.district })),
      multipleCandidates: out.sourceComparison.filter((r) => r.ncand > 1).map((r) => ({ name: r.name, district: r.district, n: r.ncand })),
      iouBelow09: out.sourceComparison.filter((r) => r.iou !== null && r.iou < 0.9).length,
      iouBelow095: out.sourceComparison.filter((r) => r.iou !== null && r.iou < 0.95).length,
      hausdorffOver25m: out.sourceComparison.filter((r) => r.hausdorff_m > TOL_M).length,
      hausdorffOver100m: out.sourceComparison.filter((r) => r.hausdorff_m > 100).length,
      bySource: Object.fromEntries(['OpenStreetMap', 'Konya Büyükşehir Belediyesi Açık Veri (Konya Mahalleleri 2024)'].map((s) => {
        const r = out.sourceComparison.filter((x) => x.source === s && x.iou !== null).map((x) => x.iou).sort((a, b) => a - b);
        return [s, { n: r.length, iouMin: r[0], iouMedian: r[Math.floor(r.length / 2)] }];
      })),
    };

    // --- Kalite denetimleri: önce (mevcut DB) / sonra (KBB 2024 resmî aday kümesi)
    await q(`create temp table cand as select m.id, m.name, m.district, k.g from kmatch m join kbb24 k on k.fid = m.fid where m.ncand = 1`);
    await q(`create index on cand using gist (g)`);
    await q(`create temp table kbbpilot as select fid id, adi name, district, g from kbb24 where district = any($1)`, [PILOT]);
    await q(`create index on kbbpilot using gist (g)`);
    const before = await qa('cur', 'Mevcut veri tabanı sınırları (149 OSM + 55 KBB 2024)');
    const after = await qa('cand', 'Aday: KBB 2024 resmî sınırları (ad+ilçe tekil eşleşen pilot mahalleler)');
    const kbbAll = await qa('kbbpilot', 'KBB 2024 — pilot ilçelerdeki tüm poligonlar (ham, MakeValid sonrası)');
    out.qa = { before: before.summary, after: after.summary, kbbPilotRaw: kbbAll.summary };
    out.kbbRawInvalidInPilot = (await q(`select count(*)::int n from kbb24 where district = any($1) and not raw_valid`, [PILOT]))[0].n;
    out.overlapsBefore = before.overlaps.map(({ gj, ...r }) => r);
    out.overlapsAfter = after.overlaps.map(({ gj, ...r }) => r);
    out.invalidBefore = before.invalid; out.duplicatesBefore = before.duplicates;
    out.outsideDistrictBefore = before.outsideOwnDistrict; out.outsideKonyaBefore = before.outsideKonya;
    out.outsideDistrictAfter = after.outsideOwnDistrict;
    // Boşlukların resmî kaynakta karşılığı (KBB 2024 tüm poligonları): tek mahalleye düşüyorsa çözülebilir.
    const gapRes = [];
    for (const g of before.gaps) {
      const cov = await q(`with h as (select ST_SetSRID(ST_GeomFromGeoJSON($1), 4326) h)
        select k.adi, k.district, round((ST_Area(ST_Intersection(k.g, h.h)::geography) / ST_Area(h.h::geography))::numeric, 3)::float8 share
        from kbb24 k, h where ST_Intersects(k.g, h.h) and ST_Area(ST_Intersection(k.g, h.h)) > 0 order by 3 desc`, [g.gj]);
      const top = cov[0];
      gapRes.push({ m2: g.m2, lon: +g.lon.toFixed(6), lat: +g.lat.toFixed(6), kbbCover: cov,
        resolution: g.m2 < SLIVER_M2 ? 'SLIVER' : top && top.share >= 0.99 ? 'RESOLVABLE_BY_KBB2024_SINGLE_NEIGHBORHOOD'
          : !cov.length ? 'ALSO_GAP_IN_KBB2024' : 'SPLIT_OR_PARTIAL_IN_KBB2024_UNRESOLVED' });
    }
    out.gapsBefore = gapRes;
    out.gapsAfter = after.gaps.map(({ gj, ...r }) => r);

    // --- İlan / proje taraması
    const subj = await q(`with s as (
        select 'property' kind, p.id, p.title label, p.address, p.street, p."neighborhoodId" nid, p.location::geometry g,
          p."locationStatus" ls, p."locationSource" lsrc, p.status::text st, p."deletedAt" del from properties p
        union all
        select 'project', p.id, p.name, p.address, p.street, p."neighborhoodId", p.location::geometry, p."locationStatus", p."locationSource", p.status::text, p."deletedAt" from projects p)
      select s.kind, s.id::text, s.label, s.address, s.street, s.ls::text, s.lsrc::text, s.st, s.del is not null deleted,
        n.name cat_name, d.name cat_district, ci.name cat_city, ST_X(s.g) lon, ST_Y(s.g) lat,
        (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'district', c.district,
            'edgeM', round(ST_Distance(ST_Boundary(c.g)::geography, s.g::geography)::numeric, 1)) order by ST_Area(c.g), c.id)
          from cur c where ST_Covers(c.g, s.g)) covering,
        (select round(ST_Distance(c.g::geography, s.g::geography)::numeric, 1)::float8 from cur c where c.id = s.nid) cat_dist,
        (select jsonb_agg(jsonb_build_object('name', k.adi, 'district', k.district)) from kbb24 k where ST_Covers(k.g, s.g)) kbb24,
        (select round(ST_Distance(k.g::geography, s.g::geography)::numeric, 1)::float8 from kmatch m join kbb24 k on k.fid = m.fid where m.id = s.nid) cat_dist_kbb24,
        (select jsonb_agg(jsonb_build_object('name', k.adi, 'district', k.district)) from kbb21 k where ST_Covers(k.g, s.g)) kbb21,
        s.nid::text
      from s left join neighborhoods n on n.id = s.nid left join districts d on d.id = n."districtId" left join cities ci on ci.id = d."cityId"
      order by s.kind, s.label`);
    // KBB 2025 cadde-sokak listesi: sokak kataloğun mahallesinde / koordinatın mahallesinde var mı?
    const stIdx = new Map();
    const sn = (x) => (x ?? '').toLocaleLowerCase('tr').replace(/\b(caddesi|cad\.?|cd\.?|sokağı|sokak|sok\.?|sk\.?|bulvarı|bulv\.?|blv\.?)\b/g, '')
      .replace(/[^a-zçğıöşü0-9]/g, '');
    for (const r of streets) { const k = `${(r.d ?? '').toLocaleLowerCase('tr')}|${(r.m ?? '').toLocaleLowerCase('tr')}`; (stIdx.get(k) ?? stIdx.set(k, new Set()).get(k)).add(sn(r.s)); }
    const hasStreet = (dist, mah, street) => {
      if (!street) return null;
      const set = stIdx.get(`${(dist ?? '').toLocaleUpperCase('tr').toLocaleLowerCase('tr')}|${(mah ?? '').toLocaleUpperCase('tr').toLocaleLowerCase('tr')}`);
      return set ? set.has(sn(street)) : null;
    };
    out.subjects = subj.map((s) => {
      const own = s.covering?.[0] ?? null;
      const pilot = s.cat_city === 'Konya' && PILOT.includes(s.cat_district);
      let status;
      if (s.lon == null) status = 'NO_COORDINATE';
      else if (!own) status = pilot ? 'NO_GEOMETRY' : 'OUTSIDE_PILOT_AREA';
      else if (!s.nid) status = 'GEOMETRIC_ONLY';
      else if (own.id === s.nid) status = 'MATCH';
      else status = s.cat_dist !== null && s.cat_dist <= TOL_M ? 'BOUNDARY_AMBIGUOUS' : 'MISMATCH';
      const kbbName = s.kbb24?.[0]?.name ?? null;
      return { ...s, status, coveringCount: s.covering?.length ?? 0, spatialName: own?.name ?? null, spatialDistrict: own?.district ?? null,
        kbb24Name: kbbName, kbbAgreesWithCatalog: kbbName ? nn.get(kbbName) === nn.get(s.cat_name) || squash(kbbName.toLocaleLowerCase('tr')) === squash((s.cat_name ?? '').toLocaleLowerCase('tr')) : null,
        demoAddress: /demo/i.test(`${s.address ?? ''} ${s.street ?? ''}`),
        streetInCatalogMahalle: hasStreet(s.cat_district, s.cat_name, s.street), streetInSpatialMahalle: own ? hasStreet(own.district, own.name, s.street) : null };
    });
    // nn haritasına eksik KBB adlarını ekleyip yeniden değerlendirme
    const extraNames = [...new Set(out.subjects.flatMap((s) => [s.kbb24Name, s.cat_name]).filter((x) => x && !nn.has(x)))];
    if (extraNames.length) (await q(`select x, replace(poi_normalize_name(regexp_replace(x, '\\s*\\(.*\\)$', '')), ' ', '') n from unnest($1::text[]) x`, [extraNames])).forEach((r) => nn.set(r.x, r.n));
    for (const s of out.subjects) if (s.kbb24Name) s.kbbAgreesWithCatalog = nn.get(s.kbb24Name) === nn.get(s.cat_name);
    out.subjectSummary = { total: out.subjects.length, byStatus: {}, mismatchOrAmbiguous: 0 };
    for (const s of out.subjects) out.subjectSummary.byStatus[s.status] = (out.subjectSummary.byStatus[s.status] ?? 0) + 1;
    out.subjectSummary.mismatchOrAmbiguous = out.subjects.filter((s) => ['MISMATCH', 'BOUNDARY_AMBIGUOUS'].includes(s.status)).length;
    // Örtüşmelerden etkilenen ilan/projeler
    out.subjectsInOverlap = [];
    for (const o of before.overlaps) {
      const hit = await q(`select s.kind, s.id::text, s.label from (select 'property' kind, id, title label, location::geometry g from properties
        union all select 'project', id, name, location::geometry from projects) s where s.g is not null and ST_Covers(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326), s.g)`, [o.gj]);
      if (hit.length) out.subjectsInOverlap.push({ pair: `${o.a} / ${o.b}`, m2: o.m2, subjects: hit });
    }

    // --- Odak ilan
    const f = out.subjects.find((s) => s.id === FOCUS_ID);
    out.focus = { ...f, detail: await q(`with p as (select location::geometry g from properties where id = $1)
      select 'db' src, c.name, c.source, round(ST_Distance(c.g::geography, p.g::geography)::numeric, 1)::float8 dist_m,
        ST_Covers(c.g, p.g) covers from cur c, p where c.name in ('Feritpaşa', 'Fatih', 'Musalla Bağları') and c.district = 'Selçuklu'
      union all select 'kbb2024', k.adi, 'KBB 2024', round(ST_Distance(k.g::geography, p.g::geography)::numeric, 1)::float8, ST_Covers(k.g, p.g)
        from kbb24 k, p where ST_DWithin(k.g::geography, p.g::geography, 200)
      union all select 'kbb2021', k.adi, 'KBB 2021', round(ST_Distance(k.g::geography, p.g::geography)::numeric, 1)::float8, ST_Covers(k.g, p.g)
        from kbb21 k, p where ST_DWithin(k.g::geography, p.g::geography, 200) order by 1, 4`, [FOCUS_ID]) };
    out.focus.feritpasaFatihBoundaryDiff = await q(`select (select round(ST_HausdorffDistance(ST_Transform(ST_MakeValid(c.g),3035), ST_Transform(k.g,3035))::numeric,1)::float8
      from cur c join kmatch m on m.id = c.id join kbb24 k on k.fid = m.fid where c.name = x.n and c.district = 'Selçuklu') hausdorff_m, x.n
      from (values ('Feritpaşa'), ('Fatih')) x(n)`);

    // --- Haritalar: önce/sonra (odak ilan çevresi) + pilot genel görünüm
    const focusMap = await q(`with p as (select location::geometry g from properties where id = $1),
        box as (select ST_Expand(p.g, 0.006) b from p)
      select 'db' src, c.name, ST_AsGeoJSON(ST_Intersection(ST_MakeValid(c.g), box.b), 6) gj from cur c, box where c.g && box.b
      union all select 'kbb24', k.adi, ST_AsGeoJSON(ST_Intersection(k.g, box.b), 6) from kbb24 k, box where k.g && box.b
      union all select 'pt', 'ilan', ST_AsGeoJSON(p.g, 6) from p
      union all select 'box', '', ST_AsGeoJSON(box.b, 6) from box`, [FOCUS_ID]);
    const overview = await q(`select 'db' src, name, ST_AsGeoJSON(ST_SimplifyPreserveTopology(g, 0.0004), 5) gj from cur
      union all select 'kbb', name, ST_AsGeoJSON(ST_SimplifyPreserveTopology(g, 0.0004), 5) from cand`);
    drawFocusMap(focusMap, out.focus);
    drawOverview(overview, before, after);

    // --- Dosyalar
    const fc = (feats) => JSON.stringify({ type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } }, version: VERSION, features: feats });
    const curRows = await q(`select c.id::text, c.name, c.district, c.source, c.flags, ST_AsGeoJSON(c.g, 7) gj from cur c order by c.district, c.name`);
    writeFileSync(resolve(OUT, 'pilot-boundaries-current-db.geojson'), fc(curRows.map((r) => ({ type: 'Feature', geometry: JSON.parse(r.gj),
      properties: { neighborhoodId: r.id, name: r.name, district: r.district, source: r.source, qualityFlags: r.flags, role: 'BEFORE (değiştirilmedi)' } }))));
    const sc = new Map(out.sourceComparison.map((r) => [r.id, r]));
    const candRows = await q(`select m.id::text, m.name, m.district, m.adi, m.ncand, ST_AsGeoJSON(k.g, 7) gj, ST_IsValid(k.g) valid
      from kmatch m left join kbb24 k on k.fid = m.fid and m.ncand = 1 order by m.district, m.name`);
    writeFileSync(resolve(OUT, 'pilot-boundaries-kbb2024-candidate.geojson'), fc(candRows.map((r) => ({ type: 'Feature',
      geometry: r.gj ? JSON.parse(r.gj) : null, properties: { neighborhoodId: r.id, name: r.name, district: r.district,
        kbbName: r.adi, matchMethod: r.ncand === 1 ? 'NAME+DISTRICT_UNIQUE' : r.ncand === 0 ? 'NOT_FOUND' : 'AMBIGUOUS_NOT_ASSIGNED',
        iouWithCurrent: sc.get(r.id)?.iou ?? null, hausdorffM: sc.get(r.id)?.hausdorff_m ?? null,
        source: 'Konya Büyükşehir Belediyesi Açık Veri — Konya Mahalleleri 2024 (CC BY 4.0)', processing: 'Force2D + ST_MakeValid; kırpma/yakalama yok',
        role: 'AFTER (yalnız aday; veri tabanına yazılmadı)' } }))));
    writeFileSync(resolve(OUT, 'overlaps-current-db.geojson'), fc(before.overlaps.map(({ gj, ...r }) => ({ type: 'Feature', geometry: JSON.parse(gj), properties: r }))));
    writeFileSync(resolve(OUT, 'gaps-current-db.geojson'), fc(before.gaps.map((g, i) => ({ type: 'Feature', geometry: JSON.parse(g.gj), properties: { m2: g.m2, ...gapRes[i], kbbCover: undefined, kbbCoverTop: gapRes[i].kbbCover[0] ?? null } }))));
    writeFileSync(resolve(OUT, 'overlaps-kbb2024-candidate.geojson'), fc(after.overlaps.map(({ gj, ...r }) => ({ type: 'Feature', geometry: JSON.parse(gj), properties: r }))));
    const cols = ['kind', 'id', 'label', 'status', 'cat_district', 'cat_name', 'spatialDistrict', 'spatialName', 'cat_dist', 'kbb24Name', 'kbbAgreesWithCatalog', 'cat_dist_kbb24', 'coveringCount', 'demoAddress', 'streetInCatalogMahalle', 'streetInSpatialMahalle', 'ls', 'lsrc', 'lon', 'lat'];
    writeFileSync(resolve(OUT, 'listing-project-neighborhood-check.csv'), '\uFEFF' + [cols.join(','), ...out.subjects.map((s) => cols.map((c) => {
      const v = s[c]; return v == null ? '' : /[,"]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v; }).join(','))].join('\n') + '\n');
    writeFileSync(resolve(OUT, 'pilot-source-comparison.csv'), '\uFEFF' + ['neighborhoodId,district,name,source,kbbName,kbbCandidates,iou,hausdorffM,symdiffM2,kbbMaxOverlap',
      ...out.sourceComparison.map((r) => [r.id, r.district, `"${r.name}"`, `"${r.source}"`, `"${r.kbb_name ?? ''}"`, r.ncand, r.iou ?? '', r.hausdorff_m ?? '', r.symdiff_m2 ?? '', `"${r.kbb_max_overlap ?? ''}"`].join(','))].join('\n') + '\n');
  } finally {
    await q('rollback');
    await client.end();
  }
  writeFileSync(resolve(REP, 'boundary-qa.json'), JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ qa: out.qa, sourceSummary: out.sourceSummary, idMismatch: out.idMismatch.length, subjectSummary: out.subjectSummary,
    focus: { status: out.focus.status, detail: out.focus.detail }, officialList: Object.fromEntries(Object.entries(out.officialList.perList).map(([k, v]) =>
      [k, { entries: v.entries, missing: v.missingInCatalog.length, extra: v.extraInCatalog.length, wrongDistrict: v.wrongDistrict.length, rename: v.renameCandidates.length }])),
    duplicatesInCatalog: out.officialList.duplicatesInCatalog.length, gaps: out.gapsBefore.map((g) => [g.m2, g.resolution]) }, null, 1));
}

// ---------------------------------------------------------------- SVG
function projector(bbox, W, H, pad = 20) {
  const [x0, y0, x1, y1] = bbox; const k = Math.cos(((y0 + y1) / 2) * Math.PI / 180);
  const s = Math.min((W - 2 * pad) / ((x1 - x0) * k), (H - 2 * pad) / (y1 - y0));
  return ([x, y]) => [pad + (x - x0) * k * s, H - pad - (y - y0) * s];
}
const ringsOf = (g) => g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat()
  : g.type === 'GeometryCollection' ? g.geometries.flatMap(ringsOf) : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
const pathOf = (g, P) => ringsOf(g).map((r) => 'M' + r.map((c) => P(c).map((v) => v.toFixed(1)).join(' ')).join('L')).join('');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

function drawFocusMap(rows, focus) {
  const box = JSON.parse(rows.find((r) => r.src === 'box').gj).coordinates[0];
  const bb = [Math.min(...box.map((c) => c[0])), Math.min(...box.map((c) => c[1])), Math.max(...box.map((c) => c[0])), Math.max(...box.map((c) => c[1]))];
  const W = 380, H = 380;
  const panel = (src, title, color, ox) => {
    const P0 = projector(bb, W, H); const P = (c) => { const [x, y] = P0(c); return [x + ox, y + 76]; };
    let s = `<text x="${ox}" y="70" font-size="13" font-weight="600" fill="#191919">${esc(title)}</text>
<rect x="${ox}" y="76" width="${W}" height="${H}" fill="#fafafa" stroke="#e6e6e6"/>`;
    for (const r of rows.filter((x) => x.src === src)) {
      const g = JSON.parse(r.gj); const lc = r.name.toLocaleLowerCase('tr'); const fat = lc === 'fatih', fer = lc === 'feritpaşa'; const hl = fat || fer;
      s += `<path d="${pathOf(g, P)}Z" fill="${fat ? '#257de0' : fer ? '#f47230' : 'none'}" fill-opacity="${hl ? 0.18 : 0}" stroke="${color}" stroke-width="${hl ? 2 : 1}"/>`;
      const ctr = ringsOf(g)[0]; if (ctr) { const c = ctr.reduce((a, p) => [a[0] + p[0] / ctr.length, a[1] + p[1] / ctr.length], [0, 0]); const [x, y] = P(c);
        if (x > ox + 40 && x < ox + W - 40 && y > 96 && y < 76 + H - 10) s += `<text x="${x}" y="${y}" font-size="${hl ? 12 : 10}" fill="${hl ? '#191919' : '#666666'}" text-anchor="middle" font-weight="${hl ? 600 : 400}">${esc(r.name)}</text>`; }
    }
    const pt = JSON.parse(rows.find((x) => x.src === 'pt').gj).coordinates; const [px, py] = P(pt);
    s += `<circle cx="${px}" cy="${py}" r="6" fill="#ec4647" stroke="#ffffff" stroke-width="2"/><text x="${px + 9}" y="${py - 8}" font-size="11" fill="#191919">ilan</text>`;
    return s;
  };
  const d = focus.detail;
  const kd = d.find((x) => x.src === 'kbb2024' && x.name.toLocaleLowerCase('tr') === 'feritpaşa')?.dist_m;
  const sub1 = `İlan kaydı: ${focus.cat_name}. Koordinat her iki kaynakta da ${focus.spatialName} içinde.`;
  const sub2 = `Feritpaşa'ya uzaklık: OSM ${focus.cat_dist} m, KBB 2024 ${kd} m (tolerans ${TOL_M} m) → sınır hatası değil, iğne/adres uyuşmazlığı.`;
  const body = `<text x="20" y="22" font-size="15" font-weight="600" fill="#191919">Feritpaşa / Fatih uyuşmazlığı — mevcut sınır ve KBB 2024 resmî sınırı</text>
<text x="20" y="36" font-size="11" fill="#666666">${esc(sub1)}</text><text x="20" y="48" font-size="11" fill="#666666">${esc(sub2)}</text>
${panel('db', 'Önce: veri tabanındaki sınır (OSM)', '#666666', 20)}${panel('kbb24', 'Resmî kaynak: KBB 2024', '#191919', 420)}
<text x="20" y="478" font-size="11" fill="#666666">Turuncu: Feritpaşa, mavi: Fatih, kırmızı nokta: ilan koordinatı (MANUAL_PIN). Kaynak: © OSM katkıcıları (ODbL), KBB açık veri (CC BY 4.0).</text>`;
  writeFileSync(resolve(FIG, '10-feritpasa-fatih-once-sonra.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 492" width="820" height="492" font-family="system-ui, Segoe UI, sans-serif"><rect width="820" height="492" fill="#ffffff"/>${body}</svg>\n`);
}

function drawOverview(rows, before, after) {
  const all = rows.flatMap((r) => ringsOf(JSON.parse(r.gj)).flat());
  const bb = [Math.min(...all.map((c) => c[0])), Math.min(...all.map((c) => c[1])), Math.max(...all.map((c) => c[0])), Math.max(...all.map((c) => c[1]))];
  const W = 400, H = 420;
  const panel = (src, title, ov, gaps, ox) => {
    const P0 = projector(bb, W, H); const P = (c) => { const [x, y] = P0(c); return [x + ox, y + 60]; };
    let s = `<text x="${ox + 10}" y="52" font-size="13" font-weight="600" fill="#191919">${esc(title)}</text><rect x="${ox}" y="60" width="${W}" height="${H}" fill="#fafafa" stroke="#e6e6e6"/>`;
    for (const r of rows.filter((x) => x.src === src)) s += `<path d="${pathOf(JSON.parse(r.gj), P)}Z" fill="none" stroke="#b3b3b3" stroke-width="0.6"/>`;
    for (const o of ov.filter((x) => x.m2 >= SLIVER_M2)) {
      const g = JSON.parse(o.gj); const c = ringsOf(g)[0]?.[0]; if (!c) continue; const [x, y] = P(c);
      s += `<path d="${pathOf(g, P)}Z" fill="#f47230" stroke="#f47230" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="${Math.min(10, 3 + Math.sqrt(o.m2) / 60)}" fill="none" stroke="#f47230" stroke-width="1.5"/>`;
    }
    for (const g0 of gaps.filter((x) => x.m2 >= SLIVER_M2)) {
      const g = JSON.parse(g0.gj); const c = ringsOf(g)[0]?.[0]; if (!c) continue; const [x, y] = P(c);
      s += `<path d="${pathOf(g, P)}Z" fill="#257de0" stroke="#257de0"/><rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="none" stroke="#257de0" stroke-width="1.5"/>`;
    }
    return s;
  };
  const sb = before.summary, sa = after.summary;
  const body = `<text x="20" y="20" font-size="15" font-weight="600" fill="#191919">Pilot mahalle sınırları: örtüşme ve boşluklar (≥${SLIVER_M2} m²)</text>
<text x="20" y="35" font-size="11" fill="#666666">Örtüşme/boşluklar OSM ve KBB kaynaklı komşu poligonların birleştiği hatta. Önce: ${sb.overlapPairsOverSliver} örtüşen çift, ${sb.gapsOverSliver} boşluk. Aday KBB 2024: ${sa.overlapPairsOverSliver} örtüşen çift, ${sa.gapsOverSliver} boşluk (aday küme ${sa.count} mahalle).</text>
${panel('db', `Önce: veri tabanı (${sb.count})`, before.overlaps, before.gaps, 20)}${panel('kbb', `Sonra (aday): KBB 2024 resmî (${sa.count})`, after.overlaps, after.gaps, 440)}
<rect x="20" y="494" width="10" height="10" fill="#f47230"/><text x="36" y="503" font-size="11" fill="#191919">örtüşme (halka: konum)</text>
<rect x="190" y="494" width="10" height="10" fill="#257de0"/><text x="206" y="503" font-size="11" fill="#191919">boşluk (kare: konum)</text>
<text x="20" y="522" font-size="11" fill="#666666">Kaynak: © OSM katkıcıları (ODbL), KBB açık veri (CC BY 4.0). Aday küme veri tabanına yazılmadı.</text>`;
  writeFileSync(resolve(FIG, '11-pilot-ortusme-bosluk-once-sonra.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 536" width="860" height="536" font-family="system-ui, Segoe UI, sans-serif"><rect width="860" height="536" fill="#ffffff"/>${body}</svg>\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
