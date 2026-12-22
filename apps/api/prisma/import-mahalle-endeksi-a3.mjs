#!/usr/bin/env node
/**
 * Mahalle Endeksi / Aşama 3 — onaylanan nihai veri düzenlemeleri (tek işlem).
 * Varsayılan DRY-RUN (ROLLBACK). Yazmak için:
 *   node --env-file=.env apps/api/prisma/import-mahalle-endeksi-a3.mjs --apply --confirm-target=emlak
 *
 * 1) KBB_2023_ONLY_CURRENCY_UNVERIFIED akaryakıt kayıtları (144) pasifleştirilir:
 *    satır silinmez, isActive=false + EXCLUDED_A3_CURRENCY_UNVERIFIED bayrağı.
 * 2) Eşleme sürümü yuva-poi-map-v3: v2 kopyası; akaryakıt → TRANSPORT/fuel_station,
 *    ibadet yeri → EDUCATION_SOCIAL/worship_place (endekse dahil). v1/v2 korunur.
 * 3) Deneysel Senaryo C sonuçları (neighborhood_scenario_results, scenario='C') silinir.
 * 4) Sürüm kayıtları güncellenir. EPDK verisi YÜKLENMEZ (izin bekliyor).
 * 5) Demografi eğitim kaynağı: tek kaynak TÜİK MEDAS 2025 (kn=130). NIP il kartı
 *    karşılaştırma referansıdır, birleştirilmez. İlçe eğitim göstergeleri, kaynak
 *    tabloda o ilçede boş hücre yoksa VERIFIED, varsa NOT_VERIFIED olur (boş hücre
 *    sıfırla doldurulmaz; gizleme mi sıfır mı ayırt edilemez). Kanıtla türetilmiş
 *    ilçe (qualityFlag dolu, bkz. derive-karatay-education.mjs) VERIFIED kalır.
 * Tekrar çalıştırılabilir: ikinci çalıştırmada değişiklik sayıları 0 olur.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.length ? v.join('=') : true];
}));
const ROOT = resolve(import.meta.dirname, '../../..');
const REP = resolve(ROOT, 'yuvaveriler/reports/mahalle-endeksi-a3');
mkdirSync(REP, { recursive: true });
const url = new URL(process.env.DATABASE_URL);
url.searchParams.delete('schema');
const target = url.pathname.slice(1);
if (args.apply && args['confirm-target'] !== target) throw new Error(`Yazma için --confirm-target=${target} gerekli.`);
const db = new pg.Client({ connectionString: url.toString() });
const q = async (s, p = []) => (await db.query(s, p)).rows;

export const MAPPING_V2 = 'yuva-poi-map-v2';
export const MAPPING_V3 = 'yuva-poi-map-v3';
export const EXCLUDE_FLAG = 'EXCLUDED_A3_CURRENCY_UNVERIFIED';

async function registry(key, value) {
  await q(`insert into neighborhood_version_registry (key, value) values ($1, $2::jsonb)
    on conflict (key) do update set value = excluded.value, "updatedAt" = current_timestamp`, [key, JSON.stringify(value)]);
}

async function main() {
  await db.connect();
  const out = { database: target, applied: !!args.apply, at: new Date().toISOString() };
  await q('begin');
  try {
    // 1) Akaryakıt: güncelliği doğrulanamayan 144 kayıt
    out.fuelBefore = (await q(`select count(*) filter (where "isActive")::int active,
        count(*) filter (where "isActive" and 'KBB_2023_ONLY_CURRENCY_UNVERIFIED' = any("qualityFlags"))::int unverified_active
      from neighborhood_pois where category = 'a2_fuel_station' and "isCanonical"`))[0];
    out.fuelDeactivated = (await db.query(`update neighborhood_pois set "isActive" = false,
        "qualityFlags" = array_append("qualityFlags", $1), "updatedAt" = current_timestamp
      where category = 'a2_fuel_station' and "isActive" and 'KBB_2023_ONLY_CURRENCY_UNVERIFIED' = any("qualityFlags")`, [EXCLUDE_FLAG])).rowCount;

    // 2) Eşleme v3
    await q(`insert into poi_category_mapping_versions (version, "isActive", description)
      values ($1, false, 'Mahalle Endeksi Aşama 3: akaryakıt Ulaşım, ibadet yeri Eğitim ve sosyal yaşam kategorisinde puanlanır (yuva-nbh-access-v2).')
      on conflict (version) do nothing`, [MAPPING_V3]);
    await q(`insert into poi_category_mappings (version, "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description)
      select $1, "rawCategory", "analysisCategory", "serviceType", "includeInIndex", "osmTags", description
      from poi_category_mappings where version = $2 on conflict (version, "rawCategory") do nothing`, [MAPPING_V3, MAPPING_V2]);
    await q(`update poi_category_mappings set "analysisCategory" = 'TRANSPORT', "includeInIndex" = true
      where version = $1 and "rawCategory" = 'a2_fuel_station' and ("analysisCategory", "includeInIndex") is distinct from ('TRANSPORT', true)`, [MAPPING_V3]);
    await q(`update poi_category_mappings set "analysisCategory" = 'EDUCATION_SOCIAL', "includeInIndex" = true
      where version = $1 and "rawCategory" = 'a2_worship_place' and ("analysisCategory", "includeInIndex") is distinct from ('EDUCATION_SOCIAL', true)`, [MAPPING_V3]);
    const active = (await q(`select version from poi_category_mapping_versions where "isActive"`))[0]?.version;
    if (active !== MAPPING_V3) {
      await q(`update poi_category_mapping_versions set "isActive" = false where "isActive"`);
      await q(`update poi_category_mapping_versions set "isActive" = true where version = $1`, [MAPPING_V3]);
    }
    out.mapping = { previousActive: active, active: MAPPING_V3,
      rows: (await q(`select version, count(*)::int n from poi_category_mappings group by 1 order by 1`)),
      newTypes: await q(`select "rawCategory", "analysisCategory", "serviceType", "includeInIndex" from poi_category_mappings
        where version = $1 and "rawCategory" in ('a2_fuel_station', 'a2_worship_place') order by 1`, [MAPPING_V3]) };

    // 3) Senaryo C kaldırma (yalnız scenario='C')
    out.scenarioScope = await q(`select scenario, count(*)::int n from neighborhood_scenario_results group by 1 order by 1`);
    out.scenarioCDeleted = (await db.query(`delete from neighborhood_scenario_results where scenario = 'C'`)).rowCount;

    // Doğrulama
    out.servicePoints = await q(`select "serviceType", "analysisCategory", count(*)::int n from neighborhood_service_points
      where "serviceType" in ('fuel_station', 'worship_place') group by 1, 2 order by 1`);
    out.scoringTypes = await q(`select "scoringType", count(*)::int n from neighborhood_scoring_services group by 1 order by 1`);
    out.excludedFuelInActiveQueries = (await q(`select count(*)::int n from neighborhood_service_points s join neighborhood_pois p on p.id = s.id
      where $1 = any(p."qualityFlags")`, [EXCLUDE_FLAG]))[0].n;
    const fuel = out.servicePoints.find((r) => r.serviceType === 'fuel_station')?.n;
    if (fuel !== 503) throw new Error(`Beklenen aktif akaryakıt 503, bulunan ${fuel}`);
    if (out.excludedFuelInActiveQueries !== 0) throw new Error('Dışlanan akaryakıt kaydı aktif görünümde');

    // 5) Demografi: eğitim göstergelerinin doğrulama durumu (ilçe başına boş hücre)
    const edu = await q(`select g."districtId", d.name, min(substring(g.notes from 'boş hücre: ([0-9]+)'))::int nulls,
        bool_or(g."qualityFlag" is not null) derived
      from district_demographics g join districts d on d.id = g."districtId"
      where g."metricKey" in ('education_by_level_6plus', 'education_population_6plus', 'literacy_rate_6plus_known') group by 1, 2 order by 2`);
    if (edu.length !== 31 || edu.some((r) => r.nulls === null)) throw new Error('Eğitim satırlarında boş hücre bilgisi eksik');
    let eduChanged = 0;
    for (const r of edu) {
      const status = r.nulls === 0 || r.derived ? 'VERIFIED' : 'NOT_VERIFIED';
      eduChanged += (await db.query(`update district_demographics set "validationStatus" = $2
        where "districtId" = $1 and "metricKey" in ('education_by_level_6plus', 'education_population_6plus', 'literacy_rate_6plus_known')
          and "validationStatus" <> $2`, [r.districtId, status])).rowCount;
    }
    out.demographics = { educationSource: 'TUIK_MEDAS_2025_ILCE (kn=130)', rowsChanged: eduChanged,
      verifiedDistricts: edu.filter((r) => r.nulls === 0 || r.derived).map((r) => r.name),
      notVerified: edu.filter((r) => r.nulls > 0 && !r.derived).map((r) => ({ district: r.name, nullCells: r.nulls })),
      totalRows: (await q(`select count(*)::int n from district_demographics`))[0].n };
    const prevDemo = (await q(`select value from neighborhood_version_registry where key = 'demographics'`))[0]?.value ?? {};
    await registry('demographics', { ...prevDemo, educationSource: 'TUIK_MEDAS_2025_ILCE', educationReference: 'NIP il kartı yalnız karşılaştırma (birleştirilmez)',
      educationRule: 'İlçede boş hücre yoksa VERIFIED; varsa NOT_VERIFIED ve arayüzde gösterilmez; boş hücresi resmî toplamdan kanıtla türetilen ilçe VERIFIED + qualityFlag', foreignPopulation: 'NOT_ACTIVATED', usedInScoring: false });

    // 4) Sürüm kayıtları
    const prev = (await q(`select value from neighborhood_version_registry where key = 'services'`))[0]?.value ?? {};
    await registry('services', { ...prev, mappingVersion: MAPPING_V3, scoredNewTypes: ['fuel_station', 'worship_place'],
      fuelActive: fuel, fuelExcluded: { flag: EXCLUDE_FLAG, reason: 'Yalnız KBB 2023 veri setinde; güncellik doğrulanamadı', count: out.fuelBefore.unverified_active || 144 },
      informationalTypes: ['ev_charging_public'], evCharging: 'NOT_LOADED_PERMISSION_PENDING' });
    await registry('scenarios', { A: 'neighborhood_analysis_archive/scenario-a-pre-a2',
      B: "neighborhood_analyses methodologyVersion='yuva-nbh-access-v1' (A2 aktif yöntemi; tarihsel)",
      C: 'KALDIRILDI (Aşama 3; deneysel sonuçlar silindi, A2 raporu tarihsel kanıt olarak korunur)' });
    await registry('algorithm', { active: 'yuva-nbh-access-v2', previous: 'yuva-nbh-access-v1', serviceTypes: 16, categories: 5,
      newTypes: { fuel_station: { category: 'TRANSPORT', thresholdM: 3000, basis: 'YUVA' }, worship_place: { category: 'EDUCATION_SOCIAL', thresholdM: 400, basis: 'YUVA' } },
      weighting: 'Kategori ağırlığı 0,2 (değişmedi); kategori içinde türlerin eşit ortalaması (mevcut yöntem)' });
  } catch (e) {
    await q('rollback');
    throw e;
  }
  await q(args.apply ? 'commit' : 'rollback');
  await db.end();
  writeFileSync(resolve(REP, `import${args.apply ? '' : '-dryrun'}.json`), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
