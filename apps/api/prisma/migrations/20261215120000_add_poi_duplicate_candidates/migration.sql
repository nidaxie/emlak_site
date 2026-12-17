-- POI duplicate candidate review model.
-- Additive migration: does not modify or delete existing POI records.

CREATE TYPE "PoiDuplicateStatus" AS ENUM (
  'PENDING',
  'CONFIRMED',
  'REJECTED'
);

CREATE TABLE "poi_duplicate_candidates" (
  "id" UUID NOT NULL,
  "poiAId" UUID NOT NULL,
  "poiBId" UUID NOT NULL,
  "distanceMeters" DECIMAL(10,2) NOT NULL,
  "matchScore" DECIMAL(5,2),
  "matchReason" JSONB,
  "status" "PoiDuplicateStatus" NOT NULL DEFAULT 'PENDING',
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "poi_duplicate_candidates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "poi_duplicate_candidates_poiAId_fkey"
    FOREIGN KEY ("poiAId") REFERENCES "neighborhood_pois"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "poi_duplicate_candidates_poiBId_fkey"
    FOREIGN KEY ("poiBId") REFERENCES "neighborhood_pois"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "poi_duplicate_candidates_distinct_pois"
    CHECK ("poiAId" <> "poiBId")
);

CREATE UNIQUE INDEX "poi_duplicate_candidates_poiAId_poiBId_key"
  ON "poi_duplicate_candidates"("poiAId", "poiBId");

CREATE INDEX "poi_duplicate_candidates_status_idx"
  ON "poi_duplicate_candidates"("status");

CREATE INDEX "poi_duplicate_candidates_poiAId_idx"
  ON "poi_duplicate_candidates"("poiAId");

CREATE INDEX "poi_duplicate_candidates_poiBId_idx"
  ON "poi_duplicate_candidates"("poiBId");
