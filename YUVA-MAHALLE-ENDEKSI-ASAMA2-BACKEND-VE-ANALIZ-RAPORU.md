# YUVA – Mahalle Endeksi / Aşama 2: Backend, Veri Tabanı ve Analiz Algoritması

**Tarih:** 2026-12-21  
**Dal:** `feature/deprem-guvenli-muhit`. Commit, push, merge ve deployment yapılmadı.  
**Veri tabanı:** Yalnız yerel Docker veri tabanı kullanıldı (`emlak`, 127.0.0.1:5433). Yazma testleri `emlak_test` üzerinde çalıştı.  
**Kapsam:** Konya ili, 204 pilot mahalle (Karatay, Meram, Selçuklu). Frontend değişmedi. Aşama 3'e geçilmedi.

---

## A. Özet

| Konu | Durum |
|---|---|
| Ön inceleme, yerel veri tabanı doğrulaması, tam yedek | **Tamam.** Yedek dosyası `docker-data/backups/emlak-pre-mahalle-endeksi-a2-20261221.dump` (159 MB, sha256 `270fa259…9a1e45`). |
| Additive migration + rollback betiği | **Tamam.** Migration `20261223120000_mahalle_endeksi_a2` hem `emlak_test`'e hem `emlak`'a uygulandı. Rollback yalnız `emlak_test` üzerinde denendi. |
| KBB 2024 sınırları (204 mahalle) | **Aktarıldı.** Mahalle kimlikleri ve ilişkileri korundu. Eski sınırlar arşive alındı. Aşınan veya boş bırakılan sınır yok. |
| Akaryakıt (647) ve ibadet yeri (3.266) verisi | **Aktarıldı.** Puana girmiyor (`NOT_IN_INDEX`). |
| EPDK şarj verisi | **Aktarılmadı.** Saklama ve yeniden yayın izni doğrulanamadığı için yalnız tablolar, ayrıştırıcı, senkron servisi ve testler hazırlandı. Yayın ve senkron **varsayılan olarak kapalı**. |
| İlçe düzeyi demografi (31 ilçe, 2.294 satır) | **Aktarıldı.** Puana girmiyor. Eğitim verisi `UNEXPLAINED_DIFFERENCE` olarak işaretli. |
| Çevresel Riskler | Aktif analizden çıkarıldı. API geriye uyumlu. Frontend'den kaldırma Aşama 3'e kaldı. |
| Yerleşim ve örnekleme (250 m ızgara) | KBB sınırlarıyla yeniden üretildi (34.692 nokta). Sınır dışında kalan nokta yok. |
| Onaylı yöntemle yeniden hesaplama (Senaryo B) | **Tamam.** 204/204 mahalle ve 24/24 ilan/proje konumu, hata yok. |
| Senaryo C (akaryakıt ve şarj Ulaşım kategorisinde) | Hesaplandı ve ayrı tabloda saklandı. **Aktif değil, onayınızı bekliyor.** |
| K-Means yeniden deneme | Yalnız dosya olarak üretildi. Aktif model `v1` değişmedi. |
| Testler | Birim 307/307 (önceki 289 + 18 yeni). E2E 242/242. A1 doğrulamaları 20/20. |

Aktif endeks değerleri pratikte değişmedi:
- 96 tam ve 108 kısmi mahalle; durumu değişen mahalle yok.
- Genel ortalama 79,52 → 79,50.
- Senaryo A ile B arasında Spearman 0,9994; en büyük fark 1,25 puan (Alpaslan, Meram).

---

## B. Veri aktarımı

