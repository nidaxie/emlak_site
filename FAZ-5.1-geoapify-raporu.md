# YUVA — FAZ 5.1 Raporu: Geoapify Hazırlığı, Türkiye Adres Testi ve Teknik Sözleşme

İnceleme tarihi: **2026-12-10** · Branch: `dev/entegrasyon` · HEAD: `888b9a5`

Durum etiketleri:

| Etiket | Anlamı |
|---|---|
| **[DOĞRULANDI]** | Bu çalışmada resmî kaynaktan, koddan veya ölçümle doğrulandı |
| **[BELGELENMİŞ]** | Resmî dokümanda yazıyor ama canlı test edilmedi |
| **[BELİRSİZ]** | Resmî kaynaklarda açıkça yazmıyor |
| **[BLOCKED]** | API anahtarı olmadığı için yapılamadı |
| **[ÖNERİ]** | FAZ 5.2 için tasarım önerisi |

> **Ana sonuç:** Repoda ve ortamda Geoapify API anahtarı yok. Bu yüzden **hiçbir gerçek Geoapify çağrısı yapılmadı** ve doğruluk metrikleri **BLOCKED — API KEY REQUIRED** durumunda. Resmî koşullar, API sözleşmeleri, test veri seti, tekrar çalıştırılabilir test scripti, çevrimdışı fixture testleri (31/31) ve FAZ 5.2 sözleşme taslağı hazırlandı. Bu rapordaki Geoapify davranışına dair tüm ifadeler dokümana dayanır; canlı ölçüm değildir.

---

## 1. Yönetici özeti

> **Paket 1 güncellemesi (2026-12-10):** Canlı testler çalıştı (312 çağrı). Sonuçlar §10–§18'de. Bu bölümün altındaki özet ilk hazırlık durumunu anlatır; "BLOCKED" ifadeleri §10–§17 için artık geçerli değildir.

- **Ücretsiz plan [DOĞRULANDI – resmî sayfa]:**
  - Günde 3.000 kredi, en fazla 5 istek/sn.
  - Kredi kartı gerekmiyor.
  - Ticari kullanım ve production kullanımı açıkça serbest.
  - Geoapify ve OpenStreetMap atfı zorunlu.
  - Kredi maliyeti: geocoding, reverse ve autocomplete isteği başına 1 kredi; map tile başına 0,25 kredi.
- **İki anahtar kotayı ikiye katlamaz:** Aynı projedeki anahtarlar aynı plan ve kotayı paylaşır. Ücretsiz kota hesaptaki tüm ücretsiz projeler arasında paylaşılır. Kotaya sığmak için istekleri hesaplar veya projeler arasında dağıtmak koşullarda **yasak**.
- **Kalıcı koordinat saklama ve ML kullanımı [BELİRSİZ]:** Geoapify Şartlar ve Koşulları (v5, 2024-02-02) sonuçların saklanmasını, cache'lenmesini, analizde veya ML'de kullanılmasını **ne açıkça izin veriyor ne yasaklıyor**. Alttaki OSM verisi için OSMF Geocoding Guideline (2017), tekil geocoding sonuçlarının kendi verilerle birlikte saklanabileceğini söylüyor. Sistematik veya toplu çıkarım ve genel amaçlı geodatabase oluşturma ise ODbL share-alike'ı tetikleyebiliyor. **Geoapify'dan yazılı teyit alınmadan ML veri seti kullanımı koşulsuz kabul edilmemeli.**
- **API anahtarı:** Backend anahtarı (`GEOAPIFY_API_KEY`) ve tile anahtarı (`VITE_GEOAPIFY_TILE_KEY`) yok. Gerçek testler **BLOCKED**.
- **Hazırlık tamam:**
  - 100 adres; dağılım istenen gibi: İstanbul 20, Ankara 15, İzmir 15, Konya 20, Antalya 10, Gaziantep 10, kırsal 10.
  - 23 negatif/sınır durum, 36 reverse noktası (12 sabit + 24 çalışma anında türetilen), 22 autocomplete senaryosu.
  - Tek komutla çalışan test scripti; tam çalıştırma tahmini 312 istek / 312 kredi.
- **Referans koordinat kapsamı %0 (0/100):** Bağımsız referans koordinatı hazırlanmadı. Gereksinim gereği geocoder çıktısı referans olarak kullanılmadı. Mesafe metrikleri için manuel ölçüm prosedürü hazır.
- **Türkiye sınırı:** Repodaki `turkey-boundary.geojson` (Elif'in commit'iyle gelmiş) geometrik olarak geçerli. Yaklaşık 780.080 km², 6 poligon. Kıyı çözünürlüğü kaba: Kadıköy iskelesi 66 m dışarıda kalıyor. Kaynağı ve lisansı dosyada yazmıyor. Kullanılacaksa tampon mesafesi gerekiyor (§21).
- **Katalog bulgusu [DOĞRULANDI – salt-okunur SQL]:** Konya gibi büyükşehirlerde eski köyler mahalle olarak katalogda var (Ketenli, Küçükköy, Sille). Test setinden 6 mahalle adı katalogda bulunamadı (§19).
- **Kritik engeller:**
  1. API anahtarı yok.
  2. Saklama ve ML izinleri yazılı olarak teyit edilmedi.
  3. Hazards sızıntısı: gerçek kişi verisi dışarı açılmadan önce kapatılmalı (release blocker).

---

## 2. Git ve ortam durumu

| Konu | Bulgu |
|---|---|
| Branch | `dev/entegrasyon` |
| HEAD | `888b9a5` "mütahit ve emlak şirketi paneli tamamlandı." (FAZ 5.0'daki `df38f73`'in üstünde; 52 dosya) |
| FAZ 4B | `888b9a5` ile commit edilmiş. FAZ 5.0 başlangıcında çalışma ağacında duran tüm FAZ 4B değişiklikleri ve raporlar artık izleniyor. |
| `FAZ-5.0-analiz-raporu.md` | Mevcut ve git'te izleniyor |
| Çalışma ağacı (başlangıç) | Temiz. Bu görevde yalnız `research/faz-5.1/` ve bu rapor eklendi. |
| Docker | web 3002, api (iç ağ) 3001, postgres 5433 — üçü de healthy |
| DB ayrımı | `emlak` (dev) / `emlak_test` (test). Bu görevde yalnız `emlak` üzerinde SELECT çalıştırıldı. |
| Geoapify ortam değişkenleri | Kök `.env` içinde 0 satır. Process env'de yok. `apps/api/.env` ve `apps/web/.env*` dosyaları yok. |
| Node | v24.20.0. Native `fetch` ve `AbortSignal.timeout` mevcut; yeni bağımlılık gerekmedi. |

---

## 3. Geoapify güncel fiyatlandırma ve kullanım koşulları

İnceleme tarihi 2026-12-10. Alıntılar kısaltılmıştır.

| Konu | Bulgu | Kaynak |
|---|---|---|
| Ücretsiz günlük kredi | **3.000 kredi/gün** (aylık yaklaşık 90.000) [DOĞRULANDI] | https://www.geoapify.com/pricing/ , https://www.geoapify.com/pricing-details/ |
| Saniyelik limit | "Up to 5 requests/second" [DOĞRULANDI] | /pricing/ |
| Geocoding | 1 istek = 1 kredi | /pricing-details/ |
| Reverse geocoding | 1 istek = 1 kredi | /pricing-details/ |
| Autocomplete | 1 istek = 1 kredi | /pricing-details/ |
| Map tile | 1 tile = 0,25 kredi (4 tile = 1 kredi). Raster tile 256×256. @2x tile'ın daha pahalı olduğu yazmıyor. | /pricing-details/ , https://apidocs.geoapify.com/docs/maps/map-tiles/ |
| Batch geocoding | Adres başına 0,5 kredi + iş oluşturma 1 kredi + sonuç isteği 1 kredi. Örnek: 1.000 adres = 502 kredi. | /pricing-details/ , https://apidocs.geoapify.com/docs/geocoding/batch/ |
| Ticari kullanım (ücretsiz) | Pricing SSS: ticari ve production kullanımı açıkça "Yes". Şartlar: production'da "with some limitations" (sınırlar tanımlanmamış). | /pricing/ ; https://www.geoapify.com/terms-and-conditions/ |
| Kota aşımı | Limitler "soft". Sürekli aşımda Geoapify iletişime geçip yükseltme ister; yanıt verilmezse hesabı engelleme hakkını saklı tutar. Başlangıç SSS'si günlük limit üstündeki isteklerin **HTTP 429** ile reddedilebileceğini söyler. | /pricing/ , /pricing-details/ , https://www.geoapify.com/get-started-with-maps-api/ |
| Ödeme bilgisi (ücretsiz) | "No credit card required" | /pricing/ |
| Ücretli planlar (aylık) | API 10: 10k/gün, $59 · API 25: 25k/gün, $109 · API 50: 50k/gün, $179 · API 100: 100k/gün, $299 · API 250: 250k/gün, $609 · Custom: "from $860" | /pricing/ |
| Sonuçların cache'lenmesi | **Geocoding için yazmıyor** [BELİRSİZ]. Tile'lar için cache, saklama ve yeniden dağıtım açıkça serbest. | /terms-and-conditions/ ; https://www.geoapify.com/map-tiles/ |
| Lat/lon kalıcı saklama | **Geoapify belgelerinde yazmıyor** [BELİRSİZ] | /terms-and-conditions/ , /privacy-policy/ |
| PostGIS, deprem ve POI analizi | **Yazmıyor** [BELİRSİZ]. Kullanım lisansı yalnızca "non-exclusive, non-transferable … use and access our services". | /terms-and-conditions/ |
| ML veri seti | **Yazmıyor** [BELİRSİZ] | — |
| Geoapify haritası dışında gösterim | **Yazmıyor** [BELİRSİZ] | — |
| Atıf | OSM atfı her durumda zorunlu. Geoapify atfı ücretsiz planda zorunlu. API'lere göre ek atıf gerekebilir. | /terms-and-conditions/ (Attribution) |
| Anahtar kısıtlama | Allowed IP addresses (sunucu), Allowed HTTP referrers ve Allowed origins (tarayıcı), regex desteği. CORS ayarı bir erişim kısıtı değildir. API türüne göre kısıtlama **yazmıyor**. | https://myprojects.geoapify.com/help/api-keys/ |
| Kota paylaşımı | Projedeki tüm anahtarlar aynı plan ve kotayı kullanır. Ücretsiz 3.000 kredi hesaptaki ücretsiz projeler arasında paylaşılır. Kotaya sığmak için dağıtma yasak. | /help/api-keys/ ; /get-started-with-maps-api/ ; /terms-and-conditions/ |
| Veri merkezi | Hizmetler AB veri merkezlerinde; başarılı isteklerin logları genelde 24 saatten kısa tutulur. | https://www.geoapify.com/privacy-policy/ |
| Şartlar sürümü | "2 February 2024 (Version 5)", uygulanacak hukuk: Kıbrıs | /terms-and-conditions/ |

