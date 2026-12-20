# YUVA – FAZ 7 / Paket 1: Güvenli Muhit Veri Hazırlama ve Ön İşleme Raporu

| | |
|---|---|
| Tarih | 19.12.2026 |
| Dal / HEAD | `feature/deprem-guvenli-muhit` / `fe1c349` (commit yapılmadı) |
| Pilot | Konya – Karatay, Meram, Selçuklu (204 katalog mahallesi) |
| Hedef veritabanı | Geliştirme `emlak` (Docker, 5433). Testler izole `emlak_test` üzerinde. |
| Yedekler | `docker-data/backups/emlak-pre-faz7-paket1-20261219-000038.dump` (148,6 MB, migration öncesi) · `emlak-pre-faz7-paket1-kbbfac-20261219-005307.dump` (157,8 MB, belediye tesis aktarımı öncesi). İkisi de `pg_restore -l` ile doğrulandı. |
| Kapsam dışı | Puanlama algoritması, ağırlıklar, eşikler, ML/K-Means, frontend (Paket 2+). |

Bu rapordaki her sayı ya veritabanından sorgulandı ya da betik raporlarından okundu. Kaynak JSON dosyaları `yuvaveriler/reports/faz7-paket1/` altındadır (Git dışı, yeniden üretilebilir):
`dryrun-1..3.json`, `rollback-test*.json`, `apply-1..4.json`, `eda-after.json`.

---

## 1. Amaç

Güvenli Muhit modülünün Paket 2'de üreteceği "erişim / yaşanabilirlik" göstergeleri için Konya pilotunda güvenilir bir veri tabanı hazırlamak. Bu paketin işleri şunlardır:

1. Mevcut veriyi saymak ve sınıflandırmak.
2. Eksik veriyi lisansı doğrulanmış kaynaklardan tamamlamak.
3. POI'leri temizlemek, standartlaştırmak ve izlenebilir biçimde tekilleştirmek.
4. Mahalle sınırlarının kalitesini denetlemek.
5. İlan ve proje konumlarının mahalleyle eşleşme durumunu açıklamak.
6. Paket 2'nin kullanacağı sorgu altyapısını mevcut FAZ 6 bileşenlerinin üzerine kurmak.

Paket 1 hiçbir puan üretmez. Eksik veriyi düşük puan olarak yorumlamaz. Nüfus, etnik köken veya sosyoekonomik veriden güvenlik ya da suç çıkarımı yapmaz.

## 2. Başlangıç veri setleri (Paket 1 öncesi, doğrulandı)

| Tablo / veri | Kayıt | Not |
|---|---:|---|
| `neighborhood_pois` | 197.255 | Kaynak `OPENSTREETMAP` (Elif aktarımı), ODbL; 17 ham kategori |
| …mahallesi atanmış | 110.590 | `doctors` (324) ve `public_building` (481) için 0 |
| `neighborhood_boundaries` | 12.091 | Tümü MULTIPOLYGON/4326, geçerli, ODbL |
| `neighborhoods` (katalog) | 31.923 | |
| Pilot sınır kapsaması | 149/204 | Karatay 63/63, Meram 40/69, Selçuklu 46/72 → **55 eksik** |
| `poi_duplicate_candidates` | 0 | Elif raporundaki "27.880 çift" tabloda değil, rapordaydı |
| `neighborhood_demographics` | 0 | |
| `neighborhood_analyses` | 0 | |
| İlçe uyuşmazlığı (Elif raporu) | 108 | Mahalle sınırının içindeki bir noktanın kendi ilçesinin ADM2 poligonuna düşmemesi |
| FAZ 6 `location_analyses` | 24 (EARTHQUAKE, COMPLETED) | 6 MATCH / 15 MISMATCH / 3 NO_BOUNDARY |
| Disk | 5,95 GB boş (başlangıç) → 5,24 GB (son) | İkinci yedek ve indirmeler dahil |

## 3. Eksik veriler ve yeni elde edilen veriler

