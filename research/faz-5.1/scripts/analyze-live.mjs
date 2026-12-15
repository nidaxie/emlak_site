#!/usr/bin/env node
// Paket 1: re-analyses a saved --live run without new API calls, using the
// Turkey field mapping observed in that run:
//   state = region (Bölge), county = province (il), city = district (ilçe) or
//   province, suburb = neighbourhood (mahalle). A field that is simply absent
//   is MISSING, not a mismatch.
// Usage: node research/faz-5.1/scripts/analyze-live.mjs <run-folder>
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { norm, haversineM } from './geoapify-faz51.mjs';

const dir = resolve(process.argv[2]);
const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const dataset = JSON.parse(readFileSync(resolve(dir, '..', '..', 'dataset', 'addresses.json'), 'utf8'));
const byId = Object.fromEntries(dataset.map((r) => [r.testId, r]));
const same = (a, b) => !!a && !!b && norm(a) === norm(b);
const normNo = (v) => String(v ?? '').toLocaleUpperCase('tr-TR').replace(/\s+/g, '').replace(/^NO[:.]?/, '');

export function adminTr(rec, r) {
  const province = [r.county, r.city, r.state].some((v) => same(v, rec.province)) ? 'MATCH' : r.county ? 'MISMATCH' : 'MISSING';
  const districtFields = [r.city, r.district, r.municipality, r.county, r.suburb];
  let district;
  if (districtFields.some((v) => same(v, rec.district))) district = 'MATCH';
  else if (rec.district && norm(r.address_line2 ?? '').split(' ').join(' ').includes(norm(rec.district))) district = 'MATCH_TEXT';
  else if (!r.city || same(r.city, rec.province)) district = 'MISSING';
  else district = 'MISMATCH';
  const hoodFields = [r.suburb, r.quarter, r.neighbourhood, r.village];
  const neighborhood = !rec.neighborhood ? 'N/A' : hoodFields.some((v) => same(v, rec.neighborhood)) ? 'MATCH' : hoodFields.some(Boolean) ? 'MISMATCH' : 'MISSING';
  return { province, district, neighborhood };
}

