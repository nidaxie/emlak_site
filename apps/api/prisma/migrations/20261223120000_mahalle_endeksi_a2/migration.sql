-- Mahalle Endeksi / Aşama 2: KBB sınır geçişi arşivleri, bilgi amaçlı yeni hizmet
-- türleri, ilçe düzeyi demografi, EPDK şarj veri modeli ve sürüm kaydı.
-- Yalnız ekleme yapar (CREATE TABLE/INDEX/FUNCTION). Mevcut tablo, satır, kolon
-- ve fonksiyonlar değişmez. Tablolar schema.prisma'da yoktur; ham SQL ile
-- sorgulanır (hazard ve neighborhood_sampling_inputs tabloları gibi).
-- Geri alma: prisma/sql/mahalle-endeksi-a2-rollback.sql

-- 1) Arşivler ----------------------------------------------------------------
-- Sınır geçişinden önceki geometriler geri yüklenebilir biçimde saklanır.
CREATE TABLE "neighborhood_boundary_archive" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "neighborhoodId" UUID NOT NULL,
  "boundaryVersion" TEXT NOT NULL,
  "osmFeatureId" TEXT NOT NULL,
  "geometry" geometry(MultiPolygon, 4326),
  "source" TEXT NOT NULL,
  "sourceLicense" TEXT NOT NULL,
  "sourceAttributes" JSONB,
  "qualityFlags" TEXT[] NOT NULL DEFAULT '{}',
  "areaM2" DOUBLE PRECISION,
  "lastVerifiedAt" TIMESTAMP(3) NOT NULL,
  "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reason" TEXT NOT NULL,
  CONSTRAINT "neighborhood_boundary_archive_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "neighborhood_boundary_archive_unique" UNIQUE ("neighborhoodId", "boundaryVersion"),
  CONSTRAINT "neighborhood_boundary_archive_neighborhoodId_fkey"
    FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "neighborhood_sampling_input_archive" (
  "neighborhoodId" UUID NOT NULL,
  "samplingVersion" TEXT NOT NULL,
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
  "createdAt" TIMESTAMP(3) NOT NULL,
  "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neighborhood_sampling_input_archive_pkey" PRIMARY KEY ("neighborhoodId", "samplingVersion"),
  CONSTRAINT "neighborhood_sampling_input_archive_neighborhoodId_fkey"
    FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Yeniden hesaplama aynı algoritma sürümünün satırlarını değiştirir; önceki
-- sonuçlar (Senaryo A) burada değiştirilmeden korunur.
CREATE TABLE "neighborhood_analysis_archive" (
  "id" UUID NOT NULL,
  "archiveLabel" TEXT NOT NULL,
  "neighborhoodId" UUID NOT NULL,
  "overallScore" DECIMAL(5,2),
  "dataCoverage" DECIMAL(5,2),
  "methodologyVersion" TEXT NOT NULL,
  "indicators" JSONB NOT NULL,
  "calculatedAt" TIMESTAMP(3) NOT NULL,
  "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neighborhood_analysis_archive_pkey" PRIMARY KEY ("id", "archiveLabel")
);
CREATE INDEX "neighborhood_analysis_archive_label_idx" ON "neighborhood_analysis_archive" ("archiveLabel", "neighborhoodId");

-- 2) Deneysel senaryo sonuçları (aktif endeksi değiştirmez) ---------------------
CREATE TABLE "neighborhood_scenario_results" (
  "scenario" TEXT NOT NULL,
  "neighborhoodId" UUID NOT NULL,
  "methodologyVersion" TEXT NOT NULL,
  "overallScore" DOUBLE PRECISION,
  "status" TEXT NOT NULL,
  "indicators" JSONB NOT NULL,
  "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neighborhood_scenario_results_pkey" PRIMARY KEY ("scenario", "neighborhoodId"),
  CONSTRAINT "neighborhood_scenario_results_neighborhoodId_fkey"
    FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- 3) Sürüm kaydı ----------------------------------------------------------------
CREATE TABLE "neighborhood_version_registry" (
  "key" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neighborhood_version_registry_pkey" PRIMARY KEY ("key")
);

