# YUVA Gayrimenkul Platformu — Deprem Analizi ve Güvenli Muhit Analizi Modülleri

## Teknik Proje Raporu

| | |
|---|---|
| **Proje** | YUVA — gayrimenkul ilan, konut projesi ve konumsal analiz platformu (bitirme projesi) |
| **Kapsam** | Deprem Analizi (FAZ 6) ve Güvenli Muhit Analizi (FAZ 7) modülleri |
| **İncelenen kod durumu** | Dal `feature/deprem-guvenli-muhit`, HEAD `8f34051` (çalışma ağacı temiz) |
| **Rapor tarihi** | 21.12.2026 |
| **Algoritma sürümleri** | Deprem `yuva-eq-2.0.1` · Mahalle endeksi `yuva-nbh-access-v1` · Konum erişimi `yuva-loc-access-v1` · Kümeleme `yuva-nbh-kmeans-v1` |
| **Görsel ve diyagram klasörü** | `Deprem_ve_Guvenli_Muhit_Raporu/` |

---

## Bu rapor nasıl hazırlandı?

Bu rapor yalnız inceleme, doğrulama ve belgeleme amacıyla hazırlandı. Kaynak kod, veritabanı, algoritmalar veya arayüz **değiştirilmedi**; commit, push veya deployment yapılmadı.

Bilgiler dört kaynaktan alındı ve birbirleriyle karşılaştırıldı:

1. **Kaynak kod.** `apps/api/src/modules/{hazards,neighborhood-intelligence,spatial}`, `apps/api/prisma/*.mjs`, `apps/api/prisma/migrations/*`, `apps/web/src/components/{analysis,admin}`, `yuvaveriler/scripts/*.py`.
2. **Çalışan geliştirme veritabanı.** Docker içindeki `emlak` veritabanında yalnız `SELECT` sorguları çalıştırıldı. Rapordaki bütün sayılar 21.12.2026 tarihinde bu veritabanından okundu.
3. **Çalışan uygulama.** `http://localhost:3002` üzerindeki uygulamanın kamuya açık ekranlarının görüntüleri bu çalışmada alındı.
4. **Önceki paket raporları.** `YUVA-FAZ6-*` ve `YUVA-FAZ7-*` raporları kullanıldı. Bu raporlardaki ölçümler mümkün olduğunda yeniden kontrol edildi. Yeniden ölçülemeyenler metinde **"önceki rapordan"** diye işaretlendi.

Rapordaki durum etiketleri şu anlamlarda kullanılır:

| Etiket | Anlamı |
|---|---|
| **Tamamlandı** | Kodda var ve çalışıyor |
| **Test edildi** | Otomatik testi var veya bu çalışmada çalıştırıldı |
| **Doğrulanamadı** | Bu çalışmada kontrol edilemedi |
| **Planlandı / öneri** | Yapılmadı |

---

## İçindekiler

1. Projenin genel yapısı
2. Veri setleri ve veri kaynakları
3. Veri ön işleme ve özellik mühendisliği
4. Deprem Analizi modülü
5. Güvenli Muhit Analizi modülü
6. Algoritmalar ve model geliştirme süreçleri
7. Backend, API ve veritabanı yapısı
8. Kullanıcı arayüzü
9. Admin paneli ve analiz yönetimi
10. Uçtan uca analiz senaryoları
11. Test ve doğrulama çalışmaları
12. Sistem mimarisi ve teknik diyagramlar
13. Sonuç, sınırlılıklar ve gelecek çalışmalar
14. Kaynakça ve teknik kanıtlar
- Ek A — Kaynak kod ile önceki belgeler arasındaki çelişkiler
- Ek B — Teknik referans tablosu

---

# 1. Projenin Genel Yapısı

## 1.1 Projenin amacı ve çözdüğü problem

YUVA, bireysel kullanıcıların, emlakçıların, müteahhitlerin ve inşaat firmalarının satılık ya da kiralık ilan ve konut projesi yayımladığı bir gayrimenkul platformudur. Klasik ilan sitelerinde alıcı, bir konutun **bulunduğu yerin** iki önemli özelliğini kendisi araştırmak zorundadır:

- Konumun bölgesel **deprem tehlikesi** ne düzeydedir?
- Konutun çevresinde sağlık, ulaşım, eğitim, yeşil alan ve günlük ihtiyaç hizmetlerine **erişim** ne düzeydedir?

Bu iki modül, bu soruları ilanın onaylanmış koordinatından otomatik olarak cevaplar. Sonuçlar ilan ve proje detay sayfalarında kaynak, yöntem ve sınırlılık bilgisiyle birlikte gösterilir.

## 1.2 İki modülün amacı, kapsamı ve önemi

| | Deprem Analizi | Güvenli Muhit Analizi |
|---|---|---|
| **Sorulan soru** | "Bu konumun bölgesel deprem tehlikesi Türkiye geneline göre nerededir?" | "Bu mahallede ve bu konumda temel hizmetlere kuş uçuşu erişim ne düzeydedir?" |
| **Coğrafi kapsam** | Türkiye geneli. TDTH grid kapsamı ve Türkiye sınırı içindeki her onaylı koordinat | Konya pilotu: Karatay, Meram ve Selçuklu ilçelerindeki 204 mahalle |
| **Ana çıktı** | Göreli Deprem Tehlike Skoru (0–100) ve beş göreli sınıf | Mahalle Hizmet Erişim Endeksi (0–100) ve beş erişim sınıfı; ayrıca konuma özel en yakın hizmet mesafeleri |
| **Destekleyici çıktı** | AFAD TDTH parametreleri, en yakın 3 diri fay, geçmiş deprem istatistikleri, harita ve grafikler | 5 kategori ve 14 hizmet türü puanı, yarıçap ve kategori filtreli hizmet haritası |
| **Bilimsel türü** | **Konumsal deprem tehlikesi (hazard) gösterimi.** Deprem tahmini veya deprem riski hesabı değildir | **Kural tabanlı, ağırlıklı konumsal erişilebilirlik endeksi.** Suç veya bina güvenliği ölçümü değildir |
| **Makine öğrenmesi** | Yok | Yalnız yardımcı K-Means profili; puana girmez, kamu ekranında gösterilmez |

Kod, adlandırma konusunda bilinçli olarak temkinlidir. "Güvenli Muhit" bir ürün adıdır. Endeksin açıklamasında ve her API yanıtında şu uyarı yer alır: "Suç, bina veya yaşam güvenliği ölçümü değildir; deprem skorunu içermez" (`ACCESS_DISCLAIMER`, `access-presentation.ts`). Deprem tarafında da benzer bir uyarı vardır: "Deprem olma olasılığı, bina hasarı veya güvenlik garantisi bildirmez" (`EARTHQUAKE_DISCLAIMER`, `earthquake-analysis.service.ts:54`).

## 1.3 Kullanılan teknolojiler

| Katman | Teknoloji | Bu modüllerdeki kullanımı |
|---|---|---|
| Monorepo | npm workspaces (`apps/api`, `apps/web`) | — |
| Backend | **NestJS 11**, TypeScript, class-validator/class-transformer | Controller, servis, DTO doğrulama, guard yapısı |
| ORM | **Prisma 7.10** (adapter-pg) | Tablo erişimi; konumsal sorgular `$queryRaw` ve `Prisma.sql` ile parametreli SQL |
| Veritabanı | **PostgreSQL 16 + PostGIS 3.5** | `geography`/`geometry`, GiST indeksleri, `ST_Distance`, `ST_DWithin`, KNN `<->`, `ST_SquareGrid`, `ST_Transform` (EPSG:3035, LAEA) |
| Frontend | **React 19**, Vite, wouter (yönlendirme), **TanStack Query** (sunucu durumu), shadcn/Radix (sekmeler, bileşenler), Tailwind | Sekmeli detay sayfaları, analiz panelleri, admin ekranları |
| Harita | **Leaflet** (OSM/Geoapify karoları) | Deprem haritası, hizmet haritası, admin mahalle haritası |
| Grafik | Uygulamanın kendi SVG/React grafik bileşenleri (`earthquake-charts.tsx`) | Yıllık deprem sayısı, büyüklük ve derinlik dağılımı |
| Çevrim dışı işleme | Node.js betikleri (`.mjs`, `pg` sürücüsü), **Python 3 standart kütüphanesi** (K-Means ve doğrulama betikleri bağımlılıksız yazıldı) | Ön işleme, referans dağılımı, mahalle endeksi, kümeleme, bağımsız doğrulama |
| Çalıştırma | Docker Compose (postgres, api, web) | Geliştirme ortamı `localhost:3002` |
| Test | Jest (birim ve E2E), izole `emlak_test` veritabanı | §11 |

## 1.4 Katmanlı mimari

Sistem dört katmandan oluşur. Ayrıntılı diyagram §12.1'dedir.

1. **Veri hazırlama katmanı (çevrim dışı).** Ham veriler `yuvaveriler/raw/` altında saklanır ve Git'e eklenmez. `apps/api/prisma/*.mjs` betikleri bu verileri veritabanına aktarır, temizler, tekilleştirir ve referans dağılımlarını üretir. Bu betikler varsayılan olarak **dry-run** çalışır. Gerçek yazma için `--apply --confirm-target=emlak` gerekir.
2. **Veritabanı katmanı.** Ham ve işlenmiş veri tabloları, analiz sonuç tabloları (`location_analyses`, `neighborhood_analyses`) ve PostGIS SQL fonksiyonları (`hazard_tdth_value`, `hazard_percentile_rank`, `neighborhood_service_access`) bu katmandadır.
3. **Backend katmanı.**
   - Ortak `spatial` modülü: görünürlük, konum doğrulama, analiz yaşam döngüsü ve olaylar.
   - `hazards` modülü: deprem analizi.
   - `neighborhood-intelligence` modülü: Güvenli Muhit.

   Hesaplama servis katmanında ve SQL fonksiyonlarında yapılır. Saf puanlama fonksiyonları ayrı dosyalardadır (`earthquake-score.ts`, `service-access-scoring.ts`). Bu ayrım hem test edilebilirliği sağlar hem de toplu betiklerle aynı kodun paylaşılmasına izin verir.
4. **Sunum katmanı.** React bileşenleri backend'in döndürdüğü sınıfı ve durumu gösterir. Örneğin `earthquake-presentation.ts` içindeki yorum şunu söyler: "burada puandan sınıf HESAPLANMAZ".

## 1.5 Modüller arasındaki ilişki

İki analiz **algoritma olarak birbirinden bağımsızdır**:

- Deprem skoru Güvenli Muhit endeksine girmez.
- Güvenli Muhit endeksi de deprem skoruna girmez.
- Veritabanındaki `neighborhood_analyses.hazardScore` sütunu ilk sürümden kalmıştır ve 204 satırın hepsinde boştur (§7.6).

Buna karşılık iki modül **aynı altyapıyı paylaşır**:

| Ortak parça | Dosya | Görevi |
|---|---|---|
| `LocationSubjectService` | `spatial/location-subject.service.ts` | İlan veya projeyi okur. Görünürlüğü denetler: taslak, pasif, silinmiş, moderasyonla engellenmiş ya da hesabı askıya alınmış kayıtlar yalnız sahibine ve ADMIN'e görünür, diğer kullanıcılara 404 döner. Onaylı konumu ve konum parmak izini üretir |
| `SpatialQueryService` | `spatial/spatial-query.service.ts` | Koordinat doğrulama, jeodezik mesafe, katalog mahallesi ile poligon karşılaştırması |
| `LocationAnalysisService` | `spatial/location-analysis.service.ts` | `location_analyses` tablosunda analiz türü başına tek kayıt tutar. Tazelik denetimi, süreç içi tek uçuş (single-flight) ve `pg_advisory_xact_lock` ile eşzamanlılık kontrolü yapar |
| `LocationAnalysisEvents` | `spatial/location-analysis.events.ts` | İlan veya proje yayımlandığında ve konumu değiştiğinde iki analiz servisine "hesapla" olayı yollar (`properties.service.ts`, `projects.service.ts`) |
| Sekmeli detay sayfası | `web/src/components/analysis/detail-tabs.tsx` | `?sekme=deprem` ve `?sekme=guvenli-muhit` |
| Özet etiketleri | `analysis-summary-labels.tsx` | İlan kartının sağ sütununda iki analizin tek satırlık özeti |

Kısacası iki modül **ilişkili bir yaşam döngüsüyle ama bağımsız algoritmalarla** çalışır. Konum değişince bir veritabanı tetikleyicisi (`location_analyses_mark_stale`) o kaydın **her iki** analizini de "güncelliğini kaybetmiş" (STALE) olarak işaretler. Ardından her modül kendi hesabını yeniden yapar.

# 2. Kullanılan Veri Setleri ve Veri Kaynakları

Ham veriler `yuvaveriler/raw/` altında tutulur. Lisans koşulları nedeniyle bu klasör **Git'e eklenmez**. Veritabanındaki kayıt sayıları 21.12.2026 tarihinde `emlak` veritabanından sorgulandı.

## 2.1 Deprem Analizi veri setleri

### 2.1.1 AFAD deprem kataloğu

| Özellik | Değer |
|---|---|
| Kaynak | AFAD Deprem Dairesi Başkanlığı. Veritabanında kaynak kodu `AFAD_EVENT_API` |
| Elde ediliş | Kayıtların büyük kısmı Elif'in çalışmasında AFAD portalından dört CSV dışa aktarımıyla toplandı. 1.000 kayıt AFAD API'sinden (`servisnet.afad.gov.tr/apigateway/deprem/apiv2/event/filter`, `afad.service.ts:27`) geldi. Veriler Elif'in veritabanı yedeğinden `import-elif-datasets.mjs` ile aktarıldı |
| Dosya | `yuvaveriler/raw/earthquakes/afad/afad_earthquakes.csv` (392.246 satır; tablonun dışa aktarımı) ve `afad_raw_import_stage.csv` (416.795 satır; aşamalama). Klasör boyutu ~96 MB |
| Kayıt sayısı (DB) | **392.246** |
| Tarih aralığı | 03.01.1990 – 28.11.2026 (UTC, düzeltilmiş) |
| Büyüklük aralığı | M 0,00 – 7,70 |
| Coğrafi kapsam | Türkiye ve çevresi. 76.832 kayıt (%19,6) Türkiye sınırı dışındadır |
| Tablo | `earthquake_events` (`provider = 'AFAD'`) |

**Sütunlar ve kullanım durumu.** Yaygın sütunlar (`provider`, `occurredAt`, `location`, `magnitude`, `magnitudeType`, `depthKm`, `qualityFlags`, `isCanonical`) USGS kataloğu için de aynı anlamda kullanılır. USGS bölümü yalnız farklı olan noktaları belirtir.

| Sütun | Tip | Anlamı | Analizde |
|---|---|---|---|
| `externalId` | text | AFAD olay kimliği | Tekilleştirme |
| `provider` | enum | `AFAD` veya `USGS` | Kaynak dağılımı |
| `occurredAt` | timestamp | Olay zamanı, UTC | Dönem filtreleri (1/5/10/30 yıl), yıllık dağılım |
| `occurredAtOriginal` | timestamp | Düzeltme öncesi değer | İzlenebilirlik; analizde kullanılmaz |
| `latitude`, `longitude` | numeric | Merkez üssü | `location` üretimi |
| `location` | geography(Point) | Tetikleyici ile türetilir | Yarıçap sorguları (`ST_DWithin`) |
| `depthKm` | numeric | Derinlik | Derinlik dağılımı grafiği. **Skora girmez** |
| `magnitude` | numeric | Büyüklük | M ≥ 3 karşılaştırma eşiği, en büyük deprem, büyüklük dağılımı |
| `magnitudeType` / `magnitudeTypeStd` / `magnitudeFamily` | text | Ham tür (ML, Ml, Md, Mw…), standart yazım, aile | Tür dağılımı. Türler birbirine **dönüştürülmez** |
| `eventType` | text | Olay türü | AFAD CSV'sinde **boş** (391.246 kayıt). Bu yüzden kullanılmaz |
| `locationText` | text | Yer adı | Yalnız gösterim |
| `rawPayload` | jsonb | Ham satır | Zaman düzeltmesinin kanıtı |
| `qualityFlags` | text[] | Kalite bayrakları (§3.1) | Belirsizlik sayıları |
| `isCanonical`, `canonicalEventId` | bool, uuid | Tekil olay işareti ve bağlı olduğu olay | **Bütün sayımlar yalnız `isCanonical` kayıtlarla yapılır** |

**Kalite ve sınırlılıklar.**

- Katalog tamlığı zamanla değişir. 1993'te 1, 1997'de 0 AFAD kaydı vardır. 2021'den itibaren alt büyüklük sınırı M2'ye çıkar.
- 142.112 kayıt sabit derinlik şüphesiyle işaretlidir. Bunlar özellikle 7 km derinlikte yığılır.
- AFAD CSV zamanları UTC değildir; düzeltme ayrıntısı §3.1.2'dedir.
- **Kullanım koşulları doğrulanmadı.** Bu nedenle production ortamında yayın koruması vardır (§7.5).

### 2.1.2 USGS deprem kataloğu

| Özellik | Değer |
|---|---|
| Kaynak | USGS FDSN Event Web Service (`earthquake.usgs.gov/fdsnws/event/1/query`). Kaynak kodu `USGS_EARTHQUAKE_API` |
| Elde ediliş | GeoJSON yanıtları. Sorgu kutusu enlem 34–43, boylam 25–46, `minmagnitude=2` (`usgs.service.ts:118-129`) |
| Dosya | `yuvaveriler/raw/earthquakes/usgs/usgs_earthquakes.csv` (13.458 satır, 2,3 MB) |
| Kayıt sayısı | **13.458** |
| Tarih / büyüklük | 10.01.1990 – 24.11.2026, M 2,0 – 7,8 |
| Lisans | Kamu malı; atıf: "Earthquake data courtesy of the U.S. Geological Survey" |
| Sınırlılık | `locationText` alanında 5.207 kayıtta Türkçe karakter kaybı (`?`) vardır. Orijinal metin korundu, düzeltme tahmini yapılmadı. 1999 İzmit ana şoku USGS setinde bulunmaz |

Sütunlar AFAD ile aynı tablodadır.

### 2.1.3 AFAD Türkiye Deprem Tehlike Haritası (TDTH-2018) parametreleri

| Özellik | Değer |
|---|---|
| Kaynak | AFAD, `tdth.afad.gov.tr/downloads/parametre.xlsx`. Kaynak kodu `AFAD_TDTH_2018`, sürüm "TDTH-2018 (parametre.xlsx, son değişiklik 2018-01-04)" |
| Dosya | `yuvaveriler/raw/afad_tdth/parametre.xlsx` (2,8 MB; SHA-256 değeri kayıtlıdır). Aynı klasörde `proje-dokumani.pdf` ve `harita-kullanim-izni-tr.docx` bulunur |
| Kapsam | 0,1° aralıklı **14.036 grid düğümü** × 16 değer = **224.576 satır** (`hazard_location_values`) |
| Parametreler | PGA (g), PGV (cm/s), SS (g, 0,2 s), S1 (g, 1,0 s) |
| Deprem düzeyleri | DD-1 (2475 yıl, 50 yılda %2), **DD-2 (475 yıl, 50 yılda %10)**, DD-3 (72 yıl), DD-4 (43 yıl) |
| Referans zemin | Vs30 = 760 m/s jenerik kaya. Proje dokümanının 7., 8. ve 15. sayfalarından doğrulandı; değerler yerel zemin büyütmesi içermez |
| Kullanılan | **Skorun tek girdisi DD-2 PGA'dır.** Diğer 15 değer teknik tabloda bilgi amaçlı gösterilir |
| Lisans | **Yayın izni alınmadı.** Kullanım izin formu klasördedir. Veri yalnız yerel geliştirme amacıyla kullanılmaktadır |

### 2.1.4 MTA Türkiye Diri Fay Haritası (2026)

| Özellik | Değer |
|---|---|
| Kaynak | Elmacı, H. vd. (2026), *Türkiye Diri Fay Haritası*, MTA Özel Yayın Serisi-60. Kaynak kodu `MTA_TDFH_2026` |
| Dosya | `yuvaveriler/raw/faults/mta_fault_segments.geojson` (33 MB) |
| Kayıt | **12.965 segment**, 486 fay kimliği, toplam 28.748,9 km (önceki rapordan) |
| Kullanılan alanlar | `FAY_NO`, `FAY_ADI`, `SEGMENT_ADI`, `SEGMENT_NO`, geometri. `AKTIVITE`, `FAY_TIPI` ve kayma türü kodları **yalnız gösterilir**. Kod lejantı veride bulunmadığı için bu kodlardan sonuç çıkarılmaz |
| Kalite notu | MTA, boş alanları `'<Null>'` **metni** olarak saklar. Kod hem `''` hem `'<Null>'` değerini boş sayar (`mtaText`, `earthquake-analysis.queries.ts`). Geometriler geçerlidir ve tekrar içermez |
| Lisans | **Yayın izni alınmadı.** MTA yazılı izin şartı koyar ve ticari kullanımı yasaklar (önceki rapordan) |

### 2.1.5 geoBoundaries ADM0 (Türkiye sınırı)

- Lisans: CC BY-SA 2.0.
- Türkiye sınırı 813 parçadan oluşur.
- Kullanım yerleri:
  - eşit alanlı referans dağılımının örnekleme alanı;
  - "koordinat Türkiye içinde mi?" denetimi;
  - AFAD kayıtlarının `OUTSIDE_TURKEY_BOUNDARY` bayrağı.

### 2.1.6 Türetilmiş veri seti: referans dağılımı

`hazard_reference_distributions` ve `hazard_reference_samples` tabloları bir **ham veri değildir**. Bunlar `build-hazard-reference.mjs` betiğinin ürettiği bir referans setidir:

| Özellik | Değer |
|---|---|
| Kod | `TR-ADM0-LAEA-2KM-TDTH2018-DD2-PGA-v1` (etkin) |
| Örnek sayısı | **195.039** |
| Örnekleme | Türkiye kara alanı, LAEA (φ₀ = 39°, λ₀ = 35°) projeksiyonunda 2.000 m ızgara |
| Değer | Her hücre merkezinin DD-2 PGA değeri; analizle aynı enterpolasyon fonksiyonu kullanılır |
| Bütünlük | Değerlerin SHA-256 değeri `valuesChecksum` sütununda saklanır |

## 2.2 Güvenli Muhit veri setleri

Veritabanında `neighborhood_data_sources` tablosu beş kaynak tanımlar:

| `sourceKey` | Ad | Lisans | Toplam kayıt | Kanonik kayıt |
|---|---|---|---:|---:|
| `OPENSTREETMAP` | OpenStreetMap Türkiye POI (Elif aktarımı) | ODbL-1.0 | 197.255 | 127.640 |
| `OSM_OVERPASS_KONYA_PILOT` | OSM Overpass Konya pilot çıkarımı | ODbL-1.0 | 2.102 | 1.317 |
| `KONYA_KBB_ACIKVERI` | Konya BB Açık Veri Portalı (park, acil sağlık…) | CC-BY-4.0 | 2.102 | 1.815 |
| `KONYA_KBB_GTFS` | Konya toplu taşıma GTFS (2026-11) | CC-BY-4.0 | 4.256 | 4.256 |
| `KONYA_KBB_HIZMET_KAYITLARI` | Konya BB: ASM, okul, pazar, ATM, KonyaKart bayi | CC-BY-4.0 | 970 | 970 |
| **Toplam** | | | **206.685** | **135.998** |

### 2.2.1 OpenStreetMap hizmet noktaları (POI)

| Özellik | Değer |
|---|---|
| Elde ediliş | Elif'in Türkiye geneli OSM çıkarımı (`yuvaveriler/raw/poi`). Konya pilotu için Overpass API ile ek çıkarım yapıldı (`yuvaveriler/raw/osm_overpass_konya/poi-*.json`, `pilot-green-geom.json`) |
| Tablo | `neighborhood_pois` |
| Sütunlar | `category` (OSM ham kategori), `name`, `normalizedName`, `latitude`/`longitude`, `location` (geography), `geometry` (alan geometrisi; park gibi alanlarda), `neighborhoodId`, `sourceAttributes` (jsonb), `qualityFlags`, `isCanonical`, `canonicalPoiId` |
| Kalite sorunları | Kapalı yollar iki kez yazılmıştı (`area/2N` = `way/N`; 69.220 kimlik çifti). 71.904 kayıtta gerçek ad yerine yer tutucu ad vardı (ör. `place_of_worship (a2232534378)`). Pilot alanda OSM; resmî otobüs duraklarının yalnız %21'ini, ASM'lerin %21'ini ve semt pazarlarının %25'ini içeriyordu |

### 2.2.2 OSM yerleşim alanları (`landuse=residential`)

- Dosya: `yuvaveriler/raw/osm_overpass_konya/landuse-residential.json`.
- SHA-256 ve OSM zaman damgası analiz meta verisine yazılır.
- **Hizmet noktası olarak değil, örnekleme alanı olarak kullanılır.** Bu alan bir mahallenin "yaşanan kısmını" tanımlar.

### 2.2.3 Konya Büyükşehir Belediyesi Açık Veri Portalı (CC BY 4.0)

Dosyalar `yuvaveriler/raw/konya_acikveri/` altındadır (toplam ~79 MB). Kaynak adresleri, boyutları ve SHA-256 değerleri şu dosyalarda kayıtlıdır:

- `yuvaveriler/metadata/faz7-paket1-sources.json`
- `yuvaveriler/metadata/faz7-paket2-sources.json`

| Dosya | Kullanımı |
|---|---|
| `mahalleler-2024.geojson` | 55 eksik pilot mahalle sınırı. Ayrıca OSM sınırlarının IoU denetimi |
| `gtfs_11_2026/` | 4.256 durak ve hafta içi 07–19 arası kalkış sayısı (`sourceAttributes.weekdayDepartures0719`) |
| `aile-sagligi-merkezleri-2024.geojson` | 86 ASM |
| `okullar.geojson` | 479 okul |
| `pazar_yerleri_konum.csv` | 60 semt pazarı |
| `atm_konumlari.csv` | 120 ATM |
| `konyakart-dolumnoktalari.html` | 225 market (bayi olan marketler) |
| `parklar.geojson`, `acil-saglik-2024.geojson` | Parklar ve 27 ASHİ |
| `bankalar`, `hastaneler`, `salk-tesisleri`, `avm_2024` | Yalnız kapsam denetimi; tabloya eklenmedi |
| Nüfus dosyaları (`ilcelere-gore-nufus-2025.xlsx` vb.) | **Kullanılmadı.** İlçe düzeyindedir; mahalle düzeyinde demografi yoktur |
| `hava-kalitesi-istasyon-konumlari.csv`, `gurultu_istasyonlari_2024.xlsx` | **Kullanılmadı.** İstasyonlar mahalle çözünürlüğünde değildir |

### 2.2.4 Mahalle sınırları ve mahalle kataloğu

| Tablo | Kayıt | Kaynak |
|---|---:|---|
| `neighborhoods` | 31.923 | Adres kataloğu (FAZ 5). `sourceId` ile makineler arası eşleme yapılır |
| `neighborhood_boundaries` | 12.146 | 12.091 OpenStreetMap + 55 Konya BB "Konya Mahalleleri 2024" |
| `pilot_neighborhoods` (görünüm) | 204 | Karatay, Meram ve Selçuklu |

