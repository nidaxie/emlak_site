# YUVA — FAZ 6 / Paket 1: Deprem Verilerinin Temini, Ön İşlenmesi ve Veritabanı Entegrasyonu

Tarih: 18 Aralık 2026 (kalan teknik kontrollerle aynı gün güncellendi, bkz.
§31) · Branch: `feature/deprem-guvenli-muhit` @ `d877c0d` · Commit/push
yapılmadı.

Bu belge, bitirme projesi raporunun **Veri Toplama** ve **Veri Ön İşleme**
bölümlerine kaynak olacak şekilde yazıldı. Her sayı bu çalışmada gerçekten
ölçüldü. Ölçülmeyen veya doğrulanamayan konular açıkça belirtildi.

**Kısa sonuç:**

- **Zaman hatası düzeltildi.** AFAD kataloğundaki 391.246 kaydın zamanı UTC'den
  4–6 saat ileriydi (Türkiye saat farkı iki kez uygulanmıştı). Zamanlar ham
  metinden yeniden hesaplandı; önceki değerler ayrı bir sütunda korunuyor.
- **Aynı depremler tekilleştirildi.** AFAD ve USGS'te aynı depreme ait 4.557
  kayıt çifti, veriden kalibre edilen eşiklerle eşleştirildi. 405.704 kaynak
  kaydından 401.133 tekil deprem olayı elde edildi. Hiçbir kayıt silinmedi.
- **Tehlike haritası eklendi.** AFAD Türkiye Deprem Tehlike Haritası'nın resmî
  parametre dosyası temin edildi; 14.036 noktada 16 parametre yüklendi.
  Konum sorgusu resmî servisle doğrulandı: medyan hata %0,32, en büyük hata %3,5.
- **Mevcut veri korundu.** Kullanıcı, ilan, proje, favori, profil ve Güvenli
  Muhit verileri bayt düzeyinde aynı kaldı.
- **Canlıya alındı.** API imajı yeniden derlendi; `localhost:3002` artık her
  depremi bir kez sayıyor (Karatay ilanı 10 km: 57 kayıt → 54 olay).
- **Referans zemin doğrulandı.** TDTH değerleri jenerik kaya zemin için
  (Vs30 = 760 m/s); kaynak: AFAD portalındaki resmî proje dokümanı.

---

## 1. Çalışmanın amacı

İlan ve konut projelerinin koordinatları için yapılacak deprem tehlike analizine
(Paket 2) güvenilir bir veri altyapısı hazırlamak. Kapsam:

- Mevcut AFAD, USGS ve MTA verilerinin envanteri ve kalite analizi
- AFAD Türkiye Deprem Tehlike Haritası (TDTH) parametrelerinin resmî kaynaktan temini
- Temizleme, standardizasyon, eksik veri yönetimi ve tekrarların tespiti
- AFAD–USGS olay eşleştirmesi ve tekil olay veritabanı
- PostGIS entegrasyonu, indeksleme ve doğrulama

Kapsam dışı (başlanmadı): tehlike puanı, sınıflandırma, makine öğrenmesi,
deprem tahmini, bina/zemin analizi, arayüz.

## 2. Mevcut sistem mimarisi

| Katman | Bileşen |
|---|---|
| Veritabanı | PostgreSQL 16.9 + PostGIS 3.5.2 (Docker, `emlak`) |
| API | NestJS 11 + Prisma 7.10. Hazards modülü ham SQL kullanır |
| Web | React 19 + Vite 7 + Leaflet (FAZ 5 harita altyapısı) |
| Deprem tabloları | `hazard_data_sources`, `earthquake_events`, `fault_segments`, `hazard_location_values`, `property_hazard_assessments`, `hazard_country_boundaries` |
| Hazards API | `GET /hazards/properties/:id` (anonim): en yakın fay, 10/25/50 km bantları, yıllık istatistik, DBSCAN kümeleri |

**Bilinen riskler**

- Hazards tabloları `schema.prisma`'da tanımlı değil. Bu yüzden `prisma migrate
  dev`, reset veya `db push` bu tabloları ve indekslerini silebilir. Bu çalışmada
  yalnız `prisma migrate deploy` kullanıldı (elle yazılmış SQL migration).
- `GET /hazards/properties/:id` anonim erişime açık. İlanın durumunu (ör.
  DRAFT) filtrelemiyor ve koordinat döndürüyor. Bu yetkilendirme açığı Paket 2
  kapsamında düzeltilecek; burada değiştirilmedi (§30).

**Başlangıçta doğrulanan durum**

- Elif'in verisi dev `emlak` veritabanına gerçekten aktarılmış: AFAD 392.246,
  USGS 13.458, MTA 12.965 (aktarım 18.12.2026 09:24 UTC).
- `hazard_location_values` boştu; tehlike haritası verisi yoktu.

## 3. Veri kaynakları ve resmî bağlantılar

| Veri | Kaynak | Bağlantı | Durum |
|---|---|---|---|
| AFAD deprem kataloğu | AFAD Deprem Veri Servisi (CSV dışa aktarımları + API) | `https://servisnet.afad.gov.tr/apigateway/deprem/apiv2/event/filter` (DB'deki kaynak kaydı) | Elif'in arşivinden; dev'de |
| USGS deprem kataloğu | USGS FDSN Event Web Service | `https://earthquake.usgs.gov/fdsnws/event/1/query` | Elif'in arşivinden; dev'de |
| MTA diri fay haritası | MTA Türkiye Diri Fay Haritası (`TDFH_2026.geojson`) | Kaynak URL'si arşivde yok | Elif'in arşivinden; dev'de |
| AFAD TDTH parametreleri | AFAD Türkiye Deprem Tehlike Haritaları portalı | `https://tdth.afad.gov.tr/downloads/parametre.xlsx` | **Bu pakette indirildi** |
| TDTH konum sorgusu (doğrulama) | Aynı portalın sorgu servisi | `https://tdth.afad.gov.tr/api/info` | 30 referans noktası |

## 4. Veri toplama yöntemleri

- **AFAD:** Elif'in toplama yöntemi arşivden ve ham alanlardan yeniden kuruldu.
  - 391.246 kayıt AFAD CSV dışa aktarımlarından geliyor
    (`data.csv`, `data-2.csv`, `data-3.csv`, `data-4.csv`).
  - 1.000 kayıt AFAD API'sinden geliyor (`eventID` 734517–735517 aralığı,
    18–27.11.2026).
  - Her kaydın ham satırı `rawPayload` alanında saklanıyor.
- **USGS:** FDSN GeoJSON yanıtları. Kaynak kaydının metadata'sına göre filtre
  M≥2 ve "Turkey and surrounding area". Ham GeoJSON özellikleri `rawPayload`'da.
- **MTA:** Tek bir GeoJSON dosyası (12.965 nesne; `hasZ: true`, Z=0).
- **AFAD TDTH:** Portalın "Dosya İndir" bölümündeki herkese açık Excel dosyası
  indirildi (18.12.2026 10:58:40 UTC; giriş veya izin gerekmedi).
  - `parametre.xlsx`: 2.932.025 bayt, SHA-256
    `8a51ad4748c453fefa8095fdeda3ef2e45a2e39d96c9d656f8d30ed59c14d90c`.
    Çalışma kitabının son değişikliği 04.01.2018; HTTP `Last-Modified`
    19.04.2018.
  - `harita-kullanim-izni-tr.docx`: kullanım izni başvuru formu, 104.630 bayt.
  - `proje-dokumani.pdf` (75.625.316 bayt): disk alanı açıldıktan sonra
    18.12.2026 12:47 UTC'de indirildi. Referans zemin koşulu buradan
    doğrulandı (§17).
- **TDTH referans değerleri:** Portalın kendi sorgu servisiyle 32 nokta için 16
  katman istendi. 30 nokta yanıtlandı; 2 istek AFAD'ın güvenlik duvarınca
  reddedildi ve tekrar denenmedi. Yanıtlar önbelleğe alındı; adres alanları
  saklanmadı.

## 5. Veri setlerinin kapsamı ve özellikleri

| | AFAD | USGS | MTA | AFAD TDTH |
|---|---:|---:|---:|---:|
| Kayıt | 392.246 | 13.458 | 12.965 segment | 14.036 grid noktası × 16 = 224.576 değer |
| Zaman aralığı (UTC) | 03.01.1990 13:30 – 28.11.2026 20:31 | 10.01.1990 07:50 – 24.11.2026 15:39 | — | Harita: 2018 |
| Enlem / boylam | 34,66–42,53 / 24,03–45,37 | 35,95–41,94 / 25,72–44,76 | 35,88–41,87 / 25,83–44,81 | 34,25–42,95 / 24,55–45,95 |
| Türkiye sınırı dışında | 76.832 (%19,6) | 0 | 364 (açık deniz) | — |
| Büyüklük | 0–7,7 (ort. 2,19, medyan 2,2) | 2,0–7,8 (ort. 3,26, medyan 3,0) | — | — |
| Derinlik (km) | 0–153,3 (ort. 8,17, medyan 7) | 0–159,9 (ort. 10,88, medyan 10) | — | — |

- **MTA öznitelikleri:** 487 farklı fay adı, 375 `FAY_NO`, 396 `SEGMENT_ADI`.
  Diğer alanlar: `AKTIVITE` (H, DYK, K ve birleşimleri), `FAY_TIPI`/`FAY_CESIDI`
  kodları, `KAYMA_TURU`, `KAYNAKCA` (997 segmentte `<Null>`), `SON_DEPREM_*`.
  12.965 geometri bağımsız fay sayısı değildir; aynı fay zonu çok sayıda
  segmentten oluşur (ör. Kuzey Anadolu Fay Zonu 2.892 segment).
- **TDTH grid'i:** 0,1° aralıklı düzenli bir grid. Grid noktaları 0,05 ile
  biten koordinatlarda (ör. 32,55 / 37,85). 215 × 88 = 18.920 hücrelik
  dikdörtgenin 14.036 noktası dolu, yani grid yalnız Türkiye ve yakın çevresini
  kapsıyor.

## 6. Keşifsel veri analizi (EDA)

Betik: `apps/api/prisma/hazard-eda.mjs` (salt okur). Ham çıktılar:
`yuvaveriler/reports/eda-before-elif-source.json` (işlenmemiş kaynak) ve
`eda-after-dev.json`. Grafikler `docs/figures/faz6-paket1/` altında.

**Sütunlar ve veri tipleri** (`earthquake_events`):

| Sütun | Tip | Anlamı |
|---|---|---|
| `externalId` | text | Kaynak olay kimliği |
| `provider` | enum | Kaynak |
| `occurredAt` | timestamp(3), saat dilimsiz | Olay zamanı |
| `latitude`, `longitude` | numeric(9,6) | Koordinat |
| `depthKm` | numeric(8,3) | Derinlik |
| `magnitude` | numeric(4,2) | Büyüklük |
| `magnitudeType` | text | Büyüklük türü |
| `eventType` | text | Olay türü |
| `locationText` | text | Konum açıklaması |
| `rawPayload` | jsonb | Ham kaynak satırı |
| `location` | geography(Point,4326) | Trigger ile koordinattan üretilir |

