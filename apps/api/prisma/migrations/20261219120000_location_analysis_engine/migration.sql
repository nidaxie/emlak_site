-- FAZ 6 / Paket 2: ortak konumsal analiz yaşam döngüsü ve Türkiye PGA
-- referans dağılımı. Yalnız ekleme yapar; mevcut tablo, indeks ve veriye
-- dokunmaz. Bu tablolar da diğer hazard tabloları gibi schema.prisma'da
-- yoktur ve ham SQL ile sorgulanır (prisma migrate dev KULLANILMAMALI).

-- 1) Ulusal referans dağılımı ------------------------------------------------
-- Bir dağılım, belirli bir tehlike parametresinin (ör. DD-2 PGA) Türkiye kara
-- alanı üzerindeki eşit alanlı örneklemidir. Örnekler bir kez üretilir ve
-- değiştirilmez; yeni yöntem/veri = yeni kod (sürüm). Skor, ilanların kendi
-- dağılımından değil bu sabit örneklemden hesaplanır.
CREATE TABLE "hazard_reference_distributions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "code" TEXT NOT NULL,
  "parameter" "HazardParameter" NOT NULL,
  "returnPeriodYears" INTEGER NOT NULL,
  "valueSourceId" UUID NOT NULL,
  "boundaryDataset" TEXT NOT NULL,
  "samplingMethod" TEXT NOT NULL,
  "projection" TEXT NOT NULL,
  "gridSpacingM" INTEGER NOT NULL,
  "interpolation" TEXT NOT NULL,
  "sampleCount" INTEGER NOT NULL,
  "areaKm2" NUMERIC(12, 1),
  "valuesChecksum" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hazard_reference_distributions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hazard_reference_distributions_sample_check" CHECK ("sampleCount" > 0),
  CONSTRAINT "hazard_reference_distributions_valueSourceId_fkey"
    FOREIGN KEY ("valueSourceId") REFERENCES "hazard_data_sources"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "hazard_reference_distributions_code_key"
  ON "hazard_reference_distributions"("code");
-- Bir parametre + dönüş periyodu için tek etkin dağılım.
CREATE UNIQUE INDEX "hazard_reference_distributions_active_key"
  ON "hazard_reference_distributions"("parameter", "returnPeriodYears")
  WHERE "isActive";

