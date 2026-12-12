// Read-only checks of the seeded demo data (dev only).
//   node apps/api/scripts/demo-data/verify.mjs [--logins]
// Writes WORK_DIR/verify-<ts>.json and prints PASS/FAIL lines. It never
// writes to the database; --logins signs in one account per role/state.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEMO_EMAILS, FAVORITES, INDIVIDUALS, LISTINGS, PROFESSIONALS, PROJECTS, SHOWCASES } from './fixtures.mjs';
import { API_BASE, API_CONTAINER, HERE, REPO, WEB_BASE, WORK_DIR, args, assertDevelopment, storageExec } from './lib/guard.mjs';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  const res = await fetch(path.startsWith('http') ? path : `${API_BASE}${path}`);
  const type = res.headers.get('content-type') ?? '';
  const body = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, type, body };
}
const fileUrls = (value, out = new Set()) => {
  if (typeof value === 'string' && /^\/api\/v1\/files\/[0-9a-f-]{36}$/.test(value)) out.add(value);
  else if (Array.isArray(value)) value.forEach((v) => fileUrls(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => fileUrls(v, out));
  return out;
};
const one = async (client, sql, params) => (await client.query(sql, params)).rows;

async function main() {
  const a = args();
  const { client } = await assertDevelopment({ needApi: true });
  const demoUsers = await one(client, 'select id, email, role from users where email = any($1::text[])', [DEMO_EMAILS]);
  const uid = Object.fromEntries(demoUsers.map((u) => [u.email, u.id]));
  const keyId = (key) => uid[[...INDIVIDUALS, ...PROFESSIONALS].find((u) => u.key === key).email];

  // ---- accounts and applications
  check('demo kullanıcı sayısı 18', demoUsers.length === 18, `${demoUsers.length}`);
  const roles = demoUsers.reduce((m, u) => ({ ...m, [u.role]: (m[u.role] ?? 0) + 1 }), {});
  check('roller: 9 USER (3 bireysel + 6 bekleyen/red), 3 AGENT, 3 CONTRACTOR, 3 CONSTRUCTION_COMPANY',
    roles.USER === 9 && roles.AGENT === 3 && roles.CONTRACTOR === 3 && roles.CONSTRUCTION_COMPANY === 3, JSON.stringify(roles));
  const apps = await one(client, `select "applicationType" t, status s, count(*)::int n from agent_applications where "userId" = any($1::uuid[]) group by 1,2 order by 1,2`, [demoUsers.map((u) => u.id)]);
  const appOk = ['AGENT', 'CONTRACTOR', 'CONSTRUCTION_COMPANY'].every((t) =>
    [['APPROVED', 3], ['PENDING', 1], ['REJECTED', 1]].every(([s, n]) => apps.find((r) => r.t === t && r.s === s)?.n === n));
  check('başvurular: her tür için 3 onaylı + 1 bekleyen + 1 reddedilen', appOk, apps.map((r) => `${r.t}/${r.s}=${r.n}`).join(' '));
  const docs = await one(client, `select a.id, count(d.id)::int n, a."applicationType" t from agent_applications a left join agent_application_documents d on d."applicationId" = a.id where a."userId" = any($1::uuid[]) group by a.id`, [demoUsers.map((u) => u.id)]);
  check('başvuru belgeleri (DEMO PDF) eksiksiz', docs.every((d) => d.n === (d.t === 'CONSTRUCTION_COMPANY' ? 3 : 2)), `${docs.reduce((s, d) => s + d.n, 0)} belge`);
  const ap = await one(client, `select count(*)::int n, count("logoFileId")::int logo, count("coverFileId")::int cover, count(nullif("showcaseDescription", ''))::int sc from agent_profiles where "userId" = any($1::uuid[])`, [demoUsers.map((u) => u.id)]);
  const dp = await one(client, `select count(*)::int n, count("logoFileId")::int logo, count("coverFileId")::int cover, count(nullif("showcaseDescription", ''))::int sc from developer_profiles where "userId" = any($1::uuid[])`, [demoUsers.map((u) => u.id)]);
  check('profiller: 3 emlak + 6 geliştirici, hepsinde logo/kapak/vitrin açıklaması', ap[0].n === 3 && dp[0].n === 6 && ap[0].logo === 3 && ap[0].cover === 3 && dp[0].logo === 6 && dp[0].cover === 6 && ap[0].sc + dp[0].sc === 9,
    `agent ${JSON.stringify(ap[0])} dev ${JSON.stringify(dp[0])}`);

  // ---- listings
  const props = await one(client, `
    select p.id, p.title, p."listingType" lt, p."propertyType" pt, p."sellerType" st, p.status, p."locationSource" src,
           p."addressFingerprint" = p."confirmedAddressFingerprint" fp_ok, p.location is not null has_loc,
           (select count(*)::int from property_images i where i."propertyId" = p.id and i."deletedAt" is null) imgs,
           p."cadastralBlock" ada, p."parcelNumber" parsel, p.rooms, p.floor, p."buildingAge" age
      from properties p
     where p."deletedAt" is null`);
  check('18 aktif ilan', props.length === 18 && props.every((p) => p.status === 'ACTIVE'), `${props.length}`);
  const cats = {};
  for (const p of props) {
    const c = p.pt === 'APARTMENT' ? `${p.lt}/APARTMENT` : p.pt; // spec: satılık daire, kiralık daire, müstakil, villa, arsa, işyeri
    cats[c] = (cats[c] ?? 0) + 1;
  }
  check('kategori başına 3 ilan', Object.keys(cats).length === 6 && Object.values(cats).every((n) => n === 3), JSON.stringify(cats));
  const sellers = props.reduce((m, p) => ({ ...m, [p.st]: (m[p.st] ?? 0) + 1 }), {});
  check('ilanlar rollere dağılmış', Object.keys(sellers).length === 3, JSON.stringify(sellers));
  check('her ilanda 3 görsel', props.every((p) => p.imgs === 3));
  check('konumlar MANUAL_PIN ve adres parmak izi onaylı', props.every((p) => p.src === 'MANUAL_PIN' && p.fp_ok && p.has_loc));
  const lands = props.filter((p) => p.pt === 'LAND');
  check('arsa ilanlarında ada/parsel var, bina alanı yok (oda=0 DB varsayılanı)', lands.every((p) => p.ada && p.parsel && !p.rooms && p.floor === null && p.age === null));
  const linked = await one(client, `select count(*)::int n from properties p join projects j on j.id = p."projectId" and j."developerProfileId" = p."developerProfileId" where p."deletedAt" is null`);
  check('geliştirici ilanlarından bazıları kendi projesine bağlı', linked[0].n === LISTINGS.filter((l) => l.project).length, `${linked[0].n}`);

  // ---- projects
  const projs = await one(client, `
    select j.id, j.name, j.status, j."totalUnits" tu, j."startingPrice"::text sp, j."blockCount" bc, j."locationSource" src,
           j."addressFingerprint" = j."confirmedAddressFingerprint" fp_ok, j.latitude is not null has_loc,
           (select count(*)::int from project_images i where i."projectId" = j.id and i."deletedAt" is null) imgs,
           (select coalesce(sum(u."totalUnits"), 0)::int from project_unit_types u where u."projectId" = j.id) sum_units,
           (select min(u."minPrice")::text from project_unit_types u where u."projectId" = j.id) min_price,
           (select count(*)::int from project_unit_types u where u."projectId" = j.id) uts,
           (select count(*)::int from project_floor_plans f join project_unit_types u on u.id = f."unitTypeId" where u."projectId" = j.id and f."deletedAt" is null) plans
      from projects j where j."deletedAt" is null`);
  check('6 aktif proje', projs.length === 6 && projs.every((p) => p.status === 'ACTIVE'), `${projs.length}`);
  const expect = Object.fromEntries(PROJECTS.map((p) => [p.name, p]));
  check('proje toplam konut = birim tipleri toplamı = şartname', projs.every((p) => p.tu === p.sum_units && p.tu === expect[p.name].units.reduce((s, u) => s + u.totalUnits, 0)),
    projs.map((p) => `${p.name}:${p.tu}`).join(', '));
  check('başlangıç fiyatı = en düşük birim fiyatı', projs.every((p) => Number(p.sp) === Number(p.min_price)));
  check('blok sayıları şartnameyle aynı', projs.every((p) => p.bc === expect[p.name].blockCount));
  check('her projede 5 görsel, her birim tipinde kat planı', projs.every((p) => p.imgs === 5 && p.plans === p.uts));
  check('proje konumları MANUAL_PIN ve onaylı', projs.every((p) => p.src === 'MANUAL_PIN' && p.fp_ok && p.has_loc));

  // ---- coordinates
  const pts = await one(client, `
    with pts as (
      select 'ilan' k, title n, location::geography g from properties where "deletedAt" is null
      union all select 'proje', name, ST_SetSRID(ST_MakePoint(longitude::float8, latitude::float8), 4326)::geography from projects where "deletedAt" is null)
    select a.n a, b.n b, round(ST_Distance(a.g, b.g))::int m from pts a join pts b on a.n < b.n order by 3 limit 400`);
  check('aynı koordinatı paylaşan kayıt yok', pts.every((p) => p.m > 0), `en yakın çift ${pts[0]?.m} m`);
  const close = pts.filter((p) => p.m < 1000);
  check('bazı kayıtlar birbirine yakın (<1 km)', close.length > 0, `${close.length} çift`);
  const inside = await one(client, `
    select count(*)::int n from properties p where p."deletedAt" is null
       and exists (select 1 from location_boundaries b where ST_Covers(b.geom, p.location::geometry))`);
  check('ilan noktaları Türkiye sınırı içinde (location_boundaries)', inside[0].n === 18, `${inside[0].n}/18`);

  // ---- favourites and showcases
  for (const [key, fav] of Object.entries(FAVORITES)) {
    const f1 = await one(client, 'select count(*)::int n from favorites where "userId" = $1', [keyId(key)]);
    const f2 = await one(client, 'select count(*)::int n from project_favorites where "userId" = $1', [keyId(key)]);
    check(`favoriler ${key}: 3 ilan + 3 proje`, f1[0].n === fav.listings.length && f2[0].n === fav.projects.length, `${f1[0].n}+${f2[0].n}`);
  }
  const sc = await one(client, `
    select (select count(*)::int from agent_showcase_properties) a,
           (select count(*)::int from developer_showcase_properties) dp,
           (select count(*)::int from developer_showcase_projects) dj,
           (select count(*)::int from agent_showcase_properties s join properties p on p.id = s."propertyId" where p."agentProfileId" <> s."agentProfileId") foreign_a,
           (select count(*)::int from developer_showcase_properties s join properties p on p.id = s."propertyId" where p."developerProfileId" <> s."developerProfileId") foreign_d`);
  const wantA = Object.values(SHOWCASES).reduce((s, x) => s + (x.projects ? 0 : x.listings.length), 0);
  const wantDp = Object.values(SHOWCASES).reduce((s, x) => s + (x.projects ? (x.listings?.length ?? 0) : 0), 0);
  const wantDj = Object.values(SHOWCASES).reduce((s, x) => s + (x.projects?.length ?? 0), 0);
  check('vitrinler yalnız kendi aktif kayıtları', sc[0].a === wantA && sc[0].dp === wantDp && sc[0].dj === wantDj && sc[0].foreign_a === 0 && sc[0].foreign_d === 0, JSON.stringify(sc[0]));

  // ---- dates spread
  const months = await one(client, `select to_char("createdAt" at time zone 'Europe/Istanbul', 'YYYY-MM') m, count(*)::int n from properties where "deletedAt" is null group by 1 order by 1`);
  check('ilan tarihleri aylara yayılmış', months.length >= 5, months.map((r) => `${r.m}:${r.n}`).join(' '));

  // ---- public API and images
  const list = await get('/properties?limit=50');
  const listTotal = list.body?.meta?.total ?? list.body?.total ?? list.body?.data?.length;
  check('public ilan listesi', list.status === 200 && listTotal === 18, `status ${list.status}, toplam ${listTotal}`);
  const plist = await get('/projects?limit=50');
  const pTotal = plist.body?.meta?.total ?? plist.body?.total ?? plist.body?.data?.length;
  check('public proje listesi', plist.status === 200 && pTotal === 6, `status ${plist.status}, toplam ${pTotal}`);
  const urls = new Set();
  let detailOk = 0;
  for (const p of props) {
    const d = await get(`/properties/${p.id}`);
    if (d.status === 200) detailOk++;
    fileUrls(d.body, urls);
  }
  for (const p of projs) {
    const d = await get(`/projects/${p.id}`);
    if (d.status === 200) detailOk++;
    fileUrls(d.body, urls);
  }
  check('ilan ve proje detayları 200', detailOk === props.length + projs.length, `${detailOk}/${props.length + projs.length}`);
  const agents = await get('/agents?limit=50');
  const devs = await get('/developers?limit=50');
  const slugs = [...(agents.body?.items ?? []), ...(devs.body?.items ?? [])].map((x) => ({ slug: x.slug, dev: !!x.profileType }));
  let profOk = 0;
  for (const s of slugs) {
    const d = await get(`/${s.dev ? 'developers' : 'agents'}/${s.slug}`);
    if (d.status === 200) profOk++;
    fileUrls(d.body, urls);
    const show = await get(`/${s.dev ? 'developers' : 'agents'}/${s.slug}/showcase`);
    fileUrls(show.body, urls);
  }
  check('public profesyonel profilleri (9)', slugs.length === 9 && profOk === 9, `${profOk}/${slugs.length}`);
  let imgOk = 0;
  const bad = [];
  for (const u of urls) {
    const r = await get(`${WEB_BASE}${u}`);
    if (r.status === 200 && r.type.startsWith('image/') && r.body.length > 1000) imgOk++;
    else bad.push(`${u}:${r.status}`);
  }
  check('public görsel URL’leri açılıyor (ilan, proje, kat planı, logo, kapak)', urls.size > 0 && bad.length === 0, `${imgOk}/${urls.size}${bad.length ? ` bozuk: ${bad.slice(0, 3).join(', ')}` : ''}`);

  // ---- storage integrity
  const files = await one(client, `select "storageKey" k from stored_files where "deletedAt" is null`);
  const missing = storageExec('while read k; do [ -f "/app/storage/$k" ] || echo "$k"; done', files.map((f) => f.k).join('\n') + '\n').trim();
  const onDisk = Number(storageExec('find /app/storage -type f | wc -l').trim());
  check('her stored_files satırının dosyası var', missing === '', `${files.length} satır${missing ? `, eksik: ${missing.split('\n').length}` : ''}`);
  check('volume’da sahipsiz dosya yok', onDisk === files.length, `diskte ${onDisk}, DB’de ${files.length}`);
  const fk = await one(client, `
    select (select count(*)::int from property_images i left join stored_files f on f.id = i."fileId" where f.id is null) a,
           (select count(*)::int from project_images i left join stored_files f on f.id = i."fileId" where f.id is null) b,
           (select count(*)::int from project_floor_plans i left join stored_files f on f.id = i."fileId" where f.id is null) c`);
  check('görsel → dosya bağları tam', fk[0].a + fk[0].b + fk[0].c === 0);

  // ---- admin dashboard services vs database
  const local = resolve(HERE, '../admin-summaries.cjs');
  const env = { ...process.env, MSYS_NO_PATHCONV: '1' };
  execFileSync('docker', ['cp', local, `${API_CONTAINER}:/tmp/yuva-admin-summaries.cjs`], { env });
  let summaries;
  try {
    const out = execFileSync('docker', ['exec', '-w', '/app/apps/api', API_CONTAINER, 'node', '/tmp/yuva-admin-summaries.cjs'], { env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    summaries = JSON.parse(out.split('\n').find((l) => l.startsWith('@@RESULT@@')).slice(10));
  } finally {
    execFileSync('docker', ['exec', API_CONTAINER, 'rm', '-f', '/tmp/yuva-admin-summaries.cjs'], { env });
  }
  writeFileSync(join(WORK_DIR, 'admin-summaries.json'), JSON.stringify(summaries, null, 2));
  const dbTotals = (await one(client, `
    select (select count(*)::int from users) users,
           (select count(*)::int from properties where "deletedAt" is null) properties,
           (select count(*)::int from projects where "deletedAt" is null) projects,
           (select count(*)::int from agent_profiles) agents,
           (select count(*)::int from developer_profiles) developers,
           (select count(*)::int from agent_applications) applications`))[0];
  const deepFind = (obj, keys) => {
    for (const k of keys) if (typeof obj?.[k] === 'number') return obj[k];
    for (const k of keys) if (typeof obj?.totals?.[k] === 'number') return obj.totals[k];
    return undefined;
  };
  const dash = {
    users: deepFind(summaries.users, ['total', 'totalUsers']),
    properties: deepFind(summaries.properties, ['total', 'totalProperties']),
    projects: deepFind(summaries.projects, ['total', 'totalProjects']),
    agents: deepFind(summaries.agents, ['total', 'totalAgents']),
    developers: deepFind(summaries.developers, ['total', 'totalDevelopers']),
    applications: deepFind(summaries.applications, ['total', 'totalApplications']),
  };
  for (const k of Object.keys(dbTotals)) {
    check(`admin özeti ${k} = DB`, dash[k] === dbTotals[k], `özet ${dash[k]} · DB ${dbTotals[k]}`);
  }

  // ---- logins (optional, rate limited)
  if (a.has('logins')) {
    const pwFile = join(WORK_DIR, '.demo-password');
    const password = existsSync(pwFile) ? readFileSync(pwFile, 'utf8').trim() : null;
    const sample = [INDIVIDUALS[0], ...['AGENT', 'CONTRACTOR', 'CONSTRUCTION_COMPANY'].map((t) => PROFESSIONALS.find((p) => p.type === t && p.state === 'APPROVED')),
      PROFESSIONALS.find((p) => p.state === 'PENDING'), PROFESSIONALS.find((p) => p.state === 'REJECTED')];
    for (const u of sample) {
      const res = await fetch(`${API_BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: WEB_BASE }, body: JSON.stringify({ email: u.email, password }) });
      const body = await res.json().catch(() => ({}));
      check(`giriş ${u.email}`, res.ok && body.user?.email === u.email, `${res.status} rol ${body.user?.role}`);
      await sleep(6500);
    }
  }

  // ---- Elif's modules untouched
  const elif = execFileSync('git', ['status', '--porcelain', '--', 'apps/api/src/modules/hazards', 'apps/api/src/modules/neighborhood-intelligence', 'apps/api/prisma'], { cwd: REPO, encoding: 'utf8' }).trim();
  check('Elif modülleri ve prisma şeması değişmemiş (git status)', elif === '', elif);

  await client.end();
  const file = join(WORK_DIR, `verify-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), results, closePairs: close.slice(0, 20), months }, null, 2));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} PASS · ${file}`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`[verify] ${error.stack ?? error.message}`);
  process.exit(1);
});
