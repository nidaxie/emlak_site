-- FAZ 7 / Paket 3: Güvenli Muhit analizleri ortak location_analyses tablosunu
-- ve yaşam döngüsünü kullanır. Yalnız enum değeri ekler (aynı işlemde
-- kullanılamadığı için ayrı migration).
ALTER TYPE "LocationAnalysisType" ADD VALUE IF NOT EXISTS 'NEIGHBORHOOD';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NEIGHBORHOOD_ANALYSIS_RECOMPUTED';
