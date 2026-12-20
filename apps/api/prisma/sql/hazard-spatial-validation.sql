-- FAZ 6 / Paket 1 — konumsal doğrulama sorguları (yalnız OKUR).
-- psql -v ON_ERROR_STOP=1 -f prisma/sql/hazard-spatial-validation.sql
\pset footer off
SET max_parallel_workers_per_gather = 0;

\echo '== 1. SRID, koordinat sırası ve Türkiye kapsamı'
SELECT 'earthquake_events' AS tablo, ST_SRID(location::geometry) AS srid, count(*) AS n,
  count(*) FILTER (WHERE ST_X(location::geometry) <> longitude::float8 OR ST_Y(location::geometry) <> latitude::float8) AS sira_uyusmayan
FROM earthquake_events GROUP BY 1, 2
UNION ALL
SELECT 'fault_segments', ST_SRID(geometry), count(*), 0 FROM fault_segments GROUP BY 1, 2
UNION ALL
SELECT 'hazard_location_values', ST_SRID(location::geometry), count(*),
  count(*) FILTER (WHERE ST_X(location::geometry) <> longitude::float8 OR ST_Y(location::geometry) <> latitude::float8)
FROM hazard_location_values GROUP BY 1, 2;

\echo '== 2. İlan ve proje koordinatları: Türkiye içinde mi, TDTH ve fay verisiyle uyumlu mu?'
WITH pts AS (
  SELECT 'ilan' AS tur, id, status::text AS durum, "locationStatus"::text AS konum_durumu,
    longitude::float8 AS lon, latitude::float8 AS lat
  FROM properties WHERE latitude IS NOT NULL AND longitude IS NOT NULL
  UNION ALL
  SELECT 'proje', id, status::text, "locationStatus"::text, longitude::float8, latitude::float8
  FROM projects WHERE latitude IS NOT NULL AND longitude IS NOT NULL
), tr AS (SELECT geometry FROM hazard_country_boundaries LIMIT 1)
SELECT tur, konum_durumu, count(*) AS n,
  count(*) FILTER (WHERE ST_Intersects(ST_SetSRID(ST_MakePoint(lon, lat), 4326), tr.geometry)) AS turkiye_icinde,
  count(*) FILTER (WHERE hazard_tdth_value(lon, lat, 'PGA', 475) IS NOT NULL) AS dd2_pga_var,
  round(min(hazard_tdth_value(lon, lat, 'PGA', 475))::numeric, 3) AS dd2_pga_min,
  round(max(hazard_tdth_value(lon, lat, 'PGA', 475))::numeric, 3) AS dd2_pga_max
FROM pts CROSS JOIN tr GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== 3. Örnek konumlarda fay mesafesi: KNN (indeksli) ve tam tarama karşılaştırması'
WITH s(ad, lon, lat) AS (VALUES
  ('Konya Karatay', 32.5302, 37.8742), ('İstanbul Avcılar', 28.7219, 40.9799),
  ('İzmir Bornova', 27.2190, 38.4697), ('Erzincan', 39.4914, 39.7500),
  ('Van', 43.3832, 38.5012), ('Hatay Antakya', 36.1612, 36.2021),
  ('Ankara Çankaya', 32.8597, 39.9179), ('Trabzon', 39.7168, 41.0027),
  ('Antalya', 30.7133, 36.8848), ('Sinop', 35.1530, 42.0231))
SELECT s.ad,
  knn.name AS knn_fay, round(knn.km::numeric, 3) AS knn_km,
  full_scan.name AS tam_tarama_fay, round(full_scan.km::numeric, 3) AS tam_tarama_km,
  round(hazard_tdth_value(s.lon, s.lat, 'PGA', 475)::numeric, 3) AS dd2_pga_g
FROM s
CROSS JOIN LATERAL (
  SELECT f.name, ST_Distance(f.geometry::geography, ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326)::geography) / 1000 AS km
  FROM (SELECT * FROM fault_segments ORDER BY geometry <-> ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326) LIMIT 25) f
  ORDER BY 2 LIMIT 1) knn
CROSS JOIN LATERAL (
  SELECT f.name, ST_Distance(f.geometry::geography, ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326)::geography) / 1000 AS km
  FROM fault_segments f ORDER BY 2 LIMIT 1) full_scan;

\echo '== 4. 10/25/50 km içindeki deprem sayıları: tüm kayıtlar ve tekil olaylar; tarih ve büyüklük filtreleri'
WITH s(ad, lon, lat) AS (VALUES
  ('Konya Karatay', 32.5302, 37.8742), ('İstanbul Avcılar', 28.7219, 40.9799),
  ('İzmir Bornova', 27.2190, 38.4697), ('Kahramanmaraş', 36.9371, 37.5753), ('Van', 43.3832, 38.5012))
SELECT s.ad, r.km,
  count(e.id) AS tum_kayit,
  count(e.id) FILTER (WHERE e."isCanonical") AS tekil_olay,
  count(e.id) FILTER (WHERE e."isCanonical" AND e."occurredAt" >= '2000-01-01') AS tekil_2000_sonrasi,
  count(e.id) FILTER (WHERE e."isCanonical" AND e.magnitude >= 4) AS tekil_m4_ustu,
  max(e.magnitude) FILTER (WHERE e."isCanonical") AS en_buyuk
FROM s CROSS JOIN (VALUES (10), (25), (50)) r(km)
LEFT JOIN earthquake_events e
  ON ST_DWithin(e.location, ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326)::geography, r.km * 1000)
GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== 5. Mesafe yöntemi kontrolü: derece farkı kilometre değildir'
SELECT round((ST_Distance(ST_SetSRID(ST_MakePoint(32.5, 37.9), 4326)::geography,
                          ST_SetSRID(ST_MakePoint(33.5, 37.9), 4326)::geography) / 1000)::numeric, 3) AS boylam_1_derece_km_37_9K,
       round((ST_Distance(ST_SetSRID(ST_MakePoint(32.5, 37.9), 4326)::geography,
                          ST_SetSRID(ST_MakePoint(32.5, 38.9), 4326)::geography) / 1000)::numeric, 3) AS enlem_1_derece_km,
       round((ST_Distance(ST_SetSRID(ST_MakePoint(32.5, 37.9), 4326),
                          ST_SetSRID(ST_MakePoint(33.5, 37.9), 4326)))::numeric, 3) AS geometry_derece;
