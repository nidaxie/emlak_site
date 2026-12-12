# PAKET 3 — Harita Sistemi, Konumsal Arama ve Filtreleme Raporu

Tarih: 2026-12-11 · Dal: `dev/entegrasyon` · Başlangıç HEAD: `f30d167` · Commit/push yapılmadı.

## 1. Özet

Paket 3'te dört iş tamamlandı:

- **Resmî sınır verisi:** geoBoundaries ADM0/1/2 sınırları ek (additive) bir tabloya içe aktarıldı.
- **İl/ilçe doğrulaması:** konum onayında nokta, seçilen il ve ilçenin poligonuyla kendi PostGIS verimizde karşılaştırılıyor.
- **Backend harita araması:** ilan ve proje için kutu (bbox) ve yarıçap araması, liste filtreleriyle aynı filtre fonksiyonunu kullanıyor.
- **Frontend:** `/ilanlar` ve `/konut-projeleri` sayfalarına Liste/Harita görünümü eklendi (fiyat işaretçileri, kümeleme, yarıçap, önizleme kartı, URL durumu).

Ayrıca Paket 2'den kalan açıklar kapatıldı:

- 320 px'teki ilan detayı taşması düzeltildi.
- Proje yayın akışı iki rol için test edildi.
- Gerçek Geoapify duman testi yapıldı.

Demo verisi değiştirilmedi. 24 kaydın tamamı yeni sınırlarla tutarlı çıktı.

Açık kalanlar (ayrıntı §26):

