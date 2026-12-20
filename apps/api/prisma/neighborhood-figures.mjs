// FAZ 7 / Paket 1 — Güvenli Muhit veri hazırlama raporunun şekilleri.
// Girdi: neighborhood-eda.mjs çıktısı (eda-after.json) ve boş model
// kalibrasyon çıktısı (dedup-calibration-null-model.txt). Çıktı: SVG.
// Veritabanına bağlanmaz; yalnız dosya okur/yazar. Bağımlılık yok.
//
// node prisma/neighborhood-figures.mjs --eda=<eda-after.json> --calib=<txt> --out=<klasör>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const eda = JSON.parse(readFileSync(arg('eda', '../../yuvaveriler/reports/faz7-paket1/eda-after.json'), 'utf8'));
const calibTxt = readFileSync(arg('calib', '../../yuvaveriler/reports/faz7-paket1/dedup-calibration-null-model.txt'), 'utf8');
const OUT = arg('out', '../../docs/figures/faz7-paket1');
mkdirSync(OUT, { recursive: true });

// FAZ 6 şekilleriyle aynı görsel dil.
const C = { blue: '#257de0', orange: '#f47230', green: '#00b894', ink: '#191919', muted: '#666666', grid: '#e6e6e6', line: '#b3b3b3' };
const FONT = "font-family='Segoe UI, Helvetica, Arial, sans-serif'";
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;');
const t = (x, y, s, o = {}) =>
  `<text x='${x.toFixed(1)}' y='${y.toFixed(1)}' font-size='${o.size ?? 11}' fill='${o.fill ?? C.muted}' text-anchor='${o.anchor ?? 'start'}' font-weight='${o.weight ?? 'normal'}'>${esc(s)}</text>`;
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toLocaleString('tr-TR', { maximumFractionDigits: n >= 10000 ? 0 : 1 })} bin` : String(n));
const num = (n) => Number(n).toLocaleString('tr-TR');
function svg(w, h, title, sub, body) {
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}' ${FONT}><title>${esc(title)}</title>` +
    `<rect width='${w}' height='${h}' fill='#ffffff'/>` + t(24, 26, title, { size: 16, fill: C.ink, weight: 600 }) +
    t(24, 46, sub, { size: 12 }) + body + '</svg>';
}
function legend(x, y, items) {
  let out = '';
  let cx = x;
  for (const it of items) {
    out += it.dash
      ? `<line x1='${cx}' x2='${cx + 18}' y1='${y - 4}' y2='${y - 4}' stroke='${it.color}' stroke-width='2' stroke-dasharray='${it.dash}'/>`
      : `<rect x='${cx}' y='${y - 10}' width='12' height='12' rx='2' fill='${it.color}'/>`;
    out += t(cx + (it.dash ? 24 : 18), y, it.label, { size: 12, fill: C.ink });
    cx += (it.dash ? 30 : 24) + it.label.length * 7.2 + 14;
  }
  return out;
}
const write = (name, s) => {
  writeFileSync(join(OUT, name), s);
  console.log(name, s.length);
};

const CAT_TR = {
  HEALTH_EMERGENCY: 'Sağlık ve acil',
  TRANSPORT: 'Ulaşım',
  EDUCATION_SOCIAL: 'Eğitim ve sosyal',
  GREEN_ENVIRONMENT: 'Yeşil alan ve çevre',
  DAILY_NEEDS: 'Günlük ihtiyaç',
  NOT_IN_INDEX: 'Endeks dışı',
};
const INDEX_CATS = ['HEALTH_EMERGENCY', 'TRANSPORT', 'EDUCATION_SOCIAL', 'GREEN_ENVIRONMENT', 'DAILY_NEEDS'];