**OSM / ODbL boyutu** — https://osmfoundation.org/wiki/Licence/Community_Guidelines/Geocoding_-_Guideline (OSMF yönetim kurulu onayı 2017-08-24):

- Tekil geocoding sonuçları "insubstantial extract" sayılır. Diğer özel verilerle birlikte saklanabilir ve kullanılabilir.
- Koşul: sonuçlar OSM'nin tamamını veya önemli bir kısmını içeren yeni bir veritabanına dönüştürülmemeli.
- Şehir veya daha büyük bir alanda bir türdeki birincil nesnelerin tümünü sistematik olarak toplamak, ya da sonuçları **genel amaçlı geodatabase** olarak kullanmak share-alike'ı tetikleyebilir.
- YUVA için çıkarım: Kullanıcının kendi ilanı için girdiği adresin ve onayladığı tekil noktanın saklanması bu çerçeveye uyuyor. Ancak tüm ilan koordinatlarını genel amaçlı bir konum veri setine veya ML eğitim setine dönüştürmenin değerlendirmesi **hukuki görüş ve Geoapify'dan yazılı teyit** gerektiriyor.
- **Hafifletici tasarım:** Kalıcı kesin konum, kullanıcının haritada onayladığı noktadır. `locationSource` alanı (`GEOCODER_CONFIRMED` / `MANUAL_PIN`) ile köken izlenir; gerekirse sağlayıcı kaynaklı noktalar ayrıştırılabilir.

---

## 4. API anahtarı durumu

| Anahtar | Durum | Kullanım |
|---|---|---|
| `GEOAPIFY_API_KEY` (backend) | **YOK** | Forward, reverse ve autocomplete. Frontend'e gönderilmez. |
| `VITE_GEOAPIFY_TILE_KEY` (frontend) | **YOK** | Yalnız tile. Tarayıcıda görünür. |

Sahte anahtar, başka projeye ait anahtar veya mock yanıt kullanılmadı.

**Kullanıcı adımları:**
1. https://myprojects.geoapify.com adresinde ücretsiz hesap açın (kredi kartı gerekmez).
2. "My projects" altında **Create project** seçin (ör. "YUVA"). İlk API anahtarı otomatik oluşturulur.
3. Aynı projede **Create new API key** ile ikinci anahtarı oluşturun. Açıklamalar: `backend-geocoding`, `frontend-tiles`.
4. Kısıtlamalar:
   - Tile anahtarı: **Allowed origins / HTTP referrers** = `http://localhost:3002`, `http://localhost:3000`, ileride production alan adı.
   - Backend anahtarı: production'da sunucunun çıkış IP'si (**Allowed IP addresses**). Yerel testte kısıtsız ya da kendi IP'niz.
5. Yalnız backend anahtarını yerel, gitignore'daki repo kökü `.env` dosyasına ekleyin:
   ```
   GEOAPIFY_API_KEY=<anahtar>
   ```
   Tile anahtarı FAZ 5.3'te `apps/web` tarafında `VITE_GEOAPIFY_TILE_KEY` olarak eklenecek. Docker ve compose değişikliği FAZ 5.2–5.3 kapsamında.
6. Ardından testi çalıştırın:
   ```powershell
   node research/faz-5.1/scripts/geoapify-faz51.mjs --live
   ```

Not: İki anahtar aynı projede olduğundan kota paylaşılır. Tile tüketimi geocoding kotasını da eritir (§22).

---

## 5. Forward geocoding teknik sözleşmesi [BELGELENMİŞ]

Kaynak: https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/

