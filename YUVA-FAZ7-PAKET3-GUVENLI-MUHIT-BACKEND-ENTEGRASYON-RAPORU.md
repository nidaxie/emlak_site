# YUVA – FAZ 7 / Paket 3: Güvenli Muhit Backend Entegrasyonu Raporu

Tarih: 19.12.2026 · Dal: `feature/deprem-guvenli-muhit` (HEAD `fe1c349`, commit yapılmadı)
Mahalle algoritması: `yuva-nbh-access-v1` (değişmedi) · Konum algoritması: `yuva-loc-access-v1` · Veri sürümü: `nbv-49adeab9a3ab2514`

## Özet

- Paket 2'nin sonuçları API'ye bağlandı. 204 mahallenin 204'ü Paket 2 kayıtlarıyla **alan alan aynı**; değişen tek alan veri sürümünün adı. 96 mahallenin endeksi, 108 mahallenin kısmi sonucu korundu.
- Yayındaki 18 ilan ve 6 projenin tamamı geliştirme veritabanında analiz edildi, hata olmadı.
- Analiz; yayınlama, konum onayı ve konum değişikliğinde kendiliğinden çalışır. Altyapı FAZ 6'nınkidir: yeni servis, kuyruk veya bağımlılık eklenmedi.
- Testler: **289 birim, 242 E2E, tümü geçti** (başlangıç 267 ve 218).
- Dört adres–konum uyuşmazlığı incelendi: hiçbiri sınır çizim hatası değil, kayıtların adresi gerçekten başka mahalleyi gösteriyor. Adresler değiştirilmedi.
- Paket 4'ü engelleyen teknik eksik yok. Demografi, çevresel risk ve üretimde yayın izni dış engel olarak duruyor (§21).

> **Güvenli Muhit endeksi suç, bina veya yaşam güvenliği ölçümü değildir.** Hizmetlere kuş uçuşu erişimi ölçer, deprem skorunu içermez.

---

## 1. Amaç ve başlangıç durumu

Amaç, Paket 2'nin mahalle endeksini ve konum erişimini kalıcı, sürümlü ve güvenli API uçları olarak sunmaktı.

| Ölçü | Başlangıç | Son |
|---|---:|---:|
| Migration | 31 | 34 |
| `neighborhood_analyses` (endeksli) | 204 (96) | 204 (96) |
| `location_analyses` | 24 (deprem) | 48 (24 deprem + 24 Güvenli Muhit) |
| Kullanıcı / ilan / proje | 19 / 19 / 6 | 19 / 19 / 6 |
| Birim / E2E testi | 267 / 218 | 289 / 242 |
| Boş disk | 3,7 GB | 3,5 GB |

Paket 2'nin bıraktığı boşluk: endeks yalnız çevrimdışı betikle hesaplanabiliyordu ve örnek noktaları dosyadaydı. API bu noktalar olmadan yeniden hesaplayamazdı.

## 2. Yeniden kullanılan FAZ 6 yapıları

| Yapı | Kullanım |
|---|---|
| `LocationSubjectService` | Görünürlük, sahiplik, onaylı koordinat, konum parmak izi |
| `LocationAnalysisEvents` | Yayın, ACTIVE ve konum onayı olayları; aynı olaya ikinci dinleyici |
| `LocationAnalysisService` | Durum, tek uçuş, advisory lock, kayıt |
| `location_analyses` | Yeni `NEIGHBORHOOD` türü; konum değişikliği trigger'ı ortak |
| `SpatialQueryService` | Geometrik mahalle eşleştirme |
| `neighborhood_analyses` | Mahalle sonucu |

Ortak `LocationAnalysisService`'te iki iyileştirme yapıldı ve deprem analizi de bundan yararlanır: eskiyen hesaplama sonucu yazılmaz, 10 dakikadan eski `RUNNING` kaydı bayat sayılır. Deprem algoritması, uçları ve 24 kaydı değişmedi.

## 3. Ortak mimari ve veri akışı

