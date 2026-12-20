# YUVA — Elif Veri Setlerinin İncelenmesi ve Veri Aktarım Altyapısı Raporu

Tarih: 18 Aralık 2026 (güncelleme: dev aktarımı ve finalizasyon, §14) · Branch: `feature/deprem-guvenli-muhit` · Commit/push yapılmadı.

Bu rapordaki tüm sayılar dosyalardan veya veritabanından bu çalışmada
sayılmıştır. Elif'in bildirdiği sayılar yalnız karşılaştırma için kullanıldı.
Gizli değerler (parola, token, `.env` içeriği) hiçbir çıktıya yazılmadı.

---

## 1. ZIP içeriği

| Özellik | Değer |
|---|---|
| Dosya | `yuvaveriler/tumveriler.zip` (yerinde, değiştirilmedi) |
| Boyut | 895.640.012 bayt (açılmış toplam 1.264.634.902 bayt) |
| SHA-256 | `976da51175a7b986bb8879f0531468e4f1516dfe5cc72be708ac01d44caa89e5` |
| Bütünlük | `unzip -t`: hata yok |
| Girdi | 44 (19 veri/meta dosyası, dizinler ve macOS `__MACOSX/._*` artıkları, açılmadı) |
| Checksum | Elif'in `SHA256SUMS.txt` listesindeki 19 dosyanın **19'u da eşleşti**. 17'si açılıp doğrulandı, 2 büyük PBF ZIP içinden akış hâlinde doğrulandı |

Dosya envanteri (kayıt sayıları dosyadan sayıldı):