**Eksik değerler** (ön işleme öncesi):

| Alan | AFAD | USGS |
|---|---:|---:|
| Olay zamanı | 0 | 0 |
| Koordinat | 0 | 0 |
| Büyüklük | 0 | 0 |
| Büyüklük türü | 0 | 0 |
| Derinlik | 1 (%0,0003) | 0 |
| Konum açıklaması | 6 | 0 |
| Olay türü (`eventType`) | 391.246 (%99,7; CSV'de alan yok) | 0 |

**Benzersizlik ve tekrarlar:**

- `externalId` her iki kaynakta da tekil: 392.246 ve 13.458.
- Birebir aynı satırlar (aynı zaman, koordinat, büyüklük ve derinlik): AFAD'da
  14 grupta 28 satır, USGS'te 0.

**Büyüklük türü dağılımı:**

- **AFAD:** ML 227.999, Md 102.110, Ml 56.965, Mw 3.257, MW 1.914, Mwp 1.
  "ML" ve "Ml" aynı türün farklı yazımı.
- **USGS:** md 6.485, ml 4.111, mb 2.270, mwr 275, mww 107, m 87, mwc 87,
  mwb 18, mw 13, ms 5.

**Yıllık dağılım:** ![Yıllara göre](docs/figures/faz6-paket1/yillara-gore-deprem-sayisi.svg)

- AFAD'da 1993'te 1, 1997'de 0 kayıt var. Bu kataloğun bu yıllar için
  toplanmamış olduğunu gösteriyor; deprem olmadığı anlamına gelmiyor.
- AFAD'ın minimum büyüklüğü yıllara göre değişiyor: 2019–2020'de M0'dan, 2021
  sonrasında M2'den başlıyor. 2020'de 31.637 olan kayıt sayısı 2021'de 6.332'ye
  düşüyor. Bu düşüş sismisitedeki bir değişim değil, toplama filtresindeki bir
  değişim.
- USGS 1993–1994'te AFAD boşluğunu kısmen dolduruyor (2.037 ve 2.140 kayıt).

**Diğer dağılımlar:**

- Büyüklük: ![Büyüklük](docs/figures/faz6-paket1/buyukluk-dagilimi.svg)
- Derinlik: ![Derinlik](docs/figures/faz6-paket1/derinlik-dagilimi.svg)
- Coğrafi kapsam:
  ![AFAD kapsam](docs/figures/faz6-paket1/cografi-kapsam-afad.svg)
  ![USGS kapsam](docs/figures/faz6-paket1/cografi-kapsam-usgs.svg)

**Fay geometrileri:**

- Tüm geometriler MultiLineString, SRID 4326 ve geçerli (`ST_IsValid`); boş
  geometri yok.
- Normalize edilmiş WKB özetine göre tekrar eden geometri yok (0 grup).
- Toplam jeodezik uzunluk 28.748,9 km. Segment uzunluğu 17,4 m ile 16,2 km
  arasında, medyan 1.251 m.

## 7. Veri temizleme yöntemleri

İlke: **hiçbir kayıt silinmedi.** Sorunlu kayıtlar `qualityFlags` sütunuyla
işaretlendi. Analiz katmanı bu bayraklara göre filtre uygulayabilir.

| Sorun | Etkilenen | Karar | Gerekçe |
|---|---:|---|---|
| AFAD zamanının 4–6 saat kayık olması | 391.246 | **Düzeltildi** (§9) | Ham metin ve resmî saat dilimi kuralıyla kanıtlanabilir bir hata |
| Birebir tekrar (AFAD) | 14 satır | Tekil olaya bağlandı (`isCanonical=false`) | Aynı olayın iki kopyası |
| Olası kaynak içi tekrar (≤2 sn, ≤10 km) | 799 satır (405 çift) | **İşaretlendi**, birleştirilmedi | Yakın zamanlı gerçek depremler olabilir (artçılar) |
| Düşük konum hassasiyeti (≤1 ondalık) | 806 (791 AFAD, 15 USGS) | İşaretlendi, orijinal korundu | Çoğu 1990'lar; konum hatası ≈ 5–10 km olabilir |
| Büyüklük = 0 | 199 (AFAD) | İşaretlendi (`MAGNITUDE_ZERO`) | Şüpheli yer tutucu değer olabilir; kanıt yok |
| Derinlik = 0 | 171 | İşaretlendi | Sabitlenmiş yüzey çözümü olabilir |
| Derinlik yok | 1 | **Eksik olarak korundu** | Doldurulmadı (§8) |
| Olası sabit derinlik | 142.112 (AFAD 7 km: 132.057; USGS 5/10/33 km: 10.055) | İşaretlendi | Dağılımda keskin yığılma (§10) |
| Bozuk metin (`?` karakteri) | 5.207 (USGS) | **Orijinal hâliyle korundu**, işaretlendi | `?` USGS'in kendi ham yanıtında da var; asıl karakter bilinmiyor, tahmin edilmedi |
| Konum açıklaması yok | 6 | Eksik olarak korundu | — |
| Türkiye sınırı dışında | 76.832 (AFAD) | Bilgi bayrağı, **analizde tutuldu** | Sınır ötesi yakın depremler Türkiye'deki taşınmazları etkileyebilir |
| Geçersiz koordinat / boş geometri | 0 | — | — |
| Geçersiz fay geometrisi | 0 | — | — |

## 8. Eksik veri analizi ve yönetimi

| Kritik alan | Eksik | Yöntem |
|---|---:|---|
| Olay zamanı | 0 | — |
| Koordinat | 0 | — |
| Büyüklük | 0 (+199 sıfır değerli, şüpheli) | Doldurma yok |
| Büyüklük türü | 0 | — |
| Derinlik | 1 | Doldurma yok; `DEPTH_MISSING` bayrağı |
| Fay geometrisi | 0 | — |
| TDTH parametreleri | 0 / 224.576 | — |

- **Problem:** Birkaç kayıtta kritik alan eksik veya şüpheli.
- **Yöntem:** Listeden silme ve ortalama/medyan ile doldurma kullanılmadı.
  Bunun yerine her kayıt işaretlendi.
- **Gerekçe:** Derinliği eksik bir kayıt mesafe ve sayım analizinde hâlâ
  kullanılabilir. Ortalama ile doldurmak derinlik dağılımını yapay olarak
  daraltır.
- **Sınırlılık:** `MAGNITUDE_ZERO` kayıtlarının gerçekten sıfır büyüklükte mi
  olduğu, yoksa eksik değer mi olduğu kaynaktan doğrulanamadı.

## 9. Veri standardizasyonu

### 9.1 Zaman: UTC

- **Problem:** AFAD kayıtlarının `occurredAt` değeri UTC değildi.
  - 6 Şubat 2023 Pazarcık depremini USGS 01:17:34 UTC olarak veriyor.
  - AFAD'ın ham CSV satırında aynı olay `06/02/2023 04:17:32`, yani Türkiye
    yerel saati.
  - Veritabanında ise `07:17:32` olarak duruyordu.
- **Teşhis:** Ham metin ile kayıtlı değer, 391.430 ortak kayıt üzerinde
  karşılaştırıldı. Fark, 391.154 kayıtta o tarihteki `Europe/Istanbul` UTC
  farkına tam olarak eşit (kış +2, yaz/2016 sonrası +3). Yani yerel saat UTC
  sanılıp fark bir kez daha eklenmiş.
- **Kural:**
  - **AFAD CSV:** `GG/AA/YYYY SS:DD:ss` biçimindeki ham metin Türkiye yerel
    saatidir: `to_timestamp(metin) AT TIME ZONE 'Europe/Istanbul'`.
  - **AFAD API (1.000 kayıt):** ISO biçimli ham metin zaten UTC'dir. Hem
    API'de hem CSV'de bulunan 184 olay bunu kanıtlıyor: API zamanı = CSV
    zamanı − 3 saat.
  - **USGS:** Ham `properties.time` epoch milisaniyesidir (UTC). Kayıtlı
    değerle 13.458/13.458 kayıtta milisaniyesine kadar aynı.
- **Uygulama:** Yeni değer `occurredAt`'a yazıldı. Önceki değer
  `occurredAtOriginal`'da, yöntem `timeStandardization`'da saklanıyor.
- **Sonuç:** 391.246 AFAD CSV kaydı 4–6 saat (ortalama 5,557 sa) geri alındı.
  API ve USGS kayıtları değişmedi.
- **Doğrulama:** Düzeltme sonrası AFAD–USGS çekirdek eşleşmelerinde işaretli
  zaman farkının medyanı **−0,2 sn** (4.182 çift). Düzeltme yanlış olsaydı fark
  saatler düzeyinde kalırdı.
- **Sınırlılık:** Yaz saati geçişlerinin ±1 saatlik penceresindeki 83 kayıt
  `TIME_DST_TRANSITION_WINDOW` ile işaretlendi. Geriye alınan saatte yerel
  saat iki farklı ana karşılık gelebilir.

### 9.2 Koordinat ve CRS

- Koordinatlar WGS84 / EPSG:4326, `geography(Point,4326)`.
- `ST_X`/`ST_Y` ile `longitude`/`latitude` 405.704 kaydın hepsinde birebir
  aynı; enlem–boylam sırası doğru.
- MTA GeoJSON dosyasında `crs` üyesi yok; GeoJSON (RFC 7946) varsayılanı
  WGS84'tür. Ek kanıtlar:
  - Koordinatlar 25–45°D / 35–42°K aralığında.
  - Özgün `Shape_Length` özniteliği, derece cinsinden düzlemsel uzunlukla
    medyanda 1,000 oranında örtüşüyor; kaynak CBS katmanı da coğrafi
    koordinattaymış.
- TDTH: boylam/enlem ondalık derece; EPSG:4326 olarak işlendi.

### 9.3 Büyüklük ve büyüklük türü

- `magnitudeTypeStd`: yazımlar birleştirildi (ML/Ml → ML, MW/Mw → MW, md → MD
  vb.).
- `magnitudeFamily`: LOCAL (ML), DURATION (MD), BODY_WAVE (mb), SURFACE_WAVE
  (Ms), MOMENT (Mw, Mwp, Mww, Mwr, Mwc, Mwb), UNSPECIFIED (USGS `m`).
- **Büyüklükler arasında dönüşüm yapılmadı.** Bu veri seti için doğrulanmış
  bir dönüşüm bağıntısı kullanılmadı. ML, Md, mb ve Mw değerleri aynı ölçek
  değildir; karşılaştırma ancak aynı aile içinde anlamlıdır.
- Dağılım: AFAD'da ML %72,6, MD %26,0, MW %1,3. USGS'te MD %48,2, ML %30,5,
  MB %16,9, Mw ailesi %3,7.

### 9.4 Diğer alanlar

- **Kimlik:** Kaynak kimliği (`sourceId` → `hazard_data_sources`) ve olay
  kimliği (`externalId`) değişmedi. Kaynaklar arası ilişki ayrı bir tabloda
  tutuluyor (§12).
- **Derinlik:** km.
- **Konum açıklaması:** Kaynak metni olduğu gibi korundu.

## 10. Aykırı değer analizi

- **IQR tabanlı tespit:**
  - AFAD derinliğinde Q1–Q3 = 6,99–7,11 km. Bu dar aralık nedeniyle IQR üst
    sınırı 7,29 km çıkıyor ve 83.669 kayıt "aykırı" görünüyor.
  - Bunun nedeni, kayıtların %33,7'sinin tam 7,00 km'de yığılması
    (132.057). Bu yığılma büyük olasılıkla sabitlenmiş derinlik çözümleri.
  - Bu nedenle IQR derinlik için uygun bir ölçü değil ve aykırılık kararı
    vermek için kullanılmadı.
  - USGS'te 10 km (8.284), 5 km (1.580) ve 33 km (191) yığılmaları var.
- **Büyüklük:**
  - IQR üst sınırı AFAD'da 4,35, USGS'te 5,2. Bu sınırın üstünde AFAD'da
    1.336, USGS'te 123 kayıt var.
  - Bunlar **gerçek büyük depremler** ve silinmedi (ör. 1999 Düzce M7,2;
    2023 Pazarcık Mw7,7 ve Elbistan Mw7,6).
- **Fiziksel sınırlar:**
  - 300 km'den derin olay yok.
  - Negatif derinlik veya büyüklük yok.
  - 70 km'den derin olaylar AFAD'da 554, USGS'te 55 (Ege ve Kıbrıs yay
    bölgesinde beklenebilir).
