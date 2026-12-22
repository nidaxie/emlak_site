-- Mahalle Endeksi / Aşama 3 geri alma: görünüm ve fonksiyon v1 tanımına döner,
-- eşleme v2 etkinleşir, A3'te pasifleştirilen akaryakıt kayıtları geri açılır.
-- v2 analiz satırları silinmez (methodologyVersion ile ayrılır; API v1'i okur
-- ancak ALGORITHM_VERSION kodu da geri alınmalıdır).
-- Kapsam dışı: silinen Senaryo C satırları, sürüm kayıtları ve demografi doğrulama
-- durumları A3 öncesi yedekten geri yüklenir.
BEGIN;
CREATE OR REPLACE VIEW "neighborhood_scoring_services" AS
SELECT s."id", t."scoringType", s."analysisCategory", s."rawCategory", s."name",
  s."normalizedName", s."sourceId", s."externalId", s."location",
  CASE WHEN s."analysisCategory" = 'GREEN_ENVIRONMENT' AND s."geometry" IS NOT NULL
    THEN s."geometry"::geography ELSE s."location" END AS "accessGeometry"
FROM "neighborhood_service_points" s
JOIN "neighborhood_pois" p ON p."id" = s."id"
CROSS JOIN LATERAL (VALUES
  ('hospital', s."serviceType" = 'hospital' AND coalesce(s."normalizedName", '') !~
    'polikl?in|polikinl|saglik ocagi|agiz ve dis|dis sagligi|tip merkezi'),
  ('family_health_center', s."externalId" LIKE 'kbb/aile-sagligi-2024/%'),
  ('pharmacy', s."serviceType" = 'pharmacy'),
  ('emergency_station', s."serviceType" = 'emergency_station'),
  ('transit_stop', s."externalId" LIKE 'gtfs/%'),
  ('frequent_transit_stop', s."externalId" LIKE 'gtfs/%'
    AND (p."sourceAttributes"->>'weekdayDepartures0719')::int >= 48),
  ('primary_school', s."serviceType" = 'school' AND s."normalizedName" ~ 'ilkokul|ilk okul|ilkogretim'),
  ('middle_school', s."serviceType" = 'school' AND s."normalizedName" ~ 'ortaokul|orta okul|ilkogretim'),
  ('high_school', s."serviceType" = 'school' AND s."normalizedName" ~ '\mlise'),
  ('park', s."serviceType" = 'park'),
  ('playground', s."serviceType" = 'playground'),
  ('grocery', s."serviceType" = 'grocery' AND s."rawCategory" <> 'butcher'),
  ('street_market', s."externalId" LIKE 'kbb/pazar/%'),
  ('banking', s."serviceType" = 'banking')
) AS t("scoringType", matches)
WHERE s."includeInIndex" AND t.matches;

