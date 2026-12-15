-- YUVA hazard data foundation. This migration adds storage only; it does not
-- import third-party datasets or calculate a hazard score.
CREATE TYPE "HazardDataSourceType" AS ENUM (
  'AFAD_TDTH', 'AFAD_EVENT', 'USGS', 'KANDILLI', 'MTA', 'OTHER'
);
CREATE TYPE "EarthquakeEventProvider" AS ENUM ('AFAD', 'USGS', 'KANDILLI', 'OTHER');
CREATE TYPE "HazardParameter" AS ENUM ('PGA', 'PGV', 'SS', 'S1', 'SDS', 'SD1');
CREATE TYPE "AssessmentStatus" AS ENUM ('COMPLETE', 'PARTIAL', 'INSUFFICIENT_DATA');

CREATE TABLE "hazard_data_sources" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "sourceType" "HazardDataSourceType" NOT NULL,
  "sourceUrl" TEXT,
  "datasetVersion" TEXT,
  "licenseText" TEXT,
  "usageNotes" TEXT,
  "retrievedAt" TIMESTAMP(3),
  "checksum" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "hazard_data_sources_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hazard_data_sources_code_key" ON "hazard_data_sources"("code");
CREATE INDEX "hazard_data_sources_sourceType_idx" ON "hazard_data_sources"("sourceType");

CREATE TABLE "earthquake_events" (
  "id" UUID NOT NULL,
  "sourceId" UUID NOT NULL,
  "externalId" TEXT NOT NULL,
  "provider" "EarthquakeEventProvider" NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "latitude" DECIMAL(9,6) NOT NULL,
  "longitude" DECIMAL(9,6) NOT NULL,
  "depthKm" DECIMAL(8,3),
  "magnitude" DECIMAL(4,2),
  "magnitudeType" TEXT,
  "eventType" TEXT,
  "locationText" TEXT,
  "isReviewed" BOOLEAN NOT NULL DEFAULT false,
  "rawPayload" JSONB,
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "location" geography(Point,4326),
  CONSTRAINT "earthquake_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "earthquake_events_latitude_check" CHECK ("latitude" BETWEEN -90 AND 90),
  CONSTRAINT "earthquake_events_longitude_check" CHECK ("longitude" BETWEEN -180 AND 180),
  CONSTRAINT "earthquake_events_magnitude_check" CHECK ("magnitude" IS NULL OR "magnitude" BETWEEN -2 AND 10),
  CONSTRAINT "earthquake_events_depth_check" CHECK ("depthKm" IS NULL OR "depthKm" >= 0)
);
CREATE UNIQUE INDEX "earthquake_events_sourceId_externalId_key" ON "earthquake_events"("sourceId", "externalId");
CREATE INDEX "earthquake_events_occurredAt_idx" ON "earthquake_events"("occurredAt");
CREATE INDEX "earthquake_events_magnitude_idx" ON "earthquake_events"("magnitude");
CREATE INDEX "earthquake_events_sourceId_occurredAt_idx" ON "earthquake_events"("sourceId", "occurredAt");
CREATE INDEX "earthquake_events_location_gist" ON "earthquake_events" USING GIST ("location");

CREATE OR REPLACE FUNCTION earthquake_events_sync_location()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."location" := ST_SetSRID(
    ST_MakePoint(NEW."longitude"::double precision, NEW."latitude"::double precision), 4326
  )::geography;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "earthquake_events_sync_location_trigger"
BEFORE INSERT OR UPDATE OF "latitude", "longitude" ON "earthquake_events"
FOR EACH ROW EXECUTE FUNCTION earthquake_events_sync_location();

