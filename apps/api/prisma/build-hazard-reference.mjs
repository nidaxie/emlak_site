#!/usr/bin/env node
/**
 * FAZ 6 / Paket 2 — Türkiye ulusal DD-2 PGA referans dağılımının üretilmesi.
 *
 * Yöntem (rapor §7-8):
 *   - Türkiye kara alanı: etkin geoBoundaries ADM0 poligonu (admin_boundaries).
 *   - Eşit alanlı örnekleme: Türkiye merkezli Lambert Azimutal Eşit Alan
 *     projeksiyonunda (lat_0=39, lon_0=35, WGS84) düzenli kare ızgara. Her
 *     hücrenin merkezi poligonun içindeyse hücre bir örnektir; her örnek aynı
 *     alanı (spacing² m²) temsil eder. TDTH grid düğümleri (0,1°) eşit alan
 *     temsil etmez (boylam aralığı enlemle daralır, kıyı/sınır hücreleri
 *     kısmen denizdir); bu nedenle referans düğümlerden değil eşit alanlı
 *     ızgaradan kurulur.
 *   - Her örneğin PGA değeri, ilan için kullanılan fonksiyonla (çift doğrusal
 *     hazard_tdth_value, DD-2 = 475 yıl) hesaplanır; böylece x ile p_i aynı
 *     enterpolasyondan gelir.
 *   - PGA'sı hesaplanamayan (grid kapsamı dışı) örnekler dağılıma girmez ve
 *     sayıları metadata'ya yazılır.
 *   - Dağılım değişmezdir: aynı kod yeniden çalıştırılırsa değerlerin
 *     sağlama toplamı karşılaştırılır; farklıysa hata verilir (yeni yöntem =
 *     yeni kod).
 *
 * Varsayılan DRY-RUN (hesaplar, raporlar, yazmaz):
 *   node prisma/build-hazard-reference.mjs --spacing=2000
 *   node prisma/build-hazard-reference.mjs --spacing=2000 --apply --activate
 * emlak dışındaki hedefler için --confirm-target=<db> gerekir.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import pg from 'pg';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);
const APPLY = Boolean(args.apply);
const ACTIVATE = Boolean(args.activate);
const SPACING = Number(args.spacing ?? 2000);
const LAEA =
  '+proj=laea +lat_0=39 +lon_0=35 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs';
const TDTH_CODE = 'AFAD_TDTH_2018';
const CODE =
  args.code ?? `TR-ADM0-LAEA-${SPACING / 1000}KM-TDTH2018-DD2-PGA-v1`;

if (!Number.isInteger(SPACING) || SPACING < 500 || SPACING > 50000) {
  console.error('--spacing 500..50000 m arasında bir tamsayı olmalı');
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL gerekli');
  process.exit(2);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const db = (await client.query('select current_database() d')).rows[0].d;
if (APPLY && db !== 'emlak' && args['confirm-target'] !== db) {
  console.error(`hedef ${db}: --confirm-target=${db} gerekli`);
  process.exit(2);
}

const started = Date.now();
const report = { database: db, code: CODE, spacingM: SPACING, apply: APPLY };
try {
  await client.query('SET max_parallel_workers_per_gather = 0');
  await client.query("SET work_mem = '128MB'");
  const src = await client.query(
    'SELECT id FROM hazard_data_sources WHERE code = $1',
    [TDTH_CODE],
  );
  if (!src.rows[0]) throw new Error(`${TDTH_CODE} kaynağı yok`);
  const adm0 = await client.query(
    `SELECT dataset, "sourceVersion", count(*) OVER () AS n
       FROM admin_boundaries WHERE level = 'ADM0' AND "isActive"`,
  );
  if (adm0.rows.length !== 1) {
    throw new Error(`etkin ADM0 poligonu sayısı ${adm0.rows.length} (1 olmalı)`);
  }
  report.boundary = adm0.rows[0];

  await client.query(`
    CREATE TEMP TABLE adm_laea AS
    SELECT ST_Subdivide(ST_Transform(geom, '${LAEA}'), 128) AS g
    FROM admin_boundaries WHERE level = 'ADM0' AND "isActive"`);
  await client.query('CREATE INDEX ON adm_laea USING gist (g)');
  await client.query('ANALYZE adm_laea');
  await client.query(
    `CREATE TEMP TABLE samples AS
     WITH b AS (SELECT ST_Extent(g) AS e FROM adm_laea),
     pts AS (
       SELECT (i + 0.5) * $1::float8 AS x, (j + 0.5) * $1::float8 AS y
       FROM b,
         generate_series(floor(ST_XMin(e) / $1)::int - 1, ceil(ST_XMax(e) / $1)::int) i,
         generate_series(floor(ST_YMin(e) / $1)::int - 1, ceil(ST_YMax(e) / $1)::int) j
     ),
     inside AS (
       SELECT x, y FROM pts p
       WHERE EXISTS (SELECT 1 FROM adm_laea a WHERE ST_Intersects(a.g, ST_SetSRID(ST_MakePoint(p.x, p.y), 0)))
     ),
     geo AS (
       SELECT x, y, ST_Transform(ST_SetSRID(ST_MakePoint(x, y), 0), '${LAEA}', 4326) AS w
       FROM inside
     )
     SELECT row_number() OVER (ORDER BY y, x)::int AS sample_no,
       round(ST_X(w)::numeric, 6) AS lon, round(ST_Y(w)::numeric, 6) AS lat,
       round(hazard_tdth_value(ST_X(w), ST_Y(w), 'PGA', 475, '${TDTH_CODE}')::numeric, 6) AS pga
     FROM geo`,
    [SPACING],
  );
  const stats = (
    await client.query(`
      SELECT count(*)::int AS cells, count(pga)::int AS with_value,
        (count(*) - count(pga))::int AS without_value,
        min(pga)::float8 AS min, max(pga)::float8 AS max, avg(pga)::float8 AS mean,
        percentile_disc(ARRAY[0.2, 0.4, 0.5, 0.6, 0.8]) WITHIN GROUP (ORDER BY pga) AS q,
        count(DISTINCT pga)::int AS distinct_values
      FROM samples`)
  ).rows[0];
  const area = (
    await client.query(
      `SELECT ST_Area(ST_Transform(geom, '${LAEA}')) / 1e6 AS laea_km2,
              ST_Area(geom::geography) / 1e6 AS geodesic_km2
       FROM admin_boundaries WHERE level = 'ADM0' AND "isActive"`,
    )
  ).rows[0];
  // Sağlama toplamı: sıra no + değer (6 ondalık), sıralı.
  const checksumRows = await client.query(
    `SELECT sample_no, lon::text, lat::text, pga::text FROM samples
     WHERE pga IS NOT NULL ORDER BY sample_no`,
  );
  const hash = createHash('sha256');
  for (const r of checksumRows.rows) {
    hash.update(`${r.sample_no},${r.lon},${r.lat},${r.pga}\n`);
  }
  const checksum = hash.digest('hex');
  report.samples = {
    ...stats,
    representedKm2: (stats.with_value * SPACING * SPACING) / 1e6,
    boundaryLaeaKm2: Number(area.laea_km2),
    boundaryGeodesicKm2: Number(area.geodesic_km2),
    checksum,
  };
  // Sınıf sınırlarına karşılık gelen PGA değerleri (açıklama için).
  const thresholds = (
    await client.query(`
      SELECT k, (SELECT min(pga) FROM (
        SELECT pga, row_number() OVER (ORDER BY pga) AS rn, count(*) OVER () AS n
        FROM samples WHERE pga IS NOT NULL) s
        WHERE 100.0 * (rn - 1) / n >= k)::float8 AS min_pga_reaching
      FROM unnest(ARRAY[20, 40, 60, 80]) k ORDER BY k`)
  ).rows;
  report.classThresholds = thresholds;

  const existing = await client.query(
    `SELECT id, "valuesChecksum", "isActive" FROM hazard_reference_distributions WHERE code = $1`,
    [CODE],
  );
  if (existing.rows[0] && existing.rows[0].valuesChecksum !== checksum) {
    throw new Error(
      `${CODE} zaten var ve değerleri farklı (değişmez dağılım); yeni bir --code kullanın`,
    );
  }

  if (APPLY) {
    await client.query('BEGIN');
    let id = existing.rows[0]?.id;
    if (!id) {
      const metadata = {
        description:
          'Türkiye kara alanı (geoBoundaries ADM0) üzerinde eşit alanlı (LAEA) ızgara örneklemi; her örnek AFAD TDTH-2018 DD-2 PGA (VS30=760 m/s referans kaya) çift doğrusal enterpolasyon değeri.',
        boundary: report.boundary,
        laea: LAEA,
        sampleRule: 'hücre merkezi ADM0 poligonunun içinde (ST_Intersects)',
        valueRounding: '6 ondalık (g)',
        excludedWithoutValue: stats.without_value,
        quantiles: { p20: stats.q[0], p40: stats.q[1], p50: stats.q[2], p60: stats.q[3], p80: stats.q[4] },
        classThresholds: thresholds,
        min: stats.min,
        max: stats.max,
        mean: stats.mean,
        distinctValues: stats.distinct_values,
        representedKm2: report.samples.representedKm2,
        boundaryLaeaKm2: report.samples.boundaryLaeaKm2,
        boundaryGeodesicKm2: report.samples.boundaryGeodesicKm2,
        builtBy: 'apps/api/prisma/build-hazard-reference.mjs',
      };
      const ins = await client.query(
        `INSERT INTO hazard_reference_distributions
           (code, parameter, "returnPeriodYears", "valueSourceId", "boundaryDataset",
            "samplingMethod", projection, "gridSpacingM", interpolation, "sampleCount",
            "areaKm2", "valuesChecksum", "isActive", metadata)
         VALUES ($1, 'PGA', 475, $2, $3, 'EQUAL_AREA_GRID_CELL_CENTER', $4, $5,
            'BILINEAR_0.1DEG (hazard_tdth_value)', $6, $7, $8, false, $9)
         RETURNING id`,
        [
          CODE,
          src.rows[0].id,
          `${report.boundary.dataset}:${report.boundary.sourceVersion}`,
          LAEA,
          SPACING,
          stats.with_value,
          report.samples.representedKm2,
          checksum,
          JSON.stringify(metadata),
        ],
      );
      id = ins.rows[0].id;
      await client.query(
        `INSERT INTO hazard_reference_samples ("distributionId", "sampleNo", longitude, latitude, value)
         SELECT $1, sample_no, lon, lat, pga FROM samples WHERE pga IS NOT NULL`,
        [id],
      );
      report.inserted = true;
    } else {
      report.inserted = false;
    }
    if (ACTIVATE) {
      await client.query(
        `UPDATE hazard_reference_distributions SET "isActive" = false
         WHERE parameter = 'PGA' AND "returnPeriodYears" = 475 AND "isActive" AND id <> $1`,
        [id],
      );
      await client.query(
        `UPDATE hazard_reference_distributions SET "isActive" = true WHERE id = $1`,
        [id],
      );
      report.activated = true;
    }
    await client.query('COMMIT');
    report.distributionId = id;
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  report.elapsedSeconds = Math.round((Date.now() - started) / 100) / 10;
  await client.end();
  const out = JSON.stringify(report, null, 2);
  if (args.report) writeFileSync(String(args.report), out);
  console.log(out);
}
