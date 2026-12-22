#!/usr/bin/env node
/**
 * Mahalle Endeksi — Aşama 1 eki: PARTIAL_DATA durumundaki pilot mahallelerin
 * eksiklik nedenleri ve kanıt tablosu (SALT OKUR; temp tablo + ROLLBACK).
 * Puan/eşik/algoritma DEĞİŞTİRMEZ.
 *   node --env-file=.env apps/api/prisma/mahalle-kismi-veri-a1.mjs
 * Girdi: neighborhood_analyses, neighborhood_sampling_inputs, neighborhood_service_points,
 *        yuvaveriler/processed/mahalle-endeksi-a1/boundaries/kbb-mahalle-istatistik-2024.csv
 * Çıktı: yuvaveriler/processed/mahalle-endeksi-a1/boundaries/partial-neighborhoods.csv
 *        yuvaveriler/reports/mahalle-endeksi-a1/partial-neighborhoods.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROOT = resolve(import.meta.dirname, '../../..');
const DIR = resolve(ROOT, 'yuvaveriler/processed/mahalle-endeksi-a1/boundaries');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const q = async (sql, p = []) => (await client.query(sql, p)).rows;

async function main() {
  const lines = readFileSync(resolve(DIR, 'kbb-mahalle-istatistik-2024.csv'), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split(','));
  const head = lines[0];
  const stats = lines.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  await client.connect();
  await q('begin transaction isolation level repeatable read');
  try {
    await q(`create temp table st as select * from jsonb_to_recordset($1::jsonb) x("ILCE" text, "MAHALLE" text, "KONUT" int, "ISYERI_SAYISI" int, "NUFUS" int, "YAPI" int)`,
      [JSON.stringify(stats.map((s) => ({ ILCE: s.ILCE, MAHALLE: s.MAHALLE, KONUT: +s.KONUT || null, ISYERI_SAYISI: +s.ISYERI_SAYISI || null, NUFUS: s.NUFUS === '' ? null : +s.NUFUS, YAPI: +s.YAPI || null })))]);
    await q(`alter table st add column dn text, add column mn text`);
    await q(`update st set dn = replace(poi_normalize_name("ILCE"), ' ', ''), mn = replace(poi_normalize_name("MAHALLE"), ' ', '')`);
    const rows = await q(`select n.id::text, n.name, d.name district, a.indicators->>'status' status,
        a.indicators->'missingServiceTypes' missing, s.basis, s."coreUrban" core, round(s."settlementAreaM2")::float8 settlement_m2,
        round(s."settlementRepresentation"::numeric, 3)::float8 representation, round(b."areaM2")::float8 area_m2,
        'RURAL_NEIGHBORHOOD' = any(b."qualityFlags") rural,
        (select count(*)::int from neighborhood_service_points p where p."serviceType" = 'grocery' and p."includeInIndex" and ST_Covers(b.geometry, p.location::geometry)) grocery_inside,
        (select round(min(ST_Distance(p.location, ST_PointOnSurface(b.geometry)::geography))::numeric)::float8 from neighborhood_service_points p
          where p."serviceType" = 'grocery' and p."includeInIndex" and ST_DWithin(p.location, ST_PointOnSurface(b.geometry)::geography, 20000)) grocery_nearest_m,
        st."KONUT" konut, st."ISYERI_SAYISI" isyeri, st."NUFUS" nufus_kbb, st."YAPI" yapi
      from neighborhoods n join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
      join neighborhood_boundaries b on b."neighborhoodId" = n.id
      left join neighborhood_analyses a on a."neighborhoodId" = n.id
      left join neighborhood_sampling_inputs s on s."neighborhoodId" = n.id
      left join st on st.dn = replace(poi_normalize_name(d.name), ' ', '') and st.mn = replace(poi_normalize_name(n.name), ' ', '')
      where c.name = 'Konya' and d.name in ('Karatay', 'Meram', 'Selçuklu') order by d.name, n.name`);
    const partial = rows.filter((r) => r.status !== 'COMPLETED');
    const reason = (r) => [!r.core && 'NOT_CORE_URBAN_GROCERY_UNVERIFIED', r.basis === 'AREA_FALLBACK' && 'SETTLEMENT_LAYER_INSUFFICIENT_AREA_FALLBACK',
      (r.missing ?? []).length === 0 && 'OTHER'].filter(Boolean);
    for (const r of rows) r.reasons = r.status === 'COMPLETED' ? [] : reason(r);
    const summary = {
      neighborhoods: rows.length, partial: partial.length, completed: rows.length - partial.length,
      kbbStatsMatched: rows.filter((r) => r.konut !== null).length,
      byReason: partial.reduce((o, r) => { for (const x of r.reasons) o[x] = (o[x] ?? 0) + 1; return o; }, {}),
      partialMissing: partial.reduce((o, r) => { for (const x of r.missing ?? []) o[x] = (o[x] ?? 0) + 1; return o; }, {}),
      partialWithGroceryInside: partial.filter((r) => r.grocery_inside > 0).length,
      partialWithKbbIsyeri: partial.filter((r) => r.isyeri > 0).length,
      partialWithKbbKonut: partial.filter((r) => r.konut > 0).length,
      areaFallbackWithKbbKonut: partial.filter((r) => r.basis === 'AREA_FALLBACK' && r.konut > 0).length,
      partialRural: partial.filter((r) => r.rural).length,
      partialKonutMedian: med(partial.map((r) => r.konut)), completedKonutMedian: med(rows.filter((r) => r.status === 'COMPLETED').map((r) => r.konut)),
      partialIsyeriMedian: med(partial.map((r) => r.isyeri)), completedIsyeriMedian: med(rows.filter((r) => r.status === 'COMPLETED').map((r) => r.isyeri)),
    };
    const cols = ['id', 'district', 'name', 'status', 'reasons', 'basis', 'core', 'rural', 'area_m2', 'settlement_m2', 'representation', 'grocery_inside', 'grocery_nearest_m', 'konut', 'isyeri', 'yapi', 'nufus_kbb'];
    writeFileSync(resolve(DIR, 'partial-neighborhoods.csv'), '\uFEFF' + [cols.join(','), ...rows.map((r) => cols.map((c) =>
      Array.isArray(r[c]) ? `"${r[c].join(' ')}"` : r[c] == null ? '' : /,/.test(String(r[c])) ? `"${r[c]}"` : r[c]).join(','))].join('\n') + '\n');
    writeFileSync(resolve(ROOT, 'yuvaveriler/reports/mahalle-endeksi-a1/partial-neighborhoods.json'), JSON.stringify({ summary, rows }, null, 1));
    console.log(JSON.stringify(summary, null, 1));
  } finally {
    await q('rollback');
    await client.end();
  }
}
function med(a) { const v = a.filter((x) => x != null).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; }
main().catch((e) => { console.error(e); process.exit(1); });
