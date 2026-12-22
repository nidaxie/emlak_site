#!/usr/bin/env node
/**
 * Karatay eğitim dağılımı: kaynakta boş tek hücrenin (18-21 yaş × İlköğretim)
 * TÜİK'in aynı yıl ve kapsamdaki okuryazarlık toplamından türetilmesi.
 * Boş hücre SIFIR VARSAYILMAZ: bütün koşullar ham dosyalardan yeniden hesaplanır,
 * biri bile sağlanmazsa hiçbir şey yazılmaz ve mevcut gizleme sürer.
 * Ham JSON dosyaları değiştirilmez. Varsayılan DRY-RUN (ROLLBACK). Yazmak için:
 *   node --env-file=.env apps/api/prisma/derive-karatay-education.mjs --apply --confirm-target=emlak
 * Geri almak için aynı komuta --revert eklenir. --raw-dir yalnız olumsuz sınama içindir.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : true];
}));
const ROOT = resolve(import.meta.dirname, '../../..');
const REP = resolve(ROOT, 'yuvaveriler/reports/mahalle-endeksi-a3');
const RAW = resolve(ROOT, args['raw-dir'] ?? 'yuvaveriler/raw/demographics/tuik');
const FLAG = 'DERIVED_ZERO_FROM_VERIFIED_TOTAL';
const DISTRICT = 'Karatay';
const CELL = { ageGroup: '18-21', educationLevel: 'İlköğretim' };
const ILLITERATE = 'Okuma Yazma Bilmeyen';
const UNKNOWN = 'Bilinmeyen';
const LITERATE_LEVELS = [
  'Okuma Yazma Bilen Fakat Bir Okul Bitirmeyen', 'İlkokul', 'İlköğretim', 'Ortaokul Veya Dengi Meslek Ortaokul',
  'Lise Ve Dengi Meslek Okulu', 'Yüksekokul Veya Fakülte', 'Yüksek Lisans (5 Veya 6 Yıllık Fakülteler Dahil)', 'Doktora',
];
const LEVELS = [ILLITERATE, UNKNOWN, ...LITERATE_LEVELS];
const NOTE = '; 18-21 yaş × İlköğretim hücresi aynı yılın okuryazarlık toplamından 0 olarak türetildi';

const load = (file) => {
  const buf = readFileSync(resolve(RAW, file));
  return { file, sha256: createHash('sha256').update(buf).digest('hex'), data: JSON.parse(buf.toString('utf8')) };
};
const sum = (a) => a.reduce((s, v) => s + (v ?? 0), 0);
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** Koşulları ham dosyalardan hesaplar; sağlanmayanları `failed` içinde döndürür. */
function verify(edu, lit) {
  const E = edu.data, L = lit.data;
  const failed = [];
  const need = (ok, message) => { if (!ok) failed.push(message); };
  const universe = (d) => d.measure.split('—')[1]?.trim();
  need(E.period === '2025' && L.period === E.period, 'Referans yılı aynı değil');
  need(E.url === L.url && E.level === L.level, 'Kaynak veya coğrafi düzey aynı değil');
  need(!!universe(E) && universe(E) === universe(L), 'Nüfus kapsamı aynı değil');
  need(E.columns.length === 31 && JSON.stringify(E.columns) === JSON.stringify(L.columns), 'İlçe kolonları aynı değil');
  const ages = [...new Set(L.rows.map((r) => r.ageGroup))];
  need(ages.length === 13 && same(ages, new Set(E.rows.map((r) => r.ageGroup))), 'Yaş grupları aynı değil');
  need(same(new Set(E.rows.map((r) => r.educationLevel)), LEVELS), 'Eğitim kategorileri beklenen 10 kategori değil');
  need(same(new Set(L.rows.map((r) => r.literacy)), ['Okuma Yazma Bilen', ILLITERATE, UNKNOWN]), 'Okuryazarlık kategorileri beklenen 3 kategori değil');
  const all = [...E.rows, ...L.rows].flatMap((r) => r.values);
  need(all.every((v) => v === null || (Number.isInteger(v) && v >= 0)), 'Tam sayı olmayan, negatif veya kodlu (gizli) hücre var');

  const e = (age, level, i) => E.rows.find((r) => r.ageGroup === age && r.educationLevel === level)?.values[i];
  const l = (age, state, i) => L.rows.find((r) => r.ageGroup === age && r.literacy === state)?.values[i];
  const identity = { pairs: 0, exact: 0, withoutAnyEmptyCell: 0 };
  for (const age of ages) for (let i = 0; i < E.columns.length; i++) {
    const cells = LITERATE_LEVELS.map((x) => e(age, x, i));
    identity.pairs++;
    if ((e(age, ILLITERATE, i) ?? null) === (l(age, ILLITERATE, i) ?? null) && (e(age, UNKNOWN, i) ?? null) === (l(age, UNKNOWN, i) ?? null)
      && sum(cells) === (l(age, 'Okuma Yazma Bilen', i) ?? 0)) identity.exact++;
    // Sekiz düzeyi de kaynakta sayı olan çiftler: özdeşlik, boş hücre yorumundan bağımsız kanıtlanır.
    if (cells.every(Number.isInteger)) identity.withoutAnyEmptyCell++;
  }
  need(identity.pairs === 403 && identity.exact === 403, `Kategori toplamı özdeşliği sağlanmıyor (${identity.exact}/${identity.pairs})`);
  need(identity.withoutAnyEmptyCell > 0, 'Özdeşliği bağımsız gösteren dolu çift yok');

  const k = E.columns.findIndex((c) => c.startsWith(`Konya(${DISTRICT})`));
  need(k >= 0, `${DISTRICT} kolonu bulunamadı`);
  const empty = E.rows.filter((r) => r.values[k] === null).map((r) => ({ ageGroup: r.ageGroup, educationLevel: r.educationLevel }));
  need(empty.length === 1 && empty[0].ageGroup === CELL.ageGroup && empty[0].educationLevel === CELL.educationLevel, `Beklenen tek boş hücre bulunamadı: ${JSON.stringify(empty)}`);
  const terms = Object.fromEntries(LITERATE_LEVELS.map((x) => [x, e(CELL.ageGroup, x, k) ?? null]));
  const literate = l(CELL.ageGroup, 'Okuma Yazma Bilen', k);
  const residual = Number.isInteger(literate) ? literate - sum(Object.values(terms)) : null;
  need(residual === 0, `Artık 0 değil: ${residual}`);

  const byLevel = Object.fromEntries(LEVELS.map((x) => [x, sum(ages.map((a) => e(a, x, k)))]));
  const total = sum(Object.values(byLevel));
  const literacyTotal = sum(L.rows.map((r) => r.values[k]));
  need(total === literacyTotal, `İlçe toplamları farklı: ${total} / ${literacyTotal}`);
  return { failed, identity, byLevel, total, literacyTotal,
    smallValuesPublished: { one: all.filter((v) => v === 1).length, two: all.filter((v) => v === 2).length },
    formula: { literate, publishedLevels: terms, residual, derivedCell: { ...CELL, sourceValue: null, derivedValue: residual } } };
}

