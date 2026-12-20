-- FAZ 7 / Paket 3: mahalle endeksinin API içinden yeniden hesaplanabilmesi için
-- sürümlü örnekleme girdisi ve veri sürümü izleme. Yalnız ekleme yapar; mevcut
-- tablo, satır ve indeksler değişmez. Tablolar schema.prisma'da yoktur ve ham
-- SQL ile sorgulanır (hazard tabloları gibi; prisma migrate dev KULLANILMAZ).

-- 1) Örnekleme girdisi -------------------------------------------------------
-- Paket 2 betiğinin ürettiği deterministik örnek noktalar ve yerleşim
-- temsili. Mahalle sınırı ve OSM yerleşim alanına bağlıdır; hizmet noktaları
-- değişince yeniden üretilmesi gerekmez. Mahalle başına tek satır.
CREATE TABLE "neighborhood_sampling_inputs" (
  "neighborhoodId" UUID NOT NULL,
  "basis" TEXT NOT NULL,
  "gridM" INTEGER NOT NULL,
  "usedStepM" INTEGER NOT NULL,
  "pointCount" INTEGER NOT NULL,
  "coreUrban" BOOLEAN NOT NULL,
  "settlementRepresentation" DOUBLE PRECISION,
  "settlementAreaM2" DOUBLE PRECISION,
  "settlementSource" TEXT NOT NULL,
  "settlementLicense" TEXT NOT NULL,
  "settlementSnapshot" TEXT,
  "points" geometry(MultiPoint, 4326) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neighborhood_sampling_inputs_pkey" PRIMARY KEY ("neighborhoodId"),
  CONSTRAINT "neighborhood_sampling_inputs_basis_check"
    CHECK ("basis" IN ('SETTLEMENT', 'AREA_FALLBACK')),
  CONSTRAINT "neighborhood_sampling_inputs_count_check"
    CHECK ("pointCount" > 0 AND "pointCount" = ST_NumGeometries("points")),
  CONSTRAINT "neighborhood_sampling_inputs_neighborhoodId_fkey"
    FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

-- 2) Veri bileşenleri --------------------------------------------------------
-- Kaynak tabloya yazan her işlem bileşenin "revision" değerini bir artırır
-- (trigger). İçerik özeti yalnız revision değiştiğinde yeniden hesaplanır;
-- içerik gerçekten değişmediyse özet ve veri sürümü aynı kalır.
CREATE TABLE "neighborhood_data_components" (
  "component" TEXT NOT NULL,
  "revision" BIGINT NOT NULL DEFAULT 1,
  "lastTxId" TEXT,
  "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neighborhood_data_components_pkey" PRIMARY KEY ("component")
);
-- Özet ayrı tabloda: hesaplama, süren bir veri aktarımının satır kilidini beklemez.
CREATE TABLE "neighborhood_data_checksums" (
  "component" TEXT NOT NULL,
  "revision" BIGINT NOT NULL,
  "checksum" TEXT NOT NULL,
  "itemCount" INTEGER NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neighborhood_data_checksums_pkey" PRIMARY KEY ("component"),
  CONSTRAINT "neighborhood_data_checksums_component_fkey"
    FOREIGN KEY ("component") REFERENCES "neighborhood_data_components"("component")
    ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "neighborhood_data_components" ("component")
VALUES ('BOUNDARIES'), ('SERVICES'), ('SAMPLING');

CREATE OR REPLACE FUNCTION neighborhood_data_touch() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE neighborhood_data_components
     SET revision = revision + 1, "lastTxId" = pg_current_xact_id()::text,
         "changedAt" = CURRENT_TIMESTAMP
   WHERE component = TG_ARGV[0]
     AND "lastTxId" IS DISTINCT FROM pg_current_xact_id()::text;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "neighborhood_boundaries_data_touch"
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "neighborhood_boundaries"
  FOR EACH STATEMENT EXECUTE FUNCTION neighborhood_data_touch('BOUNDARIES');
CREATE TRIGGER "neighborhood_pois_data_touch"
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "neighborhood_pois"
  FOR EACH STATEMENT EXECUTE FUNCTION neighborhood_data_touch('SERVICES');
CREATE TRIGGER "poi_category_mappings_data_touch"
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "poi_category_mappings"
  FOR EACH STATEMENT EXECUTE FUNCTION neighborhood_data_touch('SERVICES');
CREATE TRIGGER "poi_category_mapping_versions_data_touch"
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "poi_category_mapping_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION neighborhood_data_touch('SERVICES');
CREATE TRIGGER "neighborhood_sampling_inputs_data_touch"
  AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON "neighborhood_sampling_inputs"
  FOR EACH STATEMENT EXECUTE FUNCTION neighborhood_data_touch('SAMPLING');

-- 3) Pilot mahalleler ve içerik özeti ----------------------------------------
-- Pilot tanımı uygulamadaki SAFE_NEIGHBORHOOD_PILOT ile aynıdır.
CREATE OR REPLACE VIEW "pilot_neighborhoods" AS
SELECT n."id", n."name", d."id" AS "districtId", d."name" AS "districtName",
  c."id" AS "cityId", c."name" AS "cityName"
