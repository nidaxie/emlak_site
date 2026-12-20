// FAZ 7 / Paket 2 raporunun şekilleri. Girdi: analyze-neighborhood-access.mjs ve
// kmeans_access_profiles.py çıktıları + geometriler (salt okunur DB). Çıktı: SVG.
//   node prisma/neighborhood-access-figures.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROOT = resolve(import.meta.dirname, '../../..');
const PROC = resolve(ROOT, 'yuvaveriler/processed/neighborhood');
const REP = resolve(ROOT, 'yuvaveriler/reports/faz7-paket2');
const OUT = resolve(ROOT, 'docs/figures/faz7-paket2');
mkdirSync(OUT, { recursive: true });
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const csv = (p) => { const [h, ...r] = readFileSync(p, 'utf8').trim().split('\n').map((l) => l.split(',')); return r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
const sum = json(`${REP}/analysis-summary.json`);
const km = json(`${REP}/kmeans-experiments.json`);
const model = json(`${PROC}/kmeans-model.json`);
const scores = csv(`${PROC}/neighborhood-scores.csv`);
const feat = csv(`${PROC}/feature-matrix.csv`);
const ok = scores.filter((s) => s.overallScore !== '');
const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('schema');
const db = new pg.Client({ connectionString: url.toString() });
await db.connect();
const q = async (s, p = []) => (await db.query(s, p)).rows;

const C = { blue: '#257de0', orange: '#f47230', green: '#00b894', ink: '#191919', muted: '#666666', grid: '#e6e6e6', line: '#b3b3b3' };
const SEQ = ['#d6e6f9', '#a3c8f1', '#6aa5e8', '#257de0', '#124a8c'];
const NODATA = '#f1f1f1';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;');
const t = (x, y, s, o = {}) => `<text x='${x.toFixed(1)}' y='${y.toFixed(1)}' font-size='${o.size ?? 11}' fill='${o.fill ?? C.muted}' text-anchor='${o.anchor ?? 'start'}' font-weight='${o.weight ?? 'normal'}'>${esc(s)}</text>`;
const num = (n, d = 0) => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });
const line = (x1, y1, x2, y2, c = C.grid, o = '') => `<line x1='${x1.toFixed(1)}' x2='${x2.toFixed(1)}' y1='${y1.toFixed(1)}' y2='${y2.toFixed(1)}' stroke='${c}' ${o}/>`;
const rect = (x, y, w, h, f, o = '') => `<rect x='${x.toFixed(1)}' y='${y.toFixed(1)}' width='${Math.max(0, w).toFixed(1)}' height='${h.toFixed(1)}' fill='${f}' ${o}/>`;
const dot = (x, y, r, f, o = `stroke='#fff' stroke-width='1.5'`) => `<circle cx='${x.toFixed(1)}' cy='${y.toFixed(1)}' r='${r}' fill='${f}' ${o}/>`;
const write = (name, w, h, title, sub, body, src) => {
  writeFileSync(resolve(OUT, name), `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}' font-family='Segoe UI, Helvetica, Arial, sans-serif'><title>${esc(title)}</title>` +
    rect(0, 0, w, h, '#ffffff') + t(24, 26, title, { size: 16, fill: C.ink, weight: 600 }) + t(24, 46, sub, { size: 12 }) + body +
    t(24, h - 10, `Kaynak: ${src ?? 'YUVA hesabı; Konya BB açık veri (CC BY 4.0), © OpenStreetMap katkıcıları (ODbL).'} Veri sürümü ${sum.dataVersion}.`, { size: 10 }) + '</svg>');
  console.log(name);
};
const CATS = ['HEALTH_EMERGENCY', 'TRANSPORT', 'EDUCATION_SOCIAL', 'GREEN_ENVIRONMENT', 'DAILY_NEEDS'];
const CT = { HEALTH_EMERGENCY: 'Sağlık ve acil', TRANSPORT: 'Ulaşım', EDUCATION_SOCIAL: 'Eğitim', GREEN_ENVIRONMENT: 'Yeşil alan', DAILY_NEEDS: 'Günlük ihtiyaç' };
const TT = { hospital: 'Hastane', family_health_center: 'Aile sağlığı merkezi', pharmacy: 'Eczane', emergency_station: 'Acil/itfaiye istasyonu', transit_stop: 'Durak (tümü)',
  frequent_transit_stop: 'Sık seferli durak', primary_school: 'İlkokul', middle_school: 'Ortaokul', high_school: 'Lise', park: 'Park', playground: 'Çocuk oyun alanı', grocery: 'Market', street_market: 'Semt pazarı', banking: 'Banka/ATM' };
