# YUVA — FAZ 5.0 Analiz Raporu: Harita, Adres ve Konumsal Veri Altyapısı

İnceleme tarihi: 2026-12-10 · Branch: `dev/entegrasyon` · HEAD: `df38f73`
Kapsam: yalnız salt-okunur kod incelemesi, ortam kontrolü, salt-okunur SQL (`SELECT`), salt-okunur Prisma komutları (`migrate status`, `migrate diff`) ve bir adet anonim `GET` isteği. Kaynak kod, şema, migration, veri ve Docker'a dokunulmadı. Bu dosya dışında repository'de değişiklik yapılmadı.

Durum etiketleri: **[DOĞRULANDI]** mevcut ve doğrulandı · **[KISMEN]** kısmen mevcut · **[YOK]** mevcut değil · **[DOĞRULANAMADI]** · **[GELİŞTİRİLMELİ]** geliştirilmesi gerekiyor.

---

## 1. Yönetici özeti

- **Taşınmaz türleri:** `APARTMENT, HOUSE, VILLA, LAND, WORKPLACE` DB, API, editör, filtre ve yayın kurallarında uçtan uca kodlanmış. Başka tür yok. FAZ 5 bu beş türle sınırlı kalmalı.
- **Arsa:** Kod seviyesinde gerçek destek var (özel form davranışı + yayın kuralı istisnası). Ada/parsel alanı **yok**. Dev DB'de görünür arsa ilanı yok (2 arsa kaydı da soft-deleted).
- **Adres modeli:** Property ve Project yalnız `cityId/districtId/neighborhoodId` + serbest metin `address` + `latitude/longitude` taşıyor. Cadde/sokak, bina no, apartman/site adı, blok, posta kodu **yok**. Konum doğrulama durumu, kaynak, sağlayıcı, adres parmak izi **yok**.
- **PostGIS:** `properties.location geography(Point,4326)` + `BEFORE INSERT/UPDATE` trigger + GIST mevcut ve tutarlı (4/4 kayıt senkron). **`projects` tablosunda `location` kolonu, trigger ve GIST yok.** `properties`'te enlem/boylam aralık `CHECK`'i yok (projects'te var).
- **Leaflet:** `leaflet 1.9.4` + `react-leaflet 5.0.0` kurulu; tek kullanım Elif'in **mount edilmemiş** admin deprem bileşeni. Ortak harita bileşeni, ilan/proje detay haritası, konum seçici yok.
- **Geocoding:** Hiçbir geocoding servisi, Geoapify anahtarı veya env değişkeni yok.
- **Kritik güvenlik:** `GET /hazards/properties/:propertyId` kimlik doğrulamasız ve görünürlük filtresiz; silinmiş+pasif bir ilan için anonim istekte **HTTP 200 + kesin koordinat** döndüğü canlı doğrulandı (aynı ilanın public detayı 404). FAZ 5 tüm ilanlara kesin koordinat yazacağı için etkisi büyür. Elif modülünde; düzeltilmedi.
- **Migration riski:** `prisma migrate diff` (salt-okunur) Elif'in 6 hazard tablosunu, 4 enum'u ve 2 GIST index'i **DROP** eden SQL üretiyor. `prisma migrate dev` FAZ 5'te kullanılmamalı; elle yazılmış additive migration şart.
- **Dev verisi:** 144 ilanın **138'i soft-deleted**; görünür 6 ilanın **hiçbirinde koordinat yok**. Katalogda 724 test şehri ve gerçek Konya altında test kaynaklı bir `Selcuklu` ilçesi var (public endpoint'ten görünür).

---

## 2. Git ve çalışma ortamının mevcut durumu

