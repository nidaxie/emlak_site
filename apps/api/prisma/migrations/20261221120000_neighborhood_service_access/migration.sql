-- FAZ 7 / Paket 2: hizmet erişim puanlaması için sorgu katmanı.
-- Yalnız fonksiyon/view tanımlar; tablo, satır, sütun ve indeks değiştirmez.

-- 1) poi_access_profile düzeltmeleri (imza aynı) ----------------------------
--  a) KNN (<->) sıralaması küre üzerindedir; ST_Distance elipsoiddir. Pilot
--     denetiminde 1.020 sorgunun 1'inde en yakın tesis yanlış seçiliyordu.
--     Artık KNN yalnız 16 aday getirir, sıralama gerçek jeodezik mesafeyledir.
--  b) "outsideOwnNeighborhood" kayıtlı neighborhoodId yerine poligonla
--     belirlenir; noktanın poligonu yoksa bilinmez (NULL), 0/tümü değildir.
CREATE OR REPLACE FUNCTION poi_access_profile(
  p_lon DOUBLE PRECISION,
  p_lat DOUBLE PRECISION,
  p_radii INTEGER[] DEFAULT ARRAY[500, 1000, 2000],
  p_max_m DOUBLE PRECISION DEFAULT 10000
) RETURNS TABLE (
  "analysisCategory" TEXT,
  "nearestPoiId" UUID,
  "nearestName" TEXT,
  "nearestServiceType" TEXT,
  "nearestDistanceM" DOUBLE PRECISION,
  "radiusM" INTEGER,
  "count" INTEGER,
  "serviceTypes" INTEGER,
  "outsideOwnNeighborhood" INTEGER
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
  cats AS (
    SELECT DISTINCT m."analysisCategory" FROM poi_category_mappings m
    JOIN poi_category_mapping_versions v ON v."isActive" AND v."version" = m."version"
    WHERE m."includeInIndex"
  ),
  nearest AS (
    SELECT c."analysisCategory", n.*
    FROM cats c
    LEFT JOIN LATERAL (
      SELECT k."id", k."name", k."serviceType", ST_Distance(k."location", k.gg) AS d
      FROM (
        SELECT s."id", s."name", s."serviceType", s."location", pt.gg
        FROM neighborhood_service_points s, pt
        WHERE s."analysisCategory" = c."analysisCategory"
          AND ST_DWithin(s."location", pt.gg, p_max_m)
        ORDER BY s."location" <-> pt.gg
        LIMIT 16
      ) k
      ORDER BY d, k."id"
      LIMIT 1
    ) n ON true
  ),
  r AS (SELECT unnest(p_radii) AS radius),
  counted AS (
    SELECT c."analysisCategory", r.radius,
      count(s."id")::int AS n,
      count(DISTINCT s."serviceType")::int AS types,
      CASE WHEN own.geom IS NULL THEN NULL
        ELSE count(s."id") FILTER (WHERE NOT ST_Covers(own.geom, s."location"::geometry)) END::int AS outside
    FROM cats c CROSS JOIN r CROSS JOIN pt CROSS JOIN own
    LEFT JOIN neighborhood_service_points s
      ON s."analysisCategory" = c."analysisCategory"
     AND ST_DWithin(s."location", pt.gg, r.radius)
    GROUP BY 1, 2, own.geom
  )
  SELECT k."analysisCategory", n."id", n."name", n."serviceType", n.d,
         k.radius, k.n, k.types, k.outside
  FROM counted k JOIN nearest n USING ("analysisCategory")
  ORDER BY 1, 6
$$;

-- 2) Puanlanan hizmet türleri (algoritma yuva-nbh-access-v1) -----------------
-- Yalnız etkin + kanonik + includeInIndex kayıtlar. Kapsamı resmî kayıtla
-- doğrulanan türlerde yalnız resmî kayıt kullanılır (durak: GTFS, ASM ve
-- pazar: Konya BB). Bir okul kampüsü birden çok kademeye hizmet edebilir.
-- "accessGeometry": yeşil alanda alan geometrisi (kenara mesafe), diğerlerinde nokta.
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

-- 3) Tek nokta (ilan/proje) için hizmet türü bazında erişim -----------------
-- Mesafe kuş uçuşu jeodezik metredir; yürüyüş mesafesi/süresi değildir.
-- "counts": {"500": n, ...} benzersiz tesis; "outsideCounts": noktanın kendi
-- mahalle poligonu dışındakiler (poligon yoksa NULL).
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
  near AS MATERIALIZED (
    SELECT s."id", s."scoringType", s."name", s."rawCategory", s."sourceId", s."location",
      ST_Distance(s."accessGeometry", pt.gg) AS d,
      CASE WHEN own.geom IS NULL THEN NULL
        ELSE NOT ST_Covers(own.geom, s."location"::geometry) END AS outside
    FROM neighborhood_scoring_services s CROSS JOIN pt CROSS JOIN own
    WHERE ST_DWithin(s."location", pt.gg, p_max_m)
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
