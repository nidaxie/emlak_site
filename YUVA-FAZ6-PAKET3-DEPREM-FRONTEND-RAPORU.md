# YUVA — FAZ 6 / Paket 3: Sekmeli İlan ve Proje Detayları, Deprem Analizi Arayüzü

**Tarih:** 18.12.2026 · **Branch:** `feature/deprem-guvenli-muhit` (HEAD `d877c0d`) ·
**Durum:** commit, push veya merge **yapılmadı**.

Bu paket, Paket 2'de kurulan deprem analiz motorunu kullanıcı arayüzüne bağlar:

- İlan ve proje detay sayfaları sekmeli yapıya geçirildi.
- Sağdaki fiyat/iletişim kartına iki analiz etiketi eklendi.
- Deprem Analizi sekmesi; skor, yöntem açıklaması, filtrelenebilir geçmiş deprem
  istatistikleri, grafikler, etkileşimli harita ve teknik ayrıntıları içerir.
- Admin paneline deprem analizi yönetimi eklendi.
- Production için lisans koruması (HTTP 451) eklendi.

Güvenli Muhit için yalnız boş sekme ve nötr etiket hazırlandı; **hiçbir puan
üretilmedi**. FAZ 7'ye başlanmadı.

---

## 1. Başlangıç denetimi (§2)

