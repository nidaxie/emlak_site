# GIS / Koordinat Araştırması — FINDINGS (2026-11-24)

## Durum özeti: BLOCKED (çalıştırma/ağ izinleri)
Bu oturumda şu eylemler için kullanıcı izin istemi zaman aşımına uğradı, hiçbiri çalışmadı:
- `run_command` (which psql/docker, .venv kontrolü, Python doğrulaması, indirme, Nominatim testi)
- `read_url_content` (postgis.net, operations.osmfoundation.org)

Sonuç: aşağıdaki hiçbir madde **VERIFIED değildir**. Hiçbir veri indirilmedi, `scripts/gis_*.py` ve `data/logs/gis_*.log` üretilmedi, Nominatim testi yapılmadı.
Yalnızca RESEARCH_PLAN.md ve pdf_text.txt (§3, §7–9, §22, §31, §32) okundu.

## 1. PostGIS (UNVERIFIED — dokümandan doğrulanmadı)
| Konu | Durum | Kaynak (okunacak) |
|---|---|---|
| geography vs geometry, SRID, EPSG:4326 | UNVERIFIED | https://postgis.net/docs/using_postgis_dbmanagement.html |
| ST_DWithin (index kullanır, geography'de metre) | UNVERIFIED | https://postgis.net/docs/ST_DWithin.html |
| ST_Distance | UNVERIFIED | https://postgis.net/docs/ST_Distance.html |
| KNN `<->`, GiST | UNVERIFIED | https://postgis.net/docs/geometry_distance_knn.html , https://postgis.net/workshops/postgis-intro/indexing.html |

Yalnızca PDF'ten alınan hedef (kaynak: pdf_text.txt §7, §9): `location geography(Point,4326)`, yakınlık için ST_DWithin, ardından ST_Distance. Taslak sorgu (çalıştırılmadı, doğrulanmadı):
```sql
SELECT id, name, ST_Distance(location, p.loc) AS m
FROM "PointOfInterest", (SELECT ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography loc) p
WHERE type='HOSPITAL' AND ST_DWithin(location, p.loc, 3000)
ORDER BY m LIMIT 1;
CREATE INDEX poi_location_gix ON "PointOfInterest" USING GIST (location);
```
Not: ST_MakePoint sırası (lon, lat). Yerel psql/docker durumu: **BLOCKED (kontrol edilemedi)**.

## 2. İdari sınırlar (UNVERIFIED — aday listesi, indirme yok)
URL/lisans/mahalle düzeyi bilgisi doğrulanmadı; her biri ziyaret edilip doldurulacak.
| Kaynak | Aday URL | Mahalle? | Durum |
|---|---|---|---|
| HDX/OCHA COD-AB Türkiye | https://data.humdata.org (Turkey admin boundaries) | il/ilçe beklenir | UNVERIFIED |
| GADM | https://gadm.org/download_country.html | il/ilçe beklenir | UNVERIFIED |
| geoBoundaries | https://www.geoboundaries.org | il/ilçe beklenir | UNVERIFIED |
| OSM admin boundaries | Overpass / Geofabrik | mahalle (admin_level) kapsamı bilinmiyor | UNVERIFIED |
| TKGM / MAKS / UAVT / HGM | resmi siteler | erişim/lisans bilinmiyor | UNVERIFIED |
Konya il/ilçe çıkarımı, kayıt sayısı, shapely is_valid, CRS kontrolü: **yapılmadı (BLOCKED)**.

## 3. Geocoding (UNVERIFIED)
Nominatim politikası okunamadı (https://operations.osmfoundation.org/policies/nominatim/). Kullanım öncesi okunmalı; kaynak kontrol edilmeden "1 istek/sn, User-Agent zorunlu" kuralları VERIFIED sayılmaz. 10 Konya adresi testi: **yapılmadı**.

## 4. Koordinat kalite kuralları (tasarım; testler uygulanmadı)
Kural tanımları (bilinen bilgi, kod ile test edilmedi):
- lat/lon sırası: DB `latitude`, `longitude`; PostGIS (lon, lat). Türkiye yaklaşık bbox lat 35.8–42.2, lon 25.6–44.9 (yaklaşık, resmi kaynaktan doğrulanmadı).
- Null island (0,0), NULL/NaN, bbox dışı, lat/lon yer değişmiş (lat>~42 ve lon<~36 değil; swap testi), aynı koordinatta çok kayıt (duplicate, yuvarlama 5–6 hane).
- EPSG:4326 (derece) vs 3857 (web mercator, mesafe için uygun değil), EPSG:5254/5255 (TUREF/TM) ve ED50 dönüşümleri pyproj ile test edilecek: **BLOCKED**.

## 5. ETL formatı önerisi (öneri; test yok)
- Küçük/POI: GeoJSON veya CSV (lat, lon) + `ST_MakePoint`; COPY ile staging tablosu.
- Büyük poligon: GeoParquet veya GPKG, `ogr2ogr -t_srs EPSG:4326 -f PostgreSQL`.
- Her kayıtta `source`, `sourceVersion`, `importedAt`. Taslak: [contract_draft.md](contract_draft.md).

## Sonraki adımlar
1. Komut ve ağ izinlerini verin (veya izinli modda yeniden çalıştırın).
2. psql/docker kontrolü; yoksa BLOCKED yazılır, kurulum yapılmaz.
3. `scripts/gis_distance_check.py` (haversine/geodesic), `gis_quality.py`, `gis_boundaries.py`, `gis_nominatim_test.py`.
4. Dokümanları okuyup tabloları VERIFIED/PARTIAL olarak güncelle.
