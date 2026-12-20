# YUVA — FAZ 6 Deprem Analizi: Final Raporu

**Kapsam:** FAZ 6 Paket 1 (veri hazırlama ve ön işleme), Paket 2 (analiz motoru)
ve Paket 3 (arayüz entegrasyonu).
**Tarih:** 18.12.2026 · **Branch:** `feature/deprem-guvenli-muhit` (commit
edilmedi).

Bu belge bitirme raporunun "Veri Hazırlama ve Ön İşleme" ile "Deprem Analizi"
bölümlerine kaynak olmak için yazıldı. Ayrıntılı ölçümler, sorgular ve ara
çıktılar paket raporlarındadır:

- `YUVA-FAZ6-PAKET1-DEPREM-VERI-HAZIRLAMA-VE-ON-ISLEME-RAPORU.md`
- `YUVA-FAZ6-PAKET2-DEPREM-ANALIZ-MOTORU-RAPORU.md`
- `YUVA-FAZ6-PAKET3-DEPREM-FRONTEND-RAPORU.md`

Bütün sayılar geliştirme veritabanından (`emlak`) sorguyla alınmıştır.

---

## 1. Amaç

YUVA bir gayrimenkul platformudur. FAZ 6'nın amacı, her ilan ve konut projesi
için **konumun bölgesel deprem tehlikesini** son kullanıcının anlayacağı,
bilimsel olarak savunulabilir ve yeniden üretilebilir biçimde göstermektir.

İlkeler:

- **Tehlike, risk değildir.** Analiz binanın dayanımı, zemin sınıfı veya hasar
  olasılığı hakkında bilgi vermez.
- **Resmî modelin yerine geçilmez.** AFAD'ın olasılıksal tehlike haritası
  (TDTH-2018) temel alınır; ağırlıklı puan veya makine öğrenmesiyle yeni bir
  "tehlike" üretilmez.
- **Veri yokluğu düşük tehlike sayılmaz.** Eksik veri durumunda puan
  üretilmez.
- **İzlenebilirlik.** Her sonuç; kaynak sürümü, referans dağılımı, algoritma
  sürümü ve ham sayılarla birlikte saklanır.

## 2. Veri kaynakları

