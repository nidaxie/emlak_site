-- FAZ 6 / Paket 1: deprem verisi ön işleme altyapısı.
-- Yalnız ekleme yapar (additive). Mevcut satırları silmez veya değiştirmez;
-- veri dönüşümleri prisma/preprocess-hazard-data.mjs ile ayrıca uygulanır.

-- 1) earthquake_events: standardizasyon, kalite bayrakları ve kanonik olay
ALTER TABLE "earthquake_events"
  ADD COLUMN "occurredAtOriginal" TIMESTAMP(3),
  ADD COLUMN "timeStandardization" TEXT,
  ADD COLUMN "magnitudeTypeStd" TEXT,
  ADD COLUMN "magnitudeFamily" TEXT,
  ADD COLUMN "qualityFlags" TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN "isCanonical" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canonicalEventId" UUID,
  ADD COLUMN "preprocessingVersion" TEXT,
  ADD COLUMN "preprocessedAt" TIMESTAMP(3);

ALTER TABLE "earthquake_events"
  ADD CONSTRAINT "earthquake_events_canonicalEventId_fkey"
  FOREIGN KEY ("canonicalEventId") REFERENCES "earthquake_events"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "earthquake_events_canonicalEventId_idx"
  ON "earthquake_events"("canonicalEventId");
-- Analiz sorguları yalnız kanonik (tekil) olayları okur.
CREATE INDEX "earthquake_events_canonical_location_gist"
  ON "earthquake_events" USING GIST ("location") WHERE "isCanonical";
CREATE INDEX "earthquake_events_canonical_occurredAt_idx"
  ON "earthquake_events"("occurredAt") WHERE "isCanonical";

-- 2) AFAD–USGS kaynaklar arası olay eşleşmeleri
CREATE TYPE "EarthquakeMatchClass" AS ENUM ('CERTAIN', 'PROBABLE', 'AMBIGUOUS');

CREATE TABLE "earthquake_event_matches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "afadEventId" UUID NOT NULL,
  "usgsEventId" UUID NOT NULL,
  "matchClass" "EarthquakeMatchClass" NOT NULL,
  "timeDiffSeconds" DOUBLE PRECISION NOT NULL,
  "distanceKm" DOUBLE PRECISION NOT NULL,
  "magnitudeDiff" DOUBLE PRECISION,
  "depthDiffKm" DOUBLE PRECISION,
  "afadCandidateCount" INTEGER NOT NULL,
  "usgsCandidateCount" INTEGER NOT NULL,
  "methodVersion" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "earthquake_event_matches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "earthquake_event_matches_distance_check" CHECK ("distanceKm" >= 0)
);
CREATE UNIQUE INDEX "earthquake_event_matches_afad_usgs_key"
  ON "earthquake_event_matches"("afadEventId", "usgsEventId");
CREATE INDEX "earthquake_event_matches_usgsEventId_idx"
  ON "earthquake_event_matches"("usgsEventId");
CREATE INDEX "earthquake_event_matches_matchClass_idx"
  ON "earthquake_event_matches"("matchClass");
ALTER TABLE "earthquake_event_matches"
  ADD CONSTRAINT "earthquake_event_matches_afadEventId_fkey"
  FOREIGN KEY ("afadEventId") REFERENCES "earthquake_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "earthquake_event_matches"
  ADD CONSTRAINT "earthquake_event_matches_usgsEventId_fkey"
  FOREIGN KEY ("usgsEventId") REFERENCES "earthquake_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3) hazard_location_values: aynı grid değerinin iki kez yazılmasını engeller
CREATE UNIQUE INDEX "hazard_location_values_source_cell_param_rp_key"
  ON "hazard_location_values"("sourceId", "gridCellId", "parameter", "returnPeriodYears");

-- 4) TDTH konum sorgusu: 0.1° grid üzerinde çift doğrusal enterpolasyon.
-- Dört komşu düğümden biri yoksa NULL döner (ekstrapolasyon yapılmaz).
-- Resmî TDTH servisine karşı doğrulama: yuvaveriler/scripts/tdth_reference_check.py
CREATE OR REPLACE FUNCTION hazard_tdth_value(
  p_longitude DOUBLE PRECISION,
  p_latitude DOUBLE PRECISION,
  p_parameter "HazardParameter",
  p_return_period_years INTEGER,
  p_source_code TEXT DEFAULT 'AFAD_TDTH_2018'
) RETURNS DOUBLE PRECISION
LANGUAGE sql STABLE AS $$
  WITH cell AS (
    SELECT
      floor((p_longitude - 0.05) / 0.1) * 0.1 + 0.05 AS x0,
      floor((p_latitude - 0.05) / 0.1) * 0.1 + 0.05 AS y0
  ),
  corner AS (
    SELECT c.x0, c.y0, dx, dy,
      to_char(round((c.x0 + dx * 0.1)::numeric, 2), 'FM990.00') || '_' ||
      to_char(round((c.y0 + dy * 0.1)::numeric, 2), 'FM990.00') AS cell_id
    FROM cell c CROSS JOIN (VALUES (0, 0), (1, 0), (0, 1), (1, 1)) AS d(dx, dy)
  ),
  v AS (
    SELECT k.dx, k.dy, k.x0, k.y0, h.value::double precision AS value
    FROM corner k
    JOIN hazard_data_sources s ON s.code = p_source_code
    JOIN hazard_location_values h
      ON h."sourceId" = s.id
     AND h."gridCellId" = k.cell_id
     AND h.parameter = p_parameter
     AND h."returnPeriodYears" = p_return_period_years
  )
  SELECT CASE WHEN count(*) = 4 THEN
    sum(value
        * CASE WHEN dx = 1 THEN (p_longitude - x0) / 0.1 ELSE 1 - (p_longitude - x0) / 0.1 END
        * CASE WHEN dy = 1 THEN (p_latitude - y0) / 0.1 ELSE 1 - (p_latitude - y0) / 0.1 END)
  END
  FROM v;
$$;