const SOURCE_RULES = {
  accessedAt: '2026-12-22',
  universe: { url: 'https://veriportali.tuik.gov.tr/tr/press/58002/metadata', section: '3.4, 3.6, 18.5', finding: 'Kitle: 6 ve daha yukarı yaştaki T.C. vatandaşları. Her fert için tek bir "bitirilen en yüksek eğitim düzeyi" belirlenir; kategoriler ayrıktır.' },
  confidentiality: { url: 'https://veriportali.tuik.gov.tr/tr/press/58002/metadata', section: '7.2', finding: 'Açıklanan gizlilik kuralı, bilgi talebiyle istenen mahalle düzeyi verilerde 15’in altındaki hücreler içindir; ilçe düzeyi yayımlanan tablo için ayrı kural belirtilmemiştir.' },
  law: { url: 'https://alomaliye.com/2005/11/18/turkiye-istatistik-kanunu-5429-sayili-kanun/', section: '5429 sayılı Kanun m. 13', finding: 'Herkese açık kaynaklardan elde edilen veriler gizli kabul edilmez. Türetilen değer 0 kişidir; hiçbir kişi tanımlanamaz.' },
  reuse: { url: 'https://www.tuik.gov.tr/Kurumsal/Yasal_Uyari', finding: 'Veriler kaynak gösterilerek izin alınmadan yeniden kullanılabilir.' },
  limitation: 'TÜİK boş hücrenin nedenini açıkça yazmamaktadır; değer bu nedenle varsayılmamış, yayımlanmış toplamdan hesaplanmıştır.',
};