-- 4) İlçe düzeyi demografi -----------------------------------------------------
-- Mahalleye kopyalanmaz: kayıt ilçeye bağlıdır, coğrafi düzey sabit 'DISTRICT'.
-- Bilgi amaçlıdır; puan, kategori, sınıflama, K-Means ve sıralama girdisi değildir.
CREATE TABLE "district_demographics" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "districtId" UUID NOT NULL,
  "sourceId" UUID NOT NULL,
  "metricKey" TEXT NOT NULL,
  "dimensionKey" TEXT NOT NULL DEFAULT '',
  "value" DECIMAL(18,4),
  "unit" TEXT NOT NULL,
  "periodYear" INTEGER NOT NULL,
  "referenceDate" DATE,
  "geographicLevel" TEXT NOT NULL DEFAULT 'DISTRICT',
  "universe" TEXT,
  "denominatorMetric" TEXT,
  "validationStatus" TEXT NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "district_demographics_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "district_demographics_unique" UNIQUE ("districtId", "sourceId", "metricKey", "dimensionKey", "periodYear"),
  CONSTRAINT "district_demographics_level_check" CHECK ("geographicLevel" = 'DISTRICT'),
  CONSTRAINT "district_demographics_status_check"
    CHECK ("validationStatus" IN ('VERIFIED', 'UNEXPLAINED_DIFFERENCE', 'NOT_VERIFIED')),
  CONSTRAINT "district_demographics_districtId_fkey"
    FOREIGN KEY ("districtId") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "district_demographics_sourceId_fkey"
    FOREIGN KEY ("sourceId") REFERENCES "neighborhood_data_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "district_demographics_district_idx" ON "district_demographics" ("districtId", "periodYear");

-- 5) EPDK şarj istasyonları ------------------------------------------------------
-- İstasyon ve soket ayrı tablodadır (soket ≠ istasyon). Bir güncelleme yalnız
-- tam ve doğrulanmış indirmeden sonra tek işlemde etkinleşir; başarısız çalışma
-- son geçerli veriyi değiştirmez. Yayın izni kesinleşene kadar API bu veriyi
-- kullanıcıya açmaz (uygulama ayarı).
CREATE TABLE "ev_charging_sync_runs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "status" TEXT NOT NULL,
  "requestKind" TEXT NOT NULL,
  "httpStatus" INTEGER,
  "nationalRows" INTEGER,
  "konyaStations" INTEGER,
  "konyaSockets" INTEGER,
  "excludedStations" INTEGER,
  "payloadSha256" TEXT,
  "activated" BOOLEAN NOT NULL DEFAULT false,
  "error" TEXT,
  CONSTRAINT "ev_charging_sync_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ev_charging_sync_runs_status_check"
    CHECK ("status" IN ('RUNNING', 'ACTIVATED', 'UNCHANGED', 'REJECTED', 'FAILED', 'SKIPPED_QUOTA'))
);
CREATE INDEX "ev_charging_sync_runs_started_idx" ON "ev_charging_sync_runs" ("startedAt" DESC);