```
 İlan/proje yayınlandı · konum onaylandı · okuma isteği
                     │
        LocationAnalysisEvents / GET …/properties/:id
                     │
        LocationSubjectService ── onaylı koordinat + parmak izi + görünürlük
                     │
        LocationAnalysisService ─ sürüm ve parmak izi güncel mi? ── evet ─┐
                     │ hayır (tek uçuş + advisory lock)                   │
        LocationNeighborhoodService.compute                               │
          ├─ neighborhoodContext       → mahalle eşleşmesi                │
          ├─ neighborhood_service_access → en yakın 14 tür, 500/1000/2000 │
          └─ özetler ve puanlanmayan türler                               │
                     │                                                    │
        location_analyses (NEIGHBORHOOD) ◄────────────────────────────────┘
                     │
                     │   neighborhood_sampling_inputs + hizmet noktaları
                     │        │ admin yeniden hesaplama / backfill
                     │        ▼
                     └──► neighborhood_analyses (kayıtlı endeks, yalnız okunur)
                                 │
                      API yanıtı: neighborhoodAnalysis + locationAccessibility
```

Konum analizi mahalle endeksini hesaplamaz ve kopyalamaz. Yanıt üretilirken kayıtlı endeks okunur.

## 4. Mahalle veri modeli

Üç additive migration eklendi:

| Migration | İçerik |
|---|---|
| `20261222110000` | `LocationAnalysisType.NEIGHBORHOOD`, `AuditAction.NEIGHBORHOOD_ANALYSIS_RECOMPUTED` |
| `20261222120000` | `neighborhood_sampling_inputs` (örnek noktaları, yerleşim girdisi), `neighborhood_data_components` ve `neighborhood_data_checksums` (sürümleme), trigger'lar, `pilot_neighborhoods` görünümü |
| `20261222130000` | `neighborhood_service_access` işlevinin hızlandırılması; imza ve sonuç aynı |

Her mahalle sonucu şunları içerir: kimlik, endeks, sınıf, 5 kategori, 14 hizmet puanı, mahalle içi sayılar, ortanca ve ortalama mesafe, uzak nokta oranı, komşu mahalleden karşılanma oranı, çeşitlilik, veri kalitesi, sürümler ve varsa deneysel profil.

## 5. İlan/proje sözleşmesi

Yanıtta iki ayrı sonuç bulunur:

- **`neighborhoodAnalysis`**: mahallenin kayıtlı endeksi. Aynı mahalledeki tüm ilanlarda aynıdır.
- **`locationAccessibility`**: ilanın kendi koordinatına göre en yakın hizmetler (kimlik, ad, tür, kategori, koordinat, mesafe, kaynak, tazelik) ve yarıçap sayıları. Bunlardan ikinci bir puan üretilmez; yalnız "14 türün 13'ü eşik içinde" gibi bir sayım verilir.

Endeksi olmayan mahallede de `locationAccessibility` döner. Kapsamı doğrulanmamış türde (kent dışında market) `withinThreshold` `null`'dır; "uzak" denmez.

## 6. Konum ve mahalle eşleştirme

Eşleşme koordinattan yapılır: nokta hangi poligondaysa mahalle odur. Adreste seçilen mahalle yalnız karşılaştırma içindir. Birden çok poligon noktayı örterse en küçüğü seçilir; birkaç mahallede küçük örtüşmeler var (en büyüğü Hatıp/Çayırbağı, 26,8 ha).

| Durum | Koşul | Endeks |
|---|---|---|
| `MATCH` | İki mahalle aynı | Gösterilir |
| `GEOMETRIC_ONLY` | Adreste mahalle yok | Gösterilir |
| `BOUNDARY_AMBIGUOUS` | Farklı, adresteki mahalleye ≤ 25 m | Gösterilmez |
| `MISMATCH` | Farklı, > 25 m | Gösterilmez |
| `NO_GEOMETRY` | Adres pilotta, koordinat poligon dışında | Gösterilmez |
| `OUTSIDE_PILOT_AREA` | Karatay, Meram, Selçuklu dışında | Gösterilmez |
| `LOCATION_NOT_CONFIRMED` | Konum onaysız | Gösterilmez |

**25 m toleransının dayanağı:** Aynı mahallelerin OSM ve Konya BB sınırları 149 sınırda karşılaştırıldı. Sınır kayması ortancada 3,2 m, %95'te 22,6 m. 25 m'yi aşan fark çizim farkıyla açıklanamaz sayıldı.

## 7. Dört sınır uyuşmazlığı

