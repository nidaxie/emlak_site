-- FAZ 6 / Paket 1 — sorgu performansı (EXPLAIN ANALYZE; yalnız OKUR).
\pset footer off
SET max_parallel_workers_per_gather = 0;

\echo '== A. En yakın fay (KNN, GiST)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT f.name, ST_Distance(f.geometry::geography, ST_SetSRID(ST_MakePoint(32.5302, 37.8742), 4326)::geography) / 1000 AS km
FROM (SELECT * FROM fault_segments
      ORDER BY geometry <-> ST_SetSRID(ST_MakePoint(32.5302, 37.8742), 4326) LIMIT 25) f
ORDER BY 2 LIMIT 1;

\echo '== B. 50 km içindeki tekil olaylar (kısmi GiST indeksi)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT count(*), max(magnitude)
FROM earthquake_events e
WHERE e."isCanonical"
  AND ST_DWithin(e.location, ST_SetSRID(ST_MakePoint(32.5302, 37.8742), 4326)::geography, 50000);

\echo '== C. 50 km + tarih + büyüklük filtresi'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT count(*)
FROM earthquake_events e
WHERE e."isCanonical" AND e."occurredAt" >= '2010-01-01' AND e.magnitude >= 3
  AND ST_DWithin(e.location, ST_SetSRID(ST_MakePoint(28.7219, 40.9799), 4326)::geography, 50000);

\echo '== D. TDTH DD-2 PGA (çift doğrusal enterpolasyon)'
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT hazard_tdth_value(32.5302, 37.8742, 'PGA', 475);

\echo '== E. Tüm ilanlar için DD-2 PGA + en yakın fay'
EXPLAIN (ANALYZE, COSTS OFF)
SELECT p.id, hazard_tdth_value(p.longitude::float8, p.latitude::float8, 'PGA', 475),
  (SELECT ST_Distance(f.geometry::geography, p.location) FROM fault_segments f
   ORDER BY f.geometry <-> p.location::geometry LIMIT 1)
FROM properties p WHERE p.location IS NOT NULL;