| Konu | Bulgu | Durum |
|---|---|---|
| Branch / HEAD | `dev/entegrasyon` @ `df38f73` (= yerel `origin/dev/entegrasyon` ref'i; fetch yapılmadı) | DOĞRULANDI |
| Çalışma ağacı | 47 giriş: 32 değiştirilmiş + 15 izlenmeyen (FAZ 4B.2–4B.4 tamamı commit edilmemiş; 3 FAZ raporu dahil) | DOĞRULANDI |
| Elif branch'leri (yerel ref) | `origin/dev/elif` HEAD'in gerisinde (0 ileride). `origin/feature/neighborhood-intelligence` HEAD'de olmayan 2 commit içeriyor (`63d82aa`, `1ee7329`) | DOĞRULANDI (yerel ref'lere göre) |
| Docker | `emlak-site-web-1` 3002→3000 healthy · `emlak-site-api-1` 3001 (yalnız iç ağ) healthy · `emlak-site-postgres-1` `postgis/postgis:16-3.5` 5433→5432 healthy | DOĞRULANDI |
| DB ayrımı | `emlak` (dev) ve `emlak_test` (test) aynı container'da; ikisinde de 23 migration uygulanmış | DOĞRULANDI |
| PostgreSQL / PostGIS | PostgreSQL 16.9 · PostGIS 3.5.2 (GEOS 3.9.0, PROJ 7.2.1) · ek: `postgis_topology`, `fuzzystrmatch`, `postgis_tiger_geocoder` (ABD'ye özgü, Türkiye için kullanılamaz) | DOĞRULANDI |
| Migration | 23 klasör, 23 uygulanmış, `prisma migrate status`: "Database schema is up to date" | DOĞRULANDI |
| Şema farkı | Bkz. §8 (hazard tabloları + 2 GIST index Prisma'da yok) | DOĞRULANDI |
| Bağımlılıklar | API: NestJS 11, Prisma 7.10 (`adapter-pg`), `@nestjs/throttler`, `pg`; HTTP istemci kütüphanesi yok (native `fetch`). Web: React 19, Vite 7, TanStack Query 5, `leaflet 1.9.4`, `react-leaflet 5.0.0`, `@types/leaflet`; marker cluster eklentisi yok | DOĞRULANDI |

**FAZ 4B başlangıç değerleriyle karşılaştırma:**

| Ölçüt | FAZ 4B raporu | Bugün | Not |
|---|---|---|---|
| API unit | 101/101 | **101/101** (24 suite) | yeniden çalıştırıldı |
| API lint | 33 hata (Elif) | **33 hata**, tamamı `hazards/*` (22) ve `neighborhood-intelligence/*` (11) | yeniden çalıştırıldı |
| Web typecheck | — | **geçti** (`tsc --noEmit` exit 0) | yeniden çalıştırıldı |
| Migration | 23 | **23** | doğrulandı |
| Docker web | 3002 | **3002** | doğrulandı |
| API E2E 109/109, tarayıcı kabulleri (200/108/131/96/49) | — | **DOĞRULANAMADI** | E2E `emlak_test`'e yazar, kabul testleri sunucu başlatır; analiz aşamasında çalıştırılmadı |

---

## 3. Gerçekten desteklenen taşınmaz türleri

Kaynaklar: `schema.prisma:192-198` (`PropertyType`), DB enum `"PropertyType"`, `create-property.dto.ts`, `property-publication.ts:89-160`, `App.tsx` (`PropertyEditor` ~1089; tür seçimi `options={['APARTMENT','HOUSE','VILLA','LAND','WORKPLACE']}`), public filtre (`App.tsx:257`, `agent-storefront-page.tsx:685`).

| Taşınmaz türü | DB | API | Frontend | Yayınlanabilirlik | Mevcut adres alanları | Dev kayıt (toplam / görünür) |
|---|---|---|---|---|---|---|
| Daire `APARTMENT` | ✔ | ✔ | ✔ | ✔ (oda/salon zorunlu) | il/ilçe/mahalle + `address` + ops. lat/lon | 138 / 4 |
| Müstakil ev `HOUSE` | ✔ | ✔ | ✔ | ✔ | aynı | 2 / 1 |
| Villa `VILLA` | ✔ | ✔ | ✔ | ✔ | aynı | 2 / 1 |
| Arsa `LAND` | ✔ | ✔ | ✔ (özel davranış) | ✔ (oda istisnası) | aynı (ada/parsel yok) | 2 / 0 |
| İşyeri `WORKPLACE` | ✔ | ✔ | ✔ | ✔ (oda alanı zorunlu, 0 girilebilir) | aynı | 0 / 0 |

Başka tür yok. Proje türleri (`ProjectType`: `RESIDENTIAL_PROJECT, RESIDENCE, VILLA_PROJECT, MIXED_USE`) ayrı bir enum'dur, taşınmaz türü değildir. **[DOĞRULANDI]**

Not: İşyeri için oda/salon "zorunlu" kuralı `property-publication.ts` içinde arsa dışındaki tüm türlere uygulanıyor; ürün açısından tuhaf ama FAZ 5 kapsamı dışında.

---

## 4. Arsa ilanı desteğinin kesin durumu

| Soru | Cevap | Kanıt |
|---|---|---|
| `LAND` enum var mı? | Evet | `schema.prisma:196`, DB enum |
| Bireysel kullanıcı oluşturabilir mi? | Evet (kod) | `/user-properties` + `PropertyEditor mode="INDIVIDUAL"`; türe kısıt yok |
| Emlakçı? | Evet (kod) | `/properties` (`Role.AGENT`) + `PropertyEditor` |
| Müteahhit / inşaat firması? | Evet (kod) | `/developer-properties` (`CONTRACTOR`, `CONSTRUCTION_COMPANY`) + `PropertyEditor mode="DEVELOPER"`; `LAND` için kısıt yok |
| Public liste ve detay | Evet (kod) | filtre listelerinde `LAND`, `labels.LAND`; detay türden bağımsız |
| Ada/parsel | **Yok** | şema, DTO ve formda yok; yalnız `ProjectEditor` placeholder metninde geçiyor (`project-editor.tsx:362`) |
| Arsaya özel form/validasyon | Var | Frontend: `land` bayrağı oda/kat/ısıtma/asansörü gizler, oda/salon 0 gönderir (`App.tsx` `propertyPayload`/`draftBody`, ~991-1045); Backend: `property-publication.ts` `landRecord` ve "Rooms are required" istisnası |
| Uçtan uca destek | **Kod seviyesinde MEVCUT**; dev DB'de yayında arsa yok (2 kayıt soft-deleted, oda=0, brüt 90/95 m²); e2e dosyalarında `LAND` geçiyor (`properties.e2e-spec.ts`, `admin-*`, `public-web`) ama bu aşamada e2e çalıştırılmadı | DOĞRULANDI (kod) / DOĞRULANAMADI (bugün uçtan uca) |

Sonuç: Arsa yalnız enum değil, gerçek bir özellik. Yeni arsa modülü gerekmiyor. Ada/parsel eklenmesi bir **ürün kararıdır** (§22).

---

## 5. Property ve Project adres modelleri

### 5.1 Fiziksel kolonlar (DB `information_schema`)

`properties`: `cityId, districtId, neighborhoodId (uuid, NULL)`, `address text NULL`, `latitude/longitude numeric(9,6) NULL`, `location geography NULL`, `inSite bool NOT NULL`. Yayın dışı durumlarda il/ilçe/mahalle/adres `properties_published_fields_present` CHECK'i ile zorunlu (koordinat zorunlu değil).

`projects`: `cityId, districtId, neighborhoodId (uuid, NULL)`, `address text NULL`, `latitude/longitude numeric(9,6) NULL`, **`location` yok**. `projects_published_fields_present` (koordinat yok) ve `projects_coordinates_check` (çift + aralık) var.

### 5.2 Karşılaştırmalı tablo

| Alan | Property | Project | Veri tipi | Nullable | Mevcut validasyon | FAZ 5 ihtiyacı |
|---|---|---|---|---|---|---|
| Şehir | `cityId` | `cityId` | uuid FK→cities | evet (yayında DB zorunlu) | `assertLocation` (`properties.service.ts:2652`, `projects.service.ts:2165`) | korunur |
| İlçe | `districtId` | `districtId` | uuid FK | evet | aynı | korunur |
| Mahalle | `neighborhoodId` | `neighborhoodId` | uuid FK | evet | mahalle→ilçe→il zinciri kontrol ediliyor | korunur |
| Açık adres | `address` | `address` | text | evet | 5–300 karakter (`property-publication.ts`, editörler) | korunur; backend'in ürettiği standart adres olarak yeniden anlamlandırılması önerilir (§15) |
| Cadde/sokak | — | — | — | — | — | **eklenmeli** |
| Bina/dış kapı no | — | — | — | — | — | **eklenmeli** |
| Apartman adı | — | — | — | — | — | **eklenmeli** (ops.) |
| Site adı | — (yalnız `inSite` bool) | — | — | — | — | **eklenmeli** (koşullu: `inSite`) |
| Blok | — | — (`blockCount` sayısal, adres değil) | — | — | — | **eklenmeli** (ops.) |
| Posta kodu | — | — | — | — | — | **eklenmeli** (ops., §6'daki veri kaynağı) |
| Ada/parsel | — | — | — | — | — | karar bekliyor |
| Latitude/longitude | var | var | numeric(9,6) (~0,11 m) | evet | Property: yalnız tek tek aralık (`property-rules.ts:89-95`), **çift kontrolü yok**, DB CHECK yok. Project: servis çift kontrolü (`projects.service.ts:2124`) + DB CHECK | yeterli hassasiyet; Property'ye çift + aralık CHECK eklenmeli |
| PostGIS nokta | `location geography(Point,4326)` + trigger + GIST | **yok** | — | — | trigger | Project'e eklenmeli |
| Konum durumu/kaynak/sağlayıcı/güven/tarih/parmak izi | — | — | — | — | — | **eklenmeli** (§16) |

### 5.3 Proje ↔ ilan konum ilişkisi

- Bağ: `properties.projectId` + kompozit FK (`projectId, developerProfileId`) (`schema.prisma:285`). Yalnız `DEVELOPER` ilanlarında. **[DOĞRULANDI]**
- Proje konumu ilanlara **aktarılmıyor**; servislerde proje adresi/koordinatı okunup ilana yazan kod yok (`properties.service.ts` içinde `project.latitude`/`project.cityId` kullanımı yok). **[DOĞRULANDI – kod]**
- Proje konumu değişince bağlı ilanlara etkisi **yok**. Dev DB'de projeye bağlı ilan sayısı 0.
- Öneri: Otomatik kopyalama yapılmasın; projeye bağlı ilan formunda "proje konumunu kullan" ön doldurması ve ilanın kendi doğrulama akışından geçmesi (ürün kararı, §22).

---

## 6. Şehir, ilçe ve mahalle katalogları

| Konu | Bulgu | Durum |
|---|---|---|
| Kaynak | `apps/api/prisma/import-turkey-locations.mjs` — "TurkiyeAPI 2025 static datasets"; veri `prisma/data/turkey/{provinces,districts,neighborhoods}.json` (81 / 973 / 32.254 kayıt) | DOĞRULANDI |
| İlişki | `cities` → `districts(@@unique cityId,name)` → `neighborhoods(@@unique districtId,name)`; UUID ID, isim string | DOĞRULANDI |
| DB sayıları | cities 805 (**81 gerçek** `code` 01–81, **724 test** `code NULL`: `AdminCity …`, `Race N-18` vb.), districts 1.735 (974 gerçek şehir altında), neighborhoods 32.721 (31.923 gerçek şehir altında) | DOĞRULANDI |
| Gerçek kapsama | Kaynaktaki 32.254 mahalle satırı (ilçe+isim) tekilleştirmesiyle 31.922'ye iner; DB'de 31.923 → **1 fazla kayıt** | DOĞRULANDI |
| Katalog kirliliği | Konya altında `Selçuklu` (72 mahalle) **ve** `Selcuklu` (1 mahalle) birlikte var. `LocationsService.districts()` şehir dışı filtre uygulamıyor (`locations.service.ts:23-36`), dolayısıyla test kaynaklı `Selcuklu` public ilçe listesinde görünür. Kaynağı isimden test verisi olduğu anlaşılıyor; nasıl oluştuğu doğrulanmadı | DOĞRULANDI (veri) |
| Şehir filtresi | `cities()` yalnız 01–81 plaka kodlu şehirleri döner (`locations.service.ts:4-17`) → test şehirleri gizli | DOĞRULANDI |
| Köy / kırsal | Kaynak veride ilçe istatistiklerine göre **18.183 köy** var, ancak `neighborhoods.json` yalnız mahalleleri içeriyor; köyler katalogda **yok** | DOĞRULANDI |
| Posta kodu | Kaynak veride her mahallede `postalCode` (+ `postalCodeStatus: official/estimated/derived`) **var** ama import edilmiyor; DB'de posta kodu kolonu yok | DOĞRULANDI |
| Aynı isimli mahalleler | Ör. "Cumhuriyet" 346, "Yeni" 343, "Fatih" 219 kayıt; ayrım yalnız `districtId` ile | DOĞRULANDI |
| Türkçe normalizasyon | DB'de isim normalizasyonu/slug kolonu yok; kaynak veride `slug` var ama import edilmiyor. `auth/normalize.ts` yalnız e-posta/kimlik içindir | DOĞRULANDI |
| Alt seçim davranışı | `PropertyEditor` şehir değişince ilçe+mahalleyi, ilçe değişince mahalleyi sıfırlıyor (`App.tsx:1602-1604`); `ProjectEditor` benzer | DOĞRULANDI (kod) |
| Endpoint'ler | `GET /locations/cities`, `GET /locations/cities/:cityId/districts`, `GET /locations/districts/:districtId/neighborhoods` (public, yetkisiz) | DOĞRULANDI |
| Backend tutarlılık | Kayıt/yayında `assertLocation` mahalle→ilçe→şehir zincirini doğruluyor; dev'de 0 uyumsuz kayıt | DOĞRULANDI |
| Elif mahalle sınırları | `neighborhood_boundaries.neighborhoodId @unique` FK ile katalogumuza bağlı (`schema.prisma:720-734`); `osmFeatureId` saklıyor. **Dev DB'de 0 satır**; repo'da import script'i yok | DOĞRULANDI |

### Geoapify sonucu ↔ katalog eşleştirmesi (değerlendirme)

- Geoapify `state/county/city/suburb/district` alanlarının Türkiye'de il/ilçe/mahalleye karşılığı **tutarlı değildir** (büyükşehirlerde il çoğunlukla `city`, ilçe `county`/`city`, mahalle `suburb`/`district`/`quarter` olabilir). Bu FAZ 5.1'de gerçek yanıtlarla ölçülmelidir — **[DOĞRULANAMADI]**.
- **İsim eşleştirme** (Türkçe-duyarsız: `İ/ı/ş/ğ/ü/ö/ç` katlama, "Mahallesi/Mah." eki kırpma) uygulanabilir; risk: aynı isimli mahalleler, `Selçuklu/Selcuklu` gibi kirli kayıtlar, OSM'deki eski/yeni mahalle adları.
- **ID eşleştirme** güvenlidir: kullanıcı katalogdan ID seçer; geocoder yalnız *kontrol* sinyali olur. Önerilen yaklaşım: **katalog ID'si kaynak doğrudur; Geoapify'nin döndürdüğü isimler yalnız uyarı/uyumsuzluk tespiti için kullanılır, otomatik ID değiştirmez.**
- Mahalle sınırları yüklendiğinde `ST_Covers(boundary, point)` ile poligon kontrolü mümkün olur; bugün sınır verisi boş olduğu için bu kontrol **yapılamaz**.

---

## 7. PostGIS altyapısı

### 7.1 Yapılandırma (salt-okunur sorgular: `geometry_columns`, `geography_columns`, `pg_indexes`, `information_schema.triggers`, `pg_constraint`)

| Tablo.kolon | Tip | SRID | GIST | Sahibi |
|---|---|---|---|---|
| `properties.location` | geography(Point) | 4326 | `properties_location_gist` | ana uygulama |
| `earthquake_events.location` | geography(Point) | 4326 | `earthquake_events_location_gist` | Elif |
| `hazard_location_values.location` | geography(Point) | 4326 | `hazard_location_values_location_gist` | Elif |
| `neighborhood_pois.location` | geography(Point) | 4326 | `neighborhood_pois_location_gist` | Elif |
| `fault_segments.geometry` | geometry(MultiLineString) | 4326 | `fault_segments_geometry_gist` | Elif |
| `hazard_country_boundaries.geometry` | geometry(MultiPolygon) | 4326 | `hazard_country_boundaries_geometry_idx` | Elif |
| `neighborhood_boundaries.geometry` | geometry(MultiPolygon) | 4326 | `neighborhood_boundaries_geometry_idx` | Elif |

Noktalar tutarlı olarak `geography(Point,4326)`, çokgen/çizgiler `geometry(...,4326)`. **[DOĞRULANDI]**

### 7.2 Property

- Kolonlar: `latitude/longitude numeric(9,6)`; `location geography(Point,4326)`, Prisma'da `Unsupported(...)` olarak temsil ediliyor (`schema.prisma:273`) ve `@@index([location], type: Gist)` (`:305`).
- Kökeni: `20261021200000_add_storage_locations_and_audit/migration.sql:163,184,197,209`; NULL'a izin ve NULL davranışı `20261105120000_optional_property_coordinates`.
- Trigger: `properties_sync_location BEFORE INSERT OR UPDATE OF latitude, longitude, location`. Fonksiyon: lat **veya** lon NULL ise `location := NULL`; aksi halde `ST_SetSRID(ST_MakePoint(lon, lat), 4326)::geography`. **Sıralama doğru (X=boylam, Y=enlem).**
- Kolon varsayılanı `(0,0)` (`ST_MakePoint(0,0)`), ancak trigger her INSERT'te üzerine yazar. Trigger kaldırılırsa yeni kayıtlar sessizce (0,0) alır — **potansiyel risk**.
- Tutarlılık: 4 koordinatlı kayıtta `ST_X/ST_Y` ile lat/lon farkı 0; `(lat IS NULL) <> (location IS NULL)` 0 kayıt. **[DOĞRULANDI]**
- DB aralık CHECK'i **yok**; aralık yalnız servis `parseLatitude/parseLongitude` (`property-rules.ts:89-95`). Lat/lon çifti zorunluluğu **yok**: yalnız biri gönderilirse kayıt oluşur, `location` NULL kalır (koddan çıkarım; veri yazılmadığı için uçtan uca doğrulanmadı).

### 7.3 Project

- `latitude/longitude numeric(9,6)` + `projects_coordinates_check` (çift + aralık) + servis `assertCoordinatePair` (`projects.service.ts:2124-2140`).
- **`location` kolonu, trigger, GIST yok** → konumsal sorgu yapılamaz. **[DOĞRULANDI]**

| Özellik | Property | Project |
|---|---|---|
| lat/lon numeric(9,6) | ✔ | ✔ |
| DB aralık CHECK | ✘ | ✔ |
| Çift zorunluluğu | ✘ | ✔ (DB + servis) |
| geography Point + trigger | ✔ | ✘ |
| GIST | ✔ | ✘ |
| Yayında koordinat zorunlu | ✘ | ✘ |

### 7.4 Kod tabanındaki konumsal sorgular

Ana uygulama modüllerinde (properties, projects, locations, agents, developers) **hiç PostGIS sorgusu yok**. Tüm kullanımlar Elif'in modüllerinde:

| Fonksiyon | Dosya / fonksiyon | Amaç | Tekrar kullanılabilirlik |
|---|---|---|---|
| `ST_SetSRID(ST_MakePoint(lon,lat),4326)::geography` | `hazards.service.ts` `getPropertyHazards` (46-58, 80-92, 130-145, 163-166, 215-218, 248-251, 304-307) | ilan noktası oluşturma | Desen doğru ve tekrar kullanılabilir; ancak `properties.location` zaten var, yeniden üretmek yerine kolon kullanılmalı |
| `ST_Distance(geography)` /1000 | aynı (46, 78, 130, 173) | km mesafe | doğru birim (metre→km) |
| `ST_DWithin(geography, …, 50000)` | aynı (87, 139, 177, 229, 262, 317) | 50 km yarıçap | doğru birim (metre) |
| `geometry::geography <->` | aynı (55) | en yakın fay | cast nedeniyle GIST kullanamaz → performans notu |
| `ST_Transform(…, 32636)` + `ST_ClusterDBSCAN(eps 3000)` | aynı (258-287, 313-321) | metre cinsinden kümeleme | UTM 36N; Türkiye 35–38. dilimlere yayılır, doğu/batıda hafif bozulma (bilgi notu) |
| `ST_Length`, `ST_AsGeoJSON`, `ST_Centroid`, `ST_MaxDistance` | aynı (76-77, 283-287) | fay uzunluğu, GeoJSON, küme | — |
| `ST_Covers(geometry, point)` | `usgs.service.ts:310-312` | deprem noktası Türkiye sınırında mı | **FAZ 5 için doğrudan örnek**: Türkiye sınır kontrolü desenini bizim servisimiz bağımsız olarak kullanabilir |
| `ST_Intersects`, `ST_Contains`, `ST_MakeEnvelope` | — | — | **kullanılmıyor** (bbox araması yok) |

Koordinat sırası, SRID ve metre/derece kullanımında hata **tespit edilmedi**.

---

## 8. Prisma ve migration riskleri

`npx prisma migrate diff --from-config-datasource --to-schema apps/api/prisma/schema.prisma --script` (salt-okunur, dev DB) çıktısı — yani **şemayı DB'ye uyarlamak için Prisma'nın üreteceği SQL**:

- `DROP TABLE` × 6: `earthquake_events`, `fault_segments`, `hazard_country_boundaries`, `hazard_data_sources`, `hazard_location_values`, `property_hazard_assessments` (+ ilgili 4 FK).
- `DROP TYPE` × 4: `AssessmentStatus`, `EarthquakeEventProvider`, `HazardDataSourceType`, `HazardParameter`.
- `DROP INDEX` × 2: `neighborhood_boundaries_geometry_idx`, `neighborhood_pois_location_gist`.
- `ALTER … neighborhood_boundaries.id DROP DEFAULT` ve bir index rename.

Ek gözlemler:
- `neighborhood_boundaries` tablosu `AddGeometryColumn` ile oluşturulmuş (`20261207120000…:21`).
- Prisma'da temsil edilmeyen SQL nesneleri: trigger'lar (`properties_sync_location`, `earthquake_events_…`, `hazard_location_values_…`, `neighborhood_pois_sync_location`, `audit_logs_immutable`), tüm CHECK constraint'ler, `project_images` kısmi unique index. Prisma bunları drop etmiyor (diff'te yok) ama yeniden de oluşturmaz.
- `prisma migrate status` temiz → migration geçmişi ile DB uyumlu; risk yalnız **yeni migration üretimi** sırasında.
- Elif'in çalışan dalında (`origin/feature/neighborhood-intelligence`) `schema.prisma` değişikliği var (yerel ref'e göre +103 satır); ileride merge'de şema çakışması olası. **[DOĞRULANAMADI – fetch yapılmadı]**

**Güvenli additive migration önerisi (FAZ 5.2):**
1. `prisma migrate dev` ve `db push` **kullanılmaz**.
2. Migration SQL'i elle yazılır (`migrations/<ts>_faz5_…/migration.sql`), yalnız `ALTER TABLE … ADD COLUMN`, `CREATE INDEX`, `CREATE OR REPLACE FUNCTION`, `CREATE TRIGGER`, `ADD CONSTRAINT … NOT VALID` + ayrı `VALIDATE`.
3. `schema.prisma`'ya yalnız yeni alanlar eklenir; ardından `migrate diff` ile **yalnız beklenen** farkın kaldığı (yukarıdaki Elif drop'ları hariç hiçbir yeni drop olmadığı) kontrol edilir.
4. Önce `emlak_test`, sonra yedek alınmış dev `emlak` üzerinde `prisma migrate deploy`.
5. Elif'in tablolarına ait şema temsil sorunu **onun kapsamında** çözülmeli (ayrı not, §9.4).