// 1) Ulusal ham kategori: ham kayıt ve tekilleştirme sonrası kanonik kayıt (log ölçek).
{
  const rows = eda.national.byCategory.filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  const W = 900, rowH = 22, top = 92, left = 170, right = 120, H = top + rows.length * rowH + 40;
  const max = Math.log10(Math.max(...rows.map((r) => r.n)) * 1.2);
  const x = (v) => left + (Math.log10(Math.max(v, 1)) / max) * (W - left - right);
  let b = '';
  for (const tick of [1, 10, 100, 1000, 10000, 100000]) {
    if (Math.log10(tick) > max) continue;
    b += `<line x1='${x(tick)}' x2='${x(tick)}' y1='${top - 6}' y2='${top + rows.length * rowH}' stroke='${C.grid}'/>`;
    b += t(x(tick), top + rows.length * rowH + 16, fmt(tick), { anchor: 'middle' });
  }
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    b += t(left - 8, y + 14, r.category, { anchor: 'end', fill: C.ink });
    b += `<rect x='${left}' y='${y + 3}' width='${(x(r.n) - left).toFixed(1)}' height='7' rx='2' fill='${C.blue}'/>`;
    b += `<rect x='${left}' y='${y + 12}' width='${(x(r.canonical) - left).toFixed(1)}' height='7' rx='2' fill='${C.orange}'/>`;
    b += t(x(r.n) + 6, y + 14, `${num(r.n)} → ${num(r.canonical)}`, { fill: C.ink });
  });
  b += legend(left, 76, [{ color: C.blue, label: 'Ham kayıt' }, { color: C.orange, label: 'Kanonik (tekilleştirme sonrası)' }]);
  write('ulusal-kategori-ham-kanonik.svg', svg(W, H, 'Türkiye geneli POI: ham kayıt ve kanonik kayıt (kategori bazında)',
    'Logaritmik ölçek. Fark büyük ölçüde area/2N ↔ way/N kimlik tekrarından gelir; hiçbir kayıt silinmedi.', b));
}

// 2) Pilot: analiz kategorisi × ilçe (kanonik, mahalle poligonu içinde).
{
  const by = {};
  for (const r of eda.pilot.poisByDistrict) (by[r.analysisCategory] ??= {})[r.district] = r.n;
  const D = [['Karatay', C.blue], ['Meram', C.orange], ['Selçuklu', C.green]];
  const W = 900, H = 380, left = 170, top = 90, groupH = 48, right = 80;
  const max = Math.max(...Object.values(by).flatMap((o) => Object.values(o)));
  const x = (v) => left + (v / (max * 1.08)) * (W - left - right);
  let b = '';
  for (let tick = 0; tick <= max; tick += 500) {
    b += `<line x1='${x(tick)}' x2='${x(tick)}' y1='${top - 6}' y2='${top + INDEX_CATS.length * groupH}' stroke='${C.grid}'/>`;
    b += t(x(tick), top + INDEX_CATS.length * groupH + 16, num(tick), { anchor: 'middle' });
  }
  INDEX_CATS.forEach((c, i) => {
    const y = top + i * groupH;
    b += t(left - 8, y + 24, CAT_TR[c], { anchor: 'end', fill: C.ink });
    D.forEach(([d, col], j) => {
      const v = by[c]?.[d] ?? 0;
      b += `<rect x='${left}' y='${y + 4 + j * 13}' width='${Math.max(x(v) - left, 1).toFixed(1)}' height='11' rx='2' fill='${col}'/>`;
      b += t(x(v) + 5, y + 13 + j * 13, num(v), { size: 10, fill: C.ink });
    });
  });
  b += legend(left, 74, D.map(([d, col]) => ({ color: col, label: d })));
  write('pilot-analiz-kategorileri.svg', svg(W, H, 'Konya pilotu: beş erişim kategorisinde kanonik hizmet noktası sayısı',
    'Mahalle poligonu içinde kalan, tekilleştirme sonrası (isCanonical) kayıtlar; OSM + Konya BB açık veri.', b));
}