| Veri | Kaynak | Kapsam | Kullanım |
|---|---|---|---|
| AFAD deprem kataloğu | AFAD Deprem Veri Servisi (CSV dışa aktarımları + API) | 392.246 kayıt, 03.01.1990 – 28.11.2026, M 0–7,7 | Geçmiş depremler |
| USGS deprem kataloğu | USGS FDSN Event Web Service | 13.458 kayıt, M ≥ 2, 10.01.1990 – 24.11.2026 | Geçmiş depremler (AFAD'la birleştirildi) |
| MTA Diri Fay Haritası | `TDFH_2026.geojson` (Elmacı vd., 2026) | 12.965 segment, 486 fay kimliği, 28.748,9 km | En yakın fay, harita |
| AFAD TDTH-2018 | `tdth.afad.gov.tr/downloads/parametre.xlsx` | 14.036 düğüm (0,1°) × 16 değer = 224.576 | **Skorun tek girdisi** (DD-2 PGA) |
| AFAD TDTH proje dokümanı | Akkar vd., 2014, UDAP-Ç-13-06 | — | Referans zemin koşulunun doğrulanması (Vs30 = 760 m/s) |
| geoBoundaries ADM0 | CC BY-SA 2.0 | Türkiye sınırı, 813 parça | Eşit alanlı referans dağılımı |

## 3. Veri toplama

- **AFAD:** 391.246 kayıt dört CSV dışa aktarımından, 1.000 kayıt API'den
  geldi. Her kaydın ham satırı `rawPayload` sütununda saklanır.
- **USGS:** FDSN GeoJSON yanıtları (M ≥ 2, Türkiye ve çevresi). Ham
  özellikler saklanır.
- **MTA:** Tek GeoJSON dosyası.
- **TDTH:**
  - Portalın herkese açık Excel dosyası indirildi (2.932.025 bayt; SHA-256
    kaydedildi).
  - Doğrulama için portalın sorgu servisinden 30 noktada 16 katman istendi;
    2 istek güvenlik duvarınca reddedildi ve tekrar denenmedi.
- Ham dosyalar değiştirilmedi. Lisans koşulları nedeniyle Git'e eklenmedi
  (`yuvaveriler/raw/` yok sayılıyor).

## 4. Keşifsel veri analizi (EDA)

Betik: `apps/api/prisma/hazard-eda.mjs` (salt okur). Grafikler:
`docs/figures/faz6-paket1/`.

**Bulgular:**

- **Eksik değer:** AFAD'da 1 derinlik ve 6 konum açıklaması eksik. AFAD
  CSV'sinde olay türü alanı yok (391.246 kayıt). USGS'te eksik değer yok.
- **Büyüklük türleri:**
  - AFAD: ML 227.999, Md 102.110, Ml 56.965, Mw 3.257, MW 1.914.
  - USGS: md, ml, mb, mw*.
  - "ML" ile "Ml" aynı türün farklı yazımı.
- **Katalog tamlığı zamanla değişiyor.**
  - AFAD'da 1993'te 1, 1997'de 0 kayıt var; bu, toplama boşluğudur.
  - 2021'de minimum büyüklük M2'ye çıkıyor; kayıt sayısı 31.637'den 6.332'ye
    düşüyor. Bu sismisitedeki bir değişim değil, toplama filtresindeki bir
    değişimdir.
  - 5 yıllık dönemlerin büyüklük modu 1990–2014'te 2,6–2,8; 2015'te 1,3.
- **Sabit derinlik yığılması:** AFAD 7 km (132.057 kayıt); USGS 5, 10 ve
  33 km.
- **Coğrafi kapsam:** 76.832 AFAD kaydı (%19,6) Türkiye sınırı dışında.
- **Fay geometrileri:** Hepsi geçerli ve tekrar içermiyor. Segment uzunluğu
  medyanı 1.251 m.

Grafikler: yıllık sayı, büyüklük, derinlik, coğrafi kapsam (AFAD/USGS) ve
eşleştirme zaman/mesafe dağılımları.

## 5. Veri temizleme

**İlke: hiçbir kayıt silinmedi.** Sorunlu kayıtlar `qualityFlags` ile
işaretlendi.

| Sorun | Etkilenen | Karar |
|---|---:|---|
| AFAD zamanının 4–6 saat kayık olması | 391.246 | Düzeltildi (§6) |
| Kaynak içi birebir tekrar | 14 | Tekil olaya bağlandı |
| Olası kaynak içi tekrar (≤2 sn, ≤10 km) | 799 | Yalnız işaretlendi (artçı deprem olabilir) |
| Düşük konum hassasiyeti | 806 | İşaretlendi |
| Büyüklük = 0 | 199 | İşaretlendi; doldurulmadı |
| Derinlik yok | 1 | Eksik olarak korundu |
| Olası sabit derinlik | 142.112 | İşaretlendi |
| USGS metnindeki `?` karakteri | 5.207 | Orijinali korundu; tahmin edilmedi |
| Türkiye dışı olay | 76.832 | Analizde tutuldu (sınır ötesi yakın depremler önemli) |

**Eksik veri** ortalama veya medyanla doldurulmadı. Doldurmak dağılımı yapay
olarak daraltırdı; eksik derinlikli kayıt mesafe ve sayım analizinde yine
kullanılabilir.

## 6. AFAD zaman standardizasyonu

- **Problem:** AFAD CSV zamanı UTC değildi. 6 Şubat 2023 Pazarcık depremi:
  - USGS: 01:17:34 UTC.
  - AFAD ham satırı: 04:17:32 (Türkiye yerel saati).
  - Veritabanı: 07:17:32.

  Yerel saat UTC sanılmış ve üstüne UTC farkı bir kez daha eklenmişti.
- **Teşhis:** 391.430 kayıtta ham metin ile kayıtlı değer karşılaştırıldı.
  391.154 kayıtta fark, o tarihteki `Europe/Istanbul` UTC farkına tam eşit
  (kış +2, yaz ve 2016 sonrası +3).
- **Kural:**
  - AFAD CSV: `to_timestamp(ham metin) AT TIME ZONE 'Europe/Istanbul'`.
    Yaz saati kuralları IANA saat dilimi veritabanından gelir.
  - AFAD API: ISO metni zaten UTC. 184 ortak olay bunu kanıtlıyor: API =
    CSV − 3 saat.
  - USGS: epoch ms (UTC). 13.458 kaydın tamamı değişmeden doğru.
- **Sonuç:** 391.246 kayıt ortalama 5,557 saat geri alındı. Eski değer
  `occurredAtOriginal` sütununda, yöntem `timeStandardization` sütununda
  saklanır.
- **Doğrulama:** AFAD–USGS çekirdek eşleşmelerinde işaretli zaman farkının
  medyanı −0,2 sn (4.182 çift). Düzeltme yanlış olsaydı fark saatler
  düzeyinde kalırdı.

## 7. AFAD–USGS eşleştirme

- **Problem:** Aynı deprem iki katalogda farklı kimlik, zaman, konum ve
  büyüklükle yer alıyor. Doğrudan toplamak olayları çift sayar.
- **Algoritma:**
  1. Her USGS olayı için ±60 sn ve 100 km içindeki AFAD adayları bulunur
     (saniye kovası hash join, jeodezik mesafe).
  2. Normalleştirilmiş uzaklık hesaplanır:
     `skor = √((Δt/5 sn)² + (d/30 km)²)`.
  3. Yalnız karşılıklı en iyi çiftler kabul edilir.
  4. İkinci aday skoru en iyinin 1,5 katından küçükse eşleşme belirsiz
     sayılır.
- **Sınıflar:**
  - **CERTAIN:** \|Δt\| ≤ 5 sn, d ≤ 30 km, \|ΔM\| ≤ 1.
  - **PROBABLE:** \|Δt\| ≤ 10 sn, d ≤ 50 km, \|ΔM\| ≤ 1.
  - **AMBIGUOUS:** birleştirilmez, işaretlenir.
- **Eşiklerin kalibrasyonu:** Literatürde doğrulanabilir bir varsayılan
  bulunamadı. Bu yüzden eşikler **zaman kaydırmalı boş model** ile veriden
  seçildi: USGS zamanları ±1, ±2, ±3 saat ve ±1 gün kaydırılarak tesadüfi
  eşleşme sayısı ölçüldü.

  | Pencere | Gerçek çift | Tesadüfi (ort.) | Tahmini yanlış oranı |
  |---|---:|---:|---:|
  | 5 sn, 30 km | 4.182 | 16,5 | %0,39 |
  | 10 sn, 50 km | 4.583 | 39,4 | %0,86 (yeni eklenen çiftlerde ≈%5,7) |
  | 16 sn, 60 km | 4.689 | 65,1 | %1,39 (yeni eklenenlerde ≈%24) |

- **Sonuç:** 4.164 CERTAIN, 393 PROBABLE, 21 AMBIGUOUS aday çift.
- **Tercih:** USGS kaydı AFAD kaydına bağlanır (ulusal ağ, daha yoğun kapsam).
  USGS büyüklüğü kaybolmaz.
- **Örnekler:** Düzce 1999 (Δt 1,45 sn, 5,5 km), Pazarcık 2023 (−2,34 sn,
  6,2 km), Elbistan 2023.
- **Kapsam eksikliği:** 1999 İzmit ana şoku USGS veri setinde bulunmuyor.

## 8. Ön işleme öncesi ve sonrası sayılar

| Gösterge | Öncesi | Sonrası |
|---|---:|---:|
| Kaynak kaydı (AFAD + USGS) | 405.704 | 405.704 (silme yok) |
| Kaynak içi birebir tekrar | 14 | 0 tekil sayımda |
| Kaynaklar arası çift | ayırt edilemiyordu | 4.557 bağlandı (4.164 + 393); 21 belirsiz |
| **Tekil olay** | — | **401.133** (392.232 AFAD + 8.901 yalnız USGS) |
| UTC dışı zaman | 391.246 | 0 |
| Eksik koordinat / geçersiz geometri | 0 / 0 | 0 / 0 |
| TDTH değerleri | 0 | 224.576 |

Kontrol: 405.704 − 14 − 4.164 − 393 = 401.133.

## 9. Konumsal veri hazırlama

- Tüm geometriler SRID 4326. Enlem-boylam sırası kontrol edildi (0 uyumsuz).
- Boş veya geçersiz geometri yok; onarım gerekmedi.
- MTA'nın Z boyutu (0) 2B'ye indirgendi.
- **Mesafe:** PostGIS `geography` ile WGS84 elipsoidi üzerinde jeodezik.
  37,9°K'de 1° boylam 87,95 km, 1° enlem 111,0 km olduğundan derece farkı
  mesafe olarak kullanılmadı.
- **Koordinat doğrulaması:** aralık kontrolü, enlem-boylam ters girilmiş mi
  kontrolü ve Türkiye sınırı içinde mi kontrolü. Türkiye dışındaki koordinat
  için analiz yapılmaz.

## 10. PostGIS ve indeksleme

| İndeks | Kullanım |
|---|---|
| `earthquake_events_canonical_location_gist` (kısmi, `WHERE "isCanonical"`) | Yarıçap sorguları |
| `earthquake_events_occurredAt_idx`, `_magnitude_idx` | Dönem ve büyüklük filtreleri (bitmap AND) |
| `fault_segments_geometry_gist` | Fay KNN (`<->`) ve kutu (`&&`) |
| `hazard_location_values_location_gist` | TDTH düğümleri |
| `hazard_reference_samples (distributionId, value)` | Yüzdelik sıra (Index Only Scan) |

**Ölçülen süreler** (EXPLAIN ANALYZE, dev):

| Sorgu | Süre |
|---|---|
| Fay KNN | 0,7–1,0 ms (eski geography KNN: Seq Scan, ~210 ms) |
| 50 km olay sorgusu | 6 ms (Konya), 53 ms (Ankara), 232 ms (İzmir-Urla, 23.975 olay) |
| Kapsamlı geçmiş (50 km, 10 yıl, M≥3) | 58 ms |
| Yüzdelik sıra | 6–57 ms |

## 11. TDTH verisinin hazırlanması

- Excel ayrıştırıcısı başlık hücrelerini doğrular ve uyuşmazlıkta durur. PGV
  sütunlarının ters sırada olduğu bu sayede yakalandı.
- **Düzeyler:**

  | Düzey | 50 yılda aşılma | Dönüş periyodu |
  |---|---|---:|
  | DD-1 | %2 | 2475 yıl |
  | DD-2 | %10 | 475 yıl |
  | DD-3 | %50 | 72 yıl |
  | DD-4 | %68 | 43 yıl |

- **Parametreler:** PGA (g), PGV (cm/s), SS (g), S1 (g).
- **Kalite:** Eksik 0, negatif 0, tekrar 0. Fiziksel tutarlılık ihlali
  (DD-4 ≤ DD-3 ≤ DD-2 ≤ DD-1) 0.
- **Konum sorgusu:** Çift doğrusal enterpolasyon
  (`hazard_tdth_value(lon, lat, parametre, dönüş periyodu)`). Dört köşeden
  biri eksikse NULL döner; ekstrapolasyon yapılmaz.
- **Resmî servisle karşılaştırma** (22 ara nokta, 368 karşılaştırma):

  | Yöntem | Ortalama göreli hata | Medyan | Maks | %3 içinde |
  |---|---:|---:|---:|---:|
  | En yakın düğüm | %3,17 | %2,06 | %15,67 | %66,3 |
  | **Çift doğrusal** | **%0,62** | **%0,32** | **%3,50** | **%98,6** |
  | Ters mesafe (p=2) | %1,00 | %0,68 | %6,03 | %93,2 |

  Grid düğümlerinde fark ≤ 0,0005, yani yalnız resmî servisin yuvarlaması.
- **Referans zemin:** Proje dokümanı (s. 7, 8, 15) doğrulandı: jenerik kaya
  zemin, **Vs30 = 760 m/s**. Değerler yerel zemin büyütmesini içermez.

## 12. Yüzdelik skor formülü

$$S(x) = 100 \cdot \frac{|\{\, i : p_i < x \,\}|}{N}$$

- **x:** konumun DD-2 PGA değeri (6 ondalık).
- **p_i:** Türkiye kara alanından alınmış eşit alanlı referans örnekleri.
- **N = 195.039.**

**Kurallar:**

- Eşitlikler sayılmaz ("kesin küçük").
- Puan 2 ondalığa yuvarlanır. Sınıf, yuvarlanmış puandan belirlenir.
- PGA veya referans yoksa puan üretilmez (PARTIAL).
- Referans sabittir: yeni ilan eklemek başka bir puanı değiştirmez.

**Sınıflar** (YUVA göreli kategorileri; **AFAD resmî sınıflandırması
değildir**):

| Puan | Sınıf | En küçük DD-2 PGA |
|---|---|---|
| 0–<20 | Göreli olarak çok düşük | — |
| 20–<40 | Göreli olarak düşük | 0,163 g |
| 40–<60 | Göreli olarak orta | 0,224 g |
| 60–<80 | Göreli olarak yüksek | 0,297 g |
| 80–100 | Göreli olarak çok yüksek | 0,388 g |

**Seçilen yöntemin gerekçesi:**

- PGA resmî olasılıksal modelin çıktısıdır; faylar ve sismisite zaten
  içindedir.
- Fay uzaklığı ve deprem sayısıyla ağırlıklı toplam:
  - çift sayım olur;
  - ağırlıkları kalibre edecek bir hedef değişken yoktur;
  - deprem sayıları gözlem yoğunluğundan etkilenir.
- Makine öğrenmesi ve K-Means için etiket yoktur ve açıklanabilirliği azaltır.
- Yüzdelik sıra parametresiz, monoton ve tek cümleyle açıklanabilir: "Türkiye
  kara alanının %X'inde PGA bu konumdakinden düşüktür."

## 13. Referans dağılımı

1. Türkiye ADM0 poligonu Lambert eşit alanlı azimutal projeksiyona (LAEA,
   φ₀ = 39°, λ₀ = 35°) dönüştürüldü.
2. 2.000 m aralıklı ızgara kuruldu; merkezi poligonun içinde kalan hücreler
   örnek alındı.
3. 195.039 hücre × 4 km² = 780.156 km². Poligon alanı 780.053 km²
   (fark %0,013).
4. Her hücre merkezinde, ilan analiziyle **aynı** fonksiyonla DD-2 PGA
   hesaplandı. NULL değer: 0.
5. Örnekler SHA-256 ile mühürlendi. Kod:
   `TR-ADM0-LAEA-2KM-TDTH2018-DD2-PGA-v1`.
6. Yeniden üretim idempotent: ikinci çalıştırma yeni kayıt üretmedi.

**Dağılım:** PGA min 0,0699, ortalama 0,2833, maks 0,8068 g; p50 = 0,2614 g.

**Neden eşit alan:** Puanın anlamı "kara alanının yüzde kaçı" olmalı. 0,1°'lik
TDTH düğümleri eşit alan temsil etmez; ayrıca bir kısmı denizde veya sınır
dışındadır.

## 14. 1 km ile 2 km çözünürlük karşılaştırması

153 PGA değerinde, 1 km ızgaradan elde edilen yüzdeliklere olan fark:

| Yöntem | Örnek | En büyük fark | Ortalama fark |
|---|---:|---:|---:|
| **2 km ızgara** | 195.039 | **0,029 puan** | 0,006 |
| 5 km ızgara | 31.172 | 0,124 | 0,023 |
| 10 km ızgara | 7.815 | 0,159 | 0,053 |
| Tüm TDTH düğümleri (eşit ağırlık) | 14.036 | 2,075 | 0,918 |
| Alan ağırlıklı düğümler | 14.036 | 0,744 | 0,229 |

**Karar:** 2 km.

- 1 km'den fark, gösterim hassasiyetinin (0,01) üç katından az ve sınıf
  sınırlarını etkilemiyor.
- 1 km ızgarası 4 kat depolama (780.067 satır) ve 4 kat üretim süresi
  gerektiriyor.
- "Her düğüm eşit alan" varsayımı 2 puana kadar hata üretiyor.

**Ölçüm hatası ve düzeltmesi:** Deneyin ilk sürümünde bir SQL alt sorgusu
yanlış sütuna bağlanmıştı (`x` ad çakışması). Sonuçlar geçersiz sayıldı ve
deney düzeltilerek yeniden yapıldı.

## 15. En yakın fay

- **Fay kimliği:** `COALESCE(FAY_NO, 'AD:' || FAY_ADI)`. Boş metin ve
  `'<Null>'` metni "numara yok" sayılır. Böylece aynı fayın segmentleri ayrı
  fay olarak sayılmaz.
- **İki aşamalı kesin yöntem:**
  1. geometry KNN ile aday segmentler alınır; N'inci farklı fayın jeodezik
     mesafesi D bulunur.
  2. D'yi kesin kapsayan derece kutusundaki tüm segmentlerin jeodezik
     mesafesi hesaplanır.
  3. Adaylar 3 farklı faya yetmezse aday sayısı kademeli büyütülür
     (64 → 512 → 4.096 → 100.000).
- Kademeli büyütme, doğrulamada bulunan bir hatanın düzeltmesidir. Erzincan ve
  Kahramanmaraş'ta KAF ve DAF segmentleri 64 adayın tamamını dolduruyor, sonuç
  2 fay çıkıyordu. Algoritma sürümü 2.0.0'dan 2.0.1'e yükseltildi.
- **Kaba kuvvet doğrulaması:** 207 noktada (199 düzenli + 8 özel) **207/207**
  birebir aynı. Medyan 110 ms.
- **Mesafeden güvenlik kategorisi üretilmez.** MTA aktivite ve tip kodlarının
  lejantı yok.

## 16. Geçmiş deprem analizi

- Yalnız tekil olaylar sayılır (`isCanonical`).
- **Kayıtlı analiz:** 10/25/50 km birikimli sayılar; 1/5/10/30 yıllık
  pencereler; yıllık, büyüklük, derinlik, tür ve kaynak dağılımları;
  belirsizlik sayıları.
- **Arayüz (Paket 3):** Seçilen yarıçap × dönem × büyüklük kapsamı için salt
  okunur `history` uç noktası. Kartlar, grafikler ve harita aynı yanıttan
  beslenir; skor değişmez.
- **Dönem bitişi** bugün değil, kataloğun son olayıdır (28.11.2026). Böylece
  güncellenmemiş katalog "son 1 yılda deprem yok" gibi yanlış bir izlenim
  vermez.
- **M ≥ 3 karşılaştırma eşiği:** Tamlık zamanla değiştiği için sezgisel bir
  eşiktir. Biçimsel Mc kestirimi yapılmadı.
- **Tahmin yapılmaz.** Geçmiş sayılar olasılık veya beklenti olarak sunulmaz.

## 17. Analiz yaşam döngüsü

- **Tetikleyiciler:** Yayın, ACTIVE'e geçiş ve konum onayı arka planda
  hesaplamayı başlatır; yayın beklemez.
- **Bayatlama:** Konum değişikliğinde bir veritabanı tetikleyicisi kaydı STALE
  yapar. `dataVersion` veya `algorithmVersion` değişirse kayıt bayat sayılır.
  Okumada eksik veya bayat kayıt yeniden hesaplanır.
- **Eşzamanlılık:** Süreç içi single-flight ve PostgreSQL advisory lock. 5
  eşzamanlı istekte tek hesaplama yapılır.
- **Durumlar:** Bekliyor, Hesaplanıyor, Tamamlandı, Kısmi veri,
  Güncelliğini kaybetmiş, Başarısız, Veri mevcut değil.
- **Toplu işlem:** Varsayılan dry-run; yalnız yerel veri; idempotent.
  24 analiz 5,8–7,8 sn; tekrar çalıştırma 0,38 sn.
- **Sınırlılık: kalıcı kuyruk yok.** Süreç hesaplama sırasında kapanırsa okuma
  anında hesaplama veya toplu işlem kaydı tamamlar. Çok süreçli production
  ortamı için kalıcı kuyruk gerekir.

## 18. Ortak mimari

| Katman | Bileşen |
|---|---|
| Konu ve görünürlük | `LocationSubjectService.loadForViewer`: ilan/proje, sahiplik, onaylı konum, 404 ile gizleme |
| Konumsal | `SpatialQueryService`: koordinat doğrulama, jeodezik mesafe, mahalle poligonu |
| Analiz kaydı | `location_analyses` + `LocationAnalysisService` (durum, tazelik, kilit, bayatlama) |
| Olaylar | `LocationAnalysisEvents` (yayın ve konum değişikliği) |
| Sürüm | `HazardDataVersionService` (`dataVersion` parmak izi) |
| Deprem | `EarthquakeAnalysisService`, `earthquake-score.ts`, `earthquake-analysis.queries.ts` |
| Lisans | `EarthquakePublicationGuard` (production'da 451) |
| Arayüz | `DetailTabs`, analiz etiketleri, deprem paneli, `EarthquakeAnalysisMap`, TanStack Query kancaları |

Güvenli Muhit (FAZ 7) aynı konu, görünürlük, kayıt, olay, sekme ve etiket
katmanlarını kullanacak.

## 19. Arayüz entegrasyonu

- **İlan detayı:** Özellikler / Konum / Açıklama / Deprem Analizi /
  Güvenli Muhit.
- **Proje detayı:** Proje Hakkında / Konut Tipleri / Proje Olanakları / Konum /
  Deprem Analizi / Güvenli Muhit.
- **Sağ kart:** "Deprem tehlikesi" etiketi (backend sınıfı, renk ve yazı) ve
  gri "Güvenli Muhit: Analiz henüz mevcut değil". Etiket ilgili sekmeyi açar.
- **Deprem sekmesi:** skor ve ölçek, yöntem açıklaması, filtreler (yarıçap,
  dönem, büyüklük), dört metrik, iki grafik, etkileşimli harita, teknik tablo,
  atıflar ve sınırlılıklar.
- **Yükleme:** Sayfa açılışında yalnız özet isteği atılır. Ayrıntı, harita ve
  grafikler sekme açılınca tembel yüklenir.
- **Admin:** `/admin/deprem-analizi` ekranında kaynaklar, durum sayıları,
  analiz listesi, inceleme ve yeniden hesaplama.

![İlan deprem sekmesi](docs/figures/faz6-paket3/ilan-deprem-analizi-1440.png)

## 20. Gerçek örnekler

Algoritma `yuva-eq-2.0.1`, referans N = 195.039.

| Konum | DD-2 PGA (g) | Puan | Sınıf | En yakın fay | Not |
|---|---:|---:|---|---|---|
| İzmir Urla (ilan) | 0,4547 | 88,90 | Çok yüksek | Yağcılar Fayı 7,4 km | 25 km / 30 yılda 4.917 deprem; en büyüğü M 5,9 (2005) |
| Antalya Döşemealtı (ilan) | 0,2565 | 48,49 | Orta | Söğütçük Fayı 20,9 km | |
| Ankara Çankaya (ilan) | 0,1479 | 14,86 | Çok düşük | Yapracık Fayı 7,6 km | |
| Konya Karatay (ilan) | 0,1320 | 11,17 | Çok düşük | Konya Fayı 6,5 km | 50 km'de M 5,1 (2021) |
| İstanbul Fatih (nokta) | 0,4030 | 82,55 | Çok yüksek | KAF Zonu 17,3 km | |
| Erzincan (nokta) | 0,6009 | 96,07 | Çok yüksek | KAF Zonu 2,0 km | |
| Kahramanmaraş (nokta) | 0,3838 | 79,13 | Yüksek | Kahramanmaraş FZ 0,3 km | 2023 Mw 7,7 depremi 34,7 km'de |
| Karaman (nokta) | 0,1037 | 5,22 | Çok düşük | Hotamış FZ 24,4 km | |

Kahramanmaraş'ın "Yüksek" çıkması, puanın geçmiş depremleri değil
**olasılıksal tasarım tehlikesini** ölçmesinin bilinçli sonucudur. Geçmiş
depremler ayrıca gösterilir.

## 21. Doğrulama

| Test | Sonuç |
|---|---|
| Skor birim testleri (eşitlik, sınırlar, monotonluk, eksik veri, bağımsızlık) | 9/9 |
| Bilinen değer (E2E fikstürü: PGA 0,32, 31/100 örnek altında) | Puan 31, Düşük |
| TDTH enterpolasyonu ve resmî servis | Medyan %0,32 hata |
| En yakın fay ve kaba kuvvet | 207/207 |
| Geçmiş kapsamı ve bağımsız SQL (Urla) | 180/180 ve 4.917/4.917 |
| Filtreler skoru değiştirmiyor | E2E + tarayıcı |
| API birim (tümü) | 30 paket, 249/249 |
| Tam E2E (yalnız `emlak_test`) | 18 paket, 211/211 |
| Web typecheck/lint/build, API build, Docker | Geçti |
| Duyarlı tasarım 320–1920 px | Taşma yok (2 taşma bulunup düzeltildi) |

## 22. Performans

| Ölçüm | Değer |
|---|---|
| İlk hesaplama (24 analiz) | medyan 159 ms, maks 733 ms |
| Kayıtlı özet okuma | 12–25 ms |
| Deprem sekmesi istekleri | `details` 20 ms, `map` ≈ 0,55 sn, `history` 54–300 ms (en ağır kapsam 0,73 sn) |
| Soğuk başlangıç | Konteyner yeniden başladıktan sonraki ilk `history` 5,8 sn (tek seferlik) |
| İlk sayfa yüklemesi | 1 analiz isteği; panel parçası 9,1 kB gzip (tembel) |

## 23. Güvenlik

- Eski `/hazards/properties/:id` kimlik doğrulamasız çalışıyor ve taslak ile
  silinmiş ilanların konumunu sızdırıyordu. **Kapatıldı.**
- Tüm deprem uçları (özet, `details`, `map`, `status`, `history`) merkezî
  görünürlük kuralını kullanır. Şu durumlarda anonim kullanıcıya ve başka
  kullanıcılara 404 döner:
  - taslak, pasif veya silinmiş;
  - moderasyonla engellenmiş;
  - sahibi pasif kullanıcı veya askıya alınmış profil;
  - konumu onaylanmamış.

  Var olmayan ve gizli kayıt aynı cevabı verir.
- Admin uçları JWT + ADMIN rolü ister. E2E: anonim 401, USER 403, ADMIN 200.
- Hata ayrıntıları yalnız sahip ve ADMIN'e gösterilir.
- Production lisans koruması: izin bayrağı yoksa 451.
- Admin parolası hiçbir aşamada girilmedi.

## 24. Arayüz görüntüleri

| Görünüm | Dosya |
|---|---|
| İlan, Özellikler ve analiz etiketleri | `docs/figures/faz6-paket3/ilan-ozellikler-1440.png` |
| İlan, Deprem Analizi (varsayılan kapsam) | `docs/figures/faz6-paket3/ilan-deprem-analizi-1440.png` |
| İlan, filtre 25 km / 30 yıl / tümü | `docs/figures/faz6-paket3/ilan-deprem-filtre-25km-30yil-1440.png` |
| İlan, Güvenli Muhit (nötr) | `docs/figures/faz6-paket3/ilan-guvenli-muhit-1440.png` |
| Proje, Hakkında / Konut Tipleri / Olanaklar / Deprem | `docs/figures/faz6-paket3/proje-*.png` |
| EDA grafikleri | `docs/figures/faz6-paket1/*.svg` |

## 25. Sınırlılıklar

1. **Tehlike, risk değildir.** Bina dayanımı, zemin, yapı yaşı veya hasar
   değerlendirilmez. Güvenlik garantisi değildir.
2. **Referans kaya zemin** (Vs30 = 760 m/s). Zemin büyütmesi uygulanmadı.
3. **Olasılık veya tahmin yok.**
4. **Göreli ölçü:** Yalnız Türkiye kara alanına göre sıradır. Sınıflar resmî
   değildir.
5. **Enterpolasyon hatası:** maks %3,5. Sınıf sınırına çok yakın noktalarda
   sınıf değişebilir.
6. **Katalog:**
   - Tamlık zamanla değişir.
   - Büyüklük türleri birbirine dönüştürülmedi.
   - 21 belirsiz eşleşme olası çift sayımdır (%0,005).
   - Sabit derinlikler var.
   - USGS setinde bazı büyük olaylar eksik (ör. 1999 İzmit).
7. **Fay verisi:**
   - Kod lejantı yok.
   - Mesafe yüzey izine göredir.
   - Numarasız faylar ada göre gruplanır.
8. **Mahalle eşleşmesi:** 24 analizin 15'inde katalog mahallesi ile poligon
   mahallesi farklı (6 aynı, 3 sınır yok). **FAZ 7 Paket 1'e devredildi.**
9. **Kalıcı kuyruk yok** (§17).
10. **Soğuk başlangıç** gecikmesi (§22).

## 26. Kaynaklar ve lisanslar

| Veri | Lisans durumu |
|---|---|
| AFAD TDTH-2018 | **Yayın izni alınmadı.** Yalnız yerel geliştirme |
| AFAD deprem kataloğu | Kullanım koşulları doğrulanmadı. Yalnız yerel geliştirme |
| MTA Diri Fay Haritası 2026 | **Yayın izni alınmadı.** Atıf: Elmacı vd., 2026, MTA Özel Yayın Serisi-60 |
| USGS | Kamu malı; "Earthquake data courtesy of the U.S. Geological Survey" |
| geoBoundaries ADM0 | CC BY-SA 2.0; türetilmiş dağılım yalnız yerel veritabanında |
| OpenStreetMap / Geoapify karoları | Haritada atıf gösterilir |

Alınan önlemler:

- Ham ve türetilmiş veri Git'e eklenmedi.
- Production'da 451 koruması var.
- Atıflar her yanıtta ve arayüzde gösteriliyor.

**Sistem production'a hazır değildir.**

Kaynak belgeler:

- Akkar, S. vd. (2014). *Türkiye Sismik Tehlike Haritasının Güncellenmesi*,
  UDAP-Ç-13-06, AFAD.
- AFAD Türkiye Deprem Tehlike Haritaları, https://tdth.afad.gov.tr
- USGS FDSN Event Web Service, https://earthquake.usgs.gov/fdsnws/event/1/
- Elmacı, H. vd. (2026). Türkiye Diri Fay Haritası, MTA.
- geoBoundaries, https://www.geoboundaries.org

## 27. FAZ 7'de yeniden kullanım

FAZ 7'ye (Güvenli Muhit, Konya pilotu) **başlanmadı.** Hazır olanlar:

- **Backend:**
  - `LocationSubjectService` ve `SpatialQueryService`.
  - `location_analyses` (yeni analiz türü eklenecek).
  - Olaylar, tazelik ve kilit kalıbı; toplu işlem kalıbı.
  - Eşit alanlı referans ve yüzdelik sıra kalıbı.
  - Admin liste kalıbı.
- **Frontend:**
  - Sekme yapısı ve `?sekme=guvenli-muhit`.
  - Gri `NeighborhoodSummaryLabel` ve nötr `NeighborhoodAnalysisPanel`
    (gerçek sonuca bağlanacak).
  - Tek durum karar fonksiyonu kalıbı; TanStack Query anahtar ve yoklama
    kalıbı; harita altyapısı.
- **Açık işler (FAZ 7 Paket 1):**
  - Mahalle eşleşme farklarının (15/24) incelenmesi.
  - Konya pilot verisinin ön işlemesi.
- **Kapsam dışı bırakılanlar:** Güvenli Muhit skoru, K-Means ve sınıflandırma.
  Bu FAZ'da sahte puan üretilmedi.