---

## 9. Elif'in mevcut konumsal geliştirmeleri (bilgi bölümü)

> Bu bölüm inceleme tarihindeki durumu yansıtır. Modüller geliştirme aşamasındadır; nihai mimari olarak varsayılmamıştır. Hiçbir dosyaya müdahale edilmemiştir. FAZ 5 bu modüllere bağımlı **olmayacaktır**.

### 9.1 Deprem / hazards

- Kaynaklar: AFAD (`afad.service.ts`, `servisnet.afad.gov.tr`, 20 sn timeout) ve USGS (`usgs.service.ts`, FDSN GeoJSON, bbox 34–43 / 25–46, Türkiye poligonuyla `ST_Covers` filtresi, 60 sn timeout).
- Tablolar: `hazard_data_sources`, `earthquake_events` (lat/lon + geography + trigger + CHECK), `fault_segments` (MultiLineString), `hazard_location_values`, `hazard_country_boundaries`, `property_hazard_assessments` (FK→properties). **Dev DB'de tamamı 0 satır.** Fay/sınır verisi için repo'da import script'i bulunamadı.
- Analiz: `GET /hazards/properties/:propertyId` her çağrıda canlı hesaplar (en yakın fay, 50 km içindeki faylar/depremler, mesafe bantları, yıllık istatistik, DBSCAN kümeleri). Koordinat yoksa `INSUFFICIENT_DATA`.
- Cache: `property_hazard_assessments` tablosu var ama **hiçbir kod yazmıyor/okumuyor** → bugün geçersizleştirilecek cache yok.
- Konum değişikliği: hesap canlı olduğu için otomatik olarak yeni koordinatı kullanır.
- Admin sync: `POST /hazards/admin/sync-afad|sync-usgs` (ADMIN).
- Repo'da izlenen yedek dosyalar: `hazards.service.ts.bak`, `.before-*` (7), `usgs.service.ts.bak`, `.before-turkey-filter.bak` (bilgi notu).