// 3) Tekrar tespiti kalibrasyonu: mesafe sınıfına göre "aynı ad" oranı.
{
  const rows = calibTxt.split(/\r?\n/).map((l) => l.split('|').map((s) => s.trim()))
    .filter((c) => c.length === 6 && /^[a-f] /.test(c[0]))
    .map(([bin, nva, uniq, pairs, same, pct]) => ({ bin: bin.slice(2), nva: nva === 't', uniq: uniq === 't', pairs: +pairs, pct: +pct }));
  const bins = [...new Set(rows.map((r) => r.bin))];
  const series = [
    { nva: true, uniq: true, color: C.blue, dash: null, label: 'Nokta↔alan, ayırt edici ad' },
    { nva: true, uniq: false, color: C.blue, dash: '5 4', label: 'Nokta↔alan, genel ad' },
    { nva: false, uniq: true, color: C.orange, dash: null, label: 'Aynı öğe sınıfı, ayırt edici ad' },
    { nva: false, uniq: false, color: C.orange, dash: '5 4', label: 'Aynı öğe sınıfı, genel ad' },
  ];
  const W = 900, H = 400, left = 64, right = 210, top = 96, bottom = 330;
  const x = (i) => left + (i / (bins.length - 1)) * (W - left - right);
  const y = (v) => bottom - (v / 60) * (bottom - top);
  let b = '';
  for (let v = 0; v <= 60; v += 10) {
    b += `<line x1='${left}' x2='${W - right}' y1='${y(v)}' y2='${y(v)}' stroke='${C.grid}'/>` + t(left - 8, y(v) + 4, `%${v}`, { anchor: 'end' });
  }
  bins.forEach((bn, i) => (b += t(x(i), bottom + 18, `${bn} m`, { anchor: 'middle' })));
  // Eşik bantları: ≤50 m KESİN (ayırt edici ad, nokta↔alan), 50–100 m OLASI.
  b += `<line x1='${(x(2) + x(3)) / 2}' x2='${(x(2) + x(3)) / 2}' y1='${top}' y2='${bottom}' stroke='${C.line}' stroke-dasharray='2 3'/>`;
  b += t((x(2) + x(3)) / 2 + 4, top + 12, '50 m: kesin eşiği', { size: 10 });
  b += `<line x1='${(x(3) + x(4)) / 2}' x2='${(x(3) + x(4)) / 2}' y1='${top}' y2='${bottom}' stroke='${C.line}' stroke-dasharray='2 3'/>`;
  b += t((x(3) + x(4)) / 2 + 4, top + 26, '100 m: arama sınırı', { size: 10 });
  for (const s of series) {
    const pts = bins.map((bn, i) => [x(i), y(rows.find((r) => r.bin === bn && r.nva === s.nva && r.uniq === s.uniq)?.pct ?? 0)]);
    b += `<polyline fill='none' stroke='${s.color}' stroke-width='2' ${s.dash ? `stroke-dasharray='${s.dash}'` : ''} points='${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}'/>`;
    for (const [px, py] of pts) b += `<circle cx='${px.toFixed(1)}' cy='${py.toFixed(1)}' r='4' fill='${s.color}' stroke='#fff' stroke-width='2'/>`;
    const last = pts[0];
    if (s.uniq) b += t(last[0] + 8, last[1] - 6, `%${rows.find((r) => r.bin === bins[0] && r.nva === s.nva && r.uniq === s.uniq).pct.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`, { size: 10, fill: C.ink });
  }
  let ly = top + 4;
  for (const s of series) {
    b += `<line x1='${W - right + 16}' x2='${W - right + 36}' y1='${ly}' y2='${ly}' stroke='${s.color}' stroke-width='2' ${s.dash ? `stroke-dasharray='${s.dash}'` : ''}/>`;
    b += t(W - right + 42, ly + 4, s.label, { size: 11, fill: C.ink });
    ly += 22;
  }
  b += t(W - right + 16, ly + 14, '200–500 m sınıfı = tesadüf', { size: 10 });
  b += t(W - right + 16, ly + 28, 'tabanı (boş model).', { size: 10 });
  write('tekrar-kalibrasyon.svg', svg(W, H, 'Tekrar tespiti eşikleri: aynı kategorideki komşu çiftlerde aynı ad oranı',
    'Türkiye geneli, area/2N kimlik tekrarı hariç; tesadüfi eşleşme tabanı 200–500 m sınıfından okunur.', b));
}

