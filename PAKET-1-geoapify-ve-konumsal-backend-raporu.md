# YUVA — Paket 1 Raporu: Geoapify Entegrasyonu, Adres Altyapısının Tamamlanması ve Konumsal Backend

- Tarih: 2026-12-10
- Branch: `dev/entegrasyon`, HEAD `888b9a5` (commit/push yapılmadı)
- Kapsam: backend, migration, testler, dokümanlar. Frontend formu, harita ve Leaflet arayüzü Paket 2'ye bırakıldı.

## 1. Yönetici özeti

- Geoapify, yeni `GeocodingModule` üzerinden yalnız backend'den çağrılıyor. İleri arama, ters arama ve autocomplete var. Anahtar yoksa uygulama çökmüyor: `GEOCODING_UNAVAILABLE` dönüyor, elle pin çalışmaya devam ediyor.
- İlan ve projeler için konum onayı geldi: imzalı geocoder adayı veya elle pin. Onay adres fingerprint'ine bağlı. Adres değişince onay düşüyor. Eşzamanlı yazımlar satır kilidiyle sıraya giriyor.
- Türkiye sınırı lisanslı bir kaynaktan (Natural Earth, kamu malı) PostGIS'e yüklendi. Kıyı ve sınır belirsizliği açık bir durum olarak ele alınıyor; koşulsuz tampon yok.
- Projelere `geography(Point,4326)`, senkron trigger'ı ve GIST indeksi eklendi. İlan ve projelere koordinat CHECK kısıtları eklendi.
- FAZ 5.1 canlı testleri çalıştı (312 çağrı). Kritik bulgu: Geoapify var olmayan kapı numarasını sentetik bir noktaya yansıtıyor. Kural buna göre sıkılaştırıldı (§4).
- Testler: API unit **206/206**, API E2E **161/161** (eski 126 + yeni 35). Build ve lint temiz (lint'te yalnız Elif'in bilinen 33 hatası). Docker sağlıklı. Dev DB'de veri kaybı yok.
- Açık kalanlar:
  - Veri seti hedefleri karşılanmadı (numaralı adres 18/70, referans 25/30).
  - Köy verisi BLOCKED (lisans belirsiz).
  - Geoapify sonuçlarının kalıcı saklanma izni belirsiz; cache kapalı.
  - Tarayıcı regresyonu çalıştırılmadı.

## 2. API anahtarı güvenliği

- `.env` gitignore'da (`.gitignore:5`). Takip edilen env dosyaları yalnız `.env.example` ve `apps/web/.env.example`; ikisinde de anahtar yok.
- `GEOAPIFY_API_KEY` ve `VITE_GEOAPIFY_TILE_KEY` farklı değerler, ikisi de 32 karakter. Değerler hiçbir çıktıda gösterilmedi.
- Git geçmişi taraması (`git log --all -S<değer>`, değer yazdırılmadan): iki anahtar için **0 commit**. Çalışma ağacındaki diğer dosyalar: 0. `apps/web/dist`: 0. Stage'de dosya yok.
- Backend anahtarı yalnız sunucu ortamında (`docker-compose.yml` → `GEOAPIFY_API_KEY: ${GEOAPIFY_API_KEY:-}`). Web paketi yalnız `VITE_*` değişkenlerini görüyor, `dist`'te backend anahtarı yok. Tile anahtarı backend'de hiç okunmuyor.
- Sağlayıcı: anahtar yalnız istek URL'sinde. URL loglanmıyor ve hata mesajına girmiyor. Loglarda tam adres de yok; yalnız işlem, sonuç sayısı ve süre var. Unit testi, hata nesnesinde anahtar olmadığını doğruluyor. E2E, yanıt gövdesinde `apiKey` veya `geoapify.com` olmadığını doğruluyor.
- **Öneri:** FAZ 5.2A sırasında anahtarlar bir kez araç çıktısında göründü. İki anahtarın Geoapify panelinden yenilenmesi önerilir.

## 3. Geoapify canlı test sonuçları (FAZ 5.1)

Ayrıntılar `FAZ-5.1-geoapify-raporu.md` §10–§18'de; ham sonuçlar `research/faz-5.1/results/run-2026-12-10T13-45-33-227Z/`.

