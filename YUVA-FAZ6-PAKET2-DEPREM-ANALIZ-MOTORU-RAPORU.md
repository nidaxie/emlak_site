# YUVA — FAZ 6 / Paket 2: Ortak Konumsal Analiz Altyapısı ve Deprem Analiz Motoru

Tarih: 18 Aralık 2026 · Branch: `feature/deprem-guvenli-muhit` @ `d877c0d` ·
Commit, push veya merge yapılmadı.

Bu belge, bitirme projesi raporunun **Yöntem**, **Uygulama** ve **Doğrulama**
bölümlerine kaynak olacak şekilde yazıldı. Buradaki her sayı bu çalışmada
gerçekten ölçüldü. Ölçülemeyen veya doğrulanamayan konular açıkça belirtildi.
Gizli değerler (parola, API anahtarı, bağlantı dizesi) bu belgede yer almaz.

**Kısa sonuç**

- **Otomatik analiz.** Her ilan ve konut projesi yayına girdiğinde, konumu
  onaylanmışsa, arka planda deprem analizi hesaplanır ve sürümlü olarak
  saklanır. Analiz yayını engellemez.
- **Göreli tehlike puanı.** Puan yalnız AFAD TDTH-2018 DD-2 PGA (475 yıl,
  referans kaya Vs30 = 760 m/s) değerinden üretilir. Yöntem, Türkiye kara
  alanının eşit alanlı 2 km'lik ızgarasına (195.039 örnek) göre yüzdelik
  sıradır. İlanlar referansı etkilemez.
- **Destekleyici analizler.** En yakın 3 farklı fay (MTA), 16 TDTH parametresi
  ve 10/25/50 km tarihsel deprem istatistikleri (tekil olaylar, 1990–2026)
  puana katılmaz; yalnız bilgi olarak sunulur.
- **Güvenlik açığı kapatıldı.** `GET /hazards/properties/:id` artık taslak,
  pasif, silinmiş, moderasyonla engellenmiş veya sahibi askıda olan ilanlar
  için 404 döndürüyor. Aynı kural yeni uç noktalara ve projelere uygulandı.
- **Bulunan iki hata düzeltildi.** İkisi doğrulama sırasında bulundu.
  - MTA verisindeki `'<Null>'` metni gerçek değer sanılıyordu.
  - 64 adaylı en yakın fay araması, çok segmentli zonlarda 3 farklı fay
    bulamıyordu.

  Düzeltmeden sonra 207 noktada kaba kuvvet sonucuyla birebir aynı.
- **Testler.**
  - Birim: 29 paket, 246 test, hepsi geçti.
  - Yeni E2E paketi: 17 test, hepsi geçti.
  - Tam E2E paketi: 18 paket, 209 test, hepsi geçti.
  - API lint, web typecheck/lint/build, `prisma validate` ve `migrate status`
    temiz.
- **Docker.** `localhost:3002` yeni sürümle çalışıyor.
- **Geliştirme verisi korundu.** İlan, proje, kullanıcı, mahalle ve deprem
  tabloları bayt düzeyinde aynı. Yalnız yeni tablolar ve migration kaydı
  eklendi.
- **Lisans.** AFAD ve MTA verilerinin yayın izni alınmadı. Her şey yerel
  geliştirme kapsamında; production'a açılmadı.

---

## 0. Başlangıç durumu ve kayıtlar

| Kontrol | Değer |
|---|---|
| Branch / HEAD | `feature/deprem-guvenli-muhit` / `d877c0d` |
| Boş disk (başlangıç → yedekten sonra → kapanış) | 4.701.794.304 B → 4.572.409.856 B → 4.551.798.784 B |
| Migration öncesi yedek | `docker-data/backups/emlak-pre-faz6-paket2-20261218-162241.dump` (145.569.499 B, PGDMP, 47 TABLE DATA, `pg_restore --list` ile doğrulandı) |
| Kaynak deprem kaydı / tekil olay | 405.704 / 401.133 |
| AFAD–USGS eşleşmesi (CERTAIN + PROBABLE) | 4.164 + 393 = 4.557 (ayrıca 21 AMBIGUOUS) |
| Fay segmenti | 12.965 |
| TDTH düğümü / parametre grubu | 14.036 / 16 (PGA, PGV, Ss, S1 × DD-1..DD-4) |
| Referans zemin | Vs30 = 760 m/s (Paket 1'de AFAD dokümanından doğrulandı) |
| Dev ilan / proje | 19 ilan (18 CONFIRMED, 18 aktif) / 6 proje (6 onaylı) |
| Dev kullanıcılar | ADMIN 1, USER 9, AGENT 3, CONTRACTOR 3, CONSTRUCTION_COMPANY 3 |
| Mahalle sınırı / mahalle analizi | 12.091 / 0 |

**Paket 1 kapanışında görülen "katalog ve GeoJSON" değişiklikleri incelendi.**

- Değişen dosyalar `apps/api/dist/modules/address/address-catalog.*`. Bunlar
  derleme çıktısı (`nest build`) ve `.gitignore:13` (`dist/`) ile zaten Git
  dışında.
- Çalışma ağacında değişmiş GeoJSON dosyası yok.
- Çalışma ağacındaki diğer değişiklikler (`.env.example`, `.gitignore`,
  `local-admin.service.spec.ts`, silinmiş `.env` yedekleri ve
  `yuvaveriler/.venv`) bu pakete ait değil ve geri alınmadı.
- `yuvaveriler/.gitignore` dosyasına `/reports/**/*.json` eklendi. Böylece
  büyük ve türetilmiş JSON raporlar Git'e girmez.

---

## 1. Ortak mimari

Hedef: deprem analizini yapan altyapının FAZ 7 (Güvenli Muhit) tarafından da
kullanılabilmesi. Mikroservis, yeni bağımlılık veya kuyruk sistemi eklenmedi.
Hepsi mevcut NestJS + PostGIS üzerinde.

```
properties / projects servisleri ── (yayın, ACTIVE, konum onayı) ──► LocationAnalysisEvents
                                                                         │ (setImmediate, süreç içi)
                                                                         ▼
HazardsController ─► EarthquakeAnalysisService ─► LocationAnalysisService (durum, kilit, kayıt)
                       │        │                        │
                       │        └► HazardDataVersionService (veri sürümü, 60 sn önbellek)
                       ▼
          LocationSubjectService (görünürlük + onaylı konum)   SpatialQueryService (koordinat, mesafe, mahalle)
                       │                                          │
                       └──────────────► PostgreSQL 16 + PostGIS 3.5 ◄┘
```

| Bileşen | Dosya | Sorumluluk | Deprem dışı yeniden kullanım |
|---|---|---|---|
| `SpatialModule` (Global) | `src/modules/spatial/spatial.module.ts` | Aşağıdaki 4 servisi dışa açar | Evet |
| `LocationSubjectService` | `spatial/location-subject.service.ts` | İlan/projeyi yükler. Merkezî görünürlük kuralları (`visibilityReasonsFor`, `projectVisibilityReasons`) ve onaylı konum (`isLocationConfirmed`) uygulanır. Sahip listesi tutulur. Konum parmak izi hesaplanır. `loadForViewer` görünmeyen konu için 404 verir | Evet: konu tipi analizden bağımsız |
| `SpatialQueryService` | `spatial/spatial-query.service.ts` | Koordinat aralığı ve sırası, SRID 4326, Türkiye sınırı (`checkTurkeyBoundary`), jeodezik mesafe, mahalle poligonu eşleşmesi | Evet |
| `LocationAnalysisService` | `spatial/location-analysis.service.ts` | `location_analyses` yaşam döngüsü: durum, tazelik, tek uçuş (single-flight), advisory lock, kalıcılık, deneme sayısı, bayatlama | Evet: `analysisType` enum'u genişletilebilir |
| `LocationAnalysisEvents` | `spatial/location-analysis.events.ts` | Yayın/konum olaylarını analiz motorlarına iletir | Evet |
| `EarthquakeAnalysisService` | `hazards/earthquake-analysis.service.ts` | Deprem hesaplaması, sunum, harita, toplu işlem | Hayır (deprem özel) |
| `HazardDataVersionService` | `hazards/hazard-data-version.service.ts` | Kaynak sürümlerinden `dataVersion` üretir | Kısmen |
| Saf puan fonksiyonları | `hazards/earthquake-score.ts` | Yüzdelik sıra, yuvarlama, sınıf | Yöntem olarak |

**Neyi yeniden yazmadık.**

- Mevcut Hazards modülü korundu: AFAD/USGS senkronizasyonu, eski
  `GET /hazards/properties/:id` cevabı (bantlar, yıllık istatistik, DBSCAN).
- Yalnız görünürlük kontrolü ve `JSON.parse` tip düzeltmesi eklendi.
- `property_hazard_assessments` tablosu kullanılmadı ve silinmedi. Yeni analiz
  `location_analyses` tablosunda tutuluyor, çünkü bu tablo hem ilan hem projeyi
  ve durumları destekliyor.

**Bilinçli olarak eklenmeyenler:**

- Kuyruk sistemi: Redis/BullMQ yerine süreç içi olay ve okuma anında hesaplama
  kullanıldı (§15).
- Genel amaçlı "analiz eklentisi" soyutlaması.
- ML ve Güvenli Muhit algoritması.

## 2. Veri setleri

| Veri | Kaynak / sürüm | DB nesnesi | Kullanım |
|---|---|---|---|
| TDTH-2018 parametreleri | AFAD, `parametre.xlsx` (son değişiklik 2018-01-04), sağlama toplamı kayıtlı (`AFAD_TDTH_2018`) | `hazard_location_values` (224.576 satır = 14.036 düğüm × 16) | PGA puanı + 16 parametre |
| Diri Fay Haritası | MTA 2026 (`MTA_TDFH_2026`) | `fault_segments` (12.965 segment, 486 fay kimliği) | En yakın faylar, harita |
| Deprem kataloğu | AFAD olay API'si + USGS (Paket 1'de tekilleştirildi) | `earthquake_events` (405.704 kayıt, 401.133 kanonik), `earthquake_event_matches` | Tarihsel istatistik |
| Türkiye ADM0 sınırı | geoBoundaries gbOpen TUR 2026-11-02 (CC BY-SA 2.0) | `hazard_country_boundaries` / geo setup | Referans örnekleme alanı |
| Mahalle poligonları | Elif veri seti (FAZ 5/Paket 1 öncesi aktarım) | `neighborhood_boundaries` (12.091) | Geometrik mahalle eşleşmesi |
| Referans dağılımı (yeni, türetilmiş) | Bu paket, `build-hazard-reference.mjs` | `hazard_reference_distributions` (1), `hazard_reference_samples` (195.039, 32 MB) | Yüzdelik sıra |