CREATE TABLE "fault_segments" (
  "id" UUID NOT NULL,
  "sourceId" UUID NOT NULL,
  "externalId" TEXT NOT NULL,
  "name" TEXT,
  "faultType" TEXT,
  "lengthKm" DECIMAL(10,3),
  "properties" JSONB,
  "geometry" geometry(MultiLineString,4326),
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "fault_segments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fault_segments_length_check" CHECK ("lengthKm" IS NULL OR "lengthKm" >= 0)
);
CREATE UNIQUE INDEX "fault_segments_sourceId_externalId_key" ON "fault_segments"("sourceId", "externalId");
CREATE INDEX "fault_segments_sourceId_idx" ON "fault_segments"("sourceId");
CREATE INDEX "fault_segments_geometry_gist" ON "fault_segments" USING GIST ("geometry");

CREATE TABLE "hazard_location_values" (
  "id" UUID NOT NULL,
  "sourceId" UUID NOT NULL,
  "gridCellId" TEXT,
  "parameter" "HazardParameter" NOT NULL,
  "returnPeriodYears" INTEGER,
  "latitude" DECIMAL(9,6) NOT NULL,
  "longitude" DECIMAL(9,6) NOT NULL,
  "value" DECIMAL(12,6) NOT NULL,
  "unit" TEXT NOT NULL,
  "periodSeconds" DECIMAL(8,4),
  "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "metadata" JSONB,
  "location" geography(Point,4326),
  CONSTRAINT "hazard_location_values_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hazard_location_values_latitude_check" CHECK ("latitude" BETWEEN -90 AND 90),
  CONSTRAINT "hazard_location_values_longitude_check" CHECK ("longitude" BETWEEN -180 AND 180),
  CONSTRAINT "hazard_location_values_return_period_check" CHECK ("returnPeriodYears" IS NULL OR "returnPeriodYears" > 0),
  CONSTRAINT "hazard_location_values_period_check" CHECK ("periodSeconds" IS NULL OR "periodSeconds" >= 0)
);
CREATE INDEX "hazard_location_values_sourceId_parameter_returnPeriodYears_idx"
  ON "hazard_location_values"("sourceId", "parameter", "returnPeriodYears");
CREATE INDEX "hazard_location_values_gridCellId_idx" ON "hazard_location_values"("gridCellId");
CREATE INDEX "hazard_location_values_location_gist" ON "hazard_location_values" USING GIST ("location");

CREATE OR REPLACE FUNCTION hazard_location_values_sync_location()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."location" := ST_SetSRID(
    ST_MakePoint(NEW."longitude"::double precision, NEW."latitude"::double precision), 4326
  )::geography;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "hazard_location_values_sync_location_trigger"
BEFORE INSERT OR UPDATE OF "latitude", "longitude" ON "hazard_location_values"
FOR EACH ROW EXECUTE FUNCTION hazard_location_values_sync_location();

CREATE TABLE "property_hazard_assessments" (
  "id" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "methodVersion" TEXT NOT NULL,
  "status" "AssessmentStatus" NOT NULL DEFAULT 'INSUFFICIENT_DATA',
  "indicatorLevel" TEXT,
  "score" DECIMAL(6,2),
  "metrics" JSONB NOT NULL,
  "limitations" JSONB,
  "sourceSnapshot" JSONB NOT NULL,
  CONSTRAINT "property_hazard_assessments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "property_hazard_assessments_score_check" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND 100)
);
CREATE INDEX "property_hazard_assessments_propertyId_assessedAt_idx"
  ON "property_hazard_assessments"("propertyId", "assessedAt");
CREATE INDEX "property_hazard_assessments_status_assessedAt_idx"
  ON "property_hazard_assessments"("status", "assessedAt");

ALTER TABLE "earthquake_events" ADD CONSTRAINT "earthquake_events_sourceId_fkey"
  FOREIGN KEY ("sourceId") REFERENCES "hazard_data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fault_segments" ADD CONSTRAINT "fault_segments_sourceId_fkey"
  FOREIGN KEY ("sourceId") REFERENCES "hazard_data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hazard_location_values" ADD CONSTRAINT "hazard_location_values_sourceId_fkey"
  FOREIGN KEY ("sourceId") REFERENCES "hazard_data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "property_hazard_assessments" ADD CONSTRAINT "property_hazard_assessments_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
