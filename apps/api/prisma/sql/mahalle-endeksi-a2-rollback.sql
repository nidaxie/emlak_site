-- Mahalle Endeksi / Aşama 2 geri alma. Sıra önemlidir.
-- 1) Sınır ve örnekleme verisini arşivden geri yükler (yalnız arşivde kayıt varsa).
-- 2) Aşama 2 tablolarını ve fonksiyonunu kaldırır, migration kaydını siler.
-- Çalıştırmadan önce yedek alın. Tek işlemde çalışır.
BEGIN;

UPDATE neighborhood_boundaries b
   SET geometry = a.geometry, source = a.source, "sourceLicense" = a."sourceLicense",
       "osmFeatureId" = a."osmFeatureId", "sourceAttributes" = a."sourceAttributes",
       "qualityFlags" = a."qualityFlags", "areaM2" = a."areaM2", "lastVerifiedAt" = a."lastVerifiedAt",
       "updatedAt" = CURRENT_TIMESTAMP
  FROM neighborhood_boundary_archive a
 WHERE a."neighborhoodId" = b."neighborhoodId" AND a."boundaryVersion" = 'mixed-osm-kbb-pre-a2';

INSERT INTO neighborhood_sampling_inputs ("neighborhoodId", basis, "gridM", "usedStepM", "pointCount", "coreUrban",
  "settlementRepresentation", "settlementAreaM2", "settlementSource", "settlementLicense", "settlementSnapshot", points, "createdAt")
SELECT "neighborhoodId", basis, "gridM", "usedStepM", "pointCount", "coreUrban", "settlementRepresentation",
  "settlementAreaM2", "settlementSource", "settlementLicense", "settlementSnapshot", points, "createdAt"
  FROM neighborhood_sampling_input_archive WHERE "samplingVersion" = 'settlement-250-mixed-boundaries-pre-a2'
ON CONFLICT ("neighborhoodId") DO UPDATE SET basis = excluded.basis, "usedStepM" = excluded."usedStepM",
  "pointCount" = excluded."pointCount", "coreUrban" = excluded."coreUrban",
  "settlementRepresentation" = excluded."settlementRepresentation", "settlementAreaM2" = excluded."settlementAreaM2",
  "settlementSnapshot" = excluded."settlementSnapshot", points = excluded.points, "createdAt" = excluded."createdAt";

-- Senaryo A analizleri arşivden geri yüklenir (yeni hesaplananların yerine).
DELETE FROM neighborhood_analyses WHERE "neighborhoodId" IN
  (SELECT "neighborhoodId" FROM neighborhood_analysis_archive WHERE "archiveLabel" = 'scenario-a-pre-a2');
INSERT INTO neighborhood_analyses (id, "neighborhoodId", "overallScore", "dataCoverage", "methodologyVersion", indicators, "calculatedAt")
SELECT id, "neighborhoodId", "overallScore", "dataCoverage", "methodologyVersion", indicators, "calculatedAt"
  FROM neighborhood_analysis_archive WHERE "archiveLabel" = 'scenario-a-pre-a2';

-- Yeni hizmet eşleme sürümünü bırakıp v1'i etkinleştirir; A2 POI'lerini pasifler.
UPDATE poi_category_mapping_versions SET "isActive" = (version = 'yuva-poi-map-v1');
UPDATE neighborhood_pois SET "isActive" = false WHERE category IN ('a2_fuel_station', 'a2_worship_place');

DROP FUNCTION IF EXISTS neighborhood_informational_access(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER[], DOUBLE PRECISION);
DROP TABLE IF EXISTS ev_charging_sockets, ev_charging_stations, ev_charging_sync_runs,
  district_demographics, neighborhood_version_registry, neighborhood_scenario_results,
  neighborhood_analysis_archive, neighborhood_sampling_input_archive, neighborhood_boundary_archive;
DELETE FROM _prisma_migrations WHERE migration_name = '20261223120000_mahalle_endeksi_a2';
COMMIT;
