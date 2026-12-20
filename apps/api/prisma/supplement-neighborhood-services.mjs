#!/usr/bin/env node
/**
 * FAZ 7 / Paket 2 — resmî hizmet kayıtlarıyla POI tamamlama.
 *
 * Neden: Paket 2 kapsam ölçümünde OSM, pilot alandaki resmî GTFS duraklarının
 * yalnız %21'ini ve resmî aile sağlığı merkezlerinin 85'te 18'ini (≤100 m)
 * içeriyordu. Bu eksiklikle hesaplanan erişim puanı mahalleyi değil OSM
 * haritalama yoğunluğunu ölçerdi.
 *
 * Kaynaklar: Konya Büyükşehir Belediyesi Açık Veri Portalı (CC BY 4.0).
 *   - GTFS 2026-11: seferi olan duraklar + hafta içi 07–19 kalkış sayısı
 *   - Aile sağlığı merkezleri 2024, okullar, pazar yerleri: tam liste
 *   - ATM ve KonyaKart dolum noktaları (market adlı bayiler): yalnız yakınında
 *     aynı türde kayıt olmayanlar (boşluk doldurma)
 * Mevcut hiçbir satır silinmez, ham alanları değişmez. Resmî kayıtla aynı tesis
 * olan OSM satırı isCanonical=false + canonicalPoiId ile bağlanır; kanıt
 * poi_duplicate_candidates'a yazılır.
 *
 *   node prisma/supplement-neighborhood-services.mjs --report=out.json          (dry-run)
 *   node prisma/supplement-neighborhood-services.mjs --apply --confirm-target=emlak
 *   --simulate-failure : yazmalardan sonra hata (rollback testi)
 */
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import pg from 'pg';

export const SUPPLEMENT_VERSION = 'yuva-nbh-supplement-v1';
const PILOT = { city: 'Konya', districts: ['Karatay', 'Meram', 'Selçuklu'] };
const BUFFER_M = 3000;
// Aynı tesis eşikleri (m) ve boşluk doldurma yarıçapları (m)
const MATCH_M = { stop: 30, asm: 100, school: 50, schoolSameName: 200, market: 100 };
const GAP_M = { atm: 100, grocery: 50 };

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : true];
}));
const APPLY = Boolean(args.apply);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL gerekli');
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.searchParams.delete('schema');
const target = dbUrl.pathname.slice(1);
if (target === 'emlak_test') throw new Error('emlak_test hedef olarak kullanılamaz.');
if (APPLY && args['confirm-target'] !== target) throw new Error(`--apply için --confirm-target=${target} gerekli.`);

const RAW = resolve(import.meta.dirname, '../../../yuvaveriler/raw/konya_acikveri');
const PORTAL = 'https://acikveri.konya.bel.tr/dataset/';
const report = { method: SUPPLEMENT_VERSION, target, mode: APPLY ? 'apply' : 'dry-run', startedAt: new Date().toISOString(),
  parameters: { MATCH_M, GAP_M, BUFFER_M }, inputs: {}, steps: {}, checks: {}, problems: [] };

const client = new pg.Client({ connectionString: dbUrl.toString() });
const q = async (s, p = []) => (await client.query(s, p)).rows;
const one = async (s, p = []) => (await q(s, p))[0];
const exec = async (s, p = []) => (await client.query(s, p)).rowCount;

