// Paket 1: loads the FAZ 5 country boundaries into location_boundaries.
// Source: Natural Earth 1:10m Admin 0 Countries v5.1.2, public domain
// (https://www.naturalearthdata.com/about/terms-of-use/). Turkey plus its
// neighbours (incl. Northern Cyprus) so a point outside Turkey can be told
// apart from a coastal point that the 1:10m linework misses.
//
// Idempotent: rows are upserted by code. Invalid geometries are repaired with
// ST_MakeValid and the result is checked with ST_IsValid.
// Usage (DATABASE_URL must be set): node prisma/import-location-boundaries.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = dirname(fileURLToPath(import.meta.url));
const file = join(root, 'data', 'boundaries', 'natural-earth-10m-tr-region.geojson');
const collection = JSON.parse(readFileSync(file, 'utf8'));

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  for (const feature of collection.features) {
    await client.query(
      `INSERT INTO location_boundaries (code, name, source, geom, "importedAt")
       VALUES ($1, $2, $3,
         ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($4), 4326)), 3)),
         CURRENT_TIMESTAMP)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name, source = EXCLUDED.source,
             geom = EXCLUDED.geom, "importedAt" = EXCLUDED."importedAt"`,
      [
        feature.properties.code,
        feature.properties.name,
        collection.source.slice(0, 300),
        JSON.stringify(feature.geometry),
      ],
    );
  }
  const { rows } = await client.query(
    `SELECT code, ST_IsValid(geom) AS valid, ST_SRID(geom) AS srid,
            round((ST_Area(geom::geography) / 1e6)::numeric) AS km2
       FROM location_boundaries ORDER BY code`,
  );
  if (rows.some((row) => !row.valid || row.srid !== 4326)) {
    throw new Error('invalid boundary geometry');
  }
  await client.query('COMMIT');
  console.log(JSON.stringify(rows));
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