const KN = ['Kent içi: dengeli yüksek erişim', 'Kent çeperi: sağlık ve günlük ihtiyaç sınırlı'];
const qt = (a, p) => { const s = [...a].sort((x, y) => x - y); const i = p * (s.length - 1); const l = Math.floor(i); return s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l); };

{ // 1) Ham özellik: en yakın mesafe dağılımı ve eşikler
  const W = 900, L = 190, R = 40, top = 92, rh = 30, H = top + 14 * rh + 62;
  const x = (m) => L + ((Math.log10(Math.max(m, 30)) - Math.log10(30)) / (Math.log10(20000) - Math.log10(30))) * (W - L - R);
  let b = '';
  for (const g of [50, 100, 250, 500, 1000, 2500, 5000, 10000]) b += line(x(g), top - 6, x(g), top + 14 * rh) + t(x(g), top + 14 * rh + 16, `${num(g)} m`, { anchor: 'middle' });
  const okF = feat.filter((f) => ok.some((o) => o.neighborhoodId === f.neighborhoodId));
  sum.thresholds.forEach((s, i) => {
    const y = top + i * rh + rh / 2, d = okF.map((f) => +f[`${s.type}_medianM`]);
    b += t(L - 10, y + 4, TT[s.type], { anchor: 'end', fill: C.ink });
    b += line(x(qt(d, 0.1)), y, x(qt(d, 0.9)), y, C.line, `stroke-width='2'`) + rect(x(qt(d, 0.25)), y - 6, x(qt(d, 0.75)) - x(qt(d, 0.25)), 12, SEQ[1], `rx='3'`);
    b += dot(x(qt(d, 0.5)), y, 5, C.blue) + line(x(s.thresholdM), y - 12, x(s.thresholdM), y + 12, C.orange, `stroke-width='3'`);
  });
  b += rect(L, 64, 18, 10, SEQ[1]) + t(L + 24, 73, '%25–75', { fill: C.ink }) + dot(L + 96, 69, 5, C.blue) + t(L + 106, 73, 'Ortanca', { fill: C.ink }) + line(L + 170, 69, L + 190, 69, C.line, `stroke-width='2'`) + t(L + 196, 73, '%10–90', { fill: C.ink }) + line(L + 262, 62, L + 262, 76, C.orange, `stroke-width='3'`) + t(L + 270, 73, 'Erişim eşiği', { fill: C.ink });
  write('ozellik-dagilimlari.svg', W, H, 'En yakın hizmete mesafe (mahalle ortancası), 96 endeksli mahalle', 'Kuş uçuşu jeodezik mesafe, logaritmik ölçek. Eşiğin solunda kalan mahallelerde tipik konut noktası erişim içindedir.', b);
}
{ // 2) Korelasyon
  const W = 640, L = 150, top = 80, c = 84, H = top + 5 * c + 66;
  let b = '';
  CATS.forEach((a, i) => { b += t(L - 10, top + i * c + c / 2 + 4, CT[a], { anchor: 'end', fill: C.ink }) + t(L + i * c + c / 2, top + 5 * c + 18, CT[a], { anchor: 'middle', fill: C.ink });
    CATS.forEach((d, j) => { const r = sum.categoryCorrelation[a][d]; const k = r >= 0.9 ? 4 : r >= 0.8 ? 3 : r >= 0.7 ? 2 : r >= 0.6 ? 1 : 0;
      b += rect(L + j * c + 1, top + i * c + 1, c - 2, c - 2, SEQ[k]) + t(L + j * c + c / 2, top + i * c + c / 2 + 5, num(r, 2), { anchor: 'middle', size: 14, fill: k >= 3 ? '#fff' : C.ink }); }); });
  write('korelasyon.svg', W, H, 'Kategori puanları arasındaki Pearson korelasyonu (n = 96)', 'Tüm çiftler pozitif: merkezî mahalleler çoğu hizmette birlikte yüksektir.', b);
}
// Geometri
const geo = await q(`select n.id, n.name, ST_AsGeoJSON(ST_Transform(ST_SimplifyPreserveTopology(ST_Transform(b.geometry, 3035), 40), 4326), 5)::json g from neighborhood_boundaries b join neighborhoods n on n.id = b."neighborhoodId"
  join districts d on d.id = n."districtId" join cities c on c.id = d."cityId" where c.name = 'Konya' and d.name in ('Karatay', 'Meram', 'Selçuklu')`);