| Veri türü | Hazırlanan (A1) | Aktarılan | Dışlanan | Belirsiz (aktarıldı, işaretli) |
|---|---|---|---|---|
| Pilot mahalle sınırı (KBB 2024) | 204 | 204 | 0 | 46 `ADM2_CONTAINMENT_UNVERIFIED` (A1 bulgusu korundu) |
| Akaryakıt istasyonu | 1.021 kaynak kaydı → 647 kanonik | 647 | 374 (aynı tesisin kopyası; birleştirildi) | 37 `AMBIGUOUS_MATCH_NOT_MERGED`; 144 `KBB_2023_ONLY_CURRENCY_UNVERIFIED`; adsız kayıtlarda `NAME_MISSING` (ad üretilmedi) |
| İbadet yeri | 6.278 kaynak kaydı → 3.266 kanonik | 3.266 | 3.012 (kopya) + A1'de dışlananlar geri alınmadı | 13 `AMBIGUOUS_MATCH_NOT_MERGED` |
| EPDK şarj istasyonu (Konya) | 360 (303 halka açık, 57 özel) | **0** | Tümü (izin belirsiz) | 61 adres/koordinat uyuşmazlığı ve 20 düşük hassasiyetli kayıt; yalnız analiz senaryosunda bayraklarla kullanıldı |
| EPDK soket | 986 | **0** | Tümü | — |
| İlçe demografisi (TÜİK MEDAS 2025) | 2.294 satır, 31 ilçe | 2.294 | Yabancı nüfus etkinleştirilmedi. KBB'nin cinsiyet etiketleri ters olan dosyası kullanılmadı. | 372 eğitim satırı `UNEXPLAINED_DIFFERENCE` |

**POI eşleme sürümü:** `yuva-poi-map-v1` (44 satır) korunur. `yuva-poi-map-v2` (46 satır) etkinleştirildi. Yeni iki kategori `NOT_IN_INDEX` / `includeInIndex=false` olarak eklendi; bu nedenle SERVICES sağlama toplamı ve endeks `dataVersion` değeri değişmedi.

**Hizmet türü sayısı:** 14 puanlı tür + 3 bilgi amaçlı tür (`fuel_station`, `ev_charging_public`, `worship_place`) = 17. Yeni türler `SERVICE_TYPES` listesine eklenmedi; `ALGORITHM_VERSION` hâlâ `yuva-nbh-access-v1`.

**İçe aktarma:** `apps/api/prisma/import-mahalle-endeksi-a2.mjs`.
- Adımlar: `archive`, `boundaries`, `services`, `demographics`, `qa`.
- Varsayılan çalışma kipi DRY-RUN'dır. `--apply` yalnız `--confirm-target=emlak` ile çalışır.
- Her adım tek bir işlem içinde koşar.
- Tekrar çalıştırılabilir: `boundaries` adımının ikinci çalışması 0 satır güncelledi.
- Raporlar: `yuvaveriler/reports/mahalle-endeksi-a2/import-*.json`.

### EPDK entegrasyonu (hazır, kapalı)

Dosyalar:
- `src/modules/neighborhood-intelligence/ev-charging/epdk-charging.parser.ts`: saf fonksiyonlar.
- `src/modules/neighborhood-intelligence/ev-charging/ev-charging-sync.service.ts`: senkron servisi.

Davranış:
- **İstasyon ve soket** ayrı tablolarda tutulur (`ev_charging_stations`, `ev_charging_sockets`).
- **Senkron geçmişi** `ev_charging_sync_runs` tablosunda tutulur.
- **Konya kapsamı** koordinatın ADM1 TR-42 sınırı içinde olmasıyla belirlenir. İstanbul koordinatlı kayıt bu nedenle giremez. Koordinat üretilmez.
- **Kişisel veri:** gerçek kişi olabilecek işletmeci adı saklanmaz (`OPERATOR_POSSIBLY_NATURAL_PERSON_REDACTED`).
- **Aynı koordinattaki istasyonlar** işaretlenir ve erişim sayımında tek konum sayılır (`locations` alanı).
- **Kota:**
  - Parametresiz istek en fazla 65 dakikada bir atılır.
  - 429 yanıtında yeniden deneme yapılmaz.
  - Kota kaydı istekten önce yazılır.
- **TLS:** Doğrulama varsayılan ayarında kalır; kapatılmaz.
- **Etkinleştirme koşulları:**
  - Yanıtın tamamı geçerli olmalı.
  - Konya kümesi boş olmamalı.
  - Önceki etkin kümenin yarısından az kayıt gelirse yanıt reddedilir (REJECTED).
  - Yanıt değişmemişse `UNCHANGED` kaydedilir.
  - Başarısız veya reddedilen senkronda son geçerli küme korunur. Kaybolan istasyonlar silinmez, pasifleştirilir.
  - Etkinleştirme tek işlem içinde, advisory lock ile yapılır.