Ham dosyalar değiştirilmedi. Yeni büyük dosya Git'e eklenmedi. Türetilmiş JSON
raporlar `yuvaveriler/reports/faz6-paket2/` altında, Git dışında.

## 3. Algoritma seçimi

**Problem.** Bir koordinatın deprem tehlikesini, son kullanıcının
anlayabileceği ve bilimsel olarak savunulabilir tek bir göreli ölçüyle
özetlemek.

**Seçilen yöntem.** AFAD TDTH-2018 DD-2 PGA değerinin, Türkiye kara alanındaki
eşit alanlı dağılıma göre yüzdelik sırası.

**Gerekçe.**

1. PGA, Türkiye Bina Deprem Yönetmeliği'nin (TBDY-2018) dayandığı resmî
   olasılıksal tehlike modelinin çıktısıdır. Faylar, geçmiş depremler, kaynak
   modelleri ve yer hareketi denklemleri bu modelin içinde zaten birleşiktir.
   Aynı bilgileri bir daha toplamak çift sayım olur.
2. Yüzdelik sıra, birimi (g) bilmeyen kullanıcı için anlamlıdır. Örneğin
   "Türkiye kara alanının %82,55'inde PGA bu noktadan düşük" gibi bir cümle
   kurulabilir.
3. Yöntem parametresizdir. Ağırlık, eşik veya eğitim verisi gerektirmez.
   Sonuç birebir yeniden üretilebilir (aynı referans ve aynı PGA, aynı puan).
4. Yöntem monotondur: PGA artarsa puan azalmaz. Bu, birim testle
   doğrulandı (§19).

**DD-2 neden.**

- DD-2 (50 yılda %10 aşılma, 475 yıl) TBDY-2018'de standart tasarım deprem
  düzeyidir ve en çok kullanılan karşılaştırma düzeyidir.
- DD-1, DD-3 ve DD-4 değerleri ayrıca gösterilir ama puanlanmaz.

## 4. Neden ağırlıklı puanlama değil

Fay uzaklığı, geçmiş deprem sayısı ve PGA'yı ağırlıklarla toplayan bir puan
düşünüldü ve reddedildi.

- **Çift sayım.** PGA zaten fay kaynaklarını ve sismisiteyi içerir.
  Bunları ayrıca eklemek, aynı etkiyi iki kez sayar.
- **Keyfî ağırlıklar.** Ağırlıkları kalibre edecek bir hedef değişken (ör.
  gözlenmiş hasar) bu projede yok. Seçilecek her ağırlık savunulamaz.
- **Katalog yanlılığı.** Deprem sayıları algılama kapasitesine bağlıdır.
  Örneğin istasyon yoğunluğu, 2015 sonrası M~1,3'e inen tamlık (Paket 1 §6).
  Sayılar tehlikeyi değil, gözlem yoğunluğunu da ölçer.
- **Fay mesafesi tek başına yanıltıcıdır.** Fayın türü, kayma hızı ve
  karakteristik büyüklüğü bilinmeden mesafeden kategori üretilemez. MTA
  `AKTIVITE` ve `FAY_TIPI` kodlarının lejantı da elimizde yok.

Bu yüzden fay ve tarihsel analizler **yalnız destekleyici bilgi** olarak
sunulur, puana katılmaz.

## 5. Neden makine öğrenmesi değil

- **Etiket yok.** "Gerçek tehlike" için gözlenmiş bir hedef değişken yok.
  Denetimli öğrenme mümkün değil. Denetimsiz bir kümeleme (ör. K-Means) ise
  resmî modelin yerine keyfî sınırlar koyar.
- **Resmî model zaten var.** TDTH, uzmanların fiziksel modellerle ürettiği
  olasılıksal tehlike çıktısıdır. Üstüne ML koymak açıklanabilirliği azaltır,
  doğruluğu artırmaz.
- **Açıklanabilirlik.** Kullanıcıya "puanınız neden 82,55?" sorusunun cevabı tek
  cümledir: PGA 0,403 g; Türkiye kara alanının %82,55'i daha düşük PGA'ya
  sahip.
- K-Means ve ML görevin kapsam dışı listesindedir (§15).

## 6. Yüzdelik formülü

$$S(x) = 100 \cdot \frac{\left|\{\, i : p_i < x \,\}\right|}{N}$$

Burada:

- **x:** analiz noktasının DD-2 PGA değeri (g), 6 ondalığa yuvarlanmış.
- **p_i:** referans örnekleri, `numeric(12,6)` olarak saklanır.
- **N = 195.039.**

| Konu | Kural | Gerekçe |
|---|---|---|
| Eşitlik (ties) | Kesin küçük (`<`) sayılır, eşitler sayılmaz. Eşit sayısı ayrıca `rank.equal` alanında döner | Puanı "bu noktadan **daha düşük** tehlikeli alan oranı" olarak tanımlar. Eşitlerin yarısını saymak gibi bir ortalama-sıra yorumu gerektirmez. Referansta 157.391 farklı değer var; eşitlik nadir (örnekler 0–1 eşit) |
| Yuvarlama | PGA 6 ondalık; puan 2 ondalık (`round2`); sınıf, yuvarlanmış puandan | DB fonksiyonu ile TS fonksiyonu aynı sonucu verir (birim test) |
| Sınırlar | x ≤ min → 0; x > max → 100. Sınıflar yarı açık [a, b). Yalnız 100 değeri VERY_HIGH'a dahil | 0–100 kapalı aralık |
| Eksik değer | PGA yoksa veya etkin referans yoksa puan **üretilmez**. Durum PARTIAL olur, `scoreReason` PGA_NOT_AVAILABLE veya REFERENCE_NOT_AVAILABLE | Veri yokluğu düşük puan sayılmaz |
| Bağımsızlık | Referans sabittir. İlan eklemek, silmek ya da değiştirmek başka bir puanı değiştirmez | E2E testi: "a new listing does not change the score of an existing one" |

**Uygulama.**

- SQL: `hazard_percentile_rank(p_value, p_distribution_id)` fonksiyonu
  (below, equal, total) döndürür ve `(distributionId, value)` B-tree indeksini
  kullanır.
- TS: `percentileScore`, `classifyScore`, `relativeHazardScore`
  (`earthquake-score.ts`).
- Eşik tersten de raporlanır. Örneğin 80 puana ulaşmak için gereken en küçük
  PGA 0,388246 g.

## 7. Türkiye referans dağılımı

**Problem.** Yüzdeliği hangi "Türkiye"ye göre hesaplıyoruz? TDTH düğümleri
0,1°'lik bir enlem-boylam ızgarasıdır. Bu düğümlerin her biri eşit alanı temsil
etmez: kuzeyde bir hücre daha küçüktür. Ayrıca düğümlerin bir kısmı denizde veya
sınır dışındadır.

**Yöntem: eşit alanlı ızgara örneklemi.**

1. Türkiye ADM0 poligonu (geoBoundaries, 813 parça, geçerli geometri) Lambert
   eşit alanlı azimutal projeksiyona (LAEA, `lat_0=39 lon_0=35`, WGS84)
   dönüştürülür.
2. Bu düzlemde 2.000 m aralıklı kare ızgara kurulur. Merkezi poligonun içine
   düşen her hücre bir örnektir. 195.039 hücre × 4 km² = 780.156 km²;
   poligonun gerçek alanı 780.053 km² (fark %0,013).