// Harita yardımcıları (eşdikdörtgen; enlem kosinüsüyle).
function projector(features, W, H, pad = 10) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => (typeof c[0] === 'number' ? ((minX = Math.min(minX, c[0])), (maxX = Math.max(maxX, c[0])), (minY = Math.min(minY, c[1])), (maxY = Math.max(maxY, c[1]))) : c.forEach(walk));
  features.forEach((g) => walk(g.coordinates));
  const k = Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
  const s = Math.min((W - 2 * pad) / ((maxX - minX) * k), (H - 2 * pad) / (maxY - minY));
  const ox = (W - (maxX - minX) * k * s) / 2, oy = (H - (maxY - minY) * s) / 2;
  return (lon, lat) => [ox + (lon - minX) * k * s, oy + (maxY - lat) * s];
}
const pathOf = (g, p, dx = 0, dy = 0) => {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.map((poly) => poly.map((ring) => 'M' + ring.map(([lo, la]) => p(lo, la).map((v, i) => (v + (i ? dy : dx)).toFixed(1)).join(',')).join('L') + 'Z').join('')).join('');
};

// 4) Sınır kaynakları haritası.
{
  const W = 900, H = 640, mapTop = 64;
  const nb = eda.maps.neighborhoods, ds = eda.maps.districts;
  const p = projector(ds.map((d) => d.geom), W, H - mapTop - 40);
  let b = `<g transform='translate(0 ${mapTop})'>`;
  for (const n of nb) {
    const kbb = n.source !== 'OpenStreetMap';
    b += `<path d='${pathOf(n.geom, p)}' fill='${kbb ? C.orange : C.blue}' fill-opacity='${n.turu === 'KIRSAL MAHALLE' ? 0.35 : 0.7}' stroke='#ffffff' stroke-width='0.8'/>`;
  }
  for (const d of ds) b += `<path d='${pathOf(d.geom, p)}' fill='none' stroke='${C.ink}' stroke-width='1.6'/>`;
  for (const d of ds) {
    const ring = d.geom.type === 'Polygon' ? d.geom.coordinates[0] : d.geom.coordinates[0][0];
    const [cx, cy] = ring.reduce((a, c) => [a[0] + c[0] / ring.length, a[1] + c[1] / ring.length], [0, 0]);
    const [px, py] = p(cx, cy);
    b += t(px, py, d.name, { size: 14, fill: C.ink, weight: 600, anchor: 'middle' });
  }
  b += '</g>';
  const nOsm = nb.filter((n) => n.source === 'OpenStreetMap').length;
  b += legend(24, H - 16, [
    { color: C.blue, label: `OpenStreetMap (${nOsm}, ODbL)` },
    { color: C.orange, label: `Konya BB açık veri (${nb.length - nOsm}, CC BY 4.0)` },
  ]);
  b += t(W - 24, H - 16, 'Soluk ton: kırsal mahalle (eski köy)', { anchor: 'end' });
  write('pilot-sinir-kaynaklari.svg', svg(W, H, 'Pilot mahalle sınırlarının kaynağı (204/204)',
    'Karatay, Meram, Selçuklu. Eksik 55 sınır yalnız belediye poligonundan alındı; yapay poligon üretilmedi.', b));
}