CREATE TABLE "ev_charging_stations" (
  "stationNo" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "brand" TEXT,
  "networkOperator" TEXT,
  "networkLicenseNo" TEXT,
  "access" TEXT NOT NULL,
  "serviceForm" TEXT NOT NULL,
  "greenCharging" BOOLEAN,
  "address" TEXT,
  "addressDistrict" TEXT,
  "addressNeighborhood" TEXT,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "location" geography(Point, 4326) NOT NULL,
  "neighborhoodId" UUID,
  "socketCount" INTEGER NOT NULL,
  "dcSocketCount" INTEGER NOT NULL,
  "acSocketCount" INTEGER NOT NULL,
  "maxSocketKw" DOUBLE PRECISION,
  "qualityFlags" TEXT[] NOT NULL DEFAULT '{}',
  "sourceKey" TEXT NOT NULL,
  "dataDate" DATE NOT NULL,
  "syncRunId" UUID NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ev_charging_stations_pkey" PRIMARY KEY ("stationNo"),
  CONSTRAINT "ev_charging_stations_access_check" CHECK ("access" IN ('public', 'private')),
  CONSTRAINT "ev_charging_stations_sync_fkey"
    FOREIGN KEY ("syncRunId") REFERENCES "ev_charging_sync_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ev_charging_stations_neighborhood_fkey"
    FOREIGN KEY ("neighborhoodId") REFERENCES "neighborhoods"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "ev_charging_stations_location_idx" ON "ev_charging_stations" USING GIST ("location");
CREATE INDEX "ev_charging_stations_access_idx" ON "ev_charging_stations" ("access", "isActive");

CREATE TABLE "ev_charging_sockets" (
  "socketNo" TEXT NOT NULL,
  "stationNo" TEXT NOT NULL,
  "current" TEXT NOT NULL,
  "socketType" TEXT NOT NULL,
  "powerKw" DOUBLE PRECISION,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "ev_charging_sockets_pkey" PRIMARY KEY ("socketNo"),
  CONSTRAINT "ev_charging_sockets_current_check" CHECK ("current" IN ('AC', 'DC')),
  CONSTRAINT "ev_charging_sockets_station_fkey"
    FOREIGN KEY ("stationNo") REFERENCES "ev_charging_stations"("stationNo") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ev_charging_sockets_station_idx" ON "ev_charging_sockets" ("stationNo");

-- 6) Bilgi amaçlı hizmetlere konum erişimi --------------------------------------
-- Akaryakıt, ibadet yeri (neighborhood_service_points, "includeInIndex" = false)
-- ve halka açık şarj istasyonu (ev_charging_stations). Mahalle endeksine girmez.
-- Aynı koordinattaki şarj istasyonları sayımda tek konum sayılır
-- ("locations"); istasyon sayısı ayrıca verilir. Mesafeler kuş uçuşu (jeodezik).
CREATE OR REPLACE FUNCTION neighborhood_informational_access(
  p_lon DOUBLE PRECISION,
  p_lat DOUBLE PRECISION,
  p_radii INTEGER[] DEFAULT ARRAY[500, 1000, 2000],
  p_max_m DOUBLE PRECISION DEFAULT 20000
) RETURNS TABLE (
  "serviceType" TEXT,
  "nearestId" TEXT,
  "nearestName" TEXT,
  "nearestLongitude" DOUBLE PRECISION,
  "nearestLatitude" DOUBLE PRECISION,
  "nearestDistanceM" DOUBLE PRECISION,
  "nearestSource" TEXT,
  "nearestDetails" JSONB,
  "counts" JSONB
)
LANGUAGE sql
STABLE
AS $$
  WITH pt AS (SELECT ST_SetSRID(ST_MakePoint(p_lon, p_lat), 4326)::geography g),
  poi AS (
    SELECT s."serviceType" t, s.id::text id, s.name, s.location, d."sourceKey" src,
      jsonb_build_object('qualityFlags', s."qualityFlags") det,
      ST_Distance(s.location, pt.g) dist
    FROM neighborhood_service_points s
    JOIN neighborhood_data_sources d ON d.id = s."sourceId", pt
    WHERE s."serviceType" IN ('fuel_station', 'worship_place')
      AND ST_DWithin(s.location, pt.g, p_max_m)
  ),
  ev AS (
    SELECT 'ev_charging_public'::text t, e."stationNo" id, e.name, e.location, e."sourceKey" src,
      jsonb_build_object('brand', e.brand, 'socketCount', e."socketCount", 'dcSocketCount', e."dcSocketCount",
        'acSocketCount', e."acSocketCount", 'maxSocketKw', e."maxSocketKw", 'dataDate', e."dataDate",
        'qualityFlags', e."qualityFlags") det,
      ST_Distance(e.location, pt.g) dist
    FROM ev_charging_stations e, pt
    WHERE e."isActive" AND e.access = 'public' AND ST_DWithin(e.location, pt.g, p_max_m)
  ),
  allp AS (SELECT * FROM poi UNION ALL SELECT * FROM ev),
  types AS (SELECT unnest(ARRAY['fuel_station', 'ev_charging_public', 'worship_place']) t)
  SELECT types.t,
    n.id, n.name, ST_X(n.location::geometry), ST_Y(n.location::geometry), n.dist, n.src, n.det,
    (SELECT jsonb_object_agg(r::text, jsonb_build_object(
        'items', (SELECT count(*) FROM allp a WHERE a.t = types.t AND a.dist <= r),
        'locations', (SELECT count(DISTINCT ST_AsBinary(ST_SnapToGrid(a.location::geometry, 0.000001)))
                      FROM allp a WHERE a.t = types.t AND a.dist <= r)))
       FROM unnest(p_radii) r)
  FROM types
  LEFT JOIN LATERAL (SELECT * FROM allp a WHERE a.t = types.t ORDER BY a.dist, a.id LIMIT 1) n ON true;
$$;
