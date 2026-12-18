-- FAZ 6 / Paket 2 — deprem analizi sorgularının planları (yalnız OKUR).
-- psql -v ON_ERROR_STOP=1 -v lat=37.87 -v lon=32.49 -f prisma/sql/earthquake-analysis-explain.sql
\pset footer off
SET max_parallel_workers_per_gather = 0;

\echo '== 1. En yakın fay adayları: geometry GiST KNN (64 aday)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT f.id FROM fault_segments f
WHERE f.geometry IS NOT NULL
ORDER BY f.geometry <-> ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)
LIMIT 64;

\echo '== 2. Kesin mesafe için kutu filtresi (GiST &&)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT count(*) FROM fault_segments f
WHERE f.geometry && ST_MakeEnvelope(:lon - 0.3, :lat - 0.3, :lon + 0.3, :lat + 0.3, 4326);

\echo '== 3. Eski sorgu (karşılaştırma): geography KNN, GiST kullanamaz'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT f.id FROM fault_segments f
WHERE f.geometry IS NOT NULL
ORDER BY f.geometry::geography <-> ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography
LIMIT 1;

\echo '== 4. 50 km kanonik depremler (kısmi GiST, ST_DWithin geography)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT count(*) FROM earthquake_events ev
WHERE ev."isCanonical" AND ev.location IS NOT NULL
  AND ST_DWithin(ev.location, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography, 50000);

\echo '== 5. Yüzdelik sıra (btree (distributionId, value))'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT count(*) FROM hazard_reference_samples s
JOIN hazard_reference_distributions d ON d.id = s."distributionId" AND d."isActive" AND d.parameter = 'PGA'
WHERE s.value < round(hazard_tdth_value(:lon, :lat, 'PGA', 475)::numeric, 6);

\echo '== 6. Mahalle poligonu (GiST)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT b."neighborhoodId" FROM neighborhood_boundaries b
WHERE ST_Covers(b.geometry, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326));

\echo '== 7. TDTH düğüm tutarlılığı: düğümde fonksiyon = saklanan değer'
SELECT count(*) AS dugum,
  count(*) FILTER (WHERE abs(hazard_tdth_value(h.longitude::float8, h.latitude::float8, h.parameter, h."returnPeriodYears") - h.value::float8) > 1e-9) AS farkli,
  count(*) FILTER (WHERE hazard_tdth_value(h.longitude::float8, h.latitude::float8, h.parameter, h."returnPeriodYears") IS NULL) AS null_sayisi
FROM (SELECT * FROM hazard_location_values ORDER BY "gridCellId" LIMIT 2000) h;
