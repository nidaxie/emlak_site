-- FAZ 7 / Paket 3: neighborhood_service_access hızlandırması (imza, sonuç ve
-- kurallar aynı). Planlayıcı konum taramasını kategori eşleme satırı başına
-- tekrarlıyordu (39 kez, ~2,5 sn); adaylar artık önce bir kez seçilir.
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