- **Bayraklar ve takvim:**
  - `EV_CHARGING_SYNC_ENABLED`: varsayılan kapalı. Kapalıyken istek atılmaz, satır yazılmaz (testle doğrulandı).
  - `EV_CHARGING_SYNC_HOUR`: günlük senkron saati, varsayılan 04:00.
  - `EV_CHARGING_PUBLICATION_APPROVED`: varsayılan kapalı. Kapalıyken API `NOT_PUBLISHED` döner.
  - İlan sayfalarından canlı EPDK çağrısı yapılmaz.
- **Durum:** `ev_charging_stations` = 0, `ev_charging_sync_runs` = 0. Gerçek EPDK isteği bu aşamada atılmadı.

---

## C. KBB 2024 sınır güncellemesi

| Ölçüt (204 pilot mahalle) | A2 öncesi (karma OSM/KBB) | KBB 2024 (aktif) |
|---|---|---|
| Geçersiz / boş / yanlış SRID | 0 / 0 / 0 | 0 / 0 / 0 |
| KBB dışı kaynaklı sınır | 149 (OSM) | 0 |
| Örtüşen çift (> 0 m²) | 75 | 3 (toplam ≈ 0 m²) |
| Örtüşen çift ≥ 100 m² | 43 | **0** |
| Örtüşme alanı | 1.312.815 m² | ≈ 0 m² |
| Boşluk (birleşim iç halkası) | 459 | 4 |
| Boşluk ≥ 100 m² | 206 | **0** |
| Boşluk alanı | 965.138 m² | 5,9 m² |

Notlar:
- Küçük farklar gizlenmedi: 3 sıfıra yakın örtüşme ve toplamı 5,9 m² olan 4 boşluk raporda duruyor.
- **Alan değişimi:**
  - Ortalama mutlak değişim %0,30.
  - 15 mahallede değişim %1'in, 1 mahallede %5'in üzerinde.
  - En büyük değişimler: Hocacihan −%5,33, Dumlupınar −%3,77, Tatlıcak +%3,43, Malazgirt +%2,98, Ali Ulvi Kurucu −%1,94.
  - Tablonun tamamı: `scenarios.json` → `areaChange`.
- **Kaynak kaydı:**
  - `source` = "Konya Büyükşehir Belediyesi Açık Veri (Konya Mahalleleri 2024)", lisans CC-BY-4.0.
  - `sourceAttributes` içinde boundaryVersion, kbbName, rawFileSha256, sourceDataDate 2024 ve previousSource bulunur.
  - Sürüm kaydı: `neighborhood_version_registry.boundaries`.
- **Arşiv:** `neighborhood_boundary_archive` (`mixed-osm-kbb-pre-a2`, 204). Örnekleme ve analiz arşivleri de 204'er satır. Rollback betiği bu arşivden geri yükler.
- **Bayraklar:**
  - 46 `ADM2_CONTAINMENT_UNVERIFIED` korundu.
  - 62 `RURAL_NEIGHBORHOOD` korundu.
  - OSM yalnız hizmet ve yerleşim kaynağı olarak kalıyor.
- **Adres/koordinat mekanizması değişmedi** (25 m tolerans, uyarılar, kaydetme davranışı):
  - Feritpaşa/Fatih demo ilanı yeni sınırda hâlâ `MISMATCH`: adres Feritpaşa, geometri Fatih, mesafe 34,1 m (> 25 m). Demo ilan düzeltilmedi.
  - Diğer 2 `MISMATCH` (Yaka/Köyceğiz, 91,7 m ve 127,9 m) de değişmedi.
  - Konum durum dağılımı (24 konum): 12 MATCH, 3 MISMATCH, 6 OUTSIDE_PILOT_AREA (kayıt yok), 3 kısmi MATCH.

Şekiller:
- `docs/figures/mahalle-endeksi-a2/01-sinir-alan-degisimi.svg`: alan değişimi haritası, tüm alan ve kentsel çekirdek yakın planı.
- `docs/figures/mahalle-endeksi-a2/02-sinir-kalitesi-once-sonra.svg`