**Güvenlik bulgusu (KRİTİK bağımlılık riski) — canlı doğrulandı:**
- `hazards.controller.ts:27-31`: guard yok. `hazards.service.ts:9-19`: `properties` tablosundan `deletedAt/status/moderationStatus/sahip durumu` filtresi olmadan okuyor; yanıt `property.latitude/longitude` içeriyor (`:365-369`).
- Salt-okunur test: soft-deleted + `INACTIVE` bir dev ilanı için **anonim** `GET /api/v1/hazards/properties/:id` → **HTTP 200**, `status: PARTIAL_DATA`, koordinat dolu. Aynı ilanın `GET /api/v1/properties/:id` → **404**.
- FAZ 5 etkisi: Doğrulanmış kesin koordinat taslak, pasif, engellenmiş, silinmiş ve askıdaki profesyonellerin ilanlarına da yazılacağı için bu endpoint **ilan ID'sini bilen herkese kesin adres konumunu** sızdırır. FAZ 5 harita sistemi bu endpoint'e **bağlanmayacak**; düzeltme Elif'in kapsamında ve kullanıcı kararıyla planlanmalı (§22).

### 9.2 POI ve Neighborhood Intelligence

- Controller tamamen `ADMIN` korumalı (`neighborhood-intelligence.controller.ts:10-12`); uçlar: genel bakış, POI kategorileri, POI istatistiği, demografi kategorileri, analiz durumu.
- `PoiService`: 17 OSM kategorisi sabiti; `stats()` sayım. **Yakın POI / yarıçap sorgusu yok.**
- `AnalysisService.status()` sabit "INITIALIZED, dataAvailable:false". `DemographicsService` yalnız kategori listesi.
- Tablolar: `neighborhood_data_sources`, `neighborhood_pois` (lat/lon(10,7) + geography + trigger + GIST), `neighborhood_demographics`, `neighborhood_analyses`, `neighborhood_boundaries` — **hepsi 0 satır**.
- Mahalle eşleştirmesi (nokta→mahalle) **kodda yok**.

### 9.3 Hazır ve eksik bileşenler

| Bileşen | Mevcut durum | Tamamlanma | FAZ 5'te kullanılabilir mi? | Eksikler | İlgili dosyalar |
|---|---|---|---|---|---|
| Property PostGIS noktası | trigger + GIST çalışıyor | Yüksek | **Evet** (doğrudan) | DB CHECK, çift zorunluluğu | `migrations/20261021200000…`, `20261105120000…` |
| Project PostGIS noktası | yok | — | — | kolon+trigger+GIST | — |
| Lokasyon kataloğu + API | çalışıyor | Yüksek | **Evet** | köy yok, posta kodu yok, kirli test kaydı | `modules/locations/*`, `prisma/import-turkey-locations.mjs` |
| Türkiye sınır geometrisi | tablo var, **dev'de boş**; GeoJSON dosyası repo'da | Orta | Dolaylı (desen) | dev'de veri yok; Elif'in tablosu | `hazard_country_boundaries`, `prisma/data/turkey/turkey-boundary.geojson` |
| Deprem/fay analizi | backend var, veri boş, UI mount edilmemiş | Orta | Hayır (bu fazda) | yetki açığı, veri, UI | `modules/hazards/*`, `admin-earthquake-analysis.tsx` |
| Mahalle sınırları | tablo var, boş | Düşük | Hayır | veri + import + sorgu | `20261207120000…` |
| POI | tablo + kategori sabitleri, boş | Düşük | Hayır | veri + yakınlık sorgusu + API | `neighborhood-intelligence/poi/*` |
| Demografi / analiz | yer tutucu | Çok düşük | Hayır | tamamı | `neighborhood-intelligence/*` |
| Leaflet harita (admin deprem) | bileşen var, **route'a bağlı değil** (`App.tsx:1768`) | Orta | Desen olarak | ortak bileşen, marker, tile anahtarı | `components/admin/admin-earthquake-analysis.tsx` |

### 9.4 FAZ 5'i doğrudan etkileyen Elif bağımlılıkları (yalnız rapor)
1. Hazards endpoint'inin yetki/görünürlük açığı (yukarıda).
2. Hazard tablolarının `schema.prisma`'da olmaması → bizim migration'larımızda drop riski (§8).
3. `neighborhood_pois_location_gist` ve `neighborhood_boundaries_geometry_idx` Prisma'da yok → aynı risk.

---

## 10. Mevcut Leaflet ve harita altyapısı

| Konu | Bulgu |
|---|---|
| Leaflet / React Leaflet | `leaflet 1.9.4`, `react-leaflet 5.0.0`, `@types/leaflet` (`apps/web/package.json`) — **[DOĞRULANDI]** |
| Kullanım | Yalnız `admin-earthquake-analysis.tsx` (MapContainer, TileLayer, GeoJSON, Circle, CircleMarker, Popup); `leaflet/dist/leaflet.css` bileşen içinde import |
| Mount durumu | **Hiçbir route'ta kullanılmıyor** (`App.tsx:1768`: "do not mount AdminEarthquakeSync or AdminEarthquakeAnalysis here") |
| Tile sağlayıcı | `https://{s}.tile.openstreetmap.org/…` (OSM public tile; üretim kullanımı için OSM tile politikası uygun değil) + OSM atfı |
| Ortak harita bileşeni | **Yok** |
| Marker (ikonlu) | Yok (yalnız `CircleMarker`); Leaflet varsayılan ikon yolu Vite'ta ayrıca ayarlanmalı |
| Sürükleme / tıkla-seç | **Yok** |
| GeoJSON | Var (yalnız fay çizgileri) |
| Mahalle sınırı katmanı | Yok |
| Clustering | Yok (eklenti yok) |
| Zoom/merkez yönetimi | `key` ile yeniden mount; ortak yönetim yok |
| Lazy-loading | Admin bileşeni lazy değil ve mount edilmediği için bundle'a girmiyor olabilir — **[DOĞRULANAMADI]**, build analizi yapılmadı |
| API anahtarı / env | Harita için env yok; web yalnız `VITE_DATA_MODE`, `VITE_API_BASE_URL` kullanıyor |

| İstenen bileşen | Durum |
|---|---|
| İlan detay haritası | **YOK** — detay yalnız "Konum koordinatları: lat, lon" metni (`App.tsx:486`) |
| Konut projesi detay haritası | **YOK** — yalnız mahalle/ilçe/şehir metni (`project-detail-page.tsx:184-186`) |
| İlan oluşturma konum seçimi | **YOK** — koordinat alanı bile yok |
| Proje oluşturma konum seçimi | **YOK** — elle enlem/boylam metin kutuları (`project-editor.tsx:363-364`) |
| Haritadan ilan arama | **YOK** |
| Deprem analiz haritası | KISMEN (admin, mount edilmemiş) |
| Mahalle analiz haritası | **YOK** |

Tekrar kullanılabilir: `react-leaflet` bağımlılığı, OSM atıf deseni, `admin-earthquake-analysis.tsx`'teki MapContainer/Circle kullanımı (yalnız örnek olarak; dosyaya dokunulmayacak).

---

## 11. İlan/proje oluşturma ve düzenleme akışları

### 11.1 PropertyEditor (`apps/web/src/App.tsx`, `function PropertyEditor` ~1089) — akış 1–4 ve 7

Tek bileşen üç modu karşılıyor: `AGENT` (`/panel/ilanlar/yeni|:id/duzenle`), `INDIVIDUAL` (`/hesabim/ilanlar/...`), `DEVELOPER` (`/proje-paneli/ilanlar/...`, müteahhit ve inşaat firması aynı). API: `/properties`, `/user-properties`, `/developer-properties` (aynı servis, farklı sahiplik).

