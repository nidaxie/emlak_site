// YUVA development demo data seed.
//
//   node apps/api/scripts/demo-data/images.mjs                          1) synthetic pictures (once)
//   node apps/api/scripts/demo-data/seed.mjs                            2) dry-run: checks only, writes nothing
//   node apps/api/scripts/demo-data/seed.mjs --apply --confirm=emlak    3) create the demo data
//   node apps/api/scripts/demo-data/seed.mjs --apply --confirm=emlak --reset   remove earlier demo data first
//
// Everything is created through the running dev API (same validation, strict
// location mode, address fingerprints, storage policy) as the demo users
// themselves. Application approval/rejection runs inside the dev API
// container through AgentApplicationsService as the existing admin, so the
// admin password is never used. Only createdAt-style timestamps are moved
// back afterwards so the dashboards show a spread over months.
// Any failure removes the partial demo data again (cleanup scope=demo).
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cleanup } from './cleanup.mjs';
import { DEMO_EMAILS, DEMO_NOTE, FAVORITES, INDIVIDUALS, LISTINGS, PROFESSIONALS, PROJECTS, SHOWCASES } from './fixtures.mjs';
import { DOCS_FOR, paths } from './images.mjs';
import {
  ADMIN_EMAIL, API_BASE, API_CONTAINER, HERE, IMAGE_DIR, WEB_BASE, WORK_DIR,
  adminSnapshot, args, assertDevelopment, protectedCounts,
} from './lib/guard.mjs';

const TODAY = '2026-12-11';
const AUTH_GAP_MS = 6500; // AUTH_RATE_LIMIT=10/min
const GEO_GAP_MS = 3300; // geocoding user rate 20/min
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...m) => console.log(new Date().toISOString().slice(11, 19), ...m);

// ------------------------------------------------------------------ helpers