- **Karar:** Hiçbir kayıt istatistiksel aykırılık nedeniyle çıkarılmadı. Yalnız
  fiziksel veya kaynak kaynaklı şüpheler işaretlendi (§7).

## 11. Kaynak içi mükerrer kayıt tespiti

- **Problem:** Aynı olay aynı katalogda birden fazla kimlikle bulunabilir.
- **Yöntem:**
  - **(A) Birebir tekrar:** Aynı sağlayıcıda (UTC zaman, enlem, boylam,
    büyüklük, derinlik) beşlisi aynı olan kayıtlar gruplandı. Her grupta bir
    kayıt kanonik kaldı, diğerleri ona bağlandı.
  - **(B) Olası tekrar:** Aynı sağlayıcıda zaman farkı ≤ 2 sn ve mesafe
    ≤ 10 km olan, ama birebir aynı olmayan çiftler. Bunlar yalnız işaretlendi.
- **Gerekçe:** (B) sınıfı gerçek, ardışık depremleri (ana şok ve artçı)
  içerebilir. Kimlikler farklı olduğu için revizyon ilişkisi kaynaktan
  kanıtlanamıyor.
- **Sonuç:**
  - AFAD: 14 birebir grup (28 satır) var; 14 satır bağlandı.
  - AFAD: 405 olası çift (799 satır) var; `POSSIBLE_INTERNAL_DUPLICATE` ile
    işaretlendi.
  - USGS: 0 ve 0.
  - `externalId` tekrarı yok.
  - USGS revizyonları kaynakta tek kimlik altında yayımlandığı için ayrı bir
    revizyon kaydı yok.
- **Sınırlılık:** (B) çiftlerinin kaçının gerçek tekrar olduğu bilinmiyor.
  Paket 2'deki sayımlar bu bayrağı duyarlılık analizi için kullanabilir.

## 12. AFAD–USGS kaynaklar arası olay eşleştirmesi

- **Problem:** Aynı fiziksel deprem iki katalogda farklı kimlik, zaman, konum
  ve büyüklükle yer alıyor. Doğrudan toplamak olayları çift sayar (eski API
  Karatay örneğinde 0–10 km bandında 57 kayıt sayıyordu; bunların 3'ü
  çiftti).
- **Sonuç:**

| Gösterge | Değer |
|---|---:|
| AFAD başlangıç kaydı | 392.246 |
| USGS başlangıç kaydı | 13.458 |
| Kaynak içi bağlanan tekrar | 14 |
| Aday çift (±60 sn, ≤100 km) | 4.972 |
| **Kesin eşleşme (CERTAIN)** | **4.164** |
| **Muhtemel eşleşme (PROBABLE)** | **393** |
| Belirsiz aday çift (AMBIGUOUS, birleştirilmedi) | 21 çift (19 USGS / 21 AFAD olayı) |
| AFAD'la eşleşmeyen USGS olayı | 8.901 |
| **Tekil olay** | **401.133** |

**Örnek doğru eşleşmeler (CERTAIN):**

| AFAD (UTC) | USGS (UTC) | Δt | Mesafe | AFAD M | USGS M |
|---|---|---:|---:|---|---|
| 12.11.1999 16:57:21 Düzce | 16:57:19,55 | 1,45 sn | 5,5 km | 7,2 Md | 7,2 mwc |
| 06.02.2023 01:17:32 Pazarcık | 01:17:34,34 | −2,34 sn | 6,2 km | 7,7 MW | 7,8 mww |
| 06.02.2023 10:24:47 Elbistan | 10:24:48,81 | −1,81 sn | 8,1 km | 7,6 MW | 7,5 mww |

**Öğretici sınır durumları:**

- **1992 Erzincan:** AFAD koordinatı 40,000/40,000 olarak yuvarlanmış
  (`LOW_LOCATION_PRECISION`). Merkezler arası 46,7 km fark var; eşleşme
  PROBABLE (Δt 1,0 sn). Düşük hassasiyetli eski kayıtlarda mesafe toleransının
  neden gerektiğini gösteriyor.
- **AMBIGUOUS örnekleri:**
  - 28.04.1992: Aynı USGS olayına 1 sn arayla iki AFAD adayı (M6,0 ve M5,0)
    düşüyor.
  - 14.01.2001: Δt 0,1 sn, mesafe 1,9 km, ama AFAD M0,0 ile USGS M3,1
    arasında |ΔM| > 1.
  - Bunlar olası yanlış eşleşmelerdir. Otomatik birleştirilmediler ve
    `CROSS_SOURCE_AMBIGUOUS` ile işaretlendiler.
- **USGS'te bulunmayan olay:** 17.08.1999 İzmit ana şoku (AFAD 7,4 Md) Elif'in
  USGS veri setinde yok. USGS kopyası bulunmadığı için eşleşme de yok. Bu, USGS
  toplamasının kapsam eksikliği (§26).

## 13. Eşleştirme algoritması, toleranslar ve gerekçeleri

**Algoritma** (`preprocess-hazard-data.mjs`, `stepCrossSourceMatching`):

1. Her USGS olayı için ±60 sn ve 100 km içindeki AFAD adayları bulunur.
   - Zaman penceresi saniye kovalarında eşitlik birleşimi (hash join) ile
     aranır.
   - Mesafe PostGIS `geography` ile jeodezik olarak hesaplanır.
2. Normalleştirilmiş uzaklık: `skor = √((Δt/5 sn)² + (d/30 km)²)`.
3. Bire bir atama: Çift, hem USGS olayının hem AFAD olayının en iyi adayı
   olmalı (karşılıklı en iyi).
4. Belirsizlik testi: İkinci en iyi adayın skoru en iyinin 1,5 katından küçükse
   eşleşme belirsiz sayılır.
5. Sınıflar:
   - **CERTAIN:** karşılıklı en iyi, |Δt| ≤ 5 sn, d ≤ 30 km, |ΔM| ≤ 1,0,
     belirsiz değil.
   - **PROBABLE:** karşılıklı en iyi, |Δt| ≤ 10 sn, d ≤ 50 km, |ΔM| ≤ 1,0,
     belirsiz değil.
   - **AMBIGUOUS:** pencere içinde olup yukarıdakileri sağlamayan adaylar
     (birleştirilmez).
6. CERTAIN ve PROBABLE çiftlerinde USGS kaydı AFAD kaydına bağlanır
   (`isCanonical=false`, `canonicalEventId=AFAD`).
   - AFAD tercih edilir: Türkiye'deki ulusal ağın kaydıdır ve kapsamı daha
     yoğundur.
   - USGS büyüklüğü ve türü kaybolmaz; kendi satırında ve eşleşme tablosunda
     durur.

**Eşiklerin gerekçesi (veriye dayalı kalibrasyon).** Kataloglar arası
eşleştirme için USGS ComCat/libcomcat belgelerinde doğrulanabilir sayısal bir
varsayılan pencere bulunamadı; kaynak olarak öyle bir sayı gösterilmedi.
Eşikler bu yüzden **zaman kaydırmalı boş model** testiyle veriden belirlendi
(`hazard-match-calibration.mjs`):

- USGS zamanları ±1, ±2, ±3 saat ve ±1 gün kaydırıldı. Bu 8 kaydırmada bulunan
  "eşleşmeler" tesadüfi çakışmadır. Ortalamaları, gerçek verideki aynı pencere
  için beklenen yanlış eşleşme sayısını verir.
- Tahmini yanlış eşleşme oranı = kaydırılmış çift sayısı / gerçek çift sayısı.

| Pencere | Gerçek çift | Tesadüfi (ort.) | Tahmini yanlış oranı |
|---|---:|---:|---:|
| 2 sn, 10 km | 2.260 | 2,75 | %0,12 |
| **5 sn, 30 km** | **4.182** | **16,5** | **%0,39** |
| **10 sn, 50 km** | **4.583** | **39,4** | **%0,86** (yeni eklenen 401 çiftte ≈%5,7) |
| 16 sn, 60 km | 4.689 | 65,1 | %1,39 (yeni eklenen 106 çiftte ≈%24) |
| 60 sn, 100 km | 4.972 | 322 | %6,5 |

- Çekirdek eşleşmeler (5 sn, 30 km) için yüzdelikler:
  - |Δt|: p50 1,1 · p95 3,3 · p99 4,4 sn
  - Mesafe: p50 7,5 · p95 22,8 · p99 28,0 km
  - |ΔM|: p50 0,1 · p95 0,5 · p99 0,8
- Seçilen değerlerin dayanağı:
  - CERTAIN sınırları çekirdek dağılımın p99'unu kapsıyor.
  - PROBABLE sınırı, yeni eklenen çiftlerdeki tahmini yanlış oranının %10'u
    aşmadığı son pencere (16 sn/60 km'de %24'e çıkıyor).
  - |ΔM| ≤ 1,0, çekirdek p99 değeri olan 0,8'in hemen üstünde; farklı büyüklük
    türleri arasındaki olağan farka izin veriyor.
- Grafikler:
  ![Zaman farkı](docs/figures/faz6-paket1/eslestirme-zaman-farki.svg)
  ![Mesafe](docs/figures/faz6-paket1/eslestirme-mesafe.svg)
- **Doğrulama:**
  - Bire bir ihlali yok (bir AFAD veya USGS olayı en fazla bir CERTAIN/PROBABLE
    eşleşmede).
  - CERTAIN sınıfında işaretli Δt ortalaması −0,18 sn.
  - Büyük depremlerde eşleşmeler elle kontrol edildi (§12).