### Yerleşim ve örnekleme (250 m ızgara korundu)

| | A2 öncesi | KBB 2024 |
|---|---|---|
| Örnek nokta | 34.733 | 34.692 |
| Yerleşim temelli / alan yedeği | 174 / 30 | 174 / 30 |
| Kentsel çekirdek | 98 | 98 |
| Yerleşim alanı (km²) | 283,28 | 283,31 |
| Temeli veya çekirdeği değişen mahalle | — | 0 |
| Poligon dışında kalan örnek nokta | — | **0** |

- Yapay yerleşim üretilmedi; kaynak OSM landuse=residential (ODbL).
- BOUNDARIES ve SAMPLING bileşen revizyonları arttığı için eski analizler bayatladı ve tümü yeniden hesaplandı (§ H).

---

## D. Yeni hizmetler için erişim eşikleri

**Yöntem:**
- Her örnek noktadan en yakın geçerli tesise PostGIS jeodezik (geography) mesafe ölçüldü.
- Mahalle dışındaki tesisler de dahil edildi.
- Puan: eşik içinde kalan örnek noktaların payı.
- **Kuş uçuşu mesafe yolculuk süresi değildir.**
- Betik: `apps/api/prisma/mahalle-endeksi-a2-scenarios.mjs`. Salt okurdur.

**En yakın tesis mesafesi, medyan (p25–p75):**

| | Kentsel çekirdek (98) | Çekirdek dışı (106) | Kırsal bayraklı (62) |
|---|---|---|---|
| Akaryakıt (647) | 1.574 m (603–5.806) | 5.748 m (3.192–9.331) | 7.107 m (4.297–9.531) |
| Halka açık şarj (296 tekil konum) | 1.734 m (558–6.425) | 9.237 m (5.006–13.878) | 10.505 m (7.008–14.805) |
| Halka açık DC şarj (193) | 2.502 m | 9.485 m | 10.889 m |
| İbadet yeri (3.266) | 355 m (170–2.818) | 2.403 m | 2.130 m |

**Duyarlılık (eşik içi pay, mahalle ortalaması):**

| Eşik | Akaryakıt – çekirdek | Akaryakıt – çekirdek dışı | Şarj – çekirdek | Şarj – çekirdek dışı |
|---|---|---|---|---|
| 1 km | 68,1 | 9,0 | 66,9 | 3,2 |
| 2 km | 91,4 | 18,5 | 87,7 | 7,8 |
| 3 km | **97,6** | 25,1 | 93,5 | 12,3 |
| 5 km | 99,1 | 43,6 | **97,8** | 22,3 |
| 10 km | 99,9 | 81,6 | 99,7 | 48,4 |

Şekil: `docs/figures/mahalle-endeksi-a2/03-esik-duyarliligi.svg`.

**Aday eşikler (öneridir, onay bekler):**