| İhtiyaç | Durum öncesi | Yapılan | Sonuç |
|---|---|---|---|
| 55 pilot mahalle sınırı | Ne Elif'in OSM kaynağında ne de bugünkü OSM'de var (OSM'de pilotta tam 63/40/46 sınır var). 55'in hepsi eski köy. | Konya BB `mahalleler-2024` katmanı indirildi. İlçe içinde ad eşleşmesiyle aktarıldı. | **204/204** kapsama. 55 sınır eklendi (`SOURCE_MUNICIPAL`). Yapay poligon yok. |
| Ulaşım, yeşil alan ve günlük ihtiyaç kategorileri | Elif'in 17 kategorisinde durak, park, market vb. yoktu | Pilot kutusu için 4 Overpass sorgusu (snapshot 2026-12-18T20:36Z) | 2.102 yeni OSM öğesi (durak 872, park 607, oyun alanı 146, süpermarket 135, tramvay 76 …) |
| Acil sağlık istasyonları | OSM'de pilotta 27 ASHİ'nin yalnız 2'si 250 m içinde karşılık buluyordu | Konya BB `acil-saglik-hizmetleri` 2024 | 27 ASHİ (pilot + 3 km) |
| Parklar | Belediye 2.075 parkının yalnız 1.156'sı OSM'de 250 m içinde karşılık buluyordu | Konya BB `parklar` | 1.627 park + 448 çocuk parkı; 287'si OSM alan geometrisinin içinde kaldığı için kanonik dışı |
| Güncel OSM etiketleri | Elif'in verisinde etiket yoktu | Mevcut pilot kayıtları `externalId` ile Overpass yanıtına bağlandı | 5.331 kayıt `sourceAttributes.osmTags` aldı. Ham alanlar değişmedi. |
| Mahalle düzeyi nüfus | Yok | KBB, TÜİK ADNKS/MEDAS araştırıldı | **Elde edilemedi** (§14) |
| Mahalle düzeyi çevresel risk | Yok | KBB hava kalitesi, gürültü ve sel katmanları araştırıldı | **Elde edilemedi**: yalnız 10 + 23 nokta istasyon var (§14) |

## 4. Kaynaklar, bağlantılar ve lisanslar

Erişilebilir olmak yeniden yayın izni anlamına gelmez. Lisans her kaynağın kendi beyanından doğrulandı. Konya BB için kanıt, CKAN API'sinin `license_id` alanıdır (`_ckan-package_search-20261218.json`). Manifest `yuvaveriler/metadata/faz7-paket1-sources.json` dosyasındadır: 22 dosya, boyut, SHA-256, kayıt sayısı ve kullanım yeri. Betik: `yuvaveriler/scripts/build_faz7_manifest.py`.

| Kaynak | Bağlantı | Lisans | Kullanım | Atıf yükümlülüğü |
|---|---|---|---|---|
| Konya BB Açık Veri – Konya Mahalleleri 2024 | acikveri.konya.bel.tr/dataset/konya-mahalleler (kaynak 2024-10-15) | CC BY 4.0 (`cc-by-4`) | 55 sınır + IoU denetimi | "Konya Büyükşehir Belediyesi Açık Veri Portalı" |
| Konya BB – Kırsal ve kırsal olmayan mahalleler 2024 | …/dataset/kirsal-ve-kirsal-olmayan-tum-mahalleler | CC BY 4.0 | mahalle türü, ad doğrulaması | aynı |
| Konya BB – Parklar | …/dataset/parklar (kaynak 2023-11-02) | CC BY 4.0 | park / çocuk parkı | aynı |
| Konya BB – Acil sağlık hizmetleri istasyonları 2024 | …/dataset/acil-saglik-hizmetleri (kaynak 2025-05-09) | CC BY 4.0 | ambulance_station | aynı |
| Konya BB – hastane, eczane, okul, itfaiye, kütüphane, pazar yeri | ilgili `/dataset/` sayfaları (manifestte) | CC BY 4.0 | yalnız kapsam denetimi; içe aktarılmadı | — |
| OpenStreetMap / Overpass API | overpass-api.de/api/interpreter | ODbL 1.0 | yeni POI'ler ve etiketler | "© OpenStreetMap contributors" |
| Elif aktarımı (OSM türevi) | `yuvaveriler/tumveriler.zip` | ODbL 1.0 | mevcut 197.255 POI, 12.091 sınır | aynı |
| geoBoundaries ADM2 (mevcut `admin_boundaries`) | — | (FAZ 5) | yalnız denetim | — |
| TÜİK ADNKS / MEDAS | biruni.tuik.gov.tr/medas | Kullanım koşulları doğrulanamadı; etkileşimli sorgu | **kullanılmadı** | — |

ODbL ile CC BY 4.0 kaynaklar ayrı kayıtlarda tutulur. Her POI'nin `sourceId` alanı kaynağını gösterir. Aynı tesisin iki kaynaktan gelen kayıtları birleştirilmez; biri kanonik, diğeri kanonik dışı işaretlenir. ODbL'in "türev veritabanı" yükümlülüğü yayın aşamasında yeniden değerlendirilmelidir (§20, açık konular).

## 5. Sütunlar ve veri sözlüğü (bu pakette eklenenler)

Migration `20261220120000_neighborhood_data_preprocessing` yalnız ekleme yapar: tablo, sütun ve indeks silmez. Schema'da ilgili Prisma modelleri güncellendi.

**`neighborhood_boundaries`**

| Sütun | Tür | Anlam |
|---|---|---|
| `areaM2` | float | Jeodezik alan (m²) |
| `qualityFlags` | text[] | `SOURCE_MUNICIPAL`, `POINT_OUTSIDE_OWN_ADM2`, `NO_ADM2_REFERENCE`, `KBB_IOU_LT_0_95`, `OVERLAPS_NEIGHBOR_GT_1PCT`, `RURAL_NEIGHBORHOOD` |
| `sourceAttributes` | jsonb | KBB IoU, ADM2 payı, mahalle türü (`turu`), komşu örtüşme payı, KBB özgün adı |

**`neighborhood_pois`**

| Sütun | Tür | Anlam |
|---|---|---|
| `normalizedName` | text | `poi_normalize_name(name)`: Türkçe harf katlama, noktalama → boşluk, boşluk sıkıştırma, `camii`→`cami`. Yer tutucu adlarda NULL. |
| `geometry` | geometry(Geometry,4326) | Alan nesnelerinin poligonu (738 kayıt, yeşil alan) |
| `sourceAttributes` | jsonb | `osmType`, `osmTags`, `overpassSnapshot`, `tagsFrom`; KBB kayıtlarında `kbbDataset`, `kbbResourceUrl`, `kbbResourceModified`, `kbbProperties`; atama izi `neighborhoodAssignedBy`, `neighborhoodAssignedFrom` |
| `qualityFlags` | text[] | `NAME_MISSING`, `NAME_PLACEHOLDER`, `GENERIC_NAME`, `NON_UNIQUE_NAME`, `SHARED_COORDINATE`, `NO_NEIGHBORHOOD`, `NEIGHBORHOOD_ID_OUTSIDE_POLYGON`, `OUTSIDE_TURKEY_GT_1KM` |
| `isCanonical` | bool | Tekilleştirme sonrası temsilci kayıt mı |
| `canonicalPoiId` | uuid | Kanonik dışı kaydın temsilcisi. Öz-FK, `ON DELETE SET NULL`. CHECK: `isCanonical = (canonicalPoiId IS NULL)`. |

**Yeni tablolar, görünümler ve fonksiyonlar**

| Nesne | Anlam |
|---|---|
| `poi_category_mapping_versions` | Sürümlü eşleme sözlüğü. Etkin sürüm tektir (kısmi unique indeks). Etkin: `yuva-poi-map-v1`. |
| `poi_category_mappings` | (sürüm, ham kategori) → analiz kategorisi, hizmet türü, endekse dahil mi, OSM etiketleri. CHECK'ler §6'daki kuralları zorlar. |
| `neighborhood_service_points` (view) | Etkin, kanonik POI'ler ile etkin eşleme sürümünün birleşimi. Paket 2'nin tek girdisi. |
| `poi_access_profile(lon, lat, radii, max_m)` | Bir nokta için kategori başına en yakın hizmet ve yarıçap başına sayım / çeşit / komşu mahalleden gelen sayım (§19) |
| `neighborhood_feature_base` (view) | Mahalle × kategori: sayım, çeşit, alan, sınır bayrakları, nüfus (yalnız `neighborhood_demographics` varsa) |
| İndeksler | `neighborhood_pois_geometry_gist`, kısmi `service_location_gist` (aktif ve kanonik), ifade indeksi `service_point_gist` (`location::geometry`), `canonicalPoiId_idx` |

## 6. Yedi kategorinin kapsamı ve eşleme sözlüğü

44 ham kategori `yuva-poi-map-v1` sürümünde eşlendi. Bir ham kategori tam olarak bir analiz kategorisine gider (PK `version, rawCategory`). Bu yapı, aynı tesisin birden çok kategoride sayılmasını önler.

| Analiz kategorisi | Endeks | Ham kategoriler | Pilot kanonik nokta |
|---|---|---|---:|
| Sağlık ve acil | ✓ | hospital, clinic, doctors, dentist, pharmacy, fire_station, ambulance_station | 574 |
| Ulaşım | ✓ | bus_stop, tram_stop, rail_station, bus_station | 969 |
| Eğitim ve sosyal | ✓ | school, kindergarten, college, university, library, community_centre, arts_centre, theatre, cinema, sports_centre, stadium, fitness_centre, swimming_pool | 448 |
| Yeşil alan ve çevre | ✓ | park, garden, recreation_ground, village_green, playground, nature_reserve | 2.527 |
| Günlük ihtiyaç | ✓ | supermarket, convenience, greengrocer, butcher, bakery, marketplace, bank, atm, post_office | 447 |
| Demografi | ✗ (yalnız bağlam) | POI değil; `neighborhood_demographics` | **veri yok** |
| Çevresel riskler | ✗ (ayrı gösterge) | POI değil | **veri yok** |
| `NOT_IN_INDEX` | ✗ | place_of_worship, police, fuel, charging_station, public_building | 1.421 |

Kararların gerekçeleri:

- **police**: endekse alınmadı. Karakol yakınlığı bir "güvenlik" sinyali gibi okunabilir. Görev, güvenlik çıkarımını açıkça yasaklıyor.
- **place_of_worship**: endekse alınmadı. İnanç tercihine dayalı bir değerlendirme imâ etmemek için.
- **fuel, charging_station, public_building**: konut erişilebilirliğiyle doğrudan ilişkili değil. Veri silinmedi; ileride kullanılmak üzere duruyor.
- **Deprem skoru**: hiçbir Güvenli Muhit kategorisine eklenmedi. FAZ 6 modülü ayrı kalır.
- **Demografi**: yalnız bağlam olarak kullanılır. Nüfus bir yoğunluk paydası olabilir, ama puan bileşeni olamaz. Bu kural `neighborhood_feature_base` görünümünde nüfusun ayrı sütun olmasıyla korunur.
- **Ambulans istasyonu ve itfaiye**: "Sağlık ve acil" kategorisine girdi. Bunlar acil müdahale erişimidir, güvenlik çıkarımı değildir.

Şekil: `docs/figures/faz7-paket1/pilot-analiz-kategorileri.svg`

## 7. Keşifçi veri analizi (EDA)

Çıktı `neighborhood-eda.mjs` betiğinden gelir. Betik salt okunurdur ve ROLLBACK ile biter.

**Ulusal sonuç (Paket 1 sonrası)**

- 201.459 POI. Bunların 131.790'ı kanonik, 115.078'i mahallesi atanmış.
- Yalnız 79 kayıtta adres var. 738 kayıtta alan geometrisi var.
- Kaynaklara göre: OPENSTREETMAP 197.255, OSM_OVERPASS_KONYA_PILOT 2.102, KONYA_KBB_ACIKVERI 2.102. İki ek kaynağın aynı sayıda olması tesadüftür; ayrı ayrı sayıldı.

**Elif verisinin yapısı (bu paketteki en önemli bulgu)**

Elif'in POI'lerinin türleri: `area/` 69.808, `way/` 69.222, `node/` 58.225.

- `area/N` kimliklerinden N çift olan 69.269 kaydın 69.220'si için `way/(N/2)` kaydı bulundu. Hepsi aynı kategoride. Ortalama uzaklık 20,2 m, en fazla 1.067 m.
- Bu bir osmium dışa aktarım artefaktıdır: her kapalı yol bir kez yol, bir kez alan olarak yazılmıştır. Yani aynı OSM nesnesi iki kez kayıtlıdır.
- Elif raporundaki "27.880 tekrar çifti" büyük ölçüde bu artefaktın görünür kısmıdır.
- N tek olan 539 `area/` kaydının bağlı olduğu `relation` kaydı veride yok. Bu kayıtlar tekil bırakıldı.
- 71.904 kayda `place_of_worship (a2232534378)` biçiminde **yer tutucu ad** verilmiş (a 30.805, w 30.645, n 10.454). Bu adlar gerçek ad değildir. Ad karşılaştırmasında kullanılmadı.

**Güncellik**

- Pilot kutusundaki 5.341 Elif kaydının 5.331'i bugünkü OSM'de hâlâ var. `area/` kayıtları kendi `way/` kaydıyla eşlendi.
- 10 kayıt OSM'den silinmiş görünüyor. Bunlar aktif bırakıldı ve raporlandı.
- 17 amenity öğesi bugünkü OSM'de var ama Elif'in verisinde yok.

**Pilot sonuç**

- Pilot poligonları içinde 8.341 POI var (kanonik ve kanonik dışı birlikte).
- 204 mahallenin toplam alanı Karatay 2.786,8 km², Meram 1.983,5 km², Selçuklu 1.893,7 km². Bu değerler OSM ilçe poligonlarıyla (2.787 / 1.984 / 1.893 km²) örtüşür; yani mahalleler ilçeyi boşluksuz kaplıyor.
- geoBoundaries ADM2'ye göre kapsanan pay %95,3 / %98,4 / %96,0. Fark, ADM2 katmanının genelleştirilmiş olmasından gelir.
- Mahalle alanı:
  - kentsel (142 mahalle): medyan 4,15 km², aralık 0,19–310,7 km²;
  - kırsal (62 mahalle): medyan 40,8 km², aralık 9,4–195,3 km².
- 27 hastanenin 18'inde `emergency=yes` etiketi var. Bu etiket Paket 2'de acil servis ayrımı için kullanılabilir.

Şekiller: `ulusal-kategori-ham-kanonik.svg`, `pilot-poi-haritalari.svg`, `mahalle-sifir-hizmet.svg`

## 8. Eksik değer analizi

**Pilot (8.341 POI)**

| Alan | Eksik | Yorum |
|---|---:|---|
| ad (boş) | 670 | Çoğu adsız park, oyun alanı veya durak. `NAME_MISSING` bayrağı. Kayıt geçerlidir. |
| yer tutucu ad | 260 | `NAME_PLACEHOLDER` |
| adres | 8.262 | OSM ve KBB'de adres alanı yok denecek kadar az. Paket 2 adres kullanmaz, koordinat kullanır. |
| mahalle | 0 | Pilotta her POI bir poligona atandı |
| OSM etiketi | 8 | |
| alan geometrisi | 7.654 | Noktasal tesisler için beklenen durum |

**Ulusal**

- `NO_NEIGHBORHOOD` 86.381. Bunlar Türkiye genelinde sınırı olmayan mahallelerdeki POI'lerdir. Pilot dışında yeni sınır eklenmedi.
- `OUTSIDE_TURKEY_GT_1KM` 112. Bu kayıtlar aktif kaldı; Paket 2 pilotunu etkilemez.
- `SHARED_COORDINATE` 280.

**Sıfır sayım ile eksik verinin ayrımı**

Kırsal mahallelerin %79–98'inde, kentsel mahallelerin %10–41'inde, kategoriye göre, poligon içinde hiç hizmet noktası yok (`mahalle-sifir-hizmet.svg`). Bu durum "hizmet yok" anlamına gelmez:

- Kırsal mahalleler geniştir (medyan 41 km²). Hizmet genellikle komşu mahalledeki merkezdedir.
- OSM durak kapsaması eksiktir: KBB hat–durak dosyasında 14.712 satır var ama koordinat yok.

Bu nedenle Paket 2, mahalle sayımını tek başına puana çevirmemeli. Noktaya dayalı erişim profilini (`poi_access_profile`, komşu mahalle dahil) kullanmalı.

## 9. Normalizasyon

| İşlem | Neden | Etkilenen | Sonuç |
|---|---|---:|---|
| `poi_normalize_name` | Türkçe büyük/küçük harf (İ/ı), noktalama ve `camii/cami` farkları tekrar tespitini bozuyordu | İlk uygulamada 125.247 kayıt, KBB aktarımından sonra toplam 128.735 kayıt `normalizedName` taşıyor; yer tutucu ad taşıyan 71.904 kayıtta ve boş adlılarda NULL | Fonksiyon IMMUTABLE olduğu için indekslenebilir |
| Kategori standardizasyonu | 44 ham kategori → 5 analiz kategorisi + NOT_IN_INDEX | 201.459 kaydın tamamı eşlendi (`unmappedCategories: []`) | Sürümlü sözlük |
| OSM etiketinden kategori | Overpass öğesinin birden çok etiketi olabilir | 2.102 yeni öğe | Etiket önceliği sabit. Özel veya erişime kapalı 3 havuz/bahçe atlandı. Kategorisiz 3.887 öğe alınmadı. |
| Alan geometrisi | Park ve bahçe alanları nokta değildir | 738 kayıt | `geometry` sütunu; ST_MakeValid uygulandı |
| Mahalle ataması | Mahallesi boş POI'ler yeni sınırlarla kapsandı | 4.488 kayıt (Elif 320, yeni OSM 2.066, KBB 2.102) | En küçük kapsayan poligon (SpatialQueryService ile aynı kural). İz `sourceAttributes.neighborhoodAssignedBy = yuva-nbh-preprocess-v1`. Elif'in dolu `neighborhoodId` alanları değiştirilmedi. |
| Etiket zenginleştirme | Elif verisinde etiket yoktu | 5.331 kayıt | `sourceAttributes` mevcut değerle birleştirilerek yazıldı. Ham alanların parmak izi değişmedi. |

## 10. Tekilleştirme yöntemi

**İlke.** "27.880 çift" ifadesi doğrudan tekrar kabul edilmedi. Her aday çift `poi_duplicate_candidates` tablosuna kanıtıyla yazıldı (`matchReason` JSON: yöntem, düzey, kural, normalize ad, hizmet türü, kategoriler, öğe türleri, ad ayırt edici mi, kimlik çifti mi).

- Yalnız **KESİN** çiftler `CONFIRMED` olur ve kanonik seçimine girer.
- **OLASI** ve **BELİRSİZ** çiftler `PENDING` kalır. Analizde ikisi de sayılır; birleştirilmez.
- İnsan incelemesi yapılmış satırların (`reviewedAt` dolu) üzerine yazılmaz.
- Kayıt silinmez. Kanonik dışı kayıt `isCanonical=false` ve `canonicalPoiId` ile işaretlenir; geri dönüş tek bir UPDATE işlemidir.

**Aday üretimi**

1. **Kimlik kuralı.** `area/2N` ↔ `way/N`, aynı kaynak ve aynı kategori. Ad ve mesafe gerekmez, çünkü aynı OSM nesnesidir.
2. **Ad tabanlı.** Aynı normalize ad + aynı hizmet türü + ≤100 m.
3. **Kaynaklar arası.** Belediye noktası ile aynı hizmet türündeki OSM alan geometrisi ≤20 m (en küçük alan seçilir). Belediye sicilinin kendi içindeki çiftleri ad tabanlı adaylardan çıkarıldı: her kayıt benzersiz `POI_ID` taşır ve "Yeşil Alan" gibi genel etiketler farklı tesislere aittir.

**Kurallar (sırayla) ve sonuç (Türkiye geneli)**

| Düzey | Kural | Çift |
|---|---|---:|
| KESİN | `osm-area-record-of-way` (kimlik) | 69.220 |
| KESİN | `cross-source-point-inside-area` | 287 |
| KESİN | `unique-name+node/area+<=50m` | 289 |
| OLASI | `unique-name+node/area+50-100m` | 33 |
| OLASI | `unique-name+same-element-class+<=25m` | 597 |
| OLASI | `generic-name+node/area+<=25m` | 132 |
| OLASI | `cross-source-point-near-area-20m` | 26 |
| OLASI | `cross-category-same-service+unique-name+<=50m` | 3 |
| BELİRSİZ | `other-same-name-within-100m` | 1.397 |
| **Toplam** | | **71.984** |

**Kanonik seçim**

- CONFIRMED çiftler union-find ile bileşenlere ayrıldı.
- Temsilci tercih sırası: way > relation > area > node > belediye noktası; eşitlikte en küçük id. Bu sıra OSM'deki asıl nesneyi ve alan bilgisini korur.
- Sonuç: 69.494 bileşen, **69.669 kanonik dışı kayıt** (place_of_worship 46.700, school 15.709, hospital 1.609, …).
- Zincir 0, sarkan bağlantı 0. Kanıtsız kanonik dışı kayıt da 0 (`duplicatesWithoutConfirmedEvidence: 0`).

**Pilot**

- CONFIRMED 1.956, PROBABLE 248, AMBIGUOUS 200.
- BELİRSİZ örneklerin çoğu yolun iki yanındaki eş durak çiftleridir; örneğin "Musalla Şehitlik (1274)", 35 m. Bunlar ayrı fiziksel duraklardır. Birleştirilmemeleri doğrudur.

## 11. Eşikler ve gerekçeleri

Eşikler bir **boş modelle** kalibre edildi. Türkiye genelinde, aynı kategoride, kimlik tekrarı çıkarıldıktan sonra kalan tüm komşu çiftlerde, mesafe sınıfına göre "aynı ad" oranı ölçüldü. 200–500 m sınıfı tesadüfi eşleşme tabanıdır. Ham çıktı ve SQL dosyaları:

- `yuvaveriler/reports/faz7-paket1/dedup-calibration-null-model.txt`
- `yuvaveriler/reports/faz7-paket1/dedup-calibration-null-model-query.txt`

| Çift tipi | 0–10 m | 10–25 | 25–50 | 50–100 | 100–200 | 200–500 (taban) |
|---|---:|---:|---:|---:|---:|---:|
| Nokta↔alan, ayırt edici ad | %52,7 | %32,8 | %27,0 | %7,8 | %0,5 | %0,25 |
| Nokta↔alan, genel ad | %52,6 | %42,7 | %18,8 | %2,2 | %2,3 | %2,3 |
| Aynı öğe sınıfı, ayırt edici ad | %9,3 | %3,8 | %3,4 | %2,0 | %0,7 | %0,24 |
| Aynı öğe sınıfı, genel ad | %2,8 | %1,5 | %0,9 | %0,8 | %1,1 | %1,4 |

Yanlış pozitif tahmini şöyle hesaplandı: aday çiftlerin tesadüfen aynı adı taşıma olasılığı (taban) bölü o sınıfta gözlenen aynı ad oranı.

| Eşik | Değer | Gerekçe |
|---|---|---|
| Ayırt edici ad | aynı kategoride <10 kez | Ulusal sıklık. "Atatürk İlkokulu", "Merkez Cami" gibi adlar ayırt edici değildir. |
| KESİN, nokta↔alan | ≤50 m | Aynı ad oranı tabanın 100 katından fazla; yanlış pozitif ≈ %0,8 |
| OLASI, nokta↔alan | 50–100 m | Oran tabanın yaklaşık 30 katı; yanlış pozitif ≈ %3. Kesin sayılmadı. |
| OLASI, aynı öğe sınıfı | ≤25 m | Oran %3,8–9,3, taban %0,24; yanlış pozitif ≤ %6. Aynı türden iki node gerçekten iki ayrı tesis olabilir (çok binalı kampüs, eş durak). |
| OLASI, genel ad | ≤25 m, yalnız nokta↔alan | Taban %2,3; yanlış pozitif ≈ %5 |
| Kaynaklar arası | içinde = KESİN, ≤20 m = OLASI | Belediye noktası OSM poligonunun içindeyse aynı tesis olduğu yüksek olasılıktır. Ad karşılaştırması yapılmaz, çünkü belediye adları "Yeşil Alan" gibi geneldir. |
| Arama sınırı | 100 m | 100–200 m'de oran tabana iner |

Şekil: `tekrar-kalibrasyon.svg`

## 12. Mahalle sınırı kalite denetimi

| Denetim | Sonuç |
|---|---|
| Geometri türü / SRID | 12.146 sınırın tamamı MULTIPOLYGON / 4326 (`bad_srid: 0`) |
| Geçerlilik / boşluk | `invalid: 0`, `empty: 0`. KBB katmanında ST_MakeValid sonrası da 0. |
| Yinelenen geometri | 0 |
| Pilot kapsama | 204/204 |
| Eşleşme | 204 pilot mahallenin 204'ü KBB listesinde; ilçe içinde ad ile tekil eşleşme (`multiCandidate: 0`) |
| OSM ↔ KBB uyumu (149 OSM sınırı) | IoU medyanı 0,991, en düşük 0,906. 2 sınır IoU < 0,95 (`KBB_IOU_LT_0_95`). |
| Komşu örtüşmesi | 4 sınır %1'den fazla örtüşüyor; en fazla %5,58 (`OVERLAPS_NEIGHBOR_GT_1PCT`). En büyük örtüşme Hatıp–Çayırbağı, 0,27 km². Örtüşmeler OSM–KBB dikiş yerlerinde. |
| OSM ilçe sınırıyla (admin_level 6) karşılaştırma | 204 pilot sınırın her biri kendi ilçe poligonunun **%99,9'undan fazla** içinde. Çıktı: `reports/faz7-paket1/boundary-vs-osm-admin6.txt`. |
| GiST indeksleri | Mevcut `neighborhood_boundaries` GiST indeksi kullanılıyor. EXPLAIN'de `Index Cond: location::geometry @ nb.geom` görülüyor. |

Örtüşen sınırlarda `SpatialQueryService` FAZ 6'daki kuralı uygular: noktayı içeren en küçük poligon seçilir. Paket 2, `OVERLAPS_NEIGHBOR_GT_1PCT` bayrağını raporlamalıdır.

Şekil: `pilot-sinir-kaynaklari.svg`

## 13. Uyuşmazlık nedenleri

### 13.1 108 ilçe uyuşmazlığı

- Ulusal `POINT_OUTSIDE_OWN_ADM2` bayrağı 110 sınırda var. Bunlar Elif'in 108 kaydı ile pilotta yeni eklenen 2 KBB sınırıdır (Çomaklar, Ulumuhsine).
- Pilottaki 4 vakanın 4'ü de OSM ilçe sınırına göre doğru ilçede:
  - Çengilti: KBB IoU 0,995, OSM ilçe payı %100;
  - Zincirli: KBB IoU 0,998, OSM ilçe payı %100;
  - Çomaklar: OSM ilçe payı %99,98;
  - Ulumuhsine: OSM ilçe payı %99,99.
- Neden: geoBoundaries ADM2 genelleştirilmiş bir katmandır. Kırsal sınırlarda kilometrelerce sapabilir.
- Sonuç: bayrak bilgi amaçlı kalır. Pilotta düzeltme gerekmez. Pilot dışındaki 106 vaka OSM admin6 ile aynı yöntemle denetlenebilir (açık konu).

### 13.2 FAZ 6'nın 24 deprem analizi kaydı

Tüm kayıtlar demo hesaplarına aittir ve konumları `MANUAL_PIN` ile girilmiştir: 18 ilan ve 6 proje. Adres mahallesi (katalog) ile konumun düştüğü mahalle (mekânsal) **bağımsız** tutuldu. Hiçbir adres veya koordinat değiştirilmedi.

| Durum (Paket 1 sonrası) | Sayı | Kayıtlar |
|---|---:|---|
| MATCH | 6 | Kızılırmak, Aziziye, Akademi ×2, Sille, Yazır |
| MISMATCH, sınıra yakın (≤130 m) | 4 | Mavera Residence (Çukurambar → Kızılırmak, 64 m) · Meram Vadi Evleri (Yaka → Köyceğiz, 130 m) · Meram'da Geniş Balkonlu (Yaka → Köyceğiz, 95 m) · Selçuklu'da Merkezi Konumda (Feritpaşa → Fatih, 47 m) |
| MISMATCH, açıkça yanlış iğne (234 m – 12,2 km) | 12 | aşağıdaki düzeltme listesi |
| NO_BOUNDARY | 2 | Antalya / Döşemealtı / Yeniköy: ilan + proje. Antalya'da bu mahallenin sınırı yok. |

Harmancık FAZ 6'da NO_BOUNDARY idi: nokta hiçbir poligona düşmüyordu. Yeni KBB sınırlarıyla nokta artık Meram/Dere poligonuna düşüyor ve Harmancık'a 5,3 km uzakta. Bu nedenle **MISMATCH**'e geçti. Deprem analizi kayıtları değiştirilmedi; `location_analyses` 24 kayıt olarak aynı kaldı ve "fresh" durumda. Saklanan `neighborhoodAgreement` alanı bir sonraki yeniden hesaplamada güncellenecek.

**Demo verisi düzeltme listesi.** Yalnız öneridir; uygulanmadı. Gerçek kullanıcı verisi değildir, ama demo hesaplarında da otomatik düzeltme yapılmadı.

| Kayıt | Adres mahallesi | İğnenin düştüğü mahalle | Uzaklık |
|---|---|---|---:|
| Meram'da Geniş Satılık Arsa | Ali Ulvi Kurucu | Karahüyük | 12.191 m |
| Bosna Hersek'te Eşyalı 1+1 | Bosna Hersek | Binkonutlar | 6.538 m |
| Ege Bahçe Konutları (proje) | Zeytinalanı | Yenikent (Urla) | 5.930 m |
| Meram'da Özel Havuzlu 5+1 | Harmancık | Dere | 5.333 m |
| İzmir'de Modern Tasarımlı 4+ | Kalabak | Rüstem (Urla) | 4.578 m |
| Karatay'da Yatırımlık Satılık | Akabe | Fevziçakmak | 3.704 m |
| Karatay'da Geniş Bahçeli 3+1 | Akabe | Erenler | 2.823 m |
| Sancak'ta Güney Cepheli 2+ | Sancak | Parsana | 2.696 m |
| Meram'da Bahçeli 4+1 Müstakil | Köyceğiz | Lalebahçe | 1.757 m |
| Karatay'da Yenilenmiş 2+1 | Fetih | İşgalaman | 874 m |
| Selçuklu'da Aileye Uygun 3+1 | Feritpaşa | Işıklar | 327 m |
| Arven Park Konutları (proje) | Yazır | Kosova | 234 m |

Öneri: demo tohum verisinde iğneler adres mahallesinin poligonu içine taşınmalı veya adres düzeltilmeli. Bu karar kullanıcıya aittir.

### 13.3 Paket 2 için mahalle durum sözleşmesi

Paket 2, durumu `SpatialQueryService.neighborhoodMatch` çıktısından alır.

| Durum | Mahalle düzeyi gösterge | Nokta düzeyi gösterge (`poi_access_profile`) | Kullanıcıya gösterim |
|---|---|---|---|
| MATCH | mekânsal mahalle üzerinden üretilir | üretilir | normal |
| MISMATCH | **üretilmez** (yanlış mahalleye puan atanmaz) | üretilir (koordinat esas) | "Konum ile adres mahallesi uyuşmuyor" uyarısı, PARTIAL |
| NO_BOUNDARY | üretilmez | üretilir; yalnız mahalle sınırı gerektirmeyen ölçüler | DATA_UNAVAILABLE (mahalle) |
| NO_CATALOG | üretilmez | üretilir | DATA_UNAVAILABLE |

Kurallar:

- Eksik veri hiçbir zaman düşük puan olarak gösterilmez.
- Mahalle göstergesi hiçbir koşulda adres mahallesine dayanarak üretilmez. Adres mahallesi yalnız tutarlılık denetiminde kullanılır.

## 14. Demografi ve çevresel risk verisinin kullanılabilirliği

**Demografi: BLOCKED**

- Konya BB yalnız il ve ilçe düzeyinde nüfus yayımlıyor (`ilcelere-gore-nufus-2025.xlsx`, `kentsel-kirsal-nufus-2025.xlsx`, `cinsiyete-gore-nufus.xlsx`).
- TÜİK ADNKS mahalle nüfusu yalnız MEDAS etkileşimli sorgusuyla alınabiliyor. Toplu indirme ve yeniden yayın koşulları doğrulanamadı.
- İlçe nüfusu mahallelere **dağıtılmadı**. `neighborhood_demographics` tablosu 0 kayıt olarak kaldı. `neighborhood_feature_base.population` sütunu NULL'dur.
- Paket 2 için sonuç: yoğunluk göstergesi nüfusla değil, alanla (hizmet/km²) hesaplanır ve demografi DATA_UNAVAILABLE olarak gösterilir.
- Çözüm yolu: TÜİK'ten yazılı kullanım izni alınması veya resmî bir mahalle nüfus tablosunun lisansıyla birlikte sağlanması.

**Çevresel risk: DATA_UNAVAILABLE**

- Hava kalitesi: 10 istasyon. Gürültü: yaklaşık 23 istasyon. İkisi de noktasal ölçümdür; mahalle çözünürlüğü yoktur.
- Sel ve taşkın: lisansı uygun, mahalle çözünürlüğünde bir katman bulunamadı.
- İl veya istasyon değeri mahalle değeri olarak **kullanılmadı**. Ham dosyalar arşivlendi (manifestte "kullanılmadı" notuyla).

## 15. Önce / sonra tabloları

| Ölçü | Önce | Sonra | Fark | Neden |
|---|---:|---:|---:|---|
| POI (toplam) | 197.255 | 201.459 | +4.204 | OSM pilot +2.102, KBB +2.102 |
| POI kanonik | 197.255 (alan yoktu) | 131.790 | −69.669 kanonik dışı (silme yok) | Kimlik tekrarı ve kanıtlı tekrarlar |
| POI mahallesi atanmış | 110.590 | 115.078 | +4.488 | Yeni sınırlar ve yeni kayıtlar |
| Normalize adlı POI | 0 | 128.735 | | yer tutucu ve boş adlar NULL |
| Etiketli POI (`sourceAttributes`) | 0 | 9.535 | | zenginleştirme + yeni kayıtlar |
| Mahalle sınırı | 12.091 | 12.146 | +55 | KBB (CC BY 4.0) |
| Pilot sınır kapsaması | 149/204 | 204/204 | +55 | |
| Tekrar adayı | 0 | 71.984 | | 69.796 KESİN, 791 OLASI, 1.397 BELİRSİZ |
| Eşleme sürümü | yok | `yuva-poi-map-v1`, 44 satır | | |
| Veri kaynağı | 1 | 3 | +2 | KONYA_KBB_ACIKVERI, OSM_OVERPASS_KONYA_PILOT |
| `neighborhood_demographics` | 0 | 0 | 0 | veri yok |
| `location_analyses` | 24 | 24 | 0 | korundu |

Pilot, analiz kategorisi bazında (poligon içi; kanonik / toplam):

| Kategori | Önce: Elif kaydı, pilot mahallesi atanmış (tekilleştirme yok) | Sonra kanonik | Sonra toplam |
|---|---:|---:|---:|
| Sağlık ve acil | 577 | 574 | 627 |
| Ulaşım | 0 | 969 | 969 |
| Eğitim ve sosyal | 741 | 448 | 813 |
| Yeşil alan ve çevre | 0 | 2.527 | 2.815 |
| Günlük ihtiyaç | 225 (yalnız banka, ATM, PTT) | 447 | 473 |

Sağlık ve eğitimdeki kanonik düşüş, aynı hastane ve okulun `way` + `area` olarak çift sayılmasının giderilmesinden gelir. "Önce" sütunu Elif'in kendi `neighborhoodId` alanı pilot mahallesi olan kayıtları sayar; bu paketin atadığı 320 Elif kaydı bu sütuna dahil değildir. Endeks dışı kategoride önce 2.350 kayıt vardı.

## 16. Dağılım grafikleri

Tümü `docs/figures/faz7-paket1/` altında SVG olarak durur. Üreten betik `apps/api/prisma/neighborhood-figures.mjs`; veritabanına bağlanmaz, `eda-after.json` dosyasından üretir.

- `ulusal-kategori-ham-kanonik.svg`: kategori başına ham ve kanonik sayı (log ölçek)
- `pilot-analiz-kategorileri.svg`: beş kategori × üç ilçe
- `tekrar-kalibrasyon.svg`: boş model ve eşik çizgileri
- `mahalle-sifir-hizmet.svg`: poligon içi sıfır hizmetli mahalle payı (kentsel / kırsal)

## 17. Pilot haritaları

- `pilot-sinir-kaynaklari.svg`: 149 OSM ve 55 KBB sınırı; kırsal mahalleler soluk tonda
- `pilot-poi-haritalari.svg`: beş kategori için küçük çoklu haritalar. Kentsel çekirdekte yoğunlaşma, kırsalda seyreklik görülüyor.

## 18. Yeniden kullanılan FAZ 6 bileşenleri

Paralel bir altyapı kurulmadı.

| Bileşen | Kullanım |
|---|---|
| `SpatialQueryService` (en küçük kapsayan poligon kuralı, `neighborhoodMatch`) | POI mahalle ataması aynı kuralla yapıldı. Paket 2'nin durum sözleşmesi (§13.3) bu servise dayanır. |
| `LocationSubjectService`, `LocationAnalysisService`, `LocationAnalysisEvents`, `location_analyses` | Değiştirilmedi. Paket 2 Güvenli Muhit analizini yeni `analysisType` ile aynı tabloya yazmalı. |
| FAZ 6 aktarım deseni | Varsayılan dry-run, `--apply --confirm-target`, tek REPEATABLE READ işlem, korunan tablo parmak izleri, `--simulate-failure`, JSON rapor |
| Mevcut tablolar (`neighborhood_pois`, `poi_duplicate_candidates`, `neighborhood_data_sources`, `neighborhood_boundaries`) | Yalnız sütun eklenerek kullanıldı. Yeni POI tablosu açılmadı. |

Deprem algoritması, skorları, arayüzü ve lisans koruması değiştirilmedi. Korunan 40 tablonun parmak izi her uygulamada aynı kaldı.

## 19. Paket 2 için özellik altyapısı

Paket 1 ağırlık, eşik veya nihai özellik seçimi yapmaz. Hazır olan altyapı şudur:

**Mahalle düzeyi (`neighborhood_feature_base`)**

- Kategori başına sayım ve hizmet türü çeşitliliği.
- Alan (km²) ve hizmet/km² hesaplanabilir.
- Mahalle türü, sınır kaynağı ve bayraklar.
- Nüfus yalnız gerçek veri varsa dolar (şu an NULL).
- Pilottaki 204 mahallenin tamamı ~1,2 saniyede hesaplanıyor.

**İlan / proje düzeyi (`poi_access_profile(lon, lat)`)**

- Kategori başına en yakın hizmet: kimlik, ad, hizmet türü ve mesafe.
- 500, 1.000 ve 2.000 m yarıçaplarında sayım, çeşit ve noktanın kendi mahallesi dışından gelen sayım. Bu sonuncusu, komşu mahalledeki hizmetin de sayılmasını sağlar.
- Örnek ölçümler 0,5–0,9 saniye arasında: Akademi 508 ms, Köyceğiz 715 ms, Aziziye 934 ms, Harmancık 596 ms.
- EXPLAIN: en yakın nokta sorgusu yaklaşık 4 ms ve `location_gist` kullanıyor; poligon içi sayım yaklaşık 4 ms ve `service_point_gist` kullanıyor.

**250 m ızgara (fizibilite)**

- Pilot alanı EPSG:3035'te 106.601 hücre kaplar; bunların 54.726'sı kentsel.
- 300 hücrelik örnekte hücre başına 41 ms ölçüldü. Tüm alan için tahmin yaklaşık 73 dakika, yalnız kentsel alan için yaklaşık 37 dakika.
- Gerçek zamanlı değil, toplu ön hesaplama olarak uygulanabilir. Sonuç bir tabloya yazılmalı; tahmini boyut ≈ 106 bin × 5 kategori satır.

**Sınırlamalar**

- Mesafeler kuş uçuşudur; **yürüme süresi değildir**. Yol ağı verisi (OSM highway) Paket 2'de ayrıca değerlendirilmelidir.
- Durak kapsaması eksiktir (OSM 872 otobüs durağı). Ulaşım göstergesi bu sınırlamayla birlikte raporlanmalıdır.

## 20. Testler, performans, sınırlamalar ve açık konular

### 20.1 Testler (hepsi bu oturumda çalıştırıldı)

| Test | Ortam | Sonuç |
|---|---|---|
| Ham ↔ temiz sayılar, pilot kapsama, eşleme kapsamı (`unmappedCategories: []`) | dev, betik denetimleri | PASS |
| Koordinat ve poligon eşleme, sınır geometrisi (invalid/empty/SRID/duplicate = 0) | dev | PASS |
| Kanonik bütünlük (zincir 0, sarkan bağlantı 0, kanıtsız tekrar 0) | dev | PASS |
| Korunan 40 tablo, ham POI alanları, OSM sınırları değişmedi | dev, parmak izi | PASS |
| Geri alma (`--simulate-failure`, iki kez) | dev | PASS: sayılar önceki durumla aynı (199.357 / 71.668 / 69.382) |
| İdempotentlik (apply-2 ve apply-4) | dev | PASS: 0 ekleme, 0 güncelleme |
| Bayrakların sınır denetimi (OSM admin6) | dev | PASS (§12) |
| İndeks kullanımı (EXPLAIN) | dev | PASS |
| `prisma validate` | | PASS |
| `prisma migrate status` | dev ve `emlak_test` | PASS: 30 migration, güncel |
| API birim testleri (`npx jest`) | | PASS: 30 suite, 249 test |
| API E2E (`--runInBand`) | **`emlak_test`** | PASS: 18 suite, 211 test (neighborhood-intelligence, map-search, earthquake-analysis dahil) |
| API build / lint | | PASS / PASS |
| Web typecheck / lint / build | | PASS / PASS / PASS (yalnız mevcut chunk boyutu uyarısı) |
| FAZ 6 deprem regresyonu | localhost:3002 | PASS: `/hazards/properties/:id/earthquake-analysis` (+ map, status) 200, `fresh: true`; deprem sekmesi açılıyor (11,17/100) |
| FAZ 5 harita regresyonu | localhost:3002 | PASS: ilan Konum sekmesi, harita döşemeleri ve işaretçi yükleniyor |
| Docker | | api, web, postgres "healthy". API imajı yeniden oluşturulmadı: çalışma zamanı kodu değişmedi; yeni sütunlar NULL olabilir veya varsayılan değerlidir. |
| Admin arayüzünden neighborhood-intelligence uç noktaları | | **NOT VERIFIED**: gerçek admin oturumu gerekiyor. E2E bu uç noktaları test DB'de kapsıyor. |

### 20.2 Performans

| İş | Süre |
|---|---|
| Tam ön işleme (dry-run) | ~100–320 s (ilk uygulama 319 s; KBB aktarımı dahil sonraki çalıştırmalar ~100 s) |
| EDA (ızgara dahil) | 41 s |
| Erişim profili, bir nokta | 0,5–0,9 s |
| Pilot mahalle özellikleri (204 mahalle) | 1,2 s |

### 20.3 Sınırlamalar

- OSM durak verisi eksik. KBB durak dosyasında koordinat yok.
- Kaynaklar karışık: OSM ve KBB sınırlarının dikiş yerlerinde 4 örtüşme var (en fazla %5,6).
- KBB park verisi 2023-11, eczane verisi 2022-06 tarihli. `lastVerifiedAt` alanında kaynağın yayın tarihi tutulur.
- Pilot dışındaki Türkiye geneline yeni sınır veya POI eklenmedi.
- Kuş uçuşu mesafe kullanılıyor.

### 20.4 Açık konular

1. **ODbL türev veritabanı.** OSM ve KBB birleşik görünümü yayınlanırsa paylaşım koşulları değerlendirilmelidir.
2. Mahalle nüfusu için **TÜİK izni** gerekiyor.
3. 12 demo iğnesinin düzeltilmesi; kararı kullanıcı verecek.
4. Pilot dışındaki 106 `POINT_OUTSIDE_OWN_ADM2` vakası OSM admin6 ile denetlenmeli.
5. 1.397 BELİRSİZ ve 791 OLASI çift için admin inceleme akışı yok (`reviewedAt` alanı hazır).
6. Admin arayüzü doğrulaması için kullanıcının giriş yapması gerekiyor.

---

## Nihai durumlar

| Başlık | Durum |
|---|---|
| EXISTING DATA INVENTORY | PASS |
| DATA SOURCE VERIFICATION | PASS |
| DATA LICENSE VERIFICATION | PASS (KBB CC BY 4.0 ve OSM ODbL doğrulandı; TÜİK doğrulanamadığı için kullanılmadı) |
| KONYA PILOT DATASET | PASS |
| SEVEN CATEGORY DATA MAPPING | PARTIAL: 5 erişim kategorisi tam; demografi ve çevresel risk veri olmadığı için boş |
| NEIGHBORHOOD BOUNDARY QUALITY | PASS |
| MISSING NEIGHBORHOOD BOUNDARIES | PASS (55/55, belediye kaynağı) |
| PROPERTY AND PROJECT LOCATION MATCHING | PASS (24/24 açıklandı, sözleşme yazıldı; düzeltme uygulanmadı) |
| POI DATA CLEANING | PASS |
| POI DEDUPLICATION | PASS (KESİN birleştirildi; OLASI ve BELİRSİZ inceleme bekliyor) |
| DEMOGRAPHIC DATA | BLOCKED |
| ENVIRONMENTAL RISK DATA | BLOCKED (DATA_UNAVAILABLE) |
| SPATIAL QUERY INFRASTRUCTURE | PASS |
| FEATURE ENGINEERING READINESS | PASS (altyapı hazır; nihai özellikler Paket 2'de) |
| DATABASE INTEGRITY | PASS |
| EXISTING SPATIAL INFRASTRUCTURE PRESERVED | PASS |
| EARTHQUAKE ANALYSIS PRESERVED | PASS |
| REGRESSION TESTS | PASS (admin arayüzü NOT VERIFIED) |
| ACADEMIC DATA PREPROCESSING REPORT | PASS |
| **FAZ 7 PAKET 1** | **PASS, kısmi veri kısıtıyla (demografi ve çevre BLOCKED)** |
| **FAZ 7 PAKET 2** | **NOT STARTED** |

**Veri hazır mı?** Evet. Beş erişim kategorisi için Konya pilotu Paket 2'ye hazırdır.

**Eksik veri Paket 2'yi engelliyor mu?** Hayır. Demografi ve çevresel risk göstergeleri DATA_UNAVAILABLE olarak gösterilir. Erişim göstergeleri bu iki veriye bağlı değildir. Ulaşım göstergesi durak kapsamı uyarısıyla sunulmalıdır.

### Dosyalar (commit edilmedi)

- `apps/api/prisma/migrations/20261220120000_neighborhood_data_preprocessing/migration.sql`, `apps/api/prisma/schema.prisma`
- `apps/api/prisma/preprocess-neighborhood-data.mjs`, `neighborhood-eda.mjs`, `neighborhood-figures.mjs`
- `docs/figures/faz7-paket1/*.svg` (6 dosya)
- `yuvaveriler/metadata/faz7-paket1-sources.json`, `yuvaveriler/scripts/build_faz7_manifest.py`, `yuvaveriler/README.md`
- `yuvaveriler/reports/faz7-paket1/*.txt` (kalibrasyon ve admin6 çıktıları). Bu klasördeki JSON raporları Git dışıdır.
- Git dışında kalan ham veri: `yuvaveriler/raw/konya_acikveri/`, `yuvaveriler/raw/osm_overpass_konya/`

Yeniden üretim:

```
cd apps/api
node prisma/preprocess-neighborhood-data.mjs                                   # dry-run
node prisma/preprocess-neighborhood-data.mjs --apply --confirm-target=emlak
node prisma/neighborhood-eda.mjs --out=../../yuvaveriler/reports/faz7-paket1/eda-after.json --grid
node prisma/neighborhood-figures.mjs
```