// 5) Kategori başına POI küçük çoklu haritaları.
{
  const cols = 3, cellW = 296, cellH = 300, top = 64, W = cols * cellW + 12, H = top + 2 * cellH + 20;
  const ds = eda.maps.districts;
  const p = projector(ds.map((d) => d.geom), cellW - 16, cellH - 40, 6);
  let b = '';
  const counts = {};
  for (const pt of eda.maps.points) counts[pt.ac] = (counts[pt.ac] ?? 0) + 1;
  INDEX_CATS.forEach((c, i) => {
    const ox = 12 + (i % cols) * cellW, oy = top + Math.floor(i / cols) * cellH;
    b += t(ox + 4, oy + 16, `${CAT_TR[c]} (${num(counts[c] ?? 0)})`, { size: 13, fill: C.ink, weight: 600 });
    b += `<g transform='translate(${ox} ${oy + 26})'>`;
    for (const d of ds) b += `<path d='${pathOf(d.geom, p)}' fill='#f5f5f5' stroke='${C.line}' stroke-width='1'/>`;
    for (const pt of eda.maps.points) {
      if (pt.ac !== c) continue;
      const [px, py] = p(pt.x, pt.y);
      b += `<circle cx='${px.toFixed(1)}' cy='${py.toFixed(1)}' r='1.6' fill='${C.blue}' fill-opacity='0.75'/>`;
    }
    b += '</g>';
  });
  const ox = 12 + 2 * cellW, oy = top + cellH;
  b += t(ox + 4, oy + 40, 'Her nokta bir kanonik hizmet noktası.', { size: 12, fill: C.ink });
  b += t(ox + 4, oy + 58, 'Gri: ilçe sınırları (geoBoundaries, genelleştirilmiş).', { size: 12 });
  b += t(ox + 4, oy + 76, 'Kentsel çekirdekte yoğunlaşma, kırsal', { size: 12 });
  b += t(ox + 4, oy + 92, 'mahallelerde seyreklik beklenen bir örüntü;', { size: 12 });
  b += t(ox + 4, oy + 108, 'eksik veri ile gerçek yokluk ayrımı rapor §8.', { size: 12 });
  write('pilot-poi-haritalari.svg', svg(W, H, 'Pilot alanda kategori başına hizmet noktaları',
    'Kanonik kayıtlar, mahalle poligonu içinde; kaynak OSM (ODbL) + Konya BB açık veri (CC BY 4.0).', b));
}

// 6) Hiç hizmet noktası olmayan mahalle sayısı: kentsel / kırsal.
{
  const rows = INDEX_CATS.map((c) => {
    const nbh = eda.featureBase.byNeighborhood;
    const urban = nbh.filter((n) => n.turu !== 'KIRSAL MAHALLE');
    const rural = nbh.filter((n) => n.turu === 'KIRSAL MAHALLE');
    return { c, u0: urban.filter((n) => !n.counts[c]).length, uN: urban.length, r0: rural.filter((n) => !n.counts[c]).length, rN: rural.length };
  });
  const W = 900, H = 340, left = 170, right = 140, top = 90, groupH = 44;
  const x = (v) => left + v * (W - left - right);
  let b = '';
  for (let v = 0; v <= 1.0001; v += 0.25) {
    b += `<line x1='${x(v)}' x2='${x(v)}' y1='${top - 6}' y2='${top + rows.length * groupH}' stroke='${C.grid}'/>` +
      t(x(v), top + rows.length * groupH + 16, `%${Math.round(v * 100)}`, { anchor: 'middle' });
  }
  rows.forEach((r, i) => {
    const y = top + i * groupH;
    b += t(left - 8, y + 20, CAT_TR[r.c], { anchor: 'end', fill: C.ink });
    b += `<rect x='${left}' y='${y + 4}' width='${Math.max(x(r.u0 / r.uN) - left, 1).toFixed(1)}' height='12' rx='2' fill='${C.blue}'/>`;
    b += t(x(r.u0 / r.uN) + 5, y + 14, `${r.u0}/${r.uN}`, { size: 10, fill: C.ink });
    b += `<rect x='${left}' y='${y + 18}' width='${Math.max(x(r.r0 / r.rN) - left, 1).toFixed(1)}' height='12' rx='2' fill='${C.orange}'/>`;
    b += t(x(r.r0 / r.rN) + 5, y + 28, `${r.r0}/${r.rN}`, { size: 10, fill: C.ink });
  });
  b += legend(left, 74, [{ color: C.blue, label: 'Kentsel mahalle (142)' }, { color: C.orange, label: 'Kırsal mahalle (62)' }]);
  write('mahalle-sifir-hizmet.svg', svg(W, H, 'Poligonu içinde hiç hizmet noktası bulunmayan mahallelerin payı',
    'Sıfır sayım, "hizmet yok" değil; poligon dışı yakın hizmet Paket 2 erişim profilinde (poi_access_profile) ölçülür.', b));
}