- **Akaryakıt: 3 km.**
  - Neumeier'in Almanya çalışmasında en yakın akaryakıt istasyonuna ortalama ağ mesafesi 5,4–5,5 km bulundu ([AGRIS kaydı](https://agris.fao.org/search/en/records/67a0c91220478411b0273ac9)).
  - Yerleşim mevzuatındaki istasyonlar arası mesafe kuralları (ör. 3 km) erişim eşiği değil, yer seçimi kuralıdır ([Springer](https://link.springer.com/article/10.1007/s10708-023-10908-4)).
  - Konya'da kentsel çekirdeğin %97,6'sı 3 km içinde. Çekirdek dışında eşik ayırt edici olmaya devam ediyor.
  - Resmî bir konut erişim eşiği **bulunamadı**. Seçim dağılıma dayanıyor; gerekçesi YUVA olarak işaretlenmeli.
  - KBB 2023'te var olup güncelliği doğrulanmamış 144 kayıt çıkarıldığında sonuç değişmiyor (çekirdek 97,0).
- **Halka açık şarj: 5 km.**
  - AB AFIR (2023/1804) kentsel düğüm ve 60 km koridor kuralı koyar; konut erişim eşiği koymaz ([IEA özeti](https://www.iea.org/policies/27375-regulation-eu-20231804-alternative-fuels-infrastructure-regulation), [ICCT](https://theicct.org/publication/afir-eu-april2023/)).
  - Konya'da şarj ağı seyrek: çekirdek dışı medyan 9,2 km.
  - DC alt kümesiyle ve düşük hassasiyetli 20 kayıt çıkarılınca sonuç değişmiyor (278 konum).
  - Resmî bir konut eşiği **bulunamadı**.
- **İbadet yeri: 400 m (yalnız bilgi).**
  - Mekânsal Planlar Yapım Yönetmeliği'ne göre küçük caminin hizmet alanı ≈ 250 m, semt caminin ≈ 400 m, mescidin ≈ 150 m ([mevzuat.gov.tr](https://www.mevzuat.gov.tr/MevzuatMetin/yonetmelik/7.5.47408.pdf)).
  - Bu eşik puana girmez; yalnız konum bilgisi olarak raporlanır.

---

## E. Senaryolar

| | A — karma sınır, 14 hizmet | B — KBB 2024, 14 hizmet (**aktif**) | C — B + akaryakıt 3 km + şarj 5 km (deneysel) |
|---|---|---|---|
| Tam / kısmi | 96 / 108 | 96 / 108 | 96 / 108 |
| Genel endeks ortalaması | 79,52 | 79,50 | 80,55 |
| Ulaşım ortalaması | 49,08 | 49,07 | 54,17 |
| Karatay / Meram / Selçuklu | 78,72 / 73,58 / 85,28 | 78,71 / 73,55 / 85,27 | 79,99 / 74,86 / 85,90 |
| Önceki senaryoya göre Spearman | — | 0,9994 | 0,9975 |
| Ortalama / en büyük \|Δ\| | — | 0,09 / 1,25 | 1,05 / 5,18 |
| Ortalama / en büyük sıra değişimi | — | 0,39 / 7 | 1,27 / 9 |

Gözlemler:
- **B'nin etkisi:** KBB sınırları sıralamayı ve kategorileri pratikte değiştirmedi. Durumu değişen mahalle yok.
- **C'nin etkisi:**
  - Ulaşım kategorisini yükseltiyor; en çok Saraçoğlu (+5,18), Sille Ak (+4,76) ve Uluğbey (+4,49) etkileniyor.
  - Tam endeksli mahallelerin tümü kentsel çekirdekte olduğu için kırsal ortalama hesaplanamıyor. Senaryo C'nin kırsal etkisi tam endeksli mahallelerde görünmüyor.
- **Alt senaryolar:**
  - C, akaryakıtın yalnız güncelliği doğrulanmış kayıtlarıyla: ortalama 80,52.
  - C, yalnız akaryakıt eklenerek: ortalama 80,21.
- **İbadet yeri** C'de bile puana girmiyor. Mahalle başına 400 m kapsama ve medyan mesafe ayrı bilgi alanında tutuluyor.
- **Saklama:** C'nin sonuçları `neighborhood_scenario_results` tablosunda (`scenario='C'`, `methodologyVersion='yuva-nbh-access-a2-exp'`). Aktif tabloya yazılmadı. Tabloda yalnız türetilmiş mahalle puanları var; EPDK istasyon kaydı yok.

Şekiller:
- `docs/figures/mahalle-endeksi-a2/04-senaryo-karsilastirma.svg`
- `docs/figures/mahalle-endeksi-a2/05-senaryo-c-fark.svg`

### Kısmi veri (108 mahalle) yeniden değerlendirmesi

- KBB sınırlarıyla sonuç aynı: 106 mahallede market kapsaması doğrulanmamış, 30'unda yerleşim temsili yetersiz, 28'inde ikisi birden var.
- Akaryakıt ve şarj verisi market kapsaması sayılmadı. Sıfırla doldurma veya ağırlık yeniden dağıtımı yapılmadı.
- Senaryo C de kısmi sayısını değiştirmedi (106'nın eksik türü market olmaya devam ediyor).

---

## F. Demografi (ilçe düzeyi)

- **Tablo:** `district_demographics`.
  - Veritabanı kısıtı: `geographicLevel = 'DISTRICT'`.
  - İlçe kimliğiyle bağlı; mahalleye kopyalanmadı veya dağıtılmadı.
- **Metrikler** (her birinin paydası `denominatorMetric` alanında):
  - Nüfus: toplam, erkek, kadın.
  - Cinsiyet payları (payda = toplam nüfus).
  - 5'li yaş grupları: toplam ve cinsiyete göre.
  - Eğitim (6+ yaş): düzeylere göre.
  - Okuryazarlık oranı (payda = 6+ nüfusu eksi "Bilinmeyen").
- **İl toplamı:** 2.343.409; A1 ile aynı.
- **Eğitim farkı araştırması:**
  - MEDAS ilçe toplamları NİP il kartından %0,6–4,9 düşük ("okuma yazma bilmeyen" −%4,85).
  - Kaynakta 407 boş hücre var. Gizlenmiş hücreler muhtemel bir açıklama, ama kartın yılı belirtilmediği için fark **doğrulanamadı**.
  - Durum `UNEXPLAINED_DIFFERENCE` (372 satır). API bunu `education.validationStatus` alanında ve bir notla gösterir.
- **Yeni uç:** `GET /neighborhood-intelligence/neighborhoods/:id/district-demographics`.
  - Döndürdüğü alanlar: `geographicLevel: 'DISTRICT'`, yıl, kaynak, `informationalOnly: true`, `usedInScoring: false`, `foreignPopulation: NOT_ACTIVATED`.
- **Puanlamada kullanım:** Demografi puanda, kategorilerde, sınıfta, K-Means'te ve sıralamada kullanılmadı. Bu testle doğrulandı.
- **Kullanılmayan veriler:** Cinsiyet etiketleri ters olan KBB dosyası kullanılmadı. Yabancı nüfus etkinleştirilmedi.

---

## G. K-Means yeniden deneme (deneysel)

| | v1 (aktif) | A2 deneyi (`yuva-nbh-kmeans-a2-exp`) |
|---|---|---|
| Girdi | 96 tam endeksli mahalle, 5 kategori puanı (robust ölçek) | Aynı özellikler; B sonuçları |
| k / küme boyutları | 2 / 72–24 | 2 / 71–25 |
| Silhouette | 0,581 | 0,577 |
| Davies–Bouldin / Calinski–Harabasz | 0,712 / 149,9 | 0,715 / 150,8 |
| Kararlılık (tohum ARI / alt örnek ARI ortalaması) | 1,00 / 0,98 | 1,00 / 0,99 |
| v1 ile uyum (ARI) | — | **0,956** (1 mahalle küme değiştirdi) |

- Demografik veya dinî özellik kullanılmadı.
- Deney puanla bağlantılı değil. Aktif model ve frontend profil etiketleri değişmedi (`CLUSTER_MODELS` v1).
- Deney çıktıları:
  - `yuvaveriler/processed/mahalle-endeksi-a2/scenario-b/kmeans-model.json`
  - `yuvaveriler/reports/mahalle-endeksi-a2/kmeans-experiments.json`
- `kmeans_access_profiles.py` ve `analyze-neighborhood-access.mjs`'ye çıktı yolu seçenekleri eklendi; varsayılan yollar değişmedi, FAZ 7 çıktılarının üzerine yazılmadı.

---

## H. Testler, güvenlik ve sürümleme

| Kontrol | Sonuç |
|---|---|
| Birim testleri (`npx jest`) | **PASS 307/307** (34 dosya). Taban 289 + 18 yeni (`mahalle-endeksi-a2.spec.ts`). |
| E2E (`npm run test:e2e -- --runInBand`, `emlak_test`) | **PASS 242/242** (20 dosya). Deprem, konum doğrulama, mahalle analizi ve servis erişimi dahil. |
| A1'in 20 doğrulaması (`mahalle_endeksi_validate.py`) | **PASS 20/20**. A1 raporuyla aynı sonuç. |
| TypeScript derlemesi (`nest build`, `tsc` src) | PASS. `test/` altındaki eski tip hataları A2 kaynaklı değil. |
| Migration deploy → rollback → redeploy (`emlak_test`) | PASS, yalnız şema düzeyinde. |
| Rollback'in veri içeren `emlak` üzerinde denenmesi | **DENENMEDİ.** Betik hazır ama canlı geliştirme veri tabanında çalıştırılmadı. |
| Yedekten tam geri yükleme testi | **DENENMEDİ.** Docker VM'de yaklaşık 2 GB ek alan gerekiyor. `pg_restore -l` 55 TABLE DATA kaydını listeledi. |
| İçe aktarma tekrar çalıştırılabilirliği | PASS (sınırlar: 2. çalıştırmada 0 güncelleme; POI'ler upsert). |
| EPDK senkronunun veri tabanı yolu (`activate`) | **Gerçek veri tabanında DENENMEDİ.** Birim testleri kapalı bayrağı, kotayı, 429'u ve reddedilen yükü kapsıyor; etkinleştirme SQL'i çalıştırılmadı. |
| Deprem modülü | Değişmedi. 24 deprem analizi yeniden hesaplanmadı. Hazard tablolarına dokunulmadı. E2E deprem testleri geçti. |
| 25 m tolerans / Feritpaşa regresyonu | PASS: birim testi ve gerçek veri (34,1 m → MISMATCH). |

**API değişiklikleri** (geriye uyumlu; yeni alan ve uç eklendi):
- **Yeni uçlar:**
  - `GET …/properties/:id/informational-services` ve `GET …/projects/:id/informational-services`.
    - Her tür için döndürülür: en yakın tesisin adı (yoksa `null`; ad üretilmez), mesafesi, koordinatı, kaynağı ve kalite bayrakları; 500 / 1000 / 2000 m yarıçap sayıları (`items`, `locations`).
    - Şarj için ek alanlar: marka, AC/DC soket sayısı, en yüksek güç. Yayın bayrağı kapalıyken `NOT_PUBLISHED` döner.
    - Mevcut eşleşme ve 25 m tolerans kuralı aynen uygulanır.
  - `GET …/neighborhoods/:id/district-demographics`.
- **Çevresel Riskler:**
  - `environmentalRisks` alanı aynı biçimde (`status: DATA_UNAVAILABLE`) duruyor. Yeni alanlar `inScope: false`, `deprecated: true`, gerekçe metni güncellendi.
  - `missingSources` listesinden çıkarıldı (2 → 1). E2E beklentisi buna göre güncellendi.
  - Saklanan göstergelerde `environmentalRisk.status = OUT_OF_SCOPE`.
  - Frontend kodu değişmedi; panel bu başlığı göstermeye devam eder. Kaldırılması Aşama 3'te.
- **Mevcut uçlar:** `getServices` ve harita uçları değişmedi. `includeInIndex` filtresi sayesinde akaryakıt ve ibadet yerleri mevcut "diğer hizmetler" listesine karışmıyor.

**Sürüm kayıtları** (`neighborhood_version_registry`): `boundaries`, `services`, `sampling`, `demographics`, `evCharging`, `algorithm`, `kmeans`, `scenarios`.
- Bileşen revizyonları: BOUNDARIES 2, SERVICES 2, SAMPLING 4.
- Aktif analizlerin `dataVersion` değeri: `nbv-949b565f116be8ac`.

**Disk ve güvenlik:**
- Disk: başta 5,6 GB boştu, şimdi 7,1 GB boş.
- Veri tabanı boyutu: 2,1 GB.
- Docker volume'ü, ham dosya veya eski analiz silinmedi. Eski analizler arşivde.

**Değişen ve eklenen dosyalar** (commit edilmedi):
- **Değişen:**
  - `apps/api/src/modules/neighborhood-intelligence/analysis/access-presentation.ts`
  - `apps/api/src/modules/neighborhood-intelligence/analysis/neighborhood-features.ts`
  - `apps/api/src/modules/neighborhood-intelligence/demographics/demographics.service.ts`
  - `apps/api/src/modules/neighborhood-intelligence/location-neighborhood.service.ts`
  - `apps/api/src/modules/neighborhood-intelligence/neighborhood-index.service.ts`
  - `apps/api/src/modules/neighborhood-intelligence/neighborhood-intelligence.module.ts`
  - `apps/api/src/modules/neighborhood-intelligence/public-neighborhood.controller.ts`
  - `apps/api/test/neighborhood-analysis.e2e-spec.ts`
  - `apps/api/prisma/analyze-neighborhood-access.mjs` (çıktı yolu seçenekleri)
  - `yuvaveriler/scripts/kmeans_access_profiles.py` (çıktı yolu seçenekleri)
  - Not: son iki dosya A2 öncesinde de değiştirilmiş durumdaydı.
- **Yeni:**
  - `apps/api/src/modules/neighborhood-intelligence/analysis/informational-services.ts`
  - `apps/api/src/modules/neighborhood-intelligence/analysis/mahalle-endeksi-a2.spec.ts`
  - `apps/api/src/modules/neighborhood-intelligence/ev-charging/` (2 dosya)
  - `apps/api/prisma/migrations/20261223120000_mahalle_endeksi_a2/`
  - `apps/api/prisma/sql/mahalle-endeksi-a2-rollback.sql`
  - `apps/api/prisma/import-mahalle-endeksi-a2.mjs`
  - `apps/api/prisma/mahalle-endeksi-a2-scenarios.mjs`
  - `apps/api/prisma/mahalle-endeksi-a2-figures.mjs`
  - `docs/figures/mahalle-endeksi-a2/` (5 SVG)
  - `yuvaveriler/reports/mahalle-endeksi-a2/`
  - `yuvaveriler/processed/mahalle-endeksi-a2/`
- **Docker:** API ve web konteynerleri yeniden derlenmedi; çalışan imajlar yeni uçları henüz içermiyor.

---

## I. Aşama 3'e hazırlık ve karar gerektiren konular

**Hazır:**
- KBB 2024 sınırları.
- Akaryakıt ve ibadet yeri bilgi verisi.
- İlçe demografisi API'si.
- Bilgi amaçlı yakın hizmet API'si.
- Çevresel Riskler'in API tarafı.
- Sürüm kayıtları.
- Tüm testler.

**Onayınızı bekleyen kararlar:**
1. **Senaryo C'nin etkinleştirilmesi:** Akaryakıt (3 km) ve halka açık şarj (5 km) Ulaşım kategorisine girsin mi?
   - Etkinleştirilirse algoritma sürümü `yuva-nbh-access-v2` olur ve tüm analizler yeniden hesaplanır.
   - Eşiklerin resmî bir kaynağı yok; gerekçesi "YUVA dağılımı" olarak işaretlenecek.
   - Alternatif: yalnız bilgi amaçlı göstermeye devam etmek.
2. **EPDK verisinin saklanması ve yayımlanması:**
   - EPDK'dan yazılı izin veya lisans metni alınana kadar senkron ve yayın kapalı kalacak.
   - İzin gelirse `EV_CHARGING_SYNC_ENABLED` ve `EV_CHARGING_PUBLICATION_APPROVED` açılmalı ve etkinleştirme yolu önce `emlak_test` üzerinde denenmeli.
3. **Akaryakıt güncelliği:** KBB 2023'te var olup güncelliği doğrulanmamış 144 akaryakıt kaydı bilgi listesinde kalsın mı (şu an bayraklı ve görünür)?
4. **Eğitim verisindeki açıklanamayan fark:** Frontend'de uyarıyla mı gösterilsin, yoksa Aşama 3'te gizlensin mi?
5. **Docker:** API ve web imajlarının yeniden derlenmesi.
6. **Frontend (Aşama 3):**
   - Çevresel Riskler başlığının kaldırılması.
   - Demografi kartı ("ilçe düzeyi" etiketiyle).
   - Bilgi amaçlı hizmet kartı.
7. **Geri yükleme testleri:** Yedeğin ve rollback betiğinin veri içeren bir kopyada denenmesi. Disk alanı açıldığında önerilir.

Aşama 3'e geçilmedi. Onayınızı bekliyorum.