const proj = (bb, X, Y, w, h) => { const k = Math.cos((37.9 * Math.PI) / 180); const s = Math.min(w / ((bb[2] - bb[0]) * k), h / (bb[3] - bb[1])); return ([lon, lat]) => [X + (lon - bb[0]) * k * s, Y + (bb[3] - lat) * s]; };
const path = (g, p) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((poly) => poly.map((r) => 'M' + r.map((c) => p(c).map((v) => v.toFixed(1)).join(' ')).join('L') + 'Z').join('')).join('');
const byId = new Map(scores.map((s) => [s.neighborhoodId, s]));
const bb = [32.36, 37.775, 32.63, 38.055];
const mapFig = (name, title, sub, fill, legend) => {
  const W = 900, H = 860, p = proj(bb, 24, 64, 640, 750);
  const placed = []; let b = `<clipPath id='m'><rect x='24' y='64' width='${(p([bb[2], 0])[0] - 24).toFixed(1)}' height='750'/></clipPath><g clip-path='url(#m)'>`;
  for (const g of geo) b += `<path d='${path(g.g, p)}' fill='${fill(g.id)}' stroke='#ffffff' stroke-width='1'/>`;
  b += '</g>' + legend(p([bb[2], 0])[0] + 24, placed);
  b += (() => { const [x0] = p([bb[0], 0]); const k = p([bb[0] + 5 / (111.32 * Math.cos((37.9 * Math.PI) / 180)), 0])[0] - x0; return line(34, 806, 34 + k, 806, C.ink, `stroke-width='2'`) + t(34, 800, '5 km', { fill: C.ink }); })();
  write(name, W, H, title, sub, b);
};
const cls = (s) => (s >= 80 ? 4 : s >= 60 ? 3 : s >= 40 ? 2 : s >= 20 ? 1 : 0);
const LAB = ['Çok sınırlı (0–20)', 'Sınırlı (20–40)', 'Orta (40–60)', 'İyi (60–80)', 'Çok iyi (80–100)'];
mapFig('harita-endeks.svg', 'Yaşam ve hizmet erişim endeksi: Konya kent merkezi', 'Resmî güvenlik sınıfı değildir. Gri mahallede veri kapsamı tam doğrulanamadığından endeks yoktur (düşük puan demek değildir).',
  (id) => { const s = byId.get(id); return s?.overallScore ? SEQ[cls(+s.overallScore)] : NODATA; },
  (x) => LAB.map((l, i) => rect(x, 90 + (4 - i) * 24, 16, 16, SEQ[i]) + t(x + 24, 103 + (4 - i) * 24, `${l}: ${ok.filter((o) => cls(+o.overallScore) === i).length}`, { fill: C.ink, size: 12 })).join('') + rect(x, 90 + 5 * 24, 16, 16, NODATA, `stroke='${C.line}'`) + t(x + 24, 103 + 5 * 24, 'Kısmi veri (endeks yok)', { fill: C.ink, size: 12 }));
const clu = new Map(model.assignments.map((a) => [a.neighborhoodId, a.cluster]));
const KC = [C.blue, C.orange];
mapFig('harita-kume.svg', 'K-Means erişim profilleri (k = 2)', 'Küme numarası sıralı bir sınıf değildir; girdi yalnız beş kategori puanıdır, konum kullanılmamıştır.',
  (id) => (clu.has(id) ? KC[clu.get(id)] : NODATA), (x) => KN.map((l, i) => rect(x, 90 + i * 44, 16, 16, KC[i]) + t(x + 24, 103 + i * 44, l.split(':')[0] + ` (${model.clusters[i].size})`, { fill: C.ink, size: 12 }) + t(x + 24, 118 + i * 44, l.split(': ')[1], { size: 10 })).join('') + rect(x, 178, 16, 16, NODATA, `stroke='${C.line}'`) + t(x + 24, 191, 'Kısmi veri (modelde yok)', { fill: C.ink, size: 12 }));

