#!/usr/bin/env node
// FAZ 5.1 — Geoapify Türkiye adres doğruluk testi (izole araştırma scripti).
// Uygulama koduna, veritabanına veya Docker'a dokunmaz. Yalnız native fetch kullanır.
//
// Kullanım (repo kökünden):
//   node research/faz-5.1/scripts/geoapify-faz51.mjs --dry-run
//   node research/faz-5.1/scripts/geoapify-faz51.mjs --fixtures
//   node research/faz-5.1/scripts/geoapify-faz51.mjs --live [--suites=forward,negative,reverse,autocomplete] [--limit=N]
//
// Anahtar: GEOAPIFY_API_KEY ortam değişkeni veya repo kökündeki .env (yalnız bu satır okunur).
// Anahtar ve anahtar içeren URL hiçbir zaman yazdırılmaz/kaydedilmez.
// Çıktılar: research/faz-5.1/results/run-<zaman>/ (git'e eklenmez).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const base = resolve(here, '..');
const repoRoot = resolve(base, '..', '..');
const API = 'https://api.geoapify.com/v1/geocode';
const MIN_INTERVAL_MS = 1100; // resmî limit 5 rps; test ~0.9 rps ile çalışır
const TIMEOUT_MS = 10_000;
const CREDIT = { search: 1, reverse: 1, autocomplete: 1 }; // pricing-details, 2026-12-10

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const readJson = (p) => JSON.parse(readFileSync(join(base, p), 'utf8'));

// ------------------------------------------------------------------ key
function loadKey() {
  if (process.env.GEOAPIFY_API_KEY) return process.env.GEOAPIFY_API_KEY.trim();
  const envFile = join(repoRoot, '.env');
  if (!existsSync(envFile)) return null;
  const line = readFileSync(envFile, 'utf8')
    .split(/\r?\n/)
    .find((l) => /^\s*GEOAPIFY_API_KEY\s*=/.test(l));
  if (!line) return null;
  const value = line.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
  return value || null;
}

// ------------------------------------------------------------------ text utils
const TR_MAP = { ç: 'c', ğ: 'g', ı: 'i', i̇: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export function norm(value) {
  if (value == null) return '';
  return String(value)
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]|i̇/g, (c) => TR_MAP[c] ?? c)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\b(mahallesi|mahalle|mah|koyu|koy|merkez|belediyesi|caddesi|cadde|cad|cd|sokagi|sokak|sk|bulvari|bulvar|blv|bulv|ilcesi|ili)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
const same = (a, b) => !!a && !!b && norm(a) === norm(b);
const normNo = (v) => String(v ?? '').toLocaleUpperCase('tr-TR').replace(/\s+/g, '').replace(/^NO[:.]?/, '');