- Sağlayıcı sonucunu kalıcı saklama lisans onayı bekliyor; saklama kapalı.
- Hazards konum sızıntısı sürüyor (Elif'in modülü, dokunulmadı).

## 2. Başlangıç durumu

| Kalem | Değer |
| ----- | ----- |
| Dal / HEAD | `dev/entegrasyon` / `f30d167` (Paket 2'yi kullanıcı commit'ledi) |
| Dev DB | 19 kullanıcı, 18 ilan, 6 proje, 25 migration, `admin@mail.com` mevcut |
| `.env` | `GEOAPIFY_API_KEY` dolu (32 karakter), `VITE_GEOAPIFY_TILE_KEY` dolu (32 karakter); `LOCATION_PUBLISH_MODE` ve `GEOCODING_RESULT_STORAGE` tanımsız → compose varsayılanı `strict` / `disabled` |
| Yedekler | `docker-data/backups/emlak-pre-paket3-20261211-132350.dump`, `emlak_test-pre-paket3-20261211-132350.dump` (gitignore'da) |

## 3. Sınır verisi ve lisans

| Seviye | Kayıt | Geometri | Lisans | Kaynak tarihi |
| ------ | ----- | -------- | ------ | ------------- |
| ADM0 | 1 | MultiPolygon | CC BY-SA 2.0 | 2023-01-19 |
| ADM1 | 81 | 22 MultiPolygon / 59 Polygon | CC BY-SA 2.0 | 2023-08-31 |
| ADM2 | 999 | 964 Polygon / 35 MultiPolygon | ODbL 1.0 | 2023-01-19 |

- Kaynak: OpenStreetMap, osm-boundaries.com ve geoBoundaries (gbOpen). Temsil yılı 2021, derleme tarihi 2026-11-02.
- Kaynak, lisans, tarih, kayıt sayısı ve sha256 bilgileri `apps/api/prisma/data/boundaries/geoBoundaries-TUR.metadata.json` dosyasında. Her satır `source`, `license` ve `sourceVersion` taşıyor.
- Atıf: "Boundaries © OpenStreetMap contributors, via geoBoundaries (gbOpen) and osm-boundaries.com".
- ADM2 verisi ODbL 1.0 lisanslı: türetilmiş veritabanı dağıtılırsa aynı lisans ve atıf gerekir.
- ADM0 alanı 780.053 km²: yalnız kara, karasuları dahil değil.

## 4. Veri modeli ve migration

- `20261212120000_admin_boundaries` migration'ı yalnız ekleme yapar. Mevcut tablolara ve Elif'in nesnelerine dokunmaz. Natural Earth `location_boundaries` tablosu (12 satır) yerinde duruyor; ADM0 aktif değilse yedek olarak kullanılıyor.
- Yeni tablo `admin_boundaries`:
  - `level` ADM0/1/2;
  - `dataset`, `sourceId`, `parentSourceId`, `name`, `isoCode`;
  - `cityId`/`districtId`: FK, `ON DELETE SET NULL`;
  - `matchStatus`: MATCHED / UNMATCHED / AMBIGUOUS / NOT_APPLICABLE;
  - `isActive`;
  - `source`, `license`, `sourceVersion`;
  - `geom MultiPolygon 4326`.
- İndeksler:
  - benzersiz (dataset, level, sourceId);
  - GIST `admin_boundaries_geom_gist`;
  - (level, isActive), cityId, districtId.
- Şehir/ilçe UUID'leri değiştirilmedi.
- Uygulama sırası: önce `emlak_test` ve geçici `emlak_p3_boundary` (dev yedeğinden geri yüklenen kopya), sonra dev `emlak`. Her yerde `prisma migrate deploy` kullanıldı.
- `schema.prisma` farkı +32 satır. `prisma format` kullanılmadı; dosyanın geri kalanı değişmedi.

## 5. İçe aktarma

Betik: `apps/api/prisma/import-admin-boundaries.mjs`.

- Varsayılan çalışma dry-run'dır. `--apply` ile yazar, `--report=dosya` ile rapor üretir.
- Doğrulamalar: sha256, kayıt sayısı, geometri türü. Geometri `ST_MakeValid` + `ST_Multi` ile normalize edilir.
- Tek transaction içinde çalışır; aynı veri seti tekrar yüklenirse önce silinir (idempotent).
- İl eşleştirme: TR-NN plaka kodu ile, ad kontrolüyle birlikte.
- İlçe eşleştirme: aynı il içinde ad ile. Merkez ilçe kuralı ve gözden geçirilmiş 8 takma ad kullanılır (ör. Imbros → Gökçeada, Prince Islands → Adalar). Zorla eşleştirme yok.
- Mekânsal kontrol: ilçenin iç noktası ilinin içinde değilse eşleşme reddedilir.
- Kontroller başarısızsa ROLLBACK yapılır. Etkinleştirme atomik: `isActive = (dataset = yeni)`.

| Ortam | Sonuç |
| ----- | ----- |
| `emlak_test` | 0/81 il eşleşti (gerçek katalog yok) → betik doğru şekilde geri aldı |
| `emlak_p3_boundary` | 81/81 il; 973/973 katalog ilçesi; 26 eşleşmeyen ADM2 (hepsi Muğla/İzmir adacıkları, katalogda yok); tekrar çalıştırmada aynı sonuç |
| dev `emlak` | dry-run OK → apply: ADM0 1 aktif, ADM1 81 MATCHED, ADM2 973 MATCHED + 26 UNMATCHED |

## 6. Türkiye sınırı karşılaştırması

| Nokta | Natural Earth | geoBoundaries ADM0 |
| ----- | ------------- | ------------------ |
| Kadıköy iskelesi | UNCERTAIN (87 m) | UNCERTAIN (2 m) |
| Cunda | OUTSIDE (2.816 m) — hatalı | INSIDE (Balıkesir/Ayvalık) |
| Alanya Kalesi | UNCERTAIN (1.235 m) | INSIDE |
| Konya, Ankara, Taksim, Edirne, Kilis, Doğubayazıt, Yüksekova, Bozcaada | INSIDE | INSIDE (ilçeler doğru) |
| Meis | OUTSIDE | OUTSIDE (2.334 m) |
| Midilli, Kos, Sisam, Halep, Batum, Svilengrad | OUTSIDE | OUTSIDE |
| Marmara ortası / Antalya Körfezi / Ege / Karadeniz (42.2, 34.0) | OUTSIDE | OUTSIDE (31 / 16 / – / 24 km) |
| Bodrum marina | – | 70 m dışarıda → UNCERTAIN (500 m kıyı kuralı) |

Koşulsuz 1–2 km tampon yok:

- ADM0 için kıyı payı 500 m.
- Komşu ülke poligonunda 50 m'den fazla → OUTSIDE.
- Natural Earth yedeğinde eski 2 km belirsizlik şeridi korunuyor; yalnız ADM0 yüklü değilse kullanılıyor.

## 7. İl/ilçe doğrulaması

- `checkAdminArea` her seviye için tek sorgu çalıştırır ve şu durumlardan birini döndürür: `MATCH`, `UNCERTAIN` (sınıra ≤50 m, kıyıda ≤500 m), `MISMATCH`, `UNAVAILABLE` (veri yüklü ama seçilen birimin poligonu yok), `NOT_LOADED`.
- `assertAdminArea` kuralları:
  - `MISMATCH` → `LOCATION_PROVINCE_MISMATCH` / `LOCATION_DISTRICT_MISMATCH` (422).
  - `UNAVAILABLE` → `503 LOCATION_VALIDATION_UNAVAILABLE` (`ADMIN_BOUNDARY_MISSING`). Otomatik geçmez.
  - `NOT_LOADED` (hiç veri yok) → adım atlanır. Yalnız sınır verisi olmayan ortamlar (E2E DB) için; prod/dev'de veri yüklü.
- Aday ve elle pin yollarının ikisi de kontrol edilir.
- İl/ilçe için Geoapify çağrılmaz. Poligonumuz MATCH diyorsa sağlayıcının o seviyedeki itirazı reddettirmez.
- Mahalle: poligon yok, kontrol yapılmıyor. Sahte kontrol eklenmedi.
- Türkçe mesaj: "Haritada seçtiğiniz konum, adres bilgilerinde belirttiğiniz il/ilçe içerisinde bulunmuyor. Lütfen adresinizi veya haritadaki konumu kontrol edin." Frontend konum onay paneli de bu iki kodu gösteriyor.

Gerçek veriyle doğrulama (geçici DB, gerçek Geoapify, Konya/Selçuklu adresi):

| Pin | Sonuç |
| --- | ----- |
| Antalya | `422 LOCATION_PROVINCE_MISMATCH` |
| Meram | `422 LOCATION_DISTRICT_MISMATCH` |
| Selçuklu | `200`, province/district/address = MATCH |

## 8. Backend harita araması

| Uç | Açıklama |
| --- | -------- |
| `GET /api/v1/properties/map` | İlan işaretçileri |
| `GET /api/v1/projects/map` | Proje işaretçileri |
| `GET /api/v1/locations/area-bounds` | İl/ilçe kutusu, kendi sınır verimizden (haritanın açılışı için) |

- **Tek filtre motoru:** `listPublic` içindeki filtre kodu `publicListWhere` (ilan) ve `publicProjectListWhere` (proje) fonksiyonlarına çıkarıldı. Liste ve harita aynı fonksiyonu kullanıyor; liste davranışı değişmedi (mevcut testler geçiyor).
- **Kutu:** dört sınır birlikte verilmeli, `north > south`, `east > west`, en fazla 12° × 24°. `location && envelope::geography` + `ST_Intersects`; kenardaki kayıt dahil.
- **Yarıçap:** 100–50.000 m (arayüz 500 m / 1 / 3 / 5 / 10 km). `ST_DWithin(geography)`, `ST_Distance`, mesafeye göre sıralama; sınırdaki kayıt dahil. Kutu ve yarıçap birlikte verilirse kesişim alınır.
- **Sınırlar:** işaretçi sınırı 300 (en fazla 500), aday sınırı 5.000.
- **Yanıt:** `{ items, total, returned, limit, limited, totalIsLowerBound }`. Kesilen sonuç gizlenmiyor.
- **Uzamsal aday koşulu:** ACTIVE, silinmemiş, `CONFIRMED`, `confirmedAddressFingerprint = addressFingerprint`. Kalan görünürlük kuralları liste predicate'iyle uygulanıyor.
- **İşaretçi alanları minimal:** açıklama, adres notu, sahip/kişisel veri, aday, fingerprint ve sağlayıcı metaverisi yok. Testle doğrulandı.
- **Rota sırası:** `map` rotaları `:id` rotasından önce tanımlandı.

## 9. Performans (EXPLAIN)

Ölçüm `emlak_test` üzerinde, geri alınan bir transaction içinde, Türkiye geneline dağılmış 20.000 sentetik ilanla yapıldı. Kalıcı veri oluşmadı.

| Sorgu | Plan | Süre |
| ----- | ---- | ---- |
| Konya kutusu | Bitmap Index Scan `properties_location_gist` (78 aday → 8 sonuç) | 0,20 ms |
| 10 km yarıçap + mesafe sıralaması | Bitmap Index Scan `properties_location_gist` (`_st_expand`) | 5,1 ms |

## 10. Frontend harita görünümü

- **Liste/Harita düğmesi:** `view=map` geçmişe yeni kayıt ekler. Alan `bbox=` veya `center=&radius=` olarak `replace` ile yazılır. Filtreler korunur.
- **Route anahtarı:** `/ilanlar` route anahtarı alan parametrelerini yok sayar; harita her hareket ettiğinde sayfa yeniden mount edilmez.
- **Açılış önceliği:** URL → ilçe (mahalle seçiliyse de) → şehir → Türkiye araması ve sonuç sınırına sığdırma → Türkiye.
- **Arama tetikleme:** hareket bittikten 450 ms sonra arama yapılır. Eski istek `AbortSignal` ile iptal edilir; yeni yanıta kadar eski işaretçiler kalır. "Harita hareket ettikçe ara" kapatılabilir; kapalıyken "Bu bölgede ara" düğmesi çıkar.
- **Fiyat işaretçileri:** `4,85 Mn TL`, `950.000 TL`, `16.500 TL/ay`; projelerde `5,1 Mn TL’den`, fiyat yoksa nötr işaretçi.
- **Kümeleme:** ek paket kurulmadı. Ekran ızgarası 56 px; küme tıklanınca yakınlaşır. Aynı koordinattaki kayıtlar tek işaretçide sayaçla gösterilir; önizlemede sayfalanır.
- **Önizleme kartı:** fotoğraf, fiyat, başlık, yer, özellikler, mesafe.
- **Liste ↔ işaretçi:** listede üzerine gelme veya odaklanma işaretçiyi vurgular; işaretçi tıklanınca satır görünür alana kayar.
- **Yarıçap arayüzü:** merkez ve çember çizilir; haritaya dokunulunca merkez taşınır.
- **Paketleme:** `MapResults` ve harita tuvali ayrı lazy chunk'lar; liste görünümü Leaflet yüklemez.

## 11. Erişilebilirlik

- İşaretçi ve kümeler klavyeyle odaklanır (`tabIndex 0`) ve `title` taşır.
- Haritanın `aria-label` metni yan listeyi alternatif olarak anar.
- Durum satırı `aria-live="polite"`.
- Liste satırındaki "haritada göster" düğmeleri etiketli.
- Önizleme `role="dialog"` ve kapatma düğmesi taşır. Odak çerçeveleri görünür.

## 12. Kota ve gizlilik

- İşaretçiler için geocoding çağrısı yok. Kart başına harita yok. Harita yalnız harita görünümünde yükleniyor. Atıf (OSM + Geoapify) haritada görünüyor.
- Backend anahtarı web paketinde yok: build çıktısı tarandı, 0 dosya. `.env.example` dosyalarında `GEOAPIFY_API_KEY=` ve `VITE_GEOAPIFY_TILE_KEY=` boş.
- Otomatik testler sağlayıcıyı çağırmıyor. E2E betiğine `GEOAPIFY_API_KEY=` boşaltma eklendi; demo raporundaki 50 FAIL'in sebebi buydu.

## 13. Koordinat saklama ve lisans

- `GEOCODING_RESULT_STORAGE` kapalı kaldı. Strict mod açık kaldı (konteynerde `strict` / `disabled`). Önbellek kapalı.
- Kaynak ayrımı şöyle:
  - sağlayıcı sonucu: `GEOCODER_CONFIRMED`, yalnız saklama açıkken mümkün;
  - kullanıcı pini: `MANUAL_PIN`;
  - sentetik fixture: yalnız test DB'lerinde.
- Demo kayıtlarının 24'ü de `MANUAL_PIN`. Hiçbiri Geoapify sonucu gibi işaretlenmedi.
- **Durum: BLOCKED — lisans onayı bekliyor.** Geoapify sonucunu kalıcı saklamanın kullanılan plana göre izinli olduğu teyit edilmedi. Kullanıcının pini onaylaması lisans izni sayılmadı. Kullanıcının hesap planı koşullarını teyit etmesi gerekiyor.

## 14. Demo verisi doğrulaması

- 24 kaydın (18 ilan, 6 proje) tamamı seçilen il ve ilçe poligonunun içinde. Hepsi `CONFIRMED`, `MANUAL_PIN`, fingerprint eşleşiyor.
- Seed düzeltmesi gerekmedi. Veri büyütülmedi, yeniden seed yapılmadı, SQL ile CONFIRMED yazılmadı. `admin@mail.com` korunuyor.

## 15. Public harita güvenliği

E2E ile doğrulandı. Şunlar haritada çıkmıyor:

- taslak, pasif, silinmiş ve engelli ilanlar;
- onaysız (`UNVERIFIED`) ve fingerprint'i eski ilanlar;
- askıya alınmış profilin ve pasif hesabın ilanları;
- taslak ve fingerprint'i eski projeler.

Önbellek: harita yanıtları HTTP önbelleğine alınmıyor. İstemcide 30 sn `staleTime` var. Adres, fiyat veya durum değişikliği bir sonraki istekte görünür.

Yayındaki kaydın adresi onaysız değiştirilemiyor (Paket 2 kuralı, testle doğrulandı).

## 16. Paket 2 açıkları

| Açık | Sonuç |
| ---- | ----- |
| 320 px ilan detayı taşması | Yeniden üretildi: uzun küçük resim şeridi 292 px taşıyordu. Kök neden: tek sütunlu ızgarada `min-width:auto`. Düzeltme: `[&>*]:min-w-0`; özellik değeri ve açıklamada `overflow-wrap:anywhere`. Sonrası 0 px; şerit kendi içinde kayıyor. 18 demo ilanı 320 px'te 0 px |
| Proje uçtan uca (CONTRACTOR + CONSTRUCTION_COMPANY) | E2E: taslak → birim tipi → görsel → onaysız yayın `400 LOCATION_CONFIRMATION_REQUIRED` → elle pin onayı → yayın `201` → public detayda koordinat → `/projects/map` içinde → yayındaki adres onaysız değişmiyor |
| Gerçek Geoapify | §17 |
| Saklama/lisans | §13 (BLOCKED) |

## 17. Gerçek Geoapify duman testi

Test, dev yedeğinden kurulan geçici `emlak_p3_boundary` veritabanında yapıldı (dev DB'ye yazılmadı). Yaklaşık 8 sağlayıcı isteği ve 1 karo kullanıldı. Anahtar ve URL hiçbir çıktıya yazılmadı.

| Akış | Sonuç |
| ---- | ----- |
| Autocomplete | 200, 3 öneri (Selçuklu içi) |
| İleri arama | 200 `APPROXIMATE`, 3 aday, onaylanabilir aday yok (bina hassasiyeti yok → elle pin önerisi) |
| Çoklu aday (Atatürk Caddesi 1) | 200 `APPROXIMATE`, 2 aday |
| Bulunamayan adres | 200 `APPROXIMATE`, ilçe seviyesinde 4 aday |
| Reverse | 200, il/ilçe MATCH |
| Karo | 200 `image/png` |
| Elle pin il/ilçe kontrolü | §7 |

Tarayıcıda işaretçi sürükleme ve elle pin Paket 2'de doğrulanmıştı; bu pakette tekrar edilmedi. Harita tarayıcı testleri karo fixture'ı ile yapıldı.

## 18. Tarayıcı kabul testleri

Ortam: Vite 3103, karo fixture 3104. API 3101 dev demo verisine yalnız okuma amacıyla bağlandı: giriş yok, yazma yok.

| # | Akış | Sonuç |
| - | ---- | ----- |
| 1 | `/ilanlar?city=Konya&view=map` Konya sınırında açılır | PASS |
| 2 | Kümeler görünür, küme tıklanınca yakınlaşır | PASS |
| 3 | Fiyat işaretçileri doğru biçimde | PASS |
| 4 | Harita hareketi URL `bbox` yazar (replace) | PASS |
| 5 | Otomatik arama sonuç sayısını günceller | PASS |
| 6 | İşaretçi → önizleme kartı + liste satırı vurgusu | PASS |
| 7 | Yarıçap 3 km: çember, mesafe sıralaması, URL `center/radius` | PASS |
| 8 | Yarıçapı kaldır → kutu araması | PASS |
| 9 | Otomatik arama kapalı → "Bu bölgede ara" görünür ve çalışır | PASS |
| 10 | Liste ↔ Harita geçişi, filtre korunur | PASS |
| 11 | Geri → harita aynı alanla; ileri → liste | PASS |
| 12 | Projeler haritası: Türkiye → sonuçlara sığdırma, "’den" etiketi | PASS |
| 13 | Aynı koordinatta 3 kayıt: sayaçlı tek işaretçi, önizlemede 1/3 → 3/3 | PASS (sentetik yanıt, DB'ye yazılmadı) |
| 14 | `limited` uyarısı metni | PASS (sentetik yanıt) |
| 15 | Eski yanıt yok sayılır (yavaş ilk istek iptal edildi, yalnız yeni yanıt göründü) | PASS (sentetik yanıt) |
| 16 | Yarıçap URL'si doğrudan açılır | PASS |
| 17 | Erişilebilirlik öznitelikleri (işaretçi tabIndex/title, aria-live, liste düğmeleri) | PASS |
| 18–23 | 320 / 390 / 768 / 1024 / 1440 / 1920: ilan haritası, proje haritası, yarıçap URL'si, ilan detayı; yatay taşma 0, karolar yüklü | PASS |
| 24 | 320 px: 18 demo ilan detayı taşmasız | PASS |
| 25 | 320 px: uzun şerit / uzun kelime ile ilan detayı taşmasız | PASS |
| 26 | Mobilde araç çubuğu satır kaydırıyor (öncesinde sola taşıyordu; düzeltildi) | PASS |
| 27 | Docker 3002: gerçek karolarla harita görünümü | PASS |

Notlar:

- İstenen 30 akışın 27'si tarayıcıda koşuldu. Kalan 3 akış tarayıcıda koşulmadı ve PASS sayılmadı:
  - gerçek sağlayıcıyla editörde sürükleme;
  - proje editöründe yeni il/ilçe hata mesajı;
  - klavyeyle uçtan uca gezinme.
- Bunların backend karşılıkları E2E ve duman testiyle doğrulandı.
- Paket 2 tarayıcı akışları bu pakette tarayıcıda yeniden koşulmadı. Kapsadıkları backend davranışı tam E2E'de yeniden koşuldu (§20).

## 19. Duyarlı tasarım düzeltmeleri

- Yan liste 1024 px'te haritayı 295 px'e sıkıştırıyordu. Yan liste 1280 px ve üstüne alındı; 1024'te harita 631 px.
- Mobilde "Filtrele + Liste/Harita + Sırala" tek satıra sığmayıp sola taşıyordu. `flex-wrap` eklendi.
- Harita en düşük yakınlaştırması 5 → 4. Dar ekranda Türkiye'nin tamamı sığıyor.

## 20. Testler

| Kontrol | Sonuç |
| ------- | ----- |
| API unit | 28 paket / 222 test PASS (yeni `map-search.spec.ts`: 14 test) |
| API E2E `--runInBand` | 16 paket / 183 test PASS (112 sn; `GEOAPIFY_API_KEY` boş, fixture sağlayıcı) |
| Yeni E2E `map-search.e2e-spec.ts` | 18/18 PASS |
| API build | PASS |
| API lint | 1 hata — `hazards.service.ts:103` (Elif'in modülü, önceden var, dokunulmadı) |
| Prisma validate / generate / migrate status | PASS / PASS / dev "up to date" (26 migration) |
| Web typecheck / lint / build | PASS / PASS / PASS |

Yeni E2E kapsamı:

- kutu (kenar dahil);
- minimal alanlar;
- filtre + alan;
- `limited`;
- yarıçap 500 m / 1 / 3 km, mesafe sıralaması, tam sınır;
- geçersiz alanlar (12 durum);
- gizli/onaysız kayıtlar (8 durum);
- proje kutu/yarıçap;
- iki rol için proje akışı;
- `area-bounds`;
- sentetik poligonlarla il/ilçe kontrolü: MATCH, il uyuşmazlığı, ilçe uyuşmazlığı (konum yazılmaz), 20 m sınır payı UNCERTAIN, poligonsuz ilçe 503, ADM0 önceliği (Edirne → OUTSIDE).

## 21. Paket boyutları

| Parça | Paket 2 | Paket 3 |
| ----- | ------- | ------- |
| Ana JS | 1.545,93 kB (gzip 375,07) | 1.553,01 kB (gzip 377,35) |
| `map-results` (lazy) | – | 19,38 kB (gzip 4,80) |
| `map-search-canvas` (lazy) | – | 6,79 kB (gzip 2,43) |
| Leaflet chunk `TileLayer` | 153,96 kB | 153,96 kB (ana pakette Leaflet yok) |

## 22. Migration güvenliği

- Yalnız eklemeli migration. `migrate dev`, `db push`, `reset`, `TRUNCATE` ve volume silme kullanılmadı. Mevcut migration'lar değişmedi.
- Önce yedek alındı, önce izole DB'de doğrulandı.
- Natural Earth tablosu korunuyor; geri dönüş için yeni veri setini pasif yapmak yeterli (`isActive=false` → eski kontrol).

## 23. Docker

- `docker compose build api web` ve `up -d`: api, web ve postgres `healthy`.
- Konteyner ortamı: `LOCATION_PUBLISH_MODE=strict`, `GEOCODING_RESULT_STORAGE=disabled`.
- 3002 duman testi:
  - `/api/v1/health` 200 (database up, postgis up);
  - `/properties/map`, `/projects/map` ve `/locations/area-bounds` dev demo verisiyle yanıt veriyor;
  - `/ilanlar?view=map` ve `/konut-projeleri` 200.
- Tarayıcıda 3002 `/ilanlar?city=Konya&view=map`: gerçek Geoapify karoları yüklü (9 karo), atıf görünür, 15 ilan. Tek sayfa yüklemesi, düşük karo kullanımı.

## 24. Elif'in modülleri

Hazards, earthquake, fault, POI, neighbourhood intelligence ve demographics modüllerine dokunulmadı. Hazards sızıntı durumu: **açık.** `GET /hazards/properties/:propertyId` kimlik doğrulamasız ve görünürlük filtresiz. Taslak, silinmiş veya onaysız her ilan için kesin `latitude`/`longitude` döndürüyor (`hazards.controller.ts:26`, `hazards.service.ts:8-19, 365-369`). Paket 3 harita uçları bu uçtan bağımsız ve görünürlük kurallarını uyguluyor; ancak ilan kimliğini bilen herkes hazards ucundan koordinat alabilir.

## 25. Değişen / eklenen dosyalar

**Backend:**

- `prisma/schema.prisma` (+32)
- `prisma/migrations/20261212120000_admin_boundaries/`
- `prisma/import-admin-boundaries.mjs`
- `prisma/data/boundaries/geoBoundaries-TUR.metadata.json`
- `geocoding/turkey-boundary.service.ts`, `geocoding/location.service.ts`, `geocoding/geocoding-errors.ts`
- `geocoding/map-search.ts` (yeni), `geocoding/map-search.spec.ts` (yeni)
- `properties/properties.service.ts`, `properties/properties.controller.ts`, `properties/dto/list-properties-query.dto.ts`
- `projects/projects.service.ts`, `projects/projects.controller.ts`, `projects/dto/list-projects-query.dto.ts`
- `locations/locations.controller.ts`, `locations/locations.service.ts`
- `test/map-search.e2e-spec.ts` (yeni)

**Frontend:**

- `services/map-search.ts`
- `components/location/map-search-canvas.tsx`
- `components/public/map-results.tsx`
- `components/public/view-toggle.tsx`
- `components/public/public-projects-page.tsx`
- `components/location/location-confirm-panel.tsx`
- `App.tsx` (liste sayfası + ilan detayı taşması)
- `types/api.ts`
- `index.css`

**Doküman:**

- `docs/api-endpoints.md`
- `docs/frontend-integration.md`
- `docs/frontend-types.ts`

Kullanıcının izlenmeyen dosyaları (`YUVA-DEMO-VERI-SETI-RAPORU.md`, `apps/api/scripts/`) değiştirilmedi.

## 26. Açık riskler

1. **Saklama lisansı (BLOCKED):** Geoapify sonucunu kalıcı saklama, plan koşulları teyit edilene kadar kapalı. Aday onayı bu yüzden pratikte elle pine düşüyor.
2. **Hazards konum sızıntısı:** açık, Elif kapsamında.
3. **Sınır verisi yaşı ve hassasiyeti:**
   - Veri 2021-2023 tarihli ve OSM kaynaklı; ilçe sınırına 50 m'den yakın noktalar "belirsiz" sayılıp kabul ediliyor.
   - Bodrum marina gibi kıyı yapıları ADM0 dışında kalabiliyor (500 m pay).
   - Kara sınırı yakınında 50 m'yi aşan hatalı OSM sınırı varsa geçerli bir nokta reddedilebilir.
4. **`NOT_LOADED` geçişi:** sınır verisi hiç yüklenmemiş bir ortamda il/ilçe kontrolü atlanır. Prod kurulumunda içe aktarma adımı unutulmamalı (`node prisma/import-admin-boundaries.mjs --apply`).
5. **Aday sınırı:** 5.000 adayın üzerindeki çok geniş alanlarda `total` alt sınırdır (`totalIsLowerBound`). Arayüz bunu "en az" diye gösteriyor.
6. **Geçici DB:** `emlak_p3_boundary` kullanıcı onayıyla silindi (`DROP DATABASE … WITH (FORCE)`); kalan DB'ler `emlak`, `emlak_test`; `admin@mail.com` duruyor.
7. **Kalan tarayıcı akışları:** §18'deki 3 akış tarayıcıda koşulmadı.

## 27. Bir sonraki adım önerileri (Paket 4'e başlanmadı)

- Lisans teyidi sonrası saklamanın açılması.
- Hazards ucunun görünürlük kurallarına bağlanması (Elif ile).
- Prod içe aktarma adımının dağıtım betiğine eklenmesi.

## 28. Çalıştırılan komutlar (özet)

- `prisma migrate deploy` (emlak_test, emlak_p3_boundary, emlak)
- `node prisma/import-admin-boundaries.mjs` (dry-run, `--apply`)
- `npx jest`; E2E `--runInBand`
- `nest build`; `eslint`; `prisma validate|generate|migrate status`
- web `typecheck|lint|build`
- `docker compose build/up`

## 29. Kabul durumu

| Bölüm | Durum |
| ----- | ----- |
| A — Paket 2 açıkları | PASS; saklama lisansı BLOCKED |
| B — Sınırlar ve doğrulama | PASS |
| C — Backend harita araması | PASS |
| D — Frontend | PASS; 3 tarayıcı akışı koşulmadı |
| E — Demo verisi ve güvenlik | PASS; hazards sızıntısı açık (Elif) |
| F — Kalite | PASS; API lint'te önceden var olan 1 hazards hatası |

---

## §48 Son durum

```
PAKET 3 = COMPLETE (açık maddelerle)
SINIR VERİSİ (geoBoundaries ADM0/1/2) = AKTİF (dev)
İL/İLÇE DOĞRULAMASI = AKTİF
HARİTA ARAMASI (ilan + proje) = AKTİF
LİSTE/HARİTA GÖRÜNÜMÜ = AKTİF
STRICT MOD = AÇIK
GEOCODING_RESULT_STORAGE = KAPALI (lisans teyidi bekliyor — BLOCKED)
GEOCODING CACHE = KAPALI
DEMO VERİSİ = DEĞİŞMEDİ (24/24 sınırlarla tutarlı), admin@mail.com KORUNDU
HAZARDS KONUM SIZINTISI = AÇIK (Elif kapsamı, dokunulmadı)
PAKET 4 = BAŞLANMADI
COMMIT / PUSH = NOT DONE
```