| Kayıt | Adres | Koordinat | Adresteki mahalleye uzaklık | Konya BB sınırına göre |
|---|---|---|---:|---|
| İlan: Meram'da Geniş Balkonlu 4+1 | Yaka | Köyceğiz | 94,8 m | Köyceğiz, 91,7 m |
| Proje: Meram Vadi Evleri | Yaka | Köyceğiz | 129,9 m | Köyceğiz, 127,9 m |
| İlan: Selçuklu'da Merkezi Konumda Kiralık Ofis | Feritpaşa | Fatih | 47,2 m | Fatih, 34,1 m |
| Proje: Mavera Residence (Ankara) | Çukurambar | Kızılırmak | 64,4 m | Pilot dışı |

Her koordinat tek bir poligonun içinde ve bağımsız ikinci kaynak da aynı mahalleyi veriyor. Yani bunlar adres–konum uyuşmazlığı, sınır hatası değil. İlk üçü `NEIGHBORHOOD_MISMATCH` döner: endeks gösterilmez, yakın hizmetler gösterilir. Ankara'daki proje `OUTSIDE_PILOT_AREA`'dır. **Adres ve koordinatlar değiştirilmedi**; düzeltmeyi ilan sahibi yapmalı.

## 8. Yakın hizmet ve yarıçap

- Yalnız kanonik ve etkin kayıtlar sayılır; tekrar kayıtlar sonuca girmez. Komşu mahalledeki hizmetler dahildir ve işaretlenir.
- Parkta mesafe alan kenarına, diğerlerinde noktaya ölçülür (Paket 2 kuralı).
- Haritadaki `total`, sayaçlar ve sekmedeki özet aynı kümeden gelir. 18 pilot içi ilan/projede üç yarıçap ve 14 türün tamamı kart ile harita arasında karşılaştırıldı: fark 0.
- Bu kontrolde bir isim karışıklığı bulundu: `grocery` hem genel tür (kasap dahil) hem puanlanan tür (yalnız market ve bakkal) adıydı. Filtre `serviceType` ve `scoringType` olarak ikiye ayrıldı.

## 9. Yaşam döngüsü

| Olay | Sonuç |
|---|---|
| Yayınlama, ACTIVE'e alma, konum onayı | Arka planda analiz; yayın beklemez |
| Konum değişikliği | Yalnız o kaydın analizi bayatlar; mahalle endeksi yeniden hesaplanmaz |
| Veri veya algoritma sürümü değişikliği | İlan/proje sonraki okumada yenilenir; mahalle endeksi admin işlemini bekler, o sırada puan gösterilmez |
| Aynı anda birden çok istek | Bir hesaplama, bir kayıt |
| Hesap sürerken konum veya veri değişirse | Eski sonuç yazılmaz |
| Hata | Yarım sonuç yazılmaz; sonraki okuma yeniden dener |
| API'nin yarıda kapanması | 10 dakikadan eski `RUNNING` bayat sayılır ve tamamlanır |

Mahalle yeniden hesaplaması 25'erlik gruplarla yapılır ve her grup tek işlemdir: hata veya veri değişikliğinde o grubun hiçbir satırı değişmez.

## 10. Sürümleme

`dataVersion`, aşağıdakilerin içerik özetidir (yalnız sayım değildir):

- pilot sınır geometrileri, yerleşim ve örnekleme girdisi, pilot çevresindeki kanonik hizmetler,
- etkin kategori eşlemesi, tür ve eşikler, ağırlıklar, kapsam kuralları,
- mahalle ve konum algoritma sürümleri.

Özet her istekte hesaplanmaz: trigger'lar bileşen sayacını artırır, özet yalnız sayaç değişince yenilenir (0,3–0,8 sn). Normal okuma ~2 ms'dir. Geliştirme ortamında örnekleme girdisi ikinci kez yazıldı; içerik aynı kaldığı için sürüm değişmedi ve hiçbir sonuç bayatlamadı. Pilot dışında (ör. İstanbul) eklenen hizmet de sürümü değiştirmez.

K-Means sürümü bilinçli olarak dışarıdadır ve kendi `modelVersion` alanını taşır. Puanı etkilemediği için model değişikliği endeksi bayatlatmamalıdır.

## 11. Kısmi ve eksik veri

