// FAZ 7 / Paket 2: adres mahallesi ile pini farklı poligonda kalan 12 demo
// kaydın (Paket 1 raporu §13.2) konumunu düzeltir. Yalnız fixtures.mjs'te
// tanımlı sentetik demo kayıtlar; adres değişmez.
//
//   node apps/api/scripts/demo-data/correct-pins.mjs                       dry-run
//   node apps/api/scripts/demo-data/correct-pins.mjs --apply --confirm=emlak
//
// Yeni nokta: adresteki mahallenin gerçek poligonu içinde, oradaki kanonik
// tesislerin medoidinin (toplam mesafesi en küçük tesis) 60 m yanında (aynı
// mahalledeki ikinci kayıt 310 m), sınıra en az 80 m; böyle bir tesis yoksa poligonun en iç noktası. Yazma, kaydın sahibi demo kullanıcıyla uygulamanın kendi konum
// onay uç noktasından yapılır; analiz geçersizleme ve yeniden hesaplama
// uygulamanın LOCATION_CONFIRMED akışıdır.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { INDIVIDUALS, LISTINGS, PROFESSIONALS, PROJECTS } from './fixtures.mjs';
import { API_BASE, WEB_BASE, WORK_DIR, args, assertDevelopment } from './lib/guard.mjs';