- **Sınırlılık:**
  - Yakın zamanlı farklı depremlerin yanlış birleşmesini karşılıklı en iyi
    kuralı ve belirsizlik testi sınırlıyor, ama tamamen dışlamıyor.
  - PROBABLE sınıfında tahmini yanlış oranı %5,7 düzeyinde.

## 14. Veri entegrasyonu

- **Tekil olay:** `earthquake_events."isCanonical" = true` olan 401.133 satır.
  - Sorgular `WHERE "isCanonical"` ile her fiziksel depremi bir kez sayar.
  - `canonicalEventId` bağlanan kaydı tekil olaya bağlar.
- **Kaynak eşleşmeleri:** `earthquake_event_matches` tablosu.
  - Her satırda AFAD olayı, USGS olayı, sınıf, Δt, mesafe, ΔM, Δderinlik, aday
    sayıları ve yöntem sürümü tutulur.
- **İzlenebilirlik:** Ham satır → `rawPayload`; düzeltme öncesi zaman →
  `occurredAtOriginal`; yöntem → `timeStandardization`, `preprocessingVersion`.
- **Mevcut API'nin güncellenmesi:**
  - `hazards.service.ts` içindeki 5 deprem sorgusuna `"isCanonical"` koşulu
    eklendi.
  - Yeni kod izole bir API sürecinde dev verisine karşı denendi. Karatay
    ilanında 0–10 km bandı 57 kayıttan 54 tekil olaya indi; üç USGS kopyası
    artık AFAD kaydına bağlı.
  - Docker API imajı yeniden derlendi; 3002'de aynı sonuç doğrulandı (§31).
- **Yeni veri eklendiğinde:** Hat tekrar çalıştırılır. Yalnız değişen satırlar
  güncellenir, yeni olaylar eşleştirmeye girer (§23).
- **Türkiye dışı olaylar** elenmedi (76.832 AFAD kaydı bilgi bayrağıyla
  tutuluyor).

### 14.1 405.704 kaynak kaydından 401.133 tekil olaya

Bütün sayılar dev `emlak` veritabanından sorguyla alındı (18.12.2026).
**Hiçbir kayıt silinmedi;** "tekil olmayan" kayıtlar tabloda duruyor ve bir
tekil olaya işaret ediyor (`canonicalEventId`).

| Adım | AFAD | USGS | Toplam |
|---|---:|---:|---:|
| Kaynak kayıtları | 392.246 | 13.458 | **405.704** |
| − Kaynak içi birebir tekrar (14 grup; her grupta 1 kayıt kalır, 1 kayıt bağlanır) | −14 | 0 | −14 |
| − AFAD olayına bağlanan USGS kaydı: CERTAIN | 0 | −4.164 | −4.164 |
| − AFAD olayına bağlanan USGS kaydı: PROBABLE | 0 | −393 | −393 |
| **= Tekil olay** | **392.232** | **8.901** | **401.133** |

Kontrol: 405.704 − 14 − 4.164 − 393 = **401.133**.

**Tekil olayların kaynak bileşimi:**

| Bileşim | Olay |
|---|---:|
| Hem AFAD hem USGS'te kayıtlı (AFAD kaydı tekil, USGS kaydı ona bağlı) | 4.557 |
| Yalnız AFAD | 387.675 |
| Yalnız USGS | 8.901 |
| **Toplam** | **401.133** |

**Tekil sayıma girip ayrıca işaretlenenler** (birleştirilmedi, çünkü kanıt
yetersiz):

- 798 kayıt `POSSIBLE_INTERNAL_DUPLICATE` (aynı kaynakta ≤2 sn ve ≤10 km).
  799 işaretli kaydın 1'i zaten birebir tekrar olarak bağlı.
- 40 kayıt `CROSS_SOURCE_AMBIGUOUS` (21 AFAD + 19 USGS; 21 aday çift).
  - Bu USGS kayıtları tekil olay olarak kalıyor.
  - Gerçekte aynı deprem iseler, tekil sayı en fazla 19 fazla olabilir. Bu,
    toplamın %0,005'i.

**Tutarlılık kontrolleri:**

- Her CERTAIN ve PROBABLE çiftinde USGS kaydı tam olarak eşleştiği AFAD
  kaydına bağlı (4.164/4.164 ve 393/393).
- Bir AFAD olayına en fazla 1 USGS kaydı bağlı.
- AMBIGUOUS çiftlerin hiçbiri bağlanmadı (0/21).
- 14 birebir tekrar 14 ayrı tekil kayda bağlı.

## 15. Konumsal veri ön işleme

| Kontrol | Sonuç |
|---|---|
| SRID | `earthquake_events`, `fault_segments`, `hazard_location_values`: hepsi 4326 |
| Enlem–boylam sırası | Uyumsuz 0 (`ST_X = longitude`, `ST_Y = latitude`) |
| Boş / geçersiz geometri | 0 / 0 (fay); deprem konumu boş 0 |
| Mükerrer fay geometrisi | 0 |
| Geometri onarımı | Gerekmedi, yapılmadı |
| Z boyutu (MTA) | Kaynakta Z=0; 2B'ye indirgenmiş olarak saklı |
| Uzamsal indeksler | `fault_segments_geometry_gist`, `earthquake_events_location_gist`, **yeni** kısmi `earthquake_events_canonical_location_gist`, `hazard_location_values_location_gist` |

## 16. Koordinat dönüşümleri ve mesafe hesaplama

- **Mesafe:** PostGIS `geography` türüyle elipsoit üzerinde (WGS84) jeodezik
  olarak hesaplanır (`ST_Distance`, `ST_DWithin`; metre).
- **Neden derece kullanılmıyor:** 37,9°K'de 1° boylam **87,95 km**, 1° enlem
  **111,00 km**. Düzlemsel `geometry` mesafesi ise her ikisi için **1,000**
  "derece" verir. Bu yüzden derece farkı kilometre olarak kullanılmadı.
- **En yakın fay:**
  1. `geometry <-> nokta` KNN operatörüyle GiST indeksinden en yakın 25 aday
     alınır.
  2. Kesin sıralama bu adaylar üzerinde `geography` mesafesiyle yapılır.
  - 10 örnek konumda sonuç tam tarama ile birebir aynı (§20).
- **Kümeleme:** Mevcut DBSCAN sorgusu EPSG:32636 (UTM 36K) projeksiyonunda
  çalışıyor. Bu çalışmada değiştirilmedi.

## 17. AFAD Deprem Tehlike Haritası veri hazırlama

**Dosya yapısı:**

- Sayfa: "TDTH PARAMETRE DEĞERLERİ", A3:R14039.
- 3 satır başlık: parametre, aşılma olasılığı, yüzde.
- Sütunlar: boylam, enlem, ardından her parametre için 4 düzey.
- **PGV sütunlarının sırası ters** (%68, %50, %10, %2). Ayrıştırıcı sütun
  eşlemesini varsaymıyor; her başlık hücresini doğruluyor ve uyuşmazlıkta
  duruyor.

**Parametreler ve düzeyler** (resmî TDTH arayüzündeki adlarla):

| Düzey | 50 yılda aşılma | Dönüş periyodu |
|---|---|---:|
| DD-1 | %2 | 2475 yıl |
| **DD-2** | **%10** | **475 yıl** |
| DD-3 | %50 | 72 yıl |
| DD-4 | %68 | 43 yıl |

- **Birimler** (portalın açıklama metnine göre): PGA (g), SS (g), S1 (g), PGV
  (cm/sn). Portalda `SS` ve `S1` "harita spektral ivme katsayısı" olarak
  tanımlanıyor.
- **Kalite:** Eksik değer 0, geçersiz/negatif değer 0, tekrar eden grid noktası
  0, grid aralığı 0,1°.
  - **Fiziksel tutarlılık:** Her noktada her parametre için DD-4 ≤ DD-3 ≤ DD-2
    ≤ DD-1 olmalı. İhlal sayısı 0.

**Değer aralıkları:**

| Parametre | Min | Medyan | Ortalama | Maks |
|---|---:|---:|---:|---:|
| PGA DD-2 (g) | 0,061 | 0,255 | 0,276 | 0,811 |
| PGA DD-1 (g) | 0,130 | 0,498 | 0,532 | 1,354 |
| SS DD-2 (g) | 0,134 | 0,591 | 0,647 | 2,005 |
| S1 DD-2 (g) | 0,047 | 0,163 | 0,179 | 0,536 |
| PGV DD-2 (cm/sn) | 3,91 | 14,02 | 16,12 | 69,31 |

**Saklama:**

- `hazard_location_values` tablosuna yazıldı: 224.576 satır; DD düzeyleri
  `returnPeriodYears` ile ayrı tutuluyor.
- Diğer alanlar: `gridCellId` (`32.55_37.85` biçimi), `unit` ve
  `metadata.ddLevel`.
- Değerler 6 ondalığa yuvarlandı (sütun `numeric(12,6)`). Yuvarlama hatası
  ≤ 5·10⁻⁷; resmî servisin 3 ondalığından çok daha hassas.

**Konum sorgusu — yöntem seçimi ve resmî doğrulama:**

- 30 resmî referans noktası kullanıldı: 8'i grid düğümü, 22'si ara nokta
  (Konya, İstanbul, İzmir, Erzincan, Kahramanmaraş, Hatay, Van, Trabzon vb.).
  Toplam 480 parametre karşılaştırması yapıldı.
- **Grid düğümleri:** 112 karşılaştırmada fark ≤ 0,0005, yani yalnız resmî
  servisin 3 ondalık yuvarlaması.
- **Ara noktalar** (368 karşılaştırma; göreli hata):

| Yöntem | Ortalama | Medyan | p95 | Maks | %1 içinde | %3 içinde |
|---|---:|---:|---:|---:|---:|---:|
| En yakın düğüm | %3,17 | %2,06 | %10,75 | %15,67 | %21,7 | %66,3 |
| **Çift doğrusal (bilinear)** | **%0,62** | **%0,32** | **%2,31** | **%3,50** | **%77,4** | **%98,6** |
| Ters mesafe ağırlıklı (p=2) | %1,00 | %0,68 | %3,53 | %6,03 | %63,0 | %93,2 |

- **Karar:** Çift doğrusal enterpolasyon seçildi ve SQL fonksiyonu olarak
  eklendi: `hazard_tdth_value(lon, lat, parametre, dönüş_periyodu)`.
  - Dört komşu düğümden biri yoksa fonksiyon NULL döner; ekstrapolasyon
    yapılmaz. Test: 20°D/37°K → NULL.
  - Konya resmî referansında (32,55 / 37,85) sonuç 0,128288; resmî değer
    0,128 g.
- **Kalan farkın olası nedeni:** Resmî servis değeri bir raster katmanından
  okuyor (GeoServer `tdth:legacy_PGA_475_50`); raster çözünürlüğü ve
  enterpolasyonu bilinmiyor.
- **Parametreler toplanmadı.** PGA, PGV, SS ve S1 ayrı ayrı saklanıyor; tek
  bir puana indirgenmedi.

**Referans zemin koşulu: DOĞRULANDI — jenerik kaya zemin, Vs30 = 760 m/s.**