- 312 çağrı / 312 kredi. Dağılım: search 232, reverse 38, autocomplete 42. Paket 1 modül smoke testi +6 kredi.
- Türkiye eşlemesi (ölçüldü):

  | Alan | Türkiye'deki anlamı |
  |---|---|
  | `state` | Bölge |
  | `county` | İl (200/200) |
  | `city` | Çoğunlukla ilçe, bazen il |
  | `suburb` | Mahalle (141/200) |
  | `district`, `quarter`, `village` | Seyrek |

  İlçe çoğu zaman yalnız `address_line2` içinde. Eksik alan uyuşmazlık sayılmıyor.
- Yapılandırılmış ve serbest sorgu: seviye bazında 13 / 74 / 13 berabere. Kapı no eşleşmesi 13 ile 8. P95 mesafe 1,6 km ile 42 km. Karar: yapılandırılmış sorgu; bina bulunmazsa tek bir serbest metin sorgusu.
- Mesafe (25 referans): medyan 318 m, P95 1.577 m, ≤50 m: 10/25.
- Gecikme medyanı 649 ms, P95 2.064 ms.
- Reverse: dönen nokta medyan 17 m uzakta. Yabancı noktalar doğru ülke kodunu döndü.
- Autocomplete: strateji A 19/22, B 17/20. B seçildi: ek çağrı gerektirmiyor, kapsam backend'de filtreleniyor.
- Veri seti: 100 adres korundu; 23 negatif, 36 reverse ve 22 autocomplete vakası korundu.
  - Kapı numaralı adres **18** (hedef ≥70, **karşılanmadı**).
  - Bağımsız referans **25** (hedef ≥30, **karşılanmadı**). Kaynak Wikidata P625, doğruluk ≈150 m.
  - Doğrulanamayan adres veya koordinat uydurulmadı. Geoapify çıktısı referans olarak kullanılmadı.

## 4. Geoapify adres doğruluğu ve kabul kuralı

- **Bulgu (NEG-02):** var olmayan "Mevlana Caddesi 987" için yanıt şuydu:
  - `result_type: building`, `housenumber: "987"`, `full_match`
  - `confidence 0,5`, `confidence_building_level 0`

  Aynı desen gerçek adreslerde 938 m ve 1.577 m hata ile görüldü.
- **Bulgu (KON-01):** kapı no ve bina güveni 1 olduğu halde aynı caddede başka bir bina döndü, 927 m uzakta.
- **Paket 1 kuralı** (`apps/api/src/modules/geocoding/match.ts`). Bir sonuç yalnız şu durumda **onaylanabilir aday** (`candidateId`) olur:
  - `country_code=tr`, il ve ilçe açıkça çelişmiyor;
  - adres türü `BUILDING`;
  - normalize kapı no eşit;
  - `confidence_building_level > 0`.

  `> 0` bir ayar eşiği değil, "bina verisi var" anlamında. Ölçümde 0 olan bütün aynı-numara sonuçları uydurma veya uzaktı.
- Sokak, mahalle ve ilçe sonuçları yalnız `mapStart` olarak dönüyor; onaylanamıyor.
- Güven eşiği (ör. 0,95) konmadı. Ölçüm yüksek güvenin doğru binayı garanti etmediğini gösterdi. **Geocoder sonucu hiçbir zaman otomatik onay değil**; kullanıcı haritada onaylıyor.

## 5. Kullanım koşulları ve izinler

| Konu | Durum | Uygulama |
|---|---|---|
| Kalıcı saklama | Geoapify belgelerinde açık izin bulunamadı. **BELİRSİZ** | Kullanıcının onayladığı koordinat kaydın kendi verisi olarak saklanıyor; sağlayıcı yanıtı saklanmıyor |
| Cache | **BELİRSİZ** | `GEOCODING_CACHE_ENABLED=false` (varsayılan). Kod hazır ama kapalı. Açılırsa yalnız başarılı yanıtlar saklanır, TTL var |
| PostGIS'te saklama | Onaylı nokta saklanıyor | Sağlayıcı ham verisi PostGIS'e yazılmıyor |
| ML kullanımı | Belgelerde izin yok | **Varsayılmadı, kullanılmıyor** |
| Atıf | OSM/ODbL + Geoapify zorunlu | Her geocoding yanıtında `attribution` alanı |
| Ücretsiz plan | 3000 kredi/gün, 5 istek/sn, tile'larla ortak | Backend payı 1500 kredi/gün, 4 istek/sn |

## 6. Köy verisi — **BLOCKED**