const detUuid = (key) => {
  const h = createHash('sha256').update(`yuva-demo:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const money = (n) => `${Number(n).toFixed(2)}`;
const coord = (n) => Number(n.toFixed(6));
const roleOf = (type) => ({ AGENT: 'AGENT', CONTRACTOR: 'CONTRACTOR', CONSTRUCTION_COMPANY: 'CONSTRUCTION_COMPANY' })[type];
const ALL_USERS = [...INDIVIDUALS.map((u) => ({ ...u, kind: 'USER' })), ...PROFESSIONALS.map((p) => ({ ...p, kind: 'PRO' }))];
const userByKey = Object.fromEntries(ALL_USERS.map((u) => [u.key, u]));
const userDate = (u) => u.registered ?? u.month;

let lastAuth = 0;
async function authPace() {
  const wait = lastAuth + AUTH_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastAuth = Date.now();
}
let lastGeo = 0;
async function geoPace() {
  const wait = lastGeo + GEO_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastGeo = Date.now();
}

class ApiError extends Error {
  constructor(method, path, status, body) {
    super(`${method} ${path} → ${status} ${typeof body === 'string' ? body : JSON.stringify(body)}`);
    this.status = status;
    this.body = body;
  }
}

async function api(method, path, { token, json, file, fields } = {}) {
  const headers = { Origin: WEB_BASE };
  if (token) headers.Authorization = `Bearer ${token}`;
  let body;
  if (file) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields ?? {})) form.append(k, v);
    const bytes = readFileSync(join(IMAGE_DIR, file));
    const type = file.endsWith('.png') ? 'image/png' : file.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
    form.append('file', new Blob([bytes], { type }), file.split('/').pop());
    body = form;
  } else if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(`${API_BASE}${path}`, { method, headers, body });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  if (!res.ok) throw new ApiError(method, path, res.status, data);
  return data;
}

// Per-user session; logs in again once if the access token expired.
const sessions = new Map();
async function login(key, password) {
  await authPace();
  const u = userByKey[key];
  const out = await api('POST', '/auth/login', { json: { email: u.email, password } });
  sessions.set(key, out.accessToken);
  return out;
}
function as(key, password) {
  return async (method, path, opts = {}) => {
    try {
      return await api(method, path, { ...opts, token: sessions.get(key) });
    } catch (error) {
      if (error.status !== 401) throw error;
      await login(key, password);
      return api(method, path, { ...opts, token: sessions.get(key) });
    }
  };
}

function demoPassword() {
  const file = join(WORK_DIR, '.demo-password');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const pw = `Yuva-Demo-${randomBytes(4).toString('hex')}!`;
  mkdirSync(WORK_DIR, { recursive: true });
  writeFileSync(file, pw);
  return pw;
}

// ------------------------------------------------------------------ checks

async function resolvePlaces(client) {
  const cache = new Map();
  const out = {};
  for (const item of [...PROJECTS, ...LISTINGS]) {
    const k = item.place.join('/');
    if (!cache.has(k)) {
      const { rows } = await client.query(
        `select c.id as "cityId", c.code as "cityCode", d.id as "districtId", n.id as "neighborhoodId", n."postalCode"
           from neighborhoods n join districts d on d.id = n."districtId" join cities c on c.id = d."cityId"
          where c.name = $1 and d.name = $2 and n.name = $3`,
        item.place,
      );
      if (rows.length !== 1) throw new Error(`Katalogda tek eşleşme yok: ${k} (${rows.length})`);
      cache.set(k, rows[0]);
    }
    out[item.key] = cache.get(k);
  }
  return out;
}

function staticChecks(places) {
  const problems = [];
  const owners = new Map(PROFESSIONALS.map((p) => [p.key, p]));
  for (const p of PROJECTS) {
    const o = owners.get(p.owner);
    if (!o || o.state !== 'APPROVED' || o.type === 'AGENT') problems.push(`${p.key}: sahibi onaylı geliştirici değil`);
    if (o && p.created < o.reviewed) problems.push(`${p.key}: proje tarihi onaydan önce`);
    const total = p.units.reduce((s, u) => s + u.totalUnits, 0);
    if (p.address.postalCode !== places[p.key].postalCode) problems.push(`${p.key}: posta kodu katalogla uyuşmuyor`);
    if (p.units.some((u) => u.availableUnits > u.totalUnits)) problems.push(`${p.key}: available > total`);
    void total;
  }
  for (const l of LISTINGS) {
    const o = userByKey[l.owner];
    if (!o) problems.push(`${l.key}: sahip yok`);
    else if (o.kind === 'PRO' && (o.state !== 'APPROVED' || l.created < o.reviewed)) problems.push(`${l.key}: sahip onaylı değil / tarih onaydan önce`);
    else if (o.kind === 'USER' && l.created < o.month) problems.push(`${l.key}: ilan tarihi kayıttan önce`);
    if (l.project) {
      const p = PROJECTS.find((x) => x.key === l.project);
      if (!p || p.owner !== l.owner) problems.push(`${l.key}: proje sahibine ait değil`);
      else if (l.created < p.created) problems.push(`${l.key}: ilan projeden önce`);
    }
    if (l.address.postalCode !== places[l.key].postalCode) problems.push(`${l.key}: posta kodu katalogla uyuşmuyor`);
    if (l.propertyType === 'LAND' && (l.rooms !== undefined || l.floor !== undefined || l.address.addressKind !== 'PARCEL'))
      problems.push(`${l.key}: arsa ilanında bina alanı var / PARCEL değil`);
    if (l.scenes.length !== 3) problems.push(`${l.key}: 3 görsel değil`);
    if (l.created >= TODAY) problems.push(`${l.key}: gelecek tarih`);
  }
  const files = [
    ...LISTINGS.flatMap((l) => l.scenes.map((_, i) => paths.listing(l.key, i))),
    ...PROJECTS.flatMap((p) => [0, 1, 2, 3, 4].map((i) => paths.project(p.key, i))),
    ...PROJECTS.flatMap((p) => p.units.map((u) => paths.plan(p.key, u.name))),
    ...PROFESSIONALS.filter((p) => p.state === 'APPROVED').flatMap((p) => [paths.logo(p.key), paths.cover(p.key)]),
    ...PROFESSIONALS.flatMap((p) => DOCS_FOR[p.type].map(([t]) => paths.doc(p.key, t))),
  ];
  for (const f of files) if (!existsSync(join(IMAGE_DIR, f))) problems.push(`görsel eksik: ${f} (önce images.mjs)`);
  const pins = [...PROJECTS, ...LISTINGS].map((x) => x.pin.join(','));
  if (new Set(pins).size !== pins.length) problems.push('aynı koordinat birden fazla kayıtta');
  return { problems, fileCount: files.length };
}

// ------------------------------------------------------------------ builders

function listingBody(l, place, projectId) {
  const body = {
    clientRequestId: detUuid(`listing:${l.key}`),
    title: l.title,
    description: l.description.includes(DEMO_NOTE) ? l.description : `${l.description}\n\n${DEMO_NOTE}`,
    listingType: l.listingType,
    propertyType: l.propertyType,
    price: money(l.price),
    grossAreaM2: l.gross !== undefined ? money(l.gross) : undefined,
    netAreaM2: l.net !== undefined ? money(l.net) : undefined,
    rooms: l.rooms,
    livingRooms: l.livingRooms,
    buildingAge: l.buildingAge,
    floor: l.floor,
    totalFloors: l.totalFloors,
    heatingType: l.heatingType,
    isFurnished: l.isFurnished,
    hasBalcony: l.hasBalcony,
    hasElevator: l.hasElevator,
    hasParking: l.hasParking,
    inSite: l.inSite,
    cityId: place.cityId,
    districtId: place.districtId,
    neighborhoodId: place.neighborhoodId,
    ...l.address,
    projectId: projectId ?? undefined,
  };
  return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
}

function projectBody(p, place) {
  return {
    clientRequestId: detUuid(`project:${p.key}`),
    name: p.name,
    projectType: p.projectType,
    shortDescription: p.shortDescription,
    description: p.description,
    cityId: place.cityId,
    districtId: place.districtId,
    neighborhoodId: place.neighborhoodId,
    ...p.address,
    constructionStatus: p.constructionStatus,
    startDate: p.startDate,
    deliveryDate: p.deliveryDate,
    blockCount: p.blockCount,
    amenities: p.amenities,
  };
}

function applicationBody(p) {
  const body = {
    applicationType: p.type,
    companyName: p.companyName,
    authorizedFirstName: p.firstName,
    authorizedLastName: p.lastName,
    phone: p.phone,
    email: p.email,
    taxNumber: p.taxNumber,
    contractorLicenseNumber: p.type === 'AGENT' ? undefined : p.licence,
    city: p.city,
    district: p.district,
    address: p.address,
    description: p.description,
  };
  return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
}

function runAdminActions(adminId, actions) {
  const local = resolve(HERE, '../admin-actions.cjs');
  const env = { ...process.env, MSYS_NO_PATHCONV: '1' };
  execFileSync('docker', ['cp', local, `${API_CONTAINER}:/tmp/yuva-admin-actions.cjs`], { env });
  try {
    const out = execFileSync(
      'docker',
      ['exec', '-i', '-w', '/app/apps/api', API_CONTAINER, 'node', '/tmp/yuva-admin-actions.cjs'],
      { env, input: JSON.stringify({ adminId, actions }), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    const line = out.split('\n').find((l) => l.startsWith('@@RESULT@@'));
    if (!line) throw new Error(`admin-actions sonucu okunamadı:\n${out.slice(-2000)}`);
    return JSON.parse(line.slice('@@RESULT@@'.length));
  } finally {
    execFileSync('docker', ['exec', API_CONTAINER, 'rm', '-f', '/tmp/yuva-admin-actions.cjs'], { env });
  }
}

const at = (day, hh = 10, mm = 0) => `${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+03:00`;
const addDays = (day, n) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const maxDay = (...days) => days.filter(Boolean).sort().at(-1);
const capDay = (day) => (day >= TODAY ? addDays(TODAY, -1) : day);

// ------------------------------------------------------------------ main

async function main() {
  const a = args();
  const apply = a.has('apply');
  if (apply && a.value('confirm') !== 'emlak') {
    console.error('--apply için --confirm=emlak gerekir');
    process.exit(2);
  }
  const ctx = await assertDevelopment({ needApi: true });
  const { client, adminId } = ctx;
  log(`ortam: development · DB emlak · publish=${ctx.publishMode} · resultStorage=${ctx.resultStorage}`);
  if (ctx.publishMode !== 'strict') log('UYARI: LOCATION_PUBLISH_MODE strict değil');

  const places = await resolvePlaces(client);
  const { problems, fileCount } = staticChecks(places);
  const existing = await client.query('select email from users where email = any($1::text[])', [DEMO_EMAILS]);
  log(`katalog: ${Object.keys(places).length} kayıt eşleşti · görsel/belge dosyası: ${fileCount} · mevcut demo kullanıcı: ${existing.rowCount}`);
  if (problems.length) {
    console.error(problems.map((p) => ` - ${p}`).join('\n'));
    await client.end();
    throw new Error(`${problems.length} fixture sorunu`);
  }
  const plan = {
    users: { USER: INDIVIDUALS.length, professionals: PROFESSIONALS.length },
    applications: Object.fromEntries(['APPROVED', 'PENDING', 'REJECTED'].map((s) => [s, PROFESSIONALS.filter((p) => p.state === s).length])),
    projects: PROJECTS.length,
    unitTypes: PROJECTS.reduce((s, p) => s + p.units.length, 0),
    listings: LISTINGS.length,
    favorites: Object.values(FAVORITES).reduce((s, f) => s + f.listings.length + f.projects.length, 0),
  };
  log('plan:', JSON.stringify(plan));

  if (!apply) {
    await client.end();
    log('DRY-RUN tamam: hiçbir şey yazılmadı. Uygulamak için --apply --confirm=emlak');
    return;
  }
  if (existing.rowCount > 0) {
    if (!a.has('reset')) {
      await client.end();
      throw new Error('Demo kullanıcıları zaten var. Yeniden kurmak için --reset ekleyin.');
    }
    await client.end();
    log('--reset: önceki demo verisi siliniyor (cleanup scope=demo)…');
    await cleanup({ scope: 'demo', apply: true, log: () => {} });
    return main();
  }

  const adminBefore = await adminSnapshot(client);
  const protectedBefore = await protectedCounts(client);
  const password = demoPassword();
  const ids = { users: {}, applications: {}, projects: {}, unitTypes: {}, listings: {} };
  const locationChecks = [];
  const manifest = { startedAt: new Date().toISOString(), plan, ids, locationChecks };

  try {
    // 1) accounts through the public register endpoint, then sessions
    for (const u of ALL_USERS) {
      await authPace();
      const out = await api('POST', '/auth/register', {
        json: { email: u.email, password, firstName: u.firstName, lastName: u.lastName, phone: u.phone },
      });
      ids.users[u.key] = out.id;
      log(`kayıt: ${u.email}`);
    }
    for (const u of ALL_USERS) await login(u.key, password);
    log(`oturum: ${ALL_USERS.length} kullanıcı`);

    // 1b) location pre-check of every pin (reverse, not stored)
    const checker = as(INDIVIDUALS[0].key, password);
    for (const item of [...PROJECTS, ...LISTINGS]) {
      await geoPace();
      const pl = places[item.key];
      const r = await checker('POST', '/geocoding/reverse', {
        json: { latitude: coord(item.pin[0]), longitude: coord(item.pin[1]), cityId: pl.cityId, districtId: pl.districtId, neighborhoodId: pl.neighborhoodId },
      });
      const entry = { key: item.key, place: item.place.join('/'), pin: item.pin, boundary: r.boundary, checks: r.checks, provider: r.provider };
      locationChecks.push(entry);
      if (r.checks && (r.checks.province === 'MISMATCH' || r.checks.district === 'MISMATCH')) {
        throw new Error(`Pin il/ilçe uyuşmazlığı: ${item.key} ${JSON.stringify(r.checks)}`);
      }
    }
    log(`pin ön kontrolü: ${locationChecks.length} nokta`);

    // 2) applications with synthetic DEMO documents, then admin decisions
    for (const p of PROFESSIONALS) {
      const call = as(p.key, password);
      await call('POST', '/professional-applications', { json: applicationBody(p) });
      for (const [type] of DOCS_FOR[p.type]) {
        await call('POST', '/professional-applications/me/documents', { file: paths.doc(p.key, type), fields: { documentType: type } });
      }
      await call('POST', '/professional-applications/me/submit');
      const { rows } = await client.query('select id from agent_applications where "userId" = $1', [ids.users[p.key]]);
      ids.applications[p.key] = rows[0].id;
      log(`başvuru gönderildi: ${p.key} (${p.type})`);
    }
    const decisions = PROFESSIONALS.filter((p) => p.state !== 'PENDING').map((p) =>
      p.state === 'APPROVED'
        ? { op: 'approve', id: ids.applications[p.key] }
        : { op: 'reject', id: ids.applications[p.key], reason: p.rejectionReason },
    );
    const decided = runAdminActions(adminId, decisions);
    log(`admin kararları (servis üzerinden): ${decided.length}`);

    // 3) professional profiles
    for (const p of PROFESSIONALS.filter((x) => x.state === 'APPROVED')) {
      const call = as(p.key, password);
      const base = p.type === 'AGENT' ? '/agents/me' : '/developers/me';
      await call('PATCH', base, {
        json: {
          phone: p.phone, email: p.email, address: p.address,
          description: `${p.description}\n\n${DEMO_NOTE}`,
          showcaseDescription: p.showcaseDescription, showWhatsapp: true,
        },
      });
      await call('POST', `${base}/logo`, { file: paths.logo(p.key) });
      await call('POST', `${base}/cover`, { file: paths.cover(p.key) });
      log(`profil: ${p.key}`);
    }

    // 5) projects
    for (const p of PROJECTS) {
      const call = as(p.owner, password);
      await call('POST', '/projects', { json: projectBody(p, places[p.key]) });
      const { rows } = await client.query('select id from projects where "clientRequestId" = $1', [detUuid(`project:${p.key}`)]);
      const projectId = rows[0].id;
      ids.projects[p.key] = projectId;
      for (const u of p.units) {
        await call('POST', `/projects/${projectId}/unit-types`, {
          json: {
            name: u.name, rooms: u.rooms, livingRooms: u.livingRooms,
            grossAreaMinM2: money(u.grossAreaMinM2), grossAreaMaxM2: money(u.grossAreaMaxM2),
            netAreaMinM2: money(u.netAreaMinM2), netAreaMaxM2: money(u.netAreaMaxM2),
            totalUnits: u.totalUnits, availableUnits: u.availableUnits,
            minPrice: money(u.minPrice), maxPrice: money(u.maxPrice), description: u.description,
          },
        });
        const ut = await client.query('select id from project_unit_types where "projectId" = $1 and name = $2', [projectId, u.name]);
        ids.unitTypes[`${p.key}/${u.name}`] = ut.rows[0].id;
        await call('POST', `/projects/${projectId}/unit-types/${ut.rows[0].id}/floor-plans`, { file: paths.plan(p.key, u.name) });
      }
      for (let i = 0; i < 5; i++) await call('POST', `/projects/${projectId}/images`, { file: paths.project(p.key, i) });
      const fp = await client.query('select "addressFingerprint" from projects where id = $1', [projectId]);
      await geoPace();
      await call('PUT', `/projects/${projectId}/location`, {
        json: { addressFingerprint: fp.rows[0].addressFingerprint, latitude: coord(p.pin[0]), longitude: coord(p.pin[1]) },
      });
      await call('POST', `/projects/${projectId}/publish`);
      log(`proje yayında: ${p.name}`);
    }

    // 6) listings
    for (const l of LISTINGS) {
      const owner = userByKey[l.owner];
      const call = as(l.owner, password);
      const base = owner.kind === 'USER' ? '/user-properties' : owner.type === 'AGENT' ? '/properties' : '/developer-properties';
      await call('POST', base, { json: listingBody(l, places[l.key], l.project ? ids.projects[l.project] : null) });
      const { rows } = await client.query('select id, "addressFingerprint" from properties where "clientRequestId" = $1', [detUuid(`listing:${l.key}`)]);
      const id = rows[0].id;
      ids.listings[l.key] = id;
      for (let i = 0; i < l.scenes.length; i++) await call('POST', `${base}/${id}/images`, { file: paths.listing(l.key, i) });
      await geoPace();
      await call('PUT', `${base}/${id}/location`, {
        json: { addressFingerprint: rows[0].addressFingerprint, latitude: coord(l.pin[0]), longitude: coord(l.pin[1]) },
      });
      await call('POST', `${base}/${id}/publish`);
      log(`ilan yayında: ${l.title}`);
    }

    // 7) showcases and favourites
    for (const [key, sc] of Object.entries(SHOWCASES)) {
      const p = userByKey[key];
      const call = as(key, password);
      if (p.type === 'AGENT') {
        await call('PUT', '/agents/me/showcase', { json: { propertyIds: sc.listings.map((k) => ids.listings[k]) } });
      } else {
        if (sc.listings) await call('PUT', '/developers/me/showcase/properties', { json: { propertyIds: sc.listings.map((k) => ids.listings[k]) } });
        if (sc.projects) await call('PUT', '/developers/me/showcase/projects', { json: { projectIds: sc.projects.map((k) => ids.projects[k]) } });
      }
    }
    for (const [key, fav] of Object.entries(FAVORITES)) {
      const call = as(key, password);
      for (const k of fav.listings) await call('POST', `/favorites/${ids.listings[k]}`);
      for (const k of fav.projects) await call('POST', `/favorites/projects/${ids.projects[k]}`);
    }
    log('vitrin ve favoriler tamam');

    // 8) spread timestamps over the past months (dashboards read createdAt)
    await backdate(client, ids);
    log('tarihler geriye yayıldı');

    // 9) invariants
    const adminAfter = await adminSnapshot(client);
    if (adminAfter !== adminBefore) throw new Error('admin kaydı değişti!');
    const protectedAfter = await protectedCounts(client);
    const changed = Object.keys(protectedBefore).filter((t) => protectedBefore[t] !== protectedAfter[t]);
    const unexpected = changed.filter((t) => !['audit_logs', 'geocoding_usage_daily', 'geocoding_cache'].includes(t));
    if (unexpected.length) throw new Error(`korunan tablolar değişti: ${unexpected.join(', ')}`);
    manifest.protected = { before: protectedBefore, after: protectedAfter, changedExpected: changed };
    manifest.admin = 'UNCHANGED';
  } catch (error) {
    log(`HATA: ${error.message}`);
    log('geri alınıyor: cleanup scope=demo …');
    manifest.error = error.message;
    writeManifest(manifest, 'failed');
    await client.end().catch(() => {});
    await cleanup({ scope: 'demo', apply: true, log: () => {} }).catch((e) => log(`geri alma hatası: ${e.message}`));
    throw error;
  }

  manifest.finishedAt = new Date().toISOString();
  const file = writeManifest(manifest, 'apply');
  writeCredentials(password);
  await client.end();
  log(`TAMAM. manifest: ${file}`);
}

function writeManifest(manifest, tag) {
  mkdirSync(WORK_DIR, { recursive: true });
  const file = join(WORK_DIR, `seed-${tag}-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(manifest, null, 2));
  return file;
}

function writeCredentials(password) {
  const rows = ALL_USERS.map((u) => {
    const role = u.kind === 'USER' ? 'Bireysel (USER)' : `${roleOf(u.type)} · ${u.state}`;
    const name = u.companyName ?? `${u.firstName} ${u.lastName}`;
    return `| ${name} | ${role} | ${u.email} |`;
  });
  const text = `# YUVA demo giriş bilgileri (yalnız yerel, git'e eklenmez)

Ortam: ${WEB_BASE} (development). Tüm demo hesaplarının ortak şifresi:

    ${password}

Admin hesabı (${ADMIN_EMAIL}) bu seed tarafından değiştirilmez; şifresi burada yer almaz.

| Ad / Firma | Rol · başvuru | E-posta |
|---|---|---|
${rows.join('\n')}

Bekleyen ve reddedilen başvuru hesapları bireysel kullanıcı (USER) olarak giriş yapar ve
başvuru durumunu panelde görür.
`;
  writeFileSync(join(WORK_DIR, 'DEMO-GIRIS-BILGILERI.md'), text);
}

async function backdate(client, ids) {
  await client.query('begin');
  try {
    let i = 0;
    for (const u of ALL_USERS) {
      await client.query('update users set "createdAt" = $2, "updatedAt" = $2 where id = $1', [ids.users[u.key], at(userDate(u), 9, i++ % 50)]);
    }
    for (const p of PROFESSIONALS) {
      const appId = ids.applications[p.key];
      const reviewed = p.reviewed ? at(p.reviewed, 14) : null;
      await client.query(
        `update agent_applications set "createdAt" = $2::timestamptz, "submittedAt" = $3::timestamptz, "reviewedAt" = coalesce($4::timestamptz, "reviewedAt"), "updatedAt" = coalesce($4::timestamptz, $3::timestamptz)
          where id = $1`,
        [appId, at(p.registered, 10), at(p.submitted, 11), reviewed],
      );
      await client.query('update agent_application_documents set "createdAt" = $2 where "applicationId" = $1', [appId, at(p.submitted, 10, 30)]);
      if (p.state === 'APPROVED') {
        const table = p.type === 'AGENT' ? 'agent_profiles' : 'developer_profiles';
        await client.query(`update ${table} set "createdAt" = $2, "updatedAt" = $2 where "userId" = $1`, [ids.users[p.key], reviewed]);
      }
    }
    for (const p of PROJECTS) {
      const id = ids.projects[p.key];
      await client.query(
        `update projects set "createdAt" = $2::timestamptz, "updatedAt" = $3::timestamptz, "publishedAt" = $3::timestamptz, "locationConfirmedAt" = $3::timestamptz,
                "geocodedAt" = case when "geocodedAt" is null then null else $3::timestamptz end where id = $1`,
        [id, at(p.created, 10), at(p.created, 12)],
      );
      for (const t of ['project_unit_types', 'project_images']) {
        await client.query(`update ${t} set "createdAt" = $2 where "projectId" = $1`, [id, at(p.created, 11)]);
      }
      await client.query(
        `update project_unit_types set "updatedAt" = $2 where "projectId" = $1`, [id, at(p.created, 11)]);
      await client.query(
        `update project_floor_plans set "createdAt" = $2 where "unitTypeId" in (select id from project_unit_types where "projectId" = $1)`,
        [id, at(p.created, 11)],
      );
    }
    for (const l of LISTINGS) {
      const id = ids.listings[l.key];
      await client.query(
        `update properties set "createdAt" = $2::timestamptz, "updatedAt" = $3::timestamptz, "locationConfirmedAt" = $3::timestamptz,
                "geocodedAt" = case when "geocodedAt" is null then null else $3::timestamptz end where id = $1`,
        [id, at(l.created, 10), at(l.created, 11)],
      );
      await client.query('update property_images set "createdAt" = $2 where "propertyId" = $1', [id, at(l.created, 10, 30)]);
    }
    const itemDay = (kind, key) => (kind === 'listing' ? LISTINGS : PROJECTS).find((x) => x.key === key).created;
    for (const [key, fav] of Object.entries(FAVORITES)) {
      const uid = ids.users[key];
      for (const [n, k] of fav.listings.entries()) {
        const day = capDay(addDays(maxDay(userDate(userByKey[key]), itemDay('listing', k)), 2 + n * 3));
        await client.query('update favorites set "createdAt" = $3 where "userId" = $1 and "propertyId" = $2', [uid, ids.listings[k], at(day, 20)]);
      }
      for (const [n, k] of fav.projects.entries()) {
        const day = capDay(addDays(maxDay(userDate(userByKey[key]), itemDay('project', k)), 1 + n * 4));
        await client.query('update project_favorites set "createdAt" = $3 where "userId" = $1 and "projectId" = $2', [uid, ids.projects[k], at(day, 21)]);
      }
    }
    for (const [key, sc] of Object.entries(SHOWCASES)) {
      for (const k of sc.listings ?? []) {
        const day = capDay(addDays(itemDay('listing', k), 1));
        await client.query('update agent_showcase_properties set "createdAt" = $2 where "propertyId" = $1', [ids.listings[k], at(day, 9)]);
        await client.query('update developer_showcase_properties set "createdAt" = $2 where "propertyId" = $1', [ids.listings[k], at(day, 9)]);
      }
      for (const k of sc.projects ?? []) {
        await client.query('update developer_showcase_projects set "createdAt" = $2 where "projectId" = $1', [ids.projects[k], at(capDay(addDays(itemDay('project', k), 1)), 9)]);
      }
      void key;
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

main().catch((error) => {
  console.error(`[seed] ${error.message}`);
  process.exit(1);
});