- **Kaynak:** TDTH portalının "Proje Dokümanı" bağlantısındaki resmî rapor.
  - Künye: *Türkiye Sismik Tehlike Haritasının Güncellenmesi*, UDAP-Ç-13-06,
    Akkar vd., Aralık 2014.
  - Dosya: `raw/afad_tdth/proje-dokumani.pdf`, 75.625.316 bayt, SHA-256
    `c40436ec…030b`, indirme 18.12.2026 12:47 UTC.
- **Okunan ifadeler:**
  - s. 7 (Özet): haritalar "jenerik kaya zemin koşullarına uygun
    (VS30 = 760 m/s)" PGA, PGV ve 0,2 s / 1,0 s spektral ivmeler için
    üretilmiş.
  - s. 15: hesaplar "Türk deprem yönetmeliği referans kaya zemin koşulları
    için (VS30 = 760 m/s)" OpenQuake ile yapılmış.
  - s. 8 (Abstract): yatay bileşen tanımı geometrik ortalama; ifade "generic
    rock site defined by VS30 = 760 m/s".
- **Sonuçları:**
  - Değerler yerel zemin etkisini içermiyor. Yumuşak zeminli bir konumdaki
    gerçek sarsıntı, harita değerinden daha büyük olabilir.
  - Yerel zemin sınıfı (ZA–ZE) ve bina bazlı hesaplar TBDY 2018 kapsamında
    ayrıca yapılır. Bu proje bina veya zemin analizi yapmıyor.
  - TBDY 2018'in yerel zemin katsayılarıyla ilgili metni (Resmî Gazete
    18.03.2018) okunamadı: resmigazete.gov.tr ve mevzuat.gov.tr bu ağdan
    bağlantıyı reddetti. Bu nedenle bu katsayılar raporda kullanılmadı.
- **Dönüş periyotları** (s. 15): 43 yıl (50 yılda %69), 72 yıl (%50),
  475 yıl (%10), 2475 yıl (%2).
  - Excel başlığında 43 yıl için "%68" yazıyor. Poisson varsayımıyla
    1 − e^(−50/43) = %68,7; fark yalnız yuvarlamadan kaynaklanıyor.
  - Veritabanında `exceedancePct50y` için Excel'deki değer (68) korunuyor.
- **Sürüm notu:** Doküman 2014 tarihli proje raporu. Parametre dosyası 2018
  tarihli (TBDY 2018 ile yürürlüğe giren harita). Rapor, haritanın yöntem ve
  koşul belgesi olarak portalda yayımlanıyor.

## 18. Uygulanan algoritmalar ve teknolojiler

| İşlem | Teknik |
|---|---|
| Excel ayrıştırma | Python 3 standart kütüphanesi (`zipfile`, `xml.etree`); başlık doğrulamalı |
| Zaman standardizasyonu | PostgreSQL `to_timestamp` + `AT TIME ZONE 'Europe/Istanbul'` (IANA tz veritabanı) |
| Kaynak içi tekrar | Pencere fonksiyonları (`row_number`, `first_value`); saniye kovası + `ST_DWithin` |
| Eşleştirme | Saniye kovası hash join, jeodezik mesafe, normalleştirilmiş skor, karşılıklı en iyi, belirsizlik oranı |
| Kalibrasyon | Zaman kaydırmalı boş model (Node.js; ikili arama + haversine) |
| Enterpolasyon | Çift doğrusal (SQL fonksiyonu) |
| Uzamsal indeks | GiST (kısmi indeks dahil); KNN `<->` |
| İşlem güvenliği | Tek transaction, REPEATABLE READ, tam içerik md5 parmak izi, ROLLBACK |
| Grafikler | Python standart kütüphanesiyle SVG; doğrulanmış kategorik palet |

Yeni bağımlılık eklenmedi. pandas/GeoPandas kurulu değildi;
`yuvaveriler/.venv` Linux sanal ortamı olduğu için Windows'ta
çalıştırılamıyor.

## 19. Ön işleme öncesi ve sonrası istatistikler (zorunlu tablo)

| Veri kalite göstergesi | Ön işleme öncesi | Ön işleme sonrası | Uygulanan yöntem |
|---|---:|---:|---|
| AFAD kayıt sayısı | 392.246 | 392.246 (392.232 tekil) | Hiçbir kayıt silinmedi; 14 birebir tekrar tekil olaya bağlandı |
| USGS kayıt sayısı | 13.458 | 13.458 (8.901 tekil) | 4.557 kayıt eşleştiği AFAD olayına bağlandı |
| Kaynak içi mükerrer kayıt | 14 birebir (+799 olası) | 0 tekil sayımda; 799 işaretli | Birebir gruplama; olası tekrarlar yalnız işaretlendi |
| Kaynaklar arası eşleşen olaylar | 0 (çift sayım) | 4.557 (4.164 kesin + 393 muhtemel); 21 belirsiz çift | Kalibre eşikler + karşılıklı en iyi + belirsizlik testi |
| Benzersiz deprem olayları | Ayırt edilemiyordu (405.704 kayıt) | **401.133** | `isCanonical` |
| Eksik koordinat | 0 | 0 | — |
| Geçersiz koordinat | 0 (806 düşük hassasiyetli) | 0 (806 işaretli) | Bayrak |
| Eksik büyüklük | 0 (199 sıfır değerli) | 0 (199 işaretli) | Bayrak; doldurma yok |
| Eksik derinlik | 1 | 1 (işaretli) | Eksik olarak korundu |
| UTC dışı zaman | 391.246 (AFAD, +4–6 sa) | 0 | Ham metinden Europe/Istanbul → UTC |
| Geçersiz fay geometrisi | 0 | 0 | `ST_IsValid` |
| Analize uygun fay geometrisi | 12.965 | 12.965 | — |
| AFAD tehlike haritası kayıtları | 0 | 224.576 (14.036 nokta × 16) | Resmî Excel → doğrulamalı ayrıştırma → DB |

## 20. Veri kalitesi ve doğrulama sonuçları

**Ham ve işlenmiş sayılar:** Kayıt sayıları aynı (405.704). Kaynak alanlarının
parmak izi (kimlik, koordinat, büyüklük, derinlik, tür, metin, `rawPayload`)
öncesi ve sonrası birebir aynı. Değişen yalnız zaman ve yeni türetilmiş
sütunlar.

**İlan ve proje koordinatlarıyla uyum (dev):**

| Tür | Konum durumu | Adet | Türkiye içinde | DD-2 PGA var | DD-2 PGA aralığı |
|---|---|---:|---:|---:|---|
| İlan | CONFIRMED | 18 | 18 | 18 | 0,130–0,455 g |
| Proje | CONFIRMED | 6 | 6 | 6 | 0,132–0,459 g |

**Fay mesafesi** (KNN ile tam tarama aynı sonucu verdi):

| Konum | En yakın fay | Mesafe (km) | DD-2 PGA (g) |
|---|---|---:|---:|
| Konya Karatay | Selçuklu Fayı | 6,868 | 0,130 |
| İstanbul Avcılar | Kuzey Anadolu Fay Zonu | 11,365 | 0,522 |
| İzmir Bornova | Bayraklı Fay Zonu | 0,594 | 0,448 |
| Erzincan | Kuzey Anadolu Fay Zonu | 1,909 | 0,601 |
| Van | Beyüzümü Fayı | 4,311 | 0,277 |
| Hatay Antakya | Doğu Anadolu Fay Zonu | 0,759 | 0,447 |
| Ankara Çankaya | Yapracık Fayı | 11,164 | 0,150 |
| Trabzon | Pazaryolu Fayı | 98,261 | 0,199 |
| Antalya | Kemer Fayı | 15,623 | 0,263 |
| Sinop | Erikli Fayı | 23,866 | 0,151 |

**10/25/50 km sayıları** (örnek: Kahramanmaraş merkez):

- 50 km içinde 9.927 kayıt ve 9.814 tekil olay.
- 2000 sonrası: 9.784 olay.
- M≥4: 171 olay; en büyüğü 7,7.
- 10 km'de 81 olay, 25 km'de 1.979 olay.
- Tüm sonuçlar: `hazard-spatial-validation.sql` çıktısı.

**Diğer kontroller:**

- Gelecek tarihli olay 0.
- Standardize edilmemiş zaman 0.
- Kanonik işaretçi hatası 0.
- Bire bir ihlali 0.

## 21. Veritabanı mimarisi ve konumsal indeksleme

Migration `20261218120000_earthquake_preprocessing` yalnız ekleme yapıyor:

**`earthquake_events` yeni sütunları:**

| Sütun | Tür |
|---|---|
| `occurredAtOriginal` | timestamp(3) |
| `timeStandardization` | text |
| `magnitudeTypeStd` | text |
| `magnitudeFamily` | text |
| `qualityFlags` | text[] |
| `isCanonical` | boolean, varsayılan true |
| `canonicalEventId` | uuid, kendine FK, ON DELETE SET NULL |
| `preprocessingVersion` | text |
| `preprocessedAt` | timestamp(3) |

**Yeni indeksler:**

- `earthquake_events_canonical_location_gist` (kısmi GiST, `WHERE "isCanonical"`)
- `earthquake_events_canonical_occurredAt_idx`
- `earthquake_events_canonicalEventId_idx`

**Yeni tablo `earthquake_event_matches`:**

- Enum `EarthquakeMatchClass`.
- İki FK (ON DELETE CASCADE).
- Benzersizlik: (afad, usgs).
- İndeksler: `usgsEventId`, `matchClass`.

**`hazard_location_values`:** (`sourceId`, `gridCellId`, `parameter`,
`returnPeriodYears`) benzersiz indeksi eklendi; idempotent yükleme için.

**Fonksiyon:** `hazard_tdth_value(...)` (STABLE SQL).

**Gereksiz yeni tablo açılmadı:** Tekil olaylar ve TDTH için mevcut tablolar
kullanıldı.

## 22. Performans ölçümleri (EXPLAIN ANALYZE, dev)

| Sorgu | Plan | Süre |
|---|---|---:|
| En yakın fay (KNN) | Index Scan `fault_segments_geometry_gist` | 8,4 ms |
| 50 km içindeki tekil olaylar (Konya) | Bitmap Index Scan, **kısmi** `canonical_location_gist` | 11,6 ms |
| 50 km + tarih + M≥3 (İstanbul) | Kısmi GiST ∧ `magnitude_idx` | 12,4 ms |
| TDTH DD-2 PGA (bilinear) | Fonksiyon | 1,4 ms |
| 18 ilan için DD-2 PGA + en yakın fay | GiST KNN (18 döngü) | 2,8 ms |
| Hazards API (yeni kod, izole) | — | 0,26–0,75 sn / ilan |
| Ön işleme hattı (dev, apply) | Tek transaction | 86,6 sn |
| Tekrar çalıştırma | 0 satır güncellendi | 44 sn |

## 23. Tekrar çalıştırılabilir veri işleme hattı

