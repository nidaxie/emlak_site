#!/usr/bin/env node
// FAZ 5.1 / Paket 1: Bağımsız referans koordinatı adayı (Wikidata P625).
// Yalnız etiketi/takma adı kurum adıyla normalize edilerek birebir eşleşen,
// ülkesi Türkiye (P17=Q43) olan ve P625 taşıyan öğeler kabul edilir.
// Geoapify veya başka bir geocoder çıktısı kullanılmaz. Doğruluk: landmark
// merkez noktası (bina girişi değil); referenceAccuracy ≈ 150 m.
// Kullanım: node research/faz-5.1/scripts/wikidata-references.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(base, 'dataset', 'addresses.json');
const rows = JSON.parse(readFileSync(file, 'utf8'));
const UA = { 'User-Agent': 'yuva-research/0.1 (academic project)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const key = (s) => String(s ?? '').toLocaleLowerCase('tr-TR').normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

async function api(params) {
  const url = new URL('https://www.wikidata.org/w/api.php');
  for (const [k, v] of Object.entries({ format: 'json', ...params })) url.searchParams.set(k, v);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) || 30;
      await sleep(Math.min(wait, 120) * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`wikidata ${res.status}`);
    return res.json();
  }
  throw new Error('wikidata 429 (gave up)');
}

const out = [];
for (const row of rows) {
  if (!row.buildingName || row.referenceLatitude != null) continue;
  await sleep(2000);
  const search = await api({ action: 'wbsearchentities', search: row.buildingName, language: 'tr', uselang: 'tr', limit: '5', type: 'item' });
  const want = key(row.buildingName);
  const hits = (search.search ?? []).filter((h) => key(h.label) === want || (h.aliases ?? []).some((a) => key(a) === want) || key(h.match?.text) === want);
  if (hits.length !== 1) { out.push({ testId: row.testId, status: hits.length ? 'AMBIGUOUS' : 'NO_EXACT_MATCH' }); continue; }
  await sleep(2000);
  const ent = (await api({ action: 'wbgetentities', ids: hits[0].id, props: 'claims' })).entities[hits[0].id];
  const country = ent.claims?.P17?.map((c) => c.mainsnak?.datavalue?.value?.id) ?? [];
  const coords = ent.claims?.P625?.map((c) => c.mainsnak?.datavalue?.value).filter(Boolean) ?? [];
  if (!country.includes('Q43')) { out.push({ testId: row.testId, qid: hits[0].id, status: 'NOT_TR' }); continue; }
  if (coords.length !== 1) { out.push({ testId: row.testId, qid: hits[0].id, status: coords.length ? 'MULTI_COORD' : 'NO_COORD' }); continue; }
  out.push({ testId: row.testId, qid: hits[0].id, status: 'OK', lat: coords[0].latitude, lon: coords[0].longitude });
}

const ok = out.filter((o) => o.status === 'OK');
console.log(JSON.stringify(out.reduce((m, o) => ((m[o.status] = (m[o.status] ?? 0) + 1), m), {})));
if (process.argv.includes('--write')) {
  for (const o of ok) {
    const row = rows.find((r) => r.testId === o.testId);
    row.referenceLatitude = Number(o.lat.toFixed(6));
    row.referenceLongitude = Number(o.lon.toFixed(6));
    row.referenceSource = `WIKIDATA_P625:${o.qid}`;
    row.referenceAccuracy = 150;
  }
  writeFileSync(file, JSON.stringify(rows, null, 2) + '\n');
  writeFileSync(join(base, 'dataset', 'wikidata-references.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(`written ${ok.length}`);
}