async function main() {
  const edu = load('medas-ulusal-egitim-2025-konya-ilce-egitim-yas.json');
  const lit = load('medas-ulusal-egitim-2025-konya-ilce-okuryazarlik-yas.json');
  const proof = verify(edu, lit);
  if (proof.failed.length) throw new Error(`Doğrulama başarısız, hiçbir kayıt değiştirilmedi:\n- ${proof.failed.join('\n- ')}`);

  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.delete('schema');
  const target = url.pathname.slice(1);
  if (args.apply && args['confirm-target'] !== target) throw new Error(`Yazma için --confirm-target=${target} gerekli.`);
  const db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  const q = async (s, p = []) => (await db.query(s, p)).rows;
  const evidence = { derivedCell: proof.formula.derivedCell, literateTotal: proof.formula.literate, publishedLevels: proof.formula.publishedLevels,
    identity: proof.identity, script: 'prisma/derive-karatay-education.mjs',
    inputs: [edu, lit].map(({ file, sha256 }) => ({ file, sha256 })) };
  const out = { database: target, applied: !!args.apply, action: args.revert ? 'REVERT' : 'DERIVE', at: new Date().toISOString(), flag: FLAG,
    inputs: evidence.inputs, conditions: { identity: proof.identity, totals: { education: proof.total, literacy: proof.literacyTotal }, smallValuesPublished: proof.smallValuesPublished }, formula: proof.formula, sourceRules: SOURCE_RULES };
  await q('begin');
  try {
    const rows = () => q(`select g.id, g."metricKey", g."dimensionKey", g.value::float8 value, g."validationStatus", g."qualityFlag", g.notes
      from district_demographics g join districts d on d.id = g."districtId" join cities c on c.id = d."cityId"
      where c.name = 'Konya' and d.name = $1 and g."periodYear" = 2025
        and g."metricKey" in ('education_by_level_6plus', 'education_population_6plus', 'literacy_rate_6plus_known')
      order by 2, 3 for update of g`, [DISTRICT]);
    const before = await rows();
    // Veri tabanındaki değerler ham dosyadan yeniden hesaplananla birebir aynı olmalı.
    const mismatch = [...LEVELS.map((x) => ['education_by_level_6plus', x, proof.byLevel[x]]), ['education_population_6plus', '', proof.total]]
      .filter(([m, x, v]) => before.find((r) => r.metricKey === m && r.dimensionKey === x)?.value !== v);
    if (before.length !== 12 || mismatch.length) throw new Error(`Veri tabanı ham kaynakla uyuşmuyor (${before.length} satır): ${JSON.stringify(mismatch)}`);
    out.changed = 0;
    for (const r of before) {
      // Bayrak yalnız hesabına türetilen hücre giren satırlarda: İlköğretim, toplam ve paydası toplam olan oran.
      const uses = r.metricKey !== 'education_by_level_6plus' || r.dimensionKey === CELL.educationLevel;
      const flag = args.revert || !uses ? null : FLAG;
      const base = r.notes.replace(NOTE, '');
      out.changed += (await db.query(`update district_demographics set "validationStatus" = $2, "qualityFlag" = $3, derivation = $4::jsonb, notes = $5
        where id = $1 and ("validationStatus", "qualityFlag", derivation, notes) is distinct from ($2, $3, $4::jsonb, $5)`,
      [r.id, args.revert ? 'NOT_VERIFIED' : 'VERIFIED', flag, flag ? JSON.stringify(evidence) : null, flag ? base + NOTE : base])).rowCount;
    }
    const after = await rows();
    if (after.some((r, i) => r.value !== before[i].value)) throw new Error('Sayısal değer değişti');
    out.before = before;
    out.after = after;
    const prev = (await q(`select value from neighborhood_version_registry where key = 'demographics'`))[0]?.value ?? {};
    const { educationDerivation: _old, ...rest } = prev;
    await q(`insert into neighborhood_version_registry (key, value) values ('demographics', $1::jsonb)
      on conflict (key) do update set value = excluded.value, "updatedAt" = current_timestamp`, [JSON.stringify(args.revert ? rest : { ...rest,
      educationDerivation: { district: DISTRICT, flag: FLAG, cell: CELL, derivedValue: 0, evidence: 'yuvaveriler/reports/mahalle-endeksi-a3/karatay-egitim-turetme.json' } })]);
    await q(args.apply ? 'commit' : 'rollback');
  } catch (err) {
    await q('rollback');
    throw err;
  } finally {
    await db.end();
  }
  if (!args['raw-dir'] && target === 'emlak') {
    mkdirSync(REP, { recursive: true });
    writeFileSync(resolve(REP, `karatay-egitim-turetme${args.revert ? '-geri-alma' : ''}${args.apply ? '' : '-dryrun'}.json`), JSON.stringify(out, null, 1));
  }
  console.log(JSON.stringify({ ...out, sourceRules: undefined, before: undefined, after: out.after.map((r) => [r.metricKey, r.dimensionKey, r.value, r.validationStatus, r.qualityFlag]) }, null, 1));
}
main().catch((err) => { console.error(err.message); process.exit(1); });
