# YUVA - Türkiye Coğrafi ve Afet Veri Arşivi

Oluşturulma tarihi: 17 Aralık 2026

Bu klasör YUVA projesinde kullanılan deprem, fay, mahalle,
idari sınır ve POI verilerinin bağımsız arşividir.

## Klasör yapısı

- database/: PostgreSQL tam veritabanı yedeği.
- earthquakes/afad/: AFAD işlenmiş ve ham aktarım verileri.
- earthquakes/usgs/: USGS deprem kayıtları.
- faults/mta/: MTA fay verilerinin GeoJSON çıktısı.
- boundaries/neighborhoods/: Mahalle geometrileri.
- boundaries/districts/: İl ve ilçe kayıtları.
- pois/: Mahalle POI kayıtları.
- source_files/osm/: OpenStreetMap PBF kaynakları.
- source_files/mta/: MTA 2026 orijinal GeoJSON kaynağı.
- source_files/boundaries/: Türkiye idari sınır kaynakları.
- source_files/matching/: Mahalle eşleştirme dosyaları.

## Veritabanından dışa aktarılan kayıt sayıları

| Veri | Kayıt |
|---|---:|
| AFAD deprem kayıtları | 392246 |
| AFAD ham aktarım kayıtları | 416795 |
| USGS deprem kayıtları | 13458 |
| MTA fay segmentleri | 12965 |
| Mahalle geometrileri | 12091 |
| Türkiye illeri | 81 |
| Türkiye ilçeleri | 973 |
| POI kayıtları | 197255 |

## Kaynaklar

- AFAD Deprem Veri Servisi:
  https://servisnet.afad.gov.tr/apigateway/deprem/apiv2/event/filter
- USGS Earthquake Catalog:
  https://earthquake.usgs.gov/fdsnws/event/1/query
- MTA Türkiye Diri Fay Haritası 2026:
  TDFH_2026.geojson
- OpenStreetMap:
  https://www.openstreetmap.org/

## Önemli notlar

- PostgreSQL yedeği tam veritabanını içerir.
- Veritabanı yedeğinde kullanıcı ve oturum gibi özel tablolar bulunabilir.
  Bu nedenle herkese açık GitHub deposuna yüklenmemelidir.
- Boş mahalle analizleri ve demografik tablolar bu arşivde
  oluşturulmuş veri olarak gösterilmemiştir.
- Admin_boundaries ve location_boundaries tabloları boştu.
- Mahalle eşleştirme CSV dosyaları kaynak çalışmalardır;
  doğrulanmış tüm eşleştirmeleri temsil ettikleri varsayılmamalıdır.
- Orijinal kaynak dosyalar değiştirilmeden kopyalanmıştır.

Bu arşiv YUVA projesinin veri yedekleme ve taşınabilirlik amacıyla hazırlanmıştır.