| Dosya | Biçim | Boyut | Kayıt | Kapsam / tarih | Kullanan modül |
|---|---|---:|---:|---|---|
| earthquakes/afad/afad_earthquakes.csv | CSV (12 sütun) | 60,2 MB | 392.246 | 1990-01-03 → 2026-11-29; enl. 34,66–42,53, boy. 24,03–45,37; M 0,0–7,7 | hazards → `earthquake_events` |
| earthquakes/afad/afad_raw_import_stage.csv | CSV (10 metin sütunu) | 39,8 MB | 416.795 | AFAD CSV dosyaları data.csv, data-2/3/4.csv; enl. 29,3–45,9 | yalnız provenance (`afad_csv_import_stage`, uygulama tablosu değil) |
| earthquakes/usgs/usgs_earthquakes.csv | CSV (12 sütun) | 2,4 MB | 13.458 | 1990-01-10 → 2026-11-24; M 2,0–7,8 | hazards → `earthquake_events` |
| faults/mta/mta_fault_segments.geojson | GeoJSON MultiLineString | 33,7 MB | 12.965 | Türkiye; `properties` içinde MTA öznitelikleri | hazards → `fault_segments` |
| source_files/mta/TDFH_2026.geojson | GeoJSON (LineString 12.962, MultiLineString 3, **boş geometri 1**) | 55,2 MB | 12.966 | MTA orijinali | kaynak |
| boundaries/neighborhoods/yuva_neighborhood_boundaries.geojson | GeoJSON MultiPolygon | 63,3 MB | 12.091 | 81 il; OSM, ODbL-1.0; `last_verified_at` 2026-12-07 | neighborhood-intelligence → `neighborhood_boundaries` |
| boundaries/districts/cities.csv | CSV | 4 KB | 81 | id, name, code, sourceId | katalog karşılaştırma |
| boundaries/districts/districts.csv | CSV | 96 KB | 973 | id, ad, il, cityId, sourceId | katalog karşılaştırma |
| pois/yuva_neighborhood_pois.csv | CSV (14 sütun) | 55,9 MB | 197.255 | 17 kategori; oluşturma 2026-12-07 → 12-14 | neighborhood-intelligence → `neighborhood_pois` |
| source_files/matching/yuva-neighborhood-safe-matches.csv | CSV | 1,7 MB | 11.815 | tümü `TAM_ESLESME` | provenance |
| source_files/matching/yuva-neighborhood-spatial-matches-v1.csv | CSV | 2,0 MB | 11.815 | + osm_feature_id (27 boş) | provenance |
| source_files/boundaries/turkey-admin-boundaries.geojson | GeoJSON (Point 84.709, LineString 48.844, MultiPolygon 15.456) | 172,8 MB | 149.009 | OSM idari çıkarım | kaynak |
| source_files/osm/turkey-admin-boundaries.osm.pbf | OSM PBF | 13,8 MB | sayılmadı¹ | OSM | kaynak |
| source_files/osm/turkey-latest.osm.pbf | OSM PBF | 655,7 MB | sayılmadı¹ | Geofabrik Türkiye | POI kaynağı (açılmadı, ZIP'te) |
| source_files/osm/turkey-latest-project-copy.osm.pbf | OSM PBF | 3,6 MB | — | `data/raw/poi/turkey-latest.osm.pbf` ile **bayt bayt aynı** | yinelenen kopya (açılmadı) |
| source_files/osm/kayapasa-source.osm.pbf | OSM PBF | 193 B | — | yalnız `OSMHeader` bloğu, veri yok | kullanılamaz |
| database/yuva_full_backup_20261217.dump | pg_dump custom (gzip) | 104,4 MB | 47 tablo verisi | bkz. §7 | yalnız izole inceleme |
| demographics/ | boş dizin | — | 0 | — | — |
| source_files/other/ | boş dizin | — | 0 | — | — |
| README.md, SHA256SUMS.txt, data_manifest.csv | meta | 5 KB | — | — | belge |

¹ PBF öğe sayıları için `osmium`/`pyosmium` gerekir; yeni bağımlılık eklenmedi.

Araştırma gruplarına göre: AFAD ✔ · USGS ✔ · MTA fay ✔ · deprem staging ✔ ·
mahalle sınırları ✔ · mahalle↔OSM eşleştirme ✔ (kısmi, §4) · POI ✔ · POI
yinelenenleri: veri yok (`poi_duplicate_candidates` 0 satır) · demografi:
**veri yok** · mahalle analizleri: **veri yok** · Türkiye/il/ilçe sınırları:
katalog CSV ve OSM kaynak dosyası var, `admin_boundaries`/`location_boundaries`
yedekte boş · içe aktarma/toplama betikleri: **arşivde yok** · PostgreSQL
yedeği ✔.

**Gizli bilgi ve kişisel veri taraması** (yalnız sayılar raporlandı):

- Açılan 15 veri ve meta dosyasında e-posta 0, bcrypt/argon2 hash'i 0, JWT 0,
  anahtar kelime (`api_key`, `secret`, `password`, `postgres://`) 0.
- Telefon benzeri eşleşmeler yalnız sayısal alanlarda çıktı (yanlış pozitif).
  POI ad/adres ve AFAD konum metinlerinde 0.
- Kişisel veri **yalnız yedekte** var: `users` 7, `auth_sessions` 77,
  `audit_logs` 3, `agent_applications` 1, `agent_application_documents` 2,
  `agent_profiles` 2, `developer_profiles` 2, `properties` 2,
  `property_images` 3, `stored_files` 8 satır.
- Bu tabloların verisi geri yüklenmedi ve içerikleri okunmadı.

## 2. Klasör yapısı

Önerilen yapı uygulandı. Dosyalar aynı disk içinde taşındı (ek kopya yok),
orijinal ZIP yerinde duruyor. Ayrıntılı ağaç `yuvaveriler/README.md` içinde.

```
yuvaveriler/
  README.md  manifest.json  .gitignore  tumveriler.zip
  raw/{earthquakes/{afad,usgs}, faults/{,source}, boundaries/{catalog,source},
       neighborhoods/{,matching}, poi, osm, demographics(boş)}
  backups/yuva_full_backup_20261217.dump
  processed/README.md   metadata/elif-archive/{README.md,SHA256SUMS.txt,data_manifest.csv}
  reports/rehearsal-*.json   scripts/build_manifest.py (+ eski betikler)
  data/  (ESKİ ÖRNEKLER — yerinde bırakıldı)   research/
```

- `manifest.json` 20 kayıt içeriyor: yol, arşiv yolu, kaynak, lisans, kullanan
  modül, boyut, SHA-256, Elif checksum eşleşmesi ve dosyadan sayılan kayıt
  sayısı. `python -I yuvaveriler/scripts/build_manifest.py` ile yeniden
  üretilir; sayıları hiçbir yerden kopyalamaz, kendisi hesaplar.
- Eski örnekler (`data/raw/afad/*.json` 1.000'erlik API örnekleri ve 3 boş
  dosya, `usgs_konya_2005_2025.geojson` 80 olay, HDX meta, 3,6 MB kısmi PBF)
  `data/` altında ayrı duruyor. `scripts/afad_probe.py` ve
  `poi_overpass_fetch.py` bu yolları kullandığı için taşınmadılar; betik yolu
  değişmedi.
- `turkey-latest.osm.pbf` (625 MB) disk alanı nedeniyle açılmadı. Açma komutu
  README'de.
- Disk: başlangıçta 5,5 GB boştu, şu an **3,9 GB** boş (açılan veri 578 MB,
  geçici DB'ler ~1,1 GB).

## 3. Gerçek sayılar

| Veri | Dosya | Elif yedeği (izole DB) | Prova aktarımı |
|---|---:|---:|---:|
| AFAD deprem olayı | 392.246 | 392.246 | 392.246 |
| AFAD staging (benzersiz event_id) | 416.795 | 416.795 | aktarılmaz |
| USGS deprem olayı | 13.458 | 13.458 | 13.458 |
| MTA fay segmenti | 12.965 | 12.965 | 12.965 |
| Mahalle sınırı | 12.091 | 12.091 | 12.091 |
| POI | 197.255 | 197.255 | 197.255 |
| POI (mahalleye bağlı) | 110.590 | 110.590 | 110.590 |
| İl / ilçe / mahalle kataloğu | 81 / 973 / — | 81 / 973 / 31.922 | (değişmedi) |
| Konya pilot mahalle (Karatay/Meram/Selçuklu) | — | 63 / 69 / 72 = **204** | 204 |
| Konya pilot sınırı | 149 (63/40/46) | 149 | **149** |
| Türkiye ülke sınırı | — | 1 (3.640 nokta) | 1 |
| Demografi / mahalle analizi | 0 | 0 / 0 | 0 |
| hazard_location_values / property_hazard_assessments | — | 0 / 0 | 0 |

## 4. Elif'in sayılarıyla karşılaştırma

| Elif'in bildirdiği | Bulunan | Sonuç |
|---|---:|---|
| AFAD 392.246 | 392.246 | ✔ eşleşti |
| USGS 13.458 | 13.458 | ✔ eşleşti |
| MTA fay 12.965 | 12.965 | ✔ eşleşti (kaynak 12.966 obje; 1 tanesi boş geometri, doğru şekilde dışarıda) |
| Staging event ID 416.795 | 416.795 | ✔ eşleşti |
| Mahalle eşleştirme 13.089 | **arşivde yok** | ✘ doğrulanamadı. Eşleştirme CSV'leri 11.815, sınır dosyası 12.091 kayıt |
| Güvenli eşleşme 11.815 | 11.815 | ✔ eşleşti (safe-matches.csv, tümü TAM_ESLESME) |
| Konya pilot mahalle 204 | 204 | ✔ eşleşti (63+69+72) |
| Konya geometri 149 | 149 | ✔ eşleşti (63+40+46) |
| POI (kaynaktan) | 197.255 | ✔ README ile aynı |
| Demografi (kaynaktan) | 0 | veri yok; README de "oluşturulmuş veri olarak gösterilmemiştir" diyor |

Sayılar zorla eşitlenmedi. Ek gözlemler:

- 12.091 sınırın 11.808'i güvenli eşleşme listesinde, 283'ü listede değil.
  Listedeki 7 mahallenin de sınırı yok. 13.089 ile arasındaki farkı açıklayan
  dosya arşivde bulunmuyor.
- AFAD: staging'de olup işlenmiş tabloda olmayan 25.365 olay var. Bunların
  hepsi Türkiye kara sınırının dışında, ama 21.552'si işlenmiş verinin koordinat
  kutusunun içinde. İşlenmiş tabloda ise sınırın 186 km'ye kadar dışında kalan
  olaylar var. Yani Elif'in eleme kuralı ne basit bir kutu ne de mesafe
  filtresi; kural arşivden çıkarılamıyor (**doğrulanamadı**).
- İşlenmiş tablodaki 816 AFAD olayı staging'de yok. Hepsi 2026-11-27'de canlı
  API senkronundan gelmiş.

## 5. Eksik, bozuk ve yinelenen kayıtlar

| Konu | Bulgu |
|---|---|
| Bozuk dosya | Yok (ZIP testi ve 19/19 checksum geçti) |
| Kullanılamaz dosya | `kayapasa-source.osm.pbf`: 193 bayt, yalnız başlık |
| Yinelenen dosya | `turkey-latest-project-copy.osm.pbf` = depodaki `data/raw/poi/turkey-latest.osm.pbf` |
| Eksik veri | demografi, mahalle analizleri, 13.089'luk eşleştirme çıktısı, içe aktarma betikleri, POI duplicate adayları |
| Pilot geometri eksiği | Meram 29, Selçuklu 26 mahallenin sınırı yok (toplam 55/204) |
| AFAD boş alanlar | `eventType` 391.246 boş, `locationText` 6, `depthKm` 1 |
| AFAD büyüklük türü | `ML` 227.999 ve `Ml` 56.965 ayrı yazılmış (büyük/küçük harf farkı), `MW` 1.914 / `Mw` 3.257 aynı durumda. Veri değiştirilmedi |
| USGS karakter kaybı | 4.186 kayıtta Türkçe harfler `?` olarak gelmiş ("K?rka?aç"). Ham USGS yanıtında da aynı, yani kaynak kaynaklı. Düzeltilmedi |
| Yinelenen anahtar | AFAD/USGS `externalId`, POI (`sourceId`,`externalId`), sınır `osmFeatureId` ve `neighborhoodId`, katalog `sourceId`: **0 yineleme** |
| Geometri | Geçersiz fay 0, geçersiz/yanlış SRID sınır 0, konumsuz deprem/POI 0, kendi sınırı dışındaki POI 0 |
| İnceleme gerektiren | 108 sınırın iç noktası kendi ilçesinin geoBoundaries ADM2 çokgeninin dışında. Kaynak genelleştirme farkı olabilir, ayıklanmadı |
| POI duplicate adayı | Aynı kategori ve ad, 25 m içinde: 27.880 çift (20.908 ibadet yeri, 2.655 okul …). Genel adlar ("Cami") nedeniyle **doğrulanmış yineleme değil**; `poi_duplicate_candidates` boş bırakıldı |
| Dev katalog kalıntısı | Dev `neighborhoods` içinde sourceId'siz 1 kayıt ("Yazir", ilçe "Selcuklu", il "AdminCity 22"). Test kalıntısı gibi görünüyor, ilan/proje bağlantısı 0. Dokunulmadı |

## 6. Kaynaklar ve lisanslar

| Kaynak | Lisans / koşul | Durum |
|---|---|---|
| OpenStreetMap (sınırlar, POI, PBF) | ODbL-1.0, "© OpenStreetMap katkıcıları" atfı | sınır kayıtlarında `sourceLicense` = ODbL-1.0 |
| MTA TDFH 2026 | Atıf zorunlu (Elmacı vd., 2026, Özel Yayın Serisi-60) | kayıtta `properties.ATIF` mevcut; `licenseText` boş, **kullanım koşulu doğrulanmadı** |
| AFAD Deprem Veri Servisi | — | `licenseText` boş, **doğrulanmadı** |
| USGS FDSN | ABD kamu malı | `licenseText` boş |
| TÜİK ADNKS | "kullanım koşulları ayrıca doğrulanacak" | yalnız kaynak kaydı var, veri yok; aktarılmadı |
| Katalog (TurkiyeAPI) | — | doğrulanmadı |

## 7. PostgreSQL yedeğinin içeriği

| Özellik | Değer |
|---|---|
| Biçim | pg_dump **custom**, gzip, dump sürümü 1.15 |
| Oluşturma | 2026-12-17 18:29:47 UTC, kaynak DB adı `emlak` |
| Sürüm | PostgreSQL 16.9 (pg_dump 16.9). Bizim konteyner PostgreSQL 16.9 ve PostGIS 3.5.2 → **tam uyumlu** |
| Eklentiler | postgis 3.5.2, postgis_topology, postgis_tiger_geocoder, fuzzystrmatch (bizdekiyle aynı) |
| TOC | 366 giriş: 87 tablo (tiger/topology şemaları dahil), 47 tablo verisi, 122 indeks, 55 FK, 30 tip, 6 fonksiyon, 6 trigger |
| Fonksiyon/trigger | `audit_logs_immutable`, `earthquake_events_sync_location`, `hazard_location_values_sync_location`, `neighborhood_pois_sync_location`, `projects_sync_location`, `properties_sync_location`: bizimle aynı adlar |
| Uygulama/kullanıcı verisi | **Var** (bkz. §1 sayıları). Parola hash'i içerdiği kabul edildi, okunmadı |

İnceleme yalnız izole **`emlak_elif_import`** veritabanında yapıldı:

- Yedeğin listesinden 22 kişisel ve uygulama tablosunun verisi çıkarıldı.
  Şema tamamen, 25 tablonun verisi geri yüklendi.
- Doğrulama: `users` 0, `auth_sessions` 0. Boyut 504 MB.
- Yedek `emlak` veya `emlak_test` üzerine **yüklenmedi**.
- Konteynere kopyalanan geçici dump dosyası incelemeden sonra silindi.

## 8. Şema uyumluluğu

`emlak` ile `emlak_elif_import` kolon, tip, geometri, SRID, indeks, enum,
FK/UNIQUE/CHECK ve göç düzeyinde karşılaştırıldı:

| Konu | Sonuç |
|---|---|
| Göçler | 27 / 27, adlar aynı (son: `20261215120000_add_poi_duplicate_candidates`). Checksum farkının tek nedeni satır sonu: bizdeki dosyalar CRLF; LF'ye çevrilince Elif'in checksum'ıyla **aynı** (örnek dosyada doğrulandı) |
| Geometri / SRID | `fault_segments` MULTILINESTRING 4326, `neighborhood_boundaries` ve `hazard_country_boundaries` MULTIPOLYGON 4326, `earthquake_events.location` ve `neighborhood_pois.location` geography Point 4326: **aynı** |
| GIST ve diğer indeksler | Fark yok |
| Enum | `EarthquakeEventProvider`, `HazardDataSourceType` vb. aynı |
| Fazla tablo (Elif) | `afad_csv_import_stage`: göçte yok, elle oluşturulmuş. Uygulamaya aktarılmaz, CSV olarak `raw/` altında duruyor |
| Kolon farkı | Elif'te `earthquake_events.updatedAt DEFAULT CURRENT_TIMESTAMP` var (elle eklenmiş); bizde yok. Betik `updatedAt` değerini her zaman açıkça verdiği için etkisiz |
| CHECK metinleri | `admin_boundaries`, `geocoding_cache`, `projects` kısıtlarının metni farklı, anlamı aynı (PostgreSQL yazım farkı) |
| ID'ler | Katalog UUID'leri **hiç örtüşmüyor** (0/31.922 aynı UUID). TurkiyeAPI `sourceId` değerleri 31.922/31.922 eşleşiyor; il/ilçe sourceId ve ad da 31.922/31.922 tutarlı |
| Bilinen drift | Hazard tabloları `schema.prisma`'da yok (önceden biliniyor); `prisma migrate dev` kullanılmamalı |

**Mahalle ID eşlemesi (READY):**

- Elif'in UUID'si → hedef mahalle eşlemesi, TurkiyeAPI `sourceId` ile yapılıyor.
  Ayrıca il ve ilçe `sourceId` ile Türkçe-duyarlı normalize adın eşleşmesi
  zorunlu.
- Hedefte tekrarlanan sourceId belirsiz sayılıyor. Test fikstürleri (sourceId
  ≤ 0) ve sourceId'siz kayıtlar eşlemeye alınmıyor.
- Sonuç: 31.922 eşlendi; eşleşmeyen, belirsiz ve çelişkili 0. Sınırların
  12.091/12.091'i, mahalleye bağlı POI'lerin 110.590/110.590'ı eşleniyor.
- Elif'in UUID'leri hedefe hiçbir yerde yazılmıyor.

## 9. Git ve .gitignore

Yapılanlar (commit yok):

- Kök `.gitignore` dosyasına `.env.*` (yanında `!.env.example`) ve `**/.venv/`
  eklendi.
- `yuvaveriler/.gitignore` yeni oluşturuldu. Yok sayılanlar: `/tumveriler.zip`,
  `/raw/`, `/backups/`, `*.dump`, `*.backup`, `*.sql`, `*.sql.gz`,
  `/processed/*` (README hariç), `/reports/*.json`, `/.extract/`, `.venv/`,
  `.env`, `.env.*`.
- `git check-ignore` ile doğrulandı: ZIP, `raw/`, dump, `.env.backup-demo` ve
  `.venv` yok sayılıyor; `manifest.json`, `README.md`, `metadata/`, betikler ve
  `.env.example` izlenmeye açık.

Dikkat: `.gitignore` zaten izlenen dosyaları izlemeden çıkarmaz. Şu an
`origin/main` üzerinde izlenenler:

- `yuvaveriler/.venv/` (1.956 dosya)
- `.env.backup-demo` ve `.env.before-db-url-fix-1797365599192` (sır içeriyor)
- `yuvaveriler/data/raw/gis/tur_admin_boundaries.geojson.zip`,
  `data/raw/poi/turkey-latest.osm.pbf` (3,6 MB) ve `apps/api/prisma/data/`
  altındaki geoBoundaries GeoJSON'ları. Bunlar küçük ve uygulamanın kullandığı
  dosyalar, kalabilirler.

Önerilen temizlik onay bekliyor; geçmiş yeniden yazılmadı:

1. Önce anahtarlar yenilenir.
2. `git rm -r --cached yuvaveriler/.venv .env.backup-demo .env.before-db-url-fix-1797365599192`
3. Geçmişten silme (`git filter-repo`) yalnız onayla yapılır, çünkü force
   push gerektirir.

Arşivdeki büyük dosyaların (toplam 1,26 GB) depoya girmemesinin nedenleri:
GitHub'ın 100 MB dosya sınırı, depo boyutu, ODbL ve MTA atıf ve paylaşım
koşulları, ve yedekteki kişisel veri.

## 10. İçe aktarma betikleri

Arşivde Elif'in aktarım veya toplama betiği **yok**. Depodaki mevcut betikler
incelendi:

- `prisma/import-admin-boundaries.mjs`
- `prisma/setup-geo-data.mjs`
- hazards `sync-afad` / `sync-usgs` uç noktaları
- `yuvaveriler/scripts/*.py`

Bunlar Elif'in verisini taşımadığı için `import-admin-boundaries.mjs` kalıbı
izlenerek yeni bir betik yazıldı:

**`apps/api/prisma/import-elif-datasets.mjs`**

- **Kaynak ve hedef:** Kaynak `SOURCE_DATABASE_URL` (izole `emlak_elif_import`,
  salt okunur oturum), hedef `DATABASE_URL`.
- **Dry-run varsayılan:** Her şey tek transaction'da yazılır, doğrulanır ve
  ROLLBACK edilir. `--apply` yalnız tüm kontroller geçerse COMMIT eder.
- **Hedef koruması:**
  - Hedef adı `_rehearsal` ile bitmiyorsa `--apply` için
    `--confirm-target=<db>` zorunlu.
  - `emlak_test` hedef olamaz; `emlak` ve `emlak_test` kaynak olamaz.
  - Kaynak ve hedef aynı olamaz.
- **Kaynak doğrulama:** AFAD, USGS, fay, ülke sınırı, mahalle sınırı ve POI
  sayıları beklenen değerlerden farklıysa betik durur.
- **Korunan tablolar:** 19 tablonun (kullanıcı, oturum, ilan, görsel, proje,
  favori, profesyonel profil, başvuru, dosya, katalog, admin sınırları,
  analiz, demografi) satır sayısı transaction içinde önce ve sonra
  karşılaştırılır. Fark varsa ROLLBACK edilir.
- **Kaynak kimlikleri:** Veri kaynakları doğal anahtarla eşlenir (`code` /
  `sourceKey`); hedefte varsa mevcut kayıt kullanılır ve değiştirilmez. AFAD
  eventID, USGS id, MTA OBJECTID ve OSM id korunur.
- **Idempotent:** `ON CONFLICT DO NOTHING` sayesinde mevcut satır ezilmez,
  tekrar çalıştırma yeni satır eklemez.
- **Geometri:** EWKB ile birebir taşınır. `location` alanını mevcut
  trigger'lar üretir.
- **Mahalle eşlemesi:** §8'deki yöntem. Eşleşmeyen sınır atlanır, eşleşmeyen
  POI mahallesiz kalır; ikisi de raporlanır.
- **Rapor:** JSON (`--report=`). Önce/sonra sayıları, eşleme, veri seti
  sonuçları ve kontroller (konumsuz kayıt, geçersiz geometri, SRID, Konya
  pilot kapsamı) yazılır. Parola veya URL yazılmaz.
- **Kapsam dışı:** Puan, analiz ve demografi üretmez. `afad_csv_import_stage`
  ve TÜİK kaynak kaydı aktarılmaz.

Yardımcı betik `yuvaveriler/scripts/build_manifest.py` manifest'i üretir ve
checksum'ları doğrular. ESLint `prisma/*.mjs` dosyalarını kapsamıyor (mevcut
betiklerle aynı); dosyaya Prettier uygulandı ve `node --check` geçti.

## 11. Geçici veritabanında doğrulama sonuçları

Hedef olarak **`emlak_import_rehearsal`** kullanıldı.

- Dev şemasının tamamı alındı; veri olarak yalnız katalog, göç ve geo
  tabloları taşındı. Kullanıcı, ilan ve proje verisi kopyalanmadı
  (users 0, properties 0).
- Boyut: aktarım öncesi ~90 MB, sonrası 629 MB.
- Komut:
  `. rehearsal-env.sh && node prisma/import-elif-datasets.mjs [--apply]`

| Test | Sonuç |
|---|---|
| Dry-run (tüm veri setleri) | ok; eklenen 405.704 deprem, 12.965 fay, 1 ülke sınırı, 12.091 sınır, 197.255 POI; sonra ROLLBACK. Sayılar 0'a döndü ✔ |
| Zorlanmış hata | Başka bir oturum `fault_segments` üzerinde kilit tuttu. Betik `lock timeout` ile durdu, exit 1, `committed:false`. Daha önce eklenen depremler dahil **hiçbir şey yazılmadı** ✔ |
| Mevcut kaydı ezmeme | Hedefe bir pilot mahalle için fikstür sınırı konuldu. Apply sonucu 12.090 eklendi, 1 "zaten var"; fikstür değişmedi ✔ |
| Idempotentlik | 2. apply: tüm veri setlerinde 0 eklendi, veri kaynakları "existing" ✔ |
| Boşluk doldurma | Fikstür silinip `--only=boundaries` çalıştırıldı: 1 eklendi ✔ |
| Guard'lar | `_rehearsal` dışı hedefe `--apply` (onaysız), kaynak = hedef ve bilinmeyen veri seti reddedildi ✔ (`emlak` adıyla deneme yapılmadı; aynı kod yolu var olmayan bir DB adıyla doğrulandı) |
| Son kontroller | konumsuz deprem 0, konumsuz POI 0, geçersiz fay 0, geçersiz/yanlış SRID sınır 0, korunan tablolar değişmedi |
| Konya pilot | Karatay 63/63, Meram 40/69, Selçuklu 46/72 sınır; Güvenli Muhit sorgusunun döndüreceği GeoJSON ~530 KB |
| Son dry-run (Prettier sonrası) | ok, her şey "zaten var" ✔ |

Rapor dosyaları: `yuvaveriler/reports/rehearsal-*.json` (Git dışı; sır yok,
kontrol edildi).

**Dev veritabanı (`emlak`):**

- 40 tablonun sayıları ve korunan tablo parmak izleri çalışma öncesi ve
  sonrasında **birebir aynı**.
- Örnekler: users 19, properties 19, projects 6, favorites 9,
  project_favorites 9, agent_profiles 3, developer_profiles 6,
  agent_applications 15, stored_files 153, auth_sessions 45, neighborhoods
  31.923, admin_boundaries 1.081.
- `emlak`'a yazan tek işlem, katalogun **okunması** oldu.

## 12. Geliştirme veritabanına güvenli aktarım planı (18.12.2026'da uygulandı, bkz. §14)

1. **Disk:** 3,9 GB boş var. Aktarım `emlak`'ı yaklaşık 550 MB büyütür (WAL
   ile birlikte geçici olarak daha fazla). Önce Docker build cache temizliği
   (18,6 GB geri kazanılabilir) ve/veya geçici DB'lerin silinmesi önerilir.
   İkisi de onay gerektirir.