İki kaynağın ortak olduğu 149 sınırda IoU (kesişim/birleşim) medyanı 0,991, en düşük değer 0,906'dır (önceki rapordan). Yapay poligon üretilmedi.

### 2.2.5 Kategori eşleme sözlüğü

`poi_category_mappings` tablosu (sürüm `yuva-poi-map-v1`) **44 ham OSM kategorisini** beş analiz kategorisine ve `NOT_IN_INDEX` sınıfına eşler:

| Analiz kategorisi | Ham kategori sayısı | Örnekler |
|---|---:|---|
| HEALTH_EMERGENCY | 7 | hospital, clinic, doctors, pharmacy, ambulance_station, fire_station, dentist |
| TRANSPORT | 4 | bus_stop, bus_station, tram_stop, rail_station |
| EDUCATION_SOCIAL | 13 | school, kindergarten, university, library, theatre, sports_centre… |
| GREEN_ENVIRONMENT | 6 | park, garden, playground, recreation_ground, village_green, nature_reserve |
| DAILY_NEEDS | 9 | supermarket, convenience, greengrocer, butcher, marketplace, bank, atm, bakery, post_office |
| **NOT_IN_INDEX** | 5 | **police, place_of_worship**, fuel, charging_station, public_building |

**Karakol ve ibadet yeri bilinçli olarak endeks dışıdır.** Bir karakolun yakınlığı "güvenli" veya "güvensiz" diye yorumlanabilir; ibadet yerinin yakınlığı da inanç temelli bir çıkarıma yol açabilir. İki yorum da projenin amacının dışındadır.

### 2.2.6 Kullanılmayan veya bulunamayan veriler

| Veri | Durum | Neden |
|---|---|---|
| Mahalle düzeyinde demografi | **DATA_UNAVAILABLE.** `neighborhood_demographics` tablosunda 0 satır var | Açık ve lisanslı mahalle verisi yok (TÜİK MEDAS lisansı). İlçe nüfusu mahallelere dağıtılmadı |
| Çevresel risk (hava, gürültü) | **DATA_UNAVAILABLE** | İstasyon verisi mahalle çözünürlüğünde değil |
| Suç verisi | Kullanılmadı | Projede böyle bir veri seti yok. Endeks suç ölçmez |

## 2.3 Veri setlerinin birleştirilmesi

| Birleştirme | Yöntem | Bölüm |
|---|---|---|
| AFAD + USGS | Zaman-mesafe uzayında normalleştirilmiş uzaklık ve karşılıklı en iyi eşleşme. USGS kaydı AFAD kaydına bağlanır | §3.1.4 |
| OSM + Konya BB hizmetleri | Kaynaklar arası tekrar kuralları: belediye noktası OSM alanının içindeyse KESİN, ≤20 m ise OLASI. Kayıt silinmez, `canonicalPoiId` ile bağlanır | §3.2.3 |
| OSM + Konya BB sınırları | Eksik 55 sınır belediye katmanından tamamlandı. Ortak sınırlarda IoU denetimi yapıldı | §2.2.4 |
| İlan/proje + mahalle | Onaylı koordinatı kapsayan poligon ile adres kataloğundaki mahalle karşılaştırılır (`matchNeighborhood`) | §5.6 |

## 2.4 Veri güncelleme yöntemi

| Veri | Güncelleme mekanizması | Durum |
|---|---|---|
| AFAD | `POST /hazards/admin/sync-afad` (son olaylar, API) | Uç var. **Admin arayüzünde düğmesi yok**: `AdminEarthquakeSync` bileşeni bağlanmamış (`App.tsx:1838`) |
| USGS | `POST /hazards/admin/sync-usgs?startDate&endDate` | Uç var, arayüzü yok |
| TDTH, MTA | Elle indirme ve aktarım betikleri | Sürüm değişince `HazardDataVersionService` yeni bir `dataVersion` üretir; kayıtlı analizler bayat sayılır |
| Mahalle verisi | Betik sırası: `supplement-neighborhood-services.mjs` → `analyze-neighborhood-access.mjs --quick --store-inputs` → `npm run build` → `scripts/backfill-neighborhood-analyses.cjs --apply` (`docs/GUVENLI-MUHIT-KURULUM-VE-ISLETIM.md`) | Veri değişikliği `neighborhood_data_components` sağlama toplamlarıyla algılanır; `nbv-…` sürümü değişir |

> **Önemli sınırlılık (kod incelemesiyle bulundu, çalıştırılarak doğrulanmadı).** Senkronizasyon uçlarıyla eklenen yeni deprem kayıtları, `isCanonical` sütununun varsayılan değeri (`true`) ile yazılır. Ön işleme betiği yeniden çalıştırılmazsa iki sorun oluşur:
>
> - AFAD–USGS eşleşmesi yapılmaz; aynı olay iki kez sayılabilir.
> - Yeni kayıtlar kalite bayrağı almaz.
>
> Güncelleme sonrasında `preprocess-hazard-data.mjs --apply` çalıştırılmalıdır.

# 3. Veri Ön İşleme ve Özellik Mühendisliği

Bu bölüm yalnızca kodda gerçekten uygulanan işlemleri anlatır. Her iki modülün ön işlemesi aynı ilkeye dayanır: **hiçbir ham kayıt silinmez ve eksik değerler doldurulmaz.** Sorunlu kayıtlar kalite bayraklarıyla işaretlenir; tekrar eden kayıtlar silinmek yerine kanonik kayda bağlanır. Bu sayede her karar geri alınabilir ve denetlenebilir. Örneğin kanonik bağlantıyı geri almak tek bir `UPDATE` işlemidir.

## 3.1 Deprem verisinin ön işlenmesi

Betik: `apps/api/prisma/preprocess-hazard-data.mjs` (sürüm etiketi `yuva-eq-preprocess-v1`). Varsayılan olarak dry-run çalışır, idempotenttir. Yapısal değişiklikler (yeni sütunlar, `earthquake_event_matches` tablosu ve `hazard_tdth_value` fonksiyonu) `20261218120000_earthquake_preprocessing` migration'ı ile eklendi.

### 3.1.1 Eksik ve hatalı değerler, kalite bayrakları

Veritabanında `qualityFlags` alanının güncel dağılımı aşağıdadır:

| Bayrak | Kayıt | Neden işaretlendi | Karar |
|---|---:|---|---|
| `DEPTH_POSSIBLY_FIXED` | 142.112 | 5/7/10/33 km gibi sabit derinlik yığılmaları | Derinlik dağılımında dikkatle yorumlanır |
| `OUTSIDE_TURKEY_BOUNDARY` | 76.832 | ADM0 dışı merkez üssü | **Tutuldu**; sınır ötesi yakın depremler konum için anlamlıdır |
| `LOCATION_TEXT_ENCODING_LOSS` | 5.207 | USGS metninde `?` karakteri | Orijinal metin korundu |
| `LOW_LOCATION_PRECISION` | 806 | Yuvarlanmış koordinat | İşaretlendi |
| `POSSIBLE_INTERNAL_DUPLICATE` | 799 | Aynı kaynakta ≤2 sn ve ≤10 km | **Birleştirilmedi**; artçı deprem olabilir. Belirsizlik sayısı olarak raporlanır |
| `MAGNITUDE_ZERO` | 199 | M = 0 | Doldurulmadı |
| `DEPTH_ZERO` | 171 | Derinlik = 0 | İşaretlendi |
| `TIME_DST_TRANSITION_WINDOW` | 83 | Yaz saati geçiş penceresi | İşaretlendi |
| `CROSS_SOURCE_AMBIGUOUS` | 40 | Kaynaklar arası belirsiz eşleşme (21 çiftin üyeleri) | Birleştirilmedi |
| `EXACT_DUPLICATE` | 14 | Kaynak içinde birebir tekrar | Tekil olaya bağlandı |
| `LOCATION_TEXT_MISSING` | 6 | Yer adı yok | — |
| `DEPTH_MISSING` | 1 | Derinlik yok | Eksik bırakıldı |

**Neden doldurma yapılmadı?** Eksik derinliği ortalama veya medyanla doldurmak, dağılımı yapay olarak daraltır ve sabit derinlik yığılmasını büyütür. Mesafe ve sayım analizlerinde derinlik zaten kullanılmaz; bu yüzden eksik derinlikli kayıt yine kullanılabilir.

### 3.1.2 Veri tipi dönüşümü: AFAD zamanının UTC'ye çevrilmesi

Ön işlemenin en kritik adımı budur.

**Sorun.** AFAD CSV'sindeki zaman metni Türkiye yerel saatidir. Elif'in aktarımı bu metni UTC sanmış, üzerine UTC farkını bir kez daha eklemişti.

**Örnek: 6 Şubat 2023 Pazarcık depremi**

| Kaynak | Zaman |
|---|---|
| USGS | 01:17:34 UTC |
| AFAD ham metin | 04:17:32 (TSİ) |
| Düzeltme öncesi veritabanı | 07:17:32 (hatalı) |
| Düzeltme sonrası | 01:17:32 UTC |

**Kural.** Zaman kaynağı `timeStandardization` sütunuyla belirlenir ve her kaynak ayrı işlenir:

| `timeStandardization` | Kayıt | Dönüşüm |
|---|---:|---|
| `AFAD_CSV_TRT_LOCAL_TO_UTC` | 391.246 | `to_timestamp(ham metin) AT TIME ZONE 'Europe/Istanbul'`. Yaz saati kuralları IANA veritabanından gelir |
| `AFAD_API_UTC` | 1.000 | ISO metni zaten UTC'dir; değişiklik yok |
| `USGS_EPOCH_MS_UTC` | 13.458 | Epoch milisaniye; değişiklik yok |

**Doğrulama.**

- 391.430 kayıtta ham metin ile kayıtlı değer karşılaştırıldı. 391.154 kayıtta fark, o tarihteki İstanbul UTC farkına tam olarak eşitti.
- Düzeltme sonrasında AFAD–USGS çekirdek eşleşmelerinin zaman farkı medyanı −0,2 sn oldu (4.182 çift). Düzeltme yanlış olsaydı fark saatler düzeyinde kalırdı.

Eski değer `occurredAtOriginal` sütununda saklanır.

### 3.1.3 Kategorik değişken: büyüklük türleri

AFAD'da "ML" ve "Ml" aynı türün iki farklı yazımıdır. Standartlaştırılmış yazım `magnitudeTypeStd` sütununa, tür ailesi `magnitudeFamily` sütununa yazıldı:

| Aile | Kayıt |
|---|---:|
| LOCAL | 289.075 |
| DURATION | 108.595 |
| MOMENT | 5.672 |
| BODY_WAVE | 2.270 |
| UNSPECIFIED | 87 |
| SURFACE_WAVE | 5 |

**Büyüklük türleri birbirine dönüştürülmedi** (örneğin Md'den Mw'ye). Literatürdeki dönüşüm bağıntıları bölgeye ve döneme özgüdür. Projede bunları kalibre edecek bir çalışma yapılmadı. Bu durum arayüzde sınırlılık olarak belirtilir.

### 3.1.4 Tekrarlanan kayıtlar ve kaynakların birleştirilmesi

**Kaynak içi tekrar.** Birebir aynı olan 14 AFAD kaydı tekil olaya bağlandı (`EXACT_DUPLICATE`).

**AFAD–USGS eşleştirmesi** (`earthquake_event_matches`, `methodVersion = yuva-eq-preprocess-v1`):

1. Her USGS olayı için ±60 sn ve 100 km içindeki AFAD adayları aranır. Saniye kovaları üzerinde hash join, mesafe için jeodezik `ST_Distance` kullanılır.
2. Her aday için normalleştirilmiş uzaklık hesaplanır:

   $$u = \sqrt{\left(\frac{\Delta t}{5\ \text{s}}\right)^2 + \left(\frac{d}{30\ \text{km}}\right)^2}$$

3. Yalnız **karşılıklı en iyi** çiftler kabul edilir: A'nın en iyisi B, B'nin en iyisi de A olmalıdır.
4. İkinci adayın uzaklığı en iyinin 1,5 katından küçükse eşleşme belirsiz sayılır.

| Sınıf | Koşul | Çift (DB) |
|---|---|---:|
| CERTAIN | \|Δt\| ≤ 5 sn, d ≤ 30 km, \|ΔM\| ≤ 1 | 4.164 |
| PROBABLE | \|Δt\| ≤ 10 sn, d ≤ 50 km, \|ΔM\| ≤ 1 | 393 |
| AMBIGUOUS | Birleştirilmez, işaretlenir | 21 |

**Eşiklerin kalibrasyonu.** Literatürde doğrulanabilir bir varsayılan eşik bulunamadı. Eşikler bu nedenle bir **zaman kaydırmalı boş modelle** veriden seçildi (`hazard-match-calibration.mjs`, `yuvaveriler/reports/match-calibration.json`). USGS zamanları ±1, ±2, ±3 saat ve ±1 gün kaydırıldı ve bu durumda oluşan tesadüfi eşleşme sayısı ölçüldü:

| Pencere | Gerçek çift | Tesadüfi (ort.) | Tahmini yanlış oranı |
|---|---:|---:|---:|
| 5 sn, 30 km | 4.182 | 16,5 | %0,39 |
| 10 sn, 50 km | 4.583 | 39,4 | %0,86 |
| 16 sn, 60 km | 4.689 | 65,1 | %1,39 |

*(önceki rapordan)*

Eşleşen USGS kaydı AFAD kaydına bağlanır (`isCanonical = false`). Bunun nedeni AFAD'ın ulusal ağ olması ve daha yoğun kapsam sunmasıdır.

### 3.1.5 Ön işleme öncesi ve sonrası

Değerler veritabanından doğrulandı:

| Gösterge | Öncesi | Sonrası |
|---|---:|---:|
| Kaynak kaydı (AFAD + USGS) | 405.704 | 405.704 (silme yok) |
| Kanonik dışı (bağlanmış) kayıt | — | 4.571 = 14 + 4.164 + 393 |
| **Tekil olay** (`isCanonical`) | ayırt edilemiyordu | **401.133** |
| UTC dışı zaman | 391.246 | 0 |
| TDTH değeri | 0 | 224.576 |

### 3.1.6 Coğrafi işlemler

- **Koordinat sistemi.** Bütün geometriler SRID 4326 (WGS84) kullanır. MTA geometrilerinin Z boyutu 2B'ye indirgendi.
- **Mesafe.** PostGIS `geography` türüyle WGS84 elipsoidi üzerinde jeodezik olarak hesaplanır. Derece farkı mesafe olarak **kullanılmaz**: 37,9°K'de 1° boylam 87,95 km, 1° enlem ise 111,0 km'dir.
- **Koordinat doğrulama** (`SpatialQueryService`, `geocoding/coordinates.ts`):
  - aralık denetimi;
  - enlem ve boylamın ters girilip girilmediğinin denetimi;
  - Türkiye sınırı içinde olma denetimi.

  Türkiye dışındaki bir koordinat için analiz yapılmaz.

### 3.1.7 TDTH verisinin işlenmesi

- `tdth_parse.py` Excel başlık hücrelerini doğrular ve uyuşmazlıkta durur. PGV sütunlarının ters sırada olduğu bu denetim sayesinde yakalandı.
- **Kalite denetimi:**
  - eksik değer: 0;
  - negatif değer: 0;
  - tekrar: 0;
  - DD-4 ≤ DD-3 ≤ DD-2 ≤ DD-1 tutarlılık ihlali: 0.
- **Konuma değer atama** için `hazard_tdth_value(lon, lat, parametre, dönüş periyodu)` fonksiyonu kullanılır. Bu bir **çift doğrusal (bilinear) enterpolasyondur** (§4.4.1). Dört köşeden biri eksikse fonksiyon NULL döner; ekstrapolasyon yapılmaz.

## 3.2 Güvenli Muhit verisinin ön işlenmesi

Betikler:

- `preprocess-neighborhood-data.mjs` — migration `20261220120000_neighborhood_data_preprocessing`
- `supplement-neighborhood-services.mjs`
- `analyze-neighborhood-access.mjs` — migration `20261221120000_neighborhood_service_access`

Bütün migration'lar yalnız **ekleme** yapar; mevcut sütunlar değiştirilmez.

### 3.2.1 Ad normalizasyonu

PostgreSQL fonksiyonu `poi_normalize_name(name)` aşağıdaki işlemleri yapar:

- Türkçe büyük/küçük harf katlama (İ/ı/I/i);
- noktalamayı boşluğa çevirme ve boşlukları sıkıştırma;
- `camii` → `cami` gibi yazım birleştirmeleri.

Fonksiyon `IMMUTABLE` olduğu için indekslenebilir. Yer tutucu ad taşıyan 71.904 kayıtta ve boş adlı kayıtlarda değer NULL bırakılır; bu kayıtlar ad karşılaştırmasına girmez.

**Örnek:** "MERAM İLKOKULU" → "meram ilkokulu". Bu biçim, okul türünü düzenli ifadeyle tanımak için gereklidir (§3.2.5).

### 3.2.2 Kalite bayrakları

| Tablo | Bayraklar |
|---|---|
| Hizmet noktaları (`neighborhood_pois.qualityFlags`) | `NAME_MISSING`, `NAME_PLACEHOLDER`, `GENERIC_NAME`, `NON_UNIQUE_NAME`, `SHARED_COORDINATE`, `NO_NEIGHBORHOOD`, `NEIGHBORHOOD_ID_OUTSIDE_POLYGON`, `OUTSIDE_TURKEY_GT_1KM` |
| Sınırlar (`neighborhood_boundaries.qualityFlags`) | `SOURCE_MUNICIPAL`, `POINT_OUTSIDE_OWN_ADM2`, `KBB_IOU_LT_0_95`, `OVERLAPS_NEIGHBOR_GT_1PCT`, `RURAL_NEIGHBORHOOD` |

### 3.2.3 Tekilleştirme

Aday çiftler kanıtlarıyla birlikte `poi_duplicate_candidates` tablosuna yazılır:

1. **Kimlik kuralı.** `area/2N` ↔ `way/N`; aynı kaynak ve aynı kategori. İkisi aynı OSM nesnesi olduğundan ad veya mesafe kontrolü gerekmez (69.220 çift).
2. **Ad tabanlı.** Aynı normalize ad, aynı hizmet türü ve en fazla 100 m mesafe.
3. **Kaynaklar arası.** Belediye noktası, OSM alan geometrisinin içindeyse KESİN, en fazla 20 m uzaktaysa OLASI kabul edilir.

Yalnız KESİN çiftler birleştirilir. OLASI ve BELİRSİZ çiftlerin ikisi de analizde sayılır.

**Kanonik seçim.** Çiftler union-find ile bağlantılı bileşenlere ayrılır. Her bileşenin temsilcisi şu öncelik sırasıyla seçilir: way > relation > area > node > belediye noktası. Böylece alan bilgisi de korunur.

**Eşik kalibrasyonu.** Eşikler de bir boş modelle seçildi. Komşu çiftlerin "aynı ad" oranı mesafe sınıflarına göre ölçüldü; 200–500 m sınıfı tesadüfi taban kabul edildi (önceki rapordan). Örneğin:

- Nokta ↔ alan için ≤50 m eşiğinde aynı ad oranı tabanın yaklaşık 100 katıdır. Tahmini yanlış pozitif oranı yaklaşık %0,8'dir.

**Duyarlılık.** Belirsiz tekrarların ikinci üyesi analizden çıkarıldığında hiçbir mahalle puanı değişmedi (önceki rapordan). Bu beklenen bir sonuçtur, çünkü puan tesis sayısına değil, **en yakın** tesise bakar.

### 3.2.4 Eksik verinin resmî kayıtlarla tamamlanması

Puanlamadan önce OSM kapsamı resmî kayıtlarla karşılaştırıldı (önceki rapordan):

| Hizmet | Resmî kayıt | OSM'de ≤100 m eşi olan |
|---|---:|---:|
| Otobüs/tramvay durağı | 4.254 | 902 (%21) |
| Aile sağlığı merkezi | 85 | 18 (%21) |
| Okul | 459 | 312 (%68) |
| Semt pazarı | 60 | 15 (%25) |
| ATM | 204 | 84 (%41) |

Bu boşluklar kapatılmasaydı **eksik harita verisi "düşük erişim" gibi görünecekti.**

`supplement-neighborhood-services.mjs` tek transaction içinde **5.226 resmî kayıt** ekledi:

| Hizmet | Eklenen |
|---|---:|
| Durak | 4.256 |
| Okul | 479 |
| Market | 225 |
| ATM | 120 |
| ASM | 86 |
| Pazar | 60 |

Bu kayıtlar `sourceAttributes ? 'supplement'` koşuluyla ayırt edilebilir; veritabanında 5.226 olarak doğrulandı.

### 3.2.5 Kategori eşleme ve puanlanan 14 hizmet türü (özellik tanımı)

Ham kategoriden puanlanan türe geçiş `neighborhood_scoring_services` görünümünde kural tabanlı olarak yapılır. Görünüm tanımı veritabanından okundu:

| Puanlanan tür | Seçim kuralı |
|---|---|
| `hospital` | `serviceType = 'hospital'`, ama adında poliklinik, sağlık ocağı, ağız ve diş veya tıp merkezi **geçmiyorsa** |
| `family_health_center` | Konya BB ASM kaydı (`kbb/aile-sagligi-2024/%`) |
| `pharmacy` | `serviceType = 'pharmacy'` |
| `emergency_station` | Ambulans veya itfaiye istasyonu |
| `transit_stop` | GTFS durağı (`gtfs/%`) |
| `frequent_transit_stop` | GTFS durağı **ve** hafta içi 07–19 arası en az 48 kalkış (saatte ortalama 4) |
| `primary_school` / `middle_school` / `high_school` | `school` kategorisi ve normalize adda `ilkokul`, `ortaokul` veya `lise` (ilköğretim okulları ilk iki türe birlikte sayılır) |
| `park`, `playground` | `serviceType` eşlemesine göre |
| `grocery` | `grocery` kategorisi, kasap (`butcher`) hariç |
| `street_market` | Konya BB pazar kaydı (`kbb/pazar/%`) |
| `banking` | Banka veya ATM |

Yeşil alan türlerinde mesafe, nokta yerine alanın kenarına ölçülür. Görünümde bu `accessGeometry` alanıyla sağlanır: kategori yeşil alansa ve alan geometrisi varsa o geometri kullanılır.

### 3.2.6 Mahalle ve konum eşleştirmesi

- **Hizmet noktası ↔ mahalle.** Elif'in verisindeki `neighborhoodId` alanına güvenilmez. Mahalle dışındaki hizmetler **poligona göre** sayılır. Poligon yoksa sonuç "dışarıda" değil `NULL` olur. Bu bir hata düzeltmesidir ve E2E testi vardır.
- **İlan ↔ mahalle.** Koordinatı kapsayan poligon ile adres kataloğundaki mahalle karşılaştırılır (§5.6).

### 3.2.7 Özellik mühendisliği: örnekleme noktaları

Mahalle puanı tek bir merkez noktadan değil, mahallenin **yaşanan alanına** yayılmış örnek noktalardan hesaplanır (`analyze-neighborhood-access.mjs`):

1. **Yerleşim alanı.** Mahalle poligonu ile OSM `landuse=residential` alanı kesiştirilir.
2. **Yerleşim temsil denetimi.** Mahalle "yerleşim tabanlı" (`SETTLEMENT`) sayılmak için iki koşulu birlikte sağlamalıdır:
   - yerleşim alanı ≥ 10.000 m² (`MIN_SETTLEMENT_M2`);
   - mahallede 5'ten az sağlık/eğitim/günlük ihtiyaç/ibadet noktası olmalı **ya da** bu noktaların ≥ %50'si yerleşim alanına ≤100 m mesafede olmalı (`MIN_REPRESENTATION`).

   Bu koşulları sağlamayan mahalle `AREA_FALLBACK` olur: tüm alan örneklenir ve bu mahalleye **endeks verilmez**.
3. **Izgara.** Örnekleme alanına EPSG:3035 (ETRS89-LAEA, metre birimli eşit alanlı) düzleminde 250 m'lik bir kare ızgara (`ST_SquareGrid`) yerleştirilir. Alanın içine düşen hücre merkezleri örnek nokta olur. 20'den az nokta (`MIN_POINTS`) çıkan küçük mahallelerde adım en fazla üç kez yarıya indirilir: 125 → 62,5 → 31,25 m. Örneğin Kalenderhane'de kullanılan adım 63 m'dir.
4. **Ana kentsel doku** (`coreUrban`). Yerleşim alanları 250 m tamponlanıp birleştirilir. Ortaya çıkan en büyük bağlı parça "ana kentsel doku" kabul edilir. Mahallenin yerleşim alanının en az %50'si bu dokunun içindeyse `coreUrban = true` olur. Market verisinin kapsamı yalnız bu dokuda doğrulandığı için bu bayrak gereklidir (§5.5.3).

Veritabanındaki sonuç (`neighborhood_sampling_inputs`):

| Örnekleme tabanı | Mahalle | Toplam nokta |
|---|---:|---:|
| SETTLEMENT | 174 | 8.541 |
| AREA_FALLBACK | 30 | 26.192 |
| `coreUrban = true` / `false` | 98 / 106 | — |

> **Uyarı:** Önceki Paket 2 raporundaki 34.733 nokta, iki tabanın toplamına (8.541 + 26.192) karşılık gelir.

### 3.2.8 Analize hazır nihai yapı

Her pilot mahalle için `neighborhood_analyses.indicators` alanına `neighborhood-access/1` şemasında bir JSON yazılır. Bu JSON şunları içerir:

- durum, sınıf, uç değerler (`bounds`);
- 5 kategori ve 14 hizmet puanı;
- eksik türler;
- her tür için özellikler: `countInside`, `medianM`, `meanM`, `farPct` (eşiğin iki katından uzak nokta payı) ve `neighborServedPct` (kapsanan noktalarda en yakın tesisin komşu mahallede olma payı);
- örnekleme bilgisi, `dataVersion`, ağırlıklar, eşikler, zorunlu uyarı metni;
- varsa K-Means profili.

Önceki rapora göre toplu özellik matrisi 204 satır × 111 sütundur: `yuvaveriler/processed/neighborhood/feature-matrix.csv` ve sözlüğü `yuvaveriler/metadata/faz7-paket2-data-dictionary.csv`.

## 3.3 Normalizasyon ve standardizasyon — nerede var, nerede yok?

| Yer | İşlem | Gerekçe |
|---|---|---|
| Deprem skoru | Min-max veya z-skor **yok**. Puan, sabit bir referans dağılımındaki yüzdelik sıradır | Puan kendiliğinden 0–100 arasındadır. Yeni ilan eklemek başka bir ilanın puanını değiştirmez |
| Mahalle endeksi | Normalizasyon **yok**. Hizmet puanı bir orandır (0–100) | Mahalle puanı diğer mahallelere bağlı değildir |
| K-Means girdisi | **Robust ölçekleme** (medyan ve çeyrekler arası açıklık) | Kümeleme, uzaklık tabanlı bir yöntemdir. Ölçekleyici, önceden yazılmış bir seçim kuralıyla Standard ve Robust arasından seçildi (§6.3) |

# 4. Deprem Analizi Modülü

## 4.1 Amaç ve kullanıcıya sağlanan bilgiler

Modül, onaylanmış bir ilan veya proje koordinatı için şu bilgileri üretir:

