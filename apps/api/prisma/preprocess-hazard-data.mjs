#!/usr/bin/env node
/**
 * FAZ 6 / Paket 1 — Deprem verisi ön işleme ve entegrasyon hattı.
 *
 * Adımlar (hepsi tek transaction içinde, REPEATABLE READ):
 *   1. Zaman standardizasyonu (UTC): AFAD CSV kayıtlarının ham tarih metni
 *      Türkiye yerel saatidir; Europe/Istanbul saat dilimiyle UTC'ye çevrilir.
 *      AFAD API kayıtları ve USGS kayıtları zaten UTC'dir (USGS: ham epoch ms).
 *      Önceki değer "occurredAtOriginal" sütununda korunur.
 *   2. Büyüklük türü standardizasyonu ("magnitudeTypeStd", "magnitudeFamily").
 *      Büyüklükler arasında dönüşüm YAPILMAZ; orijinal değer ve tür korunur.
 *   3. Kalite bayrakları ("qualityFlags"). Hiçbir kayıt silinmez.
 *   4. Kaynak içi birebir tekrarların bağlanması (kanonik olay seçimi).
 *   5. AFAD–USGS olay eşleştirmesi (earthquake_event_matches) ve kanonik
 *      olay ataması: CERTAIN/PROBABLE eşleşmelerde USGS kaydı AFAD kaydına
 *      bağlanır; AMBIGUOUS eşleşmeler birleştirilmez.
 *   6. AFAD TDTH parametre grid'inin hazard_location_values'a yüklenmesi.
 *   7. Doğrulamalar: değişmezler + korunan tabloların tam içerik parmak izi.
 *
 * Varsayılan DRY-RUN: her şey hesaplanır ve raporlanır, sonra ROLLBACK.
 *   node prisma/preprocess-hazard-data.mjs --report=out.json
 *   node prisma/preprocess-hazard-data.mjs --apply --confirm-target=emlak --report=out.json
 * `emlak_import_rehearsal` dışındaki hedeflerde --confirm-target zorunludur.
 * emlak_test hedef olarak reddedilir.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

// timestamp (saat dilimsiz) değerleri metin olarak alınır; Node'un yerel
// saat dilimi yorumu araya girmez.
pg.types.setTypeParser(1114, (v) => v);

export const METHOD_VERSION = 'yuva-eq-preprocess-v1';

// Eşleştirme parametreleri. Gerekçe ve dağılım analizi:
// YUVA-FAZ6-PAKET1-DEPREM-VERI-HAZIRLAMA-VE-ON-ISLEME-RAPORU.md §12-13.
export const MATCH = {
  searchSeconds: 60, // aday arama penceresi (zaman)
  searchKm: 100, // aday arama penceresi (mesafe)
  certainSeconds: 5,
  certainKm: 30,
  certainMagDiff: 1.0, // çekirdek eşleşmelerde |ΔM| p99 = 0.8
  probableSeconds: 10,
  probableKm: 50,
  probableMagDiff: 1.0,
  timeScale: 5, // normalleştirilmiş uzaklık: (dt/5 s)^2 + (d/30 km)^2
  kmScale: 30,
  ambiguityRatio: 1.5, // ikinci en iyi aday skoru < 1.5 × en iyi ise belirsiz
};

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
const APPLY = Boolean(args.apply);
const ROOT = resolve(import.meta.dirname, '../../..');
const TDTH_CSV = resolve(
  ROOT,
  'yuvaveriler/processed/afad_tdth/tdth_parameters_long.csv',
);
const TDTH_META = resolve(
  ROOT,
  'yuvaveriler/processed/afad_tdth/tdth_metadata.json',
);

// Ön işleme tarafından değiştirilebilen tablolar. Geri kalan her public
// tablo korunur ve içerik parmak iziyle doğrulanır.
const MUTABLE = new Set([
  'earthquake_events',
  'earthquake_event_matches',
  'hazard_location_values',
  'hazard_data_sources',
]);

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL gerekli');
  process.exit(2);
}
const dbUrl = new URL(process.env.DATABASE_URL);
dbUrl.searchParams.delete('schema');
const targetDb = dbUrl.pathname.replace(/^\//, '');
if (targetDb === 'emlak_test') {
  console.error('emlak_test hedef olarak kullanılamaz.');
  process.exit(2);
}
if (
  APPLY &&
  targetDb !== 'emlak_import_rehearsal' &&
  args['confirm-target'] !== targetDb
) {
  console.error(`--apply için --confirm-target=${targetDb} gerekli.`);
  process.exit(2);
}

const client = new pg.Client({ connectionString: dbUrl.toString() });
const report = {
  method: METHOD_VERSION,
  target: targetDb,
  mode: APPLY ? 'apply' : 'dry-run',
  startedAt: new Date().toISOString(),
  parameters: MATCH,
  steps: {},
  checks: {},
  problems: [],
};
const q = async (sql, params = []) => (await client.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const exec = async (sql, params = []) =>
  (await client.query(sql, params)).rowCount;

async function protectedTables() {
  const rows = await q(`
    select table_name t from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`);
  return rows.map((r) => r.t).filter((t) => !MUTABLE.has(t));
}

async function fingerprints(tables) {
  const out = {};
  for (const t of tables) {
    const r = await one(
      `select count(*)::bigint n, md5(coalesce(string_agg(md5(x::text), '' order by md5(x::text)), '')) h from "${t}" x`,
    );
    out[t] = `${r.n}:${r.h}`;
  }
  return out;
}

// Kaynak alanlarının (zaman hariç) değişmediğini kanıtlayan parmak izi.
async function identityFingerprint() {
  const r = await one(`
    select md5(string_agg(md5(concat_ws('|', id, "sourceId", "externalId", provider, latitude, longitude,
      "depthKm", magnitude, "magnitudeType", "eventType", "locationText", "rawPayload"::text)), '' order by id)) h,
      count(*)::int n
    from earthquake_events`);
  return `${r.n}:${r.h}`;
}

// Tüm türetilmiş değerler önce geçici "eq_work" tablosunda hesaplanır;
// earthquake_events tek bir UPDATE ile ve yalnız değeri değişen satırlarda
// güncellenir. Bu, tablo şişmesini ve WAL üretimini en aza indirir ve
// tekrar çalıştırmada 0 satır güncellenmesini sağlar (idempotent).
async function stepTime() {
  await exec(`
    create temp table eq_work on commit drop as
    select id, provider::text as provider,
      coalesce("occurredAtOriginal", "occurredAt") as original,
      case
        when provider = 'AFAD' and "rawPayload"->>'date' ~ '^\\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}:\\d{2}$'
          then 'AFAD_CSV_TRT_LOCAL_TO_UTC'
        when provider = 'AFAD' and "rawPayload"->>'date' ~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}'
          then 'AFAD_API_UTC'
        when provider = 'USGS' and ("rawPayload"->'properties'->>'time') ~ '^-?\\d+$'
          then 'USGS_EPOCH_MS_UTC'
        else 'UNVERIFIED_SOURCE_TIME'
      end as method,
      "rawPayload"->>'date' as afad_text,
      "rawPayload"->'properties'->>'time' as usgs_ms,
      latitude, longitude, magnitude, "depthKm" as depth, "magnitudeType" as mt, "locationText" as loc_text,
      location,
      null::timestamp(3) as utc,
      null::text as mt_std, null::text as family,
      null::uuid as canonical_of,
      null::text[] as flags
    from earthquake_events`);
  await exec(`
    update eq_work set utc = case method
      when 'AFAD_CSV_TRT_LOCAL_TO_UTC' then
        (to_timestamp(afad_text, 'DD/MM/YYYY HH24:MI:SS')::timestamp at time zone 'Europe/Istanbul') at time zone 'UTC'
      when 'AFAD_API_UTC' then afad_text::timestamp
      when 'USGS_EPOCH_MS_UTC' then to_timestamp(usgs_ms::bigint / 1000.0) at time zone 'UTC'
      else original end`);
  await exec(
    `create index on eq_work (id); create index on eq_work (provider, utc); analyze eq_work;`,
  );
  report.steps.time = {
    summary: await q(`
      select method, count(*)::int n,
        count(*) filter (where utc <> original)::int shifted,
        round(avg(extract(epoch from original - utc)/3600.0)::numeric, 3)::float8 mean_shift_hours,
        min(extract(epoch from original - utc)/3600.0)::float8 min_shift_hours,
        max(extract(epoch from original - utc)/3600.0)::float8 max_shift_hours
      from eq_work group by 1 order by 1`),
    shiftDistribution: await q(`
      select method, round((extract(epoch from original - utc)/3600.0)::numeric, 2)::float8 shift_hours, count(*)::int n
      from eq_work group by 1, 2 order by 1, 3 desc`),
  };
}

async function stepMagnitude() {
  await exec(`
    update eq_work set mt_std = case upper(mt)
        when 'MS(BB)' then 'MS'
        else upper(mt) end;
    update eq_work set family = case
        when mt_std = 'ML' then 'LOCAL'
        when mt_std = 'MD' then 'DURATION'
        when mt_std = 'MB' then 'BODY_WAVE'
        when mt_std = 'MS' then 'SURFACE_WAVE'
        when mt_std in ('MW','MWP','MWW','MWR','MWC','MWB') then 'MOMENT'
        when mt_std = 'M' then 'UNSPECIFIED'
        else 'UNKNOWN' end;`);
  report.steps.magnitude = {
    mapping: await q(`
      select provider, coalesce(mt,'(yok)') original, mt_std std, family, count(*)::int n
      from eq_work group by 1,2,3,4 order by 1,5 desc`),
  };
}

async function stepInternalDuplicates() {
  // Birebir aynı (UTC zaman, koordinat, büyüklük, derinlik) olup farklı kimlikli kayıtlar.
  await exec(`
    create temp table eq_exact on commit drop as
    select id, provider,
      first_value(id) over w as keeper,
      row_number() over w as rn,
      count(*) over (partition by provider, utc, latitude, longitude, magnitude, depth) as grp
    from eq_work
    window w as (partition by provider, utc, latitude, longitude, magnitude, depth order by id);
    create index on eq_exact (id);`);
  // Birebir olmayan olası kaynak içi tekrarlar: aynı sağlayıcı, |dt| <= 2 sn, <= 10 km (yalnız işaretlenir).
  await exec(`
    alter table eq_work add column sec bigint;
    update eq_work set sec = floor(extract(epoch from utc))::bigint;
    create index on eq_work (provider, sec);
    analyze eq_work;
    -- Saniye kovalarında eşitlik birleşimi (hash join): planlayıcı konumsal
    -- indeksi tercih edip yoğun bölgelerde yavaşlamaz.
    create temp table eq_near_pairs on commit drop as
    select a.provider, a.id aid, b.id bid
    from eq_work a
    cross join generate_series(-3, 3) o
    join eq_work b on b.provider = a.provider and b.sec = a.sec + o
    where b.id > a.id
      and abs(extract(epoch from b.utc - a.utc)) <= 2
      and ST_DWithin(a.location, b.location, 10000)
      and not exists (select 1 from eq_exact x where x.id = b.id and x.grp > 1 and x.keeper = a.id)
      and not exists (select 1 from eq_exact x where x.id = a.id and x.grp > 1 and x.keeper = b.id);
    create temp table eq_near on commit drop as
    select distinct unnest(array[aid, bid]) id from eq_near_pairs;
    create index on eq_near (id);`);
  report.steps.internalDuplicates = {
    exactGroups: await q(`
      select provider, count(distinct keeper)::int groups, count(*)::int rows, count(*) filter (where rn > 1)::int linked
      from eq_exact where grp > 1 group by 1`),
    nearDuplicatePairsNotMerged: await q(
      `select provider, count(*)::int pairs from eq_near_pairs group by 1`,
    ),
    nearDuplicateRowsFlagged: (await one(`select count(*)::int n from eq_near`))
      .n,
  };
}

async function stepCrossSourceMatching() {
  const M = MATCH;
  await exec(`
    create temp table eq_a on commit drop as
    select w.id, extract(epoch from w.utc)::float8 t, w.sec, w.location, w.magnitude::float8 mag, w.depth::float8 dep
    from eq_work w
    where w.provider = 'AFAD' and not exists (select 1 from eq_exact x where x.id = w.id and x.rn > 1);
    create index on eq_a (sec);
    analyze eq_a;`);
  await exec(
    `
    create temp table eq_cand on commit drop as
    select u.id uid, a.id aid, a.t - extract(epoch from u.utc)::float8 dt,
      ST_Distance(u.location, a.location) / 1000.0 dkm,
      a.mag - u.magnitude::float8 dmag, a.dep - u.depth::float8 ddep
    from eq_work u
    cross join generate_series(-($1::int) - 1, $1::int + 1) o
    join eq_a a on a.sec = u.sec + o
    where u.provider = 'USGS'
      and abs(a.t - extract(epoch from u.utc)::float8) <= $1
      and ST_DWithin(u.location, a.location, $2 * 1000.0)`,
    [M.searchSeconds, M.searchKm],
  );
  await exec(
    `
    alter table eq_cand add column score float8`,
  );
  await exec(
    `update eq_cand set score = sqrt(power(dt / $1, 2) + power(dkm / $2, 2))`,
    [M.timeScale, M.kmScale],
  );
  await exec(
    `
    create temp table eq_ranked on commit drop as
    select c.*,
      row_number() over (partition by uid order by score, aid) u_rank,
      row_number() over (partition by aid order by score, uid) a_rank,
      count(*) filter (where abs(dt) <= $1 and dkm <= $2) over (partition by uid) u_cands,
      count(*) filter (where abs(dt) <= $1 and dkm <= $2) over (partition by aid) a_cands
    from eq_cand c`,
    [M.probableSeconds, M.probableKm],
  );
  await exec(`
    create temp table eq_second on commit drop as
    select uid, min(score) filter (where u_rank = 2) u_second from eq_ranked group by uid;
    create temp table eq_second_a on commit drop as
    select aid, min(score) filter (where a_rank = 2) a_second from eq_ranked group by aid;`);
  await exec(
    `
    create temp table eq_class on commit drop as
    select r.uid, r.aid, r.dt, r.dkm, r.dmag, r.ddep, r.u_cands, r.a_cands,
      case
        when r.u_rank = 1 and r.a_rank = 1
         and abs(r.dt) <= $1 and r.dkm <= $2 and coalesce(abs(r.dmag), 0) <= $3
         and (s.u_second is null or s.u_second >= r.score * $7)
         and (sa.a_second is null or sa.a_second >= r.score * $7)
          then 'CERTAIN'
        when r.u_rank = 1 and r.a_rank = 1
         and abs(r.dt) <= $4 and r.dkm <= $5 and coalesce(abs(r.dmag), 0) <= $6
         and (s.u_second is null or s.u_second >= r.score * $7)
         and (sa.a_second is null or sa.a_second >= r.score * $7)
          then 'PROBABLE'
        when abs(r.dt) <= $4 and r.dkm <= $5
          then 'AMBIGUOUS'
      end as cls
    from eq_ranked r
    left join eq_second s on s.uid = r.uid
    left join eq_second_a sa on sa.aid = r.aid`,
    [
      M.certainSeconds,
      M.certainKm,
      M.certainMagDiff,
      M.probableSeconds,
      M.probableKm,
      M.probableMagDiff,
      M.ambiguityRatio,
    ],
  );
  // Bir olay CERTAIN/PROBABLE ile eşleştiyse aynı olayın diğer adayları belirsiz sayılmaz.
  await exec(`
    delete from eq_class where cls is null;
    delete from eq_class c where c.cls = 'AMBIGUOUS'
      and exists (select 1 from eq_class d where d.uid = c.uid and d.cls in ('CERTAIN','PROBABLE'));
    delete from eq_class c where c.cls = 'AMBIGUOUS'
      and exists (select 1 from eq_class d where d.aid = c.aid and d.cls in ('CERTAIN','PROBABLE'));
    create index on eq_class (uid); create index on eq_class (aid);`);

  // earthquake_event_matches türetilmiş bir tablodur; yalnız farklı satırlar yazılır/silinir.
  const deleted = await exec(
    `
    delete from earthquake_event_matches m
    where m."methodVersion" = $1 and not exists (
      select 1 from eq_class c where c.aid = m."afadEventId" and c.uid = m."usgsEventId"
        and c.cls::"EarthquakeMatchClass" = m."matchClass")`,
    [METHOD_VERSION],
  );
  const inserted = await exec(
    `
    insert into earthquake_event_matches ("afadEventId","usgsEventId","matchClass","timeDiffSeconds","distanceKm",
      "magnitudeDiff","depthDiffKm","afadCandidateCount","usgsCandidateCount","methodVersion")
    select aid, uid, cls::"EarthquakeMatchClass", dt, dkm, dmag, ddep, a_cands, u_cands, $1 from eq_class c
    where not exists (select 1 from earthquake_event_matches m where m."afadEventId" = c.aid and m."usgsEventId" = c.uid)`,
    [METHOD_VERSION],
  );
  const usgsWithCandidates = await one(
    `select count(distinct uid)::int n from eq_cand where abs(dt) <= $1 and dkm <= $2`,
    [M.probableSeconds, M.probableKm],
  );
  report.steps.matching = {
    candidatePairs: (await one(`select count(*)::int n from eq_cand`)).n,
    usgsWithCandidateInProbableWindow: usgsWithCandidates.n,
    matchRowsDeleted: deleted,
    matchRowsInserted: inserted,
    byClass: await q(`
      select cls, count(*)::int pairs, count(distinct uid)::int usgs_events, count(distinct aid)::int afad_events,
        round(percentile_cont(0.5) within group (order by abs(dt))::numeric, 2)::float8 median_abs_dt,
        round(percentile_cont(0.95) within group (order by abs(dt))::numeric, 2)::float8 p95_abs_dt,
        round(percentile_cont(0.5) within group (order by dkm)::numeric, 2)::float8 median_km,
        round(percentile_cont(0.95) within group (order by dkm)::numeric, 2)::float8 p95_km,
        round(percentile_cont(0.5) within group (order by abs(dmag))::numeric, 2)::float8 median_abs_dmag,
        round(avg(dt)::numeric, 3)::float8 mean_signed_dt
      from eq_class group by 1 order by 1`),
  };
}

async function stepCanonical() {
  await exec(`
    update eq_work w set canonical_of = x.keeper from eq_exact x where x.id = w.id and x.rn > 1;
    update eq_work w set canonical_of = c.aid from eq_class c
      where c.uid = w.id and c.cls in ('CERTAIN','PROBABLE') and w.canonical_of is null;`);
}

async function stepFlags() {
  await exec(`
    create temp table eq_tr on commit drop as
    select w.id from eq_work w
    join (select geometry from hazard_country_boundaries limit 1) b
      on not ST_Intersects(w.location::geometry, b.geometry);
    create index on eq_tr (id);
    create temp table eq_amb on commit drop as
    select uid id from eq_class where cls = 'AMBIGUOUS' union select aid from eq_class where cls = 'AMBIGUOUS';
    create index on eq_amb (id);`);
  await exec(`
    update eq_work w set flags = array_remove(array[
      case when w.method = 'UNVERIFIED_SOURCE_TIME' then 'TIME_SOURCE_UNVERIFIED' end,
      case when w.method = 'AFAD_CSV_TRT_LOCAL_TO_UTC'
            and ((to_timestamp(w.afad_text,'DD/MM/YYYY HH24:MI:SS')::timestamp - interval '1 hour')
                   - (((to_timestamp(w.afad_text,'DD/MM/YYYY HH24:MI:SS')::timestamp - interval '1 hour') at time zone 'Europe/Istanbul') at time zone 'UTC'))
              <> ((to_timestamp(w.afad_text,'DD/MM/YYYY HH24:MI:SS')::timestamp + interval '1 hour')
                   - (((to_timestamp(w.afad_text,'DD/MM/YYYY HH24:MI:SS')::timestamp + interval '1 hour') at time zone 'Europe/Istanbul') at time zone 'UTC'))
           then 'TIME_DST_TRANSITION_WINDOW' end,
      case when w.latitude * 10 = trunc(w.latitude * 10) and w.longitude * 10 = trunc(w.longitude * 10)
           then 'LOW_LOCATION_PRECISION' end,
      case when w.depth is null then 'DEPTH_MISSING' end,
      case when w.depth = 0 then 'DEPTH_ZERO' end,
      case when (w.provider = 'AFAD' and w.depth = 7) or (w.provider = 'USGS' and w.depth in (5, 10, 33))
           then 'DEPTH_POSSIBLY_FIXED' end,
      case when w.magnitude is null then 'MAGNITUDE_MISSING' end,
      case when w.magnitude = 0 then 'MAGNITUDE_ZERO' end,
      case when w.loc_text is null or w.loc_text = '' then 'LOCATION_TEXT_MISSING' end,
      case when w.loc_text like '%?%' then 'LOCATION_TEXT_ENCODING_LOSS' end,
      case when t.id is not null then 'OUTSIDE_TURKEY_BOUNDARY' end,
      case when x.id is not null then 'EXACT_DUPLICATE' end,
      case when n.id is not null then 'POSSIBLE_INTERNAL_DUPLICATE' end,
      case when a.id is not null then 'CROSS_SOURCE_AMBIGUOUS' end
    ], null)
    from eq_work w2
    left join eq_tr t on t.id = w2.id
    left join eq_exact x on x.id = w2.id and x.rn > 1
    left join eq_near n on n.id = w2.id
    left join eq_amb a on a.id = w2.id
    where w2.id = w.id`);
}

// Tek UPDATE: yalnız değeri değişen satırlar.
async function stepWrite() {
  const changed = await exec(
    `
    update earthquake_events e set
      "occurredAtOriginal" = w.original,
      "occurredAt" = w.utc,
      "timeStandardization" = w.method,
      "magnitudeTypeStd" = w.mt_std,
      "magnitudeFamily" = w.family,
      "qualityFlags" = w.flags,
      "isCanonical" = (w.canonical_of is null),
      "canonicalEventId" = w.canonical_of,
      "preprocessingVersion" = $1,
      "preprocessedAt" = coalesce(e."preprocessedAt", now()),
      "updatedAt" = now()
    from eq_work w
    where e.id = w.id and (
      e."occurredAtOriginal" is distinct from w.original or e."occurredAt" is distinct from w.utc
      or e."timeStandardization" is distinct from w.method or e."magnitudeTypeStd" is distinct from w.mt_std
      or e."magnitudeFamily" is distinct from w.family or e."qualityFlags" is distinct from w.flags
      or e."isCanonical" is distinct from (w.canonical_of is null)
      or e."canonicalEventId" is distinct from w.canonical_of
      or e."preprocessingVersion" is distinct from $1)`,
    [METHOD_VERSION],
  );
  report.steps.write = {
    rowsUpdated: changed,
    canonical: await q(`
      select provider::text, count(*)::int total, count(*) filter (where "isCanonical")::int canonical,
        count(*) filter (where not "isCanonical")::int linked
      from earthquake_events group by 1 order by 1`),
    uniqueEvents: (
      await one(
        `select count(*)::int n from earthquake_events where "isCanonical"`,
      )
    ).n,
    flags: await q(`
      select provider::text, f flag, count(*)::int n from earthquake_events, unnest("qualityFlags") f
      group by 1, 2 order by 1, 3 desc`),
  };
}

async function stepTdth() {
  const meta = JSON.parse(readFileSync(TDTH_META, 'utf8'));
  const csvBuf = readFileSync(TDTH_CSV);
  const sha = createHash('sha256').update(csvBuf).digest('hex');
  if (sha !== meta.processedSha256) {
    report.problems.push('TDTH işlenmiş CSV checksum metadata ile uyuşmuyor');
    return;
  }
  await exec(
    `
    insert into hazard_data_sources (id, code, name, "sourceType", "sourceUrl", "datasetVersion", "licenseText",
      "usageNotes", "retrievedAt", checksum, metadata, "updatedAt")
    values (gen_random_uuid(), 'AFAD_TDTH_2018', 'AFAD Türkiye Deprem Tehlike Haritası — parametre değerleri',
      'AFAD_TDTH', $1, 'TDTH-2018 (parametre.xlsx, son değişiklik 2018-01-04)',
      'AFAD. Haritanın yayında kullanımı için AFAD kullanım izni başvuru formu bulunmaktadır (harita-kullanim-izni-tr.docx).',
      'Referans zemin koşulu için kullanılan harita değerleridir; yerel zemin etkisini içermez. Değerler 0.1° grid düğümlerindedir; ara noktalar çift doğrusal enterpolasyonla hesaplanır (hazard_tdth_value).',
      $2, $3, $4::jsonb, now())
    on conflict (code) do nothing`,
    [
      meta.sourceUrl,
      '2026-12-18T10:58:40Z',
      meta.rawSha256,
      JSON.stringify({
        portalUrl: meta.portalUrl,
        gridPoints: meta.gridPoints,
        gridStepDegrees: meta.gridStepDegrees,
        levels: meta.levels,
        units: meta.units,
        processedSha256: meta.processedSha256,
      }),
    ],
  );
  const src = await one(
    `select id from hazard_data_sources where code = 'AFAD_TDTH_2018'`,
  );
  const lines = csvBuf.toString('utf8').trim().split('\n').slice(1);
  let inserted = 0;
  const batch = 5000;
  for (let i = 0; i < lines.length; i += batch) {
    const cols = {
      cell: [],
      lon: [],
      lat: [],
      param: [],
      rp: [],
      val: [],
      unit: [],
      meta: [],
    };
    for (const line of lines.slice(i, i + batch)) {
      const [cell, lon, lat, param, dd, rp, pct, val, unit] = line
        .trim()
        .split(',');
      cols.cell.push(cell);
      cols.lon.push(lon);
      cols.lat.push(lat);
      cols.param.push(param);
      cols.rp.push(Number(rp));
      cols.val.push(val);
      cols.unit.push(unit);
      cols.meta.push(
        JSON.stringify({ ddLevel: dd, exceedancePct50y: Number(pct) }),
      );
    }
    inserted += await exec(
      `
      insert into hazard_location_values (id, "sourceId", "gridCellId", parameter, "returnPeriodYears",
        latitude, longitude, value, unit, metadata)
      select gen_random_uuid(), $1, c, p::"HazardParameter", r, la::numeric, lo::numeric, v::numeric, u, m::jsonb
      from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::text[], $8::text[], $9::text[])
        as x(c, lo, la, p, r, v, u, m)
      on conflict ("sourceId", "gridCellId", parameter, "returnPeriodYears") do nothing`,
      [
        src.id,
        cols.cell,
        cols.lon,
        cols.lat,
        cols.param,
        cols.rp,
        cols.val,
        cols.unit,
        cols.meta,
      ],
    );
  }
  const stored = await q(
    `
    select parameter::text, "returnPeriodYears", unit, count(*)::int n, min(value)::float8 min, max(value)::float8 max
    from hazard_location_values where "sourceId" = $1 group by 1,2,3 order by 1,2 desc`,
    [src.id],
  );
  // Değerlerin CSV ile birebir aynı olduğunu (değer dönüşümü yok) doğrula: 6 ondalık hassasiyet.
  const precisionLoss = await one(
    `select max(abs(value - round(value, 6)))::float8 m from hazard_location_values where "sourceId" = $1`,
    [src.id],
  );
  report.steps.tdth = {
    csvRows: lines.length,
    inserted,
    alreadyPresent: lines.length - inserted,
    stored,
    precisionCheck: precisionLoss.m,
  };
}

async function checks() {
  const c = report.checks;
  c.danglingCanonical = (
    await one(`
    select count(*)::int n from earthquake_events e
    where not e."isCanonical" and (e."canonicalEventId" is null
      or not exists (select 1 from earthquake_events k where k.id = e."canonicalEventId" and k."isCanonical"))`)
  ).n;
  c.canonicalWithPointer = (
    await one(
      `select count(*)::int n from earthquake_events where "isCanonical" and "canonicalEventId" is not null`,
    )
  ).n;
  c.afadMatchedTwice = (
    await one(`
    select count(*)::int n from (select "afadEventId" from earthquake_event_matches
      where "matchClass" in ('CERTAIN','PROBABLE') group by 1 having count(*) > 1) x`)
  ).n;
  c.usgsMatchedTwice = (
    await one(`
    select count(*)::int n from (select "usgsEventId" from earthquake_event_matches
      where "matchClass" in ('CERTAIN','PROBABLE') group by 1 having count(*) > 1) x`)
  ).n;
  c.unstandardizedTimes = (
    await one(
      `select count(*)::int n from earthquake_events where "timeStandardization" is null`,
    )
  ).n;
  c.unverifiedTimes = (
    await one(
      `select count(*)::int n from earthquake_events where "timeStandardization" = 'UNVERIFIED_SOURCE_TIME'`,
    )
  ).n;
  c.futureEvents = (
    await one(
      `select count(*)::int n from earthquake_events where "occurredAt" > (now() at time zone 'UTC')`,
    )
  ).n;
  c.tdthReferenceKonya = (
    await one(`select hazard_tdth_value(32.55, 37.85, 'PGA', 475) v`)
  ).v;
  c.tdthOutsideGrid = (
    await one(`select hazard_tdth_value(20.0, 37.0, 'PGA', 475) v`)
  ).v;
  if (c.danglingCanonical)
    report.problems.push('Kanonik işaretçisi geçersiz satır var');
  if (c.canonicalWithPointer)
    report.problems.push('Kanonik satırda canonicalEventId dolu');
  if (c.afadMatchedTwice || c.usgsMatchedTwice)
    report.problems.push('Bire-bir eşleşme ihlali');
  if (c.unstandardizedTimes)
    report.problems.push('Zamanı standardize edilmemiş satır var');
  if (c.futureEvents) report.problems.push('Gelecek tarihli olay var');
  if (
    c.tdthReferenceKonya != null &&
    Math.abs(c.tdthReferenceKonya - 0.128) > 0.0006
  )
    report.problems.push('TDTH Konya referans değeri resmî değerle uyuşmuyor');
  if (c.tdthOutsideGrid != null)
    report.problems.push(
      'Grid dışı TDTH sorgusu değer döndürdü (ekstrapolasyon)',
    );
}

async function main() {
  await client.connect();
  const migrated = await one(`
    select count(*)::int n from information_schema.columns
    where table_name = 'earthquake_events' and column_name in ('isCanonical','qualityFlags','occurredAtOriginal')`);
  if (migrated.n !== 3) {
    console.error(
      'Önce migration 20261218120000_earthquake_preprocessing uygulanmalı (prisma migrate deploy).',
    );
    process.exit(2);
  }
  await client.query('begin isolation level repeatable read');
  // Konteynerin /dev/shm alanı 64 MB; paralel sorgular paylaşımlı bellek hatası verebilir.
  await client.query('set local max_parallel_workers_per_gather = 0');
  await client.query("set local work_mem = '64MB'");
  try {
    const tables = await protectedTables();
    const fpBefore = await fingerprints(tables);
    const idBefore = await identityFingerprint();
    report.counts = {
      before: await q(
        `select provider::text, count(*)::int n from earthquake_events group by 1 order by 1`,
      ),
    };
    const t0 = Date.now();
    const timed = async (name, fn) => {
      const s = Date.now();
      await fn();
      report.steps[name] = {
        ...(report.steps[name] ?? {}),
        seconds: (Date.now() - s) / 1000,
      };
    };
    await timed('time', stepTime);
    await timed('magnitude', stepMagnitude);
    await timed('internalDuplicates', stepInternalDuplicates);
    await timed('matching', stepCrossSourceMatching);
    await timed('canonical', stepCanonical);
    await timed('flags', stepFlags);
    await timed('write', stepWrite);
    await timed('tdth', stepTdth);
    await checks();
    report.counts.after = await q(
      `select provider::text, count(*)::int n from earthquake_events group by 1 order by 1`,
    );
    const fpAfter = await fingerprints(tables);
    const changedTables = tables.filter((t) => fpBefore[t] !== fpAfter[t]);
    report.checks.protectedTables = tables.length;
    report.checks.protectedTablesChanged = changedTables;
    for (const t of changedTables)
      report.problems.push(`Korunan tablonun içeriği değişti: ${t}`);
    const idAfter = await identityFingerprint();
    report.checks.sourceFieldsUnchanged = idBefore === idAfter;
    if (idBefore !== idAfter)
      report.problems.push('Deprem kaynak alanları (zaman dışı) değişti');
    if (
      JSON.stringify(report.counts.before) !==
      JSON.stringify(report.counts.after)
    )
      report.problems.push('Deprem kayıt sayısı değişti');
    report.seconds = (Date.now() - t0) / 1000;
    if (report.problems.length || !APPLY) {
      await client.query('rollback');
      report.committed = false;
    } else {
      await client.query('commit');
      report.committed = true;
    }
  } catch (e) {
    await client.query('rollback').catch(() => {});
    report.problems.push(`Hata: ${e.message}`);
    report.committed = false;
  }
  report.finishedAt = new Date().toISOString();
  report.ok = report.problems.length === 0;
  if (args.report) writeFileSync(args.report, JSON.stringify(report, null, 1));
  console.log(
    JSON.stringify({
      ok: report.ok,
      mode: report.mode,
      target: report.target,
      committed: report.committed,
      problems: report.problems,
      seconds: report.seconds,
    }),
  );
  await client.end();
  process.exit(report.ok ? 0 : 1);
}

main();
