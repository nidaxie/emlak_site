CREATE TABLE "hazard_country_boundaries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "countryCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "geometry" geometry(MultiPolygon, 4326) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hazard_country_boundaries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "hazard_country_boundaries_countryCode_key" UNIQUE ("countryCode")
);

CREATE INDEX "hazard_country_boundaries_geometry_idx"
ON "hazard_country_boundaries"
USING GIST ("geometry");

