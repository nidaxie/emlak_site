-- Paket 1 (FAZ 5.2B backend): location confirmation, coordinate integrity,
-- Project PostGIS, geocoding cache / usage and the FAZ 5 country boundary.
-- Additive and written by hand. Existing data was checked before the CHECK
-- constraints were added (dev: 144 properties, 4 with coordinates, 0 half
-- pairs, 0 out of range; 1 project without coordinates).
-- `prisma migrate dev` must not be used on this schema (see FAZ 5.0).

CREATE TYPE "LocationStatus" AS ENUM ('UNVERIFIED', 'GEOCODED', 'CONFIRMED');
CREATE TYPE "LocationSource" AS ENUM ('GEOCODER_CONFIRMED', 'MANUAL_PIN');
CREATE TYPE "GeocodeMatchLevel" AS ENUM ('BUILDING', 'STREET', 'NEIGHBORHOOD', 'DISTRICT', 'OTHER');

-- ---------------------------------------------------------------- properties
ALTER TABLE "properties"
  ADD COLUMN "siteHasMultipleBlocks" BOOLEAN,
  ADD COLUMN "locationStatus" "LocationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "locationSource" "LocationSource",
  ADD COLUMN "geocodeProvider" VARCHAR(30),
  ADD COLUMN "geocodeMatchLevel" "GeocodeMatchLevel",
  ADD COLUMN "geocodeConfidence" DECIMAL(4, 3),
  ADD COLUMN "geocodedAt" TIMESTAMP(3),
  ADD COLUMN "locationConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "confirmedAddressFingerprint" CHAR(64);

ALTER TABLE "properties"
  ADD CONSTRAINT "properties_coordinates_pair"
    CHECK (("latitude" IS NULL) = ("longitude" IS NULL)),
  ADD CONSTRAINT "properties_latitude_range"
    CHECK ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90),
  ADD CONSTRAINT "properties_longitude_range"
    CHECK ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180),
  ADD CONSTRAINT "properties_geocodeConfidence_range"
    CHECK ("geocodeConfidence" IS NULL OR "geocodeConfidence" BETWEEN 0 AND 1),
  ADD CONSTRAINT "properties_confirmedAddressFingerprint_format"
    CHECK ("confirmedAddressFingerprint" IS NULL OR "confirmedAddressFingerprint" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "properties_location_confirmed_complete"
    CHECK (
      "locationStatus" <> 'CONFIRMED' OR (
        "latitude" IS NOT NULL AND "locationSource" IS NOT NULL
        AND "locationConfirmedAt" IS NOT NULL
        AND "confirmedAddressFingerprint" IS NOT NULL
      )
    );

-- ---------------------------------------------------------------- projects
ALTER TABLE "projects"
  ADD COLUMN "location" geography(Point, 4326),
  ADD COLUMN "locationStatus" "LocationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN "locationSource" "LocationSource",
  ADD COLUMN "geocodeProvider" VARCHAR(30),
  ADD COLUMN "geocodeMatchLevel" "GeocodeMatchLevel",
  ADD COLUMN "geocodeConfidence" DECIMAL(4, 3),
  ADD COLUMN "geocodedAt" TIMESTAMP(3),
  ADD COLUMN "locationConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "confirmedAddressFingerprint" CHAR(64);

ALTER TABLE "projects"
  ADD CONSTRAINT "projects_coordinates_pair"
    CHECK (("latitude" IS NULL) = ("longitude" IS NULL)),
  ADD CONSTRAINT "projects_latitude_range"
    CHECK ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90),
  ADD CONSTRAINT "projects_longitude_range"
    CHECK ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180),
  ADD CONSTRAINT "projects_geocodeConfidence_range"
    CHECK ("geocodeConfidence" IS NULL OR "geocodeConfidence" BETWEEN 0 AND 1),
  ADD CONSTRAINT "projects_confirmedAddressFingerprint_format"
    CHECK ("confirmedAddressFingerprint" IS NULL OR "confirmedAddressFingerprint" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "projects_location_confirmed_complete"
    CHECK (
      "locationStatus" <> 'CONFIRMED' OR (
        "latitude" IS NOT NULL AND "locationSource" IS NOT NULL
        AND "locationConfirmedAt" IS NOT NULL
        AND "confirmedAddressFingerprint" IS NOT NULL
      )
    );

-- Same contract as properties: latitude/longitude are the write model, the
-- trigger keeps the geography point in step (X = longitude, Y = latitude).
CREATE OR REPLACE FUNCTION projects_sync_location()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.latitude IS NULL OR NEW.longitude IS NULL THEN
    NEW.location := NULL;
  ELSE
    NEW.location := ST_SetSRID(
      ST_MakePoint(NEW.longitude::double precision, NEW.latitude::double precision),
      4326
    )::geography;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER projects_sync_location
BEFORE INSERT OR UPDATE OF latitude, longitude, location ON "projects"
FOR EACH ROW
EXECUTE FUNCTION projects_sync_location();

CREATE INDEX "projects_location_gist" ON "projects" USING GIST ("location");

-- Backfill points for projects that already carry coordinates.
UPDATE "projects" SET "latitude" = "latitude" WHERE "latitude" IS NOT NULL;

-- ---------------------------------------------------------------- geocoding
-- Short-lived, provider-neutral cache. Deleting it never touches a listing's
-- coordinates. No API key or full request URL is stored.
CREATE TABLE "geocoding_cache" (
  "cacheKey" CHAR(64) NOT NULL,
  "operation" VARCHAR(20) NOT NULL,
  "provider" VARCHAR(30) NOT NULL,
  "status" VARCHAR(10) NOT NULL,
  "response" JSONB NOT NULL,
  "hitCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "geocoding_cache_pkey" PRIMARY KEY ("cacheKey"),
  CONSTRAINT "geocoding_cache_status" CHECK ("status" IN ('OK', 'EMPTY'))
);
CREATE INDEX "geocoding_cache_expiresAt_idx" ON "geocoding_cache"("expiresAt");

-- Backend calls only. Map tiles are requested by browsers and are not counted.
CREATE TABLE "geocoding_usage_daily" (
  "day" DATE NOT NULL,
  "provider" VARCHAR(30) NOT NULL,
  "operation" VARCHAR(20) NOT NULL,
  "requests" INTEGER NOT NULL DEFAULT 0,
  "credits" DECIMAL(10, 2) NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "geocoding_usage_daily_pkey" PRIMARY KEY ("day", "provider", "operation")
);

-- FAZ 5 country boundary (independent of the hazards tables). Loaded by
-- prisma/import-location-boundaries.mjs from Natural Earth (public domain).
CREATE TABLE "location_boundaries" (
  "code" VARCHAR(3) NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "source" VARCHAR(300) NOT NULL,
  "geom" geometry(MultiPolygon, 4326) NOT NULL,
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "location_boundaries_pkey" PRIMARY KEY ("code")
);
CREATE INDEX "location_boundaries_geom_gist" ON "location_boundaries" USING GIST ("geom");