TurkiyeAPI deposu MIT lisanslı, ancak lisans `datasets/` klasörünü açıkça kapsamıyor. Kaynakların (TÜİK MEDAS, PTT, MSB, Türk Telekom, OSM) kullanım koşulları belirtilmemiş. Mahalleye dönüşen köylerin nasıl ele alındığı da yazmıyor. Lisans doğrulanamadığı için `villages.json` **import edilmedi**. Aynı belirsizlik mevcut mahalle kataloğunun kaynağı için de bir risk; Paket 2 öncesi hukuki teyit önerilir.

## 7. Adres kuralı düzeltmeleri

- **Arsa + sokak:** Kod baştan beri arsada sokağa izin veriyordu. FAZ 5.2A raporu §11 tablosu yanlışlıkla "Yasak" diyordu; tablo düzeltildi. Unit test eklendi: arsada sokak opsiyonel, ada ve parsel zorunlu.
- **"Ada 0" kuralı:** Adası olmayan parsel için ada `0` kuralı kodda duruyor. Resmî bir kaynakla **doğrulanamadı** (risk, §20).
- **Çok bloklu site:** İlana yeni bir alan geldi: `siteHasMultipleBlocks` (boolean).
  - Yalnız `inSite=true` iken ve arsa dışında kullanılabiliyor; projelerde yok.
  - `true` ise `blockName` zorunlu. Projeye bağlı ilanda proje `blockCount > 1` ise de zorunlu.
  - Fingerprint'e girmiyor.
- **Aynı adlı mahalleler** (244 grup / 576 kaynak satırı): DB'de her (ilçe, ad) çifti tek satır, çünkü `(districtId, name)` unique. Etkileri:
  - Geocoding sorgusu ada değil katalog adına dayanıyor; onaylı koordinat fiziksel yeri ayırt ediyor.
  - Mahalle filtresi iki gerçek yeri birleştiriyor; 234 grupta posta kodu boş.
  - Ayrıştırma unique kısıtının ve verinin değişmesini gerektiriyor. Kontrolsüz yeniden yapılandırma yapılmadı; ayrı bir faza önerilir.
- **AdminCity 22 zinciri** silinmedi (FAZ 5.6).
- **`addressNote`** public yanıtlarda hâlâ yok (E2E ile doğrulandı).

## 8. Adres fingerprint

- Sürüm `yuva-address-v2`.
- Not yalnız **`UNNUMBERED` ve ada/parselsiz** adreste fingerprint'e giriyor; orada yeri tanımlayan şey not. Bu durumda not değişince onay düşüyor (E2E).
- Numaralı adreste veya ada/parselli adreste not değişikliği onayı korur ve sağlayıcıyı çağırmaz (E2E).
- Dev'de sürüm değişirken yapılandırılmış kayıt sayısı 0'dı, yani etkilenen kayıt yok. Saklı v1 değerleri bir sonraki adres değişikliğinde yeniden hesaplanır.

## 9. Forward, reverse ve autocomplete