| Adım | Betik | Girdi → çıktı |
|---|---|---|
| 1 | `yuvaveriler/scripts/tdth_parse.py` | `raw/afad_tdth/parametre.xlsx` → `processed/afad_tdth/*.csv, *.json` |
| 2 | `yuvaveriler/scripts/tdth_reference_check.py [--offline]` | Resmî servis (önbellek) → `reports/tdth-reference-check.json` |
| 3 | `apps/api/prisma/hazard-match-calibration.mjs` | DB (salt okur) → `reports/match-calibration.json` |
| 4 | `npx prisma migrate deploy` | Migration `20261218120000_earthquake_preprocessing` |
| 5 | `apps/api/prisma/preprocess-hazard-data.mjs` | DB → DB (varsayılan dry-run; `--apply --confirm-target=<db>`) |
| 6 | `apps/api/prisma/hazard-eda.mjs` + `scripts/render_eda_charts.py` | DB → `reports/eda-*.json` → `docs/figures/faz6-paket1/*.svg` |
| — | `apps/api/prisma/sql/hazard-spatial-validation.sql`, `hazard-explain.sql` | Doğrulama ve performans |

**Güvenceler:**

- **Dry-run varsayılan.** Tüm hesaplar yapılır ve raporlanır, ardından
  ROLLBACK.
- `emlak_test` hedef olarak reddedilir. `emlak_import_rehearsal` dışındaki her
  hedef `--confirm-target` ister.
- **Tek transaction** (REPEATABLE READ). Korunan 37 tablonun tam içerik md5
  parmak izi önce ve sonra karşılaştırılır. Deprem kaynak alanlarının ayrı
  parmak izi alınır; kayıt sayısı kontrol edilir. Herhangi bir fark → ROLLBACK.
- **İdempotent:** Türetilmiş değerler geçici tabloda hesaplanır; yalnız değeri
  değişen satırlar tek UPDATE ile yazılır. TDTH `ON CONFLICT DO NOTHING`.
  Eşleşmelerde yalnız farklı satırlar silinir/eklenir.
- **Metadata:** `yuvaveriler/metadata/afad-tdth/source.json` (URL, indirme
  zamanı, boyut, SHA-256, lisans notu) ve `tdth_metadata.json` (kayıt
  sayıları, checksum, istatistikler).

**Uygulama sırası:**

1. İzole `emlak_import_rehearsal`'da dry-run → apply → tekrar → geri alma
   testleri.
2. Dev yedeği.
3. Dev'de migrate deploy, dry-run, apply.
4. Dev'de tekrar çalıştırma (dry).

## 24. Veri lisansları ve kaynak atıfları

| Veri | Lisans / koşul | Durum |
|---|---|---|
Araştırma 18.12.2026'da yalnız resmî sayfalardan yapıldı. Bu bölüm hukuki
görüş değildir; kesin karar için kurumların yazılı yanıtı esas alınmalı.

| Veri | Bulunan koşul (kaynak) | Yayın / kullanım için sonuç |
|---|---|---|
| **AFAD TDTH** | Portalda bir lisans metni yok. Portal "Türkiye Deprem Tehlike Haritası Kullanım İzni İçin Başvuru Formu" sunuyor. Formda kişisel bilgiler, "Dergi/Kitap/Konferans Adı", "Çalışmanızın Başlığı" ve imza alanları var (`harita-kullanim-izni-tr.docx`, metni okundu). | Harita verisinin tez, makale veya kitapta yayımlanması için AFAD'a bu formla **başvurulmalı**. Formun izin koşulları metninde yazmıyor; başvuru sonucu belirleyici. |
| **AFAD deprem kataloğu** | `deprem.afad.gov.tr` ve `/event-catalog` sayfaları yalnız JavaScript ile içerik gösteriyor; kullanım koşulu metni okunamadı. `www.afad.gov.tr` TLS sertifika hatası verdi. | **DOĞRULANAMADI.** Varsayımda bulunulmadı. Koşulların AFAD'dan yazılı olarak öğrenilmesi gerekiyor. |
| **USGS (ComCat / FDSN)** | usgs.gov "Copyrights and Credits": USGS tarafından üretilen veriler ABD kamu malı (Public Domain). "Acknowledging or Crediting USGS": atıf rica ediliyor; ücretsiz kullanımda örnek ifade "(ürün/veri adı) courtesy of the U.S. Geological Survey". | Kullanım ve yayın serbest; **atıf yapılmalı**. ComCat'te diğer ağlardan gelen katkı verilerinin durumu bu sayfalarda ayrıca belirtilmiyor (doğrulanmadı). |
| **MTA Türkiye Diri Fay Haritası** | Yerbilimleri Portalı "Yasal Uyarı" sayfasına göre: veriler "her hakkı saklıdır"; ticari amaçla kullanılamaz; değiştirilemez; kaynakça belirtilmeden kullanılamaz; MTA'nın yazılı izni olmadan çoğaltılamaz, dağıtılamaz, basılamaz veya yayımlanamaz; resmî belge niteliği taşımaz. 2026 fay portalı (tdfh.mta.gov.tr) "Her Hakkı Saklıdır © MTA 2026" ibaresi ve resmî künye veriyor. | **En kısıtlayıcı kaynak.** Ham fay verisinin dağıtımı, yayımlanması ve ticari bir uygulamada gösterimi için **MTA'dan yazılı izin gerekiyor**. Künye zorunlu (aşağıda). Akademik kullanım için ayrı bir istisna yazılmamış. |
| OSM (Güvenli Muhit) | ODbL-1.0 | Değişmedi |

**MTA'nın resmî künyesi** (tdfh.mta.gov.tr):

> Elmacı, H., Kürçer, A., Özalp, S., Altuntaş, G., Avcı, H.O., Aydoğan, H.,
> Yüce, A.A., Öztürker, A.R., Karayazı, O., Bayrak, A., Özdemir, E., Çal, Ç.,
> Güven, C., Yalvaç, O., 2026. Türkiye Diri Fay Haritası. Maden Tetkik ve
> Arama Genel Müdürlüğü, Özel Yayın Serisi-60. ISBN: 978-625-8107-74-6.
> Ankara-Türkiye.

Not: Elif'in fay dosyası (`TDFH_2026.geojson`) bu haritanın sayısal verisi
gibi görünüyor, ancak dosyanın MTA'dan hangi yolla ve hangi izinle alındığı
arşivde kayıtlı değil.

**Proje için gereken adımlar** (kullanıcı tarafından yapılmalı):

1. MTA'ya yazılı izin başvurusu.
2. TDTH için AFAD kullanım izni formu.
3. AFAD deprem kataloğu koşullarının sorulması.
4. USGS için atıf satırının eklenmesi.

Bu izinler alınana kadar fay ve tehlike verisi yalnız yerel geliştirme
ortamında kullanılmalı.

## 25. Karşılaşılan sorunlar ve çözümleri

| Sorun | Çözüm |
|---|---|
| AFAD zamanlarının 4–6 saat kayık olması | Ham metinden yeniden hesaplandı; eski değer saklandı (§9.1) |
| Node `pg` saat dilimsiz zamanı yerel saat sanıyor | Betiklerde `timestamp` metin olarak okunuyor (`setTypeParser(1114)`) |
| Zaman penceresi sorgusunda planlayıcının 10 km GiST indeksini seçmesi (dakikalar sürdü) | Saniye kovası eşitlik birleşimi (hash join); adım 9 sn |
| Konteynerde `/dev/shm` 64 MB; paralel sorgu hatası | Hatta paralel sorgu kapatıldı |
| Çok adımlı UPDATE'lerin tabloyu şişirmesi (disk) | Tek UPDATE tasarımı; `VACUUM` |
| **Host disk alanı:** C: sürücüsünde 4,0 GB → 0,20 GB boş | Geçici DB'ler silindi, build cache temizlendi, Docker diskinde `fstrim` çalıştırıldı → **4,77 GB** boş (§31) |
| AFAD güvenlik duvarı 2 sorguyu reddetti | Tekrar denenmedi; 30 nokta yeterli |
| USGS ComCat eşleştirme penceresi doğrulanamadı | Eşikler veriden kalibre edildi (§13) |

## 26. Veri setlerinin bilimsel sınırlılıkları

- **Tamlık eşiği değişken.** AFAD'ın minimum büyüklüğü yıllara göre değişiyor
  (2021 sonrası M≥2). 1993 ve 1997 neredeyse boş. Yıllık sayılardaki
  değişimler gözlem ve toplama kapasitesini de yansıtıyor; **daha az kayıt,
  daha düşük tehlike demek değildir.**
- **Büyüklük türleri karışık.** ML, Md, mb ve Mw aynı ölçek değil. Dönüşüm
  yapılmadı. Büyüklük eşikli sayımlar tür ailesine göre yorumlanmalı.
- **Artçılar silinmedi.** 2023 yılında 24.887 tekil olay var; bunların büyük
  bölümü 6 Şubat dizisinin artçıları. Artçı ayıklama (declustering)
  uygulanmadı. Bağımsız bir sismik analiz için ayrıca değerlendirilmeli.
- **USGS kapsamı eksik.** 1999 İzmit ana şoku veri setinde yok. Eksik USGS
  kayıtları tahminle veya başka kaynaktan habersiz tamamlanmadı. Elif'in USGS
  toplamasının sorgu parametreleri bilinmediği için kapsam bir sınırlılık
  olarak belgelendi.
- **AFAD staging farkı.** Staging'de 416.795, ana katalogda 392.246 kayıt var.
  - 391.430 kayıt ortak; 816 kayıt yalnız API'den geliyor.
  - 25.365 staging kaydı ana katalogda yok. Düzeltilmiş zamanla kontrol
    edildiğinde bunlardan yalnız **1**'inin ana katalogda ikizi var (≤2 sn,
    ≤10 km); yani tekrar kayıt değiller.
  - 3.813'ü ana kataloğun coğrafi kutusunun dışında; olası neden bölge
    filtresi.
  - Kalan **21.552 kaydın elenme nedeni belirlenemedi.** Hatalı sayılmadılar
    ve aktarılmadılar. Ham hâlleri
    `raw/earthquakes/afad/afad_raw_import_stage.csv` dosyasında duruyor.
    Silinen `emlak_elif_import` staging tablosu bu dosyayla birebir aynıydı
    (§31).
  - Bu kayıtlar tahminle tamamlanmadı; veri setinin bir sınırlılığı olarak
    kabul edildi. Elif'in filtreleme kuralı öğrenilirse yeniden
    değerlendirilebilir.
- **Eşleştirme belirsizliği.** PROBABLE sınıfında tahmini yanlış eşleşme oranı
  %5,7; 21 aday çift belirsiz.
- **TDTH.**
  - Değerler referans kaya zemin içindir (Vs30 = 760 m/s; proje dokümanı
    s. 7, 15); yerel zemin etkisini içermez.
  - Haritanın dayandığı proje raporu 2014 tarihli. Parametre dosyası 2018
    tarihli. Haritanın daha yeni bir revizyonu bu çalışmada aranmadı.
  - Ara noktalarda enterpolasyon hatası medyan %0,3, en fazla %3,5.
  - 0,1° grid (≈9–11 km) mahalle ölçeğinde ayrıntı vermez.