function category(rec, side) {
  const top = side?.top;
  if (!top) return { cat: 'NO_RESULT' };
  if (top.country_code !== 'tr') return { cat: 'WRONG_ADMIN', why: 'country' };
  const admin = adminTr(rec, top);
  const dist = rec.referenceLatitude != null ? haversineM(rec.referenceLatitude, rec.referenceLongitude, top.lat, top.lon) : null;
  if (admin.province === 'MISMATCH' || admin.district === 'MISMATCH') return { cat: 'WRONG_ADMIN', admin, dist };
  const second = side.second;
  const ambiguous = second && top.rank && second.rank && Math.abs((top.rank.confidence ?? 0) - (second.rank.confidence ?? 0)) < 0.1 && haversineM(top.lat, top.lon, second.lat, second.lon) > 300;
  const t = top.result_type;
  let cat;
  if (rec.buildingNumber && top.housenumber) cat = normNo(top.housenumber) === normNo(rec.buildingNumber) ? 'BUILDING_NUMBER_MATCH' : 'WRONG_BUILDING_NUMBER';
  else if (t === 'building' || t === 'amenity') cat = 'POI_OR_BUILDING_CANDIDATE';
  else if (t === 'street') cat = 'STREET';
  else if (['suburb', 'district', 'postcode', 'village'].includes(t)) cat = 'NEIGHBORHOOD';
  else if (['city', 'county'].includes(t)) cat = 'DISTRICT_OR_CITY';
  else cat = 'OTHER';
  return { cat, ambiguous: !!ambiguous, admin, dist, confidence: top.rank?.confidence ?? null, buildingConf: top.rank?.confidence_building_level ?? null };
}

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]) : null; };
const stats = (xs) => ({ n: xs.length, mean: xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null, median: pct(xs, 50), p95: pct(xs, 95), max: xs.length ? Math.round(Math.max(...xs)) : null, within15: xs.filter((d) => d <= 15).length, within50: xs.filter((d) => d <= 50).length, within150: xs.filter((d) => d <= 150).length, within300: xs.filter((d) => d <= 300).length });
const count = (xs) => xs.reduce((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {});

const fwd = read('forward.json');
const out = { forward: {}, adminTr: {}, reverse: {}, autocomplete: {}, negative: {} };
for (const mode of ['structured', 'text']) {
  const rows = fwd.map((f) => ({ f, rec: byId[f.testId], c: category(byId[f.testId], f[mode]) }));
  out.forward[mode] = {
    categories: count(rows.map((r) => r.c.cat)),
    ambiguous: rows.filter((r) => r.c.ambiguous).length,
    expectedBuilding: { total: rows.filter((r) => r.rec.buildingNumber).length, numberMatch: rows.filter((r) => r.rec.buildingNumber && r.c.cat === 'BUILDING_NUMBER_MATCH').length, wrongNumber: rows.filter((r) => r.rec.buildingNumber && r.c.cat === 'WRONG_BUILDING_NUMBER').length },
    distanceWithReference: stats(rows.filter((r) => r.c.dist != null).map((r) => r.c.dist)),
    distanceBuildingNumberMatchWithRef: stats(rows.filter((r) => r.c.dist != null && r.c.cat === 'BUILDING_NUMBER_MATCH').map((r) => r.c.dist)),
    latencyMs: stats(fwd.map((x) => x[mode]?.ms).filter((x) => x != null)),
    district: count(rows.filter((r) => r.c.admin).map((r) => r.c.admin.district)),
    neighborhood: count(rows.filter((r) => r.c.admin).map((r) => r.c.admin.neighborhood)),
    province: count(rows.filter((r) => r.c.admin).map((r) => r.c.admin.province)),
    perAddress: rows.map((r) => ({ testId: r.f.testId, cat: r.c.cat, ambiguous: r.c.ambiguous, dist: r.c.dist == null ? null : Math.round(r.c.dist), admin: r.c.admin })),
  };
}
const rank = { BUILDING_NUMBER_MATCH: 6, POI_OR_BUILDING_CANDIDATE: 5, STREET: 4, NEIGHBORHOOD: 3, DISTRICT_OR_CITY: 2, OTHER: 1, WRONG_BUILDING_NUMBER: 0, WRONG_ADMIN: 0, NO_RESULT: 0 };
const s = out.forward.structured.perAddress, t = out.forward.text.perAddress;
out.forward.structuredVsText = count(s.map((x, i) => (rank[x.cat] > rank[t[i].cat] ? 'structured_better' : rank[x.cat] < rank[t[i].cat] ? 'text_better' : 'same_level')));

const fieldUse = {};
for (const f of fwd) for (const side of [f.structured?.top, f.text?.top]) if (side) for (const k of ['state', 'county', 'city', 'district', 'suburb', 'quarter', 'neighbourhood', 'village', 'municipality', 'hamlet']) if (side[k]) fieldUse[k] = (fieldUse[k] ?? 0) + 1;
out.adminTr.fieldPresenceInTopResults = fieldUse;

const rev = read('reverse.json');
out.reverse = { total: rev.length, statuses: count(rev.map((r) => String(r.status))), countryCodes: count(rev.map((r) => r.top?.country_code ?? 'none')), resultTypes: count(rev.map((r) => r.top?.result_type ?? 'none')), latencyMs: stats(rev.map((r) => r.ms).filter((x) => x != null)), distanceToQueryM: stats(rev.map((r) => r.distanceToQueryM).filter((x) => x != null)), agreement: count(rev.map((r) => JSON.stringify(r.agreement ?? null))), suburbPresent: rev.filter((r) => r.top?.suburb).length, cityPresent: rev.filter((r) => r.top?.city).length, villagePresent: rev.filter((r) => r.top?.village).length };
const ac = read('autocomplete.json');
out.autocomplete = { total: ac.length, A: { containsExpected: ac.filter((a) => a.strategyA?.containsExpected).length, allInScope: ac.filter((a) => a.strategyA && a.strategyA.count > 0 && a.strategyA.inScopeCount === a.strategyA.count).length, latency: stats(ac.map((a) => a.strategyA?.ms).filter((x) => x != null)) }, B: { containsExpected: ac.filter((a) => a.strategyB?.containsExpected).length, allInScope: ac.filter((a) => a.strategyB && a.strategyB.count > 0 && a.strategyB.inScopeCount === a.strategyB.count).length, latency: stats(ac.map((a) => a.strategyB?.ms).filter((x) => x != null)) } };
const neg = read('negative.json');
out.negative = neg.map((n) => ({ id: n.testId, scenario: n.scenario, expect: n.expect, status: n.status ?? null, appError: n.appError, count: n.count ?? null, topType: n.top?.result_type ?? null, cc: n.top?.country_code ?? null }));
writeFileSync(join(dir, 'analysis-paket1.json'), JSON.stringify(out, null, 2));
const brief = JSON.parse(JSON.stringify(out));
for (const m of ['structured', 'text']) delete brief.forward[m].perAddress;
delete brief.negative;
console.log(JSON.stringify(brief, null, 1));
