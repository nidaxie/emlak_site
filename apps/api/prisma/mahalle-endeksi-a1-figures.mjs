#!/usr/bin/env node
/**
 * Mahalle Endeksi — Aşama 1 EDA şekilleri (statik SVG; veri tabanı kullanmaz).
 * Girdi: yuvaveriler/reports/mahalle-endeksi-a1/eda.json (mahalle-endeksi-a1-prepare.mjs)
 * Çıktı: docs/figures/mahalle-endeksi-a1/*.svg
 *   node apps/api/prisma/mahalle-endeksi-a1-figures.mjs
 * Renkler: doğrulanmış kategorik sıra (mavi #257de0, turuncu #f47230, su yeşili #00b894);
 * açık zeminde 3:1 altı kalan tonlar için değerler doğrudan etiketlenir.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../..');
const eda = JSON.parse(readFileSync(resolve(ROOT, 'yuvaveriler/reports/mahalle-endeksi-a1/eda.json'), 'utf8'));
const OUT = resolve(ROOT, 'docs/figures/mahalle-endeksi-a1');
mkdirSync(OUT, { recursive: true });
const C = ['#257de0', '#f47230', '#00b894'];
const TXT = '#191919', TXT2 = '#666666', GRID = '#e6e6e6';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fmt = (n) => n.toLocaleString('tr-TR');
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="system-ui, Segoe UI, sans-serif">
<rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>\n`;
const title = (t, s) => `<text x="24" y="30" font-size="16" font-weight="600" fill="${TXT}">${esc(t)}</text>
<text x="24" y="50" font-size="12" fill="${TXT2}">${esc(s)}</text>`;
const legend = (x, y, items) => items.map((it, i) => `<rect x="${x + i * 170}" y="${y - 9}" width="10" height="10" rx="2" fill="${C[i]}"/>
<text x="${x + i * 170 + 16}" y="${y}" font-size="12" fill="${TXT}">${esc(it)}</text>`).join('');

// 1) Kaynak birleşimi: nihai kayıtların kaynak bileşimi (%100 yığılmış yatay çubuk)
{
  const keys = ['KONYA_KBB_ACIKVERI+OSM_OVERPASS_KONYA_A1', 'KONYA_KBB_ACIKVERI', 'OSM_OVERPASS_KONYA_A1'];
  const rows = [['Akaryakıt istasyonu', eda.cleaning.fuel], ['İbadet yeri', eda.cleaning.worship]];
  const W = 760, X0 = 170, BW = 540;
  let b = title('Nihai kayıtların kaynak bileşimi (Konya ili)', 'KBB açık veri ve OSM eşleştirmesi sonrası; çubuk içi: kayıt sayısı');
  b += legend(X0, 80, ['KBB + OSM (eşleşti)', 'Yalnız KBB', 'Yalnız OSM']);
  rows.forEach(([lab, c], r) => {
    const y = 104 + r * 56;
    const tot = keys.reduce((s, k) => s + (c.bySources[k] ?? 0), 0);
    b += `<text x="${X0 - 10}" y="${y + 17}" font-size="13" fill="${TXT}" text-anchor="end">${esc(lab)}</text>
<text x="${X0 - 10}" y="${y + 33}" font-size="11" fill="${TXT2}" text-anchor="end">toplam ${fmt(tot)}</text>`;
    let x = X0;
    keys.forEach((k, i) => {
      const v = c.bySources[k] ?? 0; const w = (BW * v) / tot;
      b += `<rect x="${x}" y="${y}" width="${Math.max(w - 2, 0)}" height="28" rx="${i === keys.length - 1 ? 4 : 0}" fill="${C[i]}"/>`;
      if (w > 34) b += `<text x="${x + 6}" y="${y + 19}" font-size="12" fill="#ffffff" font-weight="600">${fmt(v)}</text>`;
      else b += `<text x="${x + w / 2}" y="${y + 44}" font-size="11" fill="${TXT}" text-anchor="middle">${fmt(v)}</text>`;
      x += w;
    });
  });
  b += `<text x="24" y="232" font-size="11" fill="${TXT2}">Kaynak: KBB acikveri.konya.bel.tr (CC BY 4.0), © OpenStreetMap katkıcıları (ODbL). Belirsiz eşleşmeler birleştirilmedi.</text>`;
  writeFileSync(resolve(OUT, '01-kaynak-bilesimi.svg'), svg(W, 248, b));
}

// 2) Pilot kapsam: en az bir kaydı olan mahalle oranı, ilçe × hizmet
{
  const D = ['Karatay', 'Meram', 'Selçuklu'];
  const series = [['Akaryakıt', (c) => c.withFuel], ['Şarj (OSM veya EPDK adresi)', (c) => c.withAnyCharging], ['İbadet yeri', (c) => c.withWorship]];
  const W = 760, H = 350, X0 = 60, Y0 = 295, PH = 180, GW = 210;
  let b = title('Pilot mahallelerde kaydı bulunan mahalle oranı', '204 pilot mahalle; değer: en az bir kaydı olan mahalle / ilçedeki pilot mahalle');
  b += legend(X0, 80, series.map((s) => s[0]));
  for (let t = 0; t <= 100; t += 25) {
    const y = Y0 - (PH * t) / 100;
    b += `<line x1="${X0}" x2="${W - 24}" y1="${y}" y2="${y}" stroke="${GRID}"/><text x="${X0 - 8}" y="${y + 4}" font-size="11" fill="${TXT2}" text-anchor="end">%${t}</text>`;
  }
  D.forEach((d, gi) => {
    const c = eda.pilotCoverage[d];
    const gx = X0 + 30 + gi * GW;
    series.forEach(([, f], si) => {
      const v = f(c); const p = (100 * v) / c.neighborhoods; const h = (PH * p) / 100;
      const x = gx + si * 52;
      b += `<path d="M${x} ${Y0} V${Y0 - h + 4} Q${x} ${Y0 - h} ${x + 4} ${Y0 - h} H${x + 40} Q${x + 44} ${Y0 - h} ${x + 44} ${Y0 - h + 4} V${Y0} Z" fill="${C[si]}"/>
<text x="${x + 22}" y="${Y0 - h - 6}" font-size="11" fill="${TXT}" text-anchor="middle">%${p.toFixed(0)}</text>`;
    });
    b += `<text x="${gx + 74}" y="${Y0 + 18}" font-size="13" fill="${TXT}" text-anchor="middle">${esc(d)} (${c.neighborhoods})</text>`;
  });
  b += `<line x1="${X0}" x2="${W - 24}" y1="${Y0}" y2="${Y0}" stroke="${TXT2}"/>`;
  b += `<text x="24" y="${H - 12}" font-size="11" fill="${TXT2}">"Kayıt yok" hizmetin kesin olmadığı anlamına gelmez (OSM tamlığı doğrulanamaz). EPDK ataması adres metnine dayanır.</text>`;
  writeFileSync(resolve(OUT, '02-pilot-kapsam.svg'), svg(W, H, b));
}

// 3) EPDK şarj istasyonları: ilçe dağılımı (adres metninden; ilk 10)
{
  const ent = Object.entries(eda.epdk.byDistrict).filter(([k]) => k && k !== '(yok)').slice(0, 10);
  const max = ent[0][1];
  const W = 760, X0 = 130, BW = 520, RH = 26;
  const H = 110 + ent.length * RH + 30;
  let b = title(`EPDK şarj istasyonları — ilçe dağılımı (ilk ${ent.length})`,
    `${fmt(eda.epdk.stations)} istasyon, ${fmt(eda.epdk.sockets)} soket (AC ${fmt(eda.epdk.socketsByCurrent.AC)}, DC ${fmt(eda.epdk.socketsByCurrent.DC)}); halka açık ${fmt(eda.epdk.byAccess.public)}, özel ${fmt(eda.epdk.byAccess.private)}`);
  ent.forEach(([k, v], i) => {
    const y = 80 + i * RH; const w = (BW * v) / max;
    b += `<text x="${X0 - 10}" y="${y + 14}" font-size="12" fill="${TXT}" text-anchor="end">${esc(k)}</text>
<path d="M${X0} ${y} H${X0 + w - 4} Q${X0 + w} ${y} ${X0 + w} ${y + 4} V${y + 14} Q${X0 + w} ${y + 18} ${X0 + w - 4} ${y + 18} H${X0} Z" fill="${C[0]}"/>
<text x="${X0 + w + 6}" y="${y + 14}" font-size="12" fill="${TXT}">${fmt(v)}</text>`;
  });
  b += `<text x="24" y="${H - 14}" font-size="11" fill="${TXT2}">Kaynak: EPDK listesi (KBB açık veri, 2025 kaynağı, CC BY 4.0). Liste koordinat içermez; ilçe adres metninden okunmuştur.</text>`;
  writeFileSync(resolve(OUT, '03-epdk-sarj-ilce.svg'), svg(W, H, b));
}
console.log('ok', OUT);