export function haversineM(lat1, lon1, lat2, lon2) {
  const R = 6371008.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
const offset = (lat, lon, northM, eastM) => ({
  lat: lat + northM / 111_320,
  lon: lon + eastM / (111_320 * Math.cos((lat * Math.PI) / 180)),
});

// ------------------------------------------------------------------ http
const stats = { calls: 0, credits: 0, byEndpoint: {}, statuses: {} };
let lastCall = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function mapProviderError(res) {
  if (res.kind === 'TIMEOUT') return 'GEOCODING_TIMEOUT';
  if (res.kind === 'NETWORK') return 'GEOCODING_UNAVAILABLE';
  if (res.status === 429) return 'GEOCODING_QUOTA_EXCEEDED';
  if (res.status === 401 || res.status === 403) return 'GEOCODING_UNAVAILABLE';
  if (res.status >= 500) return 'GEOCODING_UNAVAILABLE';
  if (res.status === 400) return 'INVALID_REQUEST';
  if (res.kind === 'BAD_JSON') return 'GEOCODING_UNAVAILABLE';
  return null;
}

export async function geoCall(endpoint, params, { key, fetchImpl = fetch, throttle = true } = {}) {
  if (throttle) {
    const wait = lastCall + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
  }
  const url = new URL(`${API}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, String(v));
  url.searchParams.set('format', 'json');
  url.searchParams.set('apiKey', key ?? 'MISSING');
  const started = performance.now();
  stats.calls += 1;
  stats.credits += CREDIT[endpoint] ?? 1;
  stats.byEndpoint[endpoint] = (stats.byEndpoint[endpoint] ?? 0) + 1;
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
  } catch (error) {
    const kind = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK';
    stats.statuses[kind] = (stats.statuses[kind] ?? 0) + 1;
    return { ok: false, kind, ms: Math.round(performance.now() - started), error: String(error?.name ?? 'Error') };
  }
  const ms = Math.round(performance.now() - started);
  stats.statuses[response.status] = (stats.statuses[response.status] ?? 0) + 1;
  const retryAfter = response.headers.get('retry-after');
  let json = null;
  try {
    json = await response.json();
  } catch {
    return { ok: false, kind: 'BAD_JSON', status: response.status, ms };
  }
  if (!response.ok) {
    // Hata gövdesinden yalnız mesajı al; URL/anahtar saklanmaz.
    return { ok: false, kind: 'HTTP', status: response.status, ms, retryAfter, message: json?.message ?? json?.error ?? null };
  }
  return { ok: true, status: response.status, ms, json };
}

// ------------------------------------------------------------------ result shaping
const KEEP = ['lat', 'lon', 'formatted', 'address_line1', 'address_line2', 'name', 'country', 'country_code', 'state', 'state_code', 'county', 'county_code', 'city', 'municipality', 'district', 'suburb', 'quarter', 'neighbourhood', 'village', 'hamlet', 'street', 'housenumber', 'postcode', 'result_type', 'category', 'place_id', 'bbox', 'distance'];
export function shape(r) {
  if (!r) return null;
  const o = {};
  for (const k of KEEP) if (r[k] !== undefined) o[k] = r[k];
  if (r.rank) o.rank = r.rank;
  if (r.datasource) o.datasource = { sourcename: r.datasource.sourcename, attribution: r.datasource.attribution, license: r.datasource.license };
  o.presentKeys = Object.keys(r).sort();
  return o;
}

// Hangi Geoapify alanında hangi idari birim dönüyor? (katalog eşleştirme analizi)
const ADMIN_FIELDS = ['state', 'county', 'city', 'municipality', 'district', 'suburb', 'quarter', 'neighbourhood', 'village', 'hamlet'];
export function adminCheck(rec, r) {
  const where = (name) => (name ? ADMIN_FIELDS.filter((f) => same(r[f], name)) : []);
  const province = where(rec.province);
  const district = where(rec.district);
  const neighborhood = where(rec.neighborhood);
  const anyAdmin = ADMIN_FIELDS.some((f) => r[f]);
  return {
    provinceIn: province,
    districtIn: district,
    neighborhoodIn: neighborhood,
    provinceMismatch: !!rec.province && province.length === 0 && !!r.state && !same(r.state, rec.province),
    districtMismatch: !!rec.district && district.length === 0 && anyAdmin && !!(r.county || r.city),
    neighborhoodMissing: !!rec.neighborhood && neighborhood.length === 0 && !(r.suburb || r.quarter || r.neighbourhood || r.district),
    neighborhoodMismatch: !!rec.neighborhood && neighborhood.length === 0 && !!(r.suburb || r.quarter || r.neighbourhood || r.district),
  };
}

// ------------------------------------------------------------------ classification
export function classify(rec, results) {
  if (!results || results.length === 0) return { category: 'NO_RESULT', needsManual: true };
  const top = results[0];
  if (top.country_code && top.country_code !== 'tr') return { category: 'WRONG_ADMIN_AREA', needsManual: true, reason: 'country' };
  const admin = adminCheck(rec, top);
  if (admin.provinceMismatch || admin.districtMismatch) return { category: 'WRONG_ADMIN_AREA', needsManual: true, admin };

  const second = results[1];
  if (
    second && top.rank && second.rank &&
    Math.abs((top.rank.confidence ?? 0) - (second.rank.confidence ?? 0)) < 0.1 &&
    haversineM(top.lat, top.lon, second.lat, second.lon) > 300 &&
    !adminCheck(rec, second).provinceMismatch && !adminCheck(rec, second).districtMismatch
  ) {
    return { category: 'AMBIGUOUS', needsManual: true, admin };
  }

  const type = top.result_type;
  const refOk = rec.referenceLatitude != null && rec.referenceLongitude != null;
  const dist = refOk ? haversineM(rec.referenceLatitude, rec.referenceLongitude, top.lat, top.lon) : null;

  if (rec.buildingNumber) {
    const numberMatches = top.housenumber && normNo(top.housenumber) === normNo(rec.buildingNumber);
    if (type === 'building' || top.housenumber) {
      if (!numberMatches) return { category: 'WRONG_BUILDING', needsManual: true, admin, dist };
      if (!refOk) return { category: 'BUILDING_CANDIDATE', needsManual: false, admin, dist };
      if (dist <= 15) return { category: 'EXACT_BUILDING', needsManual: false, admin, dist };
      if (dist <= 50) return { category: 'NEAR_BUILDING', needsManual: true, admin, dist };
      return { category: 'WRONG_BUILDING', needsManual: true, admin, dist };
    }
  }
  if (type === 'amenity' || type === 'building') {
    // Kurum/yer adıyla dönen POI: kesin bina kanıtı değildir.
    return { category: refOk && dist <= 50 ? 'NEAR_BUILDING' : 'BUILDING_CANDIDATE', needsManual: !refOk || dist > 15, admin, dist, note: 'amenity/building without housenumber' };
  }
  if (type === 'street') return { category: 'STREET_ONLY', needsManual: true, admin, dist };
  if (type === 'suburb' || type === 'district' || type === 'postcode') return { category: 'NEIGHBORHOOD_ONLY', needsManual: true, admin, dist };
  if (type === 'city' || type === 'county') return { category: 'DISTRICT_ONLY', needsManual: true, admin, dist };
  return { category: 'UNVERIFIABLE', needsManual: true, admin, dist, note: `result_type=${type}` };
}

export function reverseAgreement(rec, r) {
  if (!r) return 'MISSING_PROVIDER_FIELD';
  if (r.country_code && r.country_code !== 'tr') return 'ADMIN_MISMATCH';
  const a = adminCheck(rec, r);
  if (a.provinceMismatch || a.districtMismatch) return 'ADMIN_MISMATCH';
  if (a.neighborhoodMismatch) return 'AMBIGUOUS';
  if (a.neighborhoodMissing || (rec.district && a.districtIn.length === 0)) return 'MISSING_PROVIDER_FIELD';
  const exact = [rec.province, rec.district, rec.neighborhood].filter(Boolean).every((n) => ADMIN_FIELDS.some((f) => r[f] === n));
  return exact ? 'STRONG' : 'NORMALIZED_MATCH';
}

// ------------------------------------------------------------------ queries
export function structuredParams(rec) {
  return {
    name: rec.buildingName && !rec.street ? rec.buildingName : undefined,
    housenumber: rec.buildingNumber ?? undefined,
    street: rec.street ?? undefined,
    postcode: rec.postalCode ?? undefined,
    city: rec.district ?? undefined,
    state: rec.province ?? undefined,
    country: 'Türkiye',
  };
}
export function freeText(rec) {
  // Standart açık adres (kurum adı dahil). Mahalle eki korunur.
  return rec.formattedAddress;
}
const common = (noCountryFilter) => ({ lang: 'tr', limit: 5, ...(noCountryFilter ? {} : { filter: 'countrycode:tr' }) });

// ------------------------------------------------------------------ stats helpers
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : null);
function summarize(values) {
  const s = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return { n: 0 };
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return { n: s.length, mean: Math.round(mean), median: pct(s, 50), p90: pct(s, 90), p95: pct(s, 95), max: s[s.length - 1] };
}
function distanceMetrics(ds) {
  const s = ds.filter(Number.isFinite);
  const share = (t) => (s.length ? +(s.filter((d) => d <= t).length / s.length).toFixed(3) : null);
  return { ...summarize(s.map((d) => Math.round(d))), within10: share(10), within25: share(25), within50: share(50), within100: share(100), over100: s.length ? +(s.filter((d) => d > 100).length / s.length).toFixed(3) : null };
}
const countBy = (arr, fn) => arr.reduce((m, x) => ((m[fn(x)] = (m[fn(x)] ?? 0) + 1), m), {});
function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c])).join(','))].join('\n') + '\n';
}

// ------------------------------------------------------------------ suites
let stopAll = null;
async function call(endpoint, params, ctx) {
  if (stopAll) return { ok: false, kind: 'SKIPPED', reason: stopAll };
  let res = await geoCall(endpoint, params, ctx);
  if (!res.ok && res.status === 429) {
    const wait = Math.min(Number(res.retryAfter) * 1000 || 30_000, 120_000);
    console.warn(`429 alındı; ${wait} ms beklenip tek kez tekrar denenecek.`);
    await sleep(wait);
    res = await geoCall(endpoint, params, ctx);
    if (!res.ok && res.status === 429) stopAll = 'HTTP 429 tekrarlandı; test durduruldu';
  }
  if (!res.ok && (res.status === 401 || res.status === 403)) stopAll = `HTTP ${res.status}: anahtar geçersiz/yetkisiz`;
  return res;
}

async function forwardSuite(addresses, ctx) {
  const out = [];
  for (const rec of addresses) {
    const s = await call('search', { ...structuredParams(rec), ...common() }, ctx);
    const t = await call('search', { text: freeText(rec), ...common() }, ctx);
    const sRes = s.ok ? s.json.results ?? [] : null;
    const tRes = t.ok ? t.json.results ?? [] : null;
    const sCls = s.ok ? classify(rec, sRes) : { category: 'PROVIDER_ERROR', needsManual: true, error: mapProviderError(s) };
    const tCls = t.ok ? classify(rec, tRes) : { category: 'PROVIDER_ERROR', needsManual: true, error: mapProviderError(t) };
    out.push({
      testId: rec.testId, category: rec.category, province: rec.province, expected: rec.expectedMatchLevel,
      hasReference: rec.referenceLatitude != null,
      structured: { ms: s.ms, status: s.status ?? s.kind, count: sRes?.length ?? null, classification: sCls, top: shape(sRes?.[0]), second: shape(sRes?.[1]) },
      text: { ms: t.ms, status: t.status ?? t.kind, count: tRes?.length ?? null, classification: tCls, top: shape(tRes?.[0]), second: shape(tRes?.[1]) },
      topsDistanceM: sRes?.[0] && tRes?.[0] ? Math.round(haversineM(sRes[0].lat, sRes[0].lon, tRes[0].lat, tRes[0].lon)) : null,
    });
    process.stdout.write('.');
  }
  process.stdout.write('\n');
  return out;
}

async function negativeSuite(cases, ctx) {
  const out = [];
  for (const c of cases) {
    if (c.skipNetwork || (c.mode !== 'reverse' && c.params.text === '')) {
      out.push({ ...c, result: { skipped: true, appError: 'ADDRESS_NOT_FOUND (istemci doğrulaması: boş sorgu)' } });
      continue;
    }
    let res;
    if (c.mode === 'reverse') res = await call('reverse', { ...c.params, lang: 'tr' }, ctx);
    else res = await call('search', { ...c.params, ...common(c.noCountryFilter) }, ctx);
    const results = res.ok ? res.json.results ?? [] : null;
    out.push({
      testId: c.testId, scenario: c.scenario, expect: c.expect, mode: c.mode,
      status: res.status ?? res.kind, ms: res.ms, message: res.message ?? null,
      appError: res.ok ? null : mapProviderError(res),
      count: results?.length ?? null,
      top: shape(results?.[0]), second: shape(results?.[1]),
    });
  }
  return out;
}

async function reverseSuite(fixed, forward, addressesById, ctx) {
  const plan = fixed.points.map((p) => ({ ...p, source: 'fixed' }));
  // Forward sonuçlarından nokta türet: tam nokta, 15 m kuzey (komşu bina olasılığı), 40 m doğu (sokak/komşu).
  const seeds = forward
    .filter((f) => f.structured.top && ['BUILDING_CANDIDATE', 'NEAR_BUILDING', 'EXACT_BUILDING'].includes(f.structured.classification.category))
    .slice(0, 8);
  for (const f of seeds) {
    const { lat, lon } = f.structured.top;
    plan.push({ testId: `REV-${f.testId}-0`, scenario: 'Forward aday noktası', lat, lon, ref: f.testId, source: 'forward' });
    const n = offset(lat, lon, 15, 0);
    plan.push({ testId: `REV-${f.testId}-N15`, scenario: '15 m kuzey (komşu bina olasılığı)', ...n, ref: f.testId, source: 'forward' });
    const e = offset(lat, lon, 0, 40);
    plan.push({ testId: `REV-${f.testId}-E40`, scenario: '40 m doğu (sokak/komşu)', ...e, ref: f.testId, source: 'forward' });
  }
  const out = [];
  for (const p of plan) {
    const res = await call('reverse', { lat: p.lat.toFixed(6), lon: p.lon.toFixed(6), lang: 'tr' }, ctx);
    const r = res.ok ? res.json.results?.[0] : null;
    const rec = p.ref ? addressesById.get(p.ref) : null;
    out.push({
      testId: p.testId, scenario: p.scenario, source: p.source, ref: p.ref ?? null, expect: p.expect ?? null,
      status: res.status ?? res.kind, ms: res.ms, appError: res.ok ? null : mapProviderError(res),
      top: shape(r),
      distanceToQueryM: r ? Math.round(haversineM(p.lat, p.lon, r.lat, r.lon)) : null,
      agreement: rec ? reverseAgreement(rec, r) : r ? (r.country_code === 'tr' ? 'TR' : `NOT_TR(${r.country_code})`) : 'NO_RESULT',
    });
  }
  return out;
}

async function autocompleteSuite(cases, ctx) {
  const scopeCache = new Map();
  async function scopePoint(scope) {
    if (!scope) return null;
    const key = `${scope.district ?? ''}|${scope.province}`;
    if (scopeCache.has(key)) return scopeCache.get(key);
    const text = [scope.district, scope.province, 'Türkiye'].filter(Boolean).join(', ');
    const res = await call('search', { text, lang: 'tr', limit: 1, filter: 'countrycode:tr' }, ctx);
    const r = res.ok ? res.json.results?.[0] : null;
    const pt = r ? { lat: r.lat, lon: r.lon, result_type: r.result_type, bbox: r.bbox ?? null } : null;
    scopeCache.set(key, pt);
    return pt;
  }
  const out = [];
  for (const c of cases) {
    const pt = await scopePoint(c.scope);
    // Strateji A: yalnız sorgu metni + Türkiye filtresi + kapsam noktasına proximity bias.
    const a = await call('autocomplete', {
      text: c.text, lang: 'tr', limit: 5, type: c.type ?? undefined,
      filter: pt ? `countrycode:tr|circle:${pt.lon},${pt.lat},25000` : 'countrycode:tr',
      bias: pt ? `proximity:${pt.lon},${pt.lat}` : undefined,
    }, ctx);
    // Strateji B: kapsamı metne ekle (filtre yalnız ülke).
    const scopedText = c.scope ? [c.text, c.scope.neighborhood, c.scope.district, c.scope.province].filter(Boolean).join(', ') : null;
    const b = scopedText ? await call('autocomplete', { text: scopedText, lang: 'tr', limit: 5, type: c.type ?? undefined, filter: 'countrycode:tr' }, ctx) : null;
    const evalRes = (res) => {
      if (!res) return null;
      const rs = res.ok ? res.json.results ?? [] : null;
      const inScope = rs?.map((r) => !c.scope || ((!c.scope.province || ADMIN_FIELDS.some((f) => same(r[f], c.scope.province))) && (!c.scope.district || ADMIN_FIELDS.some((f) => same(r[f], c.scope.district)))));
      return {
        status: res.status ?? res.kind, ms: res.ms, count: rs?.length ?? null, appError: res.ok ? null : mapProviderError(res),
        containsExpected: c.expectContains ? !!rs?.some((r) => norm(r.formatted).includes(norm(c.expectContains))) : null,
        inScopeCount: inScope ? inScope.filter(Boolean).length : null,
        top: rs?.slice(0, 5).map((r) => ({ formatted: r.formatted, result_type: r.result_type, street: r.street, housenumber: r.housenumber, county: r.county, city: r.city, suburb: r.suburb, state: r.state, rank: r.rank })) ?? null,
      };
    };
    out.push({ testId: c.testId, scenario: c.scenario, text: c.text, scope: c.scope, scopePoint: pt, strategyA: evalRes(a), strategyB: evalRes(b) });
  }
  return out;
}

// ------------------------------------------------------------------ metrics
function buildMetrics(forward, negative, reverse, autocomplete) {
  const m = { generatedAt: new Date().toISOString(), api: { ...stats } };
  if (forward?.length) {
    const cls = (k) => countBy(forward, (f) => f[k].classification.category);
    const withRef = forward.filter((f) => f.hasReference);
    const best = (f) => (f.structured.classification.category !== 'PROVIDER_ERROR' ? f.structured : f.text);
    m.forward = {
      totalAddresses: forward.length,
      withReference: withRef.length,
      structuredCategories: cls('structured'),
      textCategories: cls('text'),
      structuredNeedsManual: forward.filter((f) => f.structured.classification.needsManual).length,
      textNeedsManual: forward.filter((f) => f.text.classification.needsManual).length,
      distanceStructured: distanceMetrics(withRef.map((f) => f.structured.classification.dist)),
      distanceText: distanceMetrics(withRef.map((f) => f.text.classification.dist)),
      latencyMs: summarize(forward.flatMap((f) => [f.structured.ms, f.text.ms])),
      byProvince: Object.fromEntries(Object.entries(countBy(forward, (f) => f.province)).map(([p]) => [p, countBy(forward.filter((f) => f.province === p), (f) => best(f).classification.category)])),
      byCategory: Object.fromEntries(Object.entries(countBy(forward, (f) => f.category)).map(([c]) => [c, countBy(forward.filter((f) => f.category === c), (f) => f.structured.classification.category)])),
      adminFieldMapping: {
        province: countBy(forward.filter((f) => f.structured.top), (f) => adminFieldsOf(f, 'provinceIn')),
        district: countBy(forward.filter((f) => f.structured.top), (f) => adminFieldsOf(f, 'districtIn')),
        neighborhood: countBy(forward.filter((f) => f.structured.top && f.structured.classification.admin), (f) => adminFieldsOf(f, 'neighborhoodIn')),
      },
      fieldPresence: countBy(forward.flatMap((f) => [f.structured.top, f.text.top]).filter(Boolean).flatMap((t) => t.presentKeys), (k) => k),
      matchTypes: countBy(forward.flatMap((f) => [f.structured.top, f.text.top]).filter(Boolean), (t) => t.rank?.match_type ?? 'none'),
      resultTypes: countBy(forward.flatMap((f) => [f.structured.top, f.text.top]).filter(Boolean), (t) => t.result_type ?? 'none'),
      structuredVsTextTopDistance: summarize(forward.map((f) => f.topsDistanceM)),
    };
  }
  if (negative?.length) m.negative = { total: negative.length, statuses: countBy(negative, (n) => n.status ?? 'skipped') };
  if (reverse?.length) m.reverse = { total: reverse.length, agreement: countBy(reverse, (r) => r.agreement), latencyMs: summarize(reverse.map((r) => r.ms)), resultTypes: countBy(reverse, (r) => r.top?.result_type ?? 'none') };
  if (autocomplete?.length) {
    m.autocomplete = {
      total: autocomplete.length,
      strategyAContainsExpected: autocomplete.filter((a) => a.strategyA?.containsExpected).length,
      strategyBContainsExpected: autocomplete.filter((a) => a.strategyB?.containsExpected).length,
      strategyBRuns: autocomplete.filter((a) => a.strategyB).length,
      latencyMs: summarize(autocomplete.flatMap((a) => [a.strategyA?.ms, a.strategyB?.ms])),
    };
  }
  return m;
}
function adminFieldsOf(f, key) {
  const a = f.structured.classification.admin ?? adminCheck({}, {});
  return (a[key] ?? []).join('+') || 'not-found';
}

// ------------------------------------------------------------------ fixtures (offline)
async function runFixtures() {
  const fx = JSON.parse(readFileSync(join(base, 'fixtures', 'geoapify-fixtures.json'), 'utf8'));
  const results = [];
  const check = (name, actual, expected) => {
    const pass = JSON.stringify(actual) === JSON.stringify(expected);
    results.push({ name, pass, actual, expected });
  };
  const fakeFetch = (spec) => async () => {
    if (spec.throw) {
      const e = new Error(spec.throw);
      e.name = spec.throw;
      throw e;
    }
    return new Response(spec.body === undefined ? JSON.stringify({}) : typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body), { status: spec.status ?? 200, headers: spec.headers ?? {} });
  };
  for (const c of fx.errorCases) {
    const res = await geoCall('search', { text: 'x' }, { key: 'FIXTURE', fetchImpl: fakeFetch(c.response), throttle: false });
    check(`error:${c.name}`, res.ok ? null : mapProviderError(res), c.expectAppError);
  }
  for (const c of fx.classificationCases) check(`classify:${c.name}`, classify(c.record, c.results).category, c.expectCategory);
  for (const c of fx.reverseCases) check(`reverse:${c.name}`, reverseAgreement(c.record, c.result), c.expectAgreement);
  check('norm:turkish', norm('Hasanpaşa Mah.'), norm('hasanpasa mahallesi'));
  check('norm:suffix', norm('Fahrettin Kerim Gökay Cd.'), 'fahrettin kerim gokay');
  check('haversine:1deg-lat', Math.round(haversineM(37, 32, 38, 32) / 1000), 111);
  check('housenumber:letter', normNo('No:2L') === normNo('2l'), true);
  const failed = results.filter((r) => !r.pass);
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.pass ? '' : `  actual=${JSON.stringify(r.actual)} expected=${JSON.stringify(r.expected)}`}`);
  console.log(`\nFixture sonucu: ${results.length - failed.length}/${results.length}`);
  return failed.length === 0;
}

// ------------------------------------------------------------------ main
async function main() {
  const addresses = readJson('dataset/addresses.json');
  const negative = readJson('dataset/negative-cases.json');
  const reverseFixed = readJson('dataset/reverse-fixed-points.json');
  const autocomplete = readJson('dataset/autocomplete-cases.json');
  const limit = args.limit ? Number(args.limit) : Infinity;
  const suites = String(args.suites ?? 'forward,negative,reverse,autocomplete').split(',');

  if (args.fixtures) process.exit((await runFixtures()) ? 0 : 1);

  const plannedReverse = reverseFixed.points.length + 8 * 3;
  const plannedAuto = autocomplete.length + autocomplete.filter((a) => a.scope).length + new Set(autocomplete.filter((a) => a.scope).map((a) => `${a.scope.district ?? ''}|${a.scope.province}`)).size;
  const plan = {
    forward: Math.min(addresses.length, limit) * 2,
    negative: negative.filter((n) => !n.skipNetwork && !(n.mode !== 'reverse' && n.params.text === '')).length,
    reverse: plannedReverse,
    autocomplete: plannedAuto,
  };
  const plannedCalls = suites.reduce((s, k) => s + (plan[k] ?? 0), 0);
  console.log(`Plan: ${JSON.stringify(plan)} → toplam ~${plannedCalls} istek ≈ ${plannedCalls} kredi; süre ≈ ${Math.ceil((plannedCalls * MIN_INTERVAL_MS) / 60000)} dk`);
  const missingRefs = addresses.filter((a) => a.referenceLatitude == null).length;
  console.log(`Veri seti: ${addresses.length} adres, bağımsız referansı olmayan: ${missingRefs}`);

  if (args['dry-run'] || !args.live) {
    console.log(args.live ? '' : 'Canlı test için --live kullanın.');
    return;
  }
  const key = loadKey();
  if (!key) {
    console.error('BLOCKED — API KEY REQUIRED: GEOAPIFY_API_KEY tanımlı değil (ortam değişkeni veya repo kökü .env).');
    process.exit(2);
  }
  const ctx = { key };
  const runDir = join(base, 'results', `run-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(runDir, { recursive: true });
  const save = (name, data) => writeFileSync(join(runDir, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');

  const addressesById = new Map(addresses.map((a) => [a.testId, a]));
  let fwd = null, neg = null, rev = null, ac = null;
  if (suites.includes('forward')) {
    console.log('Forward geocoding…');
    fwd = await forwardSuite(addresses.slice(0, limit), ctx);
    save('forward.json', fwd);
    save('forward.csv', toCsv(fwd.map((f) => ({
      testId: f.testId, category: f.category, expected: f.expected,
      s_category: f.structured.classification.category, s_type: f.structured.top?.result_type, s_match: f.structured.top?.rank?.match_type, s_conf: f.structured.top?.rank?.confidence, s_conf_b: f.structured.top?.rank?.confidence_building_level, s_housenumber: f.structured.top?.housenumber, s_ms: f.structured.ms,
      t_category: f.text.classification.category, t_type: f.text.top?.result_type, t_match: f.text.top?.rank?.match_type, t_conf: f.text.top?.rank?.confidence, t_conf_b: f.text.top?.rank?.confidence_building_level, t_housenumber: f.text.top?.housenumber, t_ms: f.text.ms,
      topsDistanceM: f.topsDistanceM,
    }))));
  }
  if (suites.includes('negative') && !stopAll) { console.log('Negatif testler…'); neg = await negativeSuite(negative, ctx); save('negative.json', neg); }
  if (suites.includes('reverse') && !stopAll) { console.log('Reverse geocoding…'); rev = await reverseSuite(reverseFixed, fwd ?? [], addressesById, ctx); save('reverse.json', rev); }
  if (suites.includes('autocomplete') && !stopAll) { console.log('Autocomplete…'); ac = await autocompleteSuite(autocomplete, ctx); save('autocomplete.json', ac); }

  const metrics = buildMetrics(fwd, neg, rev, ac);
  metrics.stoppedReason = stopAll;
  save('metrics.json', metrics);
  console.log(`Bitti. Çağrı: ${stats.calls}, tahmini kredi: ${stats.credits}, durumlar: ${JSON.stringify(stats.statuses)}${stopAll ? `, DURDURULDU: ${stopAll}` : ''}`);
  console.log(`Çıktı klasörü: ${runDir}`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(e?.message ?? e); process.exit(1); });