function read(file) {
  const buf = readFileSync(resolve(RAW, file));
  report.inputs[file] = { bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}
function splitCsv(line) {
  const out = [];
  let s = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { out.push(s); s = ''; } else s += ch;
  }
  out.push(s);
  return out.map((x) => x.trim());
}
function csv(text) {
  const [head, ...rows] = text.split(/\r?\n/).filter(Boolean).map(splitCsv);
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

async function gtfsStops() {
  const g = 'gtfs_11_2026/';
  const tram = new Set(csv(read(g + 'routes.txt')).filter((r) => r.route_type === '0').map((r) => r.route_id));
  const trips = new Map(csv(read(g + 'trips.txt')).map((t) => [t.trip_id, t]));
  const use = new Map();
  let idx;
  const hash = createHash('sha256');
  for await (const line of createInterface({ input: createReadStream(resolve(RAW, g + 'stop_times.txt')) })) {
    hash.update(line + '\n');
    if (!line) continue;
    const a = splitCsv(line.replace(/^\uFEFF/, ''));
    if (!idx) { idx = { trip: a.indexOf('trip_id'), dep: a.indexOf('departure_time'), stop: a.indexOf('stop_id') }; continue; }
    const t = trips.get(a[idx.trip]);
    if (!t) continue;
    const u = use.get(a[idx.stop]) ?? { tram: false, weekday: new Set(), routes: new Set() };
    if (tram.has(t.route_id)) u.tram = true;
    u.routes.add(t.route_id);
    const h = Number(a[idx.dep].split(':')[0]);
    if (t.service_id === 'H' && h >= 7 && h < 19) u.weekday.add(a[idx.trip]);
    use.set(a[idx.stop], u);
  }
  report.inputs[g + 'stop_times.txt'] = { lineSha256: hash.digest('hex') };
  const stops = csv(read(g + 'stops.txt'));
  const used = stops.filter((s) => use.has(s.stop_id));
  report.steps.gtfs = { stops: stops.length, withService: used.length };
  return used.map((s) => {
    const u = use.get(s.stop_id);
    return { id: `gtfs/${s.stop_id}`, cat: u.tram ? 'tram_stop' : 'bus_stop', name: s.stop_name, lon: +s.stop_lon, lat: +s.stop_lat,
      attr: { dataset: 'toplu-tasima-gtfs-verileri', stopId: s.stop_id, weekdayDepartures0719: u.weekday.size, routes: [...u.routes].sort() } };
  });
}

const centroid = (g) => {
  const ring = g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : [g.coordinates];
  const pts = ring.length > 1 ? ring.slice(0, -1) : ring;
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
};

function facilityRows() {
  const out = { asm: [], school: [], market: [], atm: [], grocery: [] };
  for (const f of JSON.parse(read('aile-sagligi-merkezleri-2024.geojson')).features)
    out.asm.push({ id: `kbb/aile-sagligi-2024/${f.properties.POI_ID}`, cat: 'clinic', name: f.properties.POI_ADI,
      lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], attr: { dataset: 'aile-sagligi-merkezleri', kbbProperties: f.properties } });
  for (const f of JSON.parse(read('okullar.geojson')).features) {
    const name = f.properties.NITELIK_AD;
    if (!name || !f.geometry) continue;
    const [lon, lat] = centroid(f.geometry);
    const key = createHash('sha1').update(`${name}|${lon.toFixed(6)}|${lat.toFixed(6)}`).digest('hex').slice(0, 12);
    out.school.push({ id: `kbb/okullar/${key}`, cat: /anaokul/i.test(name) ? 'kindergarten' : 'school', name, lon, lat, attr: { dataset: 'okullar' } });
  }
  for (const r of csv(read('pazar_yerleri_konum.csv')))
    out.market.push({ id: `kbb/pazar/${createHash('sha1').update(r.Title + r.Lat + r.Lon).digest('hex').slice(0, 12)}`, cat: 'marketplace',
      name: r.Title, address: r.Address, lon: +r.Lon, lat: +r.Lat, attr: { dataset: 'pazar-yeri-konumlari' } });
  for (const r of csv(read('atm_konumlari.csv')))
    out.atm.push({ id: `kbb/atm/${createHash('sha1').update(r.title + r.lat + r.lng).digest('hex').slice(0, 12)}`, cat: 'atm', name: r.title,
      address: r.address, lon: +r.lng, lat: +r.lat, attr: { dataset: 'atm-konumlari' } });
  const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
  for (const m of read('konyakart-dolumnoktalari.html').matchAll(/<tr class="satir[\s\S]*?<\/tr>/g)) {
    const td = [...m[0].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((x) => unesc(x[1]));
    const g = m[0].match(/q=\s*([\d.]+)\s*,\s*([\d.]+)/);
    if (!g || !/MARKET|BAKKAL|GROSS|GIDA|ŞARKÜTERİ|MANAV/i.test(td[1]) || /LTD|PETROL/i.test(td[1])) continue;
    out.grocery.push({ id: `kbb/konyakart-bayi/${createHash('sha1').update(td[1] + g[1] + g[2]).digest('hex').slice(0, 12)}`, cat: 'convenience',
      name: td[1], address: td[3], lon: +g[2], lat: +g[1], attr: { dataset: 'konyakart-dolum-noktalari' } });
  }
  return out;
}

async function insert(sourceId, rows, modified, gap) {
  const before = (await one(`select count(*)::int n from neighborhood_pois`)).n;
  await exec(`insert into neighborhood_pois (id, "sourceId", "externalId", category, name, address, latitude, longitude, "isActive",
      "lastVerifiedAt", "updatedAt", "normalizedName", "sourceAttributes", "neighborhoodId")
    select gen_random_uuid(), $1, r.id, r.cat, r.name, r.address, r.lat, r.lon, true, $3::timestamptz, now(), poi_normalize_name(r.name),
      r.attr || jsonb_build_object('supplement', $4::text), nb.id
    from (select distinct on (id) * from jsonb_to_recordset($2::jsonb)
      as t(id text, cat text, name text, address text, lat float8, lon float8, attr jsonb) order by id) r
    cross join lateral (select ST_SetSRID(ST_MakePoint(r.lon, r.lat), 4326) p) g
    left join lateral (select b."neighborhoodId" id from neighborhood_boundaries b where ST_Covers(b.geometry, g.p) order by ST_Area(b.geometry) limit 1) nb on true
    where ST_Covers((select g from pilot_buf), g.p)
      and ($5::text is null or not exists (select 1 from neighborhood_service_points s
        where s."serviceType" = $5 and s."externalId" <> r.id and s."sourceId" <> $1 and ST_DWithin(s.location, g.p::geography, $6)))
    on conflict ("sourceId", "externalId") do nothing`,
  [sourceId, JSON.stringify(rows), modified, SUPPLEMENT_VERSION, gap?.type ?? null, gap?.m ?? null]);
  return { read: rows.length, inserted: (await one(`select count(*)::int n from neighborhood_pois`)).n - before };
}

/** Resmî kayıt (off) ↔ en yakın olduğu OSM kaydı: OSM satırı kanonik olmaktan çıkar. */
async function link(name, { officialLike, serviceType, osmWhere = 'true', pairWhere = 'true', m }) {
  const rows = await q(`select o.id osm, k.id off, k.d from neighborhood_service_points o
    cross join lateral (select k.id, ST_Distance(k.location, o.location) d from neighborhood_service_points k
      where k."externalId" like $1 and k."serviceType" = $2 and ${pairWhere}
        and (ST_DWithin(k.location, o.location, $3) or (o.geometry is not null and ST_Covers(o.geometry, k.location::geometry)))
      order by 2, 1 limit 1) k
    where o."serviceType" = $2 and o."externalId" ~ '^(node|way|relation|area)/' and ${osmWhere}
      and ST_Covers((select g from pilot_buf), o.location::geometry)`, [officialLike, serviceType, m]);
  for (const r of rows) {
    const [a, b] = [r.osm, r.off].sort();
    await exec(`insert into poi_duplicate_candidates (id, "poiAId", "poiBId", "distanceMeters", "matchReason", status, "updatedAt")
      values (gen_random_uuid(), $1, $2, $3, $4, 'CONFIRMED', now())
      on conflict ("poiAId", "poiBId") do update set status = 'CONFIRMED', "matchReason" = excluded."matchReason", "updatedAt" = now()
      where poi_duplicate_candidates."reviewedAt" is null`,
    [a, b, r.d.toFixed(2), { method: SUPPLEMENT_VERSION, level: 'CERTAIN', rule: `official-register-${name}-<=${m}m`, serviceType }]);
    // Daha önce bu OSM kaydına bağlanmış tekrarlar da resmî kayda bağlanır (zincir oluşmaz).
    await exec(`update neighborhood_pois set "canonicalPoiId" = $2 where "canonicalPoiId" = $1`, [r.osm, r.off]);
    await exec(`update neighborhood_pois set "isCanonical" = false, "canonicalPoiId" = $2 where id = $1`, [r.osm, r.off]);
  }
  report.steps[`link_${name}`] = { linkedOsmRecords: rows.length };
}

const MUTABLE = ['neighborhood_pois', 'poi_duplicate_candidates', 'neighborhood_data_sources'];
async function fingerprints() {
  const out = {};
  for (const { t } of await q(`select table_name t from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1`)) {
    if (MUTABLE.includes(t)) continue;
    const r = await one(`select count(*) n, md5(coalesce(string_agg(md5(x::text), '' order by md5(x::text)), '')) h from "${t}" x`);
    out[t] = `${r.n}:${r.h}`;
  }
  return out;
}
const rawPoi = (ids) => one(`select md5(string_agg(md5(concat_ws('|', id, "sourceId", "externalId", category, name, address, latitude, longitude,
  "isActive", "lastVerifiedAt", "createdAt", "updatedAt", "neighborhoodId")), '' order by id)) h from neighborhood_pois where id = any($1::uuid[])`, [ids]);

async function main() {
  const stops = await gtfsStops();
  const fac = facilityRows();
  await client.connect();
  try {
    await client.query('begin isolation level repeatable read');
    await client.query('set local max_parallel_workers_per_gather = 0');
    const fp = await fingerprints();
    const ids = (await q('select id from neighborhood_pois')).map((r) => r.id);
    const raw = await rawPoi(ids);
    await q(`create temp table pilot_buf on commit drop as select ST_Buffer(ST_Union(b.geometry)::geography, ${BUFFER_M})::geometry g
      from neighborhood_boundaries b join neighborhoods n on n.id = b."neighborhoodId" join districts d on d.id = n."districtId"
      join cities c on c.id = d."cityId" where c.name = '${PILOT.city}' and d.name in (${PILOT.districts.map((d) => `'${d}'`).join(',')})`);
    const src = async (key, name, url, at) => (await one(`insert into neighborhood_data_sources
      (id, "sourceKey", name, provider, "sourceUrl", license, "lastFetchedAt", "isActive", "updatedAt")
      values (gen_random_uuid(), $1, $2, 'Konya Büyükşehir Belediyesi', $3, 'CC-BY-4.0', $4, true, now())
      on conflict ("sourceKey") do update set name = excluded.name returning id`, [key, name, url, at])).id;
    const at = '2026-12-19T01:36:00Z';
    const gtfs = await src('KONYA_KBB_GTFS', 'Konya toplu taşıma GTFS (2026-11)', PORTAL + 'toplu-tasima-gtfs-verileri', at);
    const reg = await src('KONYA_KBB_HIZMET_KAYITLARI', 'Konya BB açık veri: ASM, okul, pazar, ATM, KonyaKart bayi', 'https://acikveri.konya.bel.tr', at);
    const S = report.steps;
    S.stops = await insert(gtfs, stops, '2026-11-18T06:23:46Z');
    S.asm = await insert(reg, fac.asm, '2025-05-09T07:05:40Z');
    S.school = await insert(reg, fac.school, '2023-07-26T00:00:00Z');
    S.market = await insert(reg, fac.market, '2024-07-26T00:00:00Z');
    S.atm = await insert(reg, fac.atm, '2024-07-26T07:50:09Z', { type: 'banking', m: GAP_M.atm });
    S.grocery = await insert(reg, fac.grocery, '2024-07-22T11:42:00Z', { type: 'grocery', m: GAP_M.grocery });
    await q('analyze neighborhood_pois');
    await link('bus', { officialLike: 'gtfs/%', serviceType: 'bus_stop', m: MATCH_M.stop });
    await link('tram', { officialLike: 'gtfs/%', serviceType: 'rail_transit_stop', osmWhere: `o."rawCategory" = 'tram_stop'`, m: MATCH_M.stop });
    await link('asm', { officialLike: 'kbb/aile-sagligi-2024/%', serviceType: 'primary_care',
      osmWhere: `o."normalizedName" ~ 'aile sagli|saglik ocagi'`, m: MATCH_M.asm });
    // Okul: aynı kademe ya da kademesi adından anlaşılmayan OSM kaydı.
    const level = (a) => `substring(${a}."normalizedName" from 'ilkokul|ortaokul|lise|anaokul')`;
    await link('school', { officialLike: 'kbb/okullar/%', serviceType: 'school', m: MATCH_M.school,
      pairWhere: `(${level('o')} is null or ${level('o')} = ${level('k')})` });
    // Aynı adlı okul: yerleşke merkezi ile belediye noktası 50 m'den uzak olabilir.
    await link('school_name', { officialLike: 'kbb/okullar/%', serviceType: 'school', m: MATCH_M.schoolSameName,
      pairWhere: `k."normalizedName" = o."normalizedName"` });
    await link('market', { officialLike: 'kbb/pazar/%', serviceType: 'market', m: MATCH_M.market });
    if (args['simulate-failure']) throw new Error('simulate-failure: yazmalardan sonra bilinçli hata');

    const after = await fingerprints();
    const changed = Object.keys(fp).filter((t) => fp[t] !== after[t]);
    report.checks = {
      protectedTables: Object.keys(fp).length, protectedTablesChanged: changed,
      rawPoiFieldsUnchanged: raw.h === (await rawPoi(ids)).h,
      chains: (await one(`select count(*)::int n from neighborhood_pois p join neighborhood_pois c on c.id = p."canonicalPoiId" where not c."isCanonical"`)).n,
      totals: await one(`select count(*)::int pois, count(*) filter (where "isCanonical")::int canonical from neighborhood_pois`),
    };
    if (changed.length) report.problems.push(`Korunan tablo değişti: ${changed}`);
    if (!report.checks.rawPoiFieldsUnchanged) report.problems.push('Mevcut POI ham alanı değişti');
    if (report.checks.chains) report.problems.push('Kanonik zincir');
    report.committed = APPLY && !report.problems.length;
    await client.query(report.committed ? 'commit' : 'rollback');
  } catch (e) {
    await client.query('rollback').catch(() => {});
    report.problems.push(e.message);
    report.committed = false;
  }
  await client.end();
  report.finishedAt = new Date().toISOString();
  if (args.report) writeFileSync(args.report, JSON.stringify(report, null, 1));
  console.log(JSON.stringify({ committed: report.committed, problems: report.problems, steps: report.steps, checks: report.checks }, null, 1));
  process.exit(report.problems.length ? 1 : 0);
}
main();
