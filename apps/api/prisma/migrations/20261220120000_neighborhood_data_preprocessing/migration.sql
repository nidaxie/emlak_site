-- FAZ 7 / Paket 1: Güvenli Muhit veri hazırlama ve ön işleme.
-- Yalnız ekleme yapar (ADD COLUMN, CREATE TABLE/INDEX/FUNCTION/VIEW); mevcut
-- satır, sütun, indeks ve veriye dokunmaz. Sütun ve tablolar schema.prisma'da
-- tanımlıdır; view ve fonksiyonlar ham SQL ile kullanılır.
-- (prisma migrate dev KULLANILMAMALI: hazard tabloları şemada yoktur.)

-- 1) Mahalle sınırları: köken ve kalite ------------------------------------
-- "osmFeatureId" sütunu tarihsel adıyla kalır; OpenStreetMap dışındaki
-- kaynaklarda kaynağın kendi kararlı kimliğini taşır (ör. "konya-kbb:…").
-- Kaynak ve lisans her satırda "source" / "sourceLicense" sütunlarındadır.
ALTER TABLE "neighborhood_boundaries"
  ADD COLUMN "sourceAttributes" JSONB,
  ADD COLUMN "qualityFlags" TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN "areaM2" DOUBLE PRECISION;

-- 2) POI'ler: normalizasyon, alan geometrisi, kalite ve tekilleştirme ------
-- Ham alanlar (name, category, latitude, longitude, externalId) değişmez.
-- Tekrar kayıtlar silinmez: "isCanonical" = false ve "canonicalPoiId" ile
-- tek kayda bağlanır; karar kanıtı poi_duplicate_candidates'tadır.
ALTER TABLE "neighborhood_pois"
  ADD COLUMN "normalizedName" TEXT,
  ADD COLUMN "geometry" geometry(Geometry, 4326),
  ADD COLUMN "sourceAttributes" JSONB,
  ADD COLUMN "qualityFlags" TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN "isCanonical" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canonicalPoiId" UUID,
  ADD CONSTRAINT "neighborhood_pois_canonicalPoiId_fkey"
    FOREIGN KEY ("canonicalPoiId") REFERENCES "neighborhood_pois"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "neighborhood_pois_canonical_check"
    CHECK ("isCanonical" = ("canonicalPoiId" IS NULL));

CREATE INDEX "neighborhood_pois_canonicalPoiId_idx"
  ON "neighborhood_pois"("canonicalPoiId");
CREATE INDEX "neighborhood_pois_geometry_gist"
  ON "neighborhood_pois" USING GIST ("geometry");
-- Analizde kullanılan kayıtlar (etkin + kanonik) için mesafe/KNN indeksi.
CREATE INDEX "neighborhood_pois_service_location_gist"
  ON "neighborhood_pois" USING GIST ("location")
  WHERE "isActive" AND "isCanonical";
-- Poligon içinde sayım (geometry) için aynı noktanın geometry indeksi.
CREATE INDEX "neighborhood_pois_service_point_gist"
  ON "neighborhood_pois" USING GIST ((("location")::geometry))
  WHERE "isActive" AND "isCanonical";

-- 3) Sürümlü kategori eşleme sözlüğü ---------------------------------------
-- Ham POI kategorisi → yedi analiz kategorisinden biri (veya endeks dışı).
-- Bir sürüm yayımlandıktan sonra değiştirilmez; değişiklik = yeni sürüm.
CREATE TABLE "poi_category_mapping_versions" (
  "version" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "description" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "poi_category_mapping_versions_pkey" PRIMARY KEY ("version")
);
CREATE UNIQUE INDEX "poi_category_mapping_versions_active_key"
  ON "poi_category_mapping_versions"("isActive") WHERE "isActive";

CREATE TABLE "poi_category_mappings" (
  "version" TEXT NOT NULL,
  "rawCategory" TEXT NOT NULL,
  "analysisCategory" TEXT NOT NULL,
  "serviceType" TEXT NOT NULL,
  "includeInIndex" BOOLEAN NOT NULL,
  "osmTags" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  CONSTRAINT "poi_category_mappings_pkey" PRIMARY KEY ("version", "rawCategory"),
  CONSTRAINT "poi_category_mappings_version_fkey"
    FOREIGN KEY ("version") REFERENCES "poi_category_mapping_versions"("version")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "poi_category_mappings_category_check" CHECK ("analysisCategory" IN (
    'HEALTH_EMERGENCY', 'TRANSPORT', 'EDUCATION_SOCIAL', 'GREEN_ENVIRONMENT',
    'DAILY_NEEDS', 'NOT_IN_INDEX')),
  CONSTRAINT "poi_category_mappings_index_check"
    CHECK (("analysisCategory" = 'NOT_IN_INDEX') = (NOT "includeInIndex"))
);