- **MTA.**
  - Segment sayısı fay sayısı değildir.
  - `UZUNLUK` özniteliğinin birimi belirsiz (jeodezik uzunlukla oranı medyanda
    0,026); kullanılmamalı.
  - 997 segmentte kaynakça boş.
  - MTA Yerbilimleri Portalı'na göre veriler "resmî belge niteliği taşımaz" ve
    mühendislik çalışmalarında yerinde jeolojik etüt gerekir. Fay mesafesi
    yalnız bilgi amaçlı bir göstergedir.

## 27. Test sonuçları

| Test | Sonuç |
|---|---|
| Prova DB: dry-run → apply | ok; 74 sn |
| **İdempotency:** prova ve dev'de ikinci çalıştırma | 0 satır güncellendi, 0 eşleşme, 0 TDTH satırı eklendi |
| **Rollback (hata):** prova; trigger'ın SQL hatası vermesi | COMMIT yok; `cities` md5 aynı |
| **Rollback (bütünlük):** prova; güncelleme sırasında `cities` tablosunu değiştiren trigger | "Korunan tablonun içeriği değişti: cities"; COMMIT yok; bayatlatılan 10 satır olduğu gibi kaldı. Trigger kaldırıldıktan sonra onarım tam 10 satır güncelledi |
| Dev dry-run ile prova sonuçlarının karşılaştırması | Birebir aynı |
| Dev apply | ok; COMMIT; 86,6 sn |
| `prisma validate` | geçerli |
| `prisma migrate status` (dev) | 28 göç; güncel |
| API unit | 28 suite, 231/231 |
| API E2E (`emlak_test`, migration uygulandıktan sonra) | 17 suite, 192/192 |
| API build | geçti |
| API lint (`src`) | 1 hata, **önceden var** (`hazards.service.ts:103`). Yeni `.mjs` betikleri projenin lint kapsamında değil (diğer prisma betikleri gibi); Prettier ve `node --check` geçti |
| 3002 regresyon | health 200; ilan, proje ve harita API'leri 200; `/ilanlar` ve `/konut-projeleri` harita görünümleri Leaflet, karo ve işaretçilerle açıldı; Hazards API eski kodla 200 (3 ilan); geçersiz UUID 400; anonim admin uçları 401 |
| Yeni Hazards kodu (izole API, dev verisi, yalnız GET) | 3 ilanda 200; tekil sayım; olmayan ilan 404 |
| **3002, yeniden derlenen imaj** | health 200; 28 göç, bekleyen yok; geo kurulum READY. Hazards 3 ilanda 200; sonuçlar izole testle birebir aynı (bantlar ve yıllık istatistik). Karatay 10 km: 57 → 54, Meram: 85 → 84, Yağcılar ilanı 25 km: 4.300 → 4.146. İlan, proje ve harita API'leri 200; web 200; geçersiz UUID 400; olmayan ilan 404; anonim NI 401 |
| Dev veri bütünlüğü | Tam içerik md5: kullanıcı, ilan, proje, favori, profil, başvuru, dosya, audit, oturum, katalog, mahalle, sınır, POI dahil **tüm tablolar aynı**. Değişen yalnız `_prisma_migrations` (+1 göç), `earthquake_event_matches`, `hazard_location_values`. Testlerden sonra da aynı |

Web uygulamasında kod değişmedi; web build bu pakette tekrarlanmadı.

## 28. Değiştirilen dosyalar ve migration'lar (commit edilmedi)

**Yeni dosyalar:**

- `apps/api/prisma/migrations/20261218120000_earthquake_preprocessing/migration.sql`
- `apps/api/prisma/preprocess-hazard-data.mjs`
- `apps/api/prisma/hazard-eda.mjs`
- `apps/api/prisma/hazard-match-calibration.mjs`
- `apps/api/prisma/sql/hazard-spatial-validation.sql`
- `apps/api/prisma/sql/hazard-explain.sql`
- `yuvaveriler/scripts/tdth_parse.py`
- `yuvaveriler/scripts/tdth_reference_check.py`
- `yuvaveriler/scripts/render_eda_charts.py`
- `yuvaveriler/metadata/afad-tdth/source.json`
- `yuvaveriler/metadata/afad-tdth/tdth_metadata.json`
- `docs/figures/faz6-paket1/*.svg` (7 grafik)
- Bu rapor

**Değiştirilen dosyalar:**

- `apps/api/src/modules/hazards/hazards.service.ts`: 5 sorguya `"isCanonical"`
  koşulu.
- `yuvaveriler/README.md`: işlem hattı bölümü.
- `yuvaveriler/processed/README.md`

- `yuvaveriler/reports/faz6-paket1/*.txt`: konumsal doğrulama ve EXPLAIN
  çıktıları (gizli değer içermez).

**Git dışı yerel dosyalar:**

- `yuvaveriler/raw/afad_tdth/`: xlsx, docx, `proje-dokumani.pdf` (75,6 MB),
  30 referans yanıtı.
- `yuvaveriler/processed/afad_tdth/`
- `yuvaveriler/reports/*.json`, `yuvaveriler/reports/faz6-paket1/pp-*.json`
  (hattın her çalıştırmasının raporu)
- `docker-data/backups/emlak-pre-faz6-paket1-20261218-145402.dump`
  - 131.478.863 bayt.
  - SHA-256 `843f23f511aa0f2b8a956583f22a83d13f161e2f73f31964ce16e9802389c1eb`.
  - `pg_restore` ile 46 tablo verisinin tamamı okundu.

**Veritabanları:**

- `emlak`: migration ve ön işleme uygulandı.
- `emlak_test`: yalnız migration uygulandı.
- `emlak_import_rehearsal`: prova; doğrulamadan sonra **silindi** (§31).
- `emlak_elif_import`: yalnız okundu; doğrulamadan sonra **silindi** (§31).

## 29. Paket 2 için hazırlanan analiz altyapısı

| Değişken | Kaynak / sorgu |
|---|---|
| En yakın diri fay ve mesafesi | `fault_segments` + GiST KNN + `geography` mesafesi |
| Yarıçap (10/25/50 km) içindeki tekil olay sayısı | `earthquake_events WHERE "isCanonical" AND ST_DWithin(...)`; kısmi GiST |
| Tarih aralığına göre sayım | `occurredAt` artık UTC; kısmi indeks `canonical_occurredAt_idx` |
| Büyüklük dağılımı, en büyük deprem | `magnitude` + `magnitudeFamily` (aile bazında karşılaştırma) |
| Derinlik dağılımı | `depthKm` + `DEPTH_POSSIBLY_FIXED` bayrağı (duyarlılık analizi) |
| DD-2 PGA | `hazard_tdth_value(lon, lat, 'PGA', 475)` |
| Diğer resmî parametreler | Aynı fonksiyon: PGA, PGV, SS, S1 × 2475/475/72/43 |
| Kaynak ve güncellik | `hazard_data_sources` (4 kaynak: AFAD_EVENT_API, USGS_EARTHQUAKE_API, MTA_TDFH_2026, AFAD_TDTH_2018); `preprocessingVersion` |
| Kalite filtresi | `qualityFlags` (ör. `MAGNITUDE_ZERO`, `CROSS_SOURCE_AMBIGUOUS`) |

Nihai tehlike puanı, sınıflandırma veya arayüz geliştirilmedi.

## 30. Sonuç ve açık kalan işler

**Açık işler** (teknik olanlar tamamlandı; kalanlar dış izin veya bilgi
gerektiriyor):

1. **Yayın izinleri:**
   - MTA'dan yazılı izin
   - AFAD TDTH kullanım izni formu
   - AFAD deprem kataloğu koşulları (§24)
2. **Hazards yetkilendirme açığı** (Paket 2): anonim uç nokta durum filtresi
   uygulamıyor ve koordinat döndürüyor.
3. **AFAD staging'deki 21.552 kaydın elenme nedeni** ve **USGS toplama
   parametreleri:** Elif'ten istenmeli. Bunlar tahminle tamamlanmadı (§26).
4. **İsteğe bağlı disk sıkıştırması:** Docker sanal diskinin tam
   sıkıştırılması yönetici yetkisi ve Docker'ın durdurulmasını gerektiriyor
   (§31.3). Şu an gerekli değil.
5. Commit/push yapılmadı.

```
CURRENT SYSTEM ANALYSIS = PASS

AFAD DATA INVENTORY = PASS
USGS DATA INVENTORY = PASS
MTA DATA INVENTORY = PASS
AFAD HAZARD MAP ACQUISITION = PASS

EXPLORATORY DATA ANALYSIS = PASS
DATA CLEANING = PASS
MISSING DATA HANDLING = PASS
DATA STANDARDIZATION = PASS
OUTLIER ANALYSIS = PASS
SOURCE INTERNAL DEDUPLICATION = PASS
AFAD-USGS EVENT MATCHING = PASS
UNIQUE EARTHQUAKE DATABASE = PASS
DATA INTEGRATION = PASS
GEOSPATIAL PREPROCESSING = PASS
FAULT GEOMETRY VALIDATION = PASS
HAZARD MAP PREPROCESSING = PASS
HAZARD PARAMETER VALIDATION = PASS

RAW DATA PRESERVED = PASS
REPRODUCIBLE DATA PIPELINE = PASS
DATA QUALITY REPORT = PASS
ACADEMIC PREPROCESSING DOCUMENTATION = PASS

POSTGIS INTEGRATION = PASS
SPATIAL QUERY VALIDATION = PASS
SPATIAL INDEXES = PASS
QUERY PERFORMANCE = PASS
PROPERTY AND PROJECT LOCATION COMPATIBILITY = PASS

DATABASE MIGRATION = PASS
IMPORT IDEMPOTENCY = PASS
TRANSACTION AND ROLLBACK = PASS
EXISTING DEVELOPMENT DATA PRESERVED = PASS
NEIGHBORHOOD INTELLIGENCE DATA PRESERVED = PASS
REGRESSION TESTS = PASS
BUILD = PASS
DOCKER = PASS

FAZ 6 PAKET 1 = PASS
FAZ 6 PAKET 2 = READY
```

**Durum gerekçeleri:**

- **MTA DATA INVENTORY = PASS:** Geometri ve öznitelik envanteri tam.
  Kullanım koşulları araştırıldı ve kısıtlayıcı (§24). Bu bir izin konusu,
  envanter eksikliği değil. `UZUNLUK` özniteliğinin birimi belirsiz;
  kullanılmıyor.
- **HAZARD PARAMETER VALIDATION = PASS:** Sayısal doğrulama 30 resmî noktada
  geçti. Referans zemin (Vs30 = 760 m/s) ve dönüş periyotları resmî proje
  dokümanından doğrulandı. TBDY'nin yerel zemin katsayıları okunamadı; bu
  pakette kullanılmıyor.
- **BUILD = PASS:** API build geçti; Docker API imajı derlendi. Web kodu
  değişmediği için web build tekrarlanmadı.
- **DOCKER = PASS:** API, web ve postgres sağlıklı. Yeni imaj 3002'de tekil
  sayımı döndürüyor.