{ // 3) Örnekleme şeması: Harmancık, ASM 500 m
  const s = scores.find((r) => r.name === 'Harmancık');
  const [{ g, ext }] = await q(`select ST_AsGeoJSON(geometry, 6)::json g, array[ST_XMin(geometry), ST_YMin(geometry), ST_XMax(geometry), ST_YMax(geometry)] ext from neighborhood_boundaries where "neighborhoodId" = $1`, [s.neighborhoodId]);
  const pad = 0.006, B = [ext[0] - pad, ext[1] - pad, ext[2] + pad, ext[3] + pad], p = proj(B, 24, 64, 560, 560);
  const right = p([B[2], 0])[0], bot = p([0, B[1]])[1];
  const pts = readFileSync(`${PROC}/sample-points.csv`, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',')).filter((r) => r[0] === s.neighborhoodId);
  const d = await q(`select (select min(ST_Distance(x.location, ST_SetSRID(ST_MakePoint(a, b), 4326)::geography)) from neighborhood_scoring_services x where x."scoringType" = 'family_health_center') d from unnest($1::float8[], $2::float8[]) with ordinality u(a, b, o) order by o`, [pts.map((r) => +r[1]), pts.map((r) => +r[2])]);
  const asm = await q(`select ST_X(location::geometry) x, ST_Y(location::geometry) y, ST_AsGeoJSON(ST_Buffer(location, 500)::geometry, 6)::json c from neighborhood_scoring_services where "scoringType" = 'family_health_center' and ST_Intersects(ST_Buffer(location, 500)::geometry, ST_MakeEnvelope($1, $2, $3, $4, 4326))`, B);
  const cov = d.filter((r) => r.d <= 500).length;
  let b = `<clipPath id='s'><rect x='24' y='64' width='${(right - 24).toFixed(1)}' height='${(bot - 64).toFixed(1)}'/></clipPath><g clip-path='url(#s)'>` + rect(24, 64, right - 24, bot - 64, '#fafafa');
  b += `<path d='${path(g, p)}' fill='#ffffff' stroke='${C.ink}' stroke-width='1.5'/>`;
  for (const a of asm) b += `<path d='${path(a.c, p)}' fill='${C.green}' fill-opacity='0.12' stroke='${C.green}' stroke-width='1.2'/>`;
  pts.forEach((r, i) => { b += dot(...p([+r[1], +r[2]]), 4, d[i].d <= 500 ? C.blue : C.orange, `stroke='#fff' stroke-width='1'`); });
  for (const a of asm) { const [x, y] = p([a.x, a.y]); b += `<rect x='${(x - 5).toFixed(1)}' y='${(y - 5).toFixed(1)}' width='10' height='10' fill='${C.green}' stroke='#fff' stroke-width='1.5'/>`; }
  b += '</g>';
  const X = right + 20;
  b += dot(X + 6, 92, 5, C.blue) + t(X + 20, 96, `500 m içinde: ${cov} nokta`, { fill: C.ink, size: 12 }) + dot(X + 6, 116, 5, C.orange) + t(X + 20, 120, `500 m dışında: ${pts.length - cov} nokta`, { fill: C.ink, size: 12 }) + rect(X + 1, 135, 10, 10, C.green) + t(X + 20, 144, 'ASM ve 500 m çevresi', { fill: C.ink, size: 12 });
  b += t(X, 184, `ASM hizmet puanı = 100 × ${cov} / ${pts.length}`, { fill: C.ink, size: 12, weight: 600 }) + t(X, 202, `= ${num((100 * cov) / pts.length, 1)}`, { fill: C.ink, size: 12, weight: 600 });
  b += t(X, 232, 'Noktalar yalnız yerleşim alanındadır;') + t(X, 247, 'boş araziye nokta düşmez.') + t(X, 272, 'Sınır dışındaki ASM de sayılır.');
  write('ornekleme-semasi.svg', Math.round(X + 250), Math.round(bot + 40), 'Örnekleme ızgarası ve erişim: Harmancık (Meram), aile sağlığı merkezi', '250 m ızgara; 20 noktadan azsa adım yarılanır.', b);
  if (Math.abs((100 * cov) / pts.length - +s.svc_family_health_center) > 0.01) throw new Error('şema puanı sonuçla uyuşmuyor');
}
{ // 4) Kategori dağılımı
  const W = 900, L = 150, R = 40, top = 72, rh = 62, H = top + 5 * rh + 58, x = (v) => L + (v / 100) * (W - L - R);
  let b = '';
  for (const g of [0, 20, 40, 60, 80, 100]) b += line(x(g), top, x(g), top + 5 * rh) + t(x(g), top + 5 * rh + 16, String(g), { anchor: 'middle' });
  CATS.forEach((c, i) => { const v = ok.map((o) => +o[c]), y = top + i * rh + rh / 2; b += t(L - 10, y + 4, CT[c], { anchor: 'end', fill: C.ink });
    v.forEach((a, k) => { b += dot(x(a), y + (((k * 37) % 29) - 14), 3.2, C.blue, `fill-opacity='0.35'`); }); b += line(x(qt(v, 0.5)), y - 20, x(qt(v, 0.5)), y + 20, C.orange, `stroke-width='3'`) + t(x(qt(v, 0.5)) - 6, y - 18, num(qt(v, 0.5), 1), { fill: C.ink, anchor: 'end', weight: 600 }); });
  write('kategori-dagilimlari.svg', W, H, 'Kategori puanlarının dağılımı (n = 96 mahalle)', 'Her nokta bir mahalle; turuncu çizgi ortanca. Dikey saçılma yalnız okunurluk içindir.', b);
}
{ // 5) Endeks dağılımı
  const W = 900, L = 60, R = 30, top = 80, h = 260, H = top + h + 70, v = ok.map((o) => +o.overallScore), bins = Array(20).fill(0);
  v.forEach((a) => bins[Math.min(19, Math.floor(a / 5))]++); const mx = Math.max(...bins), bw = (W - L - R) / 20; let b = '';
  for (let g = 0; g <= mx; g += 5) b += line(L, top + h - (g / mx) * h, W - R, top + h - (g / mx) * h) + t(L - 8, top + h - (g / mx) * h + 4, String(g), { anchor: 'end' });
  bins.forEach((n, i) => { b += rect(L + i * bw + 1, top + h - (n / mx) * h, bw - 2, (n / mx) * h, SEQ[Math.floor(i / 4)], `rx='2'`); if (n) b += t(L + i * bw + bw / 2, top + h - (n / mx) * h - 5, String(n), { anchor: 'middle', fill: C.ink }); });
  ['Çok sınırlı', 'Sınırlı', 'Orta düzey', 'İyi', 'Çok iyi'].forEach((l, i) => { b += t(L + (i * 4 + 2) * bw, top + h + 34, l, { anchor: 'middle', fill: C.ink, size: 12 }); });
  for (let g = 0; g <= 100; g += 20) b += t(L + (g / 5) * bw, top + h + 16, String(g), { anchor: 'middle' });
  write('endeks-dagilimi.svg', W, H, 'Yaşam ve hizmet erişim endeksi dağılımı (n = 96 mahalle)', `Ortanca ${num(sum.overall.median, 1)}; en düşük ${num(sum.overall.min, 1)}, en yüksek ${num(sum.overall.max, 1)}. Dikey eksen: mahalle sayısı.`, b);
}
{ // 6) Örnek mahalleler
  const names = ['Nişantaş', 'Sancak', 'Harmancık', 'Horozluhan', 'Fevziçakmak', 'Erler'], W = 960, L = 130, top = 88, pw = 158, rh = 44, H = top + names.length * rh + 44; let b = '';
  CATS.forEach((c, j) => { b += t(L + j * pw + 4, top - 12, CT[c], { fill: C.ink, size: 12, weight: 600 }); });
  names.forEach((n, i) => { const s = ok.find((o) => o.name === n); if (!s) throw new Error(n); const y = top + i * rh; b += t(L - 12, y + 18, n, { anchor: 'end', fill: C.ink, size: 12 }) + t(L - 12, y + 32, `endeks ${num(s.overallScore, 1)}`, { anchor: 'end', size: 10 });
    CATS.forEach((c, j) => { const x0 = L + j * pw + 4; b += rect(x0, y + 10, pw - 52, 14, '#f1f1f1', `rx='3'`) + rect(x0, y + 10, ((pw - 52) * +s[c]) / 100, 14, C.blue, `rx='3'`) + t(x0 + pw - 46, y + 21, num(s[c], 0), { fill: C.ink }); }); });
  write('ornek-mahalleler.svg', W, H, 'Seçilmiş mahallelerde kategori puanları', 'Yüksek, orta ve düşük erişim örnekleri; aynı endeks farklı kategori bileşimlerinden oluşabilir.', b);
}
{ // 7) Silhouette ve dirsek
  const e = km.experiments.filter((r) => r.features === 'category_scores' && r.scaler === 'robust'), W = 900, H = 400, top = 96, h = 220; let b = '';
  const panel = (X, title, series, mx, fmt) => { const w = 350, x = (k) => X + ((k - 2) / 4) * w, y = (v) => top + h - (v / mx) * h; b += t(X - 10, top - 18, title, { fill: C.ink, size: 12, weight: 600 });
    for (let i = 0; i <= 4; i++) b += line(X, y((mx * i) / 4), X + w, y((mx * i) / 4)) + t(X - 8, y((mx * i) / 4) + 4, fmt((mx * i) / 4), { anchor: 'end' });
    for (let k = 2; k <= 6; k++) b += t(x(k), top + h + 18, `k=${k}`, { anchor: 'middle' });
    for (const s of series) { b += `<polyline fill='none' stroke='${s.c}' stroke-width='2' ${s.d ?? ''} points='${e.map((r) => `${x(r.k).toFixed(1)},${y(r[s.f]).toFixed(1)}`).join(' ')}'/>`; e.forEach((r) => { b += dot(x(r.k), y(r[s.f]), 4, s.c) + (s.lab ? t(x(r.k), y(r[s.f]) - 10, fmt(r[s.f]), { anchor: 'middle', fill: C.ink }) : ''); }); } };
  panel(70, 'Silhouette (yüksek iyi)', [{ f: 'silhouette', c: C.blue, lab: 1 }, { f: 'nullSilhouetteP95', c: C.orange, d: `stroke-dasharray='5 4'` }], 0.8, (v) => num(v, 2));
  panel(520, 'Küme içi kareler toplamı (dirsek)', [{ f: 'inertia', c: C.blue, lab: 1 }], 200, (v) => num(v));
  b += line(70, 356, 90, 356, C.blue, `stroke-width='2'`) + t(96, 360, 'Gerçek veri', { fill: C.ink }) + line(180, 356, 200, 356, C.orange, `stroke-width='2' stroke-dasharray='5 4'`) + t(206, 360, 'Kümesiz (tek Gauss) referansın %95 sınırı', { fill: C.ink });
  write('silhouette-dirsek.svg', W, H, 'Küme sayısı seçimi: beş kategori puanı, RobustScaler', 'k=2 en yüksek Silhouette değerini verir ve tohum/alt örneklem kararlılığı en yüksektir.', b);
}
{ // 8) Küme merkezleri
  const W = 900, L = 150, R = 60, top = 92, rh = 56, H = top + 5 * rh + 56, x = (v) => L + (v / 100) * (W - L - R); let b = '';
  for (const g of [0, 25, 50, 75, 100]) b += line(x(g), top, x(g), top + 5 * rh) + t(x(g), top + 5 * rh + 16, String(g), { anchor: 'middle' });
  CATS.forEach((c, j) => { b += t(L - 10, top + j * rh + 32, CT[c], { anchor: 'end', fill: C.ink }); model.clusters.forEach((k, i) => { const v = k.centerScores[model.featureOrder.indexOf(c)]; b += rect(L, top + j * rh + 10 + i * 18, x(v) - L, 16, KC[i], `rx='3'`) + t(x(v) + 6, top + j * rh + 22 + i * 18, num(v, 1), { fill: C.ink }); }); });
  KN.forEach((l, i) => { b += rect(L + i * 260, 64, 12, 12, KC[i]) + t(L + 18 + i * 260, 74, `${l} (${model.clusters[i].size})`, { fill: C.ink }); });
  write('kume-merkezleri.svg', W, H, 'Küme merkezleri (kategori puanı)', 'En büyük farklar sağlık ve günlük ihtiyaçta; ulaşım farkı en küçüktür.', b);
}
{ // 9) PCA
  const W = 900, H = 560, A = model.assignments, xs = A.map((a) => a.pc[0]), ys = A.map((a) => a.pc[1]), X0 = Math.min(...xs) - 0.3, X1 = Math.max(...xs) + 0.3, Y0 = Math.min(...ys) - 0.3, Y1 = Math.max(...ys) + 0.3;
  const x = (v) => 70 + ((v - X0) / (X1 - X0)) * 790, y = (v) => 490 - ((v - Y0) / (Y1 - Y0)) * 390; let b = line(x(0), 100, x(0), 490) + line(70, y(0), 860, y(0));
  for (const a of A) b += dot(x(a.pc[0]), y(a.pc[1]), 5, KC[a.cluster]);
  for (const n of ['Erler', 'Saraçoğlu', 'Çatalhüyük', 'Horozluhan']) { const a = A.find((z) => z.name === n); if (a) { const rt = x(a.pc[0]) > 740; b += t(x(a.pc[0]) + (rt ? -8 : 8), y(a.pc[1]) - 7, n, { fill: C.ink, anchor: rt ? 'end' : 'start' }); } }
  b += t(465, 514, `1. bileşen (varyansın %${num(100 * model.pca.explained[0], 1)}’i)`, { anchor: 'middle', fill: C.ink }) + t(70, 92, `2. bileşen (%${num(100 * model.pca.explained[1], 1)})`, { fill: C.ink });
  KN.forEach((l, i) => { b += dot(76 + i * 270, 68, 5, KC[i]) + t(86 + i * 270, 72, l, { fill: C.ink }); });
  write('pca-kumeler.svg', W, H, 'Mahallelerin temel bileşen düzlemindeki dağılımı', 'Ayrışma tek eksende (genel erişim düzeyi); kümeler arasında keskin boşluk yoktur.', b);
}
{ // 10) Duyarlılık
  const N = { 'grid:settlement-100': 'Izgara 100 m', 'grid:settlement-500': 'Izgara 500 m', 'grid:area-250': 'Alan ağırlıklı örnekleme', 'threshold:-20%': 'Tüm eşikler −%20', 'threshold:+20%': 'Tüm eşikler +%20', 'threshold:family_health_center=1000': 'ASM eşiği 1.000 m',
    'threshold:grocery=500': 'Market eşiği 500 m', 'threshold:transit=400': 'Durak eşiği 400 m', 'threshold:green=300': 'Yeşil alan eşiği 300 m', 'weight:HEALTH_EMERGENCY=40%': 'Sağlık ağırlığı %40', 'weight:TRANSPORT=40%': 'Ulaşım ağırlığı %40',
    'weight:EDUCATION_SOCIAL=40%': 'Eğitim ağırlığı %40', 'weight:GREEN_ENVIRONMENT=40%': 'Yeşil alan ağırlığı %40', 'weight:DAILY_NEEDS=40%': 'Günlük ihtiyaç ağırlığı %40', 'duplicates:pending-excluded': 'Belirsiz tekrarlar çıkarıldı' };
  const K = Object.keys(N), W = 940, L = 200, top = 84, rh = 26, H = top + K.length * rh + 40, mx = 10; let b = t(L, top - 12, 'Ortalama mutlak puan değişimi', { fill: C.ink, weight: 600 }) + t(660, top - 12, 'Sıra korelasyonu', { fill: C.ink, weight: 600 }) + t(800, top - 12, 'Sınıfı değişen (96’da)', { fill: C.ink, weight: 600 });
  K.forEach((k, i) => { const s = sum.sensitivity[k], y = top + i * rh; b += t(L - 10, y + 15, N[k], { anchor: 'end', fill: C.ink }) + rect(L, y + 5, (s.meanAbsChange / mx) * 400, 14, C.blue, `rx='3'`) + t(L + (s.meanAbsChange / mx) * 400 + 6, y + 16, num(s.meanAbsChange, 2), { fill: C.ink }) + t(700, y + 16, num(s.spearman, 3), { fill: C.ink, anchor: 'end' }) + t(840, y + 16, String(s.classChanges), { fill: C.ink, anchor: 'end' }); });
  write('duyarlilik.svg', W, H, 'Duyarlılık: puan, sıralama ve sınıf ne kadar değişiyor?', 'Temel çözüm: 250 m yerleşim ızgarası, eşit ağırlık. Sıralama her senaryoda kararlı, mutlak puan eşiklere duyarlıdır.', b);
}
{ // 11) İncelenen beş mahalle: hizmet dağılımı
  const N = [['Kalenderhane', 'yüksek'], ['Erler', 'düşük'], ['Kozağaç', 'karma'], ['Horozluhan', 'komşudan hizmet'], ['Acıdort', 'kırsal, kısmi veri']];
  const all = readFileSync(`${PROC}/sample-points.csv`, 'utf8').trim().split('\n').slice(1).map((l) => l.split(','));
  const pw = 300, W = 24 + 3 * (pw + 16), H = 96 + 2 * 380 + 20; let b = rect(24, 60, 10, 10, '#d9d9d9') + t(40, 69, 'Örnek konut noktası', { fill: C.ink }) + dot(174, 65, 4, C.blue) + t(184, 69, 'Mahalle içindeki hizmet', { fill: C.ink }) + dot(330, 65, 4, C.orange) + t(340, 69, 'Sınır dışındaki hizmet (erişime sayılır)', { fill: C.ink });
  for (let i = 0; i < N.length; i++) {
    const s = scores.find((r) => r.name === N[i][0]), X = 24 + (i % 3) * (pw + 16), Y = 112 + Math.floor(i / 3) * 380;
    const [{ g, e }] = await q(`select ST_AsGeoJSON(geometry, 6)::json g, array[ST_XMin(x), ST_YMin(x), ST_XMax(x), ST_YMax(x)] e from neighborhood_boundaries, lateral (select ST_Expand(ST_Extent(ST_SetSRID(ST_MakePoint(a, b), 4326))::geometry, 0.006) x from unnest($2::float8[], $3::float8[]) u(a, b)) z where "neighborhoodId" = $1`,
      [s.neighborhoodId, all.filter((r) => r[0] === s.neighborhoodId).map((r) => +r[1]), all.filter((r) => r[0] === s.neighborhoodId).map((r) => +r[2])]);
    const p = proj(e, X, Y, pw, 330), [x1, y1] = p([e[2], e[1]]);
    const pois = await q(`select ST_X(x.location::geometry) x, ST_Y(x.location::geometry) y, ST_Covers(b.geometry, x.location::geometry) own from neighborhood_scoring_services x, neighborhood_boundaries b where b."neighborhoodId" = $1 and x."scoringType" <> 'frequent_transit_stop' and ST_Intersects(x.location::geometry, ST_MakeEnvelope($2, $3, $4, $5, 4326))`, [s.neighborhoodId, ...e]);
    b += t(X, Y - 18, `${N[i][0]} (${N[i][1]})`, { fill: C.ink, size: 12, weight: 600 }) + t(X, Y - 4, s.overallScore ? `endeks ${num(s.overallScore, 1)}` : `endeks yok; olası aralık ${num(s.boundMin, 1)}–${num(s.boundMax, 1)}`);
    b += `<clipPath id='n${i}'><rect x='${X}' y='${Y}' width='${x1 - X}' height='${y1 - Y}'/></clipPath><g clip-path='url(#n${i})'>` + rect(X, Y, x1 - X, y1 - Y, '#fafafa') + `<path d='${path(g, p)}' fill='#fff' stroke='${C.ink}' stroke-width='1.5'/>`;
    for (const r of all.filter((r) => r[0] === s.neighborhoodId)) { const [x, y] = p([+r[1], +r[2]]); b += rect(x - 3, y - 3, 6, 6, '#d9d9d9'); }
    for (const o of pois) b += dot(...p([o.x, o.y]), 3, o.own ? C.blue : C.orange, `stroke='#fff' stroke-width='0.7'`);
    b += '</g>';
  }
  write('incelenen-mahalleler.svg', W, H, 'İncelenen mahallelerde puanlanan hizmetlerin dağılımı', 'Panellerin ölçeği farklıdır; her panel örnek noktaların çevresini gösterir.', b);
}
await db.end();