| Konu | Mevcut davranış |
|---|---|
| Adımlar | 5: İlan Bilgileri · **Konum Bilgileri** · Emlak Özellikleri · Fotoğraflar · Önizleme ve Yayın |
| Konum adımı | Şehir*, İlçe*, Mahalle* (FilterSelect), Açık adres* (textarea 5–300) — `App.tsx:1598-1608` |
| Koordinat | **Formda alan yok.** Form state'inde `latitude/longitude` var; düzenlemede DB'den gelen değer korunup `propertyPayload` ile geri gönderiliyor (`App.tsx:1010-1011`, ~1198) |
| Gönderim zamanı | Yayında `propertyPayload` (koordinat varsa), taslakta `draftBody` (**koordinat gönderilmez**, `App.tsx:1020-1045`) |
| Taslak | `clientRequestId` ile idempotent oluşturma; ilk kayıt/yayın denemesinde ilan oluşturulur, sonra `PATCH` |
| Otomatik taslak | Zamanlayıcı/otomatik kaydetme yok (koddan) |
| Adım geçiş validasyonu | Yalnız yeni ilanda: adım 1 için il/ilçe/mahalle + adres ≥5 (`App.tsx` "button-next-step") |
| Yayın validasyonu | Frontend `assertPropertyFields` + en az 1 foto; backend `publicationProblems` (`property-publication.ts:89-160`) — **koordinat şartı yok** |
| Adres değişikliği | Koordinat/doğrulama durumu üzerinde **hiçbir etki yok** |
| Kaydet ve çık | FAZ 4B.4 unsaved dialog: "Kaydet" başarıda hedefe devam eder |

### 11.2 ProjectEditor (`apps/web/src/components/developer/project-editor.tsx`) — akış 5, 6, 8

| Konu | Mevcut davranış |
|---|---|
| Konum adımı | İl/ilçe/mahalle, Açık adres* (placeholder: "Cadde/sokak, ada/parsel veya bina bilgisi"), **Enlem (isteğe bağlı)**, **Boylam (isteğe bağlı)** — `:354-364` |
| Koordinat | Elle sayısal giriş; regex + aralık (`:285-286`), çift kontrolü (`:195`). FAZ 5 kararı ("kullanıcıdan sayısal enlem/boylam istenmeyecek") ile **çelişiyor** → kaldırılmalı |
| Taslak | `clientRequestId` ile idempotent oluşturma (`:203`), ≥5 karakter adres taslağa gider |
| Yayın | `POST /projects/:id/publish`; backend `assertLocation`; **koordinat şartı yok** |
| Müteahhit vs inşaat firması | Aynı bileşen ve endpoint |

### 11.3 Ortak bileşen değerlendirmesi

İki editörde de konum adımı ayrı ayrı yazılmış ama aynı veri sözleşmesini (`cityId/districtId/neighborhoodId/address/lat/lon`) kullanıyor. Ortak bir `AddressLocationFields` + `LocationConfirmMap` bileşeni **uygundur** ve iki editörün yalnız "Konum" adım içeriğini değiştirerek entegre edilebilir. Entegrasyon noktaları:
- PropertyEditor: `App.tsx:1598-1608` bloğu + `propertyPayload`/`draftBody` + `assertPropertyFields`.
- ProjectEditor: `project-editor.tsx:354-364` + payload (`:113-124`) + `:195` kuralı.
- `PropertyEditor` `App.tsx` içinde (çok büyük dosya); yeni bileşen ayrı dosyada olmalı, `App.tsx`'e yalnız kullanım satırı eklenmeli.

---

## 12. Mevcut API sözleşmeleri

| Method | Endpoint | Yetki | Adres alanları | Koordinat | Validasyon | FAZ 5 ihtiyacı |
|---|---|---|---|---|---|---|
| POST | `/properties` | AGENT | il/ilçe/mahalle, address | ops. `latitude/longitude` string `^-?\d+\.\d{6}$` | DTO regex + aralık; `assertLocation` | yapılandırılmış alanlar; istemci koordinatı yalnız "manuel pin" kaynağıyla |
| PATCH | `/properties/:id` | AGENT (sahip) | aynı | aynı | aynı | adres değişince doğrulama sıfırlama |
| POST | `/properties/:id/publish` | AGENT (sahip) | — | — | `publicationProblems` (koordinat yok) | **CONFIRMED konum şartı** |
| POST/PATCH/publish | `/user-properties[...]` | USER | aynı | aynı | aynı | aynı |
| POST/PATCH/publish | `/developer-properties[...]` | CONTRACTOR, CONSTRUCTION_COMPANY | aynı + `projectId` | aynı | aynı | aynı |
| GET | `/properties` | public (opsiyonel JWT) | `city/district/neighborhood` isim filtresi | yanıtta lat/lon | `publicPropertyWhere` | bbox/yarıçap (FAZ 5.5) |
| GET | `/properties/:id` | public | yanıtta adres | yanıtta lat/lon | `publicPropertyWhere` (`properties.service.ts:903-905`) | harita için yeterli |
| POST/PATCH | `/projects`, `/projects/:id` | CONTRACTOR, CONSTRUCTION_COMPANY | il/ilçe/mahalle, address | ops. lat/lon (null ile silinebilir) | DTO + `assertCoordinatePair` + DB CHECK | aynı dönüşüm |
| POST | `/projects/:id/publish` | developer (sahip) | — | — | koordinat yok | **CONFIRMED konum şartı** |
| GET | `/projects`, `/projects/:id`, `/projects/:id/properties` | public | isim filtresi | yanıtta lat/lon | `publicProjectWhere` | harita/bbox |
| GET | `/agents/:slug/properties`, `/developers/:slug/properties|projects|showcase` | public | — | yanıtta lat/lon | `publicPropertyWhere`/`publicProjectWhere` | — |
| GET | `/favorites`, `/favorites/projects` | JWT | — | yanıtta lat/lon | `property: publicPropertyWhere` | — |
| GET | `/admin/properties[/:id]`, `/admin/projects[/:id]` | ADMIN | — | var | — | admin harita (ops.) |
| GET | `/locations/cities`, `…/districts`, `…/neighborhoods` | public | — | — | UUID | korunur |
| GET | `/hazards/properties/:propertyId` | **yetkisiz** | — | **döner** | **görünürlük yok** | bağlanmayacak (Elif) |
| POST | `/hazards/admin/sync-afad|sync-usgs` | ADMIN | — | — | — | — |
| GET | `/neighborhood-intelligence/*` | ADMIN | — | — | — | — |
| — | geocoding / reverse / autocomplete | **YOK** | — | — | — | **GELİŞTİRİLMELİ** |
| — | harita/bbox/yarıçap arama | **YOK** | — | — | — | **GELİŞTİRİLMELİ** |

Güvenlik soruları:

| Soru | Cevap |
|---|---|
| Sahip dışı kullanıcı koordinat değiştirebilir mi? | Hayır (kod): yazma uçları rol + sahiplik kapsamıyla (`listMine*`/owned scope). Uçtan uca bu aşamada test edilmedi; FAZ 4B e2e'leri sahiplik kontrollerini kapsıyordu |
| Taslak/pasif koordinatlar public API'de? | Properties/projects public uçlarında **hayır** (`publicPropertyWhere`/`publicProjectWhere`). **Hazards ucunda evet** (canlı doğrulandı) |
| Silinmiş/engellenmiş ilan koordinatı? | Aynı: public uçlarda hayır, hazards ucunda evet |
| Askıdaki profesyonelin ilanları? | Public uçlarda gizli (`agentProfile/developerProfile.isActive`), hazards ucunda açık |
| Koordinat DTO/servis seviyesinde kontrol? | Biçim + aralık var; Property'de çift zorunluluğu ve DB CHECK yok; Türkiye sınırı kontrolü yok |
| Kullanıcı koordinatı doğrulamasız kaydediliyor mu? | **Evet** — aralık dışında hiçbir doğrulama (adres uyumu, ülke) yok |
| Görünürlük kuralları konumsal uçlarda ortak kullanılabilir mi? | **Evet** — `publicPropertyWhere` / `publicProjectWhere` Prisma `where` nesneleri; raw SQL konumsal sorgularda eşdeğer SQL predicate'ı yazmak veya önce Prisma ile ID kümesini daraltmak gerekir |

---

## 13. Development ilanlarının adres ve koordinat analizi (salt-okunur)

| Ölçüt | Değer |
|---|---|
| Toplam ilan | **144** (doğrulandı) |
| Silinmemiş | **6** (hepsi `ACTIVE` + `ALLOWED`) · soft-deleted **138** |
| Durum (tümü) | ACTIVE 55 (49 silinmiş) · INACTIVE 53 · SOLD 20 · RENTED 16 · DRAFT 0 |
| Tür | APARTMENT 138 · HOUSE 2 · LAND 2 · VILLA 2 · WORKPLACE 0 |
| Satıcı tipi | AGENT 135 · INDIVIDUAL 9 · DEVELOPER 0 |
| İlan tipi | SALE 140 · RENT 4 |
| Şehir | Konya 139 · Ankara 2 · Batman 1 · Balıkesir 1 · test şehri 1 |
| İlçe | Konya/Selçuklu 138 · Ankara/Çankaya 2 · Konya/Meram 1 · Batman/Gercüş 1 · Balıkesir/İvrindi 1 · test 1 |
| Mahalle dolu / açık adres dolu | 144 / 144 |
| Eksik il-ilçe-mahalle | 0 |
| Lat/lon dolu | **4** (hepsi soft-deleted) · eksik **140** |
| `location` dolu | 4 · lat/lon ↔ Point uyumsuzluğu **0** |
| (0,0) / Türkiye bbox dışı | 0 / 0 |
| Tekrarlanan koordinat | 1 çift (`37.87, 32.49` × 2) |
| Mahalle↔ilçe / ilçe↔şehir uyumsuzluğu | 0 / 0 |
| İdari bölge–koordinat uyumu | **DOĞRULANAMADI** — `neighborhood_boundaries` boş |
| Görünür 6 ilanda koordinat | **0** |
| İlişkili kayıtlar | favorites 6 · property_images 47 · agent_showcase_properties 2 · developer_showcase_properties 0 · stored_files (tüm kategoriler) 1.975 |
| Projeler | 1 (ACTIVE/ALLOWED, il-mahalle-adres dolu, **koordinat yok**, bağlı ilan 0) |
| Kullanıcılar / profiller | users 29 · agent_profiles 7 · developer_profiles 1 (kişisel veri rapora alınmadı) |