- **FAZ 6 PAKET 1 = PASS:** Veri hazırlama, ön işleme, entegrasyon ve canlıya
  alma tamamlandı ve doğrulandı. Yayın izinleri (MTA/AFAD) teknik bir eksik
  değil, kullanıcının yapacağı dış başvurulardır. İzinler gelene kadar veri
  yalnız yerel geliştirmede kullanılmalı.
- **FAZ 6 PAKET 2 = READY:** Analiz motorunun ihtiyaç duyduğu tüm değişkenler
  dev veritabanında sorgulanabilir ve doğrulandı. Paket 2'ye başlanmadı.
  Yetkilendirme açığı Paket 2'nin ilk işi olarak duruyor.

## 31. Kalan teknik kontroller ve temizlik kaydı (18.12.2026)

### 31.1 Silmeden önce yapılan doğrulamalar

| Kontrol | Sonuç |
|---|---|
| Orijinal ZIP (`yuvaveriler/tumveriler.zip`) | 895.640.012 bayt; SHA-256 manifest ile aynı (`976da511…89e5`) |
| Açılmış ham dosyalar | Manifestteki 18 dosyanın 18'i checksum ile aynı; eksik 0, bozuk 0 (2 kayıt arşivde ayrı dosya değil) |
| Elif'in tam yedeği (`yuvaveriler/backups/yuva_full_backup_20261217.dump`) | SHA-256 manifest ile aynı; `pg_restore -l` → 47 tablo verisi okunuyor |
| Dev yedekleri (`emlak-pre-faz6-paket1-…`, `emlak-pre-elif-import-…`) | İkisi de 46 tablo verisiyle okunuyor |
| `emlak_elif_import.afad_csv_import_stage` ↔ `raw/earthquakes/afad/afad_raw_import_stage.csv` | 416.795 = 416.795 satır; (event_id, tarih, büyüklük) içerik md5'i aynı (`71145bf9…7a43`) |
| `emlak_elif_import` geri kalanı | Elif'in yedeğinden yüklenmişti; yedek sağlam |
| `emlak_import_rehearsal` | Prova kopyası; içindeki tüm veri dev `emlak`'ta da var |
| Açık bağlantı | İki veritabanında da 0 |

Silme işlemi yalnız `DROP DATABASE emlak_elif_import` ve
`DROP DATABASE emlak_import_rehearsal` komutlarıyla yapıldı. `emlak` (1.532 MB;
405.704 deprem kaydı, 19 kullanıcı) ve `emlak_test` (36 MB) olduğu gibi
duruyor. Docker volume'leri, ham dosyalar, ZIP ve yedeklere dokunulmadı.

Not: Aktarım betiği (`import-elif-datasets.mjs`) yeniden çalıştırılmak
istenirse, kaynak veritabanı Elif'in yedeğinden yeniden kurulmalı. Ön işleme
hattında varsayılan prova hedefi (`emlak_import_rehearsal`) de yeniden
oluşturulmalı.

### 31.2 Disk alanı (gerçek C: boş alanı, bayt)

| An | Boş alan |
|---|---:|
| Temizlik öncesi | 195.858.432 (≈0,20 GB) |
| İki geçici DB silindikten sonra | 196.169.728 (değişmedi: alan Docker sanal diskinin içinde serbest kaldı) |
| `docker builder prune` sonrası (18,57 GB build cache) | değişmedi (aynı neden) |
| Docker diskinde `fstrim` sonrası | 4.767.436.800 (≈4,77 GB) |
| API imajı derlenip başlatıldıktan sonra | 4.768.882.688 (≈4,77 GB) |

**Docker kullanımı:**

- Build cache 31,42 GB'tan 12,85 GB'a indi. Kalan kısım kullanımda olduğu
  için Docker tarafından "geri alınabilir" sayılmıyor.
- İmajlara ve volume'lere dokunulmadı.

### 31.3 Docker sanal diskinin küçültülmesi: yöntem ve karar

**Mevcut yapılandırma:**

- Docker Desktop 4.87.0, WSL 2.7.12 arka ucu.
- Veri diski `%LOCALAPPDATA%\Docker\wsl\disk\docker_data.vhdx` (dosya boyutu
  49,48 GB, sparse bayrağı kapalı).
- Hyper-V PowerShell modülü (`Optimize-VHD`) kurulu değil.

**Belgelerde bulunanlar:**

- Docker Desktop belgeleri WSL 2 diskini küçültmeyi anlatmıyor.
- Microsoft'un WSL disk sayfası yalnız diski büyütmeyi anlatıyor; işlem için
  `wsl --shutdown` ve yönetici yetkisiyle diskpart gerekiyor.
- Microsoft'un sayfasına göre disk küçültme "çok daha karmaşık" bir işlem.
- `.wslconfig` `sparseVhd` ayarı yalnız yeni oluşturulan disklere uygulanıyor.

**Uygulanan yöntem:**

- Docker'ın Linux tarafındaki veri diskinde `fstrim` çalıştırıldı:
  `wsl -d docker-desktop -u root fstrim -av`.
- Bu komut yalnız dosya sisteminin boş bloklarını sanal diske "kullanılmıyor"
  olarak bildirir. Veriyi değiştirmez; Docker'ı veya konteynerleri
  durdurmaz; yönetici yetkisi istemez.
- Windows bu blokları geri aldı: dosyanın görünen boyutu aynı kaldı, ama
  diskte kapladığı alan azaldı ve C: boş alanı 4,57 GB arttı.

**Yapılmayan (riskli) yöntem:**

- Tam sıkıştırma için Docker Desktop kapatılmalı ve `wsl --shutdown`
  çalıştırılmalı. Bu, başka projelerin konteynerlerini de (ör.
  tahsilat-panel MongoDB) durdurur.
- Ardından yönetici yetkili bir komut isteminde diskpart çalıştırılmalı:
  `select vdisk file=…docker_data.vhdx`, `attach vdisk readonly`,
  `compact vdisk`, `detach vdisk`.
- Bu komutlar bu çalışmada okunan resmî sayfalarda yer almıyor.
- İşlem yarıda kesilirse sanal disk zarar görebilir.
- Şu anki 4,77 GB boş alan derleme için yeterli olduğundan yapılmadı. Gerekirse
  önce `emlak` yedeği alınmalı ve kullanıcı tarafından yönetici olarak
  çalıştırılmalı.

### 31.4 API imajı ve 3002 doğrulaması

- `docker compose build api` başarılı oldu, ardından `docker compose up -d api`
  ile konteyner yeniden başlatıldı. Başlangıçta 28 göç bulundu, bekleyen
  yoktu; geo kurulum READY.
- Mükerrer sayım sorunu çözüldü. Karatay ilanı çevresinde 10 km içinde:
  - 57 ham kayıt var; 54'ü tekil, 3'ü AFAD kaydına bağlı USGS kopyası.
  - API artık 54 döndürüyor (AFAD 53 + yalnız USGS'te olan 1 olay).
- Diğer iki ilanın sonuçları §27'de. Üç ilanda da sonuçlar izole testle
  birebir aynı.

### 31.5 TDTH referans zemin ve lisans araştırması

- **Referans zemin:** §17'de.
- **Lisanslar:** §24'te.
- **Okunamayan kaynaklar:**
  - Resmî Gazete ve mevzuat.gov.tr bağlantıyı sıfırladı (TBDY 2018 metni).
  - `www.afad.gov.tr` TLS sertifika hatası verdi.
  - `deprem.afad.gov.tr` içeriği yalnız JavaScript ile yükleniyor.

## Kaynakça (bu çalışmada incelenenler)

1. AFAD, Türkiye Deprem Tehlike Haritaları portalı — yardım ve açıklama
   metinleri, "Bilgi Al" paneli (DD-1…DD-4 dönüş periyotları, TBDY 2018
   tasarım spektrumu seçenekleri). https://tdth.afad.gov.tr/ (erişim
   18.12.2026)
2. AFAD, TDTH parametre değerleri, `parametre.xlsx`.
   https://tdth.afad.gov.tr/downloads/parametre.xlsx (erişim 18.12.2026)
3. AFAD, Türkiye Deprem Tehlike Haritası Kullanım İzni İçin Başvuru Formu,
   `harita-kullanim-izni-tr.docx`. https://tdth.afad.gov.tr/downloads/harita-kullanim-izni-tr.docx
4. AFAD, TDTH konum sorgu servisi (`/api/info`), 30 referans noktası.
5. USGS, ANSS Comprehensive Catalog (ComCat) ve olay alanı tanımları.
   https://earthquake.usgs.gov/data/comcat/ ;
   https://earthquake.usgs.gov/data/comcat/data-eventterms.php
6. USGS, FDSN Event Web Service belgeleri.
   https://earthquake.usgs.gov/fdsnws/event/1/
7. Elif'in arşivi: AFAD CSV dışa aktarımları, USGS GeoJSON yanıtları, MTA
   `TDFH_2026.geojson` (`yuvaveriler/raw/`).
8. Akkar, S., Eroğlu Azak, T., Çan, T., Çeken, U., Demircioğlu, M.B.,
   Duman, T., Ergintav, S., Kadirioğlu, F.T., Kalafat, D., Kale, Ö.,
   Kartal, R.F., Kılıç, T., Özalp, S., Şeşetyan, K., Tekin, S., Yakut, A.,
   Yılmaz, M.T., Zülfikar, Ö. (2014). *Türkiye Sismik Tehlike Haritasının
   Güncellenmesi*, UDAP-Ç-13-06 proje raporu, Ankara. AFAD TDTH portalında
   "Proje Dokümanı": https://tdth.afad.gov.tr/downloads/proje-dokumani.pdf
   (erişim 18.12.2026; okunan bölümler s. 7, 8, 15)
9. Elmacı, H. vd. (2026). *Türkiye Diri Fay Haritası*. MTA Özel Yayın
   Serisi-60, ISBN 978-625-8107-74-6. Künye: https://tdfh.mta.gov.tr/
10. MTA Yerbilimleri Portalı, "Yasal Uyarı". https://yerbilimleri.mta.gov.tr/
11. USGS, "Copyrights and Credits".
    https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits
12. USGS, "Acknowledging or Crediting USGS".
    https://www.usgs.gov/information-policies-and-instructions/acknowledging-or-crediting-usgs
13. Microsoft Learn, "How to manage WSL disk space" ve "Advanced settings
    configuration in WSL". https://learn.microsoft.com/en-us/windows/wsl/disk-space ;
    https://learn.microsoft.com/en-us/windows/wsl/wsl-config
14. Önceki YUVA belgeleri: `YUVA-ELIF-VERI-INCELEME-VE-AKTARIM-RAPORU.md`,
   `YUVA-GUVENLI-MUHIT-GERI-KAZANIM-RAPORU.md`,
   `docs/FAZ-5-HARITA-SISTEMI-FINAL.md`.

Not: TBDY 2018 yönetmelik metni okunamadı (Resmî Gazete ve mevzuat.gov.tr
erişilemedi); bu yüzden kaynakçaya eklenmedi.