**Forward:** `POST /geocoding/search {target, id, address?}`.
- Sahiplik kontrolü yapılıyor. Önerilen adres `resolveStructuredAddress` ile doğrulanıyor: katalog, hiyerarşi, tamlık.
- Sorgu backend'de katalog adlarından kuruluyor, `countrycode:tr` ve `lang=tr` ile.
- En fazla 1 alternatif sorgu. Sonuçlar normalize ediliyor, il/ilçe/mahalle/kapı no kontrolleri yapılıyor, sınır dışı adaylar eleniyor.
- Sonuç türleri: `MATCHED`, `AMBIGUOUS` (birbirinden 300 m'den uzak birden çok bina), `APPROXIMATE`, `NOT_FOUND`, `MISMATCH`.
- Hiçbir şey kaydetmiyor; katalog ID'leri değişmiyor.

**Reverse:** `POST /geocoding/reverse`.
- Önce aralık kontrolü, sonra DB sınır kontrolü; dışarıdaki nokta için sağlayıcı hiç çağrılmıyor.
- Sağlayıcı yanıtı katalogla karşılaştırılıyor.

**Autocomplete:** `GET /geocoding/autocomplete`.
- 3–100 karakter, en çok 5 sonuç, yalnız Türkiye.
- Seçili il/ilçe metne ekleniyor; kapsam dışı sonuçlar eleniyor. Yapılandırılmış çıktı dönüyor.

## 10. Cache, oran sınırı ve kota

- **PostgreSQL cache** (`geocoding_cache`). Redis kullanılmadı.
  - Anahtar: sha256(sağlayıcı, işlem, `tr`, `countrycode:tr`, normalize parametreler). API anahtarı anahtara girmiyor.
  - Aynı anda gelen özdeş istekler tek çağrıda birleştiriliyor. Hatalar cache'lenmiyor.
  - TTL: arama 7 gün, boş sonuç 1 gün, autocomplete 1 gün. Bekleyen sorgular her zaman birleştiriliyor.
  - **Varsayılan KAPALI** (§5).
- **Kota:** `geocoding_usage_daily` her sağlayıcı çağrısını sayıyor (gün, sağlayıcı, işlem).
  - Backend bütçesi 1500 kredi/gün. %80'de uyarı logu. %95'te autocomplete duruyor, %100'de her şey duruyor (`429`, `scope: daily`).
  - **Sayaç tile kullanımını içermez** (`includesMapTiles: false`).
- **Oran sınırı:**
  - Kullanıcı başına dakikada 20 arama, 60 autocomplete.
  - Uygulama genelinde en çok 4 istek/sn (bekleme 2 sn'yi aşarsa `429`).
- **Hata davranışı:**
  - Timeout 5 sn. Ağ hatası ve 5xx'te jitter'lı tek yeniden deneme.
  - Sağlayıcı 429 verirse `Retry-After` süresince (yoksa 60 sn) devre kesici açılıyor.

## 11. Türkiye sınırı

- Kaynak: Natural Earth 1:10m Admin 0 v5.1.2 (kamu malı).
  - Dosya `apps/api/prisma/data/boundaries/natural-earth-10m-tr-region.geojson`: TUR ve 11 komşu/ilgili poligon, 6 ondalık.
  - Import: `prisma/import-location-boundaries.mjs`. İdempotent, `ST_MakeValid`, SRID 4326.
- Elif'in tablolarına ve lisanssız `turkey-boundary.geojson` dosyasına bağımlılık yok.
- Bounding box yalnız ön kontrol.
- Karar kuralı:

  | Durum | Koşul | Sonuç |
  |---|---|---|
  | `INSIDE` | TUR poligonunun içinde | Kabul |
  | `OUTSIDE` | Başka ülke poligonunda veya TUR'a 2 km'den uzak | `422 LOCATION_OUTSIDE_TURKEY` |
  | `UNCERTAIN` | 0–2 km dışarıda, başka ülkede değil | Reverse `country_code=tr` ise kabul; sağlayıcıya ulaşılamazsa `503 LOCATION_VALIDATION_UNAVAILABLE`; başka ülkeyse ret |

- Ölçümler:
  - Kadıköy iskele 80 m, Cunda 1,36 km, Alanya kalesi 1,69 km dışarıda → `UNCERTAIN`.
  - Meis 4,1 km ve Sisam (Yunanistan poligonunda) → `OUTSIDE`.
- `country_code` yalnız ikincil sinyal. Marmara ortasında `tr` dönüyor ama nokta en yakın kıyıdan 135 km uzakta.
- Mahalle poligonu kontrolü **yapılmıyor**; yapılmış gibi davranılmıyor.

## 12. PostGIS ve kısıtlar

Migration `20261211120000_location_confirmation` (additive).

- **İlan:** CHECK kısıtları:
  - koordinat çifti birlikte; enlem/boylam aralığı;
  - `geocodeConfidence` 0–1; `confirmedAddressFingerprint` 64 hex;
  - `CONFIRMED` ise enlem, kaynak, onay tarihi ve fingerprint dolu.

  `(0,0)` ve Türkiye dışı nokta uygulamada reddediliyor. Mevcut trigger ve GIST indeksine dokunulmadı.
- **Proje:** `location geography(Point,4326)`, `projects_sync_location()` trigger'ı (`ST_SetSRID(ST_MakePoint(lon,lat),4326)::geography`), `projects_location_gist` ve aynı CHECK'ler. Backfill: dev'de koordinatlı proje 0.
- **Yeni tablolar:** `geocoding_cache`, `geocoding_usage_daily`, `location_boundaries` (GIST).
- Ayrı bir public koordinat alanı oluşturulmadı.

## 13. Konum modeli ve onay akışı

- **Alanlar:**
  - `locationStatus` (`UNVERIFIED`, `GEOCODED`, `CONFIRMED`), `locationSource` (`GEOCODER_CONFIRMED`, `MANUAL_PIN`)
  - `geocodeProvider`, `geocodeMatchLevel`, `geocodeConfidence`, `geocodedAt`, `locationConfirmedAt`, `confirmedAddressFingerprint`
  - `GEOCODED` Paket 1'de yazılmıyor: sağlayıcı noktası onaysız saklanmıyor.
- **Eski kayıtlar:** 144 ilan ve 1 proje `UNVERIFIED`. Hiçbiri otomatik onaylanmadı.
- **Aday onayı:** `PUT …/:id/location {addressFingerprint, candidateId}`.
  - Aday, sunucunun imzaladığı durumsuz bir token. İmza HMAC-SHA256, `JWT_SECRET`'ten türetilmiş ayrı alan anahtarı.
  - Kayda, hedefe, kullanıcıya ve adres fingerprint'ine bağlı; ömrü 30 dk.
  - Koordinat, seviye, güven ve sağlayıcı token'dan okunuyor. İstemciden gelen `locationStatus`, `geocodeMatchLevel` vb. `400` alıyor (whitelist).
- **Elle pin:** `{addressFingerprint, latitude, longitude}`.
  - Aralık kontrolü, `(0,0)` reddi, sınır kontrolü, ardından reverse ile il/ilçe karşılaştırması.
  - Açık il/ilçe uyuşmazlığı `422 ADDRESS_MISMATCH`.
  - Sağlayıcıya ulaşılamazsa iç noktalar kabul ediliyor, yanıtta `addressCheck: UNVERIFIED` dönüyor.
- **Atomik adres + konum:** `address` alanı gönderilirse adres ve konum tek `UPDATE` ile yazılıyor. Aday fingerprint'i sonuç adresin fingerprint'iyle eşleşmezse `409`.

## 14. Adres değişikliği, eşzamanlılık ve public konum

- **Adres değişikliği:** Yapılandırılmış kayıtta fingerprint değişirse onay alanları ve eski koordinat siliniyor (proje PostGIS noktası da). Fiyat, açıklama, fotoğraf ve numaralı adreste not değişikliği onayı koruyor ve sağlayıcıyı çağırmıyor (E2E).
- **Eşzamanlılık:**
  - Sağlayıcı çağrıları transaction dışında yapılıyor.
  - Transaction içinde sahiplik satır kilidiyle (`FOR UPDATE`) yeniden kontrol ediliyor. Kayıtlı fingerprint, istemcinin bildiği değerle karşılaştırılıyor (`409 STALE_ADDRESS_FINGERPRINT`).
  - E2E'de aday onayı, elle pin ve adres PATCH'i paralel gönderildi. Sonuçta onay her zaman kayıtlı adrese ait kaldı.
- **Public konum:** Koordinat yalnız `CONFIRMED` ve onay mevcut adrese aitse gösteriliyor. `legacy` modda yapılandırılmamış eski kayıtların koordinatı eskisi gibi görünüyor; yapılandırılmış kaydın onaysız noktası `null`. Public yanıtta durum alanları, `addressNote` ve fingerprint yok.
- **Eski koordinat yazımı:** PATCH/create ile `latitude`/`longitude` gönderimi `legacy` modda sürüyor.
  - Çift birlikte, aralıkta, `(0,0)` değil, Türkiye dışında değil olmalı.
  - Her yazım onayı düşürüyor.
  - `strict` modda reddediliyor.

## 15. Sahiplik ve RBAC

| Uç | Rol |
|---|---|
| `/geocoding/*` | `AGENT`, `USER`, `CONTRACTOR`, `CONSTRUCTION_COMPANY`. Anonim `401`, `ADMIN` `403` |
| `PUT /properties/:id/location` | `AGENT` |
| `PUT /user-properties/:id/location` | `USER` |
| `PUT /developer-properties/:id/location` | `CONTRACTOR`, `CONSTRUCTION_COMPANY` |
| `PUT /projects/:id/location` | `CONTRACTOR`, `CONSTRUCTION_COMPANY` |

Başkasının kaydı `404` dönüyor ve sağlayıcı çağrılmıyor (E2E). Bir ilanın adayı projeye uygulanamıyor (`INVALID_CANDIDATE`).

## 16. Yayın doğrulaması ve legacy uyumluluk

- `LOCATION_PUBLISH_MODE` çağrı anında okunuyor.
  - `legacy` (varsayılan): yayın eskisi gibi.
  - `strict`: yapılandırılmış adres ve mevcut adrese ait `CONFIRMED` konum zorunlu (`LOCATION_CONFIRMATION_REQUIRED`); doğrudan koordinat yazımı reddediliyor.
- `REQUIRE_STRUCTURED_ADDRESS_FOR_PUBLISH` sabiti kaldırıldı. Kalıcı bypass yok.
- Paket 2'de kapatılacak eski parçalar (`docs/frontend-integration.md` §15.4):
  - serbest metin adresle yayın;
  - `App.tsx` ilan editörü ve `project-editor.tsx` içindeki doğrudan lat/lng alanları;
  - public detaydaki ham "Konum koordinatları" metni;
  - eski kayıtların onaysız koordinatlarının public gösterimi.

## 17. Hata kodları

Hata gövdesi mevcut sözleşmeye ek olarak `code` alanı taşıyor.

| Kod | HTTP | Mesaj (TR) |
|---|---|---|
| `GEOCODING_UNAVAILABLE` | 503 | Adres arama servisine şu anda ulaşılamıyor… |
| `GEOCODING_TIMEOUT` | 504 | …zamanında yanıt vermedi… |
| `GEOCODING_QUOTA_EXCEEDED` | 429 | Adres arama limiti doldu… |
| `ADDRESS_NOT_FOUND` | 404* | Adres bulunamadı… |
| `ADDRESS_AMBIGUOUS` | 409* | …birden fazla olası konum… |
| `ADDRESS_MISMATCH` | 422 | …il veya ilçe ile uyuşmuyor |
| `INVALID_COORDINATES` | 400 | Koordinatlar geçersiz |
| `LOCATION_OUTSIDE_TURKEY` | 422 | …Türkiye sınırları dışında |
| `LOCATION_VALIDATION_UNAVAILABLE` | 503 | …kıyı veya sınır yakınında… doğrulanamıyor |
| `LOCATION_CONFIRMATION_REQUIRED` | 400 | Yayınlamadan önce konumu haritada onaylayın |
| `STALE_ADDRESS_FINGERPRINT` | 409 | Adres bu arada değişti… |
| `INVALID_CANDIDATE` (ek) | 400 | Konum adayı geçersiz veya süresi dolmuş… |
| `STRUCTURED_ADDRESS_REQUIRED` (ek) | 400 | …önce il, ilçe, mahalle ve adres bilgilerini eksiksiz girin |

\* Arama sonucu HTTP 200 ile dönüyor; bu iki kod orada `code` alanında taşınıyor. Belirtilen HTTP durumu sözleşme için ayrılmış durumda. Sağlayıcı hata ayrıntısı istemciye hiç gitmiyor.

## 18. Migration, dev verisi ve temiz kurulum

- **Yedek:** `docker-data/backups/emlak-pre-paket1-20261210-171817.dump` (1,69 MB, 41 TABLE DATA girdisi).
- **Prova:** Yedekten açılan `emlak_paket1_rehearsal` DB'sinde `migrate deploy` ve sınır importu iki kez çalıştı (idempotent). Prova DB'si sonra silindi.
- **Dev'e uygulama** (`prisma migrate deploy`, yalnız yeni migration):
  - Mevcut tabloların tamamında satır sayısı değişmedi: ilan 144, proje 1, kullanıcı 29, emlakçı profili 7, müteahhit profili 1, dosya 1975, il 82, ilçe 974, mahalle 31.923.
  - Yeni: `_prisma_migrations` 25, `location_boundaries` 12, iki boş geocoding tablosu.
  - Nesne snapshot'ı: **0 silinen**, 64 eklenen.
  - 4 koordinatlı ilan Türkiye poligonunun içinde. Yarım çift, `(0,0)` veya aralık dışı kayıt yoktu (kısıtlar öncesinde kontrol edildi).
- Yasak komutlar (`migrate dev`, `db push`, `reset`, truncate, volume silme, DROP) kullanılmadı. Mevcut migration dosyaları değişmedi.
- **Temiz DB kurulum sırası:**
  1. `prisma migrate deploy`
  2. `node prisma/import-turkey-locations.mjs` (bu script `sourceId` yazmaz)
  3. `node prisma/sync-location-catalog.mjs --apply` (`sourceId` ve posta kodu)
  4. `node prisma/import-location-boundaries.mjs`

  Sınır tablosu boşsa elle pin ve sınır kontrolü `UNAVAILABLE` üzerinden çalışır; reverse geocoding `tr` dönmezse `503` olur.

## 19. Testler ve doğrulama

| Kontrol | Sonuç |
|---|---|
| API unit | **206/206 PASS** (162 eski + 44 yeni: eşleme, token, koordinat, sağlayıcı, cache, kota, devre kesici, görünürlük, adres kuralları v2) |
| API E2E (`emlak_test`) | **161/161 PASS** (126 eski + 35 yeni `location-confirmation.e2e-spec.ts`, fixture sağlayıcı, gerçek kota tüketmez) |
| API build | PASS |
| API lint | Yeni ve değişen dosyalarda 0 hata. Toplam 33 hata, hepsi Elif'in dosyalarında (bilinen, dokunulmadı) |
| Prisma validate / generate / migrate status | PASS / PASS / "Database schema is up to date" (dev ve test) |
| Web typecheck / lint / build | PASS / PASS / PASS (yalnız tip dosyası değişti) |
| Docker | api ve web yeniden kuruldu, `postgres`, `api`, `web` healthy. Volume'lar korundu |
| Sağlık ve smoke (`localhost:3002`) | `/` 200, `/api/v1/health` 200, `/api/v1/locations/cities` 200, `/api/v1/properties` 200. Geocoding anonim `401`. Public ilanlarda durum alanı sızmıyor |
| Canlı API smoke (yeni modülün derlenmiş sağlayıcısı) | 2 koşu × 3 çağrı. Forward bina seviyesinde onaylanabilir aday döndü (1,3–1,7 sn). Reverse `tr`, il/ilçe eşleşti. Autocomplete 3 sonuç, hepsi `tr`. Çıktıda anahtar yok |
| Tarayıcı regresyonu | **NOT RUN.** Frontend'de çalışma zamanı değişikliği yok (yalnız tipler). Public koordinat davranışı E2E ile doğrulandı. İzole tarayıcı ortamı (ayrı port + `emlak_test`) bu pakette kurulmadı |

Elif'in kaynakları ve DB nesneleri: `git status` hazards, neighborhood-intelligence ve POI dosyalarında değişiklik göstermiyor. Nesne snapshot'ında silinen veya değişen Elif nesnesi yok. Hazards koordinat sızıntısı bu pakette düzeltilmedi (talimat gereği).

## 20. Riskler ve Paket 2

1. Veri seti hedefleri karşılanmadı (numaralı adres 18/70, referans 25/30). Doğruluk ölçümleri küçük örnekleme dayanıyor.
2. Kapı no ve bina güveni eşleşse bile yanlış bina dönebiliyor (KON-01, 927 m). Bu yüzden kullanıcı onayı şart. Haritada aday mutlaka gösterilmeli.
3. Kalıcı saklama ve cache izni belirsiz; cache kapalı. Geoapify'dan yazılı teyit alınırsa açılabilir.
4. Köy verisi BLOCKED. Mahalle kataloğunun kaynak lisansı da belirsiz.
5. Aynı adlı mahalleler DB'de birleşik.
6. "Ada 0" kuralı doğrulanmadı.
7. İlçe sınırına yakın elle pinde OSM'nin ilçe bilgisi yanlışsa (ör. IST-02 +40 m: `county=Fatih`) geçerli pin `ADDRESS_MISMATCH` alabilir. Paket 2'de kullanıcıya açıklama ve gerekirse moderasyonlu istisna düşünülmeli.
8. Natural Earth 1:10m kıyıda kaba; 2 km'lik belirsiz bant reverse geocoding'e bağımlı.
9. Kullanıcı oran sınırı ve devre kesici bellek içinde, tek API örneği için. Yatay ölçeklemede paylaşımlı bir saklama gerekir.
10. Anahtar rotasyonu önerilir (§2).

**Paket 2:** form ve harita (Leaflet + tile anahtarı), aday ve pin akışı, autocomplete, onay rozeti, `strict` moda geçiş, eski lat/lng alanlarının kaldırılması, tarayıcı regresyonu.

## Değişen ve eklenen dosyalar

- **Yeni:**
  - `apps/api/src/modules/geocoding/` (modül, sağlayıcılar, servis, eşleme, sınır, token, DTO, testler)
  - `apps/api/src/modules/address/address-paket1.spec.ts`
  - `apps/api/test/location-confirmation.e2e-spec.ts`
  - `apps/api/prisma/migrations/20261211120000_location_confirmation/`
  - `apps/api/prisma/import-location-boundaries.mjs`
  - `apps/api/prisma/data/boundaries/`
  - `research/faz-5.1/scripts/analyze-live.mjs`
  - `research/faz-5.1/scripts/wikidata-references.mjs`
  - `research/faz-5.1/dataset/wikidata-references.json`
  - `research/faz-5.1/results/run-2026-12-10T13-45-33-227Z/`
- **Değişen:**
  - `schema.prisma`; ilan ve proje servisleri, controller'ları, yayın kuralları
  - adres kuralları, fingerprint, DTO; hata filtresi (`code`); `app.module.ts`
  - `docker-compose.yml`, `.env.example`
  - `docs/api-endpoints.md`, `docs/frontend-integration.md`, `docs/frontend-types.ts`, `apps/web/src/types/api.ts`
  - `FAZ-5.1-geoapify-raporu.md`, `FAZ-5.2A-adres-altyapisi-raporu.md`

## Son durum

```
API KEY SECURITY            PASS (geçmişte 0 iz; rotasyon önerilir)
ENV EXAMPLE                 PASS (boş yer tutucular)
FAZ 5.1 LIVE TESTS          DONE (312 çağrı); veri seti hedefleri NOT MET (18/70, 25/30)
GEOAPIFY ADDRESS ACCURACY   MEASURED; otomatik onay yok, bina kanıtı kuralı eklendi
PERMANENT STORAGE PERMISSION UNCLEAR → sağlayıcı yanıtı saklanmıyor
ML USAGE PERMISSION         NOT GRANTED / NOT USED
VILLAGE DATA                BLOCKED (lisans doğrulanamadı)
ADDRESS RULE FIXES          DONE (arsa+sokak, çok bloklu site); ada 0 UNVERIFIED
ADDRESS FINGERPRINT         DONE (yuva-address-v2)
FORWARD GEOCODING           DONE
REVERSE GEOCODING           DONE
AUTOCOMPLETE                DONE
GEOCODING CACHE             DONE, DEFAULT OFF
RATE LIMIT / QUOTA          DONE (tile kullanımı sayılmıyor)
TURKEY BOUNDARY             DONE (Natural Earth, public domain)
PROPERTY COORDINATE CONSTRAINTS DONE
PROJECT POSTGIS             DONE
LOCATION CONFIRMATION       DONE
MANUAL PIN BACKEND          DONE
ADDRESS CHANGE INVALIDATION DONE
CONCURRENCY SAFETY          DONE
PUBLIC LOCATION SECURITY    DONE
OWNERSHIP / RBAC            DONE
LEGACY COMPATIBILITY        PASS (legacy mod varsayılan)
PUBLICATION VALIDATION      DONE (strict mod test edildi, varsayılan legacy)
ADDITIVE MIGRATION          PASS (0 silinen nesne)
DEV DATA                    PRESERVED (144 ilan, 1 proje, 29 kullanıcı, profiller, 1975 dosya)
ELIF SOURCE                 UNCHANGED
ELIF DATABASE OBJECTS       UNCHANGED
API UNIT TESTS              206/206 PASS
API E2E TESTS               161/161 PASS
BROWSER REGRESSION          NOT RUN
LIVE API SMOKE              PASS (6 kredi)
API BUILD                   PASS
API LINT                    PASS for changed files (33 known errors in Elif files)
WEB TYPECHECK / LINT / BUILD PASS / PASS / PASS
DOCKER HEALTH               PASS
API DOCUMENTATION           DONE
CRITICAL BLOCKERS           Yok (kod). Açık: köy lisansı, saklama izni, veri seti kapsamı
FAZ 5.1                     COMPLETE (kapsam hedefleri hariç)
FAZ 5.2A                    COMPLETE (köy verisi BLOCKED)
FAZ 5.2B                    PAKET 2 kapsamında ele alındı (bkz. PAKET-2-frontend-adres-ve-harita-entegrasyonu-raporu.md)
PAKET 1                     COMPLETE (tarayıcı regresyonu NOT RUN)
PAKET 2                     NOT STARTED
COMMIT / PUSH               NOT DONE
```