**Dummy/gerçek ayrımı:** Şemada "dummy" bayrağı yok. Ayırt edici sinyaller yalnız dolaylı: sahip kullanıcı (e-posta/alan adı deseni), `createdAt` aralığı, test şehri bağlantısı. Notlar (memory): kullanıcı 3002'de elle kayıt oluşturmuş olabilir (ör. 2026-12-10 müteahhit başvurusu/onayı). Bu nedenle **kapsam tek tek ID listesiyle** belirlenmeli.

**FAZ 5.6 önerisi:**
1. `pg_dump` ile dev yedeği.
2. Kapsam = `properties` (ve gerekirse 1 proje) — kullanıcı, profil, başvuru, belge, `stored_files`, Elif tabloları kapsam dışı.
3. Soft-deleted 138 kayıt güncellenmez (public değil); görünür 6 ilan + proje için katalogla uyumlu sentetik adres ve **gerçek geocoder/manuel pin** ile doğrulanmış koordinat yazılır (servis akışından geçirilerek, SQL ile doğrudan değil).
4. Tamamen yeniden oluşturma gerekiyorsa yalnız ID listesiyle seçilen ilanlar; favori/vitrin/görsel bağları önce raporlanır.
5. Test şehri ve `Konya/Selcuklu` kirliliği ayrı karar (katalog değişikliği bu aşamada yasak).

---

## 14. Geoapify entegrasyonu için mevcut mimarinin uygunluğu

