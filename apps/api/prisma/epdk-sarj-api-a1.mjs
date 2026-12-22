#!/usr/bin/env node
/**
 * Mahalle Endeksi — Aşama 1 eki: EPDK Şarj İstasyonları REST servisi (apigateway.epdk.gov.tr/sarjIstasyonlari)
 * ham yanıtının Konya analizi. SALT OKUR: kalıcı tablolara yalnız SELECT; geçici tablolar + ROLLBACK.
 *
 *   node --env-file=.env apps/api/prisma/epdk-sarj-api-a1.mjs
 *
 * Girdi : yuvaveriler/raw/epdk_api/sarj-istasyonlari-tum-2026-12-21.json (GET, gövde "{}", tüm Türkiye)
 *         yuvaveriler/raw/konya_acikveri/mahalleler-2024.geojson (KBB mahalle sınırları, CC BY 4.0)
 *         yuvaveriler/processed/mahalle-endeksi-a1/final/{epdk-charging-stations-2025.json,charging.geojson}
 * Çıktı : yuvaveriler/processed/mahalle-endeksi-a1/epdk-api/{konya-sarj-istasyonlari.geojson,konya-sarj-soketleri.csv}
 *         yuvaveriler/reports/mahalle-endeksi-a1/epdk-api-konya.json
 * Koordinat üretilmez/düzeltilmez; yalnız EPDK'nın verdiği enlem/boylam denetlenir.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROOT = resolve(import.meta.dirname, '../../..');
const Y = resolve(ROOT, 'yuvaveriler');
const RAW = resolve(Y, 'raw/epdk_api/sarj-istasyonlari-tum-2026-12-21.json');
const OUT = resolve(Y, 'processed/mahalle-endeksi-a1/epdk-api');
const REP = resolve(Y, 'reports/mahalle-endeksi-a1/epdk-api-konya.json');
const VERSION = 'epdk-sarj-api-a1-v1';
const PILOT = ['Karatay', 'Meram', 'Selçuklu'];
const OSM_MATCH_M = 50; // OSM ↔ EPDK aday eşleşme yarıçapı (mahalle-endeksi-a1-prepare.mjs chargePointOfStationM ile aynı)
const DUP_M = 10; // farklı istasyon no'lu ama ≤10 m kayıtlar "aynı yer" adayı

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const q = async (sql, p = []) => (await client.query(sql, p)).rows;
const up = (s) => (s ?? '').toLocaleUpperCase('tr').replace(/\s+/g, ' ').trim();
const fold = (s) => (s ?? '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
const decimals = (x) => { const s = String(x); return s.includes('.') ? s.split('.')[1].length : 0; };

function parseAddress(a) {
  // "… Mahallesi … No:369 Selçuklu / KONYA" → il, ilçe, mahalle (metinden; doğrulanmamış)
  const m = /^(.*?)\s*\/\s*([^/]+?)\s*$/.exec(a ?? '');
  const il = m ? up(m[2]) : null;
  const left = m ? m[1] : a ?? '';
  const ilce = (/([A-Za-zÇĞİÖŞÜçğıöşü.]+)\s*$/.exec(left) ?? [])[1] ?? null;
  const mah = (/^\s*(.+?)\s+(Mahallesi|Mah\.?|MAHALLESİ|MAH\.?)(\s|$)/i.exec(left) ?? [])[1] ?? null;
  return { il, ilce, mahalle: mah };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const raw = JSON.parse(readFileSync(RAW, 'utf8'));
  const rows = raw.data;
  const out = { version: VERSION, generatedAt: new Date().toISOString(), dbWrites: 'none (temp tables + ROLLBACK)',
    source: { url: 'https://apigateway.epdk.gov.tr/sarjIstasyonlari/', method: 'GET', body: '{}', file: 'raw/epdk_api/sarj-istasyonlari-tum-2026-12-21.json',
      numRows: raw.numRows, columnNames: raw.columnNames } };

  // --- Türkiye geneli alan envanteri
  const socketsAll = rows.flatMap((r) => r.soketler ?? []);
  out.national = {
    stations: rows.length, uniqueStationNo: new Set(rows.map((r) => r.sarjIstasyonuNo)).size,
    sockets: socketsAll.length, uniqueSocketNo: new Set(socketsAll.map((s) => s.soketNo)).size,
    hizmetSekli: count(rows.map((r) => r.hizmetSekli)), yesil: count(rows.map((r) => r.yesilSarjIstasyonuMu)),
    soketTuru: count(socketsAll.map((s) => s.soketTuru)), soketTipi: count(socketsAll.map((s) => s.soketTipi)),
    soketTipiTuruUyumsuz: socketsAll.filter((s) => !s.soketTuru.startsWith(s.soketTipi)).map((s) => ({ soketNo: s.soketNo, tipi: s.soketTipi, turu: s.soketTuru })),
    stationsWithoutSockets: rows.filter((r) => !(r.soketler ?? []).length).length,
    coordNull: rows.filter((r) => r.enlem == null || r.boylam == null).length,
    coordOutsideTurkeyBbox: rows.filter((r) => !(r.enlem >= 35.8 && r.enlem <= 42.2 && r.boylam >= 25.6 && r.boylam <= 44.9)).length,
    coordDecimals: count(rows.map((r) => Math.min(decimals(r.enlem), decimals(r.boylam)))),
    socketPowerNonNumeric: socketsAll.filter((s) => !/^\d+(\.\d+)?$/.test(String(s.soketGucu))).length,
  };

  await client.connect();
  await q('begin transaction isolation level repeatable read');
  try {
    // EPDK kayıtları
    await q(`create temp table e (no text primary key, ad text, hizmet text, yesil text, isletmeci text, ag text, lisans text, marka text,
      dagitim text, adres text, il text, ilce text, mahalle text, lat float8, lon float8, nsoket int, ndc int, nac int, maxkw float8, g geometry)`);
    for (let i = 0; i < rows.length; i += 2000) {
      const chunk = rows.slice(i, i + 2000).map((r) => { const a = parseAddress(r.adres); const s = r.soketler ?? [];
        return { no: r.sarjIstasyonuNo, ad: r.sarjIstasyonuAdi, hizmet: r.hizmetSekli, yesil: r.yesilSarjIstasyonuMu, isletmeci: r.sarjIstasyonuIsletmecisi,
          ag: r.sarjAgiIsletmecisiUnvan, lisans: r.sarjAgiIsletmecisiLisansNo, marka: r.marka, dagitim: r.olumluGorusVerenDagitimSirketiLisansUnvani,
          adres: r.adres, il: a.il, ilce: a.ilce, mahalle: a.mahalle, lat: r.enlem, lon: r.boylam, nsoket: s.length,
          ndc: s.filter((x) => x.soketTipi === 'DC').length, nac: s.filter((x) => x.soketTipi === 'AC').length,
          maxkw: s.length ? Math.max(...s.map((x) => +x.soketGucu || 0)) : null }; });
      await q(`insert into e select *, ST_SetSRID(ST_MakePoint(lon, lat), 4326) from jsonb_to_recordset($1::jsonb) x(no text, ad text, hizmet text, yesil text,
        isletmeci text, ag text, lisans text, marka text, dagitim text, adres text, il text, ilce text, mahalle text, lat float8, lon float8, nsoket int, ndc int, nac int, maxkw float8)`,
        [JSON.stringify(chunk)]);
    }
    await q(`create index on e using gist (g)`);
    // KBB 2024 mahalle sınırları (Konya'nın tamamı) + ilçe (ADM2 en büyük örtüşme; kaba)
    const fc = JSON.parse(readFileSync(resolve(Y, 'raw/konya_acikveri/mahalleler-2024.geojson'), 'utf8'));
    await q(`create temp table kbb (fid int, adi text, g geometry)`);
    for (let i = 0; i < fc.features.length; i += 150) {
      const ch = fc.features.slice(i, i + 150).map((f, j) => ({ fid: i + j, adi: f.properties.ADI_NUMARA, g: JSON.stringify(f.geometry) }));
      await q(`insert into kbb select r.fid, r.adi, ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_Force2D(ST_GeomFromGeoJSON(r.g)), 4326)), 3))
        from jsonb_to_recordset($1::jsonb) r(fid int, adi text, g text)`, [JSON.stringify(ch)]);
    }
    await q(`create index on kbb using gist (g)`);
    await q(`create temp table konya as select ST_Union(g) g from kbb`);
    await q(`create temp table adm1 as select geom g from admin_boundaries where level = 'ADM1' and "isoCode" = 'TR-42'`);
    await q(`create temp table pilot as select b."neighborhoodId" id, n.name, d.name district, b.geometry g from neighborhood_boundaries b
      join neighborhoods n on n.id = b."neighborhoodId" join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
      where c.name = 'Konya' and d.name = any($1)`, [PILOT]);
    await q(`create index on pilot using gist (g)`);
    await q(`analyze e; analyze kbb; analyze pilot`);

    // Konya: koordinat (KBB mahalle birleşimi) ↔ adres il alanı çapraz tablosu
    const kx = await q(`select e.no, (e.il = 'KONYA') addr_konya, ST_Covers(k.g, e.g) coord_konya_kbb, ST_Covers(a.g, e.g) coord_konya_adm1
      from e, konya k, adm1 a where e.il = 'KONYA' or ST_DWithin(a.g, e.g, 0.05)`);
    out.konyaCrosstab = count(kx.map((r) => `adres:${r.addr_konya ? 'KONYA' : 'başka'} | koordinat(KBB):${r.coord_konya_kbb ? 'Konya' : 'dışı'} | koordinat(ADM1):${r.coord_konya_adm1 ? 'Konya' : 'dışı'}`));
    await q(`create temp table k as select e.*, ST_Covers(ko.g, e.g) in_kbb from e, konya ko, adm1 a
      where e.il = 'KONYA' or ST_Covers(ko.g, e.g) or ST_Covers(a.g, e.g)`);
    await q(`create index on k using gist (g)`);
    // Konya'daki her istasyona: KBB mahalle, ilçe (ADM2), pilot mahalle
    const ks = await q(`select k.no, k.ad, k.hizmet, k.yesil, k.isletmeci, k.ag, k.lisans, k.marka, k.dagitim, k.adres, k.il addr_il, k.ilce addr_ilce, k.mahalle addr_mahalle,
        k.lat, k.lon, k.nsoket, k.ndc, k.nac, k.maxkw, k.in_kbb,
        (select adi from kbb where ST_Covers(kbb.g, k.g) order by ST_Area(kbb.g) limit 1) kbb_mahalle,
        (select coalesce(d.name, a.name) from admin_boundaries a left join districts d on d.id = a."districtId"
          where a.level = 'ADM2' and ST_Covers(a.geom, k.g) limit 1) adm2,
        (select jsonb_build_object('id', p.id, 'name', p.name, 'district', p.district) from pilot p where ST_Covers(p.g, k.g) order by ST_Area(p.g) limit 1) pilot,
        (select count(*)::int from k k2 where k2.no <> k.no and ST_DWithin(k2.g::geography, k.g::geography, ${DUP_M})) near_dups,
        (select count(*)::int from k k2 where k2.no <> k.no and k2.lat = k.lat and k2.lon = k.lon) same_point
      from k order by k.no`);
    // Adres mahallesi ↔ koordinat mahallesi (KBB 2024) — yalnız Konya adresli + KBB içinde
    const nf = (s) => fold(s).replace(/\s+/g, '').replace(/mahallesi$|mah$/, '');
    for (const r of ks) {
      r.addrVsCoordMahalle = !r.addr_mahalle || !r.kbb_mahalle ? null : nf(r.addr_mahalle) === nf(r.kbb_mahalle.replace(/\s*\(.*\)$/, '')) ? 'SAME' : 'DIFFERENT';
      r.access = r.hizmet === 'HALKA_ACIK' ? 'public' : r.hizmet === 'OZEL' ? 'private' : 'unknown';
      r.flags = [r.addr_il !== 'KONYA' && 'ADDRESS_PROVINCE_NOT_KONYA', !r.in_kbb && 'COORD_OUTSIDE_KONYA_KBB', r.addrVsCoordMahalle === 'DIFFERENT' && 'ADDRESS_MAHALLE_DIFFERS_FROM_COORD',
        r.same_point > 0 && 'SAME_POINT_AS_OTHER_STATION', r.near_dups > 0 && `OTHER_STATION_WITHIN_${DUP_M}M`,
        Math.min(decimals(r.lat), decimals(r.lon)) <= 3 && 'LOW_COORD_PRECISION_LE_3_DECIMALS'].filter(Boolean);
    }
    const konya = ks.filter((r) => r.in_kbb); // analiz kümesi: koordinatı KBB Konya sınırı içinde
    const kAddr = ks.filter((r) => r.addr_il === 'KONYA');
    const socketsK = rows.filter((r) => konya.some((x) => x.no === r.sarjIstasyonuNo)).flatMap((r) => (r.soketler ?? []).map((s) => ({ station: r.sarjIstasyonuNo, ...s })));
    out.konya = {
      definition: 'Koordinatı KBB 2024 mahalle sınırları birleşimi içinde kalan istasyonlar',
      stations: konya.length, addressKonya: kAddr.length,
      addressKonyaCoordOutside: kAddr.filter((r) => !r.in_kbb).map(pick), coordKonyaAddressOther: konya.filter((r) => r.addr_il !== 'KONYA').map(pick),
      public: konya.filter((r) => r.access === 'public').length, private: konya.filter((r) => r.access === 'private').length,
      green: count(konya.map((r) => r.yesil)),
      sockets: socketsK.length, socketsPublic: socketsK.filter((s) => konya.find((x) => x.no === s.station).access === 'public').length,
      soketTuru: count(socketsK.map((s) => s.soketTuru)), soketGucu: count(socketsK.map((s) => s.soketGucu)),
      byDistrict: count(konya.map((r) => r.adm2 ?? '?')), byDistrictAddress: count(konya.map((r) => r.addr_ilce ?? '?')),
      operators: count(konya.map((r) => r.ag)), brands: count(konya.map((r) => r.marka)),
      pilot: konya.filter((r) => r.pilot).length, pilotPublic: konya.filter((r) => r.pilot && r.access === 'public').length,
      pilotNeighborhoodsWithStation: new Set(konya.filter((r) => r.pilot).map((r) => r.pilot.id)).size,
      pilotNeighborhoodsWithPublicStation: new Set(konya.filter((r) => r.pilot && r.access === 'public').map((r) => r.pilot.id)).size,
      addrVsCoordMahalle: count(konya.map((r) => r.addrVsCoordMahalle ?? 'NOT_COMPARABLE')),
      flags: count(konya.flatMap((r) => r.flags)),
      samePointGroups: Object.values(konya.filter((r) => r.same_point > 0).reduce((o, r) => { (o[`${r.lat},${r.lon}`] ??= []).push(r.no); return o; }, {})),
    };

    // --- 341 kayıtlı EPDK (KBB portalı, 2025, koordinatsız) ile karşılaştırma
    const old = JSON.parse(readFileSync(resolve(Y, 'processed/mahalle-endeksi-a1/final/epdk-charging-stations-2025.json'), 'utf8')).stations;
    const apiById = new Map(rows.map((r) => [r.sarjIstasyonuNo, r]));
    const kById = new Map(ks.map((r) => [r.no, r]));
    const inApi = old.filter((o) => apiById.has(o.sourceId));
    out.vsKbbEpdk2025 = {
      oldStations: old.length, foundInApiById: inApi.length, notInApi: old.filter((o) => !apiById.has(o.sourceId)).map((o) => ({ id: o.sourceId, name: o.name, address: o.address })),
      newInApiKonya: konya.filter((r) => !old.some((o) => o.sourceId === r.no)).length,
      nameChanged: inApi.filter((o) => fold(o.name) !== fold(apiById.get(o.sourceId).sarjIstasyonuAdi)).length,
      addressChanged: inApi.filter((o) => fold(o.address) !== fold(apiById.get(o.sourceId).adres)).length,
      accessChanged: inApi.filter((o) => o.serviceType !== apiById.get(o.sourceId).hizmetSekli).map((o) => ({ id: o.sourceId, old: o.serviceType, api: apiById.get(o.sourceId).hizmetSekli })),
      socketCountChanged: inApi.filter((o) => o.sockets.length !== (apiById.get(o.sourceId).soketler ?? []).length).length,
      // eski adres tabanlı pilot eşleşmesi ↔ API koordinatının düştüğü pilot mahalle
      pilotAddressVsCoord: count(inApi.map((o) => { const a = kById.get(o.sourceId);
        const coordPilot = a?.pilot?.id ?? null; const addr = o.pilotNeighborhoodId ?? null;
        if (!addr && !coordPilot) return 'BOTH_NON_PILOT'; if (addr === coordPilot) return 'SAME_PILOT_NEIGHBORHOOD';
        if (!addr) return 'ADDRESS_UNMATCHED_COORD_PILOT'; if (!coordPilot) return 'ADDRESS_PILOT_COORD_NON_PILOT'; return 'DIFFERENT_PILOT_NEIGHBORHOOD'; })),
      oldPilotMatch: count(old.map((o) => o.pilotMatch)),
    };

    // --- OSM (17 istasyon + 7 şarj noktası) ile karşılaştırma
    const osm = JSON.parse(readFileSync(resolve(Y, 'processed/mahalle-endeksi-a1/final/charging.geojson'), 'utf8')).features
      .map((f) => f.properties).filter((p) => p.sourceKey === 'OSM_OVERPASS_KONYA_A1');
    await q(`create temp table o as select * from jsonb_to_recordset($1::jsonb) x(id text, name text, brand text, operator text, category text, lon float8, lat float8)`,
      [JSON.stringify(osm.map((p) => ({ id: p.sourceId, name: p.name, brand: p.brand, operator: p.operator, category: p.category, lon: p.lon, lat: p.lat })))]);
    const om = await q(`select o.*, (select jsonb_agg(jsonb_build_object('no', k.no, 'ad', k.ad, 'marka', k.marka,
        'm', round(ST_Distance(k.g::geography, ST_SetSRID(ST_MakePoint(o.lon, o.lat), 4326)::geography)::numeric, 1)) order by k.g <-> ST_SetSRID(ST_MakePoint(o.lon, o.lat), 4326))
        from k where ST_DWithin(k.g::geography, ST_SetSRID(ST_MakePoint(o.lon, o.lat), 4326)::geography, ${OSM_MATCH_M})) cands,
        (select round(min(ST_Distance(k.g::geography, ST_SetSRID(ST_MakePoint(o.lon, o.lat), 4326)::geography))::numeric)::float8 from k) nearest_m
      from o order by o.category, o.id`);
    const tok = (s) => new Set(fold(s).split(' ').filter((t) => t.length > 2));
    for (const r of om) {
      const c = r.cands ?? [];
      const nameHit = c.filter((x) => [...tok(`${r.name} ${r.brand} ${r.operator}`)].some((t) => tok(`${x.ad} ${x.marka}`).has(t)));
      r.result = !c.length ? 'NO_EPDK_WITHIN_50M' : c.length === 1 && nameHit.length === 1 ? 'MATCH_DISTANCE_AND_NAME'
        : nameHit.length === 1 ? 'MATCH_NAME_AMONG_MULTIPLE' : c.length === 1 ? 'DISTANCE_ONLY_UNCONFIRMED' : 'AMBIGUOUS_MULTIPLE';
    }
    out.vsOsm = { osmRecords: om.length, byCategory: count(om.map((r) => r.category)), result: count(om.map((r) => `${r.category}:${r.result}`)), rows: om };

    // --- Çıktılar
    const feats = konya.map((r) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: {
      sourceKey: 'EPDK_API_SARJ_ISTASYONLARI', sourceId: r.no, name: r.ad, access: r.access, hizmetSekli: r.hizmet, yesilSarj: r.yesil,
      networkOperator: personLike(r.ag) ? null : r.ag, networkLicenseNo: r.lisans, stationOperator: personLike(r.isletmeci) ? null : r.isletmeci, brand: r.marka, distributionCompany: r.dagitim,
      address: r.adres, addressDistrict: r.addr_ilce, addressMahalle: r.addr_mahalle, kbbMahalle: r.kbb_mahalle, district: r.adm2,
      pilotNeighborhoodId: r.pilot?.id ?? null, pilotNeighborhood: r.pilot?.name ?? null, pilotDistrict: r.pilot?.district ?? null,
      socketCount: r.nsoket, dcSocketCount: r.ndc, acSocketCount: r.nac, maxSocketKw: r.maxkw,
      qualityFlags: [...r.flags, ...(personLike(r.isletmeci) || personLike(r.ag) ? ['OPERATOR_POSSIBLY_NATURAL_PERSON_REDACTED'] : [])],
      coordinateSource: 'EPDK API enlem/boylam (değiştirilmedi)', inKbb2024Previous: old.some((o) => o.sourceId === r.no) } }));
    writeFileSync(resolve(OUT, 'konya-sarj-istasyonlari.geojson'), JSON.stringify({ type: 'FeatureCollection', version: VERSION,
      source: 'EPDK Şarj İstasyonları web servisi, 2026-12-21', features: feats }));
    writeFileSync(resolve(OUT, 'konya-sarj-soketleri.csv'), '\uFEFFstationNo,socketNo,socketCurrent,socketType,socketKw\n' +
      socketsK.map((s) => [s.station, s.soketNo, s.soketTipi, s.soketTuru, s.soketGucu].join(',')).join('\n') + '\n');
    out.konya.operatorPossiblyNaturalPerson = konya.filter((r) => personLike(r.isletmeci) || personLike(r.ag)).length;
    out.sample = rows.find((r) => r.sarjIstasyonuNo === konya.find((x) => x.pilot && x.access === 'public')?.no);
  } finally {
    await q('rollback');
    await client.end();
  }
  writeFileSync(REP, JSON.stringify(out, null, 1));
  const { rows: _r, ...vsOsm } = out.vsOsm;
  console.log(JSON.stringify({ national: { ...out.national, soketTipiTuruUyumsuz: out.national.soketTipiTuruUyumsuz.length }, konyaCrosstab: out.konyaCrosstab,
    konya: { ...out.konya, operators: Object.keys(out.konya.operators).length, brands: undefined }, vsKbbEpdk2025: { ...out.vsKbbEpdk2025, notInApi: out.vsKbbEpdk2025.notInApi.length }, vsOsm }, null, 1));
}
// Gerçek kişi olabilecek işletmeci adları (KVKK): işlenmiş çıktıda boşaltılır; ham dosyada kalır.
const ORG = /ŞİRKET|A\.Ş|LTD|LİMİTED|ANONİM|KOOPERATİF|BELEDİYE|ÜNİVERSİTE|BAŞKANLIĞI|MÜDÜRLÜĞÜ|YÖNETİM|YÖNETİCİLİĞİ|SİTESİ|DERNEĞİ|VAKFI|HOLDİNG|SAN\.|TİC\./i;
function personLike(s) { return !!s && !ORG.test(s); }
function count(a) { return a.reduce((o, x) => ((o[x] = (o[x] ?? 0) + 1), o), {}); }
function pick(r) { return { no: r.no, ad: r.ad, adres: r.adres, lat: r.lat, lon: r.lon, kbb_mahalle: r.kbb_mahalle }; }
main().catch((e) => { console.error(e); process.exit(1); });
