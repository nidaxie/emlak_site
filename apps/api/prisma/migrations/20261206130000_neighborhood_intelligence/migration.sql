-- Neighborhood Intelligence
-- Existing YUVA tables and data are preserved.

CREATE TABLE "neighborhood_data_sources" (
    "id" UUID NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "license" TEXT,
    "lastFetchedAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "neighborhood_data_sources_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "neighborhood_data_sources_sourceKey_key"
ON "neighborhood_data_sources"("sourceKey");


CREATE TABLE "neighborhood_pois" (
    "id" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "externalId" TEXT,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "location" geography(Point, 4326),
    "neighborhoodId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "neighborhood_pois_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "neighborhood_pois_sourceId_externalId_key"
ON "neighborhood_pois"("sourceId", "externalId");

CREATE INDEX "neighborhood_pois_category_isActive_idx"
ON "neighborhood_pois"("category", "isActive");

CREATE INDEX "neighborhood_pois_neighborhoodId_idx"
ON "neighborhood_pois"("neighborhoodId");

CREATE INDEX "neighborhood_pois_latitude_longitude_idx"
ON "neighborhood_pois"("latitude", "longitude");

CREATE INDEX "neighborhood_pois_location_gist"
ON "neighborhood_pois" USING GIST ("location");


CREATE TABLE "neighborhood_demographics" (
    "id" UUID NOT NULL,
    "neighborhoodId" UUID NOT NULL,
    "sourceId" UUID NOT NULL,
    "metricKey" TEXT NOT NULL,
    "value" DECIMAL(18,4) NOT NULL,
    "unit" TEXT,
    "periodYear" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "neighborhood_demographics_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "neighborhood_demographics_neighborhoodId_sourceId_metricKey_periodYear_key"
ON "neighborhood_demographics"("neighborhoodId", "sourceId", "metricKey", "periodYear");

CREATE INDEX "neighborhood_demographics_metricKey_periodYear_idx"
ON "neighborhood_demographics"("metricKey", "periodYear");


CREATE TABLE "neighborhood_analyses" (
    "id" UUID NOT NULL,
    "neighborhoodId" UUID NOT NULL,
    "overallScore" DECIMAL(5,2),
    "accessibilityScore" DECIMAL(5,2),
    "socialScore" DECIMAL(5,2),
    "environmentalScore" DECIMAL(5,2),
    "hazardScore" DECIMAL(5,2),
    "dataCoverage" DECIMAL(5,2),
    "methodologyVersion" TEXT NOT NULL,
    "indicators" JSONB NOT NULL,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "neighborhood_analyses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "neighborhood_analyses_neighborhoodId_calculatedAt_idx"
ON "neighborhood_analyses"("neighborhoodId", "calculatedAt");


-- Keep POI geography synchronized with latitude/longitude.
CREATE OR REPLACE FUNCTION neighborhood_pois_sync_location()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW."location" :=
        ST_SetSRID(
            ST_MakePoint(
                NEW."longitude"::double precision,
                NEW."latitude"::double precision
            ),
            4326
        )::geography;

    RETURN NEW;
END;
$$;

CREATE TRIGGER neighborhood_pois_sync_location
BEFORE INSERT OR UPDATE OF "latitude", "longitude"
ON "neighborhood_pois"
FOR EACH ROW
EXECUTE FUNCTION neighborhood_pois_sync_location();


-- Foreign keys
ALTER TABLE "neighborhood_pois"
ADD CONSTRAINT "neighborhood_pois_sourceId_fkey"
FOREIGN KEY ("sourceId") REFERENCES "neighborhood_data_sources"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "neighborhood_pois"
ADD CONSTRAINT "neighborhood_pois_neighborhoodId_fkey"
FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "neighborhood_demographics"
ADD CONSTRAINT "neighborhood_demographics_neighborhoodId_fkey"
FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "neighborhood_demographics"
ADD CONSTRAINT "neighborhood_demographics_sourceId_fkey"
FOREIGN KEY ("sourceId") REFERENCES "neighborhood_data_sources"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "neighborhood_analyses"
ADD CONSTRAINT "neighborhood_analyses_neighborhoodId_fkey"
FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