Değerler canlı sistemden (dev `emlak` veritabanı ve 3002'deki Docker API)
okundu.

| Gösterge | Beklenen | Ölçülen |
|---|---|---|
| Tekil deprem olayı | 401.133 | 401.133 (405.704 kaynak kaydı) |
| Fay segmenti | 12.965 | 12.965 |
| TDTH noktası × parametre | 14.036 × 16 | 14.036 × 16 = 224.576 |
| Referans örneği / aralık / yöntem | 195.039 / 2 km / Percentile Rank | 195.039 / 2.000 m / `TR-ADM0-LAEA-2KM-TDTH2018-DD2-PGA-v1` |
| Algoritma | 2.0.1 | `yuva-eq-2.0.1`, veri sürümü `dv-16108ae0ade2e071` |
| Analiz | 24 | 24, hepsi COMPLETED |
| API birim testi / E2E (Paket 2 sonu) | 246 / 209 | 246 / 209 |

Diğer başlangıç kayıtları:

- **Git:** 46 değişiklik satırı (`.venv` hariç).
- **Disk:** 6.028.881.920 bayt boş.
- **Dev veri:** 19 ilan (18 onaylı konumlu), 6 proje, 19 kullanıcı (ADMIN 1,
  AGENT 3, CONSTRUCTION_COMPANY 3, CONTRACTOR 3, USER 9), 9 favori,
  12.091 mahalle sınırı, 0 mahalle analizi.
- **Parmak izi:** Paket 2 sonuna göre yalnız `auth_sessions` 45 → 48 arttı
  (kullanıcının kendi girişleri).

## 2. Eski ve yeni yapı

| | Eski | Yeni |
|---|---|---|
| İlan detayı | Galerinin altında alt alta: "Öne çıkan özellikler", "Açıklama", "Konum" | Galerinin altında 5 sekme: **Özellikler** (varsayılan), Konum, Açıklama, Deprem Analizi, Güvenli Muhit |
| Proje detayı | Alt alta: Proje hakkında, Konut tipleri, Proje olanakları, Konum | 6 sekme: **Proje Hakkında** (varsayılan), Konut Tipleri, Proje Olanakları, Konum, Deprem Analizi, Güvenli Muhit |
| Sağ kart | Fiyat, başlık, temel özellikler, sahip/firma, iletişim | Aynı. **Temel özelliklerin altına, sahip/firma bloğunun üstüne** iki etiket eklendi: "Deprem tehlikesi" ve "Güvenli Muhit" |
| Admin deprem ekranı | `admin-earthquake-analysis.tsx` hiçbir rotaya bağlı değildi. Eski `/hazards/properties/:id` cevabını ve DBSCAN kümelerini gösteriyordu | `/admin/deprem-analizi`: Paket 2 motoruna bağlı, sade bir yönetim ekranı |

**Korunanlar:** galeri ve lightbox, küçük resimler, başlık, fiyat, konum özeti,
temel özellikler, sahip ve firma bilgisi, telefon/WhatsApp/e-posta, favori
düğmeleri, paylaşma, ilgili projeler, navbar ve footer. Arsa (LAND) ilanındaki
tipe özel alan filtresi aynen duruyor; tarayıcıda arsa ilanında oda/kat alanları
görünmedi. Açıklama `whitespace-pre-line` ile satır sonlarını koruyor.

**Neden sekme:** Deprem analizi uzun bir içerik (skor, filtreler, iki grafik,
harita, teknik tablo). Bunu mevcut bölümlerin altına eklemek sayfayı çok
uzatırdı. Sekmeler ayrıca yalnız açılan içeriğin yüklenmesini sağlıyor (§7).

**Masaüstü düzeni değişmedi.** Izgara oranı (`1.45fr / .8fr`) ve yapışkan sağ
kart aynı. Sağ kart `lg:row-span-2` ile galeri ve sekme satırlarını birlikte
kapsıyor. DOM sırası galeri → kart → sekmeler olduğu için mobilde istenen sıra
kendiliğinden oluşuyor.

## 3. Ortak bileşenler (§7)

Hepsi `apps/web/src/components/analysis/` altında. Güvenli Muhit aynı parçaları
kullanacak.

| Dosya | Görev |
|---|---|
| `detail-tabs.tsx` | `DetailTabs` (Radix Tabs; mevcut bağımlılık), `useDetailTab` (`?sekme=` URL durumu), `openDetailTab` (sekmeyi açar, alana kaydırır, sekme düğmesine odaklanır) |
| `analysis-summary-labels.tsx` | Genel `AnalysisSummaryLabel`; `EarthquakeSummaryLabel`; `NeighborhoodSummaryLabel` (gri, "Analiz henüz mevcut değil") |
| `earthquake-presentation.ts` | Sınıf → renk tonu eşlemesi, Türkçe biçimleyiciler, **tek durum karar fonksiyonu** `earthquakeView` (etiket ve sekme aynı sonucu buradan alır) |
| `earthquake-analysis-tab.tsx` | Paneli tembel yükler; `locationKeyOf` |
| `earthquake-analysis-panel.tsx` | Skor kartı, yöntem, filtreler, metrikler, grafikler, harita, teknik ayrıntılar |
| `earthquake-charts.tsx` | Yıllık ve büyüklük çubuk grafikleri (recharts; mevcut bağımlılık) ve her birinin erişilebilir tablosu |
| `neighborhood-analysis-panel.tsx` | Güvenli Muhit sekmesi: "Güvenli Muhit analizi henüz mevcut değil." Puan, sınıf, K-Means veya algoritma yok |
| `components/location/leaflet-maps.tsx` → `EarthquakeAnalysisMap` | Konum haritasıyla aynı karo katmanı, işaretçi ve `SizeWatcher` |
| `hooks/use-earthquake-analysis.ts`, `services/earthquake-analysis.ts` | TanStack Query kancaları ve API istemcisi |

Yeni bağımlılık eklenmedi. `LocationViewSection`'a yalnız isteğe bağlı bir
`className` prop'u eklendi; sekme içinde üst boşluk kaldırıldı.

## 4. Sağ kart etiketleri (§5)

- **Veri:** Yalnız özet ucu (`GET /hazards/{properties|projects}/:id/earthquake-analysis`).
  Sınıf backend'den gelir; frontend sınıflandırma yapmaz.
- **Sonuç gösterme koşulu:** durum COMPLETED veya PARTIAL, `fresh = true`, skor
  ve sınıf var. Aksi hâlde nötr gri metin gösterilir. Bayat veya geçersiz
  analizden olumlu etiket çıkmaz.
- **Renkler** (Paket 2 sınıflarıyla birebir):

  | Sınıf | Metin | Renk |
  |---|---|---|
  | VERY_LOW | Göreli olarak çok düşük | Yeşil `#3f8f5a` |
  | LOW | Göreli olarak düşük | Açık yeşil `#8db657` |
  | MODERATE | Göreli olarak orta | Sarı `#e0b43a` |
  | HIGH | Göreli olarak yüksek | Turuncu `#e0823a` |
  | VERY_HIGH | Göreli olarak çok yüksek | Kırmızı `#cc4b3c` |
  | Veri yok, hata, bekleme | Durum metni | Gri |

- Renk tek başına bilgi taşımaz: sınıf her zaman yazıyla da yazılır, puan
  "88,9 / 100" olarak eklenir.
- "Depreme güvenli", "dayanıklı" veya "risksiz" ifadeleri hiçbir yerde
  kullanılmıyor. Panelde açıkça "bir güvenlik garantisi değildir" yazıyor.
- **Gezinme:** Etikete tıklanınca ilgili sekme açılır, sekme alanına kaydırılır
  (hareket azaltma tercihine uyulur) ve odak sekme düğmesine taşınır.
  Tarayıcıda doğrulandı: URL `?sekme=deprem`, odak `property-detail:deprem`.
- **Tutarlılık:** Etiket ve sekme aynı `earthquakeView` fonksiyonunu ve aynı
  TanStack Query önbelleğini kullanır. Tarayıcıda ikisi de
  "Göreli olarak çok yüksek / 88,9" gösterdi.
- **Güvenli Muhit etiketi:** Sabit gri "Analiz henüz mevcut değil".

## 5. Deprem Analizi sekmesi (§6)

![İlan deprem sekmesi](docs/figures/faz6-paket3/ilan-deprem-analizi-1440.png)

**Skor kartı:**

- 0–100 skor, sınıf rozeti ve beş renkli ölçek üzerinde işaretçi.
- Yüzdelik cümlesi: "Türkiye kara alanının %88,9 oranındaki kısmında AFAD DD-2
  PGA değeri bu ilanın konumundakinden düşüktür."
- PGA, referans nokta sayısı ve "YUVA göreli sınıfı (resmî değil)".
- Analiz tarihi.

**"Bu skor nasıl hesaplanıyor?"** (açılır kapanır bölüm). Değerler API'nin
meta verisinden okunur, sabit yazılmaz:

- Yalnız DD-2 PGA kullanılır (475 yıl; Vs30 = 760 m/s).
- 195.039 eşit alanlı nokta ve 2 km aralık (`reference.sampleCount`,
  `gridSpacingM`).
- Percentile Rank formülü (`relativeHazard.formula`) ve below/total sayıları.
- Fay uzaklığı ve geçmiş depremler skora girmez; filtreler skoru değiştirmez.
- Sınıflar AFAD'ın resmî sınıflandırması değildir.
- Algoritma, referans ve veri sürümü.

**Metrik kartları** (seçilen kapsama bağlı):

- AFAD DD-2 PGA.
- En yakın diri fay.
- "Son N yıl · R km · M≥X" kapsamında tekil deprem sayısı.
- Aynı kapsamdaki en büyük deprem: büyüklük, tür, tarih, uzaklık, kaynak.

**Filtreler:**

- Yarıçap 10 / 25 / 50 km; dönem 1 / 5 / 10 / 30 yıl; büyüklük Tümü / M≥3 / M≥4 / M≥5.
- Varsayılan 50 km / 10 yıl / M≥3.
- Seçim URL'de tutulur (`yaricap`, `donem`, `buyukluk`); varsayılan değerler
  URL'e yazılmaz.
- Düğmeler `aria-pressed` taşır.

**Grafikler:**

- Yıllık deprem sayısı. Dönemdeki depremsiz yıllar 0 olarak gösterilir; ilk yıl
  kısmi olabilir.
- 0,5'lik büyüklük dağılımı.
- Açılır derinlik dağılımı.
- Her grafiğin "Tablo olarak göster" seçeneği var.
- Tek seri, tek renk (marka birincil rengi); değerler yalnız üzerine gelince
  gösterilir.

**Harita:**

- İlan/proje konumu ve kesikli yarıçap dairesi (seçilen yarıçapa sığdırılır;
  `zoomSnap 0,5`).
- En yakın üç diri fayın 50 km içindeki bölümleri.
- Seçilen kapsamdaki merkez üsleri; nokta boyutu büyüklükle orantılı.
- Katman anahtarları: faylar ve merkez üsleri.
- Açılır pencere: tarih, büyüklük ve türü, derinlik, "İlana/Projeye uzaklık",
  kaynak.
- Haritaya en çok **500** olay çizilir (büyüklüğe göre sıralı). Kesilme
  olduğunda bu açıkça yazılır; sayılar ve grafikler tüm kayıtları kapsar.
- Tüm katalog yüklenmez.
- `preferCanvas` kullanılır.
- Konum sekmesindeki haritadan ayrıdır ama aynı altyapıyı paylaşır.

**Teknik ayrıntılar** (açılır kapanır bölüm):

- DD-1..DD-4 × PGA/PGV/Ss/S1 tablosu ve aşılma olasılıkları.
- Vs30 = 760 notu.
- En yakın 3 fay: ad, en yakın bölüm, MTA fay no, segment sayısı.
- Analiz, algoritma, veri ve TDTH sürümleri.
- Atıflar ve bilimsel sınırlılıklar (API'den).

### 5.1 Senkronize kapsam: yeni salt okunur uç nokta

Kayıtlı analizde yalnız 10/25/50 km birikimli sayılar ve sabit pencereler vardı.
"Seçilen kapsamdaki en büyük deprem" ve kapsam başına büyüklük dağılımı yoktu.
Bu nedenle bir uç nokta eklendi:

`GET /hazards/{properties|projects}/:id/earthquake-analysis/history?radiusKm&years&minMagnitude`

- Değerler whitelist ile doğrulanır: yarıçap 10/25/50, yıl 1/5/10/30,
  büyüklük 0/3/4/5; diğerleri 400 döner.
- Tek SQL sorgusu sayı, en büyük deprem, yıllık/büyüklük/derinlik dağılımları
  ve harita olaylarını birlikte üretir. Kartlar, grafikler ve harita aynı
  yanıttan beslendiği için **yapı gereği aynı kapsamı gösterir**.
- **Salt okunurdur:** skoru değiştirmez ve yeniden hesaplama tetiklemez. E2E:
  dört farklı kapsam isteğinden sonra skor aynı kalıyor, `attempts = 1`.
- Görünürlük kuralları Paket 2'deki `loadForViewer` ile aynıdır (gizli kayıt
  404).
- Dönem bitişi bugün değil, kataloğun son olayıdır (28.11.2026).

**Doğrulama (gerçek veri, İzmir-Urla ilanı):**

| Kapsam | Arayüz | Bağımsız SQL |
|---|---|---|
| 50 km · 10 yıl · M≥3 | 180 deprem, en büyük M 4,9 (MW, 04.11.2022, 39,8 km) | 180, 4,90 |
| 25 km · 30 yıl · tümü | 4.917 deprem, en büyük M 5,9 (MD, 20.10.2005, 22,1 km) | 4.917, 5,90 |

- Filtre değişince skor 88,9'da sabit kaldı.
- 2005 olayı Urla–Seferihisar depremiyle uyumludur.
- Varsayılan kapsamın sayısı, kayıtlı analizdeki 50 km / 10 yıl
  `comparableTotal` değeriyle E2E'de eşit çıkıyor.

![Filtre değişimi](docs/figures/faz6-paket3/ilan-deprem-filtre-25km-30yil-1440.png)

## 6. Durumların gösterimi (§9)

Tek kaynak: `earthquakeView`.

| API durumu | Gösterilen |
|---|---|
| PENDING | Analiz hazırlanıyor (gri; 5 sn arayla yoklama) |
| RUNNING | Analiz hesaplanıyor (yükleniyor simgesi) |
| COMPLETED | Sonuç |
| PARTIAL, skor var | Sonuç + "Bazı destekleyici veriler eksik (kısmi veri)" |
| PARTIAL, skor yok | "Kısmi veri" mesajı (puan gösterilmez) |
| NO_DATA + LOCATION_NOT_CONFIRMED | Doğrulanmış konum gerekli |
| NO_DATA (diğer) | Bu konum için analiz mevcut değil |
| STALE veya `fresh=false` | Analiz güncelleniyor |
| FAILED | Analiz şu anda görüntülenemiyor |
| Ağ/sunucu hatası | Analiz şu anda görüntülenemiyor (sayfanın geri kalanı çalışır) |
| 451 (lisans koruması) | Analiz mevcut değil, yayın izni notu |

- Eksik skor hiçbir durumda 0 olarak gösterilmez.
- Yoklama en çok 24 kez yapılır.
- 4xx ve 451 yanıtları yeniden denenmez.

## 7. Performans, önbellek ve tembel yükleme

**Ağ isteği sayıları** (tarayıcı, `performance` kayıtları):

| Durum | `/hazards` isteği |
|---|---|
| İlan veya proje sayfası açıldı (varsayılan sekme) | **1** (özet) |
| Deprem sekmesi açıldı | +3 (`details`, `history`, `map`). Özet önbellekten gelir |
| Filtre değişti | +1 (`history`) |
| Konum / Açıklama / Güvenli Muhit sekmeleri | 0 |

- Radix, etkin olmayan sekmenin içeriğini DOM'a bağlamaz; bu sekmeler istek
  atmaz.
- **Tembel parçalar** (`vite build`):
  - `earthquake-analysis-panel` 56,7 kB (gzip 9,1 kB)
  - `leaflet-maps` 10,9 kB
  - `admin-earthquake-analysis` 29,2 kB

  İlk sayfa yüklemesinde panel parçası indirilmedi. Ana `index` parçasının
  1,59 MB boyut uyarısı önceden vardı.
- **Önbellek:** TanStack Query anahtarı
  `['earthquake-analysis', viewer, kind, id, 'lat,lon', …]`.
  - Konum değişince eski analiz farklı anahtarda kalır ve gösterilmez.
  - Kapsam değişirken önceki veri soluk gösterilir ve "Seçilen kapsam
    yükleniyor…" yazılır.
- **Yeniden hesaplama yok:** Sekmeleri açmak hesaplama tetiklemedi.
  `location_analyses` tablosunun içerik özeti Paket 3 başı ve sonunda birebir
  aynı.
- **Gizli sekmede Leaflet:** Harita yalnız sekme açıkken bağlanır; ayrıca
  `SizeWatcher` (ResizeObserver → `invalidateSize`) kullanılır.

**Süreler** (Docker, 3002, sıcak):

| Uç nokta | Süre | Boyut |
|---|---|---|
| Özet | 13 ms | <1 kB |
| `details` | 20 ms | 15 kB |
| `map` | 551 ms | 115 kB |
| `history` 50 km / 10 yıl / M≥3 | 54–300 ms (yeni konumlar), 69 ms (tekrar) | 39 kB |
| `history` 50 km / 30 yıl / tümü (en ağır kapsam, Urla) | 729 ms | 107 kB |

- **Soğuk başlangıç:** API konteyneri yeniden başladıktan sonraki **ilk**
  `history` isteği 5,8 sn sürdü. Aynı sorgunun planı 58 ms (EXPLAIN ANALYZE;
  bitmap, kısmi GiST + zaman + büyüklük indeksleri). Daha önce açılmamış başka
  ilanlarda süre 54–300 ms. Bu tek seferlik bir ısınma maliyeti; kalıcı bir
  sorun olarak görülmedi ama raporlanıyor.

## 8. Duyarlı tasarım ve erişilebilirlik (§8)

Tarayıcı panelinde viewport emülasyonuyla ölçüldü. İlan ve proje sayfalarında
Deprem sekmesi ve tüm açılır bölümler açık.

| Genişlik | Yatay taşma | Sıra (mobil) | Sekme başlığı kesik | Sekme listesi |
|---|---|---|---|---|
| 320 | Yok (belge = 320) | Galeri → kart → etiketler → sekmeler | Hayır | Yatay kaydırılabilir |
| 390 | Yok | Aynı | Hayır | Kaydırılabilir |
| 768 | Yok | Aynı | Hayır | Kaydırılabilir (proje, 6 sekme) |
| 1024 | Yok | İki sütun | Hayır | Sığıyor |
| 1440 | Yok | İki sütun | Hayır | Sığıyor |
| 1920 | Yok | İki sütun | Hayır | Sığıyor |

**Test sırasında bulunup düzeltilenler:**

1. 320 px'te teknik ayrıntılar açılınca, 420 px'lik TDTH tablosu ızgara
   öğesini genişletiyor ve sayfa 457 px'e taşıyordu.
   Düzeltme: `min-w-0` eklendi; tablo kendi kaydırma alanında kalıyor.
2. 320 px'te uzun ilan fiyatı ("₺15.800.000,00", `text-4xl`) kartı 14 px
   taşırıyordu. **Bu taşma Paket 3'ten önce de vardı.** Düzeltme: küçük
   ekranda `text-3xl`, `sm` ve üstünde eski boyut; masaüstü değişmedi.
3. Sekme alt çizgisi (`-1px`) sekme listesinde gereksiz bir dikey kaydırma
   çubuğu oluşturuyordu. Düzeltme: `overflow-y: hidden`, alt çizgi 0'a
   taşındı.
4. Harita tam sayı zoom'a yuvarlandığı için daire haritayı doldurmuyordu.
   Düzeltme: `zoomSnap 0,5`.

**Erişilebilirlik:**

- Radix `tablist` / `tab` / `tabpanel`; `aria-labelledby` bağlantısı
  doğrulandı.
- Ok tuşları, Home ve End destekleniyor. Tarayıcıda ArrowRight ile Konum'a,
  End ile Güvenli Muhit'e geçildi; URL de güncellendi.
- Görünür odak halkaları var.
- Renk tek başına bilgi taşımıyor.
- Grafiklerin tablo karşılığı var.
- Skor ölçeği `role="img"` ve metinsel açıklama taşıyor.
- Durum mesajları `role="status"`, kapsam metni `aria-live="polite"`.
- Sekme durumu URL'de (`?sekme=`) ve `replace` ile yazılıyor; geçmiş kaydı
  şişmiyor.

**Sınırlılık:** Radix sekmeleri gerçek fare/klavye olayıyla değişir;
programatik `element.click()` sekmeyi değiştirmez. Kullanıcıyı etkilemez, ama
otomasyon testlerinde gerçek tıklama gerekir.

## 9. Admin deprem yönetimi (§10)

`/admin/deprem-analizi` (yan menüde "Deprem Analizi"). `RequireRole ADMIN` ve
backend'de `JwtAuthGuard + RolesGuard + @Roles(ADMIN)` ile korunur.

İçerik:

- Durum sayıları: toplam, güncel, güncelliğini kaybetmiş, başarısız.
- Veri kaynakları ve sürümler (`/hazards/sources`): algoritma, veri sürümü,
  referans, tekil olay sayısı, katalog aralığı, son ön işleme, fay segmenti,
  kaynak tablosu ve lisans notu.
- Yeniden hesaplama: önce "Kontrol et" (dry-run), sonra uygulama. Satır bazında
  zorunlu yeniden hesaplama.
- **Yeni** `GET /hazards/admin/earthquake-analysis/analyses`: tür ve durum
  filtreli, sayfalı liste. Satırlarda başlık, il/ilçe, etkin durum, skor, PGA,
  sürümler, deneme sayısı ve hata var.
- Satırdan "İncele": aynı ortak deprem paneli açılır.

Bilinçli olarak yapılmayanlar:

- Pasta grafik veya gösterge paneli eklenmedi.
- Bağlanmamış `admin-earthquake-sync.tsx` dış kaynaktan veri yazdığı için
  bağlanmadı.
- Eski bileşen (FAZ 5, DBSCAN) yeni ekranla değiştirildi.

**Doğrulama:**

- E2E: liste ucu anonim istekte 401, USER 403, ADMIN 200; geçersiz durum
  değeri 400.
- Web typecheck, lint ve build geçti.
- **Tarayıcıda admin arayüzü doğrulanmadı.** Tarayıcıda oturum yok ve admin
  parolası kurala uygun olarak girilmedi. Kullanıcının giriş yapması gerekiyor.

## 10. Güvenlik ve lisans (§11)

**Görünürlük.** Yeni `history` uç noktası, ilan ve proje görünürlük E2E
listelerine eklendi. Taslak, pasif, silinmiş, moderasyonla engellenmiş, sahibi
pasif kullanıcı ve askıya alınmış profil durumlarında anonim istek ve başka
kullanıcılar için 404 döner (özet, `details`, `map`, `status`, `history`).
Sahip ve ADMIN görebilir.

**Yayın koruması (yeni):**

- `EarthquakePublicationGuard`, tüm `/hazards` deprem uçlarına (eski uç dahil)
  eklendi.
- `NODE_ENV=production` iken `EARTHQUAKE_DATA_PUBLICATION_APPROVED=true`
  tanımlı değilse **451** `EARTHQUAKE_DATA_NOT_LICENSED` döner.
- Geliştirme ve yerel Docker (NODE_ENV development) etkilenmez.
- 3 birim testi var.
- `.env.example` içinde bayrak `false` olarak belgelendi.
- Arayüz 451'i "yayın izni bulunmuyor" durumu olarak gösterir.

**Lisans durumu:**

- AFAD TDTH ve MTA izinleri alınmadı.
- Atıflar her yanıtta ve teknik bölümde gösteriliyor.
- Ham veri (`yuvaveriler/raw/`) ve türetilmiş çıktılar `.gitignore` ile
  dışarıda; doğrulama: `git check-ignore` → `yuvaveriler/.gitignore:8:/raw/`.
- **Production'a hazır değil.**

Deprem analizi Türkiye geneline açıktır. Güvenli Muhit ise FAZ 7'de Konya
pilotu olacaktır.

## 11. Testler (§12)

| Kontrol | Sonuç |
|---|---|
| API birim | 30 paket, **249/249** (246 + 3 lisans koruması) |
| E2E deprem paketi | 19/19 (yeni: kapsamlı geçmiş, admin listesi, `history` görünürlüğü) |
| Tam E2E (yalnız `emlak_test`) | **211/211** (§11.1) |
| API lint (hazards) / build | Temiz / geçti |
| Web typecheck / lint (tüm `src`) / build | Geçti (sourcemap ve chunk boyutu uyarıları önceden vardı) |
| `prisma validate` / `migrate status` (dev) | Geçerli / 29 migration, şema güncel; bu pakette yeni migration yok |
| Docker | api ve web imajları yeniden derlendi; `up -d` ile ikisi de healthy; postgres volume ve portlar (5433, 3002) değişmedi |
| Gerçek tarayıcı (localhost:3002) | USER (Konya arsa, Karatay işyeri), AGENT, CONTRACTOR (Urla villa) ve CONSTRUCTION_COMPANY (Çankaya ofis) ilanları; CONSTRUCTION_COMPANY (Natura Selçuklu, Mavera) ve CONTRACTOR (Ege Bahçe) projeleri; sekmeler, etiketler, klavye, URL durumu, filtreler, harita, kat planı görüntüleyicisi (aç/Esc), altı genişlik |

Tarayıcıda görülen sınıflar Paket 2 tablolarıyla uyumlu: Urla 88,9 ve
89,41 (Çok yüksek), Çankaya 14,86 ve 14,76 (Çok düşük), Konya 11,27 ve diğerleri
(Çok düşük).

**Konsol:** Yalnız anonim ziyaretçinin `/auth/refresh` 401 yanıtları var. Bu
mevcut ve beklenen davranış; deprem veya sekme kodundan hata yok.

**Yayın ve konum değişikliği akışları:** Yayında analiz oluşması, konum
değişince STALE olması ve yeniden hesaplama E2E ile doğrulandı (Paket 2
testleri, bu pakette yeniden geçti). Arayüz, konumu sorgu anahtarına katarak
eski sonucu göstermiyor.

**Tarayıcıda yapılmayanlar:**

- Favori ekleme/çıkarma ve oturum gerektiren akışlar (oturum açılmadı). Favori
  düğmeleri ve iletişim blokları değişmeden yerinde duruyor; favori akışları
  E2E'de geçiyor.
- Admin arayüzü (§9).

### 11.1 Tam E2E

- **İlk çalıştırma:** Docker imaj derlemesiyle aynı anda koştu. 211 testin
  209'u geçti; `admin-users` dosyasındaki 2 test **5 sn zaman aşımı** verdi.
  Dosya tek başına tekrar koşulunca 12/12 geçti.
- **Sistem boştayken yeniden tam çalıştırma:** 18 paket, **211/211 geçti** (142 sn). Paket 2 sonundaki 209 teste bu paketteki 2 yeni test eklendi.

## 12. Geliştirme verisinin korunması

- Tam içerik parmak izi (36 tablo) Paket 3 başıyla aynı. Tek fark
  `auth_sessions` 48 → 49 (ben oturum açmadım; kullanıcı girişi).
- `location_analyses` içerik özeti aynı (`a147ca89…`).
- Güvenli Muhit verisi korunuyor: `neighborhood_boundaries` 12.091,
  `neighborhood_pois` 197.255, `neighborhood_analyses` 0.
- Deprem verisi korunuyor: 405.704 / 401.133 olay, 12.965 fay.
- Ham veri dosyaları değiştirilmedi. Migration, reset veya volume silme
  yapılmadı.
- **Disk:** başta 6.028.881.920, sonda 6.023.340.032 bayt boş (≈5,5 MB fark:
  ekran görüntüleri ve derleme önbelleği).
- E2E yazmaları yalnız `emlak_test` veritabanında yapıldı.

## 13. Değiştirilen ve eklenen dosyalar (Paket 3)

**API:**

- `hazards.controller.ts`: `history` ve admin liste uçları; yayın koruması.
- `earthquake-analysis.service.ts`: `getHistory`, `adminList`.
- `earthquake-analysis.queries.ts`: `historyScopeSql`.
- Yeni: `dto/earthquake-history-query.dto.ts`, `dto/list-earthquake-analyses.dto.ts`,
  `earthquake-publication.guard.ts`, `earthquake-publication.guard.spec.ts`.
- `test/earthquake-analysis.e2e-spec.ts`: 2 yeni test ve görünürlük URL'leri.

**Web:**

- `App.tsx`: ilan detayı sekmeleri, etiketler, admin rotası, fiyat boyutu.
- `components/public/project-detail-page.tsx`: proje sekmeleri ve etiketler.
- `components/admin/admin-earthquake-analysis.tsx` (yeniden yazıldı),
  `admin-shell.tsx` (menü).
- `components/location/leaflet-maps.tsx` (`EarthquakeAnalysisMap`),
  `location-view-section.tsx` (`className`).
- Yeni klasör `components/analysis/` (7 dosya).
- Yeni `hooks/use-earthquake-analysis.ts`, `services/earthquake-analysis.ts`.
- `types/api.ts`, `index.css`.

**Belgeler:**

- `docs/api-endpoints.md`, `docs/frontend-integration.md`,
  `docs/frontend-types.ts`.
- `.env.example`.
- `docs/figures/faz6-paket3/` (8 ekran görüntüsü, 1440 px).

**Ekran görüntüleri:** "Önce" görüntüsü üretilemedi. Eski sürüm çalışır
durumda değildi ve git geçmişi/çalışma ağacı değiştirilmeden eski imaj
derlenemezdi. Eski yapı §2'de metinle tarif edildi. Başsız Edge 390 px'lik
pencereyi doğru çizemediği için mobil görüntüler rapora konmadı; mobil sonuçlar
§8'deki ölçümlere dayanır.

| Görüntü | Dosya |
|---|---|
| İlan, Özellikler | ![](docs/figures/faz6-paket3/ilan-ozellikler-1440.png) |
| İlan, Güvenli Muhit | ![](docs/figures/faz6-paket3/ilan-guvenli-muhit-1440.png) |
| Proje, Hakkında | ![](docs/figures/faz6-paket3/proje-hakkinda-1440.png) |
| Proje, Konut Tipleri | ![](docs/figures/faz6-paket3/proje-konut-tipleri-1440.png) |
| Proje, Olanaklar | ![](docs/figures/faz6-paket3/proje-olanaklar-1440.png) |
| Proje, Deprem Analizi | ![](docs/figures/faz6-paket3/proje-deprem-analizi-1440.png) |

## 14. FAZ 7 hazırlığı

Güvenli Muhit, kod değiştirmeden şu parçaları kullanabilir:

- Sekme ve etiket iskeleti (`NeighborhoodSummaryLabel` ve
  `NeighborhoodAnalysisPanel` gerçek veriye bağlanacak).
- `openDetailTab` gezintisi.
- `earthquakeView` benzeri tek durum karar fonksiyonu kalıbı.
- Sorgu anahtarı ve yoklama kalıbı.
- Harita altyapısı.
- Admin liste kalıbı.

**Açık iş (FAZ 7 Paket 1):** Dev'deki 24 analizin 15'inde katalog mahallesi ile
poligon mahallesi farklı (6 eşleşen, 3 sınırı yok). Bu pakette düzeltilmedi.

**Bilinen sınırlılık:** Kalıcı iş kuyruğu yok (süreç içi olaylar). Okuma
anında hesaplama ve toplu işlem bunu telafi ediyor.

## 15. Durum listesi

| Madde | Durum | Not |
|---|---|---|
| PROPERTY DETAIL TABS | PASS | 5 sekme, URL durumu, klavye |
| PROJECT DETAIL TABS | PASS | 6 sekme |
| EXISTING PROPERTY FEATURES PRESERVED | PASS | LAND filtresi ve açıklama satır sonları doğrulandı |
| EXISTING PROJECT FEATURES PRESERVED | PASS | Hakkında, tipler, olanaklar, konum, paylaşma, ilgili projeler |
| GALLERY AND FLOOR PLANS PRESERVED | PASS | Galeri ve kat planı görüntüleyicisi (aç/Esc) |
| CONTACT AND FAVORITES PRESERVED | PASS | Bloklar değişmedi; favori E2E geçti. Tarayıcıda oturumla favori denenmedi |
| SHARED TAB COMPONENTS | PASS | |
| SHARED ANALYSIS COMPONENTS | PASS | Admin de aynı paneli kullanıyor |
| PROPERTY ANALYSIS SUMMARY LABEL | PASS | |
| PROJECT ANALYSIS SUMMARY LABEL | PASS | |
| ANALYSIS LABEL TAB NAVIGATION | PASS | Sekme, kaydırma, odak |
| NEIGHBORHOOD TAB PREPARATION | PASS | |
| NEIGHBORHOOD LABEL PREPARATION | PASS | |
| NO FAKE NEIGHBORHOOD SCORES | PASS | |
| PROPERTY EARTHQUAKE ANALYSIS UI | PASS | |
| PROJECT EARTHQUAKE ANALYSIS UI | PASS | |
| RELATIVE HAZARD SCORE UI | PASS | |
| SCORE METHODOLOGY EXPLANATION | PASS | Değerler API meta verisinden |
| AFAD PARAMETER DISPLAY | PASS | DD-1..4 × 4 parametre |
| NEAREST FAULT DISPLAY | PASS | |
| HISTORICAL EARTHQUAKE STATISTICS | PASS | Bağımsız SQL ile aynı |
| EARTHQUAKE CHARTS | PASS | |
| INTERACTIVE EARTHQUAKE MAP | PASS | |
| SYNCHRONIZED ANALYSIS FILTERS | PASS | Skor değişmiyor (E2E + tarayıcı) |
| ANALYSIS STATUS HANDLING | PASS | Kodda tüm durumlar; COMPLETED tarayıcıda, diğerleri E2E/API ile. Dev'de PENDING/FAILED örneği olmadığından görsel olarak görülmedi |
| REAL API INTEGRATION | PASS | |
| AUTOMATIC ANALYSIS UPDATE | PASS | E2E (yayın, konum değişikliği) |
| LAZY LOADING AND CACHING | PASS | Sayfa açılışında 1 istek |
| ADMIN HAZARDS MANAGEMENT | PARTIAL | API ve RBAC E2E PASS; arayüz derleniyor; **tarayıcıda admin oturumu ile doğrulanmadı** |
| SCIENTIFIC LIMITATIONS DISPLAY | PASS | |
| DATA ATTRIBUTION | PASS | |
| DATA LICENSING STATUS | BLOCKED | AFAD/MTA izni yok; 451 koruması eklendi |
| PUBLIC VISIBILITY SECURITY | PASS | `history` dahil E2E |
| OWNERSHIP AND RBAC | PASS | |
| RESPONSIVE | PASS | 320–1920; 2 taşma bulunup düzeltildi |
| ACCESSIBILITY | PASS | Otomatik denetim aracı çalıştırılmadı; elle klavye/ARIA kontrolü |
| PERFORMANCE | PASS | Soğuk başlangıçta ilk `history` 5,8 sn (not edildi) |
| REGRESSION | PASS | Tam E2E 211/211; yayın/moderasyon/admin güvenlik testleri dahil |
| UNIT TESTS | PASS | 249/249 |
| E2E TESTS | PASS | 211/211 (yalnız `emlak_test`) |
| BUILD | PASS | |
| DOCKER | PASS | |
| DEVELOPMENT DATA PRESERVED | PASS | |
| NEIGHBORHOOD DATA PRESERVED | PASS | |
| ACADEMIC FINAL REPORT | PASS | `YUVA-FAZ6-DEPREM-ANALIZI-FINAL-RAPORU.md` |
| SHARED INFRASTRUCTURE FOR FAZ 7 | PASS | |
| FAZ 6 PAKET 3 | PARTIAL | Yalnız admin arayüzünün tarayıcı doğrulaması eksik |
| FAZ 6 | PARTIAL | Teknik kapsam tamam; lisans BLOCKED, admin UI tarayıcı doğrulaması bekliyor |
| FAZ 7 PAKET 1 | NOT VERIFIED | Başlanmadı |
| PRODUCTION READINESS | BLOCKED | Lisans izinleri yok; production'a hazır **değil** |
