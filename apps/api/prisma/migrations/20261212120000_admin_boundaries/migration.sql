-- PAKET 3: country (ADM0), province (ADM1) and district (ADM2) boundaries.
-- Additive only. Extends the FAZ 5 location boundary module: the Natural Earth
-- country rows in "location_boundaries" stay as they are (neighbouring
-- countries and fallback). Loaded by prisma/import-admin-boundaries.mjs from
-- geoBoundaries gbOpen TUR (OSM-derived; ADM0/ADM1 CC BY-SA 2.0, ADM2 ODbL 1.0).
-- Rows of one import share "dataset"; exactly one dataset per level is active,
-- switched atomically at the end of a successful import.

CREATE TABLE "admin_boundaries" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "level" VARCHAR(4) NOT NULL,
  "dataset" VARCHAR(80) NOT NULL,
  "sourceId" VARCHAR(64) NOT NULL,
  "parentSourceId" VARCHAR(64),
  "name" VARCHAR(150) NOT NULL,
  "isoCode" VARCHAR(10),
  "cityId" UUID,
  "districtId" UUID,
  "matchStatus" VARCHAR(16) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "source" VARCHAR(300) NOT NULL,
  "license" VARCHAR(120) NOT NULL,
  "sourceVersion" VARCHAR(40) NOT NULL,
  "geom" geometry(MultiPolygon, 4326) NOT NULL,
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admin_boundaries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admin_boundaries_level_check" CHECK ("level" IN ('ADM0', 'ADM1', 'ADM2')),
  CONSTRAINT "admin_boundaries_match_check" CHECK ("matchStatus" IN ('MATCHED', 'UNMATCHED', 'AMBIGUOUS', 'NOT_APPLICABLE')),
  CONSTRAINT "admin_boundaries_city_fkey" FOREIGN KEY ("cityId") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "admin_boundaries_district_fkey" FOREIGN KEY ("districtId") REFERENCES "districts"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "admin_boundaries_dataset_level_source_key" ON "admin_boundaries" ("dataset", "level", "sourceId");
CREATE INDEX "admin_boundaries_geom_gist" ON "admin_boundaries" USING GIST ("geom");
CREATE INDEX "admin_boundaries_level_active_idx" ON "admin_boundaries" ("level", "isActive");
CREATE INDEX "admin_boundaries_city_idx" ON "admin_boundaries" ("cityId");
CREATE INDEX "admin_boundaries_district_idx" ON "admin_boundaries" ("districtId");