1. **Göreli Deprem Tehlike Skoru (0–100) ve sınıfı.** Konumun AFAD TDTH-2018 DD-2 PGA değerinin, Türkiye kara alanındaki eşit alanlı dağılım içindeki yüzdelik sırasıdır.
2. **AFAD TDTH-2018 tasarım parametreleri.** PGA, PGV, SS ve S1 değerleri; DD-1…DD-4 düzeylerinde, toplam 16 değer.
3. **En yakın 3 diri fay.** MTA verisinden fay adı, segment ve jeodezik mesafe.
4. **Geçmiş deprem istatistikleri.** 10/25/50 km yarıçap, 1/5/10/30 yıl ve büyüklük eşiğine göre sayımlar, en büyük deprem, yıllık/büyüklük/derinlik dağılımları ve kaynak/belirsizlik sayıları.
5. **Analiz haritası.** En yakın fayların 50 km içindeki geometrileri ve 50 km içindeki M ≥ 3 depremler (en çok 500 olay).
6. **Yöntem açıklaması, atıflar ve sınırlılıklar.** Her yanıtta zorunlu olarak yer alır.

## 4.2 Bilimsel kavramlar: modül neye karşılık geliyor?

| Kavram | Tanım | Bu modülde |
|---|---|---|
| **Deprem tahmini** (prediction) | Belirli bir depremin yeri, zamanı ve büyüklüğünün önceden bildirilmesi | **Yapılmaz.** Kodda açıkça yazılıdır: "Gelecekteki depremler için tahmin yapılmaz" (`EARTHQUAKE_LIMITATIONS`) |
| **Deprem tehlikesi** (hazard) | Bir konumda belirli bir dönemde yer sarsıntısı düzeyinin aşılma olasılığı (olasılıksal sismik tehlike) | **Kullanılır, ama üretilmez.** AFAD'ın olasılıksal modelinin (TDTH-2018) çıktısı olan DD-2 PGA okunur. YUVA yeni bir tehlike modeli kurmaz |
| **Göreli konumsal tehlike sıralaması** | Bir tehlike değerinin bir referans kümesine göre sırası | **Projenin ürettiği asıl çıktı.** Yüzdelik sıra ve beş göreli sınıf. Sınıflar **resmî AFAD sınıflandırması değildir** |
| **Deprem riski** (risk) | Tehlike × maruziyet × hasar görebilirlik (bina, zemin, nüfus) | **Hesaplanmaz.** Bina dayanımı, zemin sınıfı, yapı yaşı ve hasar olasılığı değerlendirilmez. Arayüzde de "Bu analiz konumun bölgesel deprem tehlikesini gösterir… bir güvenlik garantisi değildir" uyarısı vardır |
| **Tarihsel sismisite** | Geçmişte gözlenen depremler | **Betimsel istatistik olarak** gösterilir. Olasılık veya beklenti olarak **sunulmaz** ve skora girmez |

## 4.3 Kullanılan veriler ve parametreler

| Girdi | Rolü | Skora etkisi |
|---|---|---|
| TDTH DD-2 PGA | Skorun **tek** girdisi | Doğrudan |
| TDTH'nin diğer 15 değeri | Teknik tablo | Yok |
| Referans dağılımı (195.039 örnek) | Yüzdelik sıranın paydası | Doğrudan (sabit) |
| MTA fay segmentleri | En yakın 3 fay ve harita | **Yok.** Mesafe bir güvenlik kategorisine dönüştürülmez |
| Tekil deprem olayları | Geçmiş istatistik, grafik, harita | **Yok** |
| Derinlik | Derinlik dağılımı grafiği | Yok |
| Zemin | Kullanılmaz; değerler Vs30 = 760 m/s referans kaya içindir | Yok |
| Mahalle poligonu | Katalog mahallesi ile poligon uyumu (bilgi amaçlı) | Yok |

**Sabitler** (`earthquake-analysis.queries.ts`, `earthquake-score.ts`):

| Sabit | Değer | Anlamı |
|---|---|---|
| `EARTHQUAKE_ALGORITHM_VERSION` | `yuva-eq-2.0.1` | Algoritma sürümü |
| `HISTORY_RADII_KM` | 10, 25, 50 | Geçmiş sayım yarıçapları (birikimli) |
| `HISTORY_WINDOWS_YEARS` | 1, 5, 10, 30 | Dönemler; kataloğun **son olayına** göre ölçülür |
| `HISTORY_MIN_MAGNITUDES` | 0, 3, 4, 5 | Arayüz filtreleri (0 = tümü) |
| `COMPARABLE_MIN_MAGNITUDE` | 3,0 | Karşılaştırmalı sayım eşiği |
| `NEAREST_FAULT_COUNT` | 3 | Gösterilen fay sayısı |
| `FAULT_CANDIDATE_STEPS` | 64 → 512 → 4.096 → 100.000 | KNN aday kademeleri |
| `MAP_EVENT_LIMIT` | 500 | Haritadaki en çok olay sayısı (büyüklüğe göre azalan) |
| Harita yarıçapı | 50 km | `getMap` |

## 4.4 Algoritmalar

### 4.4.1 Çift doğrusal (bilinear) enterpolasyon — TDTH değerinin konuma atanması

1. **Mantık.** Nokta, 0,1°'lik grid hücresinin dört köşesindeki değerlerin, noktaya yakınlıkla orantılı ağırlıklı ortalamasını alır.
2. **Çözdüğü problem.** TDTH yalnız grid düğümlerinde değer verir; ilan koordinatı ise genellikle iki düğüm arasındadır.
3. **Girdi ve çıktı.** Girdi: boylam, enlem, parametre, dönüş periyodu. Çıktı: değer veya NULL.
4. **Parametreler.** Grid aralığı 0,1°, düğüm kaydırması 0,05°.
5. **Formül.** $(x_0, y_0)$ sol alt düğüm, $t = (x - x_0)/0{,}1$ ve $u = (y - y_0)/0{,}1$ olmak üzere:

   $$f(x,y) = (1-t)(1-u)\,f_{00} + t(1-u)\,f_{10} + (1-t)u\,f_{01} + tu\,f_{11}$$

6. **Uygulama.** PostgreSQL SQL fonksiyonu `hazard_tdth_value`. Dört köşeden biri eksikse `count(*) = 4` koşulu sağlanmaz ve fonksiyon NULL döner; ekstrapolasyon yapılmaz.
7. **Avantaj ve sınırlılık.**
   - Resmî sorgu servisiyle karşılaştırıldığında (22 ara nokta, 368 karşılaştırma) ortalama göreli hata %0,62, medyan %0,32, en büyük hata %3,50'dir. %98,6'sı %3'ün içindedir.
   - Aynı karşılaştırmada en yakın düğüm yöntemi %3,17, ters mesafe ağırlıklandırma (p = 2) %1,00 ortalama hata verdi. Bu yüzden çift doğrusal enterpolasyon seçildi (önceki rapordan).
   - Sınıf sınırına çok yakın noktalarda bu hata sınıfı değiştirebilir.

> **Bu çalışmada doğrulandı:** Arven Park koordinatında (37,9596; 32,5043) `hazard_tdth_value(…, 'PGA', 475)` sorgusu 0,133379 g döndürdü. Kayıtlı analizdeki değer 0,1334 g'dir.

### 4.4.2 Eşit alanlı referans dağılımı

1. **Mantık.** Skorun anlamı "Türkiye kara alanının yüzde kaçında PGA bu konumdakinden düşüktür?" sorusunun cevabı olmalıdır. Bu nedenle referans örnekleri **alana göre eşit** dağıtılır.
2. **Problem.** 0,1°'lik TDTH düğümleri eşit alanı temsil etmez: kuzeyde hücreler daralır. Ayrıca bir kısmı denizde veya sınır dışındadır.
3. **Adımlar.**
   - ADM0 poligonu Lambert eşit alanlı azimutal projeksiyona (LAEA, φ₀ = 39°, λ₀ = 35°) dönüştürülür.
   - 2.000 m aralıklı bir ızgara kurulur; merkezi poligonun içinde kalan hücreler örnek alınır.
   - Her hücre merkezinde, analizle **aynı** fonksiyonla DD-2 PGA hesaplanır.
4. **Kontrol.** 195.039 hücre × 4 km² = 780.156 km²; poligon alanı 780.053 km², fark %0,013'tür (önceki rapordan).
5. **Çözünürlük seçimi.** 1 km ızgara referans alınarak karşılaştırma yapıldı:

   | Yöntem | Örnek | En büyük fark | Ortalama fark |
   |---|---:|---:|---:|
   | **2 km ızgara** | 195.039 | **0,029 puan** | 0,006 |
   | 5 km | 31.172 | 0,124 | 0,023 |
   | 10 km | 7.815 | 0,159 | 0,053 |
   | Tüm düğümler (eşit ağırlık) | 14.036 | 2,075 | 0,918 |

   *(önceki rapordan)*

   2 km seçildi: fark, gösterim hassasiyetinin (0,01) üç katından azdır ve 1 km ızgaranın gerektirdiği dört kat depolamaya gerek kalmaz.
6. **Bu çalışmada doğrulanan dağılım istatistikleri:**

   | İstatistik | PGA (g) |
   |---|---:|
   | En küçük | 0,069872 |
   | Ortalama | 0,2833 |
   | En büyük | 0,806817 |
   | p20 | 0,163003 |
   | p40 | 0,224107 |
   | p50 | 0,261427 |
   | p60 | 0,297030 |
   | p80 | 0,388243 |

7. **Sınırlılık.** Kara alanına göre ağırlıklandırılır, nüfusa göre değil. Sıralama, Türkiye'deki "konutların" değil, "toprağın" dağılımına göredir.

### 4.4.3 Yüzdelik sıra (percentile rank) ve sınıflandırma

1. **Mantık.** Konumun PGA değerinden kesin küçük olan referans örneklerinin oranıdır.
2. **Problem.** PGA'nın mutlak değeri (ör. 0,133 g) son kullanıcı için anlamlı değildir. Yüzdelik sıra bu değeri tek cümleyle açıklanabilir hâle getirir.
3. **Girdi ve çıktı.** Girdi: PGA ve etkin referans dağılımı. Çıktı: `{below, equal, total}` sayıları, puan ve sınıf.
4. **Formül** (`earthquake-score.ts`):

   $$S(x) = \operatorname{round}_2\!\left(100 \cdot \frac{|\{\,i : p_i < x\,\}|}{N}\right), \qquad N = 195.039$$

   Kurallar:

   - Karşılaştırma 6 ondalık basamakta yapılır.
   - Eşitlikler "küçük" sayılmaz (katı küçük).
   - Puan iki ondalığa yuvarlanır.
   - Sınıf, **yuvarlanmış** puandan türetilir.