| Neden | Mahalle | Anlam |
|---|---:|---|
| `SERVICE_COVERAGE_NOT_VERIFIED` | 106 | Kent dokusu dışında market verisi doğrulanmadı |
| `SETTLEMENT_DATA_INSUFFICIENT` | 30 | Yerleşim alanı verisi yetersiz (28'i yukarıdakiyle ortak; yalnız bu nedenle: Dere, Akademi) |

Toplam 108 mahallede endeks `null`'dır, 0 değildir. Gerçek sıfır (hizmet var ama hepsi uzak) ayrı tutulur. Demografi ve çevresel risk her yanıtta `DATA_UNAVAILABLE` ve nedeniyle döner.

## 12. K-Means

Yeni eğitim yapılmadı ve istekte Python çalışmaz. 96 mahallenin Paket 2 profili korundu. Yanıtta `experimental: true`, `affectsScore: false` ve açıklama bulunur. Yeniden hesaplamada kategori puanları değişen mahallenin profili silinir, çünkü eski grup artık o mahalleyi anlatmaz. Profilin puanı değiştirmediği testle doğrulandı.

## 13. Kamuya açık uçlar

`/api/v1/neighborhood-intelligence` altında:

- `GET /properties/:propertyId`, `/properties/:propertyId/status`, `/properties/:propertyId/services`
- `GET /projects/:projectId`, `/projects/:projectId/status`, `/projects/:projectId/services`
- `GET /neighborhoods/:id`

`/services` filtreleri: `radiusM` (500, 1000, 2000), `category`, `serviceType`, `scoringType`, `sort`, `limit`. Filtre kayıtlı analizi veya endeksi değiştirmez.

## 14. Yönetim uçları

- `GET /admin/summary`: kapsam, ilçe kırılımı, dağılımlar, eksik nedenleri, profiller, ilan/proje sayıları
- `GET /admin/neighborhoods` ve `GET /admin/neighborhoods/:id`: filtre, sıralama, sayfalama, poligonlu detay
- `GET /boundaries`: mevcut uç; mahalle başına durum ve sınıf eklendi
- `POST /admin/recompute`: kuru çalıştırma veya arka plan işi. İkinci iş `409` alır, başlangıçta denetim kaydı yazılır
- `GET /admin/recompute`: ilerleme

## 15. Güvenlik ve yayın

- Görünürlük FAZ 6 ile aynı merkezî kuraldan gelir. Taslak, pasif, engelli, silinmiş veya hesabı askıdaki kayıt yabancıya `404` döner; sahibi ve ADMIN görür.
- Hata ayrıntısı yalnız sahibe ve ADMIN'e döner. İstemciden kullanıcı kimliği alınmaz; bilinmeyen parametre `400`.
- Yönetim uçları anonim için `401`, diğer roller için `403`.
- `NODE_ENV=production` iken `NEIGHBORHOOD_DATA_PUBLICATION_APPROVED=true` değilse kamuya açık uçlar `451` döner. AFAD/MTA koruması ayrı bayraktadır ve değişmedi; birinin açılması diğerini açmaz.
- Atıflar (OSM ODbL 1.0, Konya BB CC BY 4.0) her yanıtın `metadata` alanındadır.

## 16. Geliştirme ortamı sonuçları

Sıra: yedek (`emlak-pre-faz7-paket3-20261219-060906.dump`, 158,6 MB, Git dışı), ayrı kopyada doğrulama, migration, girdilerin yazılması, kuru çalıştırma, uygulama.

| Sonuç | İlan | Proje |
|---|---:|---:|
| Tam endeks + yakın hizmetler | 9 | 1 |
| Kısmi mahalle (endeks yok, yakın hizmetler var) | 4 | 1 |
| Adres–konum uyuşmazlığı (yakın hizmetler var) | 2 | 1 |
| Pilot dışı | 3 | 3 |
| Konumu onaysız | 0 | 0 |
| Yayında değil, analiz edilmedi | 1 | 0 |
| **Toplam** | **19** | **6** |

Mahalle endeksi: 96 kayıt, en düşük 30,18, ortanca 86,01, en yüksek 99,86. 204 mahallenin tamamı `GET /neighborhoods/:id` ile HTTP 200 döndü.

Yönetim uçları geliştirme verisiyle servis katmanından, HTTP ve yetki denetimi ise `emlak_test` üzerinde E2E ile doğrulandı. Geliştirme ortamında gerçek admin oturumuyla HTTP denemesi yapılmadı.

## 17. Performans

Yerel Docker, ısınmış bağlantılar:

| İşlem | Ortanca | p95 |
|---|---:|---:|
| İlan analizinin hesaplanması (ilk analiz ve konum değişikliğiyle aynı iş) | 147 ms | 212 ms |
| Proje analizinin hesaplanması | 95 ms | 144 ms |
| Kayıtlı ilan/proje sonucu (HTTP, en çok 19 KB) | 16 ms | 24 ms |
| Durum ucu | 15 ms | 18 ms |
| Hizmet filtresi, 500 m / 2000 m | 45 / 55 ms | 62 / 80 ms |
| Mahalle sonucu | 16 ms | 17 ms |
| Yönetim özeti / liste (100) / detay (servis) | 22 / 12 / 5 ms | 27 / 20 / 15 ms |
| 204 poligon (servis, 1,5 MB) | 39 ms | 39 ms |
| 40 eşzamanlı istek, toplam | 226 ms | – |

Toplu hesap: 25 mahalle 8,3 sn. 204 mahalle ayrı kopyada 76,9 sn sürdü.

İki yavaşlık bulundu ve giderildi:

1. **Tek konum sorgusu 2.557 ms → 5–7 ms.** Planlayıcı mekânsal taramayı 39 kez tekrarlıyordu; migration ile adaylar önce bir kez seçiliyor. 6 noktada 84 satırın tamamı eskisiyle aynı.
2. **Mahalle hesabı 25'lik grupta 24 sn → 8,3 sn.** Geliştirme veritabanında sınır ve eşleme tablolarının planlayıcı istatistiği yoktu; bu yüzden oradaki ilk toplu hesap 193 sn sürdü. Girdi yazan betik artık `ANALYZE` çalıştırıyor.

`EXPLAIN ANALYZE`: sınır araması (`neighborhood_boundaries_geometry_gist`), hizmet araması (`neighborhood_pois_service_location_gist`) ve mahalle kaydı indeks kullanıyor. `location_analyses` 48 satır olduğu için sıralı taranıyor (0,08 ms); bu ölçekte doğru plan.

## 18. Testler

| Kontrol | Sonuç |
|---|---|
| Birim | 33 paket, 289 test geçti (+22) |
| E2E (`emlak_test`, `--runInBand`) | 20 paket, 242 test geçti (+24), 152 sn |
| API lint, derleme; `prisma validate` | Hatasız |
| Web tip denetimi, lint, derleme | Hatasız |
| Migration | 34/34 uygulandı, bekleyen yok |
| Docker API imajı | Yenilendi; `localhost:3002/api/v1/health` `ok` |
| Doküman tipleri | 13 gerçek yanıt `docs/frontend-types.ts` ile `--strict` derlendi |

Yeni E2E paketi elle hesaplanabilir iki mahalle kurar (beklenen endeks 58,33). Kapsadıkları: endeks ve kısmi veri, eşleşme durumları, komşu ve tekrar kayıtlar, filtreler, bayatlama, eşzamanlılık, eski sonucun yeniyi ezememesi, geri alma, yetki, görünürlük ve yayın koruması. Harita, deprem ve rol akışları mevcut paketlerle yeniden koştu.

## 19. Veritabanı bütünlüğü

Tabloların içeriği işlemden önce ve sonra parmak iziyle karşılaştırıldı (boyutları nedeniyle `earthquake_events` ve `hazard_reference_samples` karşılaştırılmadı, `hazard_location_values` yalnız satır sayısıyla denetlendi; bu pakette bunlara yazan bir işlem yok). Değişenler yalnız `location_analyses`, `neighborhood_analyses` ve üç yeni tablo. Kullanıcı, ilan, proje, favori, başvuru, hizmet noktası ve sınır tabloları ile 24 deprem kaydı aynı. Paket 2 karşılaştırması yedek dosyasındaki 204 kayıtla yapıldı.

Doğrulama için açılan geçici `emlak_p3` veritabanı silindi. Geliştirme ortamına sentetik kayıt eklenmedi.

## 20. Paket 4 sözleşmesi

`docs/api-endpoints.md`, `docs/frontend-integration.md` ve `docs/frontend-types.ts` güncellendi.

| Ekran | Uç |
|---|---|
| İlan ve proje sekmesi, fiyat kartı etiketi, 5 + 2 kategori | `GET /properties/:id`, `/projects/:id` |
| Yakın hizmetler haritası, filtre ve grafikler | `GET …/services` |
| Admin haritası | `GET /boundaries` |
| Admin liste, detay, kapsam, yönetim | `GET /admin/…`, `POST /admin/recompute` |

## 21. Açık konular

**Dış engeller (Paket 4'ün teknik kapsamını durdurmaz):**

- Mahalle düzeyinde açık lisanslı demografi ve çevresel risk verisi yok.
- Üretimde yayın için ODbL ve CC BY koşulları doğrulanıp bayrak bilinçli açılmalı.

**Bilinen sınırlar:**

- Hizmet veya sınır verisi değişince mahalle endeksi admin yeniden hesaplayana kadar puansız (`STALE`) görünür.
- Yeni yerleşim verisi için örnek noktaları hâlâ çevrimdışı betikle üretilir (`yuvaveriler/README.md`).
- Yeniden hesaplama işinin ilerlemesi bellektedir; API yeniden başlarsa kaybolur. Kalan kayıtlar yeni bir istekle tamamlanır.
- Pilot bölgedeki iki ilan ve bir projenin adresi düzeltilene kadar endeksi görünmez.
- Çalışan web imajı yenilenmedi. Bu paketin web'deki tek değişikliği olan denetim kaydı etiketi bir sonraki web derlemesinde görünür.
- Diskte 3,5 GB boş alan var.

## Durum tablosu

| Başlık | Durum |
|---|---|
| EXISTING SPATIAL INFRASTRUCTURE REUSED | PASS |
| NEIGHBORHOOD ANALYSIS INTEGRATION | PASS |
| 204 PILOT NEIGHBORHOODS ACCESSIBLE | PASS |
| COMPLETE INDEX RESULTS PRESERVED | PASS (96/96) |
| PARTIAL DATA RESULTS PRESERVED | PASS (108/108) |
| PROPERTY ACCESSIBILITY ANALYSIS | PASS |
| PROJECT ACCESSIBILITY ANALYSIS | PASS |
| AUTOMATIC ANALYSIS LIFECYCLE | PASS (E2E) |
| LOCATION CHANGE INVALIDATION | PASS (E2E) |
| DATA VERSION INVALIDATION | PASS |
| ALGORITHM VERSIONING | PASS |
| ANALYSIS PERSISTENCE | PASS |
| CONCURRENT REQUEST SAFETY | PASS |
| NEIGHBORHOOD MATCHING | PASS |
| BOUNDARY MISMATCH HANDLING | PASS |
| CANONICAL POI ACCESSIBILITY | PASS |
| PUBLIC NEIGHBORHOOD API | PASS |
| PUBLIC PROPERTY ANALYSIS API | PASS |
| PUBLIC PROJECT ANALYSIS API | PASS |
| POI MAP AND FILTER API | PASS |
| ADMIN SUMMARY API | PASS |
| ADMIN NEIGHBORHOOD LIST API | PASS |
| ADMIN NEIGHBORHOOD DETAIL API | PASS |
| ADMIN BOUNDARIES API | PASS |
| ADMIN RECALCULATION API | PASS |
| KMEANS PROFILE CONTRACT | PASS (deneysel) |
| DEMOGRAPHIC DATA STATUS | Sözleşme PASS; veri BLOCKED (kaynak yok) |
| ENVIRONMENTAL RISK DATA STATUS | Sözleşme PASS; veri BLOCKED (kaynak yok) |
| DATA PUBLICATION GUARD | PASS; üretim izni BLOCKED (dış onay) |
| OWNERSHIP AND RBAC SECURITY | PASS (E2E) |
| PUBLIC VISIBILITY | PASS |
| PERFORMANCE VALIDATION | PASS |
| EXISTING EARTHQUAKE ANALYSIS PRESERVED | PASS |
| EXISTING MAP SYSTEM PRESERVED | PASS |
| DEVELOPMENT DATA PRESERVED | PASS |
| REGRESSION TESTS | PASS |
| FRONTEND INTEGRATION DOCUMENTATION | PASS |
| ACADEMIC TECHNICAL REPORT | PASS |
| **FAZ 7 PAKET 3** | **PASS** |
| **FAZ 7 PAKET 4** | **Başlanmadı; teknik engel yok** |

Admin uçları için not: HTTP ve yetki testleri `emlak_test` üzerindedir; geliştirme ortamında gerçek admin oturumuyla deneme **NOT VERIFIED**.