CREATE TABLE "hazard_reference_samples" (
  "distributionId" UUID NOT NULL,
  "sampleNo" INTEGER NOT NULL,
  "longitude" NUMERIC(9, 6) NOT NULL,
  "latitude" NUMERIC(9, 6) NOT NULL,
  "value" NUMERIC(12, 6) NOT NULL,
  CONSTRAINT "hazard_reference_samples_pkey" PRIMARY KEY ("distributionId", "sampleNo"),
  CONSTRAINT "hazard_reference_samples_distributionId_fkey"
    FOREIGN KEY ("distributionId") REFERENCES "hazard_reference_distributions"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
-- Yüzdelik sıra = (değeri x'ten küçük örnek sayısı) / N: indeks taraması.
CREATE INDEX "hazard_reference_samples_value_idx"
  ON "hazard_reference_samples"("distributionId", "value");

-- Ağırlıksız (eşit alanlı) yüzdelik sıra. Karşılaştırma 6 ondalıkta yapılır
-- (örnekler numeric(12,6) saklanır). Dağılım yoksa satır dönmez.
CREATE OR REPLACE FUNCTION hazard_percentile_rank(
  p_value DOUBLE PRECISION,
  p_distribution_id UUID
) RETURNS TABLE (
  "below" INTEGER,
  "equal" INTEGER,
  "total" INTEGER
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    (SELECT count(*)::int FROM hazard_reference_samples s
      WHERE s."distributionId" = d.id AND s.value < round(p_value::numeric, 6)),
    (SELECT count(*)::int FROM hazard_reference_samples s
      WHERE s."distributionId" = d.id AND s.value = round(p_value::numeric, 6)),
    d."sampleCount"
  FROM hazard_reference_distributions d
  WHERE d.id = p_distribution_id AND p_value IS NOT NULL;
$$;

-- 2) Ortak konum analizi yaşam döngüsü ---------------------------------------
-- Bir ilan veya konut projesi için analiz türü başına tek güncel kayıt.
-- Deprem analizi (EARTHQUAKE) bu pakette; Güvenli Muhit (FAZ 7) yeni bir
-- enum değeriyle aynı tabloyu ve yaşam döngüsünü kullanacak.
CREATE TYPE "LocationAnalysisType" AS ENUM ('EARTHQUAKE');
CREATE TYPE "LocationAnalysisStatus" AS ENUM (
  'PENDING', 'RUNNING', 'COMPLETED', 'PARTIAL', 'STALE', 'FAILED', 'NO_DATA'
);

CREATE TABLE "location_analyses" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "analysisType" "LocationAnalysisType" NOT NULL,
  "propertyId" UUID,
  "projectId" UUID,
  "status" "LocationAnalysisStatus" NOT NULL DEFAULT 'PENDING',
  "statusReason" TEXT,
  "algorithmVersion" TEXT,
  "dataVersion" TEXT,
  "locationFingerprint" TEXT,
  "latitude" NUMERIC(9, 6),
  "longitude" NUMERIC(9, 6),
  "score" NUMERIC(5, 2),
  "scoreClass" TEXT,
  "result" JSONB,
  "error" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "computedAt" TIMESTAMP(3),
  "staleSince" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "location_analyses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "location_analyses_subject_check"
    CHECK (num_nonnulls("propertyId", "projectId") = 1),
  CONSTRAINT "location_analyses_score_check"
    CHECK ("score" IS NULL OR ("score" >= 0 AND "score" <= 100)),
  CONSTRAINT "location_analyses_propertyId_fkey"
    FOREIGN KEY ("propertyId") REFERENCES "properties"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "location_analyses_projectId_fkey"
    FOREIGN KEY ("projectId") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "location_analyses_property_key"
  ON "location_analyses"("analysisType", "propertyId")
  WHERE "propertyId" IS NOT NULL;
CREATE UNIQUE INDEX "location_analyses_project_key"
  ON "location_analyses"("analysisType", "projectId")
  WHERE "projectId" IS NOT NULL;
CREATE INDEX "location_analyses_status_idx"
  ON "location_analyses"("analysisType", "status");

-- Konum değişince kayıtlı analiz geçersizleşir (her kod yolu için: konum
-- onayı, adres değişikliği, onayın düşmesi, admin düzeltmesi). Yeniden
-- hesaplama uygulamada yapılır; trigger yalnız işaretler.
CREATE OR REPLACE FUNCTION location_analyses_mark_stale() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'properties' THEN
    UPDATE location_analyses
       SET status = 'STALE', "statusReason" = 'LOCATION_CHANGED',
           "staleSince" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
     WHERE "propertyId" = NEW.id AND status <> 'STALE';
  ELSE
    UPDATE location_analyses
       SET status = 'STALE', "statusReason" = 'LOCATION_CHANGED',
           "staleSince" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
     WHERE "projectId" = NEW.id AND status <> 'STALE';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "properties_location_analyses_stale"
  AFTER UPDATE OF "latitude", "longitude", "locationStatus", "confirmedAddressFingerprint", "addressFingerprint"
  ON "properties"
  FOR EACH ROW
  WHEN (
    OLD."latitude" IS DISTINCT FROM NEW."latitude"
    OR OLD."longitude" IS DISTINCT FROM NEW."longitude"
    OR OLD."locationStatus" IS DISTINCT FROM NEW."locationStatus"
    OR OLD."confirmedAddressFingerprint" IS DISTINCT FROM NEW."confirmedAddressFingerprint"
    OR OLD."addressFingerprint" IS DISTINCT FROM NEW."addressFingerprint"
  )
  EXECUTE FUNCTION location_analyses_mark_stale();

CREATE TRIGGER "projects_location_analyses_stale"
  AFTER UPDATE OF "latitude", "longitude", "locationStatus", "confirmedAddressFingerprint", "addressFingerprint"
  ON "projects"
  FOR EACH ROW
  WHEN (
    OLD."latitude" IS DISTINCT FROM NEW."latitude"
    OR OLD."longitude" IS DISTINCT FROM NEW."longitude"
    OR OLD."locationStatus" IS DISTINCT FROM NEW."locationStatus"
    OR OLD."confirmedAddressFingerprint" IS DISTINCT FROM NEW."confirmedAddressFingerprint"
    OR OLD."addressFingerprint" IS DISTINCT FROM NEW."addressFingerprint"
  )
  EXECUTE FUNCTION location_analyses_mark_stale();

-- Mahalle poligonu ile nokta eşleştirmesi (Güvenli Muhit ve deprem ortak).
CREATE INDEX IF NOT EXISTS "neighborhood_boundaries_geometry_gist"
  ON "neighborhood_boundaries" USING GIST ("geometry");
