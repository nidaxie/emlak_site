#!/usr/bin/env node
/**
 * Mahalle Endeksi — Aşama 2 rapor şekilleri (statik SVG). Veri tabanını SALT OKUR.
 *   node --env-file=.env apps/api/prisma/mahalle-endeksi-a2-figures.mjs
 * Girdi : neighborhood_boundaries (KBB 2024), neighborhood_boundary_archive (karma, A2 öncesi),
 *         yuvaveriler/reports/mahalle-endeksi-a2/{scenarios.json,import-boundaries.json}
 * Çıktı : docs/figures/mahalle-endeksi-a2/*.svg
 * Renkler A1 şekilleriyle aynı doğrulanmış kategorik sıra; değerler doğrudan etiketlenir.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const ROOT = resolve(import.meta.dirname, '../../..');
const REP = resolve(ROOT, 'yuvaveriler/reports/mahalle-endeksi-a2');
const OUT = resolve(ROOT, 'docs/figures/mahalle-endeksi-a2');
mkdirSync(OUT, { recursive: true });
const S = JSON.parse(readFileSync(resolve(REP, 'scenarios.json'), 'utf8'));
const C = ['#257de0', '#f47230', '#00b894'];
const TXT = '#191919', TXT2 = '#666666', GRID = '#e6e6e6';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fmt = (n, d = 0) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="system-ui, Segoe UI, sans-serif">
<rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>\n`;
const title = (t, s) => `<text x="24" y="30" font-size="16" font-weight="600" fill="${TXT}">${esc(t)}</text>
<text x="24" y="50" font-size="12" fill="${TXT2}">${esc(s)}</text>`;
const legend = (x, y, items, step = 170) => items.map((it, i) => `<rect x="${x + i * step}" y="${y - 9}" width="10" height="10" rx="2" fill="${C[i]}"/>
<text x="${x + i * step + 16}" y="${y}" font-size="12" fill="${TXT}">${esc(it)}</text>`).join('');

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query('begin transaction isolation level repeatable read read only');

// 1) Sınır değişimi haritası: alan değişimi (%) — ıraksak (mavi küçüldü / turuncu büyüdü, gri ≈0)
{
  const W = 1000, H = 600, TOP = 70, PW = 470, PH = 460;
  const extent = async (where) => (await db.query(`select ST_XMin(e) x0, ST_YMin(e) y0, ST_XMax(e) x1, ST_YMax(e) y1 from (
    select ST_Extent(b.geometry) e from neighborhood_boundaries b join pilot_neighborhoods p on p.id = b."neighborhoodId"
    join neighborhood_sampling_inputs s on s."neighborhoodId" = p.id where ${where}) z`)).rows[0];
  const rows = (await db.query(`select p.id, p.name, b."areaM2" na, a."areaM2" oa,
      ST_AsSVG(ST_Simplify(b.geometry, 0.00005), 0, 6) ng, ST_AsSVG(ST_Simplify(a.geometry, 0.00005), 0, 6) og
    from pilot_neighborhoods p join neighborhood_boundaries b on b."neighborhoodId" = p.id
    join neighborhood_boundary_archive a on a."neighborhoodId" = p.id and a."boundaryVersion" = 'mixed-osm-kbb-pre-a2'`)).rows;
  const col = (pct) => {
    const a = Math.min(Math.abs(pct) / 5, 1);
    if (Math.abs(pct) < 0.5) return '#d9d9d9';
    const [r, g, bb] = pct < 0 ? [37, 125, 224] : [244, 114, 48];
    const mix = (c) => Math.round(255 - (255 - c) * (0.35 + 0.65 * a));
    return `rgb(${mix(r)},${mix(g)},${mix(bb)})`;
  };
  let b = title('KBB 2024 sınırlarına geçişte mahalle alan değişimi (204 pilot mahalle)',
    'Dolgu: alan değişimi % (gri: |Δ| < %0,5). Kesikli çizgi: A2 öncesi karma OSM/KBB sınırı. Sağ: kentsel çekirdek yakın plan');
  const panel = (ext, x, lab, id) => {
    const k = Math.min(PW / (ext.x1 - ext.x0), PH / (ext.y1 - ext.y0));
    const tf = `translate(${x - ext.x0 * k},${TOP + 20 + ext.y1 * k}) scale(${k},${-k})`;
    let o = `<text x="${x}" y="${TOP + 10}" font-size="13" font-weight="600" fill="${TXT}">${esc(lab)}</text>
<clipPath id="${id}"><rect x="${x}" y="${TOP + 20}" width="${PW}" height="${PH}"/></clipPath><g clip-path="url(#${id})"><g transform="${tf}">`;
    for (const r of rows) {
      const pct = (100 * (r.na - r.oa)) / r.oa;
      o += `<path d="${r.ng}" fill="${col(pct)}" stroke="#ffffff" stroke-width="${1 / k}"><title>${esc(r.name)}: ${fmt(pct, 2)} %</title></path>`;
    }
    for (const r of rows) o += `<path d="${r.og}" fill="none" stroke="#191919" stroke-opacity="0.55" stroke-width="${0.7 / k}" stroke-dasharray="${3 / k},${2 / k}"/>`;
    return o + `</g></g><rect x="${x}" y="${TOP + 20}" width="${PW}" height="${PH}" fill="none" stroke="${GRID}"/>`;
  };
  // ST_AsSVG y eksenini ters verir (−lat); ölçekte işaret buna göre düzeltilir.
  const fix = (o) => o.replace(/scale\(([^,]+),-([^)]+)\)/g, 'scale($1,$2)');
  b += fix(panel(await extent('true'), 20, 'Tüm pilot alan (Karatay, Meram, Selçuklu)', 'c1'));
  b += fix(panel(await extent('s."coreUrban"'), 510, 'Kentsel çekirdek (98 mahalle)', 'c2'));
  const lx = 24, ly = H - 34;
  [[-5, '≤ −%5'], [-1, '−%1'], [0, '≈ 0'], [1, '+%1'], [5, '≥ +%5']].forEach(([v, l], i) => {
    b += `<rect x="${lx + i * 90}" y="${ly}" width="22" height="12" rx="2" fill="${col(v)}"/><text x="${lx + i * 90 + 28}" y="${ly + 10}" font-size="12" fill="${TXT}">${l}</text>`;
  });
  const top = S.areaChange.top.slice(0, 3).map((t) => `${t.name} ${fmt(t.pct, 1)} %`).join(' · ');
  b += `<text x="${lx + 470}" y="${ly + 10}" font-size="11" fill="${TXT2}">En büyük: ${esc(top)}</text>`;
  b += `<text x="24" y="${H - 8}" font-size="11" fill="${TXT2}">Kaynak: Konya BB Açık Veri — Konya Mahalleleri 2024 (CC BY 4.0); A2 öncesi sınır arşivi. Ortalama |Δ| %${fmt(S.areaChange.meanAbsPct, 2)}; |Δ| > %1: ${S.areaChange.over1pct} mahalle.</text>`;
  writeFileSync(resolve(OUT, '01-sinir-alan-degisimi.svg'), svg(W, H, b));
}

// 2) Sınır kalitesi önce/sonra (gruplanmış yatay çubuk, değer etiketli)
{
  // Aynı ölçüm iki sınır setine uygulanır (salt okur).
  const qa = async (src) => (await db.query(`with g as (${src}),
      pr as (select ST_Area(ST_Intersection(a.g, b.g)::geography) m2 from g a join g b on a.id < b.id
        and ST_Intersects(a.g, b.g) and not ST_Touches(a.g, b.g)),
      u as (select ST_Union(g) g from g),
      holes as (select ST_Area(ST_MakePolygon(ST_InteriorRingN(d.geom, n))::geography) m2
        from u, ST_Dump(u.g) d, generate_series(1, ST_NumInteriorRings(d.geom)) n)
    select (select count(*) from pr where m2 >= 100)::int overlap_pairs_100,
      (select count(*) from holes where m2 >= 100)::int gaps_100,
      (select count(*) from g where not kbb)::int non_kbb`)).rows[0];
  const before = await qa(`select a."neighborhoodId" id, ST_MakeValid(a.geometry) g, a.source = 'Konya Büyükşehir Belediyesi Açık Veri (Konya Mahalleleri 2024)' kbb
    from neighborhood_boundary_archive a join pilot_neighborhoods p on p.id = a."neighborhoodId" where a."boundaryVersion" = 'mixed-osm-kbb-pre-a2'`);
  const after = await qa(`select b."neighborhoodId" id, b.geometry g, b.source = 'Konya Büyükşehir Belediyesi Açık Veri (Konya Mahalleleri 2024)' kbb
    from neighborhood_boundaries b join pilot_neighborhoods p on p.id = b."neighborhoodId"`);
  console.log('QA önce', before, 'sonra', after);
  const items = [['Örtüşen çift ≥ 100 m²', 'overlap_pairs_100'], ['Boşluk ≥ 100 m²', 'gaps_100'], ['KBB dışı kaynaklı sınır', 'non_kbb']];
  const W = 760, X0 = 220, BW = 460, max = Math.max(...items.flatMap(([, k]) => [before?.[k] ?? 0, after?.[k] ?? 0]), 1);
  let b = title('Sınır kalitesi: A2 öncesi karma set ↔ KBB 2024', '204 pilot mahalle; çubuk sonu: sayı');
  b += legend(X0, 80, ['A2 öncesi (karma OSM/KBB)', 'KBB 2024 (aktif)'], 220);
  items.forEach(([lab, key], i) => {
    const y = 100 + i * 64;
    b += `<text x="${X0 - 10}" y="${y + 24}" font-size="13" fill="${TXT}" text-anchor="end">${esc(lab)}</text>`;
    [before?.[key] ?? 0, after?.[key] ?? 0].forEach((v, j) => {
      const w = Math.max((BW * v) / max, 0);
      b += `<rect x="${X0}" y="${y + j * 22}" width="${w}" height="18" rx="${w > 4 ? 4 : 0}" fill="${C[j]}"/>
<text x="${X0 + w + 6}" y="${y + j * 22 + 13}" font-size="12" fill="${TXT}">${fmt(v)}</text>`;
    });
  });
  b += `<text x="24" y="${100 + 3 * 64 + 10}" font-size="11" fill="${TXT2}">Ölçüm: import-mahalle-endeksi-a2.mjs boundaryQa (ST_Intersection alanı; birleşim iç halkaları = boşluk).</text>`;
  writeFileSync(resolve(OUT, '02-sinir-kalitesi-once-sonra.svg'), svg(W, 100 + 3 * 64 + 26, b));
}
await db.query('rollback');
await db.end();

// 3) Eşik duyarlılığı: kapsanan örnek nokta oranı ↔ eşik (küçük çoklu: akaryakıt / şarj)
{
  const panels = [['Akaryakıt (647 kayıt)', 'fuel_all'], ['Halka açık şarj (296 konum)', 'ev_public']];
  const groups = [['Kentsel çekirdek (98)', 'urbanCore'], ['Çekirdek dışı (106)', 'nonCore'], ['Kırsal bayraklı (62)', 'rural']];
  const W = 900, H = 410, PW = 380, PH = 220, Y0 = 350;
  let b = title('Eşik duyarlılığı: eşik içinde kalan örnek nokta payının mahalle ortalaması',
    'Kuş uçuşu en yakın tesis; 250 m ızgara örnek noktaları (KBB 2024 sınırı). Dikey çizgi: aday eşik');
  b += legend(60, 78, groups.map((g) => g[0]), 200);
  panels.forEach(([lab, key], p) => {
    const x0 = 60 + p * (PW + 70);
    const ths = Object.keys(S.sensitivity[key].all).map(Number);
    const xs = (t) => x0 + (PW * Math.log(t / ths[0])) / Math.log(ths.at(-1) / ths[0]);
    const ys = (v) => Y0 - (PH * v) / 100;
    b += `<text x="${x0}" y="${Y0 - PH - 16}" font-size="13" font-weight="600" fill="${TXT}">${esc(lab)}</text>`;
    for (let v = 0; v <= 100; v += 25) b += `<line x1="${x0}" x2="${x0 + PW}" y1="${ys(v)}" y2="${ys(v)}" stroke="${GRID}"/><text x="${x0 - 6}" y="${ys(v) + 4}" font-size="11" fill="${TXT2}" text-anchor="end">${v}</text>`;
    for (const t of ths) b += `<text x="${xs(t)}" y="${Y0 + 16}" font-size="11" fill="${TXT2}" text-anchor="middle">${t >= 1000 ? `${t / 1000} km` : `${t} m`}</text>`;
    const cand = key === 'fuel_all' ? S.candidateThresholdsM.fuel : S.candidateThresholdsM.ev;
    b += `<line x1="${xs(cand)}" x2="${xs(cand)}" y1="${ys(100)}" y2="${Y0}" stroke="${TXT2}" stroke-dasharray="4,3"/>`;
    groups.forEach(([, g], i) => {
      const pts = ths.map((t) => [xs(t), ys(S.sensitivity[key][g][t].meanServiceScore)]);
      b += `<polyline points="${pts.map((q) => q.join(',')).join(' ')}" fill="none" stroke="${C[i]}" stroke-width="2"/>`;
      pts.forEach(([x, y], j) => { b += `<circle cx="${x}" cy="${y}" r="4" fill="${C[i]}" stroke="#fff" stroke-width="2"><title>${fmt(S.sensitivity[key][g][ths[j]].meanServiceScore, 1)}</title></circle>`; });
      const [lxp, lyp] = pts.at(-1);
      b += `<text x="${lxp + 8}" y="${lyp + 4}" font-size="11" fill="${TXT}">${fmt(S.sensitivity[key][g][ths.at(-1)].meanServiceScore, 0)}</text>`;
    });
  });
  b += `<text x="24" y="${H - 14}" font-size="11" fill="${TXT2}">Kaynak: neighborhood_service_points (akaryakıt, A1 kanonik); EPDK işlenmiş yerel dosya 2026-12-21 (yalnız analiz, veri tabanına yüklenmedi).</text>`;
  writeFileSync(resolve(OUT, '03-esik-duyarliligi.svg'), svg(W, H, b));
}

// 4) Senaryolar A / B / C: genel endeks ve Ulaşım ortalaması (tam endeksli 96 mahalle)
{
  const sc = [['A — karma sınır, 14 hizmet', S.scenarios.A], ['B — KBB 2024, 14 hizmet (aktif)', S.scenarios.B], ['C — B + akaryakıt/şarj (deneysel)', S.scenarios.C]];
  const metrics = [['Genel endeks (ort.)', (s) => s.overallMean], ['Ulaşım kategorisi (ort.)', (s) => s.categoryMeans.TRANSPORT],
    ['Karatay', (s) => s.byDistrict.Karatay], ['Meram', (s) => s.byDistrict.Meram], ['Selçuklu', (s) => s.byDistrict['Selçuklu']]];
  const W = 900, X0 = 200, BW = 560, RH = 70;
  let b = title('Senaryo karşılaştırması (puan 0–100)', `Tam endeksli mahalle: A ${S.scenarios.A.completed}, B ${S.scenarios.B.completed}, C ${S.scenarios.C.completed}; Ulaşım ortalaması tüm puanlı mahallelerde`);
  b += legend(X0, 80, sc.map((s) => s[0]), 230);
  metrics.forEach(([lab, f], i) => {
    const y = 100 + i * RH;
    b += `<text x="${X0 - 10}" y="${y + 30}" font-size="13" fill="${TXT}" text-anchor="end">${esc(lab)}</text>`;
    sc.forEach(([, s], j) => {
      const v = f(s); const w = (BW * v) / 100;
      b += `<rect x="${X0}" y="${y + j * 20}" width="${w}" height="16" rx="4" fill="${C[j]}"/><text x="${X0 + w + 6}" y="${y + j * 20 + 12}" font-size="12" fill="${TXT}">${fmt(v, 2)}</text>`;
    });
  });
  const H = 100 + metrics.length * RH + 30;
  b += `<text x="24" y="${H - 12}" font-size="11" fill="${TXT2}">A↔B Spearman ${S.comparisons.A_vs_B.spearman}, ort. |Δ| ${S.comparisons.A_vs_B.meanAbsDelta}; B↔C Spearman ${S.comparisons.B_vs_C.spearman}, ort. |Δ| ${S.comparisons.B_vs_C.meanAbsDelta}, en büyük |Δ| ${S.comparisons.B_vs_C.maxAbsDelta}.</text>`;
  writeFileSync(resolve(OUT, '04-senaryo-karsilastirma.svg'), svg(W, H, b));
}

// 5) B → C mahalle bazında genel endeks değişimi (sıralı nokta grafiği)
{
  const rows = S.rows.filter((r) => r.B.status === 'COMPLETED' && r.C.status === 'COMPLETED')
    .map((r) => ({ name: r.name, d: r.C.overall - r.B.overall, district: r.district })).sort((a, b) => a.d - b.d);
  const W = 900, H = 340, X0 = 60, PW = 800, Y0 = 280, PH = 200;
  const lo = Math.min(-1, ...rows.map((r) => r.d)), hi = Math.max(1, ...rows.map((r) => r.d));
  const ys = (v) => Y0 - (PH * (v - lo)) / (hi - lo);
  const D = ['Karatay', 'Meram', 'Selçuklu'];
  let b = title('Senaryo C − B: mahalle genel endeks farkı (96 tam endeksli mahalle)', 'Sıralı; nokta rengi ilçe. Sıfırın üstü: akaryakıt/şarj eklenince puan arttı');
  b += legend(X0, 78, D, 140);
  for (let v = Math.ceil(lo); v <= hi; v += 1) b += `<line x1="${X0}" x2="${X0 + PW}" y1="${ys(v)}" y2="${ys(v)}" stroke="${v === 0 ? TXT2 : GRID}"/><text x="${X0 - 6}" y="${ys(v) + 4}" font-size="11" fill="${TXT2}" text-anchor="end">${v}</text>`;
  rows.forEach((r, i) => {
    const x = X0 + (PW * (i + 0.5)) / rows.length;
    b += `<circle cx="${x}" cy="${ys(r.d)}" r="4" fill="${C[D.indexOf(r.district)]}" stroke="#fff" stroke-width="1.5"><title>${esc(r.name)} (${r.district}): ${fmt(r.d, 2)}</title></circle>`;
  });
  const [mn, mx] = [rows[0], rows.at(-1)];
  b += `<text x="${X0 + 8}" y="${ys(mn.d) + 16}" font-size="11" fill="${TXT}">${esc(mn.name)} ${fmt(mn.d, 2)}</text>`;
  b += `<text x="${X0 + PW - 8}" y="${ys(mx.d) - 8}" font-size="11" fill="${TXT}" text-anchor="end">${esc(mx.name)} +${fmt(mx.d, 2)}</text>`;
  b += `<text x="24" y="${H - 14}" font-size="11" fill="${TXT2}">C deneyseldir ve aktif değildir (neighborhood_scenario_results, scenario='C').</text>`;
  writeFileSync(resolve(OUT, '05-senaryo-c-fark.svg'), svg(W, H, b));
}
console.log('şekiller:', OUT);