| Konu | Mevcut | Öneri |
|---|---|---|
| Modül yapısı | `modules/<alan>/` deseni, `PrismaModule`, `ConfigModule` + `env.validation.ts` | `apps/api/src/modules/geocoding/` |
| Sağlayıcı arayüzü | yok | `providers/geocoding-provider.ts` (interface: `geocode`, `reverse`, `autocomplete`) + DI token |
| Geoapify adaptörü | yok | `providers/geoapify.provider.ts` |
| HTTP istemci | native `fetch` + `AbortSignal.timeout` (Elif deseni) | aynı desen; yeni bağımlılık gerekmez |
| Cache | **yok** (`@nestjs/cache-manager` vb. kurulu değil) | Başlangıçta DB tabanlı küçük cache (`geocoding_cache`: normalize adres hash → yanıt özeti, TTL) veya süreç içi LRU; karar §22 |
| Rate limit | `@nestjs/throttler` yalnız `AuthModule` içinde yapılandırılmış | geocoding controller'a `@Throttle` ile kullanıcı başı limit |
| Env yönetimi | `.env` + `env.validation.ts` (class-validator) | `GEOAPIFY_API_KEY` (zorunlu değil; yoksa servis "devre dışı" döner), `GEOAPIFY_TIMEOUT_MS` |
| Anahtar güvenliği | — | backend anahtarı yalnız API'de; loglarda URL'den `apiKey` maskelenmeli |
| Timeout / retry | Elif: timeout var, retry yok | timeout 5–8 sn; yalnız 5xx/ağ hatasında 1 retry; 429'da retry yok |
| Hata yönetimi | global `all-exceptions.filter.ts` | sağlayıcı hatası → 502/503 + kullanıcıya "konumu haritadan seçin" yolu |
| Kişisel veri / log | `logging.interceptor.ts` mevcut | sorgu metni (adres) loglanmamalı; yalnız hash + sonuç tipi |
| Autocomplete debounce | yok | frontend 300–400 ms debounce + min 3 karakter + `AbortController` |
| Tekrar sorgu azaltma | yok | normalize adres hash ile cache; TanStack Query `staleTime` |
| Kota | yok | günlük sayaç (log/metrik) + eşik uyarısı |
| Tile anahtarı ayrımı | — | `VITE_GEOAPIFY_TILE_KEY` ayrı, alan adı kısıtlı anahtar (build arg; Dockerfile/compose'a eklenmeli). Frontend anahtarı doğası gereği public'tir |
| Atıf | OSM atfı admin bileşeninde | "© OpenStreetMap contributors · Powered by Geoapify" her haritada |
| Kalıcı saklama | lat/lon + trigger | §16 alanları |
| Anahtar mevcut mu? | **Hayır** — `.env` ve kodda `GEOAPIFY` yok | **FAZ 5.1 ön koşulu** |
| Geoapify kullanım şartları | **DOĞRULANAMADI** (sonuç saklama/cache izni, ücretsiz plan kotası) | FAZ 5.1'de resmi şartlardan teyit edilmeli |

Önerilen dosyalar:
```
apps/api/src/modules/geocoding/
  geocoding.module.ts
  geocoding.controller.ts        # POST /geocoding/search, /reverse, GET /autocomplete (JWT + rol)
  geocoding.service.ts           # normalize → cache → provider → sonuç sınıflandırma
  providers/geocoding-provider.ts
  providers/geoapify.provider.ts
  address/address-normalize.ts   # Türkçe katlama, ek kırpma, fingerprint
  address/location-rules.ts      # aralık, Türkiye sınırı, doğrulama durum makinesi
apps/web/src/components/location/
  address-location-fields.tsx    # ortak adres formu
  location-confirm-map.tsx       # lazy, sürüklenebilir marker
  location-view-map.tsx          # public detay (lazy)
apps/web/src/services/geocoding.ts
apps/web/src/hooks/use-geocoding.ts
```

---

## 15. Önerilen zorunlu ve koşullu adres alanları

| Adres alanı | Normal ilan | Konut projesi | Arsa | Mevcut alan kullanılabilir mi? | Öneri |
|---|---|---|---|---|---|
| Şehir | Zorunlu | Zorunlu | Zorunlu | ✔ `cityId` | korunur |
| İlçe | Zorunlu | Zorunlu | Zorunlu | ✔ `districtId` | korunur |
| Mahalle | Zorunlu | Zorunlu | Zorunlu | ✔ `neighborhoodId` | korunur (köy yok — §22) |
| Cadde/sokak/bulvar | Zorunlu | Zorunlu | Opsiyonel | ✘ | yeni `street` |
| Bina/dış kapı no | Zorunlu (APARTMENT/HOUSE/VILLA/WORKPLACE) | Opsiyonel | Yok/ops. | ✘ | yeni `buildingNo` |
| Apartman adı | Opsiyonel | — | — | ✘ | yeni `buildingName` |
| Site adı | Koşullu (`inSite=true` ise önerilir) | Opsiyonel (proje adı zaten var) | — | `inSite` bool var | yeni `siteName` |
| Blok | Opsiyonel | Opsiyonel | — | ✘ (`blockCount` farklı anlam) | yeni `blockName` |
| Posta kodu | Opsiyonel (katalogdan öneri) | Opsiyonel | Opsiyonel | ✘ | yeni `postalCode` |
| Ek adres tarifi | Opsiyonel | Opsiyonel | Opsiyonel (arsa için önemli) | ✘ | yeni `addressNote` (kısa, public'te gösterim kararı §22) |
| Standart açık adres | Backend üretir | Backend üretir | Backend üretir | ✔ `address` | **`address` korunur**, backend yapılandırılmış alanlardan üretir → mevcut CHECK'ler, okuyucular, kartlar bozulmaz |
| Ada/parsel | — | — | karar | ✘ | §22 |
| Daire no | İstenmez | İstenmez | — | — | — |

Tüm yeni kolonlar nullable eklenir (taslak serbest); zorunluluk yalnız yayın kuralında (`publicationProblems` ve proje yayın kuralı) uygulanır. Mevcut `properties_published_fields_present` CHECK'i değiştirilmez.

---

## 16. Koordinat doğrulama ve saklama önerisi

**Önerilen yeni alanlar (Property ve Project'te aynı isimlerle):**

| Alan | Tip | Amaç |
|---|---|---|
| `locationStatus` | enum `LocationStatus { UNVERIFIED, GEOCODED, CONFIRMED }` default `UNVERIFIED` | yayın kapısı |
| `locationSource` | enum `{ GEOCODER, MANUAL_PIN }` NULL | koordinatın kaynağı |
| `geocodeProvider` | text NULL (`'geoapify'`) | sağlayıcıdan bağımsızlık |
| `geocodeMatchLevel` | enum `{ BUILDING, STREET, NEIGHBORHOOD, DISTRICT, OTHER }` NULL | bina seviyesi ayrımı |
| `geocodeConfidence` | numeric(4,3) NULL | sağlayıcı güveni |
| `geocodedAt` | timestamp NULL | — |
| `locationConfirmedAt` | timestamp NULL | kullanıcı onayı |
| `addressFingerprint` | text NULL | normalize adres alanlarının SHA-256'sı; onay anındaki değer |
| Project: `location` | geography(Point,4326) + trigger + GIST | Property ile eşitlik |
| Property: CHECK | `(lat IS NULL) = (lon IS NULL)` ve aralık, `NOT VALID` + `VALIDATE` | veri bütünlüğü |

**Akış:**
1. Kullanıcı yapılandırılmış adresi girer → backend normalize + fingerprint hesaplar → cache/geocoder.
2. Sonuç `BUILDING` değilse "yaklaşık" işaretlenir; kesin kabul edilmez, kullanıcı pini sürükleyip onaylamak zorundadır (`MANUAL_PIN`).
3. Birden fazla sonuç → liste; kullanıcı seçer.
4. Reverse geocoding yalnız **uyarı** üretir (seçilen mahalle/ilçe ile uyumsuzluk), katalog ID'sini değiştirmez.
5. Backend kontrolleri: aralık, Türkiye sınırı (bizim tarafımızda bağımsız kaynakla — örn. repo'daki `turkey-boundary.geojson`'un FAZ 5'e ait ayrı bir tabloya yüklenmesi veya Elif tablosunun salt-okunur kullanımı; karar §22), mahalle sınırı varsa `ST_Covers` uyarısı.
6. Onay isteği `{ latitude, longitude, addressFingerprint }` taşır; backend fingerprint'i mevcut adresle karşılaştırır → eşleşmezse 409 (eski/gecikmiş sonuç reddedilir).
7. Adres alanlarından biri değişen her `PATCH`'te backend `locationStatus=UNVERIFIED`, `locationConfirmedAt=NULL` yapar (koordinat korunabilir ama "doğrulanmamış").
8. Yayın: `locationStatus = CONFIRMED` ve `addressFingerprint = güncel fingerprint` şartı (ilan + proje). Taslakta şart yok.
9. Adres + koordinat + durum aynı transaction'da yazılır; `location` trigger ile eşlenir (Project için yeni trigger).
10. Public detay ve harita uçları aynı `latitude/longitude` (veya `location`) değerini kullanır; ayrı public koordinat yok.
11. Arayüz metni: "Konum doğrulaması resmî tapu/adres doğrulaması değildir."

---

## 17. Mevcut analiz modülleriyle entegrasyon noktaları

| Modül | İlişki | Konum değişince |
|---|---|---|
| İlan listesi / detay | lat/lon zaten yanıtta | harita + bbox (FAZ 5.4/5.5) |
| Proje listesi / detay | lat/lon yanıtta, `location` yok | Project `location` eklenince bbox |
| Emlakçı / müteahhit vitrini | ilan/proje kartları | etkisiz (aynı veri) |
| Favoriler | public filtreli | etkisiz |
| Admin ilan/proje yönetimi + moderasyon | detayda koordinat metni (`admin-property-detail-panel.tsx:219`) | `locationStatus` gösterimi faydalı |
| Deprem tehlike / fay mesafesi | canlı hesap, `properties` lat/lon okuyor | otomatik yeni koordinat; cache yok. İleride `property_hazard_assessments` kullanılırsa `locationConfirmedAt`/fingerprint ile geçersizleştirilmeli |
| POI / mahalle analizi | henüz koordinatla çalışan kod yok | ileride `properties.location` + aynı fingerprint kuralı |
| K-Means (gelecek) | — | yalnız `CONFIRMED` kayıtlar girdi olmalı |

FAZ 5'te bu modüllerle aktif entegrasyon yapılmayacak; ortak sözleşme: **tek doğrulanmış nokta = `properties.location` / `projects.location` (geography, 4326)** + `locationStatus`.

---

## 18. Güvenlik açıkları ve teknik riskler

| # | Seviye | Risk | Kanıt | Çözüm aşaması |
|---|---|---|---|---|
| R1 | **KRİTİK** | Hazards ucu gizli/silinmiş ilan koordinatını anonim sızdırıyor | `hazards.controller.ts:27-31`, `hazards.service.ts:9-19,365-369`; canlı GET 200 vs public 404 | Elif kapsamı; FAZ 5.4 öncesi kullanıcı kararı. FAZ 5 bu uca bağlanmaz |
| R2 | **KRİTİK** | `prisma migrate dev` Elif'in 6 tablosunu, 4 enum'u, 2 GIST index'i drop eder | `prisma migrate diff` çıktısı (§8) | FAZ 5.2: elle migration + diff kontrolü |
| R3 | YÜKSEK | Kullanıcı koordinatı aralık dışında doğrulamasız kaydediliyor; adres–koordinat uyumu yok | `property-rules.ts:89-95`, `property-publication.ts` | FAZ 5.2 |
| R4 | YÜKSEK | Yaklaşık (sokak/mahalle) eşleşmenin kesin konum sayılması | geocoder henüz yok; tasarım riski | FAZ 5.1 ölçüm + 5.2 `geocodeMatchLevel` kuralı |
| R5 | YÜKSEK | Adres değişince doğrulamanın sürmesi / gecikmiş sonuç | şu an durum alanı yok | FAZ 5.2 fingerprint |
| R6 | YÜKSEK | Project'te `location`/GIST yok → konumsal arama ve analiz yapılamaz | DB kolon listesi | FAZ 5.2 |
| R7 | ORTA | Property'de lat/lon çift + aralık DB CHECK'i yok; tekil lat ile `location` NULL | `pg_constraint`, trigger kodu | FAZ 5.2 (`NOT VALID` CHECK) |
| R8 | ORTA | Katalog kirliliği (`Konya/Selcuklu` public listede), köy yok | §6 sorguları | Karar §22; FAZ 5 dışında veri temizliği |
| R9 | ORTA | Mahalle sınırları boş → idari bölge kontrolü yapılamaz | `neighborhood_boundaries` 0 satır | FAZ 5'te yalnız uyarı katmanı; zorunlu kural değil |
| R10 | ORTA | Geoapify anahtar sızıntısı / kota tüketimi | henüz yok | FAZ 5.2: backend anahtar, log maskeleme, cache, throttle, debounce |
| R11 | ORTA | Taslak akışlarının bozulması (iki editör, `clientRequestId`, unsaved dialog) | `App.tsx` PropertyEditor, `project-editor.tsx` | FAZ 5.3: konum adımı izole bileşen; FAZ 4B regresyonu |
| R12 | ORTA | Dummy düzenlemede gerçek veriye dokunma | dummy bayrağı yok | FAZ 5.6: yedek + ID listesi |
| R13 | DÜŞÜK | Harita bundle boyutu | Leaflet ~40 KB gz + CSS | `React.lazy` ile yalnız konum adımı/detayda yükleme |
| R14 | DÜŞÜK | Tekrarlı adres bileşeni geliştirme | iki ayrı konum adımı | ortak bileşen (§11.3) |
| R15 | DÜŞÜK | `location` kolonu default (0,0) — trigger kaldırılırsa sessiz hatalı veri | `schema.prisma:273`, DB default | trigger'a dokunulmaz; CHECK (R7) koruma sağlar |
| R16 | DÜŞÜK | OSM public tile sunucusu üretim için uygun değil | `admin-earthquake-analysis.tsx:221-222` | FAZ 5 Geoapify tiles |
| R17 | BİLGİ | Hazards: `geometry::geography <->` index kullanamaz; UTM 36N tek dilim | `hazards.service.ts:55,258` | Elif kapsamı |

Koordinat sırası, SRID ve metre/derece karışıklığı: **mevcut kodda tespit edilmedi**.

---

## 19. Tekrar kullanılabilecek bileşenler

- `properties.location` + `properties_sync_location` trigger + `properties_location_gist` (migration `20261021200000`, `20261105120000`).
- `LocationsModule` (`modules/locations/*`) ve frontend hook'ları `useApiCities/useApiDistricts/useApiNeighborhoods`.
- `assertLocation` (properties ve projects servislerinde ayrı kopyalar) — ortak yardımcıya taşınabilir (FAZ 5.2, yalnız bizim modüllerimiz).
- `parseLatitude/parseLongitude/formatCoordinate` (`property-rules.ts`).
- `publicPropertyWhere`, `publicProjectWhere` (görünürlük).
- `publicationProblems` (ilan) ve proje yayın kuralı — yeni şart buraya eklenir.
- `react-leaflet` bağımlılığı; `FilterSelect`, `inputClass`, unsaved dialog, `clientRequestId` taslak deseni.
- `ThrottlerModule`, `ConfigModule` + `env.validation.ts`, native `fetch` + `AbortSignal.timeout` deseni.
- Kaynak veri: `prisma/data/turkey/neighborhoods.json` posta kodları, `turkey-boundary.geojson`.

## 20. Geliştirilmesi gereken eksik bileşenler

Backend: geocoding modülü + Geoapify adaptörü; adres normalizasyon + fingerprint; yeni adres/konum kolonları; Project `location` + trigger + GIST; Property CHECK; yayın kuralı; onay ucu; bbox/yarıçap public arama uçları; cache + throttle.
Frontend: ortak adres formu; autocomplete; lazy Leaflet onay haritası (sürüklenebilir marker); ilan ve proje detay haritaları; liste/harita görünümü + clustering (eklenti gerekirse ayrı onay — yeni bağımlılık); Geoapify tile yapılandırması ve atıf.
Ortam: `GEOAPIFY_API_KEY`, `VITE_GEOAPIFY_TILE_KEY`, Dockerfile/compose build arg.

---

## 21. Güncellenmiş FAZ 5 yol haritası

### FAZ 5.1 — Geoapify hazırlığı ve adres doğruluk testi
- **Mevcut:** yok (yalnız katalog).
- **Yeni:** anahtar; kullanım şartları/kota/cache izni teyidi; 50–100 adreslik test seti (Konya, Ankara, İstanbul; apartman, müstakil, site, arsa, köy-benzeri); Geoapify alan eşlemesi (il/ilçe/mahalle); bina seviyesi oranı ve sapma (metre) ölçümü — scratchpad script'i, repo dışı.
- **Dosyalar:** yok (rapor + scratchpad).
- **Risk:** R4, R10. **Kabul:** ölçüm raporu; bina seviyesi isabet oranı ve mahalle eşleme stratejisi kullanıcı onayıyla kesinleşir.

### FAZ 5.2 — Backend adres ve koordinat altyapısı
- **Mevcut:** `properties.location`/trigger/GIST, `assertLocation`, `parseLatitude`, `publicationProblems`, throttler, config.
- **Yeni:** elle yazılmış additive migration (§15–16 alanları, Project `location`+trigger+GIST, Property CHECK `NOT VALID`); `modules/geocoding/*`; yayın kuralı; adres değişiminde durum sıfırlama; onay ucu (fingerprint, 409).
- **Dosyalar:** `schema.prisma` (yalnız ekleme), yeni migration, `properties/*` (DTO, `property-publication.ts`, `properties.service.ts`), `projects/*`, `config/env.validation.ts`, `app.module.ts`, `.env.example`, `docs/api-endpoints.md`.
- **Risk:** R2, R3, R5, R6, R7. **Kabul:** `migrate diff` yalnız beklenen fark; unit + e2e (yalnız `emlak_test`); taslak koordinatsız kaydedilir, `CONFIRMED` olmadan yayın 400, adres değişince yayın kapısı kapanır.

### FAZ 5.3 — İlan ve proje formu entegrasyonu
- **Mevcut:** iki editörün konum adımı, katalog hook'ları, react-leaflet.
- **Yeni:** `components/location/*` (ortak form, autocomplete, lazy onay haritası); ProjectEditor'daki elle enlem/boylam kaldırılır.
- **Dosyalar:** `App.tsx` (yalnız PropertyEditor konum bloğu/payload), `developer/project-editor.tsx`, `services/geocoding.ts`, `hooks/use-geocoding.ts`, `types/api.ts`.
- **Risk:** R11, R13, R14. **Kabul:** 4 ilan akışı + 2 proje akışı + düzenleme tarayıcı kabulü; FAZ 4B.2/4B.4 taslak ve unsaved dialog regresyonu.

### FAZ 5.4 — Public harita entegrasyonu
- **Mevcut:** public uçlar zaten görünürlük filtreli lat/lon döndürüyor.
- **Yeni:** `location-view-map.tsx` (lazy) ilan ve proje detayında; kesin konum + adres.
- **Dosyalar:** `App.tsx` (`PropertyDetailPage` konum bölümü, ~486), `public/project-detail-page.tsx` (~184).
- **Risk:** R1 (ayrı uç; bağlanmayacak). **Kabul:** gizli/silinmiş/askıdaki kayıtlarda 404 ve harita yok; atıf görünür.

### FAZ 5.5 — Harita üzerinden ilan ve proje arama
- **Mevcut:** `publicPropertyWhere`/`publicProjectWhere`, GIST (Property).
- **Yeni:** bbox (`ST_Intersects`/`&&` + `ST_MakeEnvelope`) ve yarıçap (`ST_DWithin` geography, metre) uçları; liste/harita görünümü; clustering (eklenti için ayrı onay); mevcut filtrelerle birleştirme.
- **Dosyalar:** `properties.service.ts`, `projects.service.ts`, query DTO'lar, public liste sayfaları.
- **Risk:** görünürlük predicate'inin raw SQL'de eksik kopyalanması. **Kabul:** görünürlük e2e'leri, performans (EXPLAIN'de GIST kullanımı).

### FAZ 5.6 — Dummy ilanların düzenlenmesi
- **Mevcut:** 6 görünür ilan + 1 proje, katalog.
- **Yeni:** yedek; ID listesi onayı; servis akışıyla adres+konum doğrulama.
- **Risk:** R12, R8. **Kabul:** görünür tüm ilan/projeler `CONFIRMED`; kullanıcı/profil/belge/Elif tabloları değişmemiş (önce-sonra sayım).

### FAZ 5.7 — Finalizasyon
Unit, E2E, tarayıcı kabulü, FAZ 4B regresyonları (4B.1–4B.4), responsive/erişilebilirlik (harita klavye alternatifi), bundle ölçümü, güvenlik (anahtar, log), Docker rebuild (kullanıcı onayıyla), migration `deploy`, API dokümantasyonu, git hazırlığı (commit kullanıcı onayıyla).

---

## 22. FAZ 5.1 öncesinde kullanıcının karar vermesi gereken açık konular

1. **Geoapify anahtarları:** backend (geocoding) ve frontend (tile) için iki ayrı anahtar sağlanacak mı? Plan/kota?
2. **Hazards sızıntısı (R1):** Elif'e bildirilip FAZ 5.4 öncesi düzeltilmesi mi istenecek, yoksa kesin koordinatların doldurulması bu düzeltmeye kadar ertelenecek mi?
3. **`address` alanı:** backend'in yapılandırılmış alanlardan ürettiği standart adres olarak yeniden kullanılsın mı (öneri), yoksa serbest metin olarak kalıp yeni `formattedAddress` mi eklensin?
4. **Ada/parsel:** arsa için opsiyonel alan olarak eklensin mi, FAZ 5 dışında mı kalsın?
5. **Köyler:** katalogda köy yok; kırsal ilanlar FAZ 5'te kapsam dışı mı, yoksa ayrı bir katalog genişletmesi mi planlanacak?
6. **Posta kodu:** kaynak veriden katalog import'u (katalog değişikliği) yapılsın mı, yoksa yalnız kullanıcı girişi mi?
7. **Türkiye sınır kontrolü:** Elif'in `hazard_country_boundaries` tablosu salt-okunur kullanılsın mı, yoksa FAZ 5'e ait bağımsız bir sınır tablosu/kaynağı mı (öneri: bağımsız)?
8. **Projeye bağlı ilan:** proje konumu ön doldurma olarak önerilsin mi?
9. **Ek adres tarifi** public detayda gösterilsin mi?
10. **Katalog kirliliği** (`Konya/Selcuklu`, 724 test şehri): ayrı temizlik görevi açılsın mı?
11. **Cache tercihi:** DB tablosu mu, süreç içi bellek mi?
12. **Marker clustering** için yeni bağımlılık (FAZ 5.5) kabul edilir mi?

---

## 23. Sonuç

Mevcut sistem FAZ 5 için sağlam bir temel sunuyor: ilan noktası PostGIS'te doğru SRID ve eksen sırasıyla tutuluyor, katalog ID tabanlı ve backend'de zincir doğrulamalı, görünürlük kuralları merkezi. Eksikler net ve additive olarak giderilebilir: yapılandırılmış adres alanları, doğrulama durumu, Project PostGIS noktası, geocoding servisi ve ortak harita bileşenleri. En büyük iki risk ana uygulama kodunda değil: Elif'in hazards ucundaki koordinat sızıntısı ve Prisma şemasında temsil edilmeyen Elif tabloları nedeniyle migration üretiminde drop riski. FAZ 5.1, kullanıcı kararları (§22) ve Geoapify anahtarı sağlandıktan sonra başlamalı.

```text
FAZ 5.0 ANALYSIS                = COMPLETE (salt-okunur; E2E ve tarayıcı kabulleri yeniden çalıştırılmadı)
EXISTING PROPERTY TYPES         = APARTMENT, HOUSE, VILLA, LAND, WORKPLACE (DB+API+UI+yayın) — başka tür yok
LAND LISTING SUPPORT            = MEVCUT (kod seviyesinde uçtan uca; ada/parsel YOK; dev'de görünür arsa yok)
EXISTING ADDRESS SYSTEM         = KISMEN — il/ilçe/mahalle ID + serbest metin address; cadde/no/apartman/site/blok/posta kodu YOK
EXISTING POSTGIS INFRASTRUCTURE = KISMEN — PostGIS 3.5.2; properties.location geography(Point,4326)+trigger+GIST DOĞRULANDI; projects'te YOK; properties'te koordinat CHECK YOK
EXISTING LEAFLET INFRASTRUCTURE = KISMEN — leaflet 1.9.4 / react-leaflet 5.0.0 kurulu; tek kullanım mount edilmemiş admin deprem bileşeni; ortak bileşen/konum seçici/detay haritası YOK
EXISTING GEOCODING SERVICE      = YOK
NEIGHBORHOOD INFRASTRUCTURE     = KATALOG MEVCUT (81 il / 973+1 ilçe / 31.922+1 mahalle; köy yok); SINIRLAR: tablo var, 0 satır
POI INFRASTRUCTURE              = İSKELET — tablo+GIST+kategori sabitleri; 0 satır; yakınlık sorgusu/API yok (Elif, devam ediyor)
HAZARDS INFRASTRUCTURE          = KISMEN — backend analiz ucu var, dev'de veri 0, UI mount edilmemiş; yetki/görünürlük açığı (Elif)
GEOAPIFY INTEGRATION READINESS  = HAZIR DEĞİL (anahtar yok); mimari uygun — yeni modül + additive migration gerekli
MIGRATION RISKS                 = KRİTİK — migrate diff 6 hazard tablosu, 4 enum, 2 GIST index DROP ediyor; yalnız elle additive migration
CRITICAL SECURITY FINDINGS      = 1 — GET /hazards/properties/:id anonim, silinmiş/pasif ilan koordinatı döndürüyor (canlı doğrulandı; düzeltilmedi)
DEV DATA                        = 144 ilan (138 soft-deleted, 6 görünür); koordinatlı 4 (hepsi silinmiş); görünür ilanların 0'ı koordinatlı; 1 proje koordinatsız; katalogda test kirliliği
ELIF SOURCE                     = DEĞİŞTİRİLMEDİ (yalnız okundu)
APPLICATION SOURCE CHANGES      = YOK (yalnız FAZ-5.0-analiz-raporu.md oluşturuldu)
COMMIT / PUSH                   = YAPILMADI
FAZ 5.1                         = BAŞLAMADI — kullanıcı değerlendirmesi ve §22 kararları bekleniyor
```