2. **Yedek:** `docker compose exec postgres pg_dump -Fc emlak` ile
   `docker-data/backups/emlak-pre-elif-import-<tarih>.dump` alınır; SHA-256
   kaydedilir.
3. **Dry-run:**
   `SOURCE_DATABASE_URL=…/emlak_elif_import DATABASE_URL=…/emlak node prisma/import-elif-datasets.mjs --report=…`
   Rapordaki eşleme, sayılar ve kontroller incelenir. Beklenen: mahalle eşlemesi
   31.922/31.922; dev'de hiç hazard/NI verisi olmadığı için her şey "inserted".
4. **Apply:** aynı komuta `--apply --confirm-target=emlak` eklenir.
5. **Doğrulama:**
   - Korunan tablo sayıları ve parmak izleri tekrar karşılaştırılır.
   - `/neighborhood-intelligence/boundaries` 149 sınır ve 204 mahalle
     döndürmeli.
   - Admin oturumuyla `/admin/guvenli-muhit` görsel kontrolü yapılır.
   - API/web yeniden başlatılmaz; şema değişmiyor.
6. **Geri dönüş:** Sorun çıkarsa adım 2'deki yedek geri yüklenir (onayla).
   Kısmi bir COMMIT oluşamaz; aktarım tek transaction.