CREATE OR REPLACE FUNCTION neighborhood_service_access(
  p_lon DOUBLE PRECISION,
  p_lat DOUBLE PRECISION,
  p_radii INTEGER[] DEFAULT ARRAY[500, 1000, 2000],
  p_max_m DOUBLE PRECISION DEFAULT 10000
) RETURNS TABLE (
  "scoringType" TEXT,
  "analysisCategory" TEXT,
  "nearestPoiId" UUID,
  "nearestName" TEXT,
  "nearestRawCategory" TEXT,
  "nearestSourceKey" TEXT,
  "nearestLongitude" DOUBLE PRECISION,
  "nearestLatitude" DOUBLE PRECISION,
  "nearestDistanceM" DOUBLE PRECISION,
  "nearestOutsideOwnNeighborhood" BOOLEAN,
  "counts" JSONB,
  "outsideCounts" JSONB
)
LANGUAGE sql
STABLE
AS $$
  WITH pt AS (
    SELECT ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326) AS g,
           ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326)::geography AS gg
  ),
  own AS (
    SELECT (SELECT b.geometry FROM neighborhood_boundaries b, pt
      WHERE ST_Covers(b.geometry, pt.g)
      ORDER BY ST_Area(b.geometry) LIMIT 1) AS geom
  ),
  types("scoringType", "analysisCategory") AS (VALUES
    ('hospital', 'HEALTH_EMERGENCY'), ('family_health_center', 'HEALTH_EMERGENCY'),
    ('pharmacy', 'HEALTH_EMERGENCY'), ('emergency_station', 'HEALTH_EMERGENCY'),
    ('transit_stop', 'TRANSPORT'), ('frequent_transit_stop', 'TRANSPORT'),
    ('primary_school', 'EDUCATION_SOCIAL'), ('middle_school', 'EDUCATION_SOCIAL'),
    ('high_school', 'EDUCATION_SOCIAL'), ('park', 'GREEN_ENVIRONMENT'),
    ('playground', 'GREEN_ENVIRONMENT'), ('grocery', 'DAILY_NEEDS'),
    ('street_market', 'DAILY_NEEDS'), ('banking', 'DAILY_NEEDS')
  ),
  cand AS MATERIALIZED (
    SELECT p."id" FROM neighborhood_pois p CROSS JOIN pt
    WHERE p."isActive" AND p."isCanonical" AND ST_DWithin(p."location", pt.gg, p_max_m)
  ),
  near AS MATERIALIZED (
    SELECT s."id", s."scoringType", s."name", s."rawCategory", s."sourceId", s."location",
      ST_Distance(s."accessGeometry", pt.gg) AS d,
      CASE WHEN own.geom IS NULL THEN NULL
        ELSE NOT ST_Covers(own.geom, s."location"::geometry) END AS outside
    FROM cand JOIN neighborhood_scoring_services s ON s."id" = cand."id"
    CROSS JOIN pt CROSS JOIN own
  ),
  nearest AS (
    SELECT DISTINCT ON ("scoringType") * FROM near ORDER BY "scoringType", d, "id"
  ),
  counted AS (
    SELECT t."scoringType",
      jsonb_object_agg(r.radius, (SELECT count(*) FROM near n WHERE n."scoringType" = t."scoringType" AND n.d <= r.radius)) AS counts,
      CASE WHEN (SELECT geom FROM own) IS NULL THEN NULL ELSE
        jsonb_object_agg(r.radius, (SELECT count(*) FROM near n WHERE n."scoringType" = t."scoringType" AND n.d <= r.radius AND n.outside)) END AS outside
    FROM types t CROSS JOIN unnest(p_radii) AS r(radius) GROUP BY 1
  )
  SELECT t."scoringType", t."analysisCategory", n."id", n."name", n."rawCategory", ds."sourceKey",
    ST_X(n."location"::geometry), ST_Y(n."location"::geometry), n.d, n.outside, c.counts, c.outside
  FROM types t JOIN counted c USING ("scoringType")
  LEFT JOIN nearest n USING ("scoringType")
  LEFT JOIN neighborhood_data_sources ds ON ds."id" = n."sourceId"
  ORDER BY t."analysisCategory", t."scoringType"
$$;

-- Yalnız v2 varsa (A2 uygulanmış veri tabanı) etkin sürümü değiştir.
-- Tek etkin sürüm kısıtı satır satır denetlenir: önce kapat, sonra aç.
UPDATE poi_category_mapping_versions SET "isActive" = false
WHERE "isActive" AND version <> 'yuva-poi-map-v2'
  AND EXISTS (SELECT 1 FROM poi_category_mapping_versions WHERE version = 'yuva-poi-map-v2');
UPDATE poi_category_mapping_versions SET "isActive" = true
WHERE version = 'yuva-poi-map-v2' AND NOT "isActive";
UPDATE neighborhood_pois SET "isActive" = true,
  "qualityFlags" = array_remove("qualityFlags", 'EXCLUDED_A3_CURRENCY_UNVERIFIED')
WHERE 'EXCLUDED_A3_CURRENCY_UNVERIFIED' = ANY("qualityFlags");
DELETE FROM _prisma_migrations WHERE migration_name = '20261224120000_mahalle_endeksi_a3';
COMMIT;