const TARGETS = {
  listing: ['Meram’da Geniş Satılık Arsa', 'Bosna Hersek’te Eşyalı 1+1 Kiralık Daire', 'Meram’da Özel Havuzlu 5+1', 'İzmir’de Modern Tasarımlı',
    'Karatay’da Yatırımlık Satılık Arsa', 'Karatay’da Geniş Bahçeli 3+1', 'Sancak’ta Güney Cepheli', 'Meram’da Bahçeli 4+1',
    'Karatay’da Yenilenmiş 2+1', 'Selçuklu’da Aileye Uygun 3+1'],
  project: ['Ege Bahçe Konutları', 'Arven Park Konutları'],
};
const norm = (s) => s.replace(/[’']/g, "'").toLocaleLowerCase('tr');
const hit = (kind, title) => TARGETS[kind].find((t) => norm(title).startsWith(norm(t).slice(0, 24)));
const detUuid = (key) => {
  const h = createHash('sha256').update(`yuva-demo:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const a = args();
const apply = a.has('apply');
if (apply && a.value('confirm') !== 'emlak') throw new Error('--confirm=emlak gerekli');

const { client } = await assertDevelopment({ needApi: true });
const rowsOf = async (sql, p) => (await client.query(sql, p)).rows;
const users = [...INDIVIDUALS.map((u) => ({ ...u, kind: 'USER' })), ...PROFESSIONALS];
const items = [...LISTINGS.map((x) => ({ kind: 'listing', table: 'properties', title: x.title, ...x })),
  ...PROJECTS.map((x) => ({ kind: 'project', table: 'projects', title: x.name, ...x }))].filter((x) => hit(x.kind, x.title));
if (items.length !== 12) throw new Error(`12 hedef bekleniyor, ${items.length} bulundu`);

const out = [];
for (const it of items) {
  const [row] = await rowsOf(`select t.id, t."addressFingerprint", t."neighborhoodId", t.latitude::float8 lat, t.longitude::float8 lon, n.name nb,
      ST_Covers(b.geometry, ST_SetSRID(ST_MakePoint(t.longitude::float8, t.latitude::float8), 4326)) inside,
      round(ST_Distance(b.geometry::geography, ST_SetSRID(ST_MakePoint(t.longitude::float8, t.latitude::float8), 4326)::geography)) dist
    from ${it.table} t join neighborhoods n on n.id = t."neighborhoodId" join neighborhood_boundaries b on b."neighborhoodId" = n.id
    where t."clientRequestId" = $1`, [detUuid(`${it.kind}:${it.key}`)]);
  if (!row) throw new Error(`demo kaydı yok: ${it.key}`);
  const e = { kind: it.kind, key: it.key, title: it.title, id: row.id, neighborhood: row.nb, before: [row.lat, row.lon], outsideByM: Number(row.dist) };
  if (row.inside) { out.push({ ...e, skipped: 'zaten mahalle içinde' }); continue; }
  let [c] = await rowsOf(`with b as (select geometry g from neighborhood_boundaries where "neighborhoodId" = $1),
      s as (select p.id, p.name, p.category, p.location from neighborhood_service_points x join neighborhood_pois p on p.id = x.id, b where ST_Covers(b.g, p.location::geometry)),
      m as (select s.*, (select sum(ST_Distance(s.location, o.location)) from s o) t from s order by t, id limit 1),
      c as (select m.name, m.category, i, ST_Project(m.location, $2::float8, radians(i * 45)) p from m, generate_series(0, 7) i)
    select name anchor, category, round(ST_Y(p::geometry)::numeric, 6)::float8 lat, round(ST_X(p::geometry)::numeric, 6)::float8 lon, (select count(*)::int from s) pois,
      round(ST_Distance(p, ST_Boundary(b.g)::geography)) margin
    from c, b where ST_Covers(b.g, p::geometry) and ST_Distance(p, ST_Boundary(b.g)::geography) >= 80
      and not exists (select 1 from neighborhood_service_points x where x.geometry is not null and ST_Covers(x.geometry, c.p::geometry))
    order by i limit 1`, [row.neighborhoodId, 60 + 250 * out.filter((x) => x.neighborhood === row.nb).length]);
  // Tesisi olmayan/yalnız sınırda tesisi olan mahalle: poligonun sınırdan en uzak iç noktası.
  if (!c) [c] = await rowsOf(`select 'poligonun en iç noktası' anchor, 'geometri' category, round(ST_Y(p)::numeric, 6)::float8 lat,
      round(ST_X(p)::numeric, 6)::float8 lon, 0 pois, round(ST_Distance(p::geography, ST_Boundary(g)::geography)) margin
    from (select geometry g, (ST_MaximumInscribedCircle(geometry)).center p from neighborhood_boundaries where "neighborhoodId" = $1) x`, [row.neighborhoodId]);
  if (!c) throw new Error(`uygun nokta yok: ${it.key}`);
  out.push({ ...e, after: [c.lat, c.lon], anchor: `${c.anchor} (${c.category})`, poisInNeighborhood: c.pois, marginToBoundaryM: Number(c.margin),
    owner: it.owner, fingerprint: row.addressFingerprint });
}

if (apply) {
  // Parola yalnız yerel, git dışı giriş dosyasından okunur; yazdırılmaz.
  const password = readFileSync(join(WORK_DIR, 'DEMO-GIRIS-BILGILERI.md'), 'utf8').match(/^\s{4}(\S+)\s*$/m)?.[1];
  const call = async (method, path, json, token) => {
    const res = await fetch(`${API_BASE}${path}`, { method, body: JSON.stringify(json),
      headers: { Origin: WEB_BASE, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(body)}`);
    return body;
  };
  const tokens = new Map();
  for (const e of out.filter((x) => x.after)) {
    const u = users.find((x) => x.key === e.owner);
    if (!tokens.has(e.owner)) {
      tokens.set(e.owner, (await call('POST', '/auth/login', { email: u.email, password })).accessToken);
      await sleep(6500);
    }
    const base = e.kind === 'project' ? '/projects' : u.kind === 'USER' ? '/user-properties' : u.type === 'AGENT' ? '/properties' : '/developer-properties';
    await call('PUT', `${base}/${e.id}/location`, { addressFingerprint: e.fingerprint, latitude: e.after[0], longitude: e.after[1] }, tokens.get(e.owner));
    e.applied = true;
    console.log('düzeltildi:', e.title);
    await sleep(3300);
  }
}
for (const e of out) { delete e.owner; delete e.fingerprint; }
await client.end();
const file = a.value('report');
if (file) writeFileSync(file, JSON.stringify({ mode: apply ? 'apply' : 'dry-run', at: new Date().toISOString(), items: out }, null, 1));
console.table(out.map((e) => ({ t: e.title.slice(0, 30), nb: e.neighborhood, before: e.before.join(), after: e.after?.join(), m: e.outsideByM, anchor: e.anchor?.slice(0, 40), pois: e.poisInNeighborhood, margin: e.marginToBoundaryM })));
