CREATE TABLE "neighborhood_boundaries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "neighborhoodId" UUID NOT NULL,
    "osmFeatureId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'OpenStreetMap',
    "sourceLicense" TEXT NOT NULL DEFAULT 'ODbL-1.0',
    "lastVerifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "neighborhood_boundaries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "neighborhood_boundaries_neighborhoodId_key" UNIQUE ("neighborhoodId"),
    CONSTRAINT "neighborhood_boundaries_osmFeatureId_key" UNIQUE ("osmFeatureId"),
    CONSTRAINT "neighborhood_boundaries_neighborhoodId_fkey"
        FOREIGN KEY ("neighborhoodId")
        REFERENCES "neighborhoods"("id")
        ON DELETE CASCADE
        ON UPDATE CASCADE
);

SELECT AddGeometryColumn(
    'public',
    'neighborhood_boundaries',
    'geometry',
    4326,
    'MULTIPOLYGON',
    2
);

CREATE INDEX "neighborhood_boundaries_geometry_idx"
ON "neighborhood_boundaries"
USING GIST ("geometry");