-- 4) Ad normalizasyonu ------------------------------------------------------
-- Türkçe büyük/küçük harf (İ→i, I→ı) + ASCII katlama, noktalama → boşluk,
-- boşluk sadeleştirme ve "camii" → "cami" yazım birleştirmesi. Yalnız
-- karşılaştırma içindir; görüntülenen ad ham "name" sütunudur.
CREATE OR REPLACE FUNCTION poi_normalize_name(p_name TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT NULLIF(btrim(regexp_replace(regexp_replace(regexp_replace(
    lower(translate(p_name, 'İIıŞşĞğÜüÖöÇçÂâÎîÛû', 'iiissgguuooccaaiiuu')),
    '[^a-z0-9 ]', ' ', 'g'), '\s+', ' ', 'g'), '\mcamii\M', 'cami', 'g')), '')
$$;

-- 5) Analizde kullanılan hizmet noktaları ----------------------------------
-- Etkin + kanonik POI'ler, etkin eşleme sürümünün kategorisiyle. Endeks dışı
-- kategoriler de görünür ("includeInIndex" = false); tüketici filtreler.
CREATE OR REPLACE VIEW "neighborhood_service_points" AS
SELECT
  p."id",
  p."sourceId",
  p."externalId",
  p."category" AS "rawCategory",
  m."analysisCategory",
  m."serviceType",
  m."includeInIndex",
  m."version" AS "mappingVersion",
  p."name",
  p."normalizedName",
  p."location",
  p."geometry",
  p."neighborhoodId",
  p."qualityFlags"
FROM "neighborhood_pois" p
JOIN "poi_category_mapping_versions" v ON v."isActive"
JOIN "poi_category_mappings" m ON m."version" = v."version" AND m."rawCategory" = p."category"
WHERE p."isActive" AND p."isCanonical";

-- 6) Konum (ilan/proje) için erişim profili ---------------------------------
-- Her analiz kategorisi için en yakın hizmet noktası (jeodezik, kuş uçuşu
-- metre) ve verilen yarıçaplardaki benzersiz hizmet sayısı. Komşu mahalledeki
-- hizmetler de sayılır (mahalle sınırına bakılmaz); ayrıca kaçının noktanın
-- kendi mahalle poligonu dışında olduğu verilir. Yürüyüş süresi DEĞİLDİR.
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
    SELECT b."neighborhoodId" FROM neighborhood_boundaries b, pt
    WHERE ST_Covers(b.geometry, pt.g)
    ORDER BY ST_Area(b.geometry) LIMIT 1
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
      SELECT s."id", s."name", s."serviceType", ST_Distance(s."location", pt.gg) AS d
      FROM neighborhood_service_points s, pt
      WHERE s."analysisCategory" = c."analysisCategory"
        AND ST_DWithin(s."location", pt.gg, p_max_m)
      ORDER BY s."location" <-> pt.gg
      LIMIT 1
    ) n ON true
  ),
  r AS (SELECT unnest(p_radii) AS radius),
  counted AS (
    SELECT c."analysisCategory", r.radius,
      count(s."id")::int AS n,
      count(DISTINCT s."serviceType")::int AS types,
      count(s."id") FILTER (WHERE s."neighborhoodId" IS DISTINCT FROM (SELECT "neighborhoodId" FROM own))::int AS outside
    FROM cats c CROSS JOIN r CROSS JOIN pt
    LEFT JOIN neighborhood_service_points s
      ON s."analysisCategory" = c."analysisCategory"
     AND ST_DWithin(s."location", pt.gg, r.radius)
    GROUP BY 1, 2
  )
  SELECT k."analysisCategory", n."id", n."name", n."serviceType", n.d,
         k.radius, k.n, k.types, k.outside
  FROM counted k JOIN nearest n USING ("analysisCategory")
  ORDER BY 1, 6
$$;

-- 7) Mahalle düzeyi özellik tabanı ------------------------------------------
-- Poligonu olan her mahalle × analiz kategorisi: poligon içindeki benzersiz
-- hizmet sayısı, hizmet türü çeşitliliği, alan ve km² başına yoğunluk. Nüfus
-- yalnız neighborhood_demographics'te kaynaklı bir değer varsa döner; yoksa
-- NULL kalır (tahmin/dağıtma yapılmaz).
CREATE OR REPLACE VIEW "neighborhood_feature_base" AS
SELECT
  b."neighborhoodId",
  b."areaM2",
  b."qualityFlags" AS "boundaryQualityFlags",
  b."source" AS "boundarySource",
  c."analysisCategory",
  (SELECT count(*)::int FROM neighborhood_service_points s
    WHERE s."analysisCategory" = c."analysisCategory"
      AND ST_Covers(b.geometry, s."location"::geometry)) AS "poiCount",
  (SELECT count(DISTINCT s."serviceType")::int FROM neighborhood_service_points s
    WHERE s."analysisCategory" = c."analysisCategory"
      AND ST_Covers(b.geometry, s."location"::geometry)) AS "serviceTypeCount",
  (SELECT d."value" FROM neighborhood_demographics d
    WHERE d."neighborhoodId" = b."neighborhoodId" AND d."metricKey" = 'population_total'
    ORDER BY d."periodYear" DESC LIMIT 1) AS "population",
  (SELECT d."periodYear" FROM neighborhood_demographics d
    WHERE d."neighborhoodId" = b."neighborhoodId" AND d."metricKey" = 'population_total'
    ORDER BY d."periodYear" DESC LIMIT 1) AS "populationYear"
FROM neighborhood_boundaries b
CROSS JOIN (
  SELECT DISTINCT m."analysisCategory" FROM poi_category_mappings m
  JOIN poi_category_mapping_versions v ON v."isActive" AND v."version" = m."version"
  WHERE m."includeInIndex"
) c;