5. **Sınıflar** (`HAZARD_CLASSES`; alt sınır dahil, üst sınır hariç, son sınıf 100'ü de kapsar):

   | Puan | Kod | Arayüz metni | Bu sınıfa giren en küçük DD-2 PGA |
   |---|---|---|---|
   | 0–<20 | VERY_LOW | Göreli olarak çok düşük | — |
   | 20–<40 | LOW | Göreli olarak düşük | 0,163 g |
   | 40–<60 | MODERATE | Göreli olarak orta | 0,224 g |
   | 60–<80 | HIGH | Göreli olarak yüksek | 0,297 g |
   | 80–100 | VERY_HIGH | Göreli olarak çok yüksek | 0,388 g |

   Eşikler eşit aralıklı yüzdelik sınırlarıdır; **bir uzman kalibrasyonu değildir**. Yanıtta `officialClassification: false` alanı yer alır.
6. **Uygulama.** SQL fonksiyonu `hazard_percentile_rank` sayımı yapar. GiST değil B-tree `(distributionId, value)` indeksi kullanılır ve Index Only Scan ile yanıt verilir. Aynı tanım TypeScript'te `percentileFromSorted` fonksiyonu olarak birim testleri için yeniden yazılmıştır.
7. **Avantaj ve sınırlılık.**
   - Parametresizdir ve monotondur: PGA artarsa puan azalmaz.
   - Referans sabit olduğundan **yeni bir ilan eklemek başka bir ilanın puanını değiştirmez**. Bu özellik bir birim testi ve bir E2E testiyle doğrulanır.
   - Sınırlılık: puan, mutlak tehlikeyi değil göreli konumu gösterir. "Çok düşük" sınıfı tehlikenin olmadığı anlamına gelmez.

**Neden ağırlıklı puan veya makine öğrenmesi kullanılmadı?** Kod yorumlarında ve önceki raporda gerekçeler açıktır:

- PGA, faylar ve sismisite zaten içinde olan olasılıksal bir model çıktısıdır. Fay uzaklığını ve deprem sayısını ayrıca eklemek **çift sayım** olurdu.
- Ağırlıkları kalibre edecek bir hedef değişken (gerçek hasar etiketi) yoktur.
- Deprem sayıları, sismik istasyon yoğunluğundan ve katalog tamlığından etkilenir.

### 4.4.4 En yakın N farklı fay — iki aşamalı kesin KNN

1. **Mantık.** Önce indeksle hızlıca aday segmentler bulunur, sonra bu adaylardan kesin bir arama yarıçapı çıkarılır ve o yarıçap içindeki tüm segmentler jeodezik olarak ölçülür.
2. **Problem.** Bir fay çok sayıda segmentten oluşur. "En yakın 3 segment" çoğu zaman aynı fayın üç parçasıdır. Ayrıca `geometry` üzerindeki KNN düzlemsel (derece) uzaklık kullanır ve kesin değildir.
3. **Fay kimliği.**

   ```sql
   COALESCE(NULLIF(NULLIF(FAY_NO, ''), '<Null>'), 'AD:' || FAY_ADI)
   ```

   Böylece aynı fayın segmentleri tek fay sayılır (486 kimlik).
4. **Adımlar** (`nearestFaultsSql`):
   1. GiST KNN (`ORDER BY geometry <-> nokta`) ile `candidateLimit` aday segment seçilir.
   2. Adaylar arasından N'inci farklı fayın jeodezik mesafesi $D$ bulunur.
   3. $D$'yi kesin olarak kapsayan bir derece kutusu kurulur:

      $$\Delta\varphi = \frac{D}{110{,}5\ \text{km}} + 0{,}001,\qquad \Delta\lambda = \frac{D}{111{,}3\cos(\varphi_{max})} + 0{,}001$$

   4. Kutu içindeki **tüm** segmentlerin jeodezik mesafesi hesaplanır; her fay için en küçük mesafe alınır ve en yakın N fay döner.
   5. Aday sayısı N farklı faya yetmezse kademeli olarak büyütülür: 64 → 512 → 4.096 → 100.000.
5. **Uygulama ve hata düzeltmesi.** Kademeli büyütme, doğrulama sırasında bulunan bir hatanın düzeltmesidir. Erzincan ve Kahramanmaraş'ta KAF ve DAF segmentleri 64 adayın tamamını dolduruyor ve sonuç 2 fay çıkıyordu. Düzeltmeyle algoritma sürümü 2.0.0'dan 2.0.1'e yükseltildi.
6. **Doğrulama.** Kaba kuvvet yöntemiyle 207 noktada karşılaştırıldı; 207/207 birebir aynı sonuç alındı (önceki rapordan).
7. **Sınırlılık.**
   - Mesafe, fayın yüzey izine göre ölçülür.
   - MTA aktivite ve tip kodlarının lejantı yoktur.
   - Mesafeden güvenlik sınıfı **üretilmez**.

### 4.4.5 Geçmiş deprem istatistikleri

1. **Mantık.** Yarıçap içindeki tekil olaylar filtrelenir ve sayılır.
2. **Uygulama.** `historySql` kayıtlı analiz içindir; `historyScopeSql` arayüz filtreleri içindir.
   - Tek bir CTE içinde 50 km içindeki tekil olaylar (`isCanonical`) bir kez `ST_DWithin` ile seçilir. Kısmi GiST indeksi kullanılır: `earthquake_events_canonical_location_gist WHERE "isCanonical"`.
   - Yarıçap, dönem ve büyüklük kırılımları aynı satır kümesinden `count(*) FILTER (WHERE …)` ile üretilir.
3. **Çıktılar.**
   - Her yarıçap için: toplam, M ≥ 3 sayısı, en yakın olay, dönem pencereleri, en büyük deprem.
   - Kaynak dağılımı: yalnız AFAD, yalnız USGS, ikisi birden.
   - Belirsizlik sayıları: PROBABLE ile birleştirilmiş, kaynaklar arası belirsiz, olası iç tekrar.
   - Yıllık, büyüklük (0,5'lik aralık), derinlik ve tür dağılımları.
4. **Dönem bitişi.** Dönem bugünkü tarihe değil, **kataloğun son olayına** göre ölçülür (28.11.2026). Böylece güncellenmemiş bir katalog "son 1 yılda deprem yok" gibi yanlış bir izlenim vermez.
5. **Sınırlılık.**
   - M ≥ 3 eşiği sezgiseldir. Biçimsel tamlık büyüklüğü (Mc) kestirimi yapılmadı.
   - Sayımlar istasyon yoğunluğuna bağlıdır.

### 4.4.6 (Eski) DBSCAN kümeleme — kodda duruyor, arayüzde kullanılmıyor

`hazards.service.ts` içindeki `getPropertyHazards` fonksiyonu FAZ 5 döneminden kalmıştır. Bu fonksiyon, 50 km içindeki tekil depremleri UTM 36N (EPSG:32636) koordinatlarına dönüştürür ve her yıl için ayrı ayrı `ST_ClusterDBSCAN(eps = 3000 m, minpoints = 3)` uygular.

- **Uç:** `GET /hazards/properties/:propertyId` hâlâ açıktır. FAZ 6 Paket 2'de merkezî görünürlük kuralına bağlandı ve taslak ilan konumu sızdırma açığı kapatıldı.
- **Kullanımı:** `apps/web/src` içinde bu uca yapılan bir çağrı **bulunmadı**. Deprem admin ekranı FAZ 6 Paket 3'te yeni analiz listesine geçirildi.
- **Rapordaki yeri:** Bu kümeleme **göreli skora ve arayüze katkı vermez**. Bu yüzden bu raporda "projenin deprem algoritması" olarak sunulmaz.
- **Belge çelişkisi:** Fonksiyonun üstündeki yorum hâlâ "admin deprem analizi ekranı kullanır" der. Bu ifade güncel değildir (Ek A).

## 4.5 Sonuçların üretilmesi ve yorumlanması

`EarthquakeAnalysisService.compute` dört sorguyu **paralel** çalıştırır: TDTH, en yakın faylar, geçmiş ve mahalle eşleşmesi. Durum aşağıdaki kuralla belirlenir:

| Durum | Koşul |
|---|---|
| `COMPLETED` | Skor var **ve** fay var **ve** geçmiş var |
| `NO_DATA` | Skor yok **ve** fay yok **ve** geçmiş yok |
| `PARTIAL` | Diğer bütün durumlar. Örneğin PGA yoksa `scoreReason = PGA_NOT_AVAILABLE` |

Sonuç `location_analyses.result` alanına JSON olarak yazılır: `relativeHazard`, `tdth`, `faults`, `history`, `neighborhood`, `computation`, `attribution`. Skor ve sınıf ayrıca `score` ve `scoreClass` sütunlarına yazılır; admin filtreleri bu sütunları kullanır.

**Yorumlama kuralı.** Arayüz yorum cümlesini doğrudan formülden üretir: "Türkiye kara alanının %X oranındaki kısmında AFAD DD-2 PGA değeri bu ilanın konumundakinden düşüktür."

Kahramanmaraş gibi bir noktanın "Yüksek" (79,13; önceki rapordaki nokta denemesi) çıkması bir hata değildir. Puan geçmiş depremleri değil, olasılıksal tasarım tehlikesini ölçer; bu bilinçli bir tasarım kararıdır. Geçmiş depremler ayrı bölümde gösterilir.

**Güncel veritabanındaki 24 analizin dağılımı** (21.12.2026):

| Sınıf | Analiz | Puan aralığı |
|---|---:|---|
| VERY_LOW | 20 | 9,77 – 14,86 (Konya ve Ankara) |
| MODERATE | 2 | 48,49 (Antalya Döşemealtı) |
| VERY_HIGH | 2 | 89,61 – 89,85 (İzmir Urla) |

Analizlerin 24'ü de `COMPLETED` durumundadır.

## 4.6 Sonuçların kullanıcıya sunulması

Ayrıntılar §8.4'tedir. Özetle:

- **Ölçek çubuğu.** Beş renkli çubuk (yeşilden kırmızıya) ve puan işaretçisi. Renk her zaman metinle birlikte verilir, tek başına bilgi taşımaz.
- **Dört gösterge kartı.** DD-2 PGA, en yakın diri fay, seçili kapsamdaki deprem sayısı, en büyük deprem.
- **İki grafik.** Yıllara göre deprem sayısı, büyüklük dağılımı. Her grafiğin altında "Tablo olarak göster" seçeneği vardır; derinlik dağılımı katlanır bölümdedir.
- **Leaflet harita.** Kesikli 50 km dairesi, diri faylar, büyüklüğe göre boyutlanan merkez üsleri ve katman anahtarları.
- **Teknik ayrıntılar.** TDTH tablosu (4 parametre × 4 düzey), en yakın üç fay, veri ve sürüm bilgisi, atıflar, bilimsel sınırlılıklar.

## 4.7 Teknik ve bilimsel sınırlılıklar

1. **Tehlike risk değildir.** Bina, zemin, yapı yaşı ve hasar değerlendirilmez.
2. **Referans kaya zemin** (Vs30 = 760 m/s) kabul edilir; yerel zemin büyütmesi yoktur.
3. **Olasılık veya tahmin üretilmez.**
4. **Göreli ölçü.** Puan yalnız Türkiye kara alanına göre bir sıradır; sınıflar resmî değildir.
5. **Enterpolasyon hatası** en fazla yaklaşık %3,5'tir; sınıf sınırına yakın noktalarda sınıf değişebilir.
6. **Katalog sorunları:**
   - tamlık zamanla değişir;
   - büyüklük türleri dönüştürülmedi;
   - 21 belirsiz eşleşme olası çift sayımdır;
   - sabit derinlik yığılmaları vardır;
   - USGS setinde bazı büyük olaylar eksiktir (ör. 1999 İzmit).
7. **Fay verisi sınırlılıkları:** kod lejantı yoktur, mesafe yüzey izine göredir.
8. **Kalıcı iş kuyruğu yoktur.** Süreç hesap sırasında kapanırsa kayıt `RUNNING` olarak kalır. 10 dakika sonra (`RUNNING_TIMEOUT_MS`) bayat sayılır ve ilk okumada yeniden hesaplanır.
9. **Senkronizasyonla gelen yeni olaylar ön işlemeden geçmez** (§2.4).
10. **Lisans.** AFAD TDTH ve MTA için yayın izni yoktur. Production ortamında uçlar 451 döner (§7.5).

# 5. Güvenli Muhit Analizi Modülü

## 5.1 Amaç ve çözülen problem

Bir konut adayı için mahallenin ve konutun çevresindeki temel hizmetlere erişim önemlidir: hastane, aile sağlığı merkezi, eczane, durak, okul, park, market. Ancak bu bilgi ilan sitelerinde yapılandırılmış biçimde bulunmaz. Modül iki ayrı ölçek üretir:

1. **Mahalle Hizmet Erişim Endeksi (0–100).** Mahallenin yaşanan alanındaki noktaların hizmetlere erişim oranlarının ağırlıklı ortalamasıdır. **Aynı mahalledeki bütün ilanlar için aynıdır.**
2. **Konuma özel hizmet erişimi.** İlanın veya projenin kendi koordinatından 14 hizmet türüne en yakın tesis, mesafesi ve eşik içinde olup olmadığı hesaplanır. **Bu sonuç 0–100 puana çevrilmez**; mahalle endeksinden ayrı tutulur.

## 5.2 "Muhit güvenliği" projede nasıl tanımlanıyor?

Kodda ve arayüzde verilen tanım şudur: **"Mahallenin hizmetlere kuş uçuşu erişimi. Suç, bina veya yaşam güvenliği ölçümü değildir; deprem skorunu içermez."**

Bu tanım bilinçli olarak dardır. Suç verisi kullanılmaz. Karakol yakınlığı endekse girmez. Demografi ve çevresel risk verisi bulunmadığı için "Veri mevcut değil" olarak gösterilir ve endekse katılmaz.

## 5.3 Değerlendirme kriterleri: 5 kategori, 14 hizmet türü

Değerler `service-access-scoring.ts` içindeki `SERVICE_TYPES` ve `CATEGORY_WEIGHTS` sabitlerinden alınmıştır.

| Kategori (ağırlık) | Hizmet türü | Eşik T (m) | Eşiğin dayanağı (`basis`) | Kapsam |
|---|---|---:|---|---|
| **Sağlık ve acil durum** (0,20) | Hastane | 3.000 | YUVA varsayımı | Tümü |
| | Aile sağlığı merkezi | 500 | Resmî (Mekânsal Planlar Yapım Yönetmeliği md. 12) | Tümü |
| | Eczane | 750 | YUVA varsayımı | Tümü |
| | Acil durum istasyonu (itfaiye/ambulans) | 3.000 | YUVA varsayımı | Tümü |
| **Ulaşım** (0,20) | Toplu taşıma durağı | 500 | Literatür (BM SKA 11.2.1) | Tümü |
| | Sık seferli durak (hafta içi 07–19 ≥ 48 kalkış) | 500 | Literatür; sıklık sınırı YUVA varsayımı | Tümü |
| **Eğitim ve sosyal yaşam** (0,20) | İlkokul | 500 | Resmî | Tümü |
| | Ortaokul | 1.000 | Resmî | Tümü |
| | Lise | 2.500 | Resmî | Tümü |
| **Yeşil alan ve çevre** (0,20) | Park | 500 | Resmî | Tümü |
| | Çocuk oyun alanı | 500 | Resmî | Tümü |
| **Günlük ihtiyaçlar** (0,20) | Market ve bakkal | 1.000 | Literatür | **Yalnız ana kentsel doku** |
| | Semt pazarı | 1.000 | YUVA varsayımı | Tümü |
| | Banka ve ATM | 1.000 | YUVA varsayımı | Tümü |

**Market eşiği verinin kalitesine göre değiştirildi.** Başlangıç hipotezi 500 m idi. Birini dışarıda bırakma sınamasında market verisinin isabeti 500 m'de 0,83, kent içinde 1.000 m'de 0,97 çıktı. Kent dışında bu oran 0,68'e düşüyordu. Bu yüzden eşik 1.000 m'ye çekildi ve market türü yalnız ana kentsel dokuda "doğrulanmış" sayıldı (önceki rapordan).

> **Not:** Kaynak kodda eşiğin dayanağı `OFFICIAL`, `LITERATURE` veya `YUVA` olarak etiketlenir. Raporda "resmî" olarak gösterilen yönetmelik değerleri **planlama içindir** ve yürüme yolunu kastedebilir. Projede ise bu değerler **kuş uçuşu** mesafeye uygulanır.

## 5.4 Coğrafi analiz ve mesafe yöntemleri

| İşlem | Yöntem | Kod |
|---|---|---|
| Mesafe | WGS84 elipsoidi üzerinde jeodezik kuş uçuşu (`ST_Distance(geography)`). `distanceMethod = 'STRAIGHT_LINE_GEODESIC'` | `neighborhood_service_access`, toplu betik |
| En yakın tesis | 10 km (`p_max_m`) içindeki **tüm** etkin ve kanonik adaylar `ST_DWithin` ile bir kez seçilir. Her aday için elipsoit üzerinde `ST_Distance` hesaplanır, tür başına en yakın tesis `DISTINCT ON` ile alınır. Sonuç kesindir; 10 km içinde tesis yoksa `null` döner | SQL fonksiyonu, güncel tanım `20261222130000_neighborhood_service_access_candidates` |
| Alan geometrili tesis (park) | Mesafe alanın kenarına ölçülür (`accessGeometry`) | `neighborhood_scoring_services` |
| Örnekleme ızgarası | EPSG:3035'te 250 m `ST_SquareGrid` | `analyze-neighborhood-access.mjs` |
| Mahalle dışı tesis | **Sayılır.** Sınırın hemen dışındaki eczane de erişimdir | Toplu betik ve SQL |
| Yarıçap özetleri | 500 / 1.000 / 2.000 m (`RADII_M`) | Konum analizi ve harita filtresi |

**Bu fonksiyonun geçirdiği iki sürüm:**

1. **Paket 2 sürümü** (`20261221120000`). PostGIS'in `<->` operatörü geography türünde küre üzerinde, `ST_Distance` ise elipsoit üzerinde mesafe hesaplar. 1.020 sonuçtan birinde bu fark yanlış tesisi seçtiriyordu (fark 0,996 m). Çözüm olarak `<->` ile 16 aday alınıp gerçek jeodezik mesafeyle yeniden sıralandı.
2. **Paket 3 sürümü** (`20261222130000`). Sorgu planlayıcısı konum taramasını her kategori eşleme satırı için tekrarlıyordu (39 kez, ~2,5 sn). Fonksiyon, adayları önce bir kez seçecek biçimde yeniden yazıldı; imza ve sonuç değişmedi.

Sıralama hatası için yazılan regresyon testi hâlâ geçerlidir (`test/neighborhood-service-access.e2e-spec.ts`: "orders the nearest facility by true geodesic distance").

## 5.5 Endeksin hesaplanması (kural tabanlı, ağırlıklı endeks)

Bu yöntem **makine öğrenmesi değildir**. Mesafe eşiklerine dayalı, **kural tabanlı ve ağırlıklı bir bileşik endekstir** (composite indicator).

### 5.5.1 Formüller

Mahallenin örnek noktaları $i = 1 \ldots n$, hizmet türü $t$, noktanın en yakın tesise mesafesi $d(i,t)$ ve eşik $T(t)$ olsun.

**Hizmet puanı** (`serviceScore`):

$$H(t) = 100 \cdot \frac{|\{\, i : d(i,t) \le T(t)\,\}|}{n}$$

Arama yarıçapında hiç tesis bulunmayan nokta için $d = \text{null}$ alınır ve nokta **eşik dışında** sayılır. Bu gerçek bir yokluktur, eksik veri değildir.

**Kategori puanı** (`categoryScore`). Kategorideki türlerin eşit ağırlıklı aritmetik ortalamasıdır. Zorunlu bir tür eksikse sonuç `null` olur:

$$K(c) = \frac{1}{|c|}\sum_{t \in c} H(t)$$

**Genel endeks** (`overallIndex`). Herhangi bir kategori `null` ise endeks de `null` olur. Ağırlık kalan kategorilere **dağıtılmaz** ve eksik değere sıfır yazılmaz. Ağırlıkların toplamı 1'den farklıysa fonksiyon hata fırlatır.

$$E = \sum_{c} w_c\,K(c) = 0{,}20\,(K_{sağlık} + K_{ulaşım} + K_{eğitim} + K_{yeşil} + K_{günlük})$$

**Sınıf** (`classify`, alt sınırlar dahil):

| Puan | Kod | Etiket |
|---|---|---|
| 0–<20 | VERY_LIMITED | Çok sınırlı erişim |
| 20–<40 | LIMITED | Sınırlı erişim |
| 40–<60 | MODERATE | Orta düzey erişim |
| 60–<80 | GOOD | İyi erişim |
| 80–100 | VERY_GOOD | Çok iyi erişim |

Sınıflar eşit aralıklıdır, veriden türetilmedi ve **resmî bir güvenlik sınıfı değildir**.

### 5.5.2 Normalizasyon ve ağırlıklandırma kararları

- **Ek normalizasyon gerekmez**, çünkü hizmet puanı zaten 0–100 aralığında bir orandır. Min-max normalizasyonu kullanılsaydı bir mahallenin puanı diğer mahallelere bağlı olurdu; bu yöntemde öyle bir bağımlılık yoktur.
- **Tesis sayısı puana girmez.** Aynı kavşaktaki on eczane puanı on kat artırmaz; yalnız en yakın tesis önemlidir.
- **Eşit ağırlık.** Farklı ağırlık verecek bir uzman çalışması veya kullanıcı araştırması yoktur; eşit ağırlık en az varsayım içeren seçimdir. Duyarlılık analizi, sıralamanın ağırlıklara dayanıklı olduğunu gösterdi (§6.4).

### 5.5.3 Eksik veri: "veri yokluğu düşük erişim değildir"

`scoreNeighborhood` fonksiyonu, ana kentsel doku dışındaki mahallelerde market türünü **doğrulanmamış** sayar ve puanını `null` yapar. Bunun sonucunda Günlük ihtiyaç kategorisi ve genel endeks de `null` olur. Durum şu kurala göre belirlenir:

| Durum | Koşul | Pilot mahalle (DB) |
|---|---|---:|
| `COMPLETED` | 5 kategorinin hepsi var | **96** |
| `PARTIAL_DATA` | En az 3 kategori geçerli, endeks yok | **108** |
| `INSUFFICIENT_DATA` | 1–2 kategori geçerli | 0 |
| `DATA_UNAVAILABLE` | Hiçbir kategori geçerli değil | 0 |

Ek kurallar:

- Yerleşim tabanlı olmayan (`AREA_FALLBACK`) mahalleler COMPLETED çıksa bile `PARTIAL_DATA` yapılır (`buildNeighborhoodRecord`). Gerekçe, boş arazinin puanı 42 puana kadar düşürebilmesidir (önceki rapordan).
- Endeksi olmayan mahalle için **uç değer aralığı** `bounds {min, max}` hesaplanır: eksik tür 0 olsaydı ve 100 olsaydı endeks ne olurdu? Örneğin Acıdort'ta market eksiktir; `bounds = {min: 19,71, max: 26,37}`.

108 kısmi mahallenin nedenleri (önceki rapordan; 28 mahallede iki neden birlikte vardır):

- 106 mahallede market kapsamı doğrulanamadı.
- 30 mahallede yerleşim verisi yetersizdi.

### 5.5.4 Bir konumu "daha iyi" veya "daha kötü" yapan faktörler: gerçek örnek

**Yazır Mahallesi (Selçuklu)**

- Örnekleme: `SETTLEMENT`, 250 m adım, **119 geçerli nokta**, `coreUrban = true`.
- Değerler `neighborhood_analyses` tablosundan alındı.

| Kategori | Hizmet puanları | Kategori puanı (ortalama) |
|---|---|---:|
| Sağlık | Hastane 100 · ASM 31,09 · Eczane 95,80 · Acil 100 | (100 + 31,09 + 95,80 + 100) / 4 = **81,72** |
| Ulaşım | Durak 96,64 · Sık seferli 89,08 | (96,64 + 89,08) / 2 = **92,86** |
| Eğitim | İlkokul 36,13 · Ortaokul 81,51 · Lise 100 | 217,64 / 3 = **72,55** |
| Yeşil alan | Park 90,76 · Oyun alanı 64,71 | 155,47 / 2 = **77,73** |
| Günlük ihtiyaç | Market 96,64 · Pazar 44,54 · Banka/ATM 52,10 | 193,28 / 3 = **64,43** |
| **Endeks** | 0,20 × (81,72 + 92,86 + 72,55 + 77,73 + 64,43) = 0,20 × 389,29 | **77,86 → İyi erişim** |

Hizmet puanının nasıl hesaplandığını görmek için Banka/ATM değerine bakılabilir: 52,10 puan, 119 noktanın 62'sinin en yakın banka veya ATM'ye ≤1.000 m mesafede olduğu anlamına gelir (62/119 = 0,5210).

**Endeksi en çok aşağı çeken faktörler:**

- **ASM (31,09).** Noktaların yalnız %31'i 500 m içinde bir aile sağlığı merkezine sahip.
- **İlkokul (36,13).**
- **Semt pazarı (44,54).**

Bu üç tür 100 olsaydı:

- Sağlık kategorisi 98,95'e çıkardı.
- Eğitim kategorisi 93,84'e çıkardı.
- Günlük ihtiyaç kategorisi 82,91'e çıkardı.
- Endeks 0,20 × (98,95 + 92,86 + 93,84 + 77,73 + 82,91) = **89,26** olurdu.

Bu hesap aynı formüllerle yapılmıştır ve bir senaryodur; sistemde kayıtlı değildir.

**Karşıt örnekler:**

| Mahalle | Endeks | Sınıf | Belirleyici faktör |
|---|---:|---|---|
| Kalenderhane (Karatay, merkez) | **99,86** | Çok iyi | 14 türün 13'ü 100; ASM 97,18. Küçük mahalle olduğu için ızgara adımı 63 m'ye indi (71 nokta) |
| Erler (Karatay, çeper) | **30,18** | Sınırlı | Sağlık kategorisi **0**: hastane, ASM, eczane ve acil puanlarının dördü de 0. Durak var (92,47) ama sık seferli durak az (23,66) |

## 5.6 Konuma özel analiz ve mahalle eşleşmesi

İlan veya proje için hesap `LocationNeighborhoodService.compute` içinde yapılır.

**1. Mahalle eşleşmesi** (`matchNeighborhood`, `access-presentation.ts:150`). Koordinatı kapsayan pilot poligon ile adres kataloğundaki mahalle karşılaştırılır:

| Eşleşme | Anlamı | Mahalle endeksi gösterilir mi? |
|---|---|---|
| `MATCH` | Katalog mahallesi = poligon | Evet |
| `GEOMETRIC_ONLY` | Katalog mahallesi yok, poligon var | Evet (poligona göre) |
| `BOUNDARY_AMBIGUOUS` | Farklı, ama katalog poligonu noktaya ≤ 25 m | Hayır |
| `MISMATCH` | Farklı ve > 25 m | Hayır (`NEIGHBORHOOD_MISMATCH`) |
| `NO_GEOMETRY` | Katalog pilotta ama poligon yok | Hayır |
| `OUTSIDE_PILOT_AREA` | Pilot dışı | Hayır; hizmet listesi de boş |

25 m toleransının kaynağı: 149 pilot OSM sınırının Konya BB sınırına uzaklığının 95. yüzdelik değeri 22,6 m'dir; bu değer 25 m'ye yuvarlandı (`BOUNDARY_TOLERANCE_M`).

**2. Hizmet mesafeleri.** `neighborhood_service_access(lon, lat, [500, 1000, 2000])` SQL fonksiyonu 14 tür için şunları döndürür:

- en yakın kanonik tesisin kimliği, adı, kaynağı, koordinatı ve mesafesi;
- tesisin kendi mahallesinin dışında olup olmadığı;
- 500, 1.000 ve 2.000 m içindeki tesis sayıları.

**3. Sonucun kurulması** (`buildLocationAccess`):

- Her tür için `withinThreshold` değeri `true`, `false` veya `null` olur. Kapsamı doğrulanmamış türde, örneğin kent dışındaki markette, tesis yoksa sonuç `false` değil **`null`** olur: "varlık kanıttır, yokluk kanıt değildir."
- `thresholdsMet = {met, evaluated}` hesaplanır.
- `diversityWithin1Km` alanı kategori başına 1 km içinde tesisi olan tür sayısını verir.

**4. Kayıt.** Sonuç `location_analyses` tablosuna `analysisType = NEIGHBORHOOD` ve `algorithmVersion = yuva-loc-access-v1` ile yazılır. `score` ve `scoreClass` alanları **bilerek boştur**; kodda bu "Puan mahalleye aittir; ilan/proje için ayrı puan üretilmez" yorumuyla açıklanır.

**Güncel durum** (24 kayıt, DB):

| Durum | `statusReason` | Kayıt |
|---|---|---:|
| COMPLETED | — | 12 |
| PARTIAL | PARTIAL_DATA | 3 |
| PARTIAL | NEIGHBORHOOD_MISMATCH | 3 |
| NO_DATA | OUTSIDE_PILOT_AREA | 6 |

**Gerçek örnek: Yazır'daki 3+1 ilan** (`MATCH`, COMPLETED; DB'den alındı). 14 türün 13'ü eşik içinde (`thresholdsMet = 13/14`):

| Tür | En yakın (m) | Eşik (m) | Eşik içi |
|---|---:|---:|---|
| Park | 17 | 500 | ✔ |
| Market | 90 | 1.000 | ✔ |
| Durak | 104 | 500 | ✔ |
| Ortaokul | 254 | 1.000 | ✔ |
| Oyun alanı | 324 | 500 | ✔ |
| Sık seferli durak | 397 | 500 | ✔ |
| ASM | 423 | 500 | ✔ |
| Semt pazarı | 482 | 1.000 | ✔ |
| Eczane | 494 | 750 | ✔ |
| Hastane | 587 | 3.000 | ✔ |
| Banka/ATM | 780 | 1.000 | ✔ |
| **İlkokul** | **885** | **500** | **✘** |
| Lise | 999 | 2.500 | ✔ |
| Acil istasyonu | 1.151 | 3.000 | ✔ |

Bu örnek iki ölçeğin neden ayrı tutulduğunu gösterir. Mahallenin ASM puanı 31 iken bu ilan ASM'ye 423 m uzaktadır ve eşik içindedir. İlan, mahallenin ortalamasından daha iyi bir konumdadır.

## 5.7 K-Means kümelemesi (yardımcı, deneysel)

Ayrıntısı §6.3'tedir. Bu modülde K-Means bir **betimleyici profil** üretir ve:

- puana girmez;
- kamu ekranında gösterilmez;
- yalnız admin ekranında "K-Means grupları (deneysel)" başlığıyla yer alır.

## 5.8 Görselleştirmeler

- **Kamu ekranı** (§8.5): Mahalle puanı ve renkli ölçek, beş kategori çubuğu, demografi ve çevresel risk için "Veri mevcut değil" satırları, en yakın 6 hizmet kartı, yarıçap (500 m / 1 km / 2 km) ve kategori filtreli Leaflet harita, küme işaretçileri, yakın hizmet listesi ve kategori sayıları.
- **Admin ekranı** (§9.3): 204 poligonlu sınıf haritası, filtreli tablo, mahalle ayrıntısı, ilçe bazında veri kapsamı, kategori dağılımları ve K-Means grupları.
- **Akademik grafikler.** `onceki-calisma-gorselleri/model/*.svg` klasöründe endeks dağılımı, kategori dağılımları, korelasyon, duyarlılık, silhouette ve dirsek, PCA ve kümeler, endeks ve küme haritaları bulunur. Bu grafikler `neighborhood-access-figures.mjs` ile gerçek veriden üretildi.

## 5.9 Teknik ve bilimsel sınırlılıklar

1. Mesafe kuş uçuşudur; yol ağı, eğim, demiryolu ve kaldırım hesaba katılmaz. Gerçek yürüme mesafesi daha uzundur.
2. Hizmetin kalitesi, kapasitesi ve çalışma saati ölçülmez.
3. Puan, nüfusa göre değil yerleşim alanına göre ağırlıklıdır.
4. Beş hizmetin eşiği ve sık sefer tanımı YUVA varsayımıdır.
5. Sınıflar eşiğe duyarlıdır: eşikler %20 daraltılınca 96 mahallenin 24'ünün sınıfı değişir (önceki rapordan).
6. Kaynak tarihleri 2021–2026 arasında değişir; kapanmış tesisler görünmeyebilir.
7. Endeks 204 mahallenin yalnız 96'sında vardır; kırsal mahalleler temsil edilmez.
8. Yüksek uçta yığılma vardır: 96 mahallenin 60'ı "Çok iyi" sınıfındadır. İyi mahalleler arasındaki küçük farklar anlamlı değildir.
9. Dış doğrulama (sakin anketi, uzman değerlendirmesi) yapılmadı.
10. Sonuçlar Konya'ya özgüdür.
11. Lisans: OSM ODbL'nin türev veritabanı yükümlülüğü netleşmeden production yayın bayrağı açılmamalıdır.

# 6. Algoritmalar ve Model Geliştirme Süreçleri

## 6.1 Yöntemlerin türüne göre sınıflandırılması

Projede kullanılan yöntemler aşağıda türlerine göre ayrılmıştır. **Makine öğrenmesi olarak sınıflandırılabilecek tek yöntem K-Means'tir.** O da puan üretmez.

| Yöntem | Tür | Modül | Puan/çıktıya etkisi | Kod |
|---|---|---|---|---|
| Çift doğrusal enterpolasyon | Sayısal / matematiksel | Deprem | PGA girdisi | `hazard_tdth_value` (SQL) |
| Eşit alanlı ızgara örneklemesi (LAEA, 2 km) | Konumsal örnekleme | Deprem | Referans dağılımı | `build-hazard-reference.mjs` |
| Yüzdelik sıra | İstatistiksel (parametresiz) | Deprem | **Skorun kendisi** | `earthquake-score.ts`, `hazard_percentile_rank` |
| Eşit aralıklı sınıflandırma | Kural tabanlı | İki modül | Sınıf etiketi | `classifyScore`, `classify` |
| İki aşamalı kesin KNN | Konumsal arama (geometrik) | Deprem | En yakın 3 fay (bilgi) | `nearestFaultsSql` |
| Yarıçap ve dönem sayımı | Betimsel istatistik | Deprem | Geçmiş istatistik (bilgi) | `historySql`, `historyScopeSql` |
| ST_ClusterDBSCAN | Yoğunluk tabanlı kümeleme (denetimsiz) | Deprem (eski) | **Yok.** Arayüzde kullanılmıyor | `hazards.service.ts` |
| AFAD–USGS karşılıklı en iyi eşleşme | Kural tabanlı kayıt bağlama (record linkage) | Deprem ön işleme | Tekil olay sayısı | `preprocess-hazard-data.mjs` |
| Zaman kaydırmalı boş model | İstatistiksel kalibrasyon | Deprem ön işleme | Eşleme eşikleri | `hazard-match-calibration.mjs` |
| POI tekilleştirme (kimlik, ad, mesafe) + union-find | Kural tabanlı + graf algoritması | Mahalle ön işleme | Kanonik nokta kümesi | `preprocess-neighborhood-data.mjs` |
| Mesafe sınıflı boş model | İstatistiksel kalibrasyon | Mahalle ön işleme | Tekilleştirme eşikleri | aynı betik |
| Izgara örneklemesi (EPSG:3035, 250 m) | Konumsal örnekleme | Mahalle | Örnek noktalar | `analyze-neighborhood-access.mjs` |
| Eşik içi pay, ortalama, ağırlıklı toplam | **Kural tabanlı bileşik endeks** | Mahalle | **Endeksin kendisi** | `service-access-scoring.ts` |
| En yakın tesis (jeodezik) | Konumsal sorgu | Mahalle | Hizmet mesafeleri | `neighborhood_service_access` |
| **K-Means (Lloyd, k-means++)** | **Denetimsiz makine öğrenmesi** | Mahalle | **Yok.** Yalnız admin'de deneysel profil | `kmeans_access_profiles.py` |
| K-Medoids, PCA, Silhouette, DB, CH, ARI | Model değerlendirme / görselleştirme | Mahalle | Model seçimi | aynı betik |

**Denetimli öğrenme kullanılmadı.** Projede "iyi mahalle" veya "hasarlı bina" gibi bir hedef etiket yoktur. Bu nedenle accuracy, precision, recall veya F1 gibi sınıflandırma metrikleri **uygulanamaz ve raporda yer almaz.** `yuvaveriler/scripts/ml_experiment_harness.py` adında, K-Means ve HDBSCAN denemeleri için yazılmış bir iskelet de vardır. Ancak bu betik hiç çalıştırılmamıştır (`data/logs/ml_runs/` klasörü yok) ve projenin hiçbir sonucuna katkı vermez.

## 6.2 Deprem modülünde model geliştirme

Deprem modülünde **eğitilmiş bir model yoktur.** "Model geliştirme" adımları burada yöntem seçimi ve parametre kalibrasyonu olarak yapılmıştır:

| Karar | Denenen alternatifler | Seçim ölçütü | Sonuç |
|---|---|---|---|
| Enterpolasyon | En yakın düğüm, ters mesafe (p = 2), çift doğrusal | Resmî servisle göreli hata (22 nokta, 368 değer) | Çift doğrusal (ortalama %0,62) |
| Referans çözünürlüğü | 1, 2, 5, 10 km ve düğüm tabanlı | 1 km'ye göre en büyük puan farkı | 2 km (0,029 puan) |
| Eşleme eşikleri | 5/30, 10/50, 16/60 (sn/km) | Boş modelle tahmini yanlış oranı | 5/30 CERTAIN, 10/50 PROBABLE |
| Fay aday sayısı | 64 sabit → kademeli | Kaba kuvvetle eşitlik (207 nokta) | 64 → 512 → 4.096 → 100.000 |
| Skor yöntemi | Ağırlıklı toplam, ML/K-Means, yüzdelik sıra | Çift sayım, etiket yokluğu, açıklanabilirlik | Yüzdelik sıra |

*(önceki raporlardan; fay ve enterpolasyon deneyleri bu çalışmada tekrar edilmedi)*

## 6.3 K-Means: mahalle erişim profilleri

### 6.3.1 Çözdüğü problem ve seçilme gerekçesi

**Soru:** "Mahalleler benzer erişim profillerine ayrılabilir mi?" Örneğin "sağlıkta zayıf ama ulaşımda iyi" gibi bir profil var mı?

Etiketli veri olmadığı için denetimsiz bir yöntem gerekir. K-Means bu veri için uygundur:

- veri 5 boyutlu, 96 satırlık sayısal bir matristir;
- küme merkezleri doğrudan kategori puanı olarak okunabilir;
- sonuç K-Medoids ile karşılaştırılarak sağlamlığı denetlendi.

### 6.3.2 Girdi, ön işleme ve veri bölme

| Konu | Değer |
|---|---|
| Girdi | `yuvaveriler/processed/neighborhood/kmeans-input.csv`. **Tam endeksli 96 mahallenin 5 kategori puanı**. Sağlama toplamı (SHA-256) `3aec02b7…` |
| Kaynak doğrulaması | `.meta.json` içinde `synthetic: false` zorunludur; yoksa betik çalışmaz |
| Dışarıda bırakılanlar | 108 kısmi mahalle. Eksik değer **doldurulmadı** |
| Özelliğe girmeyenler | Kimlik, ad, ilçe, koordinat ve genel endeks |
| Ölçekleme | **Robust**: (x − medyan) / IQR. Merkez [82,12; 97,67; 84,72; 93,19; 78,98], ölçek [26,53; 24,41; 21,53; 22,85; 39,49] |
| Alternatif özellik kümeleri | log-ortanca mesafe ve log-yoğunluk; ikisi daha zayıf ayrıştı (Silhouette 0,399 ve 0,437) |
| Veri bölme | **Eğitim/doğrulama/test ayrımı yoktur.** Bu denetimsiz bir yöntemdir ve tüm 96 satır kullanılır. Genelleme yerine **kararlılık** ölçülür: 30 farklı tohum ve %80 alt örnekleme ile ARI hesaplanır |

### 6.3.3 Algoritma ve hiperparametreler

- **Algoritma:** Lloyd algoritması, k-means++ başlatma.
  - Amaç fonksiyonu: $\min \sum_{j=1}^{k}\sum_{x \in C_j}\lVert x-\mu_j\rVert^2$.
  - Her yinelemede noktalar en yakın merkeze atanır ve merkezler küme ortalamasına taşınır.
- **Hiperparametreler:**
  - `k` ∈ {2, …, 6}
  - `n_init = 50`
  - sabit tohum `20261219`
- **Uygulama:** Yalnız Python standart kütüphanesi kullanıldı (`kmeans_access_profiles.py`); yeni bağımlılık eklenmedi. Aynı dosyada K-Medoids, Silhouette, Davies–Bouldin, Calinski–Harabasz, ARI ve PCA (Jacobi özdeğer ayrışımı) da uygulanmıştır.

### 6.3.4 Önceden sabitlenen model seçim kuralı

Aşağıdaki kural deneylerden **önce** betiğin başlığına yazılmıştır:

1. En küçük küme ≥ max(5, n'nin %5'i).
2. 30 tohum arasında ortalama ARI ≥ 0,95.
3. %80 alt örneklemede ortalama ARI ≥ 0,75.
4. Silhouette değeri, aynı kovaryanslı tek-Gauss boş modelinin 95. yüzdelik değerinden büyük olmalı.

Uygun adaylar arasında en yüksek Silhouette değerine sahip olan seçilir.

### 6.3.5 Deney sonuçları

Toplam 30 deney yapıldı: 3 özellik kümesi × 2 ölçekleyici × k = 2…6. Seçilen özellik kümesi ve ölçekleyici için sonuçlar:

| k | Silhouette | Boş model %95 | Davies–Bouldin ↓ | Calinski–Harabasz ↑ | Küme boyutları | Tohum ARI | Alt örneklem ARI | K-Medoids ARI |
|---:|---:|---:|---:|---:|---|---:|---:|---:|
| **2** | **0,581** | 0,466 | **0,71** | **150** | 72/24 | 1,00 | 0,98 | 0,87 |
| 3 | 0,419 | 0,375 | 1,02 | 113 | 57/20/19 | 1,00 | 0,90 | 0,85 |
| 4 | 0,418 | 0,321 | 1,12 | 97 | 57/20/12/7 | 0,96 | 0,87 | 0,45 |
| 5 | 0,380 | 0,277 | 1,14 | 85 | 55/18/9/8/6 | 0,84 | 0,76 | 0,41 |
| 6 | 0,281 | 0,268 | 1,21 | 79 | 39/22/12/9/8/6 | 0,77 | 0,74 | 0,50 |

*(önceki rapordan; k = 2 satırı bu çalışmada `kmeans-model.json` ile doğrulandı: Silhouette 0,5807, DB 0,7119, CH 149,89, boyutlar [72, 24], alt örneklem ARI ortalaması 0,984, K-Medoids ARI 0,872, boş model %95 = 0,466)*

### 6.3.6 Küme profilleri

| Profil | Mahalle | Sağlık | Ulaşım | Eğitim | Yeşil | Günlük |
|---|---:|---:|---:|---:|---:|---:|
| 0 — Kent içi: dengeli yüksek erişim | 72 | 84,5 | 94,1 | 87,9 | 93,1 | 84,1 |
| 1 — Kent çeperi: sağlık ve günlük ihtiyaç sınırlı | 24 | 36,8 | 70,3 | 54,0 | 60,6 | 37,6 |

*(merkez puanları `kmeans-model.json` → `centerScores`)*

İlk temel bileşen varyansın **%79,2**'sini açıklar ve genel erişim düzeyini temsil eder.

### 6.3.7 Dürüst yorum ve uygulamaya entegrasyon

- **Ölçütlerin anlamı.** Silhouette kümelerin geometrik ayrışmasını ölçer. Bir mahallenin "yaşamak için iyi" olduğunu kanıtlamaz. Dış doğrulama (anket, uzman görüşü) yapılmadı.
- **Kümeler endeksten bağımsız bir bilgi eklemez.** İki kümenin endeks aralıkları çakışmaz (71,0–99,9 ve 30,2–68,4). Yani kümeleme, endeksi yaklaşık 70'ten kesmekle aynı gruplamayı verir (önceki rapordan). Kümeler yalnız çeperde ulaşımın görece korunduğunu, sağlık ve günlük ihtiyacın ise belirgin düştüğünü gösterir.
- **Entegrasyon.** Model çevrim dışı bir kez üretilir ve uygulama yalnız JSON'u okur. Mahalle kaydında `indicators.clusterProfile = {clusterId, silhouette, modelVersion: yuva-nbh-kmeans-v1}` alanı yer alır.
  - `carryProfile` fonksiyonu, yeniden hesaplamadan sonra **kategori puanları birebir aynıysa** profili korur, aksi hâlde düşürür. Bunun nedeni, eski kümenin yeni puanlarla tutarsız olmasını engellemektir; birim testi vardır.
- **Gösterim kararı.**
  - Kamu arayüzünde gösterilmez.
  - Admin ekranında "K-Means grupları (deneysel)" başlığıyla gösterilir.
  - `presentNeighborhoodAnalysis` testi, profilin "deneysel" olarak sunulduğunu ve puanı değiştirmediğini doğrular.

## 6.4 Endeksin duyarlılık analizi (model değil, yöntem denetimi)

Duyarlılık analizi `analyze-neighborhood-access.mjs` ile yapıldı; sonuçlar `yuvaveriler/reports/faz7-paket2/analysis-summary.json` dosyasındadır (önceki rapordan):

| Senaryo | Ortalama puan değişimi | Sınıfı değişen (96'dan) | Sıra korelasyonu |
|---|---:|---:|---:|
| Tüm eşikler %20 daraltıldı | −7,7 | 24 | — |
| Tüm eşikler %20 genişletildi | +5,2 | 22 | — |
| Bir kategorinin ağırlığı %0 veya %40 | en çok 10,8 puan | — | ≥ 0,98 |
| Rastgele 1.000 ağırlık vektörü | — | — | medyan 0,976, en düşük 0,856 |
| Market eşiği 500 m | −1,28 | 2 | — |
| Izgara 100 m (250 m yerine) | ort. mutlak fark 0,45, en çok 1,99 | 2 | 0,998 |
| Belirsiz tekrarlar çıkarıldı | 0 | 0 | 1 |

**Sonuç:** Mahalle **sıralaması** güvenilirdir. Ancak tek bir mahallenin **sınıf etiketi**, sınır yakınındaysa kırılgandır. Bu nedenle arayüz sınıfı her zaman puan ve kategorilerle birlikte gösterir.

# 7. Backend, API ve Veritabanı Yapısı

Tüm uçların ön eki `/api/v1`'dir. Kamuya açık uçlar `OptionalJwtAuthGuard` kullanır: token varsa kullanıcı tanınır, token yoksa anonim çalışır. Yönetim uçları `JwtAuthGuard + RolesGuard + @Roles(ADMIN)` gerektirir.

## 7.1 Deprem Analizi uçları (`HazardsController`, `hazards.controller.ts`)

| Yöntem | Uç | Yetki | Parametreler | Görev |
|---|---|---|---|---|
| GET | `/hazards/sources` | Herkese açık + 451 koruması | — | Algoritma ve veri sürümü, referans dağılımı (kod, N, yüzdelikler), katalog ve fay özeti, kaynak listesi, atıflar, sınıf tablosu, `officialClassification: false` |
| GET | `/hazards/properties/:id/earthquake-analysis` | İsteğe bağlı | `id` (UUID) | **Özet**: skor, sınıf, DD-2 TDTH değerleri, en yakın 3 fay, 10/25/50 km birikimli sayımlar, uyarı ve sınırlılıklar. Kayıt eksik veya bayatsa **hesaplar** |
| GET | `…/earthquake-analysis/details` | İsteğe bağlı | — | **Tam sonuç**: 16 TDTH değeri, yıllık, büyüklük, derinlik ve tür dağılımları, belirsizlik sayıları |
| GET | `…/earthquake-analysis/map` | İsteğe bağlı | — | 3 fayın 50 km içindeki sadeleştirilmiş GeoJSON'u ve 50 km içindeki M ≥ 3 olaylar (en çok 500) |
| GET | `…/earthquake-analysis/history` | İsteğe bağlı | `radiusKm ∈ {10,25,50}`, `years ∈ {1,5,10,30}`, `minMagnitude ∈ {0,3,4,5}`; varsayılan 50/10/3 | Seçilen kapsamın canlı ve salt okunur istatistiği. **Skoru değiştirmez.** Geçersiz değerde 400 döner |
| GET | `…/earthquake-analysis/status` | İsteğe bağlı | — | Durum ve tazelik; hesaplama yapmaz |
| GET | `/hazards/projects/:id/earthquake-analysis[/details\|/map\|/history\|/status]` | İsteğe bağlı | Aynı | Konut projesi için aynı uçlar |
| GET | `/hazards/admin/earthquake-analysis/stats` | ADMIN | — | Durumlara göre sayılar |
| GET | `/hazards/admin/earthquake-analysis/analyses` | ADMIN | `kind`, `status`, `page`, `limit ≤ 100` | Sayfalı analiz listesi. Sürümü eskimiş kayıt STALE olarak gösterilir |
| POST | `/hazards/admin/earthquake-analysis/recompute` | ADMIN | `{kind?, ids? (≤500), force?, dryRun?, limit? (≤10.000)}` | Toplu ve idempotent yeniden hesaplama (`backfill`) |
| POST | `/hazards/admin/sync-afad` | ADMIN | — | AFAD API'sinden son olayları çeker |
| POST | `/hazards/admin/sync-usgs` | ADMIN | `startDate`, `endDate` | USGS'ten tarih aralığını çeker |
| GET | `/hazards/properties/:propertyId` | İsteğe bağlı | — | **Eski (FAZ 5) uç**: en yakın fay, DBSCAN kümeleri, mesafe bantları. Arayüzde kullanılmıyor |

**Örnek özet yanıt** (alanlar kısaltıldı; değerler İzmir Urla ilanının kayıtlı analizinden):

```json
{
  "subject": { "kind": "property", "id": "7f9a88b4-…" },
  "status": "COMPLETED", "statusLabel": "Tamamlandı", "fresh": true,
  "algorithmVersion": "yuva-eq-2.0.1", "dataVersion": "dv-…",
  "relativeHazard": {
    "score": 89.85, "hazardClass": { "code": "VERY_HIGH", "label": "Çok yüksek" },
    "method": "PERCENTILE_RANK", "formula": "S(x) = 100 × |{ i : p_i < x }| / N",
    "parameter": "PGA", "designLevel": "DD-2", "returnPeriodYears": 475,
    "pga": 0.4641, "pgaUnit": "g",
    "rank": { "below": 175242, "equal": 0, "total": 195039 },
    "officialClassification": false
  },
  "tdth": { "values": [ { "parameter": "PGA", "designLevel": "DD-2", "value": 0.4641, "unit": "g" }, "…" ] },
  "faults": { "nearest": [ { "faultName": "SEFERİHİSAR FAYI", "distanceKm": 5.282, "…": "…" }, "…" ] },
  "history": { "radii": [ "…10 km…", "…25 km…", { "radiusKm": 50, "total": 10849, "comparableTotal": 1795 } ] },
  "disclaimer": "Göreli Deprem Tehlike Skoru, …", "limitations": [ "…" ], "attribution": [ "…" ]
}
```

## 7.2 Güvenli Muhit uçları

### Kamuya açık uçlar — `PublicNeighborhoodController`

| Yöntem | Uç | Parametreler | Görev |
|---|---|---|---|
| GET | `/neighborhood-intelligence/neighborhoods/:id` | UUID | Pilot mahallenin endeksi, kategori puanları ve durum. Pilot dışındaysa 404 |
| GET | `/neighborhood-intelligence/properties/:propertyId` | — | İlanın mahalle değerlendirmesi ve konum erişimi (`location-neighborhood/1`). Kayıt eksik veya bayatsa hesaplar |
| GET | `…/properties/:propertyId/status` | — | Durum: `COMPUTING`, `STALE`, `FAILED`, `COMPLETED`… |
| GET | `…/properties/:propertyId/services` | `radiusM ∈ {500,1000,2000}` (varsayılan 1000), `category`, `serviceType`, `scoringType`, `sort ∈ {distance,name}`, `limit ≤ 500` (varsayılan 200) | Harita ve liste için hizmetler. **Liste, harita ve sayaçlar aynı kapsamdan** üretilir (`counts.byCategory/byServiceType/byScoringType`) |
| GET | `/neighborhood-intelligence/projects/:projectId[/status\|/services]` | Aynı | Konut projesi için |

### Yönetim uçları — `NeighborhoodIntelligenceController`, tamamı ADMIN

| Yöntem | Uç | Parametreler | Görev |
|---|---|---|---|
| GET | `/neighborhood-intelligence/admin/summary` | — | Pilot özeti, durum ve sınıf dağılımı, ilçe bazında kapsam, kategori dağılımları, K-Means grupları, ilan/proje analiz durumları |
| GET | `/neighborhood-intelligence/admin/neighborhoods` | `districtId`, `q` (Türkçe duyarsız arama), `status`, `accessClass`, `missingReason`, `minScore`, `maxScore`, `clusterId`, `sort ∈ {name, district, score, coverage, calculatedAt}`, `order`, `page`, `limit ≤ 100` | Filtreli mahalle listesi |
| GET | `/neighborhood-intelligence/admin/neighborhoods/:id` | UUID | Poligon, örnekleme, özellikler, kaynaklar |
| GET | `/neighborhood-intelligence/admin/recompute` | — | Süren işin durumu |
| POST | `/neighborhood-intelligence/admin/recompute` | `{scope ∈ NEIGHBORHOODS\|LOCATIONS\|ALL, neighborhoodIds? (≤250), kind?, subjectIds? (≤500), force?, dryRun?}` | Kontrollü yeniden hesaplama ve audit kaydı |
| GET | `/neighborhood-intelligence/boundaries` | — | 204 pilot poligonu ve kayıtlı analizi. Puan **hesaplamaz** |
| GET | `/neighborhood-intelligence`, `/poi/categories`, `/poi/stats`, `/demographics/categories`, `/analysis/status` | — | Genel bakış ve envanter (Elif'in iskeletinden) |

## 7.3 Katmanlar ve sorumluluklar

| Katman | Deprem | Güvenli Muhit | Ortak |
|---|---|---|---|
| Controller | `hazards.controller.ts` | `public-neighborhood.controller.ts`, `neighborhood-intelligence.controller.ts` | — |
| DTO (doğrulama) | `earthquake-history-query.dto.ts`, `list-earthquake-analyses.dto.ts`, `recompute-earthquake-analysis.dto.ts` | `nearby-services.dto.ts`, `list-neighborhood-analyses.dto.ts`, `recompute-neighborhood.dto.ts` | class-validator; izinli değer listeleri (`IsIn`), sayı sınırları (`Min`/`Max`) |
| Servis | `EarthquakeAnalysisService` (hesap, sunum, toplu işlem, admin) | `LocationNeighborhoodService` (konum), `NeighborhoodIndexService` (mahalle, admin), `NeighborhoodRecomputeService` (iş yönetimi) | `LocationAnalysisService`, `LocationSubjectService`, `SpatialQueryService` |
| Saf hesap | `earthquake-score.ts` | `service-access-scoring.ts`, `neighborhood-features.ts`, `access-presentation.ts` | — |
| SQL üretici | `earthquake-analysis.queries.ts` | Servis içi `Prisma.sql` | — |
| Veri sürümü | `HazardDataVersionService` (60 sn önbellek, `dv-<sha256[0:16]>`) | `NeighborhoodDataVersionService` (bileşen sağlama toplamları, `nbv-<sha256[0:16]>`) | — |
| Yayın koruması | `EarthquakePublicationGuard` | `NeighborhoodPublicationGuard` | — |
| Veritabanı fonksiyonu | `hazard_tdth_value`, `hazard_percentile_rank` | `neighborhood_service_access`, `poi_normalize_name`, `neighborhood_component_checksum` | `location_analyses_mark_stale` (tetikleyici) |

**Hesaplamaların yapıldığı yer:**

- Ağır konumsal işler (enterpolasyon, KNN, yarıçap sayımları, en yakın tesis) **PostgreSQL/PostGIS içinde** yapılır.
- Puan, sınıf ve durum kararları **TypeScript'teki saf fonksiyonlarda** verilir.
- Mahalle endeksinin örnek noktaları ve mesafeleri **çevrim dışı toplu betikle** hesaplanır ve saklanır. Admin yeniden hesaplaması da aynı kodu (`buildNeighborhoodRecord`) kullanır.

## 7.4 Analiz yaşam döngüsü, önbellekleme ve eşzamanlılık

| Mekanizma | Uygulama |
|---|---|
| **Tek kayıt** | `location_analyses` tablosunda (ilan/proje, analiz türü) çifti için tek satır bulunur |
| **Tazelik** (`isFresh`) | Durum son durumlardan biri olmalı (COMPLETED, PARTIAL veya NO_DATA) **ve** `locationFingerprint`, `dataVersion` ve `algorithmVersion` güncel değerlere eşit olmalı |
| **Bayatlatma** | Konum değişince `location_analyses_mark_stale` tetikleyicisi ilgili kaydın **tüm** analizlerini STALE yapar (`statusReason = LOCATION_CHANGED`). Sürüm değişikliği ise okuma anında `effectiveStatus` ile STALE sayılır |
| **Tetikleme** | Yayın, ACTIVE'e geçiş ve konum onayı `LocationAnalysisEvents` olayını yayar. Analiz arka planda başlar; yayın isteği beklemez |
| **Okuma anında hesap** | Kayıt yoksa veya bayatsa `getAnalysis` hesaplar ve yazar |
| **Eşzamanlılık** | Süreç içinde tek uçuş (aynı konu için tek Promise) ve süreçler arasında `pg_advisory_xact_lock(hashtextextended(key))`. E2E testine göre 5 eşzamanlı istekte tek hesap yapılır |
| **Yarış koruması** | Hesap sürerken konum veya veri sürümü değişirse sonuç **kaydedilmez** (`AnalysisSupersededError`) |
| **Asılı kalan iş** | 10 dakikadan eski RUNNING kaydı bayat sayılır |
| **Hata** | FAILED durumunda `error` ve `attempts` saklanır. Hata ayrıntısı yalnız sahibine ve ADMIN'e döner |
| **Sunucu önbelleği** | Deprem veri sürümü özeti 60 sn bellekte tutulur. Mahalle sürümü yalnız bileşen revizyonu değişince yeniden hesaplanır (~1 sn); diğer okumalar 3 satırlık bir sorgudur |
| **İstemci önbelleği** | TanStack Query: özet ve ayrıntı için `staleTime` 60 sn, harita ve geçmiş için 5 dk. Hesap süren durumlarda 5 sn aralıkla en çok 24 kez yoklama yapılır. 400, 401, 403, 404 ve 451 hatalarında yeniden deneme yapılmaz |
| **Hata yönetimi** | Görünmeyen veya var olmayan kayıt için aynı 404 döner, varlık sızdırılmaz. DTO beyaz listeleri geçersiz değerde 400 döner. Lisans koruması 451 döner |

## 7.5 Yetkilendirme ve yayın koruması

**Görünürlük.** Taslak, pasif, silinmiş, moderasyonla engellenmiş, sahibi pasif veya profili askıya alınmış, ya da **konumu onaylanmamış** kayıtların analizi yalnız sahibine ve ADMIN'e gösterilir; diğer kullanıcılara 404 döner. Bu kural `LocationSubjectService.loadForViewer` içindedir.

**Eski açığın kapatılması.** FAZ 5'teki `/hazards/properties/:id` ucu kimlik doğrulaması olmadan taslak ve silinmiş ilanların koordinatını döndürüyordu. Bu açık FAZ 6'da kapatıldı ve E2E testi eklendi ("closes the legacy endpoint leak for draft listings").

**Lisans koruması.** İki guard da aynı mantıkla çalışır:

| Ortam | Davranış |
|---|---|
| `NODE_ENV` production değil | Uçlar açık |
| `NODE_ENV = production` ve ilgili bayrak `true` | Uçlar açık |
| `NODE_ENV = production` ve bayrak yok | **HTTP 451 (Unavailable For Legal Reasons)** |

Bayraklar:

- `EARTHQUAKE_DATA_PUBLICATION_APPROVED` — AFAD ve MTA izinleri için.
- `NEIGHBORHOOD_DATA_PUBLICATION_APPROVED` — ODbL ve CC BY koşulları için.

Yanıt kodları sırasıyla `EARTHQUAKE_DATA_NOT_LICENSED` ve `NEIGHBORHOOD_DATA_NOT_LICENSED`'dır.

**Denetim kaydı.** Güvenli Muhit yeniden hesaplaması `audit_logs` tablosuna `NEIGHBORHOOD_ANALYSIS_RECOMPUTED` eylemini yazar. **Deprem yeniden hesaplaması audit kaydı yazmaz** (`EarthquakeAnalysisService.backfill`); iki modül arasındaki bir tutarsızlıktır.

## 7.6 Veritabanı tabloları

ER diyagramı §12.9'dadır. Satır sayıları 21.12.2026 tarihinde `emlak` veritabanından alınmıştır.

| Tablo | Satır | Ana sütunlar | İlişki |
|---|---:|---|---|
| `hazard_data_sources` | 4 | `code`, `name`, `sourceUrl`, `datasetVersion`, `licenseText`, `checksum` | Deprem verilerinin kaynağı |
| `earthquake_events` | 405.704 | §2.1.1 | → `hazard_data_sources`; öz-referans `canonicalEventId` |
| `earthquake_event_matches` | 4.578 | `afadEventId`, `usgsEventId`, `matchClass`, `timeDiffSeconds`, `distanceKm`, `magnitudeDiff`, `depthDiffKm`, aday sayıları, `methodVersion` | → `earthquake_events` (×2) |
| `fault_segments` | 12.965 | `externalId`, `properties` (jsonb), `geometry`, `lengthKm` | → `hazard_data_sources` |
| `hazard_location_values` | 224.576 | `gridCellId`, `parameter`, `returnPeriodYears`, `value`, `unit`, `location` | → `hazard_data_sources` |
| `hazard_reference_distributions` | 1 | `code`, `parameter`, `returnPeriodYears`, `projection`, `gridSpacingM`, `sampleCount`, `areaKm2`, `valuesChecksum`, `isActive`, `metadata` (yüzdelikler) | → `hazard_data_sources` |
| `hazard_reference_samples` | 195.039 | `distributionId`, `sampleNo`, `longitude`, `latitude`, `value` | → dağılım |
| `location_analyses` | 48 | `analysisType`, `propertyId`/`projectId`, `status`, `statusReason`, `algorithmVersion`, `dataVersion`, `locationFingerprint`, `score`, `scoreClass`, `result` (jsonb), `error`, `attempts`, zaman damgaları | → `properties`/`projects` (CASCADE) |
| `neighborhood_data_sources` | 5 | `sourceKey`, `name`, `provider`, `license` | — |
| `neighborhood_pois` | 206.685 | §2.2.1 | → kaynak, `neighborhoods`; öz-referans `canonicalPoiId` |
| `poi_duplicate_candidates` | 73.002 | Aday çiftler ve kanıtları (`matchReason`); 70.814 CONFIRMED, 2.188 PENDING | → `neighborhood_pois` |
| `poi_category_mapping_versions` / `poi_category_mappings` | 1 / 44 | `version`, `rawCategory`, `analysisCategory`, `serviceType`, `includeInIndex` | sürüm → eşleme |
| `neighborhoods` | 31.923 | `districtId`, `name`, `sourceId` | → `districts` |
| `neighborhood_boundaries` | 12.146 | `geometry`, `source`, `sourceLicense`, `qualityFlags`, `areaM2` | → `neighborhoods` |
| `neighborhood_sampling_inputs` | 204 | `basis`, `gridM`, `usedStepM`, `pointCount`, `coreUrban`, `settlementRepresentation`, `points` (MultiPoint) | → `neighborhoods` |
| `neighborhood_analyses` | 204 | `overallScore`, `dataCoverage`, `methodologyVersion`, `indicators` (jsonb), `calculatedAt` | → `neighborhoods` |
| `neighborhood_data_components` | 3 | `component` (BOUNDARIES, SERVICES, SAMPLING), `revision`, `lastTxId`, `changedAt` | Sürüm algılama (tetikleyiciler) |
| `neighborhood_demographics` | **0** | — | Veri yok |
| `property_hazard_assessments` | **0** | — | Kullanılmıyor (eski şema) |

**Görünümler:**

- `neighborhood_service_points`
- `neighborhood_feature_base`
- `neighborhood_scoring_services`
- `pilot_neighborhoods`

**Kullanılmayan sütunlar.** `neighborhood_analyses` tablosundaki `accessibilityScore`, `socialScore`, `environmentalScore` ve `hazardScore` sütunları 204 satırın tamamında NULL'dur. Bu sütunlar Elif'in ilk şemasından kalmıştır; güncel algoritma sonuçlarını `overallScore` ve `indicators` alanlarına yazar.

**Önemli indeksler** (önceki rapordan, EXPLAIN ANALYZE ölçümleriyle):

| İndeks | Kullanım | Ölçülen süre |
|---|---|---|
| `earthquake_events_canonical_location_gist` (kısmi) | Yarıçap sorguları | 50 km: Konya 6 ms, İzmir-Urla 232 ms |
| `fault_segments_geometry_gist` | Fay KNN ve kutu | 0,7–1,0 ms (eski geography KNN ~210 ms) |
| `hazard_reference_samples(distributionId, value)` | Yüzdelik sıra | 6–57 ms |
| `neighborhood_pois` konum GiST | Hizmet sorguları | 44–58 ms |

## 7.7 Analiz talebinden ekrana: teknik adımlar

1. Ziyaretçi `/ilan/:id` sayfasını açar. React, ilanı `GET /properties/:id` ile yükler. `analysisSubject` nesnesi tür, kimlik ve `locationKey = "enlem,boylam"` alanlarından oluşur.
2. Sağ kartta `AnalysisSummaryLabels` iki özet isteği gönderir: `GET /hazards/properties/:id/earthquake-analysis` ve `GET /neighborhood-intelligence/properties/:id`. Sorgu anahtarı görüntüleyen kişiyi ve konumu içerir; konum değişince eski önbellek kullanılmaz.
3. API tarafında sırasıyla şunlar olur:
   1. Guard'lar çalışır: 451 koruması ve isteğe bağlı JWT.
   2. `loadForViewer` görünürlüğü ve onaylı konumu denetler.
   3. `versions.snapshot()` güncel veri ve algoritma sürümünü verir.
   4. `lifecycle.find` kayıtlı analizi okur ve tazeliği denetler.
4. Kayıt taze değilse:
   1. Advisory lock alınır.
   2. Durum RUNNING yapılır.
   3. `compute()` çalışır: deprem için 4 paralel SQL, Güvenli Muhit için eşleşme, hizmet ve sayım sorguları.
   4. Sonuç COMPLETED, PARTIAL veya NO_DATA olarak yazılır.
5. Yanıt JSON olarak döner. Durum PENDING, RUNNING veya STALE ise istemci 5 sn aralıkla yoklar.
6. Kullanıcı bir sekmeyi açtığında ayrıntı, harita, geçmiş ve hizmet istekleri **tembel** olarak gönderilir. Leaflet harita bileşeni de görünür olduğunda yüklenir.
7. Arayüz durum ve sınıfı backend yanıtından alır ve görsel öğelere dönüştürür (renk, ölçek çubuğu, metin). Puandan sınıf hesaplamaz.


---

# 8. Kullanıcı Arayüzü

## 8.1 Ekran görüntülerinin kaynağı

Bu bölümdeki görüntüler 21.12.2026 tarihinde `http://localhost:3002` adresinde çalışan geliştirme uygulamasından alındı. Görüntüler başsız (headless) Microsoft Edge ile 1440 piksel genişlikte, **giriş yapılmadan** (ziyaretçi olarak) çekildi. Hiçbir görüntü elle düzenlenmedi veya üretilmedi. Tam sayfa çekim yöntemi nedeniyle bazı görüntülerin alt kısmında boş alan kalmıştır; görüntüleri kırpmak için yeni bir kütüphane kurulmadı.

| Dosya | Sayfa | Kayıt |
|---|---|---|
| `ekran-goruntuleri/ilan-ozellikler.png` | `/ilan/:id` — Özellikler sekmesi | Yazır, Selçuklu ilanı |
| `ekran-goruntuleri/ilan-deprem.png` | `/ilan/:id?sekme=deprem` | Yazır, Selçuklu ilanı |
| `ekran-goruntuleri/ilan-guvenli-muhit.png` | `/ilan/:id?sekme=guvenli-muhit` | Yazır, Selçuklu ilanı |
| `ekran-goruntuleri/proje-deprem.png` | `/konut-projesi/:id` — Deprem sekmesi | Arven Park projesi |
| `ekran-goruntuleri/proje-guvenli-muhit.png` | `/konut-projesi/:id` — Güvenli Muhit sekmesi | Arven Park projesi |
| `ekran-goruntuleri/izmir-ilan-deprem.png` | `/ilan/:id?sekme=deprem` | Kalabak, Urla, İzmir villası |
| `ekran-goruntuleri/izmir-ilan-guvenli-muhit-pilot-disi.png` | `/ilan/:id?sekme=guvenli-muhit` | Aynı İzmir ilanı (pilot dışı) |

Mobil görünüm görüntüsü alınmadı. Başsız tarayıcı 500 pikselin altındaki pencere genişliğinde güvenilir sonuç vermedi; bu nedenle denenen görüntü rapordan çıkarıldı. Mobil uyumluluk bu çalışmada **doğrulanamadı**. Önceki paket raporu (FAZ 7 Paket 4) 390 piksel genişlikte yapılmış bir kontrolden söz eder, ancak bu kontrol burada tekrarlanmadı.

## 8.2 Rotalar ve bileşen yapısı

| Rota | Bileşen | Analiz konusu |
|---|---|---|
| `/ilan/:id` | `PropertyDetail` (`apps/web/src/App.tsx`) | `{ kind: 'property', id, locationKey }` |
| `/konut-projesi/:id` | Proje detay sayfası (`App.tsx`) | `{ kind: 'project', id, locationKey }` |

İlan detay sayfasında beş sekme vardır: `PROPERTY_TABS = ['ozellikler','konum','aciklama','deprem','guvenli-muhit']` (`App.tsx:524`). Seçilen sekme `?sekme=` sorgu parametresinde tutulur. Bu sayede bağlantı paylaşılabilir ve sayfa yenilendiğinde aynı sekme açılır. Sekme çubuğu `components/analysis/detail-tabs.tsx` içindedir.

Analizle ilgili ön yüz dosyaları:

| Dosya | Görevi |
|---|---|
| `components/analysis/analysis-summary-labels.tsx` | Sağ karttaki iki özet etiket (Deprem tehlikesi, Güvenli Muhit) |
| `components/analysis/earthquake-analysis-tab.tsx` | Deprem sekmesini tembel yükler |
| `components/analysis/earthquake-analysis-panel.tsx` | Deprem paneli: skor, filtreler, kartlar, grafikler, harita, teknik ayrıntı |
| `components/analysis/earthquake-charts.tsx` | Recharts çubuk grafikleri ve tablo karşılıkları |
| `components/analysis/earthquake-presentation.ts` | Sınıf → renk, etiket ve metin eşlemesi |
| `components/analysis/neighborhood-analysis-tab.tsx` | Güvenli Muhit sekmesini tembel yükler |
| `components/analysis/neighborhood-analysis-panel.tsx` | Mahalle endeksi, konum hizmetleri, filtreler, harita |
| `components/analysis/neighborhood-categories.tsx` | Kategori puanları ve erişim ölçeği |
| `components/analysis/neighborhood-presentation.ts` | Durum ve sınıf → metin ve renk eşlemesi |
| `hooks/use-earthquake-analysis.ts`, `hooks/use-neighborhood-analysis.ts` | TanStack Query kancaları, yoklama ve yeniden deneme kuralları |
| `services/earthquake-analysis.ts`, `services/neighborhood-intelligence.ts` | API çağrıları |

## 8.3 Sağ karttaki özet etiketler

`AnalysisSummaryLabels` bileşeni, fiyat ve ilan başlığının altında iki tıklanabilir etiket gösterir. Etikete tıklamak ilgili sekmeyi açar.

| Etiket | Örnek (Yazır ilanı) | Örnek (İzmir ilanı) |
|---|---|---|
| Deprem tehlikesi | "Göreli olarak çok düşük · 11,36 / 100 · Detaylı analiz" | "Göreli olarak çok yüksek · 89,85 / 100" |
| Güvenli Muhit | "77,9/100 · İyi erişim · Mahallenin hizmetlere erişimi" | "Pilot bölge dışında · Ayrıntılar" |

Etiket rengi ve metni yalnız backend'in döndürdüğü `status` ve `scoreClass` alanlarından üretilir. Ön yüz puandan sınıf hesaplamaz. Analiz PENDING, RUNNING veya STALE durumundaysa etiket "hesaplanıyor" durumuna geçer ve sorgu 5 saniye aralıkla en fazla 24 kez yoklanır.

## 8.4 Deprem Analizi sekmesi

![İlan detayı — Deprem Analizi sekmesi (Yazır, Selçuklu)](ekran-goruntuleri/ilan-deprem.png)

*Şekil 8.1. Yazır ilanının Deprem Analizi sekmesi. 21.12.2026 tarihinde çalışan uygulamadan alınmıştır.*

Panel yukarıdan aşağı şu bölümlerden oluşur:

1. **"Deprem Tehlike Analizi" başlığı ve skor kartı.** Kartta skor (11,36 / 100), sınıf rozeti ("Göreli olarak çok düşük") ve beş renkli göreli tehlike ölçeği bulunur. Altında "Türkiye kara alanının %11,36 oranındaki kısmında AFAD DD-2 PGA değeri bu ilanın konumundakinden düşüktür." cümlesi, PGA (0,133 g), referans nokta sayısı (195.039) ve "YUVA göreli sınıfı (resmî değil)" ibaresi yer alır. "Bu skor nasıl hesaplanıyor?" açılır bölümü yöntemi açıklar.
2. **"Temel göstergeler ve geçmiş depremler".** Üç filtre grubu vardır:
   - Yarıçap: 10, 25, 50 km
   - Dönem: son 1, 5, 10, 30 yıl
   - Büyüklük: Tümü, M≥3, M≥4, M≥5

   Varsayılan kapsam 50 km, 10 yıl ve M≥3'tür (`DEFAULT_SCOPE`). Seçim URL'de `?yaricap=&donem=&buyukluk=` parametreleriyle tutulur. Dört gösterge kartı vardır: AFAD DD-2 PGA, en yakın diri fay, seçilen kapsamdaki deprem sayısı ve aynı kapsamdaki en büyük deprem. Yazır örneğinde değerler şunlardır: 0,133 g; 3,2 km (Selçuklu Fayı); 13 deprem; M 5,1 (MW), 08.11.2021, 36,6 km uzaklıkta, AFAD.
3. **Grafikler.** "Yıllara göre deprem sayısı" grafiğinde depremsiz yıllar 0 olarak gösterilir. "Büyüklük dağılımı" 0,5'lik aralıklarla çizilir ve büyüklük türleri dönüştürülmeden sayılır. Ayrıca açılır bir "Derinlik dağılımı" bölümü vardır. Her grafiğin "Tablo olarak göster" seçeneği, ekran okuyucular için tablo karşılığını açar.
4. **"Analiz haritası".** Leaflet haritasında "Diri faylar" ve "Deprem merkez üsleri" katmanları ayrı ayrı açılıp kapatılabilir. Kesikli daire seçilen yarıçapı gösterir. Daire işaretlerinin büyüklüğü deprem büyüklüğüyle orantılıdır. Haritada en fazla 500 olay çizilir; daha fazlası varsa en büyük olanların gösterildiği metinde belirtilir, sayılar ve grafikler ise tüm kayıtları kapsar.
5. **"Teknik ayrıntılar: AFAD parametreleri, faylar ve kaynaklar".** Bu açılır bölümde dört bölüm yer alır: DD-1…DD-4 düzeyleri için PGA, PGV, Ss ve S1 tablosu; en yakın üç diri fay; veri ve sürüm bilgisi; kaynaklar ve atıflar.
6. **Sorumluluk metni.** "Bu analiz konumun bölgesel deprem tehlikesini gösterir. Binanın depreme dayanıklılığı, zemin durumu veya hasar olasılığı hakkında bilgi vermez; bir güvenlik garantisi değildir."

| Kullanılan API (ziyaretçi için isteğe bağlı JWT) | Ne zaman çağrılır |
|---|---|
| `GET /hazards/{properties\|projects}/:id/earthquake-analysis` | Sayfa açılınca (özet etiket) |
| `GET …/earthquake-analysis/details` | Sekme açılınca |
| `GET …/earthquake-analysis/history?radiusKm=&years=&minMagnitude=` | Sekme açılınca ve her filtre değişiminde |
| `GET …/earthquake-analysis/map` | Harita görünür olduğunda |
| `GET /hazards/sources` | Kaynaklar bölümü için |

![İzmir ilanı — Deprem Analizi sekmesi](ekran-goruntuleri/izmir-ilan-deprem.png)

*Şekil 8.2. Kalabak, Urla, İzmir ilanı. Skor 89,85, sınıf "Göreli olarak çok yüksek". Aynı ekran, yüksek tehlike sınıfının kırmızı tonla gösterildiğini doğrular.*

Proje detay sayfası aynı paneli `kind: 'project'` ile kullanır (`ekran-goruntuleri/proje-deprem.png`). Bu sayfada yalnız API yolu `/hazards/projects/:id/...` olarak değişir.

## 8.5 Güvenli Muhit sekmesi

![İlan detayı — Güvenli Muhit sekmesi (Yazır, Selçuklu)](ekran-goruntuleri/ilan-guvenli-muhit.png)

*Şekil 8.3. Yazır ilanının Güvenli Muhit sekmesi.*

Panel iki ana bölümden oluşur:

1. **"Mahalle genel değerlendirmesi".** Mahalle endeksi (Yazır: 77,86 → ekranda 77,9/100, "İyi erişim"), erişim ölçeği ve beş kategori puanı (`CategoryScores`) gösterilir. Her kategoride hizmet türü, eşik ve puan ayrıntısı açılabilir. Yöntem bölümünde "Hizmet erişim puanı = 100 × eşik içindeki örnek nokta / geçerli örnek nokta" formülü, hizmet türü ve kategori sayısı ile kategorilerin eşit ağırlıklı olduğu yazılır. Bu sayılar sabit metin değildir; API yanıtından okunur.
2. **"Bu ilan çevresindeki hizmetler".** Bu bölümde yakın hizmet filtreleri bulunur:
   - Yarıçap: 500 m, 1 km, 2 km; varsayılan 1 km
   - Kategori seçimi

   Seçimler URL'de `muhit-yaricap` ve `muhit-kategori` parametreleriyle tutulur. Ardından "Yakın hizmetler" listesi, "Kategorilere göre hizmet sayısı" ve Leaflet hizmet haritası gelir. Arayüz, filtrelerin **yalnız yakın hizmet listesini değiştirdiğini, endeksi değiştirmediğini** açıkça yazar.

Durumlara göre görünüm:

| Durum | Ekranda gösterilen |
|---|---|
| COMPLETED + MATCH veya GEOMETRIC_ONLY | Endeks, sınıf ve kategori puanları |
| PARTIAL_DATA | Genel puan yok; olası aralık (`bounds`) ve eksik kategori bilgisi (bkz. `onceki-calisma-gorselleri/kismi-veri.png`) |
| NEIGHBORHOOD_MISMATCH / BOUNDARY_AMBIGUOUS / NO_GEOMETRY | Mahalle endeksi gizlenir, yalnız konum hizmetleri gösterilir (bkz. `onceki-calisma-gorselleri/mahalle-uyusmazligi.png`) |
| OUTSIDE_PILOT_AREA | "Pilot bölge dışında" uyarısı (Şekil 8.4) |

![İzmir ilanı — Güvenli Muhit, pilot dışı](ekran-goruntuleri/izmir-ilan-guvenli-muhit-pilot-disi.png)

*Şekil 8.4. Pilot bölge dışındaki İzmir ilanı. Ekranda puan gösterilmez. Metin şudur: "Güvenli Muhit analizi şu anda yalnız Konya'nın Karatay, Meram ve Selçuklu ilçelerinde sunuluyor."*

Her durumda panelin altında şu açıklama yer alır: "Mahallenin hizmetlere kuş uçuşu erişimini gösterir. Suç, bina veya yaşam güvenliği ölçümü değildir; deprem skorunu içermez."

| Kullanılan API | Ne zaman çağrılır |
|---|---|
| `GET /neighborhood-intelligence/{properties\|projects}/:id` | Sayfa açılınca (özet etiket ve sekme) |
| `GET …/:id/services?radiusM=&category=` | Sekme açılınca ve filtre değişiminde |

`onceki-calisma-gorselleri/` klasöründeki `kismi-veri.png` ve `mahalle-uyusmazligi.png` görüntüleri bu çalışmada **alınmamıştır**. Bunlar FAZ 7 Paket 4 kabul çalışmasında yalıtılmış test ortamında çekilmiştir ve kaynak gösterilerek yer almaktadır.

## 8.6 Erişilebilirlik ve davranış ayrıntıları (koddan)

- Skor ölçeğinde `role="img"` ve açıklayıcı `aria-label` bulunur. Filtre grupları `role="group"` ile işaretlidir. Yükleme sırasında `aria-busy` kullanılır.
- Grafiklerin tablo karşılıkları vardır.
- Harita bileşenleri `React.lazy` ve `Suspense` ile yalnız gerektiğinde yüklenir.
- 400, 401, 403, 404 ve 451 yanıtlarında sorgu yeniden denenmez. 451 durumunda yayın onayı olmadığı için bölüm gösterilmez.

---

# 9. Admin Paneli ve Analiz Yönetimi

## 9.1 Erişim ve yetkilendirme

| Katman | Denetim |
|---|---|
| Ön yüz | `RequireRole roles={['ADMIN']}` + `AdminLazyPage` (`App.tsx:2111`) |
| API | `@UseGuards(JwtAuthGuard, RolesGuard)` + `@Roles(Role.ADMIN)`. Bu denetim deprem yönetim uçlarında tek tek, `neighborhood-intelligence.controller.ts` içinde ise sınıf düzeyinde uygulanır |
| Menü | `admin-shell.tsx` içinde "Deprem Analizi" ve "Güvenli Muhit" girişleri |

**Görüntü durumu.** Admin ekranlarına girmek için yönetici parolası gerekir. Bu çalışmanın kuralları gereği parola girilmedi; bu nedenle **admin ekranlarının yeni görüntüsü alınamadı**. Güvenli Muhit admin ekranları için FAZ 7 Paket 4 kabul testinde, yalıtılmış `emlak_test` veritabanında "Kabul Test" kullanıcısıyla alınmış görüntüler kullanıldı (`onceki-calisma-gorselleri/admin/`). Bu görüntülerdeki sayılar (204 pilot, 96 tam endeks, 108 kısmi veri, ortalama 79,5, en düşük 30,2, en yüksek 99,9) güncel geliştirme veritabanıyla aynıdır. **Deprem Analizi admin ekranının hiçbir dönemde alınmış görüntüsü yoktur.** Bu ekran aşağıda yalnız kaynak koddan anlatılmıştır.

## 9.2 Deprem Analizi yönetim ekranı (`/admin/deprem-analizi`)

Bileşen `apps/web/src/components/admin/admin-earthquake-analysis.tsx` dosyasındadır. Ekranın üst etiketi "FAZ 6 · Deprem" şeklindedir.

### 9.2.1 Durum kartları ve veri kaynakları

Ekranın üstünde dört durum kartı vardır: "Toplam analiz", "Güncel (tamamlandı/kısmi)", "Güncelliğini kaybetmiş" ve "Başarısız". Bu kartlar `GET /hazards/admin/earthquake-analysis/stats` ucundan beslenir.

"Veri kaynakları ve sürümler" bölümü `GET /hazards/sources` ucundan şu satırları gösterir:

- Algoritma sürümü (`yuva-eq-2.0.1`)
- Veri sürümü (`dv-…`)
- Referans dağılımı (kod, nokta sayısı, ızgara aralığı)
- Tekil deprem olayı sayısı
- Katalog aralığı
- Son ön işleme zamanı
- Fay segmenti sayısı

### 9.2.2 Yeniden hesaplama

Bölümde iki genel düğme ve tablonun her satırında bir düğme vardır:

| Düğme | API gövdesi | Etki |
|---|---|---|
| "Kontrol et (değişiklik yapmaz)" | `{ dryRun: true }` | İncelenen, uygun, zaten güncel, yayında olmayan ve konumu doğrulanmamış kayıtları sayar; yazmaz |
| "Eksik ve eskiyenleri hesapla" | `{}` | Yalnız taze olmayan (eksik, STALE, eski sürümlü) kayıtları hesaplar |
| Satırdaki "Yeniden hesapla" | `{ kind, ids: [id], force: true }` | Tek kaydı güncel olsa bile yeniden hesaplar |

DTO ayrıca `kind`, en fazla 500 kimlikten oluşan `ids` listesi ve 1–10.000 arası `limit` alanlarını kabul eder. Uç noktası `POST /hazards/admin/earthquake-analysis/recompute` şeklindedir. Hesaplama `backfill()` ile sırayla ve advisory lock altında yapılır. Sonuç satırında incelenen, hesaplanan ve başarısız kayıt sayıları ile süre (ms) gösterilir. **Bu işlem denetim kaydı (audit log) yazmaz** (bkz. Ek A, madde 8).

### 9.2.3 Analizler tablosu ve ayrıntı

Tablonun sütunları şunlardır: Kayıt, Durum, Skor (sınıf renginde rozet), PGA, Hesaplanma, Sürüm ve İşlemler. "İlanlar" ve "Konut projeleri" filtreleri vardır. Veriler sayfalı olarak gelir (`GET /hazards/admin/earthquake-analysis/analyses?kind=&status=&page=&limit=`).

"İncele" düğmesi ayrı bir yönetim görünümü açmaz. Seçilen kaydın altında, kamu ekranındaki `EarthquakeAnalysisTab` bileşeni aynen kullanılır. Bu nedenle admin, ziyaretçinin gördüğü paneli görür. Güncel veritabanında 24 deprem analizi vardır ve hepsi COMPLETED durumundadır.

### 9.2.4 Kullanılmayan senkronizasyon bileşeni

Kodda `AdminEarthquakeSync` adlı, AFAD ve USGS senkronizasyonunu tetikleyen bir bileşen tanımlıdır (`App.tsx:1838`). Ancak bu bileşen hiçbir rotaya bağlı değildir. API'deki `POST /hazards/admin/sync-afad` ve `POST /hazards/admin/sync-usgs` uçları yalnız doğrudan istekle çalıştırılabilir. Bu uçlar ön işleme hattını çalıştırmaz (bkz. Ek A, madde 6).

## 9.3 Güvenli Muhit yönetim ekranı (`/admin/guvenli-muhit`)

Bileşenler `admin-safe-neighborhood.tsx` ve `admin-neighborhood-recompute.tsx` dosyalarındadır.

### 9.3.1 Genel görünüm ve özet kartlar

![Admin — Güvenli Muhit genel görünüm](onceki-calisma-gorselleri/admin/admin-genel.png)

*Şekil 9.1. Güvenli Muhit yönetim ekranı. FAZ 7 Paket 4 kabul ortamında alınmıştır; bu çalışmada yeniden alınamamıştır.*

Ekranda dört özet kart bulunur:

- **Pilot mahalle:** 204 (3 ilçe, 204 sınır)
- **Tam endeks:** 96 (ortalama 79,5, en düşük 30,2, en yüksek 99,9)
- **Kısmi veri:** 108 ("Genel puan verilmez; düşük puan değildir")
- **Güncellenmesi gereken:** 0

Başlık altında yöntem sürümü (`yuva-nbh-access-v1`) ve veri sürümü (`nbv-…`) yazar. Kaynak API ucu `GET /neighborhood-intelligence/admin/summary` şeklindedir.

### 9.3.2 Filtreler, harita ve tablo

Filtreler şunlardır: İlçe, Mahalle ara, Analiz durumu, Erişim sınıfı, Eksik veri nedeni, Puan aralığı (en az ve en çok) ve "Filtreleri temizle".

"Mahalle haritası", sınır poligonlarını sınıf rengine göre boyar (`GET /neighborhood-intelligence/boundaries`). Lejantta sınıf sayıları yer alır. Tabloda sayfalı mahalle listesi gösterilir (`GET …/admin/neighborhoods`).

![Admin — Konya haritası](onceki-calisma-gorselleri/admin/admin-harita-konya.png)

*Şekil 9.2. Üç pilot ilçenin mahalle haritası. Gri renk, genel puanı olmayan (kısmi veri) mahalleleri gösterir.*

![Admin — Selçuklu yakın görünüm](onceki-calisma-gorselleri/admin/admin-harita-selcuklu.png)

*Şekil 9.3. Selçuklu merkezine yakınlaştırılmış harita.*

### 9.3.3 Mahalle ayrıntısı

Haritada ya da tabloda bir mahalle seçildiğinde `GET …/admin/neighborhoods/:id` çağrılır. Ayrıntı panelinde şunlar görünür: endeks, durum, beş kategori ve 14 hizmet türünün puanları, örnekleme yöntemi (SETTLEMENT veya AREA_FALLBACK), örnek nokta sayısı, adım uzunluğu ve varsa eksik veri nedeni.

![Admin — mahalle ayrıntısı](onceki-calisma-gorselleri/admin/admin-mahalle-detayi.png)

*Şekil 9.4. Mahalle ayrıntı paneli.*

### 9.3.4 Veri kapsamı

"Veri kapsamı" bölümü şu alt bölümleri içerir:

- İlçelere göre tam ve kısmi veri
- Eksik veriler
- Kategori puanları
- "K-Means grupları (deneysel)"
- İlan ve proje analizleri

Güncel veritabanında kayıtlı K-Means grubu yoktur. Bu nedenle ekranda "Kayıtlı grup yok. Yeniden hesaplama yeni model eğitmez." yazar. Model çıktısı yalnız `yuvaveriler/processed/neighborhood/kmeans-model.json` dosyasında durur (bkz. §6).

![Admin — veri kapsamı](onceki-calisma-gorselleri/admin/admin-veri-kapsami.png)

*Şekil 9.5. Veri kapsamı bölümü.*

### 9.3.5 Yeniden hesaplama

Kapsam seçenekleri şunlardır: "Mahalle endeksleri", "İlan ve proje analizleri" veya "Tümü"; ikinci seçenekte ayrıca "Yalnız ilanlar" ya da "Yalnız projeler" seçilebilir.

Önce "Etkilenecek kayıtlar" sayısı gösterilir (`GET …/admin/recompute`). Ardından onay penceresi açılır: "Yeniden hesaplama başlatılsın mı?", düğmeler "Hesaplamayı başlat" ve "Vazgeç".

`POST …/admin/recompute` işi tek iş olarak arka planda çalıştırır; aynı anda ikinci bir iş başlatılamaz. İşin başlatılması `NEIGHBORHOOD_ANALYSIS_RECOMPUTED` denetim kaydı olarak yazılır. İş iki aşamalıdır (`neighborhood-recompute.service.ts`, `run`):

1. **Mahalle endeksleri** 25'lik gruplar halinde yeniden hesaplanır. Hesap, veritabanında kayıtlı örnekleme girdilerini (`neighborhood_sampling_inputs`) kullanır. Girdisi olmayan mahalle `SAMPLING_INPUT_MISSING` hatasıyla başarısız sayılır. Örnekleme noktalarının kendisi yeniden üretilmez; bu iş çevrim dışı `analyze-neighborhood-access.mjs` betiğinin görevidir.
2. **İlan ve proje analizleri** tek tek yeniden hesaplanır.

İş sonunda durum COMPLETED, COMPLETED_WITH_ERRORS veya CANCELLED olur. Yeniden hesaplama K-Means modelini yeniden eğitmez.

![Admin — yeniden hesaplama](onceki-calisma-gorselleri/admin/admin-yeniden-hesaplama.png)

*Şekil 9.6. Yeniden hesaplama bölümü.*

### 9.3.6 Veri kaynakları ve lisanslar

Ekranın sonunda `neighborhood_data_sources` tablosundaki beş kaynak lisanslarıyla listelenir. İki kaynak OpenStreetMap türevidir (Türkiye POI ve Overpass Konya pilot çıkarımı, ODbL-1.0). Üç kaynak Konya Büyükşehir Belediyesi açık verisidir (açık veri portalı, GTFS 2026-11, hizmet kayıtları; CC-BY-4.0). Kaynakların ayrıntıları §2.2'dedir.

## 9.4 Admin işlemlerinin kamu tarafına etkisi

```
Admin "yeniden hesapla" ─► location_analyses satırı güncellenir (status, result, dataVersion)
                         ─► Ziyaretçinin sonraki isteğinde isFresh = true → kayıtlı sonuç döner
Veri sürümü değişir      ─► isFresh = false → ilk istekte yeniden hesaplama (talep üzerine)
İlan konumu değişir      ─► veritabanı tetikleyicisi analizleri STALE yapar → arayüz yoklar
```

Ziyaretçi tarafındaki sorgular 60 saniye (özet ve ayrıntı) ile 5 dakika (harita ve geçmiş) boyunca önbellekte tutulur. Bu yüzden bir admin işleminin sonucu açık bir sayfada en geç bu süre sonunda görünür.


---

# 10. Uçtan Uca Analiz Senaryoları

Bu bölümdeki bütün değerler 21.12.2026 tarihinde geliştirme veritabanından (`SELECT`) ve çalışan uygulamanın kamuya açık API'sinden (`GET`) okunmuştur. Okunan analizlerin hepsi tazeydi (`fresh = true`); bu nedenle istekler yeniden hesaplama tetiklemedi ve veritabanına yazmadı. Senaryo 10.6 bu çalışmada **çalıştırılmamıştır**; yalnız kod ve otomatik test kapsamıyla anlatılmıştır.

## 10.1 Senaryo 1 — Konya, Yazır'da bir ilan (iki modül de tam sonuç verir)

**Girdi.** "Yazır'da Site İçerisinde Ferah 3+1 Satılık Daire" ilanı. Yayında, konumu onaylı, Selçuklu ilçesinin Yazır mahallesinde.

**Akış.**

1. Ziyaretçi `/ilan/:id` sayfasını açar.
2. Sağ kart iki özet isteği gönderir.
3. Kayıtlı analizler tazedir; API kayıtlı sonucu döndürür.

**Deprem çıktısı:**

| Alan | Değer |
|---|---|
| AFAD DD-2 PGA | 0,1329 g (ekranda 0,133 g) |
| Göreli tehlike skoru | **11,36 / 100** |
| Sınıf | VERY_LOW — "Göreli olarak çok düşük" |
| Yorum | Türkiye kara alanının %11,36'sında PGA bu konumdakinden düşüktür |
| En yakın diri fay | Selçuklu Fayı, 3,188 km |
| Geçmiş — 50 km, son 10 yıl, M≥3 (varsayılan filtre) | 13 deprem |
| Aynı kapsamda en büyük deprem | M 5,1 (MW), 08.11.2021, 36,6 km, AFAD |
| Geçmiş — 50 km, tüm katalog | 1.250 olay (AFAD 1.234, yalnız USGS 8, iki kaynakta ortak 8); M≥3: 88 |

**Güvenli Muhit çıktısı (mahalle endeksi):**

| Kategori | Hizmet türleri ve puanları (eşik) | Kategori puanı |
|---|---|---|
| Sağlık ve acil durum | Hastane 100 (3000 m) · ASM 31,09 (500 m) · Eczane 95,80 (750 m) · Acil istasyonu 100 (3000 m) | 81,72 |
| Ulaşım | Durak 96,64 (500 m) · Sık seferli durak 89,08 (500 m) | 92,86 |
| Eğitim ve sosyal yaşam | İlkokul 36,13 (500 m) · Ortaokul 81,51 (1000 m) · Lise 100 (2500 m) | 72,55 |
| Yeşil alan ve çevre | Park 90,76 (500 m) · Oyun alanı 64,71 (500 m) | 77,73 |
| Günlük ihtiyaçlar | Market 96,64 · Semt pazarı 44,54 · Bankacılık 52,10 (1000 m) | 64,43 |

Endeks şöyle hesaplanır:

E = 0,2 × (81,72 + 92,86 + 72,55 + 77,73 + 64,43) = 0,2 × 389,29 = **77,86** → GOOD ("İyi erişim").

Bankacılık puanı elle kontrol edildi: 119 geçerli örnek noktanın 62'si eşik içindedir, 100 × 62 / 119 = 52,10.

**Konuma özel çıktı.**

- Mahalle eşleşmesi `MATCH`: adres mahallesi Yazır, geometrik mahalle Yazır. Nokta sınırdan 412,8 m içeridedir.
- `thresholdsMet` 13/14'tür. Eşiği karşılamayan tek tür ilkokuldur: en yakın ilkokul 885 m uzaklıktadır, eşik 500 m'dir.
- Konum analizinin kendi puanı ve sınıfı yoktur (`score = NULL`).

**Ekran:** Şekil 8.1 ve Şekil 8.3.

## 10.2 Senaryo 2 — Aynı mahallede bir konut projesi

**Girdi.** "Arven Park Konutları" projesi, Yazır mahallesinde, koordinatı 37,959566 K / 32,504308 D.

| Çıktı | Değer | Senaryo 1 ile karşılaştırma |
|---|---|---|
| Deprem skoru | **11,46**, VERY_LOW | Koordinat farklı olduğu için PGA ve skor biraz farklıdır |
| Bu noktada TDTH PGA (doğrudan SQL: `hazard_tdth_value(32.5043, 37.9596, 'PGA', 475)`) | 0,133379 g | — |
| Mahalle eşleşmesi | `MATCH`, sınırdan 871,6 m içeride | Aynı mahalle |
| Mahalle endeksi | 77,86 | **Aynıdır**, çünkü endeks mahalle düzeyindedir |

Bu senaryo, endeksin mahalleye ait olduğunu ve konumdan bağımsız olduğunu gösterir. Mesafe bilgileri ise her konum için ayrı hesaplanır. Aynı davranış `neighborhood-analysis.e2e-spec.ts` içindeki "gives two listings of one neighbourhood the same index but own distances" testinde de sınanır.

**Ekran:** `ekran-goruntuleri/proje-deprem.png`, `proje-guvenli-muhit.png`.

## 10.3 Senaryo 3 — İzmir, Urla'da bir ilan (yüksek tehlike, pilot dışı)

**Girdi.** "İzmir'de Modern Tasarımlı 4+1 Villa", Kalabak, Urla.

**Deprem çıktısı:**

| Alan | Değer |
|---|---|
| PGA | 0,4641 g |
| Referans içinde daha küçük örnek | 195.039 noktanın 175.242'si |
| Skor | 100 × 175.242 / 195.039 = **89,85** → VERY_HIGH |
| En yakın diri fay | Seferihisar Fayı, 5,282 km |
| 50 km, tüm katalog | 10.849 olay (M≥3: 1.795) |
| 50 km, son 30 yıl | 10.656 olay (M≥3: 1.612); en büyüğü M 5,9 (MD), 20.10.2005, 25,7 km |
| 50 km, son 10 yıl, M≥3 | 173 olay; en büyüğü M 4,9 (MW), 04.11.2022, 33,9 km |
| 10 km, tüm katalog | 456 olay; en yakın olay 0,311 km |

**Güvenli Muhit çıktısı:** `NO_DATA / OUTSIDE_PILOT_AREA`. Ekranda "Pilot bölge dışında" uyarısı gösterilir ve puan verilmez (Şekil 8.4).

Bu senaryo iki önemli noktayı gösterir:

- Deprem analizi ülke genelinde çalışır.
- Güvenli Muhit analizi pilot dışında **sıfır puan vermez**; analiz yapılmadığını açıkça bildirir.

Senaryo 1 ile birlikte bakıldığında, 50 km çevrede çok sayıda deprem olması ile göreli tehlike skorunun yüksek olması aynı bölgede örtüşür. Ancak skor yalnız PGA değerinden hesaplanır; deprem sayısı skoru değiştirmez.

## 10.4 Senaryo 4 — Adres ve geometri uyuşmazlığı

**Girdi.** "Meram'da Geniş Balkonlu 4+1 Satılık Daire". İlanın adres mahallesi Yaka'dır, ancak koordinat poligon testine göre Köyceğiz mahallesine düşer.

| Alan | Değer |
|---|---|
| `match.status` | `MISMATCH` |
| Sınıra uzaklık | 94,8 m (> 25 m tolerans) |
| Analiz durumu | `PARTIAL / NEIGHBORHOOD_MISMATCH` |
| Mahalle endeksi | Gösterilmez |
| Konuma özel mesafeler | Korunur (birim testi: "keeps coordinate-based distances on neighborhood mismatch") |

Aynı durumdaki diğer iki kayıt şunlardır:

- "Meram Vadi Evleri" projesi: Yaka → Köyceğiz, 129,9 m
- "Selçuklu'da Merkezi Konumda Kiralık Ofis": Feritpaşa → Fatih, 47,2 m

Sistem iki mahalleden birini seçip yanlış endeks göstermek yerine, endeksi bilerek gizler.

## 10.5 Senaryo 5 — Kısmi veri ve sınırlar

Örnek **Acıdort** mahallesidir. Mahallede market türü için kapsam doğrulanmamıştır; mahalle CORE_URBAN değildir. Bu nedenle Günlük ihtiyaçlar kategorisi hesaplanamaz ve endeks `PARTIAL_DATA` olur.

Kullanıcıya genel puan verilmez. Bunun yerine `bounds` alanında olası aralık verilir: **19,71 – 26,37**. Alt sınır eksik hizmet türü (market) puanının 0, üst sınır 100 alınmasıyla hesaplanır. Market, Günlük ihtiyaçlar kategorisindeki üç türden biridir. Bu nedenle aralığın genişliği 0,2 × 100 / 3 ≈ 6,67 puandır (26,37 − 19,71 = 6,66). Kısmi veri ekran görünümü için bkz. `onceki-calisma-gorselleri/kismi-veri.png` (önceki çalışmadan).

## 10.6 Senaryo 6 — Konum değişikliği (bu çalışmada çalıştırılmadı)

Kod incelemesine göre akış şöyledir:

1. İlan sahibi koordinatı değiştirir.
2. `properties.service` konum olayını yayımlar.
3. Veritabanındaki `location_analyses_mark_stale` tetikleyicisi, ilanın iki analizini `STALE` (LOCATION_CHANGED) yapar.
4. Sonraki okumada parmak izi uyuşmaz ve yeniden hesaplama başlar. Arayüz 5 saniye aralıkla yoklar.

Mahalle endeksi bu işlemden etkilenmez. Akış `earthquake-analysis.e2e-spec.ts` ("marks the analysis stale on location change and recomputes") ve `neighborhood-analysis.e2e-spec.ts` ("marks stale on location change and recomputes without touching the index") testleriyle sınanır. Bu testler bu çalışmada yeniden çalıştırılmadı (bkz. §11.3).

---

# 11. Test ve Doğrulama Çalışmaları

## 11.1 Bu çalışmada çalıştırılan testler

| Test | Komut ve ortam | Sonuç |
|---|---|---|
| İki modülün ve ortak altyapının birim testleri | `npx jest` (hazards, neighborhood-intelligence, spatial), 21.12.2026 | **6 test grubu, 60/60 başarılı** |
| API'nin tüm birim testleri | `npx jest` (apps/api), 21.12.2026 | **33 test grubu, 289/289 başarılı** |
| Değerlerin elle doğrulanması | SQL ve API yanıtları üzerinden yeniden hesap | Yazır endeksi 77,86, bankacılık puanı 52,10 ve İzmir skoru 89,85 kayıtlı değerlerle aynı çıktı |
| Referans dağılımı | `hazard_reference_samples` yüzdelikleri | p20 0,163003 · p40 0,224107 · p60 0,297030 · p80 0,388243 |

## 11.2 Birim testleri (dosya bazında)

| Dosya | Test sayısı* | Doğrulanan davranışlar |
|---|---|---|
| `hazards/earthquake-score.spec.ts` | 9 | Eşit değerler "küçük" sayılmaz; en küçük, en büyük ve aralık dışı değerler; 6 basamak hassasiyet; monotonluk; yarı açık sınıf sınırları; sınıfın yuvarlanmış skordan türetilmesi; PGA yoksa skor yok; ilanlardan bağımsızlık |
| `hazards/earthquake-publication.guard.spec.ts` | 3 | Üretim ortamında onay yoksa 451 |
| `hazards/hazards.service.spec.ts` | 3 | Eski DBSCAN ucunun davranışı |
| `neighborhood-intelligence/analysis/service-access-scoring.spec.ts` | 16 | Eşit ağırlık; eşiğin dahil olması; "hizmet bulunamadı" ile "veri yok" ayrımı; yoğun türün baskın olmaması; zorunlu kategori eksikse null; doğrulanmamış market kapsamı; 0–100 aralığı ve determinizm |
| `neighborhood-intelligence/analysis/access-presentation.spec.ts` | 11 | Gerçek sıfır ile eksik verinin ayrılması; AREA_FALLBACK için endeks üretilmemesi; K-Means profilinin yalnız aynı puanlarda korunması; eski sonucun geçerli gösterilmemesi; demografi ve çevre riskinin "yok" olarak bildirilmesi |
| `neighborhood-intelligence/neighborhood-publication.guard.spec.ts` | 3 | Yayın onayı koruması |

\* Sayılar kaynak koddaki `it(...)` bloklarıdır. Jest'in raporladığı 60 test, parametreli (`it.each`) durumların açılmış hâlini de içerir.

## 11.3 E2E testleri (bu çalışmada çalıştırılmadı)

E2E testleri yalıtılmış `emlak_test` veritabanına yazar. Görev tanımı veritabanı değişikliğini yasakladığı için bu testler **yeniden çalıştırılmadı**. Önceki raporlardaki son sonuçlar şunlardır: FAZ 6 Paket 3'te 211 E2E testi ve FAZ 7 Paket 4'te 242 E2E testi, hepsi başarılı. Bu sonuçlar bu çalışmada **doğrulanamadı**.

| Dosya | Test sayısı | Kapsadığı başlıca senaryolar |
|---|---|---|
| `test/earthquake-analysis.e2e-spec.ts` | 19 | Yayımlanınca otomatik analiz (bilinen değerler); TDTH, faylar ve geçmiş; filtrelerin skoru değiştirmemesi; ADMIN kısıtı; tüm satıcı türleri ve projeler; konum değişince STALE; veri sürümü değişince yeniden hesap; yeni ilanın mevcut skoru değiştirmemesi; single-flight ve advisory lock; yayında olmayan kayıtların gizlenmesi; eski uçtaki taslak sızıntısının kapatılması; eksik veri; idempotent backfill; silmede cascade; koordinat doğrulama; kaynak ve atıflar |
| `test/neighborhood-analysis.e2e-spec.ts` | 24 | Bilinen değerler; doğrulanmamış market kapsamında null endeks; pilot dışı 404; yalnız kanonik POI; aynı mahallede aynı endeks; kısmi veri, uyuşmazlık, belirsiz sınır ve pilot dışı ayrımı; onaysız konum; STALE ve yeniden hesap; eşzamanlılık; eski hesabın yeniyi ezmemesi; veri sürümü değişimi; hata kurtarma; tek recompute işi ve audit; admin filtre, sıralama ve sayfalama; üretimde 451 |
| `test/neighborhood-service-access.e2e-spec.ts` | 7 | Yapılandırılmış tür listesi; gerçek jeodezik mesafeyle sıralama; kopya, pasif ve endeks dışı kayıtların dışlanması; sınır ötesi hizmetin poligonla sayılması; poligon yoksa "bilinmiyor" |
| `test/neighborhood-intelligence.e2e-spec.ts` | 2 | Anonim ve admin olmayan kullanıcının reddi; puan uydurulmaması |
| `test/location-confirmation.e2e-spec.ts` | 38 | Konum onayı akışı (iki modülün ön koşulu) |

## 11.4 Önceki çalışmalarda yapılan doğrulamalar (yeniden yapılmadı)

| Doğrulama | Kaynak | Sonuç (önceki rapordan) |
|---|---|---|
| AFAD–USGS eşleştirme eşiklerinin zaman kaydırmalı boş modelle kalibrasyonu | FAZ 6 Paket 1 | Eşikler boş model dağılımına göre seçildi |
| K-Means kararlılığı | FAZ 7 Paket 2 | Alt örneklemde ARI ortalaması 0,984; k-medoids ile ARI 0,872; boş model silhouette p95 0,466 < 0,5807 |
| Mahalle sınırı toleransı | FAZ 7 Paket 2 | p95 22,6 m → tolerans 25 m |
| Sorgu performansı (EXPLAIN ANALYZE) | FAZ 6 Paket 3 | §7.6'daki tablo |
| Ekran, klavye ve mobil kontrolleri | FAZ 7 Paket 4 | Rapora göre başarılı; burada tekrarlanmadı |

## 11.5 Test edilmeyen veya doğrulanamayan alanlar

1. **Bilimsel geçerlilik.** Deprem skoru gerçek hasar veya kayıp verisiyle; erişim endeksi ise saha gözlemi veya kullanıcı algısıyla karşılaştırılmadı. Her iki çıktı da yöntemsel olarak tutarlıdır, ancak dış doğrulaması yoktur.
2. **Yol ağı mesafesi.** Bütün mesafeler kuş uçuşudur. Ağ üzerinden mesafeyle karşılaştırma yapılmadı.
3. **AFAD ve USGS senkronizasyon uçları.** Bu uçların otomatik testi yoktur. Eklenen olayların ön işleme olmadan kanonik sayılabileceği (Ek A, madde 6) yalnız koddan çıkarılmıştır; çalıştırılarak doğrulanmadı.
4. **Ön işleme ve çevrim dışı betikler.** `preprocess-hazard-data.mjs`, `preprocess-neighborhood-data.mjs`, `analyze-neighborhood-access.mjs` ve `kmeans_access_profiles.py` için birim testi yoktur. Bu betiklerin çıktıları, kayıtlı raporlar ve veritabanı sayılarıyla karşılaştırıldı.
5. **`ml_experiment_harness.py` (HDBSCAN).** Hiç çalıştırılmamıştır; çıktısı ve günlüğü yoktur.
6. **Ön yüz bileşen testleri.** `apps/web` içinde hiçbir `*.test.*` veya `*.spec.*` dosyası ve test betiği yoktur; analiz bileşenlerinin otomatik ön yüz testi bulunmaz. Arayüz doğrulaması önceki raporlarda elle ve tarayıcıyla yapılmıştır.
7. **Yük ve eşzamanlılık.** Gerçek kullanıcı yükü altında ölçüm yapılmadı. Yalnız E2E içinde eşzamanlı istek testi vardır.
8. **Admin ekranları.** Bu çalışmada açılamadı (parola gerekir). Deprem admin ekranının hiç ekran görüntüsü yoktur.


---

# 12. Sistem Mimarisi ve Teknik Diyagramlar

Diyagramlar Mermaid biçiminde hazırlanmıştır. Kaynak dosyaları `diyagramlar/` klasöründedir ve her biri Mermaid destekleyen bir Markdown görüntüleyicide (GitHub, VS Code eklentisi, mermaid.live) çizilebilir. Diyagramlar kaynak koddaki gerçek bileşen, tablo ve uç noktası adlarıyla hazırlanmıştır; planlanan ancak yapılmamış bir bileşen içermez.

## 12.1 Genel sistem mimarisi

Tarayıcı, web sunucusu (Vite derlemesi), NestJS API ve PostgreSQL/PostGIS katmanları ile çevrim dışı veri hazırlama betikleri. Kaynak: `diyagramlar/01-genel-sistem-mimarisi.mmd`.

```mermaid
flowchart LR
  subgraph WEB["apps/web — React 19 + Vite (Docker: web, port 3002)"]
    P1["/ilan/:id ve /konut-projesi/:id<br/>DetailTabs: Deprem Analizi / Güvenli Muhit"]
    P2["/admin/deprem-analizi<br/>/admin/guvenli-muhit"]
    H["TanStack Query kancaları<br/>use-earthquake-analysis.ts<br/>use-neighborhood-analysis.ts"]
    L["Leaflet haritaları (tembel yükleme)"]
  end
  subgraph API["apps/api — NestJS 11 (Docker: api, /api/v1)"]
    HC["HazardsController<br/>/hazards/*"]
    NC["PublicNeighborhoodController +<br/>NeighborhoodIntelligenceController"]
    EQ["EarthquakeAnalysisService<br/>earthquake-score.ts / queries.ts"]
    NB["LocationNeighborhoodService<br/>NeighborhoodIndexService<br/>NeighborhoodRecomputeService"]
    SP["Spatial modülü (Global)<br/>LocationSubjectService · SpatialQueryService<br/>LocationAnalysisService · LocationAnalysisEvents"]
    G["Yayın korumaları (451)<br/>EarthquakePublicationGuard<br/>NeighborhoodPublicationGuard"]
  end
  subgraph DB["PostgreSQL 16 + PostGIS 3.5 (Docker: postgres, 5433)"]
    T1["Deprem tabloları<br/>earthquake_events · fault_segments<br/>hazard_location_values · hazard_reference_*"]
    T2["Mahalle tabloları<br/>neighborhood_pois · neighborhood_boundaries<br/>neighborhood_analyses · neighborhood_sampling_inputs"]
    T3["location_analyses (ortak)"]
    F["SQL fonksiyonları<br/>hazard_tdth_value · hazard_percentile_rank<br/>neighborhood_service_access"]
  end
  subgraph OFF["Çevrim dışı betikler (apps/api/prisma, yuvaveriler/scripts)"]
    S1["preprocess-hazard-data.mjs<br/>build-hazard-reference.mjs"]
    S2["preprocess-neighborhood-data.mjs<br/>supplement-neighborhood-services.mjs<br/>analyze-neighborhood-access.mjs"]
    S3["kmeans_access_profiles.py<br/>verify_access_scores.py"]
  end
  P1 --> H --> HC & NC
  P2 --> H
  L --> H
  HC --> G --> EQ
  NC --> G --> NB
  EQ --> SP
  NB --> SP
  EQ --> T1 & F
  NB --> T2 & F
  SP --> T3
  S1 --> T1
  S2 --> T2
  S3 --> T2
```

## 12.2 Veri akış diyagramı

Ham kaynaklardan (AFAD, USGS, MTA, TDTH, OSM, KBB) işlenmiş tablolara ve analiz sonuçlarına veri akışı. Kaynak: `diyagramlar/02-veri-akis.mmd`.

```mermaid
flowchart TB
  subgraph Kaynak["Dış veri kaynakları"]
    A1["AFAD deprem kataloğu<br/>(4 CSV + API)"]
    A2["USGS FDSN Event Service"]
    A3["MTA Diri Fay Haritası 2026<br/>(GeoJSON)"]
    A4["AFAD TDTH-2018<br/>parametre.xlsx"]
    A5["geoBoundaries ADM0"]
    B1["OpenStreetMap POI + sınırlar<br/>(Elif aktarımı, Overpass)"]
    B2["Konya BB Açık Veri<br/>(sınır, park, ASHİ, okul, pazar, ATM)"]
    B3["Konya BB GTFS 2026-11"]
  end
  A1 & A2 --> E1["earthquake_events (405.704)"]
  E1 --> PP1["Ön işleme: UTC düzeltmesi, kalite bayrakları,<br/>kaynak içi tekrar, AFAD–USGS eşleme"]
  PP1 --> E2["Tekil olaylar (isCanonical) 401.133<br/>earthquake_event_matches 4.578"]
  A3 --> FS["fault_segments 12.965"]
  A4 --> HV["hazard_location_values 224.576"]
  A5 & HV --> RF["hazard_reference_samples 195.039<br/>(LAEA 2 km ızgara)"]
  B1 & B2 & B3 --> NP["neighborhood_pois 206.685"]
  NP --> PP2["Ön işleme: ad normalizasyonu, kalite bayrakları,<br/>tekilleştirme, kategori eşleme"]
  PP2 --> NP2["Kanonik hizmet noktası 135.998"]
  B1 & B2 --> NBD["neighborhood_boundaries 12.146"]
  NP2 & NBD --> SI["neighborhood_sampling_inputs 204<br/>(250 m yerleşim ızgarası)"]
  SI --> NA["neighborhood_analyses 204<br/>(96 tam endeks)"]
  E2 & FS & HV & RF --> LA1["location_analyses EARTHQUAKE 24"]
  NP2 & NBD & NA --> LA2["location_analyses NEIGHBORHOOD 24"]
  LA1 & LA2 --> UI["İlan / proje detay sekmeleri ve admin ekranları"]
```

## 12.3 Veri ön işleme süreci

Deprem kataloğu ve POI verisinin temizleme, standartlaştırma, eşleştirme ve tekilleştirme adımları. Kaynak: `diyagramlar/03-on-isleme.mmd`.

```mermaid
flowchart TB
  subgraph D["Deprem verisi — preprocess-hazard-data.mjs (yuva-eq-preprocess)"]
    d1["Ham satırı koru (rawPayload)"] --> d2["AFAD CSV zamanını Europe/Istanbul → UTC çevir<br/>eski değer occurredAtOriginal"]
    d2 --> d3["Büyüklük türü standardizasyonu<br/>(ML=Ml, magnitudeFamily)"]
    d3 --> d4["Kalite bayrakları (qualityFlags)<br/>silme yok, doldurma yok"]
    d4 --> d5["Kaynak içi birebir tekrar → canonicalEventId"]
    d5 --> d6["AFAD–USGS eşleme ±60 sn / 100 km aday,<br/>karşılıklı en iyi çift, CERTAIN / PROBABLE / AMBIGUOUS"]
    d6 --> d7["USGS eşi AFAD'a bağlanır → isCanonical=false"]
    t1["parametre.xlsx başlık doğrulama"] --> t2["14.036 düğüm × 16 değer"] --> t3["hazard_tdth_value(): çift doğrusal enterpolasyon"]
    t3 --> t4["build-hazard-reference.mjs: ADM0 → LAEA 2 km ızgara → 195.039 PGA örneği, SHA-256 mühür"]
  end
  subgraph N["Mahalle verisi — preprocess-neighborhood-data.mjs + supplement-neighborhood-services.mjs"]
    n1["Eksik 55 pilot sınırı Konya BB katmanından ekle"] --> n2["poi_normalize_name(): Türkçe harf katlama, noktalama"]
    n2 --> n3["Kalite bayrakları (NAME_PLACEHOLDER, SHARED_COORDINATE…)"]
    n3 --> n4["Tekrar adayları: area/2N=way/N kimlik kuralı, ad+mesafe,<br/>kaynaklar arası nokta-alan; union-find ile kanonik seçim"]
    n4 --> n5["poi_category_mappings yuva-poi-map-v1 (44 ham kategori → 5 kategori + NOT_IN_INDEX)"]
    n5 --> n6["Resmî kayıtlarla tamamlama: 4.256 durak, 479 okul, 225 market,<br/>120 ATM, 86 ASM, 60 pazar (5.226)"]
    n6 --> n7["neighborhood_scoring_services görünümü: 14 puanlanan tür"]
    n7 --> n8["Yerleşim alanı ∩ mahalle → EPSG:3035 250 m örnek noktaları"]
  end
```

## 12.4 Deprem analizi algoritma akışı

Onaylı koordinattan TDTH çift doğrusal enterpolasyonu, yüzdelik sıra, sınıf, fay ve geçmiş sorgularına giden akış. Kaynak: `diyagramlar/04-deprem-algoritma-akisi.mmd`.

```mermaid
flowchart TB
  s(["İlan/proje yayımlandı, ACTIVE oldu veya konumu onaylandı<br/>ya da okuma anında kayıt yok/bayat"]) --> v{"Kamuya açık ve<br/>konum onaylı mı?"}
  v -- Hayır --> nd["NO_DATA / LOCATION_NOT_CONFIRMED<br/>(arka plan hesaplaması yapılmaz)"]
  v -- Evet --> lk["LocationAnalysisService.ensure<br/>single-flight + pg_advisory_xact_lock"]
  lk --> par["Paralel sorgular"]
  par --> q1["tdthValuesSql: 4 parametre × 4 düzey<br/>hazard_tdth_value (bilinear)"]
  par --> q2["nearestFaults: KNN aday 64→512→4096→100000<br/>+ derece kutusu + jeodezik mesafe → en yakın 3 fay"]
  par --> q3["historySql: 50 km içinde tekil olaylar<br/>10/25/50 km × 1/5/10/30 yıl, M≥3 karşılaştırma"]
  par --> q4["SpatialQueryService.neighborhoodMatch<br/>(katalog mahallesi ↔ poligon)"]
  q1 --> pga{"DD-2 PGA var mı?"}
  pga -- Hayır --> pr["score = null, scoreReason = PGA_NOT_AVAILABLE"]
  pga -- Evet --> rk["hazard_percentile_rank(PGA, referans)<br/>below / equal / total"]
  rk --> sc["S = round2(100 × below / N)"]
  sc --> cl["classifyScore: 0–20–40–60–80–100"]
  cl & pr & q2 & q3 & q4 --> st{"Durum"}
  st --> c1["COMPLETED: skor + fay + geçmiş"]
  st --> c2["PARTIAL: bir kısmı eksik"]
  st --> c3["NO_DATA: hiçbiri yok"]
  c1 & c2 & c3 --> save["location_analyses (EARTHQUAKE)<br/>algorithmVersion yuva-eq-2.0.1, dataVersion dv-…, locationFingerprint"]
```

## 12.5 Güvenli Muhit algoritma akışı

Mahalle örnekleme noktalarından tür, kategori ve endeks puanına; konum için eşleşme ve yakın hizmet sorgularına giden akış. Kaynak: `diyagramlar/05-guvenli-muhit-algoritma-akisi.mmd`.

```mermaid
flowchart TB
  subgraph Mahalle["A) Mahalle endeksi (toplu, analyze-neighborhood-access.mjs / NeighborhoodRecomputeService)"]
    m1["Pilot mahalle poligonu (204)"] --> m2{"Yerleşim alanı ≥ 10.000 m² ve (hizmet noktası < 5 veya<br/>noktaların ≥ %50si yerleşime ≤100 m) mi?"}
    m2 -- Evet --> m3["SETTLEMENT: yerleşim ∩ mahalle"]
    m2 -- Hayır --> m4["AREA_FALLBACK: tüm alan<br/>(endeks üretilmez)"]
    m3 & m4 --> m5["EPSG:3035 250 m ızgara; 20 noktadan az ise adım<br/>125 → 62,5 → 31,25 m (en çok 3 kez) yarıya"]
    m5 --> m6["Her nokta × 14 tür: en yakın kanonik tesise jeodezik mesafe<br/>(sınır dışındaki tesisler dahil)"]
    m6 --> m7["Hizmet puanı = 100 × (d ≤ T) / n"]
    m7 --> m8["Kategori puanı = tür ortalaması"]
    m8 --> m9{"Eksik tür var mı?<br/>(market yalnız ana kent dokusunda doğrulandı)"}
    m9 -- Hayır --> m10["Endeks = 0,20 × Σ kategori → sınıf (20/40/60/80)"]
    m9 -- Evet --> m11["Endeks = null; PARTIAL_DATA / INSUFFICIENT_DATA<br/>bounds {min, max}"]
    m10 & m11 --> m12["neighborhood_analyses.indicators (neighborhood-access/1)"]
    m12 -. "yardımcı, puana girmez" .-> km["K-Means k=2 profil (yuva-nbh-kmeans-v1)"]
  end
  subgraph Konum["B) İlan/proje erişimi (çevrim içi, LocationNeighborhoodService)"]
    l1["Onaylı koordinat"] --> l2["Noktayı kapsayan pilot poligon + katalog mahallesi"]
    l2 --> l3{"matchNeighborhood"}
    l3 -- "OUTSIDE_PILOT_AREA" --> l4["NO_DATA, hizmet listesi boş"]
    l3 -- "MATCH / GEOMETRIC_ONLY" --> l5["neighborhood_service_access(lon, lat, 500/1000/2000)"]
    l3 -- "MISMATCH / BOUNDARY_AMBIGUOUS (>25 m)" --> l6["Mesafeler hesaplanır, mahalle endeksi gösterilmez"]
    l5 & l6 --> l7["buildLocationAccess: 14 tür için en yakın tesis, eşik içi mi,<br/>thresholdsMet {met, evaluated} (0–100 puana çevrilmez)"]
    l7 --> l8["location_analyses (NEIGHBORHOOD), yuva-loc-access-v1"]
  end
  m12 --> l8
```

## 12.6 Frontend–backend–veritabanı iletişimi

Bir ilan sayfası açıldığında yapılan isteklerin sıralı diyagramı. Kaynak: `diyagramlar/06-frontend-backend-db-iletisimi.mmd`.

```mermaid
sequenceDiagram
  autonumber
  participant U as Kullanıcı (tarayıcı)
  participant W as React (DetailTabs + TanStack Query)
  participant A as NestJS API (/api/v1)
  participant G as Guard'lar (451, OptionalJwt)
  participant S as Servis katmanı
  participant D as PostgreSQL/PostGIS
  U->>W: /ilan/:id açılır
  W->>A: GET /hazards/properties/:id/earthquake-analysis (özet)
  W->>A: GET /neighborhood-intelligence/properties/:id (özet etiket)
  A->>G: yayın izni + isteğe bağlı JWT
  G->>S: getAnalysis(kind, id, viewer)
  S->>D: LocationSubjectService.load (görünürlük, onaylı konum)
  S->>D: location_analyses oku (taze mi?)
  alt kayıt yok veya bayat
    S->>D: advisory lock + hesapla + yaz
  end
  S-->>W: JSON (status, score, class, disclaimer…)
  U->>W: "Deprem Analizi" sekmesi
  W->>A: GET …/details, …/map, …/history?radiusKm&years&minMagnitude
  U->>W: "Güvenli Muhit" sekmesi
  W->>A: GET /neighborhood-intelligence/properties/:id/services?radiusM&category
  A->>D: neighborhood_service_access / poi sorguları (salt okunur)
  A-->>W: liste + harita noktaları + sayaçlar
```

## 12.7 Kullanıcı analiz süreci

Ziyaretçinin ilan sayfasından analiz sekmelerine ve filtrelere ilerleyişi. Kaynak: `diyagramlar/07-kullanici-analiz-sureci.mmd`.

```mermaid
flowchart LR
  a["İlan sahibi ilanı oluşturur"] --> b["Adres + haritada konum onayı<br/>(PUT …/:id/location, il/ilçe poligon denetimi)"]
  b --> c["Yayın / ACTIVE"]
  c --> d["LocationAnalysisEvents.requested"]
  d --> e1["Deprem analizi arka planda"]
  d --> e2["Güvenli Muhit analizi arka planda"]
  e1 & e2 --> f["location_analyses"]
  g["Ziyaretçi /ilan/:id açar"] --> h["Sağ kartta iki etiket<br/>(Deprem tehlikesi, Güvenli Muhit)"]
  f --> h
  h --> i["Etikete tıklama → ?sekme=deprem veya ?sekme=guvenli-muhit"]
  i --> j1["Skor çubuğu, yöntem, filtreler, grafikler, harita, teknik tablo"]
  i --> j2["Mahalle endeksi + 5 kategori, en yakın hizmetler, yarıçap/kategori filtreli harita"]
  k["Konum değişir"] --> l["DB tetikleyicisi STALE yapar"] --> d
```

## 12.8 Admin yönetim süreci

Admin ekranlarında kontrol, yeniden hesaplama ve denetim kaydı adımları. Kaynak: `diyagramlar/08-admin-yonetim-sureci.mmd`.

```mermaid
flowchart TB
  a["ADMIN girişi (JWT, rol ADMIN)"] --> b{"Menü"}
  b --> c["/admin/deprem-analizi"]
  b --> d["/admin/guvenli-muhit"]
  c --> c1["GET /hazards/sources · /admin/earthquake-analysis/stats"]
  c --> c2["GET /admin/earthquake-analysis/analyses?kind&status&page"]
  c --> c3["POST /admin/earthquake-analysis/recompute {dryRun, force, kind, ids}"]
  c3 --> c4["EarthquakeAnalysisService.backfill (idempotent, sıralı)"]
  d --> d1["GET /admin/summary (+ ilan/proje durumları)"]
  d --> d2["GET /boundaries (204 poligon) + /admin/neighborhoods?filtreler"]
  d --> d3["GET /admin/neighborhoods/:id (poligon, örnekleme, kaynaklar)"]
  d --> d4["POST /admin/recompute {scope, dryRun, force, ids}"]
  d4 --> d5["NeighborhoodRecomputeService: tek iş, 25'lik partiler,<br/>veri değişirse geri alma, audit_logs kaydı"]
  c4 & d5 --> e["location_analyses / neighborhood_analyses güncellenir"]
  e --> f["Kamu sekmeleri bir sonraki okumada yeni sonucu gösterir"]
```

## 12.9 Veritabanı ER diyagramı

İki modülün kullandığı başlıca tablolar ve ilişkileri. Kaynak: `diyagramlar/09-er-diyagrami.mmd`.

```mermaid
erDiagram
  hazard_data_sources ||--o{ earthquake_events : sourceId
  hazard_data_sources ||--o{ fault_segments : sourceId
  hazard_data_sources ||--o{ hazard_location_values : sourceId
  hazard_data_sources ||--o{ hazard_reference_distributions : valueSourceId
  hazard_reference_distributions ||--o{ hazard_reference_samples : distributionId
  earthquake_events ||--o{ earthquake_events : canonicalEventId
  earthquake_events ||--o{ earthquake_event_matches : afadEventId
  earthquake_events ||--o{ earthquake_event_matches : usgsEventId
  properties ||--o{ location_analyses : propertyId
  projects ||--o{ location_analyses : projectId
  districts ||--o{ neighborhoods : districtId
  neighborhoods ||--o{ neighborhood_boundaries : neighborhoodId
  neighborhoods ||--o| neighborhood_analyses : neighborhoodId
  neighborhoods ||--o| neighborhood_sampling_inputs : neighborhoodId
  neighborhoods ||--o{ neighborhood_pois : neighborhoodId
  neighborhood_data_sources ||--o{ neighborhood_pois : sourceId
  neighborhood_pois ||--o{ neighborhood_pois : canonicalPoiId
  poi_category_mapping_versions ||--o{ poi_category_mappings : version
  earthquake_events {
    uuid id PK
    enum provider "AFAD | USGS"
    timestamp occurredAt "UTC"
    timestamp occurredAtOriginal
    numeric magnitude
    numeric depthKm
    geography location
    text_arr qualityFlags
    bool isCanonical
    uuid canonicalEventId FK
  }
  earthquake_event_matches {
    uuid afadEventId FK
    uuid usgsEventId FK
    enum matchClass "CERTAIN|PROBABLE|AMBIGUOUS"
    float8 timeDiffSeconds
    float8 distanceKm
  }
  fault_segments {
    uuid id PK
    jsonb properties "FAY_NO, FAY_ADI, SEGMENT_ADI…"
    geometry geometry
  }
  hazard_location_values {
    enum parameter "PGA|PGV|SS|S1"
    int returnPeriodYears "2475|475|72|43"
    numeric value
    geography location
  }
  hazard_reference_distributions {
    text code
    int sampleCount
    int gridSpacingM
    text valuesChecksum
    bool isActive
  }
  hazard_reference_samples {
    uuid distributionId FK
    int sampleNo
    numeric value
  }
  location_analyses {
    uuid id PK
    enum analysisType "EARTHQUAKE|NEIGHBORHOOD"
    uuid propertyId FK
    uuid projectId FK
    enum status
    text algorithmVersion
    text dataVersion
    text locationFingerprint
    numeric score
    text scoreClass
    jsonb result
  }
  neighborhood_pois {
    uuid id PK
    text category
    text normalizedName
    geography location
    geometry geometry
    jsonb sourceAttributes
    text_arr qualityFlags
    bool isCanonical
    uuid canonicalPoiId FK
  }
  neighborhood_analyses {
    uuid neighborhoodId FK
    numeric overallScore
    numeric dataCoverage
    text methodologyVersion
    jsonb indicators
  }
  neighborhood_sampling_inputs {
    uuid neighborhoodId FK
    text basis
    int usedStepM
    int pointCount
    bool coreUrban
    geometry points
  }
  poi_category_mappings {
    text version FK
    text rawCategory
    text analysisCategory
    text serviceType
    bool includeInIndex
  }
```


---

# 13. Sonuç, Sınırlılıklar ve Gelecek Çalışmalar

## 13.1 Tamamlanan çalışmalar (kodda var ve çalışıyor)

| Alan | Tamamlanan iş | Durum |
|---|---|---|
| Deprem verisi | AFAD (392.246) ve USGS (13.458) kataloğunun UTC'ye çevrilmesi; kaynaklar arası eşleştirme (4.578 eşleşme); 401.133 kanonik olay; 12 kalite bayrağı | Tamamlandı |
| Deprem tehlike skoru | TDTH-2018 DD-2 PGA ile Türkiye kara alanı referansına (195.039 nokta) göre yüzdelik sıra; 5 göreli sınıf; `yuva-eq-2.0.1` | Tamamlandı, birim testli |
| Deprem destek bilgisi | DD-1…DD-4 için PGA, PGV, Ss ve S1; en yakın 3 diri fay; 10/25/50 km ve 1/5/10/30 yıl geçmiş istatistikleri; harita ve grafikler | Tamamlandı, E2E testli (önceki çalıştırma) |
| Güvenli Muhit verisi | 206.685 POI'den 135.998 kanonik kayıt; 44 kategori eşlemesi; 204 pilot mahalle sınırı ve örnekleme girdisi | Tamamlandı |
| Erişim endeksi | 14 hizmet türü, 5 eşit ağırlıklı kategori, eşik tabanlı puan; 96 tam, 108 kısmi endeks | Tamamlandı, birim testli |
| Konuma özel erişim | Mahalle eşleştirme (6 durum), yakın hizmetler, 500 m / 1 km / 2 km filtreleri | Tamamlandı |
| Ortak yaşam döngüsü | Parmak izi ve sürümle tazelik denetimi; STALE tetikleyicisi; single-flight ve advisory lock; 451 yayın koruması | Tamamlandı, E2E testli (önceki çalıştırma) |
| Arayüz | İlan ve proje detayında iki sekme, sağ kartta özet etiketler, iki admin ekranı | Tamamlandı; kamu ekranları bu çalışmada görüntülendi |
| Kümeleme | K-Means (k = 2) profil analizi | Çevrim dışı yapıldı; puana girmez, veritabanında kayıtlı grup yok |

## 13.2 Temel bulgular

1. **Doğru sınıflandırma.** Deprem modülü bir **tehlike (hazard) gösterimidir**. Deprem tahmini yapmaz ve risk hesaplamaz; bina, zemin, maruziyet ve hasar verisi kullanılmaz. Skor yalnız AFAD'ın resmî tehlike haritasındaki PGA değerinin Türkiye içindeki göreli sırasıdır. Arayüz bu sınırı kullanıcıya açıkça yazar.
2. **Güvenli Muhit, adına rağmen bir erişilebilirlik endeksidir.** Suç, bina güvenliği veya yaşam güvenliği ölçmez. Bu ayrım hem API yanıtında hem arayüzde belirtilir.
3. **Makine öğrenmesi puan üretmez.** Puanların tamamı kural tabanlı veya istatistiksel yöntemlerle hesaplanır. Tek ML bileşeni olan K-Means yalnız yardımcı profil üretir; kayıtlı bir sonucu da yoktur.
4. **Eksik veri sıfır sayılmaz.** Kısmi veri, sınır uyuşmazlığı ve pilot dışı durumlar puan uydurulmadan ayrı ayrı bildirilir.

## 13.3 Sınırlılıklar

**Deprem modülü:**

- Skor görelidir ve resmî bir sınıflandırma değildir. AFAD TDTH referans kaya zemin (Vs30 = 760 m/s) içindir; yerel zemin büyütmesi hesaba katılmaz.
- Fay uzaklığı ve deprem geçmişi skoru etkilemez; yalnız bilgi amaçlıdır.
- Katalogda büyüklük türleri (ML, MD, MW…) birbirine dönüştürülmez. Bazı derinlikler sabitlenmiştir (142.112 olay `DEPTH_POSSIBLY_FIXED`).
- Geçmiş deprem dönemi, kataloğun son kaydına (28.11.2026) göre ölçülür; katalog canlı değildir.
- MTA Diri Fay Haritası için atıf zorunludur ve önceki raporlara göre yayın izni henüz alınmamıştır. Üretim ortamında yayın, ortam değişkeniyle verilen onaya bağlıdır.

**Güvenli Muhit modülü:**

- Kapsam yalnız Konya'nın üç ilçesindeki 204 mahalledir.
- Mesafeler kuş uçuşudur; yol ağı, eğim ve yaya engelleri dikkate alınmaz.
- Hizmet kalitesi, kapasite ve çalışma saatleri ölçülmez.
- OSM verisinin eksiksiz olduğu doğrulanamaz. Market kapsamı yalnız çekirdek kentsel alanda kabul edilmiştir; bu yüzden 108 mahallede genel puan yoktur.
- Eşikler kısmen yönetmelik ve literatüre, kısmen YUVA kararlarına dayanır. YUVA eşikleri (hastane 3000 m, eczane 750 m vb.) dış kaynakla doğrulanmamıştır.
- Demografi ve çevresel risk verisi yoktur; ilgili tablolar boştur.

**Genel:**

- İki modülün çıktıları gerçek dünya sonuçlarıyla (hasar, kullanıcı memnuniyeti) doğrulanmadı.
- Kalıcı iş kuyruğu yoktur; hesaplama talep üzerine ve süreç içinde yapılır.
- Ön yüz için otomatik test yoktur.

## 13.4 Gelecek çalışmalar (yapılmadı; öneri niteliğindedir)

| Öneri | Gerekçe |
|---|---|
| Ağ tabanlı mesafe (OSM yol ağı, ör. pgRouting veya OSRM) | Kuş uçuşu mesafe, gerçek erişimi olduğundan iyi gösterebilir |
| Vs30 veya zemin sınıfı katmanı ile yerel zemin etkisi | TDTH değeri referans kaya zemin içindir |
| Senkronizasyon uçlarının ön işleme hattına bağlanması veya kaldırılması | Ek A, madde 6'daki olası çift sayım |
| Deprem yeniden hesaplamasına denetim kaydı eklenmesi | Güvenli Muhit modülüyle tutarlılık (Ek A, madde 8) |
| Pilot bölgenin genişletilmesi ve market kapsamının doğrulanması | Kısmi veri oranının düşürülmesi |
| Ön yüz bileşen testleri ve görsel regresyon testleri | Arayüz şu an yalnız elle doğrulanıyor |
| Kalıcı iş kuyruğu (ör. BullMQ) | Toplu yeniden hesaplamalarda dayanıklılık |
| Kullanılmayan eski sütun, tablo ve `.bak` dosyalarının temizlenmesi | Ek A, madde 9 ve 10 |
| Kullanıcı çalışması veya saha gözlemiyle endeks doğrulaması | Dış geçerlilik |

---

# 14. Kaynakça ve Teknik Kanıtlar

## 14.1 Veri ve yöntem kaynakları

Bu kaynaklar proje kodunda veya önceki paket raporlarında künyesiyle kayıtlıdır ve veri setlerinin gerçekten kullanıldığı doğrulanmıştır.

1. Akkar, S., Eroğlu Azak, T., Çan, T., Çeken, U., Demircioğlu, M.B. vd. (2014). *Türkiye Sismik Tehlike Haritasının Güncellenmesi*. UDAP-Ç-13-06 proje raporu, AFAD, Ankara.
2. AFAD. Türkiye Deprem Tehlike Haritaları İnteraktif Web Uygulaması (TDTH-2018). <https://tdth.afad.gov.tr>
3. AFAD Deprem Dairesi Başkanlığı. Deprem kataloğu ve olay servisi (`servisnet.afad.gov.tr`).
4. U.S. Geological Survey. FDSN Event Web Service. <https://earthquake.usgs.gov/fdsnws/event/1/>
5. Elmacı, H. vd. (2026). *Türkiye Diri Fay Haritası*. MTA Özel Yayın Serisi-60. ISBN 978-625-8107-74-6.
6. geoBoundaries — Political Administrative Boundaries Database. <https://www.geoboundaries.org>
7. OpenStreetMap katkıcıları. OpenStreetMap verisi, ODbL 1.0. <https://www.openstreetmap.org/copyright>
8. Konya Büyükşehir Belediyesi Açık Veri Portalı (mahalle sınırları, GTFS, hizmet kayıtları), CC-BY-4.0. <https://acikveri.konya.bel.tr>
9. Mekânsal Planlar Yapım Yönetmeliği, md. 12 ve ekleri (sosyal ve teknik altyapı erişim mesafeleri). Resmî Gazete, 14.06.2014, sayı 29030.
10. United Nations Statistics Division. SDG Indicator 11.2.1 Metadata (toplu taşımaya 500 m erişim). <https://unstats.un.org/sdgs/metadata/files/Metadata-11-02-01.pdf>
11. International Journal of Health Geographics'te yayımlanmış kentsel hizmet erişimi çalışması. <https://link.springer.com/doi/10.1186/1476-072X-12-33>
12. International Journal of Health Geographics'te yayımlanmış kentsel erişim göstergesi çalışması. <https://www.doi.org/10.1186/S12942-017-0106-8>
13. Kentsel yeşil alana erişim göstergesi çalışması. PubMed 26573907. <https://pubmed.ncbi.nlm.nih.gov/26573907/>

Not: 11–13 numaralı kaynakların eşik seçiminde kullanıldığı FAZ 7 Paket 1 raporunda kayıtlıdır. Bu raporda yazar ve başlık bilgileri yeniden kontrol edilmediği için yalnız kalıcı bağlantılarıyla verilmiştir.

## 14.2 Yöntem literatürü (algoritma tanımları)

Bu künyeler standart yöntem kaynaklarıdır. Projede bu yöntemlerin kendisi kullanılmıştır; künye ve DOI'ler bu çalışmada çevrimiçi olarak yeniden kontrol edilmemiştir.

14. Lloyd, S. (1982). Least squares quantization in PCM. *IEEE Transactions on Information Theory*, 28(2), 129–137. DOI: 10.1109/TIT.1982.1056489
15. Arthur, D., Vassilvitskii, S. (2007). k-means++: The advantages of careful seeding. *Proceedings of the 18th Annual ACM-SIAM Symposium on Discrete Algorithms (SODA)*, 1027–1035.
16. Rousseeuw, P.J. (1987). Silhouettes: A graphical aid to the interpretation and validation of cluster analysis. *Journal of Computational and Applied Mathematics*, 20, 53–65. DOI: 10.1016/0377-0427(87)90125-7
17. Davies, D.L., Bouldin, D.W. (1979). A cluster separation measure. *IEEE Transactions on Pattern Analysis and Machine Intelligence*, 1(2), 224–227. DOI: 10.1109/TPAMI.1979.4766909
18. Caliński, T., Harabasz, J. (1974). A dendrite method for cluster analysis. *Communications in Statistics*, 3(1), 1–27. DOI: 10.1080/03610927408827101
19. Hubert, L., Arabie, P. (1985). Comparing partitions. *Journal of Classification*, 2, 193–218. DOI: 10.1007/BF01908075
20. Ester, M., Kriegel, H.-P., Sander, J., Xu, X. (1996). A density-based algorithm for discovering clusters in large spatial databases with noise. *Proceedings of KDD-96*, 226–231. (Yalnız eski `ST_ClusterDBSCAN` ucu için)
21. PostGIS Project. PostGIS 3.5 Reference (`ST_Distance`, `ST_SquareGrid`, `ST_ClusterDBSCAN`, KNN `<->` operatörü). <https://postgis.net/docs/>

## 14.3 Proje içi kanıtlar

| Kanıt | Konum |
|---|---|
| Önceki paket raporları | `YUVA-FAZ6-*.md`, `YUVA-FAZ7-*.md` (proje kökü) |
| EDA ve model grafikleri | `onceki-calisma-gorselleri/eda-deprem/`, `eda-guvenli-muhit/`, `model/` |
| K-Means model çıktısı | `yuvaveriler/processed/neighborhood/kmeans-model.json` |
| Ekran görüntüleri (bu çalışma) | `ekran-goruntuleri/` |
| Diyagram kaynakları | `diyagramlar/*.mmd` |

---

# Ek A — Kaynak Kod ile Önceki Belgeler Arasındaki Çelişkiler

| # | Belge veya yer | Belgede yazan | Kodda veya veride bulunan | Değerlendirme |
|---|---|---|---|---|
| 1 | FAZ 6 final raporu | İzmir örneği 88,90; en yakın fay Yağcılar, 7,4 km | 89,85; Seferihisar Fayı, 5,282 km | İlanın konumu FAZ 7 Paket 2'de düzeltildi; güncel değer bu rapordadır |
| 2 | `hazards.service.ts` yorumu | Eski `GET /hazards/properties/:propertyId` ucunu admin ekranının kullandığı | Web uygulamasında bu uca hiçbir çağrı yok | Yorum eskimiş; DBSCAN ucu kullanılmıyor |
| 3 | FAZ 6 final raporu | Sağ kartta gri "Güvenli Muhit: Analiz henüz mevcut değil" etiketi | Gerçek puan gösteriliyor ("77,9/100 · İyi erişim") | FAZ 7 ile değişti |
| 4 | FAZ 7 final raporu | Endeks yalnız 25 m'yi aşan uyuşmazlıkta gizlenir | `BOUNDARY_AMBIGUOUS` (≤ 25 m) ve `NO_GEOMETRY` durumlarında da gizleniyor; yalnız `MATCH` ve `GEOMETRIC_ONLY` durumunda gösteriliyor | Belge eksik anlatıyor |
| 5 | FAZ 7 Paket 2 raporu | En yakın tesis için 16 adaylı KNN | `20261222130000` migration'ı sonrası 10 km içindeki tüm aktif kanonik adaylar + `DISTINCT ON` | Fonksiyon sonradan değişti |
| 6 | Senkronizasyon uçları (`sync-afad`, `sync-usgs`) | — | Olaylar `isCanonical` varsayılanı `true` ile ve ön işleme olmadan ekleniyor | Kaynaklar arası çift sayım riski; koddan çıkarım, çalıştırılmadı |
| 7 | `App.tsx:1838` | `AdminEarthquakeSync` bileşeni tanımlı | Hiçbir rotaya bağlı değil | Ölü kod |
| 8 | İki modülün yeniden hesaplaması | — | Güvenli Muhit audit kaydı yazıyor; deprem yazmıyor | Tutarsızlık |
| 9 | Veritabanı | Eski şemada `accessibilityScore`, `socialScore`, `environmentalScore`, `hazardScore` sütunları; `property_hazard_assessments` ve `neighborhood_demographics` tabloları | Sütunlar 204 satırda NULL; iki tablo boş | Kullanılmayan şema |
| 10 | `apps/api/src/modules/hazards/` | — | `hazards.service.ts` ve `usgs.service.ts` için 9 adet `.bak` / `.before-*` yedek dosyası kaynak klasöründe duruyor | Temizlenmeli |
| 11 | `earthquake-analysis.queries.ts` yorumu | `years = null` ile tüm katalog | DTO yalnız 1/5/10/30 değerlerini kabul ediyor; "tüm katalog" seçeneği arayüzde yok (yalnız ayrıntı yanıtındaki birikimli özette var) | Yorum ile API arasında fark |
| 12 | FAZ 7 Paket 1 raporu | 71.984 kopya adayı | 73.002 (70.814 onaylı, 2.188 beklemede) | Sonraki veri tamamlama (supplement) adımıyla arttı |

---

# Ek B — Teknik Referans Tablosu

Yollar proje köküne göredir. `api/` = `apps/api/src/modules/`, `web/` = `apps/web/src/`.

| Dosya | Sınıf / fonksiyon | Rapor bölümü |
|---|---|---|
| `apps/api/prisma/preprocess-hazard-data.mjs` | Deprem kataloğu ön işleme, UTC dönüşümü, AFAD–USGS eşleştirme, kalite bayrakları | §3.1, §4 |
| `apps/api/prisma/hazard-match-calibration.mjs` | Eşleştirme eşiklerinin boş model kalibrasyonu | §3.1.4 |
| `apps/api/prisma/build-hazard-reference.mjs` | Eşit alanlı (LAEA, 2 km) referans dağılımın üretimi | §2.1.6, §4.4.2 |
| `apps/api/prisma/hazard-eda.mjs` | Deprem keşifsel veri analizi grafikleri | §2, §3 |
| `api/hazards/earthquake-score.ts` | Yüzdelik skor ve sınıf fonksiyonları | §4.4.3 |
| `api/hazards/earthquake-analysis.service.ts` | `EarthquakeAnalysisService`: `compute`, `getHistory`, `getMap`, `backfill`, `adminList`; `EARTHQUAKE_DISCLAIMER`, `LIMITATIONS` | §4, §7, §9.2 |
| `api/hazards/earthquake-analysis.queries.ts` | `hazard_tdth_value`, fay KNN, geçmiş ve harita SQL'leri | §4.4.1, §4.4.4, §4.4.5 |
| `api/hazards/hazards.controller.ts` | Kamu ve admin deprem uçları | §7.1 |
| `api/hazards/earthquake-publication.guard.ts` | 451 yayın koruması | §7.5 |
| `api/hazards/hazards.service.ts` | Eski `getPropertyHazards` (DBSCAN) | §4.4.6, Ek A-2 |
| `api/hazards/afad.service.ts`, `usgs.service.ts` | Senkronizasyon istemcileri | §2.1, Ek A-6 |
| `apps/api/prisma/preprocess-neighborhood-data.mjs` | POI temizleme, kategori eşleme, tekilleştirme | §3.2 |
| `apps/api/prisma/supplement-neighborhood-services.mjs` | KBB hizmet kayıtlarıyla tamamlama | §3.2.4 |
| `apps/api/prisma/analyze-neighborhood-access.mjs` | Örnekleme (250 m ızgara, SETTLEMENT/AREA_FALLBACK) ve mahalle endeksi | §3.2.7, §5.5 |
| `api/neighborhood-intelligence/analysis/service-access-scoring.ts` | Tür, kategori ve endeks puanı; sınıf ve durum | §5.5 |
| `api/neighborhood-intelligence/analysis/access-presentation.ts` | `matchNeighborhood`, `RADII_M`, `BOUNDARY_TOLERANCE_M`, `carryProfile`, etiketler | §5.6, §6.3.7 |
| `api/neighborhood-intelligence/analysis/neighborhood-features.ts` | `countInside`, `medianM`, `meanM`, `farPct`, `neighborServedPct` | §3.2.8 |
| `api/neighborhood-intelligence/location-neighborhood.service.ts` | Konuma özel erişim analizi | §5.6 |
| `api/neighborhood-intelligence/neighborhood-data-version.service.ts` | `nbv-…` veri sürümü | §7.4 |
| `api/neighborhood-intelligence/neighborhood-recompute.service.ts` | Tek iş, 25'lik grup, audit | §9.3.5 |
| `api/neighborhood-intelligence/neighborhood-intelligence.controller.ts`, `public-neighborhood.controller.ts` | Admin ve kamu uçları | §7.2 |
| `apps/api/prisma/migrations/20261222130000_*` | `neighborhood_service_access` SQL fonksiyonu | §5.4, §5.6, Ek A-5 |
| `yuvaveriler/scripts/kmeans_access_profiles.py` | K-Means (k-means++, n_init 50, seed 20261219) | §6.3 |
| `yuvaveriler/scripts/ml_experiment_harness.py` | HDBSCAN deneme düzeneği (çalıştırılmadı) | §6.1 |
| `api/spatial/location-analysis.service.ts` | Yaşam döngüsü, tazelik, advisory lock, `RUNNING_TIMEOUT` | §7.3, §7.4 |
| `api/spatial/location-subject.service.ts` | `loadForViewer`, görünürlük | §7.3 |
| `web/App.tsx` | `PROPERTY_TABS`, rotalar, `RequireRole` | §8.2, §9.1 |
| `web/components/analysis/*` | Sekmeler, paneller, grafikler, özet etiketler | §8 |
| `web/hooks/use-earthquake-analysis.ts`, `use-neighborhood-analysis.ts` | Önbellek, yoklama, yeniden deneme | §7.7, §8 |
| `web/services/earthquake-analysis.ts`, `neighborhood-intelligence.ts` | API istemcileri | §8 |
| `web/components/admin/admin-earthquake-analysis.tsx` | Deprem admin ekranı | §9.2 |
| `web/components/admin/admin-safe-neighborhood.tsx`, `admin-neighborhood-recompute.tsx` | Güvenli Muhit admin ekranı | §9.3 |
| `apps/api/test/earthquake-analysis.e2e-spec.ts`, `neighborhood-*.e2e-spec.ts` | E2E testleri | §11.3 |