| Konu | Değer |
|---|---|
| Endpoint | `GET https://api.geoapify.com/v1/geocode/search` |
| Girdi | `text` (serbest metin) **veya** yapılandırılmış `name, housenumber, street, postcode, city, state, country`. OpenAPI ikisinin birlikte kullanılmamasını söyler. |
| Diğer | `type` (`country/state/city/postcode/street/amenity/locality`), `lang` (ISO 639-1, `tr`), `limit` (varsayılan 5), `format` (`json/xml/geojson`; varsayılan geojson), `countrycodes` (yalnız OpenAPI'de) |
| `filter` (kesin) | `countrycode:tr`, `rect:lon1,lat1,lon2,lat2`, `circle:lon,lat,m`, `place:<place_id>`. `\|` ile birleştirilir (VE). |
| `bias` (tercih) | `proximity:lon,lat`, `circle`, `rect`, `countrycode`. Varsayılan `countrycode:auto` (IP'ye göre). Bizim kullanımımızda `filter=countrycode:tr` verilmeli. |
| Koordinat sırası | filter/bias parametrelerinde **lon,lat**; yanıtta `lat` ve `lon` ayrı alanlar. **Sıra karışıklığı riski var** (§27). |
| Hatalar | Dört dokümantasyon sayfasında da 400/401/429 tanımlı değil [BELİRSİZ]. 429 yalnız başlangıç SSS'sinde geçiyor. |
| Minimum metin | Belgelenmemiş |

**Türkiye için karşılaştırma planı** (script uyguluyor; sonuç **BLOCKED**):
1. **Yapılandırılmış:** `street`, `housenumber`, `postcode`, `city=ilçe`, `state=il`, `country=Türkiye`; sokak yoksa `name=kurum adı`.
2. **Serbest metin:** Backend'in ürettiği standart açık adres. Örnek: `Hasanpaşa Mahallesi, Fahrettin Kerim Gökay Caddesi No:2, Kadıköy Belediyesi, Kadıköy/İstanbul`.
3. **Kontrollü ikinci sorgu [ÖNERİ]:** Yalnız ilk sorgu `NO_RESULT` veya bina numarası olmayan bir sonuç dönerse, diğer biçimle tek ek sorgu. En fazla 2 kredi.

Türkiye'de `city` alanının ilçeye mi ile mi denk geldiği canlı ölçülemedi. Bu, testin ana sorularından biri; script her sonuç için alan eşlemesini (`adminFieldMapping`) kaydediyor.

## 6. Reverse geocoding teknik sözleşmesi [BELGELENMİŞ]

Kaynak: https://apidocs.geoapify.com/docs/geocoding/reverse-geocoding/

- **Endpoint:** `GET https://api.geoapify.com/v1/geocode/reverse?lat=..&lon=..`
  - `lat` ve `lon` adlandırılmış parametreler; sıranın önemi yok.
  - Batch reverse ise `[lon, lat]` dizisi bekliyor.
- **Opsiyonel parametreler:**
  - `type`: dokümanda `country/state/city/postcode/street/amenity`; OpenAPI'de ek olarak `locality` ve `building`.
  - `limit` (varsayılan 1), `lang`, `format`.
- **Yanıttaki `distance`:** Verilen noktaya uzaklık (metre). Komşu bina ve sokak eşleşmesini ayırmada kullanılacak.
- **Güven alanı:** `rank.confidence_building_level` reverse tablosunda yok.
- **Kullanım:** Reverse sonucu yalnız **uyarı** üretir, resmî adres doğrulaması değildir. Katalog ID'lerini değiştirmez.

## 7. Autocomplete teknik sözleşmesi [BELGELENMİŞ]

Kaynak: https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/

- **Endpoint:** `GET https://api.geoapify.com/v1/geocode/autocomplete?text=..`
- **Parametreler:**
  - `type`, `lang`, `limit` (1–100, varsayılan 5).
  - `filter` ve `bias` forward ile aynı.
  - **Minimum uzunluk belgelenmemiş.**
- **Mahalle ID'sine göre filtre yok:**
  - Sınırlandırma ancak `filter=circle:` veya `rect:` (geometrik) ya da `place:<place_id>` ile yapılabilir.
  - Mahalle poligonumuz yok (FAZ 5.0: `neighborhood_boundaries` boş). Bu yüzden mahalleye **kesin** sınırlama yapılamaz [DOĞRULANDI – veri yok].
- **Script iki stratejiyi karşılaştırıyor (BLOCKED):**
  - **A:** İlçe merkezine 25 km `circle` filtresi + `proximity` bias.
  - **B:** Kapsamı metne eklemek (`"<sokak>, <mahalle>, <ilçe>, <il>"`).
- **Önerilen istemci davranışı [ÖNERİ]:**
  - En az 3 karakter, 350 ms debounce.
  - `AbortController` ile önceki isteği iptal.
  - Seçim zorunlu değil; kullanıcı öneride olmayan adresi elle yazabilir.
  - Öneriler yalnız sokak adı ve numarayı doldurur, il/ilçe/mahalle seçimini **değiştirmez**.

## 8. Map Tiles ve Leaflet uyumluluğu [BELGELENMİŞ]

Kaynak: https://apidocs.geoapify.com/docs/maps/map-tiles/

- **Raster tile URL:** `https://maps.geoapify.com/v1/tile/{style}/{z}/{x}/{y}.png?apiKey=…`
  - Retina: `{y}@2x.png` (512 px, aynı alan).
  - Zoom aralığı 0–20.
- **Leaflet kullanımı:**
  - `L.tileLayer(url, { maxZoom: 20, attribution })` ile çalışır.
  - Retina için `L.Browser.retina` ile @2x seçilir.
  - React Leaflet 5'teki `<TileLayer url attribution maxZoom>` aynı sözleşmeyi kullanır; Leaflet 1.9.4 mevcut. Uyumlu [BELGELENMİŞ, render testi yapılmadı].
  - Vektör tile Leaflet'te doğrudan desteklenmiyor (maplibre köprüsü gerekir). **Raster önerilir.**
- **Atıf:** Raster stillerde `Powered by Geoapify | © OpenMapTiles © OpenStreetMap contributors`. `osm-carto` stilinde OpenMapTiles atfı gerekmez.
- **Stiller:** `osm-carto, osm-bright, osm-bright-grey, osm-bright-smooth, klokantech-basic, osm-liberty, maptiler-3d, toner, toner-grey, positron, positron-blue, positron-red, dark-matter` ve 5 `dark-matter-*` varyantı.
- **YUVA'nın koyu yeşil / krem / beyaz tasarımı için öneri [ÖNERİ]:**
  1. `positron`: açık, düşük doygunlukta; yeşil marker ve krem kart öne çıkar. **Varsayılan önerisi.**
  2. `osm-bright-grey`: gri ama yol ve isim okunurluğu daha iyi. Arama haritası için.
  3. `klokantech-basic`: sade alternatif.
  - Stil seçimi görsel karşılaştırma gerektirir; tile anahtarı olmadığı için **render edilmedi**.
- **Hatalar:** Kota aşımında 429. Diğer tile hata kodları belgelenmemiş.

---

## 9. Test veri seti ve bağımsız referans kaynakları

Dosyalar `research/faz-5.1/dataset/`: `addresses.json` ve `.csv` (100 kayıt, istenen sözleşme alanlarının tamamı + `addressSourceStatus`), `negative-cases.json` (23), `reverse-fixed-points.json` (12 sabit + çalışma anında 24 türetilmiş = 36), `autocomplete-cases.json` (22).

| Bölge | Adet |
|---|---:|
| İstanbul | 20 |
| Ankara | 15 |
| İzmir | 15 |
| Konya | 20 |
| Antalya | 10 |
| Gaziantep | 10 |
| Küçük ilçe / kırsal | 10 (Konya 5, Ankara, Nevşehir, Bayburt, Rize, Muğla) |
| **Toplam** | **100** |

Beklenen seviye dağılımı:

| Seviye | Adet |
|---|---:|
| BUILDING | 18 |
| AMENITY | 48 |
| STREET | 24 |
| NEIGHBORHOOD | 10 |

**Kapsanan adres çeşitleri:**
- Cadde, sokak ve bulvar.
- Sayısal cadde/sokak adları (`1604. Cadde`, `7. Cadde`, `372. Sokak`).
- Harfli ve eğik çizgili numaralar (`2L`, `135/1`, sentetik `10A`).
- Site + blok.
- Aynı isimli sokaklar (İstanbul Caddesi, Atatürk Bulvarı, Dumlupınar Bulvarı) ve aynı isimli mahalleler (Cumhuriyet, Bahçelievler).
- Yeni yapılaşma, büyükşehir merkezi, küçük ilçe.
- Köy/kırsal ve numarasız yapılar (kampüs, saray, kale, havalimanı).

**Önemli sınırlamalar (açıkça):**
1. **Adres metinleri v0 taslak (`UNVERIFIED_DRAFT`):** Kamuya açık kurumlar için hazırlandı. Bina numaraları yalnızca makul güvene sahip olunan 18 kayıtta dolu. Canlı testten önce kurumların resmî sitelerinden teyit edilmeli.
2. **Bağımsız referans koordinatı: 0/100.** Geoapify veya başka bir geocoder çıktısı referans olarak kullanılmadı. Doldurma prosedürü `research/faz-5.1/README.md` dosyasında: resmî site + uydu görüntüsünde bina girişinin elle işaretlenmesi, `referenceSource=MANUAL_AERIAL`, `referenceAccuracy≈5 m`.
3. Bireysel konut adresi kullanılmadı.

## 10. Gerçek Türkiye adres test sonuçları — **ÇALIŞTI (Paket 1, 2026-12-10)**

- Koşu: `node research/faz-5.1/scripts/geoapify-faz51.mjs --live` → `results/run-2026-12-10T13-45-33-227Z/`, çıkış kodu 0.
- Çağrı: **312** (search 232, reverse 38, autocomplete 42), kredi **312**. HTTP 200 ×311, 400 ×1 (NEG-21, bilinçli geçersiz koordinat). NEG-20 istemcide reddedildi, istek gitmedi.
- Yeniden analiz: `scripts/analyze-live.mjs` (yeni çağrı yok) → `analysis-paket1.json`. İlk koşudaki `WRONG_ADMIN_AREA` 25/29 sayısı **script hatasıydı**: `city` alanında il adı veya eksik ilçe "uyuşmazlık" sayılıyordu. Düzeltilmiş eşleme §18'de.
- Veri seti kapsamı (dürüst durum): 100 adres korundu; **kapı numaralı doğrulanmış adres 18** (hedef ≥70, **karşılanmadı**); **bağımsız referans 25** (hedef ≥30, **karşılanmadı**). Referanslar Wikidata P625 (`scripts/wikidata-references.mjs`): yalnız etiket/alias tam eşleşen, P17=Türkiye ve tek koordinatlı kayıtlar alındı; 26 kabul edildi, 1'inin (`ANT-07`) Wikidata noktası 121 km uzakta çıktı ve uç değer olarak raporlanır. Referans doğruluğu ≈150 m kabul edildi (kurum noktası, bina girişi değil). Geoapify çıktısı hiçbir yerde referans olarak kullanılmadı.

Forward kategori dağılımı (top sonuç, 100 adres):

| Kategori | Yapılandırılmış | Serbest metin |
|---|---|---|
| Kapı no eşleşmesi (numaralı 18 içinden) | 13 | 8 |
| Yanlış kapı no | 1 | 1 |
| Bina/POI adayı (numarasız sorgu) | 40 | 43 |
| Sokak | 27 | 26 |
| Mahalle | 1 | 8 |
| İlçe/il | 18 | 12 |
| Açık il/ilçe uyuşmazlığı | 0 | 2 |
| Sonuç yok | 0 | 0 |
| İkinci aday >300 m ve güven farkı <0,1 (belirsiz) | 29 | 26 |

## 11. Şehir bazlı doğruluk karşılaştırması

`metrics.json` → `forward.byProvince`. İl alanı (Geoapify `county`) 100/100 yapılandırılmış sorguda doğru. Örneklem il başına 5–20 adres olduğu için şehir bazlı oran **istatistiksel olarak anlamlı değildir**; karar için kullanılmadı.

## 12. Adres türlerine göre doğruluk

Kamu kurumu ve AVM gibi adlı yerler çoğunlukla `amenity/building` POI olarak döndü (40–43). Kırsal ve köy adresleri en fazla ilçe/mahalle seviyesinde kaldı. Ada/parsel hiç anlaşılmadı (NEG-17 → mahalle). Bireysel konut adresi test edilmedi.

## 13. Yapılandırılmış ve serbest metin karşılaştırması

- Seviye karşılaştırması: yapılandırılmış daha iyi 13, aynı 74, serbest metin daha iyi 13.
- Kapı no eşleşmesi: yapılandırılmış 13/18, serbest 8/18.
- Referanslı mesafe (n=25): yapılandırılmış medyan 318 m, P95 1.577 m; serbest medyan 439 m, P95 42.085 m.
- Gecikme medyanı: yapılandırılmış 649 ms, serbest 745 ms.
- **Karar (Paket 1 kodu):** önce yapılandırılmış sorgu; onaylanabilir bina adayı yoksa en fazla bir serbest metin sorgusu. İki yöntem birbirinin kaçırdığı binaları buluyor (13/13), tek başına hiçbiri yeterli değil.

## 14. Negatif testler

- **Hazırlık:** 23 senaryo, 22'si ağ çağrısı.
- **Canlı sonuçlar (önemli olanlar):**
  - **NEG-02 (var olmayan kapı no 987): Geoapify `building`, `housenumber: "987"`, `match_type: full_match`, `confidence 0,5`, `confidence_building_level 0` döndü.** Sorgulanan numara sentetik noktaya yansıtılıyor. Aynı desen ANK-01 (1.577 m) ve KON-09 (938 m) adreslerinde de görüldü. Paket 1 kuralı: kapı no eşleşmesi ancak `confidence_building_level > 0` ise BUILDING sayılır; aksi halde sokak seviyesi.
  - NEG-05 (doğru mahalle, yanlış il): Konya'daki bina döndü (`confidence 0`); il kontrolü uyuşmazlığı yakalar.
  - NEG-09 (`Mah.`, `Cd.`, `No:` kısaltmalı): **0 sonuç**. Backend sorguyu katalogdaki tam adlardan kurar.
  - NEG-08 (Türkçe karaktersiz): bina yerine mahalle seviyesi.
  - NEG-18 (Türkiye dışı adres, `countrycode:tr` filtresi açık): sonuç boş değil, Adana'da ilgisiz bir `1-1` noktası döndü (`confidence 0`). Filtre "sonuç yok" garantisi vermez; il/ilçe ve kapı no kontrolü bunu eler.
  - NEG-17 ada/parsel: mahalle seviyesi (beklendiği gibi).
  - NEG-19 (filtre kapalı): `gr` bina. NEG-23 (ters koordinat): Ürdün.
  - NEG-21: HTTP 400 `INVALID_REQUEST`.
- Fixture testleri 31/31 PASS (sentetik, gerçek yanıt değil).

## 15. Reverse geocoding sonuçları

- 36 çağrı, hepsi 200. Gecikme medyan 435 ms, P95 817 ms.
- Dönen noktanın sorgu noktasına uzaklığı: medyan 17 m; ≤15 m 17, ≤50 m 28 / 36.
- Türkiye dışı sabit noktalar doğru ülke kodu döndü: Selanik `gr`, Meis `gr`, Halep `sy`, Lefkoşa `cy`, ters sıralı koordinat `jo`.
- **Kadıköy iskele noktası** 1:10m sınırının 80 m dışında; reverse `tr`, Kadıköy, Caferağa. Kıyı belirsizliği için ikinci sinyal olarak kullanılabilir.
- Marmara ortası: `tr` / Balıkesir ama nokta 135 km uzakta. Uzak deniz noktasında `country_code` güvenilir değil; Paket 1 yalnız sınırın ≤2 km dışındaki noktalarda bu sinyali kullanır.
- Uyuşma: STRONG 15, NORMALIZED_MATCH 8, ADMIN_MISMATCH 1 (IST-02 +40 m doğu: `county=Fatih` — OSM verisi tutarsız), sabit noktalar 12.
- `suburb` 31/36, `village` 5/36 dolu.

## 16. Autocomplete sonuçları

| | A: kapsam noktası çevresinde 25 km filtre + bias | B: kapsam adları metne eklenir |
|---|---|---|
| Beklenen ifade içeren | 19/22 | 17/20 (kapsamsız 2 vakada B çalışmaz) |
| Tüm sonuçlar kapsam içinde | 11 | 12 |
| Gecikme medyan / P95 | 473 / 837 ms | 546 / 1.065 ms |

A biraz daha isabetli ama kapsam noktası için ek bir geocoding çağrısı ister. Paket 1 B'yi kullanır ve kapsam dışı sonuçları backend'de il/ilçe kontrolüyle eler (ek kredi yok).

## 17. Mesafe hatası ve performans metrikleri

| Metrik | Sonuç |
|---|---|
| Toplam adres testi | 100 × 2 sorgu = 200 çalıştı |
| Tamamlanan gerçek API çağrısı | **312 / 312** |
| Bağımsız referanslı adres | **25 / 100** (Wikidata P625, ≈150 m) |
| Kapı no eşleşmesi (yapılandırılmış) | 13 / 18 numaralı |
| Yanlış kapı no | 1 / 18 |
| Sokak seviyesi | 27 / 100 |
| Mahalle seviyesi | 1 / 100 |
| Açık yanlış il/ilçe | 0 / 100 (serbest metin 2) |
| Sonuç yok | 0 / 100 |
| Mesafe, yapılandırılmış (n=25) | ortalama 5.287 m (ANT-07 121 km uç değeri dahil), medyan 318 m, P95 1.577 m |
| ≤15 / ≤50 / ≤150 / ≤300 m | 5 / 10 / 11 / 12 (25 içinde) |
| Kapı no eşleşen + referanslı (n=7) | 16, 19, 26, 513, 927, 938, 1.577 m |
| Bu 7'den `confidence_building_level > 0` olanlar | 16, 19, 26, 513, 927 m (0 olanlar 938, 1.577 m) |
| Sorgu süresi, yapılandırılmış | ortalama 892, medyan 649, P95 2.064, maks 7.025 ms |
| Sorgu süresi, serbest metin | ortalama 1.079, medyan 745, P95 2.420, maks 9.382 ms |
| Ölçülen kredi | 312 (+ Paket 1 modül smoke testi 6) |

Sonuç: kapı numarası ve bina güveni eşleşse bile nokta yüzlerce metre uzakta olabilir (KON-01: aynı caddede aynı numaralı başka bina, 927 m). **Geocoder sonucu hiçbir zaman otomatik onay değildir**; Paket 1'de yalnız kullanıcının haritada onayladığı aday veya elle pin `CONFIRMED` olur. Güven eşiği (ör. 0,95) önerilmedi: ölçüm, yüksek güvenin doğru binayı garanti etmediğini gösterdi.

## 18. Geoapify response alanları ve güven skorları

Kaynak: dokümantasyon + Paket 1 canlı ölçümü.

**Türkiye'de idari alanların gerçek kullanımı (200 top sonuç, ölçüldü):**

| Alan | Dolu | Türkiye'deki anlamı |
|---|---|---|
| `state` | 200/200 | **Coğrafi bölge** ("Marmara Bölgesi"), il değil |
| `county` | 200/200 | **İl** |
| `city` | 196/200 | Çoğunlukla **ilçe**, bazen il adı (büyükşehir merkezleri) |
| `suburb` | 141/200 | **Mahalle** (ad bazen "Mahallesi" ekiyle) |
| `district` | 19/200 | Seyrek; mahalle veya semt |
| `quarter` | 11/200 | Seyrek; mahalle |
| `village` | 9/200 | Köy |

- İlçe çoğu zaman yalnız `formatted` / `address_line2` içinde ("34134 Fatih"). Eşleme: ilçe `city`/`district`/`suburb` alanında veya `address_line2` metninde aranır; `city` il adını taşıyorsa ilçe **eksik** sayılır, **uyuşmazlık değil**.
- Yapılandırılmış sorguda: il 100/100 eşleşti; ilçe 75 alan + 24 metin eşleşmesi, 1 eksik; mahalle (55 uygulanabilir) 14 eşleşme, 19 eksik, 22 farklı ad (çoğu resmî mahalle yerine semt adı).
- Mahalle farkı tek başına reddetme sebebi yapılmadı; yalnız il/ilçe açık uyuşmazlığı reddedilir.
- `datasource`: OSM (ODbL). Atıf zorunlu.

Aşağıdaki tablo dokümantasyondan; "Her zaman mevcut mu?" sütununun gerçek oranları yukarıda.

| Alan | Tip | Her zaman mevcut mu? | Anlamı | YUVA'daki kullanım |
|---|---|---|---|---|
| `lat`, `lon` | number | Sonuç varsa evet (belgelenmiş) | Nokta | Koordinat adayı |
| `formatted` | string | Belgelenmiş | Görüntü adresi | Kullanıcıya gösterim; `address` alanına **yazılmaz** |
| `address_line1`, `address_line2` | string | Belgelenmiş | İki satırlı adres | Öneri listesi |
| `country`, `country_code` | string | Belgelenmiş | Ülke / ISO-2 | `tr` kontrolü |
| `state` | string | Belgelenmiş, bölgeye bağlı | Muhtemelen il (BELİRSİZ) | İl çapraz kontrolü |
| `county` | string | Belgelenmiş, bölgeye bağlı | Muhtemelen ilçe (BELİRSİZ) | İlçe kontrolü |
| `city` | string | Belgelenmiş | İl veya ilçe (BELİRSİZ) | İl/ilçe kontrolü |
| `district` | string | **Tabloda yok**, yalnız örnekte | ? | Mahalle adayı |
| `suburb` | string | **Tabloda yok**, yalnız örnekte | ? | Mahalle adayı |
| `quarter` | string | **Belgelenmemiş** | — | Script kaydediyor |
| `street` | string | Belgelenmiş | Sokak | Sokak kontrolü |
| `housenumber` | string | Belgelenmiş, yalnız bina eşleşmesinde | Kapı no | **Bina eşleşmesinin zorunlu şartı** |
| `postcode` | string | Belgelenmiş | Posta kodu | Opsiyonel uyarı |
| `result_type` | enum | Belgelenmiş | `unknown, amenity, building, street, suburb, district, postcode, city, county, state, country` | Seviye sınıflandırması |
| `place_id` | string | **Tabloda yok**, örnekte var | Kimlik | `filter=place:` ve cache meta verisi |
| `bbox` | object | **Belgelenmemiş** | — | Kaydedilir, kullanılmaz |
| `rank.confidence` | 0–1 | Belgelenmiş | Tam adresin doğru olma olasılığı | Yalnız sıralama ve uyarı |
| `rank.confidence_city_level` | 0–1 | Belgelenmiş | Şehir doğru mu | Uyarı |
| `rank.confidence_street_level` | 0–1 | Belgelenmiş | Sokak doğru mu | Uyarı |
| `rank.confidence_building_level` | 0–1 | Forward ve autocomplete'te belgelenmiş; reverse'te yok | Bina konumu doğru mu | Bina adayı için gerekli, **yeterli değil** |
| `rank.match_type` | enum | Belgelenmiş | `full_match, inner_part, match_by_building, match_by_street, match_by_postcode, match_by_city_or_disrict` (dokümandaki yazımla), `match_by_country_or_state` | Seviye |
| `rank.importance`, `popularity` | number | Yalnız örnekte | — | Kullanılmaz |
| `datasource.sourcename`, `attribution`, `license`, `url` | object | Belgelenmiş | Veri kaynağı | Saklanır (`geocodeProvider` meta verisi), atıf |
| `distance` | number | Reverse'te ve proximity bias'ta | Metre | Reverse komşuluk analizi |
| `timezone` | object | Belgelenmiş | — | Kullanılmaz |

**Güven skorları (doküman):**
- `match_type` hangi seviyenin eşleştiğini söyler; "tüm bileşenlerin doğru olduğunu söylemez".
- Düşük güven "yanlış demek değildir".
- Dokümandaki 0,95 kabul / 0,2 ret eşikleri **örnek amaçlıdır**; YUVA için eşik **önerilmez** (test verisi yok).

**Bina numarası eşleşmesi:** `housenumber` mevcut ve istenen numarayla normalize edilmiş halde aynı olmalı. `result_type=building` veya `match_type=full_match/match_by_building` tek başına yeterli değil.

**Interpolasyon:** Geoapify'ın adres interpolasyonu yapıp yapmadığı belgelerde yok [BELİRSİZ]. Bu yüzden `housenumber` aynı olsa bile nokta "aday" sayılır; kullanıcı onayı şart.

## 19. Türkiye katalog eşleştirme stratejisi

**Katalog kontrolü [DOĞRULANDI – salt-okunur SQL, dev `emlak`]:**
- 100 kaydın il ve ilçe adlarının tamamı (100/100) gerçek katalogda birebir bulundu.
- Mahalle verilen 55 kaydın 49'u birebir eşleşti. Eşleşmeyen 6 kayıt:

| Kayıt | Durum |
|---|---|
| GAZ-02 Mithatpaşa, GAZ-05 İncilipınar (Şehitkamil) | Gaziantep'te bu adlar katalogda yok. Ad farkı veya ilçe farkı olabilir; teyit gerekli. |
| ANK-13 Batıkent | Resmî mahalle değil, semt adı. Katalogda `Batıkent` yalnız Gaziantep/Şehitkamil'de var (**aynı isim riski**). |
| KON-05 Dere Aşıklar | Katalogda `Dere` mahallesi var (eski/yeni ad veya yazım farkı). |
| RUR-06 Mustafapaşa | Katalogda Nevşehir/**Acıgöl** altında; Ürgüp altında yok. |
| RUR-10 Eski Datça | Katalogda yok. |

- **Köyler:** Büyükşehirlerde 2014'ten beri köyler mahalle statüsünde ve katalogda (Ketenli/Seydişehir, Küçükköy/Çumra, Sille/Selçuklu bulundu). Büyükşehir olmayan illerin köyleri yok (FAZ 5.0: 18.183 köy kapsam dışı).

**Strateji [ÖNERİ]:**
1. `cityId`, `districtId` ve `neighborhoodId` **her zaman kullanıcının katalogdan seçtiği değerdir.** Geoapify sonucu bunları değiştirmez.
2. Sorgu, katalogdaki adlarla kurulur (`state=il`, `city=ilçe`). Geoapify'ın Türkiye'de il ve ilçeyi hangi alana yazdığı canlı testte (`adminFieldMapping`) ölçülecek; ölçümden sonra sabitlenecek.
3. Karşılaştırma `AddressNormalizer` ile yapılır:
   - `tr-TR` küçük harf, Türkçe karakter katlama.
   - "Mahallesi/Mah./Caddesi/Cd./Sokak/Sk./Bulvarı/Blv./Köyü/Merkez" eklerinin kırpılması.
   - Noktalama temizliği. Script'teki `norm()` fonksiyonu bunun referans uygulaması.
4. Sonuç sınıfları:
   - `MATCH`: tüm verilen düzeyler eşleşiyor.
   - `PROVIDER_FIELD_MISSING`: sağlayıcı ilgili alanı döndürmedi → bilgi; onaya engel değil.
   - `NAME_DIFFERENCE`: normalize sonrası farklı ama aynı ilçe → uyarı; onaya engel değil.
   - `ADMIN_MISMATCH`: il veya ilçe açıkça farklı → **onay engellenir**, kullanıcı adres veya pin düzeltir.
5. Mahalle eşleşmesi **zorunlu tutulmaz** (OSM'de mahalle alanı eksik veya farklı olabilir). Mahalle poligonu olmadan mahalle seviyesinde poligon doğrulaması **yapılamaz**.
6. Test kaynaklı katalog kayıtları (ör. `Konya/Selcuklu`) normalizasyonda `Selçuklu` ile aynı anahtara düşer. Eşleşme her zaman ID üzerinden kurulduğu için risk yalnız kullanıcının yanlış ilçe seçmesidir. Katalog temizliği ayrı bir görev.

## 20. Arsa, kırsal adres ve proje adresi

**Arsa (LAND):**
- Ada/parsel yalnız veri alanı olarak saklanır (`parcelBlock` / `parcelNumber`).
- Geoapify'ın ada/parselden koordinat üretmesi beklenmez. NEG-17 bunu ölçecek (BLOCKED); kadastro entegrasyonu yok.
- Akış: il/ilçe/mahalle (veya köy-mahalle) → varsa sokak → **haritada manuel pin (zorunlu)**. Geocoder yalnız haritanın başlangıç merkezini (mahalle veya sokak) verir.
- Arsa için `locationSource=MANUAL_PIN` beklenen durumdur.

**Kırsal ve köy:**
- Büyükşehirlerde köyler katalogda mahalle olarak var. Diğer illerde yok.
- Gelecekte köy verisi için gerekenler:
  - Resmî kaynak (TÜİK UAVT / içişleri) ve lisans.
  - İl–ilçe–köy hiyerarşisi ve benzersiz kod.
  - Mahalle ve köy ayrımı (`settlementType`).
  - Idempotent import.
- Geoapify'ın köy adını hangi alanda döndürdüğü (`village/hamlet/suburb`) canlı ölçülecek. Script bu alanları kaydediyor.

**Konut projeleri:**
- Proje noktası bir **temsili nokta**dır (site girişi veya proje merkezi), tekil bina değildir.
- Akış: proje adı ve/veya site adıyla `name` sorgusu, ardından sokak adresi; çoğunlukla `AMENITY/STREET` sonucu ve **manuel pin**.
- `locationPrecision` gibi ayrı bir public alan önerilmez. Proje haritası "proje konumu" olarak etiketlenir.
- Projeye bağlı ilan (karar): Proje adresi ve noktası ön doldurulur. İlan kendi `addressFingerprint` ve onayından geçer; blok farklıysa kullanıcı pini blok üzerine taşır.

## 21. Türkiye sınır doğrulama önerisi

`apps/api/prisma/data/turkey/turkey-boundary.geojson` — salt-okunur inceleme:

| Konu | Bulgu |
|---|---|
| Git kökeni | `f96d5a0` (Elif, 2026-11-30, hazards modülüyle) |
| Kaynak / lisans | **Dosyada yazmıyor** [BELİRSİZ]. Özellik adları (`ISO3166-1-Alpha-3`) "datasets/geo-countries" (Natural Earth türevi, PDDL) biçimine benziyor; **doğrulanmadı**. |
| Tip / CRS | FeatureCollection, 1 feature, MultiPolygon, 6 poligon, 3.640 nokta. `crs` alanı yok → GeoJSON varsayılanı WGS84 (EPSG:4326). |
| Geçerlilik | `ST_IsValid = true` (salt-okunur SELECT, `ST_GeomFromGeoJSON`) |
| Alan | ≈780.080 km² (Türkiye ≈783.500 km²) |
| Kapsama örneği | Ankara, Eminönü, Konak, Kaleiçi, Bozcaada, Gökçeada, Kaş, Konya → içeride. Selanik, Halep, Lefkoşa, Meis → dışarıda (Meis 3,9 km). **Kadıköy iskelesi 66 m dışarıda.** |

**Öneri [ÖNERİ]:**
- **Dosya:** Elif'in tablosuna bağımlı olmadan, bu dosyanın kökeni teyit edilip lisansı netleşirse kullanılması.
  - Daha güvenilir alternatif: lisansı açık geoBoundaries (CC BY 4.0) veya Natural Earth 1:10m (kamu malı) Türkiye sınırı.
- **Kural:** FAZ 5.2'de ayrı tablo `turkey_boundary` (bizim migration'ımız) ve kontrol `ST_DWithin(boundary::geography, point::geography, 1000)`.
  - 1 km tampon: kıyı kaba çözünürlüğü. 66 m sapma ölçüldü; ada ve iskele noktaları için pay bırakılıyor.
  - Meis gibi 3,9 km mesafedeki yabancı topraklar yine dışarıda kalıyor.
- **Ek kontrol:** Geoapify `country_code=tr` sonucuyla çapraz kontrol (ikincil sinyal).
- Bounding box tek başına **kullanılmaz**.

## 22. Kota ve cache stratejisi

**Kredi tahmini [ÖNERİ, ölçüm değil]**

İlan başına geocoding kullanımı:

| İstek türü | Tahmini kredi |
|---|---:|
| Forward (1 + gerekirse 1 ikinci sorgu) | 1–2 |
| Reverse (pin her taşındığında; ortalama) | 1–2 |
| Autocomplete (debounce + min 3 harf ile sokak/numara yazarken) | ~5 |
| **Toplam / ilan** | **≈ 8** |

Düzenlemeler ve terk edilen taslaklar bu sayıyı artırır; cache azaltır.

| Senaryo | Geocoding | Reverse | Autocomplete | Toplam/gün | 3.000 kredi ile |
|---|---:|---:|---:|---:|---|
| 10 ilan | 15 | 15 | 50 | ~80 | Yeterli |
| 50 ilan | 75 | 75 | 250 | ~400 | Yeterli |
| 100 ilan | 150 | 150 | 500 | ~800 | Yeterli (tile hariç) |
| 500 ilan | 750 | 750 | 2.500 | ~4.000 | **Aşar** |

**Tile kullanımı:**
- Tile sayısı ekran boyutuna, zoom'a, kaydırmaya, retina kullanımına ve tarayıcı cache'ine bağlı.
- Detay haritası (yaklaşık 1280×400, kaydırmasız): yaklaşık 6×3 = 18 tile ≈ 4,5 kredi. Etkileşimle ~40 tile ≈ 10 kredi.
- Arama haritası (1280×720 + pan/zoom): ~100 tile ≈ 25 kredi.

| Harita görüntüleme/gün | Detay (~4,5–10 kr) | Arama (~25 kr) |
|---|---|---|
| 200 | 900–2.000 | 5.000 → **aşar** |
| 1.000 | 4.500–10.000 → **aşar** | 25.000 → **aşar** |
| 5.000 | 22.500–50.000 → **aşar** | 125.000 → **aşar** |

**Sonuç:**
- Ücretsiz plan geliştirme ve düşük trafik için yeterli.
- Tile maliyeti baskın. Geocoding ve tile aynı kotayı paylaştığından public harita trafiği geocoding'i de tüketir.
- Önlemler:
  - Detay haritasını "Haritayı göster" / görünür olunca lazy yükleme.
  - `maxZoom` sınırı, sabit harita boyutu, tarayıcı cache'i (tile'lar cache'lenebilir).
- Production trafiğinde ücretli plan (API 10: 10k/gün) gerekli olabilir. İstek dağıtmak için hesap veya proje çoğaltmak koşullarda **yasak**.

**PostgreSQL geocoding cache tasarımı [ÖNERİ]** (Redis yok):
- Tablo `geocoding_cache`:
  - `cacheKey` (PK, `sha256(op | provider | params-normalized | lang)`), `operation` (`SEARCH/REVERSE/AUTOCOMPLETE`), `provider`.
  - `status` (`OK/EMPTY/ERROR`), `response jsonb` (yalnız gerekli alanlar, §18), `createdAt`, `expiresAt`, `hitCount`.
- Anahtar ve fingerprint:
  - Forward için normalize yapılandırılmış adres.
  - Reverse için koordinat 5 ondalığa (~1 m) yuvarlanır.
  - Autocomplete için normalize metin + kapsam.
- **TTL:**
  - OK: 30 gün. Sağlayıcı şartlarında süre yazmıyor; OSM aylık güncelleniyor. Kalıcı saklama izni teyit edilene kadar ihtiyatlı süre.
  - EMPTY: 1 gün. ERROR: cache'lenmez. Autocomplete: 7 gün.
- **Kalıcı ilan koordinatı ≠ cache:**
  - İlanın noktası `properties` ve `projects` tablolarında; cache temizlenince değişmez.
  - Cache, gerekirse tamamen silinebilir geçici bir katmandır.
- **Eşzamanlı aynı sorgu:** Süreç içi `Map<cacheKey, Promise>` ile birleştirme (tek API örneği). Çoklu örnekte `INSERT … ON CONFLICT DO NOTHING` ile ilk yazan kazanır.
- **Rate limit:**
  - Kullanıcı başına `@nestjs/throttler`: search ve reverse 20/dk, autocomplete 60/dk.
  - Uygulama genelinde sağlayıcı için süreç içi token-bucket, ≤4 rps (resmî 5).
- **Günlük kota:** `geocoding_usage_daily` (`date`, `operation`, `count`, `credits`). Eşikler: %80'de log uyarısı, %95'te autocomplete kapatılır (search ve reverse sürer). Kota aşılırsa manuel pin akışı devam eder.
- **Timeout ve retry:** Timeout 5 sn. Retry yalnız ağ hatası ve 5xx'te, 1 kez, 300–600 ms jitter. 4xx ve 429'da retry yok; 429'da `Retry-After` süresince devre kesici.
- **Fallback:** Sağlayıcı yoksa harita, seçilen ilçenin merkezinde açılır (ilçe merkezi sabit katalogdan veya cache'ten). Kullanıcı pini elle koyar.

## 23. Konum kabul ve doğrulama kuralları [ÖNERİ]

Temel ilke: **Otomatik sonuç hiçbir zaman onay değildir.** Onay yalnızca kullanıcının haritada "Konumu onayla" eylemidir. Backend bu eylemi adres fingerprint'i ve koordinatla birlikte kaydeder.

| Senaryo | Sistem davranışı | Harita başlangıcı | Onay |
|---|---|---|---|
| Bina seviyesi güçlü aday (`housenumber` eşit, idari alan uyumlu) | `GEOCODED`, `geocodeMatchLevel=BUILDING` | Aday nokta, yakın zoom | Kullanıcı onayı şart |
| Birden fazla aday | `ADDRESS_AMBIGUOUS`: liste | Seçilen aday | Seçim + onay |
| Yüksek güven, yanlış numara | `BUILDING` **sayılmaz** → `STREET` | Sokak noktası | Pin zorunlu |
| Düşük güven | Uyarı | Aday | Pin önerilir |
| Sokak seviyesi | `STREET`; nokta **kesin konum olarak saklanmaz** | Sokak | Pin zorunlu (`MANUAL_PIN`) |
| Mahalle seviyesi | `NEIGHBORHOOD`; saklanmaz | Mahalle | Pin zorunlu |
| Sağlayıcı mahalle döndürmedi | `PROVIDER_FIELD_MISSING`: bilgi | Aday | Normal |
| Açık il/ilçe uyuşmazlığı | `ADDRESS_MISMATCH`; onay **engellenir** | — | Adres veya pin düzeltilmeli |
| Sonuç yok | `ADDRESS_NOT_FOUND` | İlçe merkezi | Pin zorunlu |
| API hatası / kota | `GEOCODING_*` | İlçe merkezi | Pin ile onay mümkün |
| Manuel pin | Reverse ile kontrol; `ADMIN_MISMATCH` varsa engel, diğerlerinde uyarı | — | Onay |
| Reverse uyuşmazlığı | §19 sınıfları | — | Yalnız `ADMIN_MISMATCH` engeller |
| Eski/gecikmiş yanıt | İstek `addressFingerprint` taşır; yanıt güncel fingerprint'le eşleşmezse atılır | — | `STALE_ADDRESS_FINGERPRINT` (409) |

Ek kurallar:
- **Eşik yok:** Testsiz güven eşiği belirlenmedi. Kural `housenumber` eşitliği + idari uyum + kullanıcı onayıdır. Eşikler canlı test sonrasında, kanıtla birlikte eklenebilir.
- Sokak veya mahalle merkezi kesin konum olarak kaydedilmez. Onaylanan nokta kullanıcının son pin konumudur.
- Sağlayıcı alanının eksik olması ile açıkça yanlış alan dönmesi ayrı ele alınır (`PROVIDER_FIELD_MISSING` ≠ `ADDRESS_MISMATCH`).
- Arayüz metni: "Konum onayı resmî tapu veya adres doğrulaması değildir."
- Otomatik eşleşme düşük çıksa bile manuel pin akışı her senaryoda yayına giden yolu açık tutar. Bu yüzden otomatik başarı oranı yayın yeteneğini değil, **kullanıcı eforunu** belirler.

## 24. Hata yönetimi ve güvenlik

Aşağıdakiler uygulamanın kendi hata kodlarıdır; Geoapify kodları değildir.

| Kod | Tetikleyici | HTTP | Mesaj (TR) | Retry | Manuel pin |
|---|---|---|---|---|---|
| `GEOCODING_UNAVAILABLE` | Ağ hatası, 5xx, 401/403 (yapılandırma), bozuk yanıt, anahtar yok | 503 | "Adres servisine şu anda ulaşılamıyor. Konumu haritadan seçebilirsiniz." | Otomatik 1 (ağ/5xx); kullanıcı tekrar deneyebilir | Evet |
| `GEOCODING_TIMEOUT` | 5 sn aşımı | 504 | "Adres araması zaman aşımına uğradı. Tekrar deneyin veya konumu haritadan seçin." | Kullanıcı | Evet |
| `GEOCODING_QUOTA_EXCEEDED` | 429 veya günlük kota eşiği | 503 (+`Retry-After`) | "Adres araması geçici olarak kullanılamıyor. Konumu haritadan seçebilirsiniz." | Hayır (`Retry-After`'a kadar) | Evet |
| `ADDRESS_NOT_FOUND` | Sonuç yok / boş sorgu | 404 (search) veya 422 | "Adres bulunamadı. Bilgileri kontrol edin veya konumu haritadan işaretleyin." | — | Evet |
| `ADDRESS_AMBIGUOUS` | Birden fazla makul aday | 200 + `candidates[]` | "Birden fazla adres bulundu. Lütfen doğru olanı seçin." | — | Evet |
| `ADDRESS_MISMATCH` | İl/ilçe açık uyuşmazlığı | 422 | "Seçilen konum, girdiğiniz il/ilçe ile uyuşmuyor." | — | Evet (pin düzeltmesi) |
| `INVALID_COORDINATES` | Aralık dışı, NaN, tekil lat/lon | 400 | "Geçersiz konum." | — | — |
| `LOCATION_OUTSIDE_TURKEY` | Sınır + 1 km tampon dışı | 422 | "Konum Türkiye sınırları dışında." | — | Evet |
| `LOCATION_CONFIRMATION_REQUIRED` | `CONFIRMED` olmadan yayın | 400 (mevcut yayın konvansiyonu: `message[]`) | "Yayınlamadan önce konumu haritada onaylayın." | — | — |
| `STALE_ADDRESS_FINGERPRINT` | Onay isteğindeki fingerprint güncel değil | 409 | "Adres bilgileri değişti. Konumu yeniden onaylayın." | — | — |

**Güvenlik [ÖNERİ]:**
- Anahtarlar:
  - `GEOAPIFY_API_KEY` yalnız API sürecinde; `env.validation.ts`'e opsiyonel olarak eklenir. Yoksa servis `GEOCODING_UNAVAILABLE` döner ve uygulama açılır.
  - Tile anahtarı ayrı ve origin kısıtlı.
- Loglar: URL loglanmaz (anahtar query'de). Adres metni loglanmaz; yalnız `cacheKey` hash'i, operasyon, durum ve süre. Script de bu kurala uyuyor.
- Yetki:
  - Geocoding uçları JWT ve ilan/proje yetkili rollerle korunur.
  - Onay uçları sahiplik kontrolünü mevcut owned-scope servislerinden kullanır.
- Güven sınırı: İstemciden gelen `confidence`, `matchLevel`, `locationStatus` ve `source` değerleri **yok sayılır**. Backend bunları yalnız kendi geocoding kaydından (cache satırı veya onay anındaki yeniden hesaplama) üretir.
- Onay işlemi: Onay `(lat, lon, addressFingerprint)` taşır. Backend fingerprint'i yeniden hesaplar; eşleşmezse 409. Adres, koordinat ve durum tek transaction'da yazılır.
- Public uçlar: Mevcut `publicPropertyWhere` / `publicProjectWhere` korunur. Bbox ve yakınlık sorguları da önce bu predicate'e tabi olur.
- **RELEASE BLOCKER — Hazards:** `GET /hazards/properties/:propertyId` (Elif modülü) kimlik doğrulamasız ve görünürlük filtresiz olarak silinmiş, pasif ve taslak ilanların kesin koordinatlarını döndürüyor (FAZ 5.0'da canlı doğrulandı). FAZ 5 bu uca bağlanmıyor ve uca dokunulmadı. **Gerçek kullanıcılara ait kesin konumlar production'da tutulmaya başlamadan önce bu açığın kapatılması zorunludur.**

## 25. FAZ 5.2 backend teknik sözleşmesi [ÖNERİ — kod yazılmadı]

```
apps/api/src/modules/geocoding/
  geocoding.module.ts            imports: PrismaModule, ConfigModule; exports: GeocodingService, LocationValidator
  geocoding.controller.ts
  geocoding.service.ts           normalize → fingerprint → cache → provider → classify
  providers/geocoding-provider.ts   interface + GEOCODING_PROVIDER DI token
  providers/geoapify.provider.ts    native fetch, 5 sn timeout, alan eşleme
  providers/fixture.provider.ts     testler: JSON fixture'dan deterministik yanıt
  address/address-normalizer.ts     norm(), formatStandardAddress()
  address/address-fingerprint.ts    sha256(normalize(yapılandırılmış alanlar + katalog ID'leri))
  location/location-validator.ts    aralık, çift, Türkiye sınırı, idari uyum
  cache/geocoding-cache.service.ts  geocoding_cache + geocoding_usage_daily
```

```ts
interface GeocodingProvider {
  readonly name: 'geoapify' | 'fixture';
  geocode(q: StructuredAddressQuery | { text: string }, o: { lang: 'tr'; limit: number }): Promise<ProviderCandidate[]>;
  reverseGeocode(p: { lat: number; lon: number }, o: { lang: 'tr' }): Promise<ProviderCandidate | null>;
  autocomplete(text: string, scope: { lat: number; lon: number; radiusM: number } | null, o: { lang: 'tr'; limit: number }): Promise<ProviderSuggestion[]>;
}
type ProviderCandidate = {
  lat: number; lon: number; formatted: string;
  street?: string; housenumber?: string; postcode?: string;
  admin: { state?: string; county?: string; city?: string; district?: string; suburb?: string; quarter?: string };
  resultType: string; matchType?: string;
  confidence?: number; confidenceBuilding?: number;
  placeId?: string; source?: string;
};
// Hatalar: GeocodingError(code: GEOCODING_UNAVAILABLE | GEOCODING_TIMEOUT | GEOCODING_QUOTA_EXCEEDED, retryAfterSec?)
```

| Method | Endpoint | Yetki | İstek | Yanıt |
|---|---|---|---|---|
| POST | `/geocoding/search` | JWT; USER, AGENT, CONTRACTOR, CONSTRUCTION_COMPANY | `{ cityId, districtId, neighborhoodId, street?, buildingNo?, buildingName?, siteName?, blockName?, postalCode?, parcelBlock?, parcelNumber? }` | `{ addressFingerprint, standardAddress, candidates: [{ lat, lon, matchLevel, adminAgreement, formatted }], mapCenter }` (ham confidence istemciye yalnız bilgi olarak gider) |
| GET | `/geocoding/autocomplete?q=&districtId=` | Aynı + throttle | — | `[{ street, housenumber?, label }]` |
| POST | `/geocoding/reverse` | Aynı | `{ lat, lon, cityId, districtId, neighborhoodId }` | `{ agreement, formatted, warnings[] }` |
| PUT | `/properties/:id/location`, `/user-properties/:id/location`, `/developer-properties/:id/location` | Mevcut rol + sahiplik | `{ latitude, longitude, addressFingerprint, source: 'GEOCODER' \| 'MANUAL_PIN' }` (source yalnız ipucu; backend doğrular) | Güncel konum durumu |
| PUT | `/projects/:id/location` | Developer + sahiplik | Aynı | Aynı |

- Property ve Project aynı `GeocodingService` ve `LocationValidator`'ı kullanır. Onay mantığı `location/location-confirmation.ts` içinde, tablo bağımsız tutulur.
- Yayın kuralı: `publicationProblems` (ilan) ve proje yayın kuralına `locationStatus=CONFIRMED && addressFingerprint===current` şartı eklenir.
- Adres alanı değişen her `PATCH`'te `locationStatus` `UNVERIFIED`'a döner.
- Testler:
  - Unit testlerde `fixture.provider.ts` kullanılır (`research/faz-5.1/fixtures` biçiminde).
  - E2E'de gerçek ağ çağrısı yok; `GEOCODING_PROVIDER=fixture`.
  - Gerçek API yalnız manuel ve opsiyonel bir "contract smoke" scriptiyle çağrılır.

## 26. Önerilen veri modeli [ÖNERİ — şema değiştirilmedi]

Mevcut alanlar korunur: `cityId`, `districtId`, `neighborhoodId`, `address` (backend'in ürettiği standart açık adres), `latitude`, `longitude`; Property'de ayrıca `location`. Property ve Project'e aynı isimlerle (camelCase, mevcut konvansiyon) şu alanlar eklenir:

| Alan | Tip (DB) | Not |
|---|---|---|
| `street` | text NULL | Cadde/sokak/bulvar |
| `buildingNo` | varchar(20) NULL | Harfli ve `/` destekli; daire no yok |
| `buildingName` | varchar(120) NULL | Apartman adı |
| `siteName` | varchar(120) NULL | Property'de `inSite` ile koşullu |
| `blockName` | varchar(40) NULL | — |
| `postalCode` | char(5) NULL | Opsiyonel |
| `addressNote` | varchar(300) NULL | Ek tarif |
| `parcelBlock`, `parcelNumber` | varchar(20) NULL | **Yalnız Property**; yayında `LAND` için zorunluluk kararı FAZ 5.2'de |
| `locationStatus` | enum `LocationStatus { UNVERIFIED, GEOCODED, CONFIRMED }` NOT NULL default `UNVERIFIED` | Yayın kapısı |
| `locationSource` | enum `LocationSource { GEOCODER_CONFIRMED, MANUAL_PIN }` NULL | Köken (lisans izlenebilirliği) |
| `geocodeProvider` | varchar(30) NULL | `geoapify` |
| `geocodeMatchLevel` | enum `GeocodeMatchLevel { BUILDING, STREET, NEIGHBORHOOD, DISTRICT, OTHER }` NULL | — |
| `geocodeConfidence` | numeric(4,3) NULL | Yalnız bilgi |
| `geocodedAt`, `locationConfirmedAt` | timestamp NULL | — |
| `addressFingerprint` | char(64) NULL | Onay anındaki değer |

- Project'e ayrıca `location geography(Point,4326)` + `projects_sync_location` trigger + GIST eklenir (Property trigger'ının birebir eşi).
- Property'ye `(latitude IS NULL) = (longitude IS NULL)` CHECK'i ve aralık CHECK'i (`NOT VALID` + `VALIDATE`) eklenir.
- Yeni tablolar: `geocoding_cache`, `geocoding_usage_daily`, `turkey_boundary`.
- Hepsi elle yazılmış, yalnız ekleme yapan bir migration ile gelir. `prisma migrate dev` kullanılmaz (FAZ 5.0 §8: Elif'in tablolarını DROP etme riski).
- Yaklaşık public koordinat veya görünürlük alanı **yok**.

## 27. Tespit edilen riskler

| # | Seviye | Risk | Kanıt | Önlem / aşama |
|---|---|---|---|---|
| R1 | **KRİTİK** | Kalıcı saklama ve ML kullanımı Geoapify şartlarında tanımsız | Terms v5; §3 | Geoapify'a yazılı soru; `locationSource` ile köken izleme; 5.2'ye koşullu geçiş |
| R2 | **KRİTİK** | Hazards koordinat sızıntısı (Elif) | FAZ 5.0 canlı GET | Release blocker; dokunulmadı |
| R3 | **YÜKSEK** | Türkiye doğruluğu bilinmiyor (0 çağrı) | §10 | Anahtar + canlı test |
| R4 | YÜKSEK | Bina adayının kesin konum sanılması / interpolasyon | Doküman: `match_type` tüm bileşenleri garanti etmez | Kullanıcı onayı zorunlu, `housenumber` eşitliği |
| R5 | YÜKSEK | Tile tüketiminin ortak kotayı eritmesi | §22 hesap | Lazy harita, ücretli plan, izleme |
| R6 | ORTA | lon,lat (filter/bias) ve lat,lon (parametre) sıra karışıklığı | Doküman | Tek yardımcı fonksiyon; NEG-23 ve REV-F12 testleri; sınır kontrolü |
| R7 | ORTA | Geoapify il/ilçe alan anlamının bölgeye göre değişmesi | Belgelenmemiş | ID ana kaynak; `adminFieldMapping` ölçümü |
| R8 | ORTA | Sınır dosyasının kaynağı ve lisansı belirsiz; kıyı 66 m sapma | §21 | Teyit veya alternatif kaynak; 1 km tampon |
| R9 | ORTA | Test seti adresleri teyitsiz, referans 0 | §9 | Resmî site teyidi + manuel referans |
| R10 | ORTA | Katalog adı farkları (6/55) ve test kirliliği | §19 SQL | Normalizasyon; ID ana kaynak; ayrı temizlik |
| R11 | DÜŞÜK | 400/401 hata gövdeleri belgelenmemiş | Doküman | Fixture + canlı ilk çalıştırmada gözlem |
| R12 | DÜŞÜK | Anahtar sızıntısı | — | Ayrı anahtarlar, origin/IP kısıtı, log politikası |

## 28. Açık ürün kararları

1. Geoapify hesabı ve iki anahtar (aynı projede, ortak kota) oluşturulsun mu? Production'da ücretli plan bütçesi var mı?
2. Kalıcı saklama, PostGIS analizi ve ML kullanımı için Geoapify'dan yazılı teyit istensin mi? Yanıt gelene kadar ML kullanımı askıya alınsın mı? (Öneri: evet.)
3. Test setindeki adreslerin resmî sitelerden teyidi ve bağımsız referans koordinatlarının (en az 30 bina adresi için uydu görüntüsünden manuel işaretleme) kimin tarafından hazırlanacağı.
4. Türkiye sınırı: mevcut dosyanın kökeni teyit edilsin mi, yoksa geoBoundaries veya Natural Earth mı kullanılsın?
5. Arsa ilanlarında ada/parsel yayında zorunlu mu?
6. Public detay haritası kendiliğinden mi yüklensin, "Haritayı göster" ile mi? (Kota etkisi §22.)
7. Varsayılan harita stili (`positron` önerisi) görsel onaydan sonra kesinleşsin mi?
8. Büyükşehir olmayan illerde köy desteği için resmî veri kaynağı araştırması ayrı görev olarak açılsın mı?

## 29. FAZ 5.2'ye geçiş değerlendirmesi

**Koşulsuz geçiş önerilmez.** Ön koşullar:
1. `GEOAPIFY_API_KEY` sağlanır ve `--live` çalıştırılır (≈312 kredi, ≈6 dk). Sonuçlar bu raporun §10–18 bölümlerine işlenir.
2. En az bina numaralı adreslerde (18 + eklenecekler) bağımsız referans hazırlanır.
3. Kalıcı saklama ve ML konusunda Geoapify'ın yazılı yanıtı alınır veya kullanıcı riski bilerek, ML'i kapsam dışı tutup kabul eder.

FAZ 5.2 için hazır olanlar:
- Veri modeli, hata sözleşmesi, cache ve kota tasarımı, sağlayıcı arayüzü ve fixture yaklaşımı.
- Bunlar Geoapify'ın Türkiye doğruluğundan bağımsız. Manuel pin akışı her durumda yayın yolunu açık tutuyor.
- Bu nedenle 5.2 tasarımı, canlı ölçüm yalnız eşik ve uyarı metinlerini etkileyecek şekilde kurgulandı.

## 30. Sonuç

- **Resmî koşullar ve API sözleşmeleri:**
  - Ücretsiz plan, ticari kullanım, kredi maliyetleri, tile atfı ve anahtar kısıtlama seçenekleri resmî kaynaklardan doğrulandı.
  - Sonuçların kalıcı saklanması ve ML'de kullanımı Geoapify belgelerinde **tanımsız**. OSMF rehberi tekil sonuçların saklanmasına izin veriyor, sistematik veri setine dönüştürmeye ise sınır koyuyor.
- **Teknik hazırlık:** Veri seti, tekrar çalıştırılabilir script ve FAZ 5.2 sözleşmesi hazır.
- **Gerçek doğruluk testleri yapılamadı:** API anahtarı yok, ölçüm BLOCKED.
- **Kabul kriterleri:** Canlı testler ve referans metrikleri karşılanmadığı için FAZ 5.1 **COMPLETE değildir**.

```text
FAZ 5.1 PREPARATION             = READY (veri seti, script, fixture 31/31, sözleşme)
GEOAPIFY OFFICIAL TERMS          = PASS (incelendi; Terms v5 2024-02-02, pricing 2026-12-10)
GEOAPIFY FREE PLAN               = PASS — 3.000 kredi/gün, 5 rps, ticari kullanım serbest, kart yok, atıf zorunlu
PERMANENT COORDINATE STORAGE     = NOT VERIFIED — Geoapify'da yazmıyor; OSMF rehberi tekil sonuçlara izin veriyor
SPATIAL ANALYSIS USAGE            = NOT VERIFIED — açık izin/yasak yok
ML DATASET USAGE                 = NOT VERIFIED — kritik belirsizlik; yazılı teyit gerekli
BACKEND API KEY                  = BLOCKED — yok
FRONTEND TILE KEY                = BLOCKED — yok
FORWARD GEOCODING                = PARTIAL — sözleşme belgelendi, canlı test BLOCKED
STRUCTURED ADDRESS SEARCH        = BLOCKED (hazır)
FREE TEXT ADDRESS SEARCH         = BLOCKED (hazır)
VALID ADDRESS TESTS              = 100 hazır / 0 çalıştı — BLOCKED
NEGATIVE ADDRESS TESTS           = 23 hazır / 0 canlı; hata yolları fixture ile 10/10 PASS
VERIFIED BUILDING MATCH RATE     = NOT VERIFIED (referans 0/100, çağrı 0)
REFERENCE COORDINATE COVERAGE    = 0/100 — prosedür hazır
DISTANCE ERROR METRICS           = NOT VERIFIED (hesaplama kodu hazır)
REVERSE GEOCODING                = PARTIAL — sözleşme belgelendi; 36 test hazır, BLOCKED
AUTOCOMPLETE                     = PARTIAL — sözleşme belgelendi; 22 test hazır, BLOCKED; mahalleye kesin sınırlama yok (poligon yok)
MAP TILES                        = PARTIAL — Leaflet/RL5 uyumu belgelendi; anahtar yok, render edilmedi
TURKEY ADDRESS MATCHING          = READY (strateji) / NOT VERIFIED (alan eşlemesi canlı ölçülmedi); katalog 100/100 il-ilçe, 49/55 mahalle
LAND ADDRESS STRATEGY            = READY — ada/parsel veri alanı + zorunlu manuel pin
RURAL ADDRESS STRATEGY           = PARTIAL — büyükşehir köyleri katalogda; diğer iller için veri kaynağı gerekli
PROJECT ADDRESS STRATEGY         = READY — temsili nokta + manuel pin; bağlı ilan ön doldurma
TURKEY BOUNDARY STRATEGY          = READY (öneri) — mevcut GeoJSON geçerli ama kökeni/lisansı belirsiz, kıyı 66 m; 1 km tampon
LOCATION VALIDATION CONTRACT     = READY (eşiksiz; eşikler canlı testten sonra)
CACHE AND QUOTA STRATEGY         = READY — PostgreSQL cache; tile trafiği ücretsiz kotayı aşabilir
BACKEND TECHNICAL CONTRACT       = READY (taslak, kod yok)
DATABASE DESIGN PROPOSAL         = READY (taslak, şema değişmedi)
CRITICAL BLOCKERS                = 3 — API anahtarı yok; saklama/ML izni teyitsiz; hazards sızıntısı (release blocker)
DEV DATA                         = DEĞİŞMEDİ (yalnız SELECT)
ELIF SOURCE                      = DEĞİŞMEDİ (sınır GeoJSON yalnız okundu)
APPLICATION SOURCE CHANGES       = YOK (yalnız research/faz-5.1/ ve bu rapor)
COMMIT / PUSH                    = YAPILMADI
FAZ 5.1                          = BLOCKED — API KEY REQUIRED (hazırlık tamam, canlı ölçüm bekliyor)
FAZ 5.2                          = NOT READY — koşullu: canlı test + saklama/ML teyidi sonrası
```

### Git'e dahil edilmesi önerilen dosyalar

- `FAZ-5.1-geoapify-raporu.md`
- `research/faz-5.1/README.md`
- `research/faz-5.1/dataset/` (addresses.json, addresses.csv, negative-cases.json, reverse-fixed-points.json, autocomplete-cases.json)
- `research/faz-5.1/fixtures/geoapify-fixtures.json`
- `research/faz-5.1/scripts/build-dataset.mjs`, `research/faz-5.1/scripts/geoapify-faz51.mjs`
- `research/faz-5.1/results/.gitignore` (canlı sonuçlar **dahil edilmez**)