3. Her hücre merkezi WGS84'e geri dönüştürülür. TDTH DD-2 PGA bu noktada
   çift doğrusal enterpolasyonla hesaplanır (`hazard_tdth_value`, ilan
   analiziyle **aynı** fonksiyon) ve 6 ondalığa yuvarlanır.
4. Değeri NULL çıkan hücreler hariç tutulur ve sayılır. Sonuç: 0 hücre. TDTH
   ızgarası kara alanının tamamını kapsıyor.
5. Örnekler sha256 ile mühürlenir. Kod, yöntemi tanımlar:
   `TR-ADM0-LAEA-2KM-TDTH2018-DD2-PGA-v1`. Aynı kodla tekrar çalıştırma yeni
   kayıt üretmez (idempotent).

**Neden eşit alan.** Yüzdeliğin anlamı "Türkiye **kara alanının** yüzde
kaçı" olmalı. Eşit alanlı ızgarada her örnek aynı alanı temsil eder, bu yüzden
ağırlıksız sayım doğrudan alan oranı verir.

**Ölçülen referans (dev, etkin):**

| Özellik | Değer |
|---|---|
| Örnek sayısı | 195.039 (NULL: 0) |
| PGA min / ortalama / max (g) | 0,069872 / 0,283342 / 0,806817 |
| p20 / p40 / p50 / p60 / p80 (g) | 0,163003 / 0,224107 / 0,261427 / 0,297030 / 0,388243 |
| Farklı değer sayısı | 157.391 |
| Sağlama toplamı (sha256) | `910eda84116209357a03dba2578a55c296660892ab3266c93c29e332ab0d7c8e` |
| Üretim süresi | 258 sn (dry-run ve apply ayrı ayrı) |
| İkinci çalıştırma | `inserted: false`, aynı sağlama toplamı (idempotent) |
| Depolama | 32 MB (tablo + indeks) |

**Deniz, eksik ve kapsam dışı noktalar.**

- Hücre merkezi poligon dışındaysa (deniz, komşu ülke) örnek alınmaz.
- Ada parçaları poligonun içinde olduğundan dahildir.
- Analizde Türkiye sınırı dışındaki koordinat `OUTSIDE_TURKEY` olarak
  reddedilir; analiz yapılmaz.
- TDTH değeri olmayan kara noktası olmadığı ölçüldü (0/195.039). Kod yine de
  bu durumda puan üretmez (E2E testi "no PGA").

## 8. Referans nokta seçimi ve çözünürlük

**Deney.** 10, 5, 2 ve 1 km'lik ızgaralar ve üç düğüm tabanlı yöntem
karşılaştırıldı:

- **node_all:** 14.036 düğümün tümü, eşit ağırlık.
- **node_inside:** yalnız ADM0 içindeki 8.115 düğüm.
- **node_area:** düğüm hücresinin kara alanıyla ağırlıklı.

Ölçüt, 153 PGA değerinde (0,07–0,83 g) hesaplanan yüzdeliklerin 1 km
ızgarasından farkıdır. 1 km ızgarası en ince ızgara olduğu için gerçeğe en yakın
kabul edildi.

| Yöntem | Örnek | En büyük fark (puan) | Ortalama fark (puan) | KS mesafesi (puan) |
|---|---|---|---|---|
| 2 km ızgara | 195.039 | **0,029** | 0,006 | 0,037 |
| 5 km ızgara | 31.172 | 0,124 | 0,023 | 0,150 |
| 10 km ızgara | 7.815 | 0,159 | 0,053 | 0,294 |
| Tüm düğümler | 14.036 | 2,075 | 0,918 | – |
| İçerideki düğümler | 8.115 | 0,696 | 0,219 | – |
| Alan ağırlıklı düğümler | 14.036 | 0,744 | 0,229 | – |

**Karar: 2 km.**