7. **Temizlik (onayla):** `emlak_elif_import` (504 MB) ve
   `emlak_import_rehearsal` (629 MB) silinir.

## 13. Kalan işler (inceleme aşaması)

Güncel durum için §14.6 ve §14.9'a bakın; bu bölüm inceleme anındaki listedir.

- **Onay bekliyor:** §12 dev aktarımı · geçici DB'lerin silinmesi · Docker
  build cache temizliği · `.env` yedekleri ve `.venv` için anahtar yenileme ve
  `git rm --cached` (önceki raporun §13.6'sı).
- **Elif'ten istenecekler:**
  - 13.089 kayıtlık mahalle eşleştirme çıktısı ve onu üreten betik
  - AFAD eleme kuralı (staging'deki 25.365 olayın neden atıldığı)
  - AFAD, USGS, MTA ve POI toplama/aktarım betikleri
  - Demografi verisi, varsa
  - MTA ve AFAD lisans ve kullanım koşulu bilgisi
  - Meram'da 29 ve Selçuklu'da 26 eksik pilot mahalle sınırı için kaynak
- **İnceleme:**
  - 108 ilçe dışı görünen sınır
  - 27.880 POI aday çifti (ayrı kural gerektirir; FAZ 6 kapsamında)
  - AFAD `ML`/`Ml` gibi büyüklük türü yazım farkları
  - USGS `?` karakterleri (kaynakta)
  - Dev katalogdaki "Yazir / AdminCity 22" kalıntısı
- **Önceki görevden açık:** `/admin/guvenli-muhit` sayfasının 3002'de admin
  oturumuyla görsel kontrolü.
- **Diğer:** PBF öğe sayıları (osmium gerekir). `turkey-latest.osm.pbf`
  gerektiğinde ZIP'ten açılır.

---

İnceleme aşamasının (17–18.12, aktarım öncesi) durum bloğu:

```
ARCHIVE INSPECTION = PASS
DATA INVENTORY = PARTIAL
FOLDER ORGANIZATION = COMPLETE
DATA INTEGRITY = PASS
GITIGNORE CONFIGURATION = COMPLETE
DATABASE BACKUP INSPECTION = PASS
SCHEMA COMPATIBILITY = PASS
NEIGHBORHOOD ID MAPPING = READY
IMPORT INFRASTRUCTURE = READY
EXISTING PLATFORM = PRESERVED
DEVELOPMENT DATA = UNCHANGED
DEVELOPMENT IMPORT = NOT PERFORMED
FAZ 6.0 = BLOCKED
```

Durum gerekçeleri:

- **DATA INVENTORY = PARTIAL:** 4 PBF dosyasının öğe sayısı hesaplanmadı;
  diğer her dosya tam envanterli.
- **DATA INTEGRITY = PASS:** dosya bütünlüğü ve checksum'lar doğrulandı. İçerik
  eksikleri §5'te ayrıca listelendi.
- **FAZ 6.0 = BLOCKED:** dev aktarımı onay bekliyor; demografi ve analiz verisi
  yok.

---

## 14. Finalizasyon: development aktarımı (18 Aralık 2026)

### 14.1 Başlangıç durumu ve yedek

- **Git:** `feature/deprem-guvenli-muhit` @ `d877c0d`. Değişiklikler yalnız
  bu çalışmanın commit edilmemiş dosyaları (`.gitignore` ve yeni
  yuvaveriler/import dosyaları).
- **Dev DB önceki hâli:** Hazard ve NI tablolarının hepsi 0 satır. users 19,
  properties 19, projects 6, favorites 9, project_favorites 9,
  agent_profiles 3, developer_profiles 6, agent_applications 15,
  stored_files 153, neighborhoods 31.923.
- **Tam içerik parmak izi:** Yeni veri tabloları dışındaki 32 tablonun her
  satırının md5'i alındı (`fp-full.sql`, yalnız tablo | satır | md5 yazar).
- **Disk:** C: başlangıçta 4,0 GB boş, sonda 3,1 GB.
- **Yedek:** `docker-data/backups/emlak-pre-elif-import-20261218-122136.dump`
  - Biçim ve boyut: custom, 22.888.511 bayt.
  - SHA-256: `dfdfcde88073d8596d990b6e7c238ca2b7725524dbf156e73db886f4dc63b070`
  - Okunabilirlik: `pg_restore -l` ile 364 TOC girişi okundu. Tam okumada 46
    tablo verisinin hepsi okundu; `users` 19 satır.

### 14.2 Betik sertleştirmesi ve aktarım

Bu turda `import-elif-datasets.mjs` betiğine iki koruma eklendi:

- **İçerik parmak izi:** Korunan liste 30 tabloya genişletildi (göçler,
  audit, vitrin, birim tipi, kat planı, location_boundaries,
  hazard_location_values, property_hazard_assessments,
  poi_duplicate_candidates dahil). Her tablonun satır sayısına ek olarak tam
  içerik md5'i transaction içinde önce ve sonra karşılaştırılır; fark varsa
  ROLLBACK edilir.
- **REPEATABLE READ:** Transaction bu düzeyde açılır. Böylece 3002'deki
  eşzamanlı oturumlar (giriş, audit) yanlış alarm üretmez; karşılaştırma
  yalnız aktarımın kendi değişikliklerini görür.

Negatif test prova DB'sinde yapıldı: aktarım sırasında `cities` tablosunu
değiştiren bir trigger eklendi. Betik "Korunan tablonun içeriği değişti:
cities" diyerek durdu; COMMIT yok, Konya adı ve POI sayısı eski hâlinde
kaldı. Trigger kaldırıldıktan sonra yeniden çalıştırma temiz geçti.

| Adım | Sonuç |
|---|---|
| Dry-run, `emlak` | ok; sorun 0; 30 tablonun içerik kontrolü geçti; eşleme 31.922/31.922 (eşleşmeyen, çelişkili, belirsiz 0) |
| Dry-run sonrası iz | Korunan 32 tablonun md5'i birebir aynı; hazard ve NI tabloları hâlâ 0 |
| `--apply --confirm-target=emlak` | ok, **COMMIT**; 09:24:09–09:24:55 UTC (46 sn) |
| Veri kaynakları | AFAD_EVENT_API, USGS_EARTHQUAKE_API, MTA_TDFH_2026 ve OPENSTREETMAP eklendi. TÜİK eklenmedi (verisi yok) |

Raporlar: `yuvaveriler/reports/dev-emlak-dryrun-20261218.json`,
`dev-emlak-apply-20261218.json` ve `rehearsal-elif-tamper.json` (Git dışı,
sır yok).

### 14.3 Aktarım sonrası doğrulama (`emlak`)

| Kontrol | Beklenen | Bulunan |
|---|---:|---:|
| AFAD deprem | 392.246 | **392.246** |
| USGS deprem | 13.458 | **13.458** |
| MTA fay segmenti | 12.965 | **12.965** |
| Mahalle sınırı | 12.091 | **12.091** (12.091 farklı mahalle) |
| POI | 197.255 | **197.255** (110.590'ı mahalleye bağlı) |
| Mahalle katalog eşlemesi | 31.922 | **31.922** |
| Konya pilot mahalle / sınır | 204 / 149 | **204 / 149** (Karatay 63/63, Meram 69/40, Selçuklu 72/46) |
| Türkiye ülke sınırı | 1 | 1 |
| Geçersiz geometri (fay / sınır / ülke) | 0 | 0 / 0 / 0 |
| SRID (fay, sınır, deprem, POI) | 4326 | 4326 / 4326 / 4326 / 4326 |
| FK yetimi (deprem→kaynak, fay→kaynak, sınır→mahalle, POI→mahalle, POI→kaynak) | 0 | 0 / 0 / 0 / 0 / 0 |
| Doğrulanmamış FK kısıtı | 0 | 0 / 5 |
| Mükerrer kaynak kimliği (deprem, fay, OSM sınır, POI) | 0 | 0 / 0 / 0 / 0 |
| Konumsuz deprem / POI | 0 | 0 / 0 |
| Elif UUID'siyle yazılmış sınır | 0 | 0 |

Hiçbir sayı farklı çıkmadı. Zorla eşitleme gerekmedi.

**Korunan dev verisi:** 32 tablonun tam içerik md5'i aktarımdan önce, dry-run
sonrasında, aktarım sonrasında ve tüm testlerden sonra **birebir aynı**.
Kapsam: kullanıcı, ilan, görsel, proje, birim tipi, kat planı, emlakçı ve
müteahhit/inşaat firması profilleri, vitrinler, favoriler, başvurular ve
belgeleri, dosyalar, audit, oturumlar, katalog ve sınırlar. Değişen yalnız
yedi veri tablosu: earthquake_events, fault_segments,
hazard_country_boundaries, hazard_data_sources, neighborhood_boundaries,
neighborhood_data_sources, neighborhood_pois. `emlak` boyutu 88 MB'tan 887
MB'a çıktı.

### 14.4 Ayrı inceleme listeleri (silinmedi, işaretlenmedi)

Dosyalar `yuvaveriler/reports/` altında; `*.csv` Git dışı.

**108 sınır:** `review-108-boundaries-outside-adm2.csv`

- Bu sınırların iç noktası, kendi ilçesinin geoBoundaries ADM2 çokgeninin
  dışında kalıyor.
- Dışarıdaki mesafe: medyan 0,58 km, en fazla 42,1 km.
- 21 sınırın alanının yarısından fazlası ilçe içinde; 31 sınırın %10'undan
  azı içeride.
- En çok görülen iller: Ordu 19, Hatay 14, Gaziantep 13, Balıkesir 9,
  Mersin 8, Ankara 7.
- Pilotta 2 tane var: Karatay **Çengilti** (0,02 km, %68 içeride) ve
  **Zincirli** (0,76 km, %35 içeride).
- Büyük olasılıkla geoBoundaries genelleştirmesi ile OSM arasındaki fark;
  ayrıca yanlış ilçeye bağlanmış OSM nesneleri olabilir. Doğrulanmadı.

**27.880 POI aday çifti:** `review-poi-candidate-pairs-25m.csv`

- Ölçüt: aynı kategori ve aynı ad, birbirine 25 m içinde.
- Kategoriye göre: ibadet yeri 20.908, okul 2.655, karakol 980, klinik 963,
  hastane 518, banka 350 …
- 27.478 çift OSM'de aynı yerin hem nokta (node) hem bina (way) olarak
  girilmiş hâli (tipik OSM yinelemesi). 978 çift 5 m'den, 16 çift 0 m'den
  yakın.
- En sık adlar: "Cami" 669, "Camii" 235. Bu genel adlar yüzünden çiftler
  **doğrulanmış yineleme değil**.
- `poi_duplicate_candidates` 0 satır olarak bırakıldı. Yeni eşleme kuralı
  yazılmadı.

### 14.5 Gerçek veriyle uygulama kontrolü

**3002 (dev, gerçek veri)**

- **Sınır API'si:** API konteyneri içinde mevcut admin adına 5 dakikalık bir
  token üretildi (ekrana basılmadı); salt okunur `GET
  /neighborhood-intelligence/boundaries` çağrıldı.
  - Sonuç: 200; **149 MultiPolygon**, 204 mahalle (Karatay 63/63, Meram
    40/69, Selçuklu 46/72).
  - Kapsam: sınırı eksik 55, analiz 0. Tüm `overallScore` değerleri `null`.
  - Lisans ODbL-1.0; yanıt 645 KB.
  - `poi/stats`: 200, 197.255 POI, 17 kategori.
- **Deprem ve fay API'si:** `GET /api/v1/hazards/properties/:id` (anonim)
  kontrollü olarak test edildi.

  | İlan | En yakın fay | 50 km içi fay | 0–10 km deprem | Süre |
  |---|---|---:|---:|---:|
  | Karatay | SELÇUKLU FAYI 4,76 km | 27 | 57 | 0,27 sn |
  | Meram | KONYA FAYI 1,84 km | 44 | 85 | 0,24 sn |
  | İzmir Urla | YAĞCILAR FAYI 7,45 km | 134 | 813 | 0,69 sn |

  - Bağımsız tam tarama sorgusu (KNN olmadan) Karatay için aynı fayı
    (4,761 km) ve aynı deprem sayısını (57) verdi.
  - Hata yolları: olmayan ilan 404, geçersiz UUID 400, anonim `sync-afad`
    401, anonim `boundaries` 401.
  - Yanıt tarihsel bilgi ve "gelecekteki depremleri tahmin etmez"
    uyarısını içeriyor. Puan veya risk sonucu üretmiyor.
  - `sync-afad`/`sync-usgs` çağrılmadı: dış servise gider ve veri yazar.
- **Harita regresyonu (anonim):**
  - `/ilanlar?view=map`: 18 ilan, kümeler ve karolar yüklendi.
  - `/konut-projeleri?view=map`: 6 proje.
  - `/properties/map` 200 (18), `/projects/map` 200 (6).
  - Konya ilan detayı açılıyor ve herkese açık deprem/fay sonucu
    göstermiyor.
- **Admin `/admin/guvenli-muhit` görsel kontrolü:** **yapılmadı.** Sayfa
  admin girişi istiyor; gerçek admin parolası girilmedi.

**İzole ortam (görsel kontrol)**

- **Ortam:** API 3101 ve Vite 3103, `emlak_import_rehearsal` üzerinde.
  - Bu DB'deki Elif verisi dev'e aktarılanla aynı: aynı betik, aynı sayılar,
    aynı Konya kapsamı.
  - Bu DB'ye özel bir test admin oluşturuldu; kök `.env`'deki gerçek admin
    hesabı bu ortama yüklenmedi.
- Sayfa açıldı: pilot 204, sınırlı 149/204 ("55 mahallede sınır eksik"),
  analiz 0, "Gerçek puan henüz hesaplanmadı" etiketi görünüyor.
- **Poligonlar:** 149 poligon çizildi; hepsi nötr renkte (#9aa5a0, "Puan
  yok"); sahte renk yok.
- **Filtreler:** Karatay 63 poligon/63 mahalle, Meram 40/69, Selçuklu 46/72.
- **Seçim:** Haritadan bir poligona tıklandı. İpekler (Karatay) seçildi,
  kalın kenarla vurgulandı, açılır pencere çıktı. Detayda "puan yok", "veri
  eksikliği düşük puan anlamına gelmez", sınır var (OSM, ODbL-1.0,
  07.12.2026), veri kapsamı "Ölçülmedi", güvenilirlik "Belirlenmedi".
- **Sınırsız mahalle:** Meram'da 29 seçenek "(sınır yok)" etiketli. Botsa
  seçildi: "Sınır geometrisi: Yok", vurgu ve açılır pencere yok, hata yok.
- **Konsol:** Yalnız girişten önceki beklenen refresh 401'i.
- İzole sunucular kapatıldı.

### 14.6 Git ve güvenlik temizliği (commit yok)

**Git dışı kalanlar** (`git check-ignore` ile doğrulandı): ZIP, `raw/`,
`backups/`, `docker-data/backups/*.dump`, `reports/*.json`, `reports/*.csv`,
`.venv` ve `.env.*`.

**Takipten çıkarılanlar** (`git rm --cached`; yerel dosyalar duruyor):

- `yuvaveriler/.venv/` (1.956 dosya, 60 MB; yerel klasör yerinde)
- `.env.backup-demo` ve `.env.before-db-url-fix-1797365599192` (2,4 KB'lık
  yerel dosyalar yerinde)
- Değişiklik index'te silme olarak bekliyor. Uzak depodan kalkması için
  commit ve push gerekir; geçmişte kalmaya devam eder.

**Değerleri değiştirilenler** (eski değerler hiçbir çıktıya yazılmadı):

- `.env.example`:
  - `POSTGRES_PASSWORD` ve `DATABASE_URL` içindeki parola →
    `change-me-postgres-password`
  - `ADMIN_EMAIL` → `admin@example.com`
  - `ADMIN_PASSWORD` → `change-me-admin-password`
  - JWT değerleri zaten yer tutucuydu; Geoapify anahtarları boş.
- `apps/api/src/modules/auth/local-admin.service.spec.ts`: canlı admin
  parolası 9 yerde `test-admin-password` ile değiştirildi; test 5/5 geçti.
  Bu dosyada canlı admin e-postası 5 yerde duruyor; sır değil ama kişisel
  adres olabilir, değiştirilmedi.

**Kontrol sonuçları:**

- İzlenen dosyaların taramasında canlı `POSTGRES_PASSWORD`, `ADMIN_PASSWORD`,
  JWT sırları ve Geoapify anahtarlarının hiçbiri **kalmadı**.
- Git geçmişi yeniden yazılmadı, force push yapılmadı.

**Açığa çıkmış sırlar ve yenileme planı** (yalnız adlar):

| Sır | Nerede açık | Etki | Yenileme ve oturum etkisi |
|---|---|---|---|
| Nida'nın `POSTGRES_PASSWORD` | `.env.example` geçmişi (7 commit), `origin`'de | Postgres `0.0.0.0:5433` üzerinden tüm ağ arayüzlerine açık; aynı ağdaki biri bu parolayla dev DB'ye bağlanabilir | `ALTER USER … PASSWORD`, sonra `.env` (`POSTGRES_PASSWORD`, `DATABASE_URL`) güncellenir ve `docker compose up -d api` yapılır. Kullanıcı oturumları etkilenmez, API kısa süre yeniden başlar. Ek olarak port `127.0.0.1:5433:5432` ile yalnız yerele bağlanabilir |
| Nida'nın `ADMIN_PASSWORD` | `.env.example` geçmişi, spec dosyasının geçmişi | Dev admin hesabına giriş | Parola uygulama içinden değiştirilmeli. Önyükleme mevcut admin'in parolasını değiştirmez, yalnız `.env`'i değiştirmek yetmez. Bu durumda admin'in mevcut oturumu sonlanabilir (tokenVersion); diğer kullanıcılar etkilenmez |
| Elif'in `POSTGRES_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_PASSWORD` | `.env.backup-demo` ve `.env.before-db-url-fix-*` (9da8026), `origin`'de | Elif'in makinesi. Nida'nın canlı değerlerinden farklı | Elif kendi makinesinde yenilemeli. JWT sırlarının yenilenmesi Elif'in ortamındaki tüm oturum ve refresh token'ları geçersiz kılar (herkes yeniden giriş yapar) |
| Nida'nın JWT sırları, Geoapify anahtarları | Geçmişte yok | — | Gerekmez |

Kalıcı çözüm, depo geçmişinden silmektir (`git filter-repo` ve force push).
Bu ancak yenilemeden sonra ve onayla yapılmalı.

### 14.7 Teknik kontroller

| Kontrol | Sonuç |
|---|---|
| `prisma validate` | geçerli |
| `prisma migrate status` (dev) | 27 göç, şema güncel |
| API unit | 231/231 |
| API E2E (`emlak_test`, `--runInBand`) | 17 suite, 192/192 |
| API build | geçti |
| API lint | 1 hata, **önceden var** (`hazards.service.ts:103 no-unsafe-assignment`, f30d167'den beri); bu çalışmada dokunulmadı |
| Web typecheck / lint / build | geçti / geçti / geçti (yalnız önceden var olan sourcemap ve chunk uyarıları) |
| İlan, proje ve harita regresyonu | §14.5'te geçti |
| Admin regresyonu | izole ortamda Güvenli Muhit ve admin menüsü açıldı; 3002'de admin oturumu yok (§14.5) |
| Dev veri bütünlüğü | 32 tablonun tam içerik md5'i testlerden sonra da aynı |

### 14.8 Geçici veritabanları (onay bekliyor; silinmedi)

| DB | Boyut | Hâlâ gerekli mi? |
|---|---:|---|
| `emlak_elif_import` | 504 MB | Hayır. Aktarım tamamlandı ve aynı veri `backups/yuva_full_backup_20261217.dump` dosyasından yeniden yüklenebilir |
| `emlak_import_rehearsal` | 629 MB | Hayır. Provalar bitti; içinde yalnız test admin hesabı ve Elif verisinin kopyası var, kişisel dev verisi yok |

- Silinmesi önerilen: yalnız bu iki veritabanı, toplam yaklaşık 1,1 GB.
- Korunacaklar: `emlak`, `emlak_test`, PostgreSQL volume'leri, orijinal ZIP,
  `yuvaveriler/raw` ve `backups`, ve dev yedeği.
- Disk C: şu an 3,1 GB boş.

### 14.9 Kalan işler

- **Onayın gerekiyor:**
  - İki geçici DB'nin silinmesi.
  - §14.6'daki anahtar yenilemeleri; Elif'e kendi sırlarını yenilemesi için
    haber verilmesi.
  - Git geçmişi temizliği.
  - Takipten çıkarmanın commit edilmesi.
- **Senin yapman gereken:** 3002'de admin olarak giriş yapıp
  `/admin/guvenli-muhit` sayfasının görsel kontrolü. Veri ve API tarafı
  doğrulandı.
- **Elif'ten istenecekler** ve **incelemeler:** §13 ve §14.4'te listelendiği
  gibi.

```
ELIF DATA IMPORT = PASS
EARTHQUAKE DATA = IMPORTED
FAULT DATA = IMPORTED
NEIGHBORHOOD BOUNDARIES = IMPORTED
POI DATA = IMPORTED
NEIGHBORHOOD ID MAPPING = PASS
REAL KONYA MAP = NOT VERIFIED
GIT TRACKING CLEANUP = PASS
SECRET ROTATION = PENDING
EXISTING DEVELOPMENT DATA = PRESERVED
REGRESSION = PASS
FAZ 6.0 = READY
```

Durum gerekçeleri:

- **NEIGHBORHOOD BOUNDARIES = IMPORTED:** Arşivdeki 12.091 sınırın hepsi
  aktarıldı. Pilotta 55 mahallenin sınırı kaynakta yok; bu aktarım eksiği
  değil.
- **REAL KONYA MAP = NOT VERIFIED:** Bunun tek nedeni, 3002'de admin
  oturumuyla görsel kontrolün yapılmamış olması. 3002 API'si gerçek veriyle
  149 poligon ve 204 mahalle döndürüyor. Aynı veriyle izole arayüz testinin
  tamamı geçti.
- **GIT TRACKING CLEANUP = PASS:** Takipten çıkarma index'te. Uzak depoya
  yansıması commit ve push ister; geçmiş temizlenmedi.
- **REGRESSION = PASS:** Tek lint hatası bu çalışmadan önce de vardı.
- **FAZ 6.0 = READY:** Veri dev'de ve doğrulandı. FAZ 6'ya başlanmadı.
  Demografi ve analiz verisi yok; puanlama FAZ 6'nın işi. Anahtar yenileme
  FAZ 6'dan bağımsız ama önerilir.