FROM "neighborhoods" n
JOIN "districts" d ON d."id" = n."districtId"
JOIN "cities" c ON c."id" = d."cityId"
WHERE c."name" = 'Konya' AND d."name" IN ('Karatay', 'Meram', 'Selçuklu');

-- SERVICES: pilot sınır kutusu + 0,25° (≥ 20 km) içindeki endeks hizmetleri.
-- Kutu dışındaki (Türkiye geneli) POI değişikliği sürümü değiştirmez.
CREATE OR REPLACE FUNCTION neighborhood_component_checksum(p_component TEXT)
RETURNS TABLE ("checksum" TEXT, "itemCount" INTEGER)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  box geometry;
BEGIN
  IF p_component = 'BOUNDARIES' THEN
    RETURN QUERY
      SELECT coalesce(md5(string_agg(b."neighborhoodId"::text || md5(ST_AsBinary(b.geometry)), '' ORDER BY b."neighborhoodId")), 'empty'),
        count(*)::int
      FROM neighborhood_boundaries b JOIN pilot_neighborhoods n ON n.id = b."neighborhoodId"
      WHERE b.geometry IS NOT NULL;
  ELSIF p_component = 'SAMPLING' THEN
    RETURN QUERY
      SELECT coalesce(md5(string_agg(concat_ws('|', s."neighborhoodId", s.basis, s."usedStepM", s."coreUrban", md5(ST_AsBinary(s.points))), '' ORDER BY s."neighborhoodId")), 'empty'),
        count(*)::int
      FROM neighborhood_sampling_inputs s JOIN pilot_neighborhoods n ON n.id = s."neighborhoodId";
  ELSIF p_component = 'SERVICES' THEN
    SELECT ST_SetSRID(ST_Expand(ST_Extent(b.geometry)::geometry, 0.25), 4326) INTO box
      FROM neighborhood_boundaries b JOIN pilot_neighborhoods n ON n.id = b."neighborhoodId";
    IF box IS NULL THEN
      RETURN QUERY SELECT 'empty'::text, 0;
      RETURN;
    END IF;
    RETURN QUERY
      WITH pts AS (
        SELECT p.id, concat_ws('|', p.id, p."serviceType", p."analysisCategory", p."rawCategory",
            p."mappingVersion", p.name, p."sourceId", md5(ST_AsBinary(p.location::geometry)),
            CASE WHEN p."analysisCategory" = 'GREEN_ENVIRONMENT' THEN md5(ST_AsBinary(p.geometry)) END) AS t
        FROM neighborhood_service_points p
        WHERE p."includeInIndex" AND p.location::geometry && box
      ),
      types AS (
        SELECT s.id, string_agg(s."scoringType", ',' ORDER BY s."scoringType") AS t
        FROM neighborhood_scoring_services s WHERE s.location::geometry && box GROUP BY s.id
      )
      SELECT coalesce(md5(string_agg(md5(pts.t || coalesce(types.t, '')), '' ORDER BY pts.id)), 'empty'),
        count(*)::int
      FROM pts LEFT JOIN types USING (id);
  ELSE
    RAISE EXCEPTION 'unknown component %', p_component;
  END IF;
END;
$$;