- 2 km'nin 1 km'den en büyük farkı 0,029 puan. Bu, puanın 0,01'lik gösterim
  hassasiyetinin üç katından az ve sınıf eşiklerini (20'nin katları)
  etkilemeyecek kadar küçük.
- 1 km ızgarası 4 kat depolama (780.067 satır) ve yaklaşık 4 kat üretim süresi
  (9,5 dk) gerektiriyor.
- "Her TDTH düğümü eşit alan" varsayımı (tüm düğümler) 2 puana kadar hata
  üretiyor. Bu, görevin "her TDTH noktasını eşit alan kabul etme" uyarısının
  ölçülmüş karşılığıdır.

**Ölçüm hatası ve düzeltmesi.**

- Deneyin ilk sürümünde (`ref3.sql`) bir SQL alt sorgusundaki `x`, ızgara
  tablosunun LAEA `x` sütununa bağlanmıştı. Izgara yüzdelikleri bu yüzden sabit
  49,53 çıktı.
- Sonuçlar geçersiz sayıldı ve kullanılmadı. Değişken adı değiştirilerek deney
  `ref4.sql` olarak yeniden çalıştırıldı.
- Yukarıdaki tablo düzeltilmiş çalıştırmadandır. Ham çıktı:
  `scratchpad/ref-convergence-final.txt`.

## 9. PGA konumsal sorgusu

`hazard_tdth_value(lon, lat, param, rp, source)` (Paket 1) kullanıldı.

- **Yöntem.** Düğümler 0,1° aralıklıdır ve x.x5 konumlarındadır. Nokta, içinde
  bulunduğu hücrenin 4 köşesinden çift doğrusal enterpolasyonla hesaplanır.
  Köşelerden biri eksikse NULL döner; eksik veri uydurulmaz.
- **Doğrulama (Paket 1, bu pakette yeniden çalıştırıldı).**
  - AFAD resmî servisinin 368 noktalık cevabıyla karşılaştırıldı; sonuçlar
    Paket 1 ile birebir aynı.
  - Ortalama göreli hata %0,62, medyan %0,32, p95 %2,31, en büyük %3,50.
  - Noktaların %77,4'ü %1, %98,6'sı %3 içinde.
- **Düğüm tutarlılığı (EXPLAIN §7).** 2.000 düğümde fonksiyon, saklanan değeri
  birebir verdi (0 fark).
  - 512 düğümde NULL döndü. Bunlar ızgaranın dış kenarındaki düğümler: komşu
    köşeleri olmadığı için NULL dönmeleri tasarım gereği.
  - Kara içindeki referans örneklerinde NULL yok.

## 10. Göreli sınıflar

| Puan aralığı | Kod | Etiket | Eşdeğer DD-2 PGA (g, en küçük) |
|---|---|---|---|
| 0 – <20 | VERY_LOW | Çok düşük | – |
| 20 – <40 | LOW | Düşük | 0,163006 |
| 40 – <60 | MODERATE | Orta | 0,224108 |
| 60 – <80 | HIGH | Yüksek | 0,297032 |
| 80 – 100 | VERY_HIGH | Çok yüksek | 0,388246 |

- Her sınıf Türkiye kara alanının yaklaşık %20'sine karşılık gelir.
- **Bu sınıflar AFAD'ın resmî sınıflandırması değildir.** YUVA'nın göreli
  kategorileridir. API cevabında `officialClassification: false` ve bir
  `classificationNote` alanı her zaman döner. `/hazards/sources` uç noktası da
  bunu belirtir.
- Kaldırılmış eski "deprem bölgesi" (1996 haritası) sınıflarıyla
  karşılaştırılamaz.

## 11. PostGIS mesafe yöntemleri

| Amaç | Yöntem | Neden |
|---|---|---|
| Kesin mesafe | `ST_Distance(geography, geography)`, WGS84 elipsoidi | Düzlemsel derece mesafesi boylamda enlemle değişen hata üretir |
| Yarıçap filtresi | `ST_DWithin(geography, geography, m)` + kısmi GiST (`earthquake_events_canonical_location_gist`) | İndeksli ve kesin |
| Aday daraltma | geometry GiST `<->` (KNN) ve `&&` (kutu) | geography KNN, GiST'i kullanamaz: eski sorgu her seferinde 12.965 segmenti tarıyordu (~210 ms) |
| Poligon üyeliği | `ST_Covers(geometry, point)` + GiST | Sınırdaki nokta dahil |
| Alan | LAEA'da `ST_Area` ve geodezik `ST_Area(geography)` (ikisi de 780.053 km²) | Eşit alan kontrolü |

Koordinat doğrulaması (`SpatialQueryService.validateCoordinate`):

- Sayı ve aralık kontrolü: enlem −90..90, boylam −180..180.
- Enlem-boylam ters girilmiş mi kontrolü (E2E testi).
- Türkiye sınırı içinde mi kontrolü.
- SRID her zaman 4326.

## 12. En yakın fay algoritması

**Problem.**

- MTA verisinde bir fay birçok segment geometrisinden oluşur: 12.965 segment,
  486 fay kimliği.
- "En yakın 3 fay" sorusunda aynı fayın 3 segmenti 3 ayrı fay sayılmamalı.
- Mesafe de jeodezik olarak kesin olmalı.

**Fay kimliği.**

- Kimlik: `COALESCE(FAY_NO, 'AD:' || FAY_ADI)`. Boş metin ve `'<Null>'` metni
  "numara yok" sayılır.
- Veri kontrolü sonuçları:
  - 825 segmentte numara yok: 718 boş, 107 `'<Null>'`.
  - Numarası olmayan 113 adın hiçbiri numaralı bir segmentte geçmiyor (karışık
    ad: 0). Ad ile gruplama güvenli.
  - 373 farklı FAY_NO var. Bunlardan yalnız 1'inde (246) iki yazım varyantı
    bulunuyor (YEŞİLHİRSAR/YEŞİLHİSAR); numara aynı olduğu için tek fay
    sayılır.
- Başka alanlardaki boş değerler: `SEGMENT_ADI`'nde 3.778 `'<Null>'`,
  `KAYNAKCA`'da 997. Bunlar API'de `null` döner.

**Yöntem (iki aşama, kesin):**

1. **Aday.** geometry GiST KNN ile en yakın K segment alınır (K = 64). Bu
   adaylardan N'inci (N = 3) farklı fayın jeodezik mesafesi D bulunur. D,
   gerçek N'inci mesafenin bir üst sınırıdır.
2. **Kesin.** D'yi kesin kapsayan derece kutusu kurulur:
   - Δφ = D / 110,5 km
   - Δλ = D / (111,3 · cos(|φ| + Δφ)) km

   Kutu, enlem arttıkça boylam derecesinin küçülmesini telafi eder;
   üstüne +0,001° pay eklenir. Kutudaki tüm segmentler GiST `&&` ile alınır
   ve jeodezik mesafeleri hesaplanır. Fay başına en küçük mesafe alınır ve
   ≤ D olanlardan ilk N tanesi döner.
3. **Kademeli büyütme.** 64 aday N farklı faya yetmezse K sırayla 512, 4.096
   ve 100.000 yapılır. Son adım tüm segmentleri kapsar.

Bu adım doğrulama sırasında bulunan bir hatanın düzeltmesidir:

- Erzincan ve Kahramanmaraş'ta, Kuzey ve Doğu Anadolu fay zonlarının
  yüzlerce segmenti 64 adayın tamamını dolduruyordu. Sonuç 3 değil 2 fay
  çıkıyordu.
- Düzeltmeden sonra iki noktada da 3 fay dönüyor: Erzincan'da Güzyurdu Fayı
  15,1 km, Kahramanmaraş'ta Engizek Fay Zonu 24,8 km.

**Doğruluk testi (kaba kuvvet).**

- Servis sonucu, tüm 12.965 segment üzerinde jeodezik mesafe hesaplayan bir
  sorguyla karşılaştırıldı.
- 207 noktada test edildi:
  - Referans dağılımından düzenli seçilen 199 nokta (her 977. örnek; ülke
    geneline yayılı).
  - 8 özel nokta: İstanbul, Erzincan, Kahramanmaraş, Hatay, Edirne, Iğdır,
    Fethiye, Sinop.
- Sonuç: **207/207 birebir aynı** (fay kimliği ve 3 ondalık km).
- Servis süresi medyan 110 ms, p95 218 ms. Kaba kuvvet medyan 228 ms.

Rapor: `yuvaveriler/reports/faz6-paket2/nearest-fault-bruteforce.json`.

**Sunulan bilgi.**

- Her fay için: ad, FAY_NO, en yakın segment (ad, no, kaynak id), km, en yakın
  noktanın koordinatı, segment sayısı.
- Ham kodlar (`AKTIVITE`, `FAY_TIPI`, `KAYMA_TURU`) ve son deprem bilgisi
  (varsa).
- **Mesafeden güvenlik kategorisi üretilmez.** Kodların lejantı bilinmediği
  için yorumlanmaz.

**Harita.**

- Yalnız en yakın 3 fayın, noktaya 50 km içindeki segmentleri döner.
- Geometriler `ST_SimplifyPreserveTopology` (0,0002°) ile sadeleştirilir.
- Karatay örneğinde cevap 24,6 KB.

**Performans notu.**

- `segmentCount` alt sorgusu fay kimliğini 12.965 satırda hesaplıyor;
  servisteki ~100 ms'nin büyük kısmı bu.
- Analiz kaydedildikten sonra okunduğu için kullanıcı bu süreyi yalnız ilk
  hesaplamada görür.
- İleride fay kimliği saklanan bir sütuna (ör. üretilmiş sütun + indeks)
  alınabilir. Bu pakette veri tablosu değiştirilmedi.

## 13. Yarıçap sorguları

- **Yarıçaplar birikimlidir.** 10 km ⊂ 25 km ⊂ 50 km; cevapta
  `radiiCumulative: true` döner.
- **Tek sorgu.** 50 km içindeki kanonik olaylar bir kez alınır
  (`MATERIALIZED` CTE, kısmi GiST + `ST_DWithin` geography). 10 ve 25 km
  filtreleri bu küme üzerinde yapılır.
- **Ölçülen süreler (EXPLAIN ANALYZE):**

  | Nokta | Olay (50 km) | Süre |
  |---|---|---|
  | Konya | 1.676 | 6 ms |
  | Ankara | 7.337 | 53 ms |
  | İzmir-Urla (yoğun bölge) | 23.975 | 232 ms |

## 14. Zamansal ve istatistiksel analizler

| Çıktı | Tanım |
|---|---|
| Toplam / karşılaştırılabilir sayı | Tüm kanonik olaylar / M ≥ 3,0 olanlar, her yarıçap için |
| Zaman pencereleri | Son 1, 5, 10, 30 yıl. Bitiş tarihi bugün değil, **kataloğun son olayı** (2026-11-28T20:31:18Z). Böylece güncellenmemiş katalog "son 1 yılda deprem yok" gibi yanlış bir izlenim vermez |
| Yıllık dağılım | 1990–2026, yarıçap başına |
| En büyük deprem | Büyüklük, tür, tarih, derinlik, uzaklık, kaynak |
| En yakın olay | km |
| Büyüklük dağılımı | 0,5'lik kutular |
| Derinlik dağılımı | Sabit kutular |
| Büyüklük türü | ML, MD, MW, MB…; yarıçap başına |
| Kaynak kapsamı | Yalnız AFAD / yalnız USGS / ikisi (CERTAIN veya PROBABLE eşleşme) |
| Belirsizlik | PROBABLE ile birleşmiş olay sayısı, CROSS_SOURCE_AMBIGUOUS ve POSSIBLE_INTERNAL_DUPLICATE bayraklı olay sayısı |
| Katalog bilgisi | İlk/son olay, kanonik sayı, son ön işleme zamanı |

**Tekil sayım.** Yalnız `isCanonical` kayıtlar sayılır. Paket 1'deki AFAD–USGS
eşleşmesinin ikinci kaydı sayılmaz. E2E fikstüründe yinelenen bir olay (e7)
tek sayılıyor.

**Neden M ≥ 3,0 karşılaştırma eşiği.**

- Paket 1'deki 5 yıllık dönem histogramlarının tepe büyüklüğü (mod)
  1990–2014'te 2,6–2,8 iken 2015'te 1,3'e, 2020–2025'te 2,0'a iniyor.
- Ağ yoğunlaştıkça küçük depremler daha çok kaydediliyor. Bu durumda toplam
  sayıların yıllar arası karşılaştırılması yanıltır.
- M ≥ 3,0 eşiği, tüm dönemlerde modun üstünde kalan bir **sezgisel**
  eşiktir. Biçimsel bir tamlık büyüklüğü (Mc) kestirimi yapılmadı; literatür
  değeri iddia edilmez.
- Toplam sayılar da gösterilir, ama cevapta karşılaştırma için M ≥ 3,0
  kullanılması gerektiği belirtilir.

**PROBABLE/AMBIGUOUS etkisi.**

- 393 PROBABLE eşleşme tekil sayımda birleşmiş sayılır. 21 AMBIGUOUS eşleşme
  birleştirilmez; iki kayıt da kalır, yani en kötü durumda 21 olay çift
  sayılabilir.
- Bu etkinin her yarıçaptaki büyüklüğü `uncertainty` alanında raporlanır.
  Dev örneklerinin hepsinde 10 km için 0.
- 401.133 olay içinde bu belirsizlik %0,01'in altında.

**Tahmin yapılmaz.** Geçmiş deprem sayıları bir olasılık veya beklenti olarak
sunulmaz.

## 15. Yaşam döngüsü

| Olay | Davranış |
|---|---|
| İlan yayını (`publishOwned`), ACTIVE'e geçiş (3 servis yolu), konum onayı | `LocationAnalysisEvents.request` → `setImmediate`; HTTP cevabı beklemez. **Yayını engellemez** |
| Proje yayını, ACTIVE'e geçiş, konum güncellemesi | Aynı |
| Konum değişikliği (lat, lon, locationStatus, adres parmak izleri) | DB tetikleyicisi analizi `STALE` (`LOCATION_CHANGED`) yapar; uygulama yolundan bağımsız, toplu SQL güncellemelerinde de çalışır. Sonraki olay veya okuma yeniden hesaplar |
| Veri sürümü değişimi | `dataVersion` (kaynak sürümleri, etkin referans, katalog sayısı/son olay, fay sayısı/güncelleme zamanı) değişirse kayıt bayat sayılır ve okumada yeniden hesaplanır |
| Algoritma sürümü değişimi | `algorithmVersion` farklıysa bayat. **Gerçek veriyle sınandı:** fay düzeltmesinden sonra sürüm `yuva-eq-2.0.0` → `2.0.1` yapıldı. Toplu dry-run 24 kaydın 0'ını taze buldu; apply hepsini yeniden hesapladı |
| Ayrıntı görüntüleme | Taze kayıt varsa doğrudan döner. Yoksa (olay kaçtıysa, bayatsa) **okuma anında** hesaplanır. Böylece süreç içi olay kaybolsa da sonuç tutarlı kalır |
| Onaysız koordinat | Analiz yapılmaz. `NO_DATA` + `LOCATION_NOT_CONFIRMED` döner |
| Hata | `FAILED`; hata mesajı ve deneme sayısı yalnız sahip ve ADMIN'e gösterilir. Sonraki istek yeniden dener |
| Eşzamanlılık | Süreç içi single-flight haritası. Ayrıca `pg_advisory_xact_lock(hashtextextended(key))` ile süreçler arası kilit ve kilit sonrası tazelik kontrolü. E2E: 5 eşzamanlı istekte tek hesaplama (`attempts = 1`) |
| Kapanış | `beforeApplicationShutdown` arka plan işlerini bekler |

**Durumlar ve Türkçe karşılıkları:**

| Kod | Türkçe |
|---|---|
| PENDING | Bekliyor |
| RUNNING | Hesaplanıyor |
| COMPLETED | Tamamlandı |
| PARTIAL | Kısmi veri |
| STALE | Güncelliğini kaybetmiş |
| FAILED | Başarısız |
| NO_DATA | Veri mevcut değil |

**Toplu işlem (backfill).** `scripts/backfill-earthquake-analyses.cjs`; ayrıca
admin API'si (`POST .../recompute`).

- Varsayılan dry-run. Seçenekler: `--apply`, `--force`, `--kind`, `--limit`.
- Yalnız yerel veriyle çalışır; dış servis çağrısı yok.
- Dev ölçümleri:

| Çalıştırma | İncelenen | Uygun | Kamuya kapalı (atlandı) | Hesaplanan | Taze (atlandı) | Hata | Süre |
|---|---|---|---|---|---|---|---|
| İlk apply (2.0.0) | 25 | 24 | 1 | 24 | 0 | 0 | 7,8 sn |
| Tekrar (idempotent) | 25 | 24 | 1 | 0 | 24 | 0 | 0,38 sn |
| Sürüm 2.0.1 sonrası | 25 | 24 | 1 | 24 | 0 | 0 | 5,8 sn |

**Bilinen sınırlılık.** Olay iletimi süreç içidir (kalıcı kuyruk yok). API süreci
hesaplama sırasında kapanırsa kayıt `RUNNING` veya eksik kalabilir. İlk okuma ya
da toplu işlem bunu tamamlar. Bitirme projesinin tek API süreci için yeterli;
çok süreçli production için kalıcı kuyruk önerilir.

## 16. Veritabanı entegrasyonu

Migration: `apps/api/prisma/migrations/20261219120000_location_analysis_engine/migration.sql`
(181 satır).

- **Yalnız ekleme yapar**; mevcut tablolara, indekslere ve verilere dokunmaz.
- `prisma migrate deploy` ile emlak_test ve emlak'a uygulandı.
- Uygulamadan önce yedek alındı (§0).
- `migrate status`: 29 migration, şema güncel. Docker açılışında
  "No pending migrations".

| Nesne | Açıklama |
|---|---|
| `hazard_reference_distributions` | Sürümlü referans meta verisi. Parametre ve dönüş periyodu başına tek **etkin** dağılım (kısmi unique indeks). `valueSourceId` → `hazard_data_sources` (RESTRICT) |
| `hazard_reference_samples` | (distributionId, sampleNo) PK; `(distributionId, value)` indeksi |
| `hazard_percentile_rank()` | STABLE SQL fonksiyonu |
| `LocationAnalysisType`, `LocationAnalysisStatus` | Enum'lar |
| `location_analyses` | `propertyId` **veya** `projectId` (CHECK num_nonnulls = 1, CASCADE). Tür + konu başına tek kayıt (kısmi unique). Puan CHECK 0..100. `result` JSONB, sürümler, parmak izi, zaman damgaları, deneme sayısı |
| `location_analyses_mark_stale()` + 2 tetikleyici | Konum alanları değişince STALE |
| `neighborhood_boundaries_geometry_gist` | `IF NOT EXISTS` GiST indeksi (mahalle eşleşmesi için) |

- Bu tablolar da diğer hazard tabloları gibi `schema.prisma`'da yok; ham SQL ile
  sorgulanır. `prisma validate` geçerli.
- `prisma migrate dev`, `reset` ve `db push` kullanılmadı.
- Silinen ilanın analizi CASCADE ile silinir (E2E testi).
- Dev'deki 24 analizin `result` alanı toplam 125 kB; analiz başına ortalama
  5,35 kB.

## 17. API sözleşmeleri

Tümü `/api/v1/hazards` altında. Ayrıntılı alanlar: `docs/api-endpoints.md`
("FAZ 6 Paket 2: Deprem analiz motoru"). TS tipleri: `docs/frontend-types.ts`
ve `apps/web/src/types/api.ts`.

| Uç nokta | Yetki | Açıklama |
|---|---|---|
| `GET /sources` | Herkes | Kaynaklar, sürümler, etkin referans, sınıflar, `officialClassification: false`, lisans notu |
| `GET /properties/:id` | Herkes (görünürlük kontrollü) | Eski cevap, artık görünürlük kontrollü |
| `GET /properties/:id/earthquake-analysis` | Herkes (görünürlük kontrollü) | Özet: puan, sınıf, PGA, DD-2 TDTH, en yakın faylar, yarıçap özetleri, uyarılar |
| `GET /properties/:id/earthquake-analysis/details` | Aynı | Tam: 16 TDTH değeri, yıllık/büyüklük/derinlik dağılımları, kaynak kapsamı, belirsizlik, atıflar |
| `GET /properties/:id/earthquake-analysis/map` | Aynı | Nokta, fay GeoJSON (sadeleştirilmiş), 50 km içi M ≥ 3 olaylar (en çok 500), yarıçaplar |
| `GET /properties/:id/earthquake-analysis/status` | Aynı | Durum, tazelik, sürümler; sahip/ADMIN için deneme ve hata |
| `GET /projects/:id/earthquake-analysis[/details\|/map\|/status]` | Aynı | Projeler için aynı sözleşme |
| `GET /admin/earthquake-analysis/stats` | JWT + ADMIN | Durum sayıları, sürümler |
| `POST /admin/earthquake-analysis/recompute` | JWT + ADMIN | `{kind?, ids? (≤500 UUID), force?, dryRun?, limit?}` |
| `POST /admin/sync-afad`, `POST /admin/sync-usgs` | Mevcut, değişmedi | – |

Her cevapta şu alanlar bulunur:

- `disclaimer`: göreli tehlike, risk değil; bina ve zemin dahil değil.
- `limitations`: sınırlılık listesi.
- `attribution`: kaynak atıfları.
- `algorithmVersion`, `dataVersion`, `computedAt`, `fresh`.

**Ölçülen cevap süreleri** (localhost:3002, Docker, kayıtlı analiz):

| Uç nokta | Süre | Boyut |
|---|---|---|
| Özet | 12–25 ms | 7,3 KB |
| Ayrıntı | 15 ms | 13,3 KB |
| Durum | 9–11 ms | 0,4 KB |
| Harita | 130–520 ms | 24–27 KB (harita her istekte canlı sorgulanır) |

## 18. Güvenlik

**Kapatılan açık.**

- `GET /hazards/properties/:propertyId` daha önce kimlik doğrulamasız ve
  durum kontrolsüzdü. Taslak ve silinmiş ilanların konumunu sızdırıyordu.
- Artık `LocationSubjectService.loadForViewer` üzerinden merkezî görünürlük
  kurallarını kullanıyor.
- Şu durumlarda anonim kullanıcıya ve başka kullanıcılara **404** döner:
  - taslak, pasif veya silinmiş ilan;
  - moderasyonla engellenmiş ilan;
  - sahibi pasif kullanıcı veya askıya alınmış profil;
  - konumu onaylanmamış ilan.
- Sahip ve ADMIN görebilir.
- Var olmayan ve gizli kayıt aynı cevabı (404) verir; varlık bilgisi sızmaz.

**Doğrulama.**

- Birim: `hazards.service.spec.ts`, 8 test.
- E2E:
  - İlan: moderasyon, pasif, askıya alınmış hesap ve silinmiş durumlarının her
    biri 5 uç noktada sınandı.
  - Proje (bu turda eklendi): pasif, moderasyon ve askıya alınmış geliştirici
    profili durumları 4 uç noktada sınandı.
  - Eski uç noktanın taslak ilan sızıntısı da test edildi.
- Docker (3002, anonim):
  - Dev'deki taslak ve silinmiş ilan `ed626f4e…` 4 uç noktada 404 verdi.
  - Admin uç noktaları anonim istekte 401 verdi.

**Diğer önlemler.**

- Harita ve alt uç noktalar aynı görünürlük kontrolünden geçer.
- Arka plan hesaplaması yalnız kamuya açık ve konumu onaylı konular için
  çalışır.
- Kayıtlı analiz önbelleği, görünürlük kontrolünden **sonra** okunur.
- Hata ayrıntısı yalnız sahip ve ADMIN'e gösterilir.
- Admin uç noktaları `JwtAuthGuard` + `RolesGuard` + `@Roles(ADMIN)` ile
  korunur. E2E: anonim 401, USER 403, ADMIN 200. DTO doğrulaması yapılır
  (≤500 UUID).
- Admin parolası bu çalışmada hiçbir yere girilmedi. Docker'daki admin uç
  noktaları yalnız yetkisiz erişim yönünden sınandı; yetkili akış E2E'de test
  veritabanında sınandı.

## 19. Doğrulama ve performans

### 19.1 Algoritma

| Test | Sonuç |
|---|---|
| `earthquake-score.spec.ts` (9 test): eşitlik, min/max/aralık dışı, 6 ondalık, monotonluk, yarı açık sınıflar, yuvarlanmış puandan sınıf, eksik veri, geçersiz girdi, ilanlardan bağımsızlık | 9/9 geçti |
| E2E bilinen değerler: fikstürde 100 referans değeri (0,01..1,00) ve 4 TDTH düğümü. P noktasında çift doğrusal PGA 0,32 g (elle hesaplandı); 0,01..0,31 arası 31 değer daha küçük, yani puan 31, sınıf LOW (Düşük) | Geçti |
| Referans yakınsaması (§8) | 2 km ile 1 km arasında en büyük fark 0,029 puan |
| TDTH regresyonu (§9) | Paket 1 ile birebir aynı |
| En yakın fay, kaba kuvvete karşı (§12) | 207/207 |

### 19.2 Konumsal sorgular (EXPLAIN ANALYZE, dev)

Ham çıktı: `yuvaveriler/reports/faz6-paket2/explain-dev.txt`. Üç nokta ölçüldü:
Konya-Karatay, İzmir-Urla, Ankara-Çankaya.

| Sorgu | Plan | Süre |
|---|---|---|
| Fay KNN (64 aday) | Index Scan `fault_segments_geometry_gist` | 0,7–1,0 ms |
| Fay kutu filtresi | Bitmap Index Scan (aynı GiST) | 0,07–0,27 ms |
| Eski geography KNN (karşılaştırma) | **Seq Scan**, 12.965 satır | 208–218 ms |
| 50 km kanonik olay | Bitmap Index Scan, kısmi GiST | 6 / 53 / 232 ms |
| Yüzdelik sıra | Index Only Scan `hazard_reference_samples_value_idx` | 6–57 ms |
| Mahalle poligonu | Index Scan `neighborhood_boundaries_geometry_gist` | 0,1–0,2 ms |

Not: Postgres konteynerinde /dev/shm 64 MB olduğu için toplu SQL işlerinde
`max_parallel_workers_per_gather = 0` kullanıldı.

### 19.3 Uçtan uca süreler

| Ölçüm | Değer |
|---|---|
| İlk hesaplama (24 dev analizi, `computation.elapsedMs`, 2.0.0) | min 133 / medyan 159 / max 733 ms |
| Kaydetmeden hesaplama (6 örnek nokta, 2.0.1) | 136–631 ms |
| Kayıtlı analiz okuma (3002) | 12–25 ms |
| Toplu: 24 analiz | 5,8–7,8 sn |
| Toplu: idempotent tekrar | 0,38 sn |

### 19.4 Bütünlük

Yeni E2E paketi (`test/earthquake-analysis.e2e-spec.ts`, 17 test) şu akışları
kapsar:

- USER yayını (bilinen değer).
- TDTH, farklı faylar (iki segmentli fay A, boş ve `'<Null>'` FAY_NO'lu fay C)
  ve birikimli geçmiş.
- AGENT, CONTRACTOR ve CONSTRUCTION_COMPANY ilanları.
- Proje.
- Konum değişikliği → STALE → yeniden hesap.
- Veri sürümü değişikliği.
- Yeni ilanın başka puanı değiştirmemesi.
- Eşzamanlı istekte tek hesaplama.
- İlan görünürlüğü ve proje görünürlüğü.
- Eski uç nokta sızıntısı.
- Eksik veri: onaysız konum, PGA yok.
- Admin RBAC ve idempotent toplu işlem.
- Silmede CASCADE.
- Mahalle eşleşmesi.
- Koordinat doğrulaması.
- Kaynaklar ve sınıf notu.

### 19.5 Teknik kontroller

| Kontrol | Sonuç |
|---|---|
| API birim testleri | 29 paket, 246 test geçti (başlangıç: 28 paket, 231 test) |
| Yeni E2E paketi | 17/17 geçti |
| Tam E2E paketi (yalnız `emlak_test`) | 18 paket, **209/209 geçti** (264 sn), son kod ve proje görünürlük testiyle. Önceki tam çalıştırma 208/208 idi |
| API lint (tüm dosyalar) | Temiz; önceden var olan lint hatası da giderildi |
| API derleme | Geçti |
| Web typecheck / lint / build | Geçti. Build'deki `dropdown-menu.tsx` sourcemap uyarısı ve chunk-size uyarısı önceden vardı; web kodu bu pakette yalnız tip dosyasıyla değişti |
| `prisma validate` / `migrate status` | Geçerli / 29 migration, güncel |
| Docker | İmaj yeniden derlendi. API healthy. Migration: "No pending migrations". Geo setup: READY. Web `localhost:3002` 200 |
| Test DB temizliği | E2E sonrası `emlak_test`: 0 analiz, 0 hazard kaynağı, 0 fay, 0 referans |

## 20. Farklı bölgelerden gerçek örnekler

Tüm değerler aynı koşullarda üretildi:

- Algoritma `yuva-eq-2.0.1`, veri sürümü `dv-16108ae0ade2e071`.
- Referans `TR-ADM0-LAEA-2KM-TDTH2018-DD2-PGA-v1` (N = 195.039).
- Geçmiş sayıları kanonik olaylar, 1990-01-03 – 2026-11-28.

### 20.1 Dev ilanları ve projeleri (kayıtlı analizler, `location_analyses`)

"Geçmiş" sütunu her yarıçap için toplam / M ≥ 3 sayısıdır.

| Konum | Tür | Koordinat (onaylı) | DD-2 PGA (g) | Altında kalan örnek | Puan | Sınıf | En yakın fay | Geçmiş 10 / 25 / 50 km | 50 km'de en büyük deprem | Mahalle |
|---|---|---|---|---|---|---|---|---|---|---|
| Ankara Çankaya | ilan | 39.91089, 32.81395 | 0,1479 | 28.991 | 14,86 | Çok düşük | Yapracık Fayı 7,6 km | 62/8 · 1.227/177 · 3.416/360 | 4,8 MD 1999-08-24, 46,4 km | MATCH |
| Antalya Döşemealtı | ilan | 37.02655, 30.62918 | 0,2565 | 94.565 | 48,49 | Orta | Söğütçük Fayı 20,9 km | 194/14 · 764/120 · 1.820/345 | 5,0 MD 1992-03-26, 33,1 km | NO_BOUNDARY |
| İzmir Urla | ilan | 38.34185, 26.75176 | 0,4547 | 173.395 | 88,90 | Çok yüksek | Yağcılar Fayı 7,4 km | 806/132 · 4.952/1.051 · 10.899/1.800 | 5,9 MD 2005-10-20, 22,1 km | MISMATCH |
| Konya Karatay | ilan | 37.87112, 32.50418 | 0,1320 | 21.787 | 11,17 | Çok düşük | Konya Fayı 6,5 km | 51/18 · 405/41 · 1.299/93 | 5,1 MW 2021-11-08, 34,1 km | MATCH |
| Konya Meram | ilan | 37.84105, 32.43572 | 0,1361 | 23.379 | 11,99 | Çok düşük | Konya Fayı 1,9 km | 58/10 · 430/48 · 1.387/98 | 5,1 MW 2021-11-08, 28,2 km | MISMATCH |
| Konya Selçuklu | ilan | 37.89231, 32.48684 | 0,1336 | 22.422 | 11,50 | Çok düşük | Konya Fayı 4,6 km | 64/17 · 442/43 · 1.295/92 | 5,1 MW 2021-11-08, 32,8 km | MISMATCH |

Dev'deki 24 analizin dağılımı:

- Ankara 2: 14,76–14,86 (Çok düşük).
- Antalya 2: 48,49 (Orta).
- İzmir 2: 88,90–89,41 (Çok yüksek).
- Konya 18: 10,72–12,61 (Çok düşük).
- Durum: 24/24 COMPLETED.

İzlenebilirlik:

- Her kaydın `result.relativeHazard.rank` alanı (below, equal, total) ile
  puan elle yeniden hesaplanabilir. Örnek: 173.395 / 195.039 × 100 = 88,90.
- `result.computation` alanı kullanılan koordinatı ve süreyi saklar.

**Not (dev verisi).** Bu ilanlar geliştirme amaçlı örnek ilanlardır; Konya
ağırlıklıdır. Puanlar yalnız konumun TDTH değerini yansıtır, ilanın kendisi
hakkında bilgi vermez.

### 20.2 İlan olmayan örnek noktalar (kaydedilmeden hesaplandı)

Koordinatlar il merkezlerinin yaklaşık noktalarıdır. Çıktı:
`yuvaveriler/reports/faz6-paket2/examples-reference-points.json`.

| Nokta | Koordinat | DD-2 PGA (g) | Altında kalan örnek | Puan | Sınıf | En yakın 3 fay (km) | 50 km'de en büyük deprem |
|---|---|---|---|---|---|---|---|
| İstanbul Fatih | 41.0082, 28.9784 | 0,4030 | 161.007 | 82,55 | Çok yüksek | KAF Zonu (Avcılar) 17,3 · Kocadere 41,4 · Esenköy 45,1 | 5,0 ML 2008-03-12, 41,9 km |
| Erzincan | 39.7500, 39.4900 | 0,6009 | 187.370 | 96,07 | Çok yüksek | KAF Zonu (Erzincan) 2,0 · Kemah 8,9 · Güzyurdu 15,1 | 6,4 MD 2003-01-27, 46,2 km |
| Kahramanmaraş | 37.5753, 36.9228 | 0,3838 | 154.339 | 79,13 | Yüksek | Kahramanmaraş FZ (Afşar) 0,3 · DAF Zonu (Pazarcık) 14,5 · Engizek FZ 24,8 | 7,7 MW 2023-02-06, 34,7 km |
| Van | 38.5012, 43.3729 | 0,2782 | 107.043 | 54,88 | Orta | Beyüzümü 4,5 · Van FZ 10,4 · Kıyıcak-Edremit FZ 11,9 | 6,7 ML 2011-10-23, 22,4 km |
| Diyarbakır | 37.9144, 40.2306 | 0,1374 | 23.912 | 12,26 | Çok düşük | Karacadağ 36,3 · Karacadağ Açılma Çatlağı 38,5 · GD Anadolu Bindirme Zonu 40,4 | 4,0 ML 2021-07-16, 49,1 km |
| Karaman | 37.1811, 33.2150 | 0,1037 | 10.177 | 5,22 | Çok düşük | Hotamış FZ 24,4 · Mut FZ 58,2 · Seyithacı 61,0 | 4,4 MD 2007-05-18, 13,2 km |

**Yorum.**

- Kahramanmaraş "Yüksek" (79,13) çıkıyor. 2023 Mw 7,7 depremi 34,7 km'de olsa
  da DD-2 PGA 0,38 g'dir. Puan, geçmiş depremleri değil **olasılıksal tasarım
  tehlikesini** ölçer.
- Van'da 2011-10-23 depremi kanonik katalogda "6,7 ML" olarak geçer.
  Büyüklük türleri birbirine dönüştürülmedi (§21).
- Bu tutarsızlık gibi görünen sonuçlar, puanın tek kaynağının PGA olmasının
  bilinçli bir sonucudur. Destekleyici bilgiler kullanıcıya ayrıca gösterilir.

## 21. Sınırlılıklar

1. **Tehlike, risk değildir.** Puan bina dayanımı, zemin sınıfı, yapı yaşı,
   nüfus veya hasar hakkında bilgi vermez. Güvenlik garantisi değildir.
2. **Referans kaya zemin.** TDTH değerleri Vs30 = 760 m/s içindir. Yumuşak
   zeminde gerçek yer hareketi büyüyebilir; zemin büyütmesi (Fs, F1)
   uygulanmadı.
3. **Olasılık ve tahmin yok.** Puan bir deprem olma olasılığı değildir. Geçmiş
   sayılar gelecek için tahmin sayılmaz.
4. **Göreli ölçü.** Puan yalnız Türkiye kara alanına göre sıradır. Başka
   ülkelerle veya mutlak tehlikeyle karşılaştırılamaz. Sınıflar resmî değildir.
5. **Enterpolasyon hatası.** AFAD servisine göre medyan %0,32, en büyük %3,5.
   Sınıf sınırına çok yakın noktalarda sınıf bu hata payı içinde değişebilir.
6. **Katalog.**
   - Tamlık zamanla değişir; M ≥ 3,0 karşılaştırma eşiği sezgiseldir.
   - Büyüklük türleri (ML, MD, MW, MB) birbirine dönüştürülmedi.
   - AFAD saat hatası Paket 1'de düzeltildi.
   - 21 AMBIGUOUS eşleşme olası çift sayımdır.
   - 139.820 olayda derinlik sabitlenmiş olabilir.
7. **Fay verisi.**
   - `AKTIVITE` ve `FAY_TIPI` kodlarının lejantı yok, yorumlanmadı.
   - Mesafe, fay izinin yüzeydeki iz düşümüne göredir. Fay düzleminin eğimi
     hesaba katılmaz.
   - FAY_NO'su olmayan faylar ada göre gruplanır. Aynı adı taşıyan iki farklı
     fay varsa birleşmiş sayılır; veride bunun örneğine rastlanmadı ama
     tamamen dışlanamaz.
8. **Mahalle eşleşmesi.** Dev'deki 24 analizin 6'sında katalog mahallesi
   (adres) ile poligon mahallesi (geometri) aynı, 15'inde farklı, 3'ünde
   sınır yok.
   - İki yöntem bilinçli olarak ayrı tutuldu ve sonuç olduğu gibi
     raporlanıyor.
   - Farkın nedeni (mahalle ad/ID eşlemesi, sınır verisinin güncelliği)
     bu pakette incelenmedi. FAZ 7'de ele alınmalı.
   - Deprem puanı mahalleye bağlı değildir.
9. **Süreç içi olaylar.** Kalıcı kuyruk yoktur (§15). Okuma anında hesaplama ve
   toplu işlem bunu telafi eder.
10. **Okuma anında hesaplama.** Bayat bir analizin ilk okuması 0,1–0,7 sn
    sürer. Tek uçuş ve advisory lock, aynı konunun tekrar hesaplanmasını
    önler. Farklı konuların toplu bayatlaması (ör. veri sürümü değişimi) için
    önce toplu işlem çalıştırılmalıdır.

## 22. Lisanslar

| Veri | Durum |
|---|---|
| AFAD TDTH-2018 | **Yayın izni alınmadı.** Yerel geliştirme kapsamında kullanılıyor |
| AFAD deprem kataloğu | **Kullanım koşulları doğrulanmadı.** Yerel geliştirme |
| MTA Diri Fay Haritası 2026 | **Yayın izni alınmadı.** Atıf: Elmacı vd., 2026, MTA Özel Yayın Serisi-60 |
| USGS kataloğu | Kamu malı; "Earthquake data courtesy of the U.S. Geological Survey" atfı eklendi |
| geoBoundaries ADM0 | CC BY-SA 2.0. Türetilmiş referans dağılımı yalnız yerel DB'de; paylaşılırsa aynı lisans ve atıf gerekir |

- Her analiz cevabının `attribution` alanında bu atıflar bulunur.
  `/hazards/sources` uç noktası lisans notunu döndürür.
- **Production'a açılmadı ve dağıtılmadı.** Ham ve türetilmiş veriler Git'e
  eklenmedi.
- Bu belge, izinlerin alınmış olduğunu iddia etmez.

## 23. Güvenli Muhit için yeniden kullanım

FAZ 7'nin doğrudan kullanabileceği hazır parçalar:

| Parça | Nasıl kullanılır |
|---|---|
| `LocationSubjectService` | Görünürlük, sahiplik, onaylı konum, parmak izi. Ayrıca kod gerekmez |
| `SpatialQueryService` | Koordinat doğrulama, jeodezik mesafe, mahalle poligonu (MATCH, MISMATCH, NO_BOUNDARY, NO_CATALOG) |
| `LocationAnalysisService` + `location_analyses` | `LocationAnalysisType` enum'una yeni değer eklenir (ör. `NEIGHBORHOOD`). Durumlar, tazelik, kilit, bayatlama tetikleyicisi ve toplu işlem kalıbı aynen kullanılır |
| `LocationAnalysisEvents` | Yayın ve konum olaylarına ikinci bir dinleyici eklenir |
| Referans dağılımı kalıbı | Eşit alanlı örneklem ve yüzdelik sıra, başka göstergeler için aynı tablolarla kullanılabilir (`parameter` alanı genişletilerek) |
| Deprem analizi | Güvenli Muhit, ilanın deprem sonucunu `location_analyses`'tan okuyabilir |

Güvenli Muhit algoritmasına, mevcut mahalle analiz ekranına ve
`neighborhood_*` tablolarına dokunulmadı. Parmak izi karşılaştırması aynı
çıktıyı veriyor (§25).

## 24. Paket 3'e hazırlık

Paket 3'e **başlanmadı**. Hazır olanlar:

- Paket 3'te ön yüz eklenecekse aşağıdakiler hazır:
  - Stabil API sözleşmeleri.
  - TS tipleri (`apps/web/src/types/api.ts`).
  - Özet, ayrıntı, harita ve durum uç noktaları.
  - Türkçe durum etiketleri, `disclaimer` ve `limitations` metinleri.
- Harita uç noktası Leaflet için doğrudan GeoJSON döndürür.
- Bekleyen kararlar:
  - Lisans izinleri.
  - Kalıcı kuyruk ihtiyacı.
  - Mahalle uyumsuzluğunun incelenmesi.
  - `property_hazard_assessments` tablosunun kaderi.

---

## 25. Geliştirme verisinin korunması

**Tam içerik parmak izi** (`fp-full.sql`): tüm public tablolarda satır başına
md5, Paket 2 başı ve sonu karşılaştırıldı.

- 33 tablonun hepsi **aynı**. Kapsananlar: `properties`, `projects`, `users`,
  `neighborhoods`, `neighborhood_analyses`, `hazard_location_values`,
  `earthquake_event_matches` ve diğerleri.
- Fark yalnız şunlar:
  - `_prisma_migrations`: 28 → 29.
  - Yeni tablolar: `hazard_reference_distributions` (1),
    `hazard_reference_samples` (195.039), `location_analyses` (24).

**Parmak izi dışındaki büyük tablolar** ayrıca kontrol edildi:

- `earthquake_events`: 405.704 / 401.133 kanonik; son güncelleme Paket 1'den.
- `fault_segments`: 12.965.
- `neighborhood_boundaries`: 12.091.
- `neighborhood_pois`: 197.255; son güncelleme 2026-12-14.
- `hazard_data_sources`: 4.
- Hiçbirine yazılmadı.

**Diğer.**

- Docker volume'leri silinmedi.
- Ek veritabanı oluşturulmadı.
- Referans yakınsama deneyi geçici tablolarla yapıldı ve temizlendi.

## 26. Değiştirilen ve eklenen dosyalar (commit edilmedi)

**Yeni dosyalar.**

- `apps/api/prisma/migrations/20261219120000_location_analysis_engine/migration.sql`
- `apps/api/src/modules/spatial/` (5 dosya)
- `apps/api/src/modules/hazards/`:
  - `earthquake-score.ts` ve `.spec.ts`
  - `earthquake-analysis.queries.ts`
  - `earthquake-analysis.service.ts`
  - `hazard-data-version.service.ts`
  - `dto/recompute-earthquake-analysis.dto.ts`
- `apps/api/prisma/build-hazard-reference.mjs`
- `apps/api/prisma/sql/earthquake-analysis-explain.sql`
- `apps/api/scripts/backfill-earthquake-analyses.cjs`
- `apps/api/test/earthquake-analysis.e2e-spec.ts`, `apps/api/test/hazard-fixture.ts`

**Değişen dosyalar.**

- `apps/api/src/app.module.ts`
- `hazards.controller.ts`, `hazards.module.ts`, `hazards.service.ts`,
  `hazards.service.spec.ts`
- `properties/properties.service.ts`, `projects/projects.service.ts`
  (yalnız olay yayını)
- `docs/api-endpoints.md`, `docs/frontend-integration.md`,
  `docs/frontend-types.ts`, `apps/web/src/types/api.ts`
- `yuvaveriler/.gitignore`

**Türetilmiş raporlar** (Git dışında): `yuvaveriler/reports/faz6-paket2/`

- `reference-*.json`
- `backfill-*.json`
- `examples-reference-points.json`
- `nearest-fault-bruteforce.json`
- `explain-dev.txt`

---

## 27. Durum listesi

| Başlık | Durum | Not |
|---|---|---|
| EXISTING HAZARDS INFRASTRUCTURE | PASS | İncelendi, korundu; eski uç nokta ve senkronizasyon çalışıyor |
| SHARED SPATIAL ANALYSIS INFRASTRUCTURE | PASS | SpatialModule, 4 servis |
| CONFIRMED LOCATION INTEGRATION | PASS | Onaysız konumda analiz yok (E2E + 3002) |
| DISTANCE CALCULATION | PASS | geography; kaba kuvvetle 207/207 |
| RADIUS QUERIES | PASS | 10/25/50 km birikimli, GiST |
| NEIGHBORHOOD SPATIAL MATCHING | PASS | Katalog ve geometri ayrı; dev'de 15/24 uyumsuzluk raporlandı, nedeni incelenmedi |
| TDTH PARAMETER INTEGRATION | PASS | 16 değer; AFAD regresyonu Paket 1 ile aynı |
| NATIONAL PGA REFERENCE DISTRIBUTION | PASS | 2 km LAEA, 195.039 örnek, sağlama toplamı, idempotent |
| PERCENTILE RANK ALGORITHM | PASS | Birim + E2E bilinen değer |
| RELATIVE HAZARD CLASSIFICATION | PASS | 5 sınıf, resmî olmadığı sözleşmede |
| ALGORITHM VALIDATION | PASS | Yakınsama, regresyon, kaba kuvvet, monotonluk |
| NEAREST FAULT ANALYSIS | PASS | İki hata bulundu ve düzeltildi; 207/207 |
| HISTORICAL EARTHQUAKE ANALYSIS | PASS | |
| UNIQUE EARTHQUAKE COUNTING | PASS | Yalnız kanonik; E2E'de yinelenen olay tek sayıldı |
| TEMPORAL STATISTICS | PASS | 1/5/10/30 yıl, yıllık, katalog sonuna göre |
| PROPERTY EARTHQUAKE ANALYSIS | PASS | 4 rol |
| PROJECT EARTHQUAKE ANALYSIS | PASS | |
| AUTOMATIC ANALYSIS LIFECYCLE | PASS | Süreç içi olay + okuma anında hesap; kalıcı kuyruk yok (§21.9) |
| ANALYSIS PERSISTENCE | PASS | |
| ANALYSIS INVALIDATION | PASS | Tetikleyici (E2E) |
| DATA VERSION MANAGEMENT | PASS | Veri sürümü E2E'de; algoritma sürümü dev'de gerçek veriyle |
| EXISTING LISTINGS BACKFILL | PASS | Dev'de 24/24, idempotent |
| PUBLIC API | PASS | 3002'de doğrulandı |
| ADMIN API | PASS | E2E: 401/403/200. 3002'de yalnız 401 sınandı (admin parolası girilmedi) |
| HAZARDS SECURITY VULNERABILITY CLOSED | PASS | E2E + 3002 |
| PUBLIC VISIBILITY SECURITY | PASS | İlan ve proje, tüm alt uç noktalar |
| OWNERSHIP AND RBAC | PASS | |
| SPATIAL QUERY PERFORMANCE | PASS | Tüm planlarda indeks; yoğun bölgede 50 km sorgusu 232 ms |
| UNIT TESTS | PASS | 246/246 |
| E2E TESTS | PASS | 18 paket 209/209; yeni paket 17/17 |
| REGRESSION TESTS | PASS | Tam E2E + TDTH regresyonu |
| BUILD | PASS | API ve web |
| DOCKER | PASS | localhost:3002 |
| DEVELOPMENT DATA PRESERVED | PASS | Parmak izi |
| NEIGHBORHOOD DATA PRESERVED | PASS | |
| ACADEMIC METHODOLOGY DOCUMENTATION | PASS | Bu belge |
| DATA LICENSING STATUS | BLOCKED | AFAD ve MTA yayın izinleri yok; yerel kullanım |
| FAZ 6 PAKET 2 | PASS | Lisans izni dışında tamamlandı |
| FAZ 6 PAKET 3 | NOT VERIFIED | Başlanmadı |

## Kaynakça (bu çalışmada kullanılan veri ve belgeler)

- AFAD, Türkiye Deprem Tehlike Haritası (TDTH-2018), parametre dosyası ve
  proje dokümanı (Paket 1'de temin edildi).
- Elmacı, H. vd., 2026. Türkiye Diri Fay Haritası. MTA Özel Yayın Serisi-60.
- AFAD Deprem Dairesi Başkanlığı deprem kataloğu; USGS ComCat.
- geoBoundaries, gbOpen TUR ADM0, 2026-11-02 (CC BY-SA 2.0).
- Türkiye Bina Deprem Yönetmeliği (TBDY-2018): DD-1..DD-4 tanımları.
