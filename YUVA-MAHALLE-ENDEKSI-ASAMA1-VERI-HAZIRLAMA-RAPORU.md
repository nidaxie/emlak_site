# YUVA – Mahalle Endeksi · Aşama 1: Veri Araştırması, Toplama ve Hazırlama Raporu

Tarih: 2026-12-21 · Dal: `feature/deprem-guvenli-muhit` · Kapsam: yalnız Konya ili (pilot: Karatay, Meram, Selçuklu – 204 mahalle)

**Bu aşamada yapılmayanlar:** veri tabanına yazma, migration, backend/frontend değişikliği, Docker volume silme, commit/push, Aşama 2. Puan formülleri, eşikler ve ML modelleri değişmedi. Bu raporda "Mahalle Endeksi" adı kullanılır; arayüzdeki ad değişikliği Aşama 2'ye bırakıldı (§9).

## 1. Mevcut modülün incelenmesi (özet)
- **Mevcut veri hattı yeniden kullanıldı:** `yuvaveriler/raw → processed → reports` klasör düzeni, `metadata/*.json` manifestleri, `poi_normalize_name()` ad normalizasyonu, `admin_boundaries` (geoBoundaries ADM1/ADM2), `neighborhood_boundaries` (204 pilot sınırı) ve KBB `mahalleler-2024.geojson`.
- **Tekrar eşikleri uyumlu tutuldu:** `preprocess-neighborhood-data.mjs` DEDUP eşikleriyle (certain 50 m, same-type 25 m) aynı.
- **Mevcut eşleme durumu:** `place_of_worship`, `fuel` ve `charging_station` mevcut eşlemede `NOT_IN_INDEX` durumunda; mevcut puana girmiyorlar. Aşama 2'de Ulaşım ile Eğitim ve sosyal yaşam kategorilerine eklenecekler.
- **Mevcut veri tabanındaki Konya kayıtları (Elif OSM aktarımı):** fuel 533, charging_station 17, place_of_worship 6.337.
  - İbadet yerlerinde area/way çift kayıt olduğundan kanonik sayı 3.200.
  - `neighborhood_demographics` tablosu boş (0 satır).

## A. Kaynak envanteri

| Veri seti | Kaynak | Bağlantı | Veri tarihi | Lisans | Coğrafi kapsam | Durum |
|---|---|---|---|---|---|---|
| Akaryakıt (OSM) | OSM Overpass `nwr[amenity=fuel]` | overpass-api.de | osm_base 2026-12-21T17:38Z | ODbL-1.0 | Konya ili (TR-42 alanı) | İndirildi, hazırlandı (504) |
| Akaryakıt (KBB) | KBB İmar ve Şehircilik | acikveri.konya.bel.tr/dataset/benzin-istasyonlari-konumlari | 2023-11-02 | CC BY 4.0 | Konya, 31 ilçe | İndirildi, hazırlandı (517). Ad/marka yok |
| EV şarj (EPDK listesi) | EPDK; KBB portalında yayımlanıyor | …/dataset/elektrikli-arac-sarj-istasyonlari | kaynak 2026-02-24 ("2025") + 2024-06-28 | CC BY 4.0 (CKAN) | Konya, 21 ilçe | İndirildi, hazırlandı (341 istasyon / 851 soket). **Koordinat yok** |
| EV şarj (OSM) | `amenity=charging_station`, `man_made=charge_point` | overpass-api.de | 2026-12-21T17:38Z | ODbL-1.0 | Konya ili | İndirildi (17 istasyon + 7 şarj noktası) |
| EPDK Şarj@TR | EPDK mobil uygulama | — | — | — | — | Kamuya açık, izinli koordinat veri seti bulunamadı; kullanılmadı |
| Selçuklu engelli aracı şarj | Selçuklu Bld. (KBB portalı) | …/selcuklu-belediyesi-engelli-arac-sarj-istasyonlari | 2024-04-26 | CC BY 4.0 | Selçuklu | İndirildi, **EV dışı olarak dışlandı** (14) |
| İbadet yerleri (OSM) | `amenity=place_of_worship` ve ilgili etiketler | overpass-api.de | 2026-12-21T17:34Z | ODbL-1.0 | Konya ili | İndirildi, hazırlandı (3.209 → 3.200) |
| Camiler (KBB) | KBB İmar ve Şehircilik | …/dataset/camiler | dosya 2021-03; kaynak kaydı 2026-08-21 | CC BY 4.0 | Konya, 31 ilçe | İndirildi, hazırlandı (3.100 poligon → 3.078) |
| Camiler CSV (KBB) | aynı veri seti | …/camiler (camiler.csv) | 2023-07-31 | CC BY 4.0 | Konya | Yalnız çapraz kontrol (3.104 nokta) |
| Tarihi camiler (KBB) | KBB Basın Yayın | …/dataset/tarihi-camiler | 2024-07-24 | CC BY 4.0 | Konya | İndirildi; koordinat yok (31 satır), kullanılmadı |
| Türbeler (OSM) | `historic=tomb` | overpass-api.de | — | ODbL | — | 2 denemede de Overpass 502/504 verdi; indirilmedi. Türbe ayıklama etiket ve ad üzerinden yapıldı |
| Diyanet / ilçe belediyeleri cami listesi | Diyanet, ilçe bld. | — | — | — | — | Kamuya açık, makine okunur ve lisanslı liste bulunamadı |
| ADNKS ilçe × yaş × cinsiyet | TÜİK MEDAS (kn=95, "İl ve İlçe Nüfusları") | biruni.tuik.gov.tr/medas/?kn=95 | 2025 (31.12.2025) | TÜİK kaynak gösterimi | Konya, 31 ilçe | Alındı, doğrulandı |
| Bitirilen eğitim düzeyi × yaş (6+) | TÜİK MEDAS Ulusal Eğitim (kn=130) | biruni.tuik.gov.tr/medas/?kn=130 | 2025 | TÜİK kaynak gösterimi | Konya, 31 ilçe | Alındı, doğrulandı (118 satır × 31 ilçe) |
| İl gösterge kartı | TÜİK NIP | nip.tuik.gov.tr/?value=IlGostergeKartlari | yıl yazmıyor | TÜİK | il | Alındı; yıl doğrulanamadı |
| İlçelere/cinsiyete göre nüfus, demografik göstergeler, kentsel-kırsal | KBB Bilgi İşlem | …/dataset/ilcelere-gore-nufus-verileri vb. | 2024–2025 | CC BY 4.0 | il/ilçe | İndirildi; çapraz kontrol |

SHA-256, boyut ve indirme zamanları: `yuvaveriler/metadata/mahalle-endeksi-a1-sources.json` (20 ham + 16 işlenmiş dosya).

## B. Temizleme özeti (Konya ili)

| Veri türü | Ham kayıt | Geçersiz / dışlanan | Tekrar (birleştirilen) | Nihai |
|---|---|---|---|---|
| Akaryakıt istasyonu (OSM 504 + KBB 517) | 1.021 | 0 | 374 | **647** (373 iki kaynakta; 144 yalnız KBB; 130 yalnız OSM) |
| EV şarj istasyonu – OSM | 24 | 0 | 7 şarj noktası istasyon sayılmadı | **17** istasyon (erişim: 2 public, 15 bilinmiyor) |
| EV şarj istasyonu – EPDK 2025 | 1.192 satır | 851 soket satırı istasyon sayılmadı | 0 yinelenen istasyon no | **341** (303 halka açık, 38 özel) |
| Engelli aracı şarj (Selçuklu) | 14 | 14 (EV değil) | — | 0 |
| İbadet yeri (OSM 3.209 + KBB 3.100) | 6.309 | 31 (türbe 12, Kur'an kursu 13, yalnız bina etiketi 6) | 3.012 | **3.266** (3.008 iki kaynakta; 189 yalnız OSM; 69 yalnız KBB) |

- **Belirsiz eşleşmeler zorla birleştirilmedi, ayrı raporlandı:**
  - Akaryakıt 37 (32 mesafe sınırı dışında, 5 birden çok yakın aday).
  - İbadet yeri 13 (11 mesafe dışında, 2 ad çakışması).
  - Ad çakışması nedeniyle birleştirilmeyen 1 alan çakışması daha var.
  - Dosya: `final/ambiguous-matches.json`.
- **Eşleşme kuralları:**
  - CERTAIN: geometrik kapsama veya ≥%50 alan örtüşmesi.
  - PROBABLE: tekil en yakın aday (akaryakıt ≤30 m, cami ≤15 m; aynı adla ≤40 m).
  - Ad çakışması koruması: aynı kaynaktan farklı adlar taşıyan gruplar birleşmez.
- **Kanonik kayıt önceliği:** resmî kaynak (KBB), sonra OSM alanı, sonra OSM noktası.
- **İbadet yeri sınıflandırma kuralları:**
  - Adında cami veya mescit geçen kayıt etkin ibadet yeri sayıldı ("Türbe Camii", "X Cami ve Türbesi", "Y Cami ve Kuran Kursu"). Bu kayıtlar dışlanmadı, yalnızca bayrakla işaretlendi.
  - Din alanı yalnızca OSM etiketinden alındı (muslim 3.190, christian 5, boş 5). KBB kayıtlarında din alanı boş bırakıldı; çıkarım yapılmadı.

## C. Kapsam

| | Pilot mahalle | Akaryakıt (kayıt / kaydı olan mahalle) | EV şarj: OSM istasyon / EPDK (adres) | Şarj kaydı olan mahalle | İbadet yeri (kayıt / kaydı olan mahalle) |
|---|---|---|---|---|---|
| Karatay | 63 | 75 / 27 | 7 / 62 | 14 | 406 / 62 |
| Meram | 69 | 43 / 26 | 3 / 42 | 19 | 483 / 69 |
| Selçuklu | 72 | 67 / 32 | 3 / 118 | 35 | 363 / 72 |
| **204 pilot** | 204 | 185 / 85 | 13 / 222 | 68 | 1.252 / 203 |

- **Kaynak kapsamı:** tüm kaynaklar il genelini kapsıyor (OSM il alanı; KBB akaryakıt ve cami 31/31 ilçe; EPDK il listesi). Bu yüzden "kaynak bu mahalleyi kapsamıyor" durumu oluşmadı.
  - 0 değeri "kapsayan kaynaklarda kayıt yok" (`NO_RECORD_IN_COVERING_SOURCES`) anlamına gelir; hizmetin kesin olmadığı anlamına gelmez.
  - OSM'nin tamlığı doğrulanamaz.
- **EPDK–mahalle ataması:** EPDK listesinde koordinat olmadığı için mahalle ataması yalnızca adres metnine dayanır (`ADDRESS_BASED`).
  - 222 istasyon pilot mahalleye tekil adla bağlandı.
  - 35 istasyon pilot ilçede ama adres adı katalogda bulunamadı. Örnekler: Nişantaşı/Nişantaş, Hacıyusufmescit. Tahmini eşleştirme yapılmadı.
  - 84 istasyon pilot dışında.
  - Coğrafi kodlama yapılmadı; Geoapify sonuçlarının saklanmasına izin yok.
  - EPDK–OSM ad eşleşmesi yalnızca 1 PROBABLE ve 2 AMBIGUOUS. Yani EPDK istasyonlarının neredeyse hiçbiri için güvenilir koordinat yok.
- **Konum denetimleri:**
  - Konya dışında kayıt yok (0).
  - Geçersiz geometri yok (0).
  - geoBoundaries ADM2 boşluklarında kalan 3–5 kayıtta ilçe bilgisi null.
  - KBB akaryakıt ILCEADI etiketi ile konumsal ilçe 8 kayıtta farklı (ör. "EREĞLİ" etiketli 3 nokta Emirgazi sınırında).

Tablo dosyası: `processed/mahalle-endeksi-a1/final/pilot-mahalle-coverage.csv`. Şekil: `docs/figures/mahalle-endeksi-a1/02-pilot-kapsam.svg`.

## D. TÜİK demografik parametreler

| Parametre | Mahalle düzeyinde var mı | İlçe düzeyinde var mı | Veri yılı | Kullanılabilirlik |
|---|---|---|---|---|
| Toplam nüfus | Kamuya açık MEDAS'ta Konya için **hayır** (yalnızca belediye düzeyi döndü). Yalnızca TÜİK bilgi talebiyle | Evet | 2025 | İlçe: hazır, doğrulandı |
| Yaş dağılımı (5'li) | Hayır | Evet (cinsiyet × 19 yaş grubu) | 2025 | İlçe: hazır, doğrulandı |
| Cinsiyet | Hayır | Evet | 2025 | İlçe: hazır, doğrulandı |
| Bitirilen eğitim düzeyi (6+) | Hayır | Evet (yaş × düzey) | 2025 | İlçe: hazır; NIP il kartıyla açıklanamayan fark var (aşağıda) |
| Okuma yazma (6+) | Hayır | Evet (eğitim tablosundaki "Okuma Yazma Bilmeyen" satırı) | 2025 | İlçe: hazır. Ayrı "Okuma Yazma Durumu" ölçüsü indirilmedi |
| Yabancı nüfus | Hayır | Doğrulanamadı | il: kart yılı belirsiz | Yalnızca il düzeyi (28.435); bilgi amaçlı |

- **Doğrulamalar (`reports/mahalle-endeksi-a1/demographics-validation.json`):**
  - **PASS:** 31/31 ilçe toplamı KBB 2025 ilçe nüfusuna eşit.
  - **PASS:** il toplamı 2.343.409 ve E 1.163.850 / K 1.179.559 değerleri NIP ile aynı.
  - **PASS:** eğitim toplamı her hücrede nüfusu aşmıyor (279 kontrol, oran 0,914–1,000).
  - **PASS:** boş hücreler null olarak korundu (0 yazılmadı).
- **AÇIKLANAMAYAN FARK:** MEDAS 2025 ilçe eğitim toplamları, NIP il kartındaki değerlerden %0,2–4,9 daha düşük. Kartta yıl yazmıyor; esas alınan değer MEDAS 2025.
- **Pilot ilçeler (2025, bilgi amaçlı):**

  | İlçe | Nüfus | 6+ okuma yazma bilmeyen (bilinenler içinde) | Yükseköğretim (bilinenler içinde) |
  |---|---|---|---|
  | Karatay | 395.499 | %1,42 | %15,3 |
  | Meram | 349.685 | %1,26 | %19,2 |
  | Selçuklu | 703.449 | %1,02 | %23,1 |

- **Kullanım kuralı:** Bu değerler yalnızca ilçe düzeyinde tutulur. Mahallelere dağıtılmaz ve kopyalanmaz (`doNotDistributeToNeighborhoods`). Puana, sıralamaya, K-Means kümelerine ve önerilere girmez.

## E. Veri kalitesi

**Bulunan ve çözülen sorunlar:**
- **Yanlış dışlama düzeltildi:** "Türbe Camii", "Cami ve Türbesi" ve "Cami ve Kuran Kursu" adlı kayıtlar önce yanlışlıkla dışlanıyordu; kural düzeltildi.
- **Zincirleme birleşme önlendi:** farklı adlı camiler (Uğurlu / Çukur) ortak bir KBB poligonu üzerinden birleşiyordu; ad çakışması koruması eklendi.
- **EPDK–OSM bire bir koşulu:** "ECON" gibi işletmeci adları tek bir OSM istasyonunu birden çok EPDK kaydına bağlıyordu; bire bir koşulu eklendi.
- **Adres ayrıştırma:** EPDK adreslerindeki "Mah" kalıntısı ve boşluk farkları ("Fevzi Çakmak" = "Fevziçakmak") giderildi. Pilot mahalle eşleşmesi 192'den 222'ye çıktı.
- **Soket ayrımı:** EPDK soket satırları istasyondan ayrıldı; soketler istasyon sayılmadı.
- **Mobilite şarj noktaları:** Selçuklu engelli aracı şarj noktaları EV verisine alınmadı.
- **MEDAS hizalama:** rapordaki satır başlığı/veri kayması düzeltildi; 25–64 ve 65+ yaş grupları üzerinden çapraz doğrulandı.

**Çözülemeyen sorunlar ve sınırlamalar:**
- **EPDK koordinatları:** EPDK listesinde koordinat yok. Erişilebilir ve izinli bir koordinat kaynağı (Şarj@TR API veya EPDK açık veri) bulunamadı.
- **KBB akaryakıt verisi:** veri 2023 tarihli; ad, marka ve işletmeci alanları yok. Bu yüzden KBB–OSM eşleşmesi yalnızca mesafeye dayanıyor. 144 yalnız-KBB kayıt kapanmış istasyon olabilir; bu doğrulanamadı.
- **OSM alan tamlığı (akaryakıt):** ad %51 eksik, marka %65, adres %89, yakıt türü %93 eksik. Erişim (`access`) etiketi hiçbir kayıtta yok; erişim "unknown" bırakıldı, halka açık varsayılmadı.
- **KBB etiket sorunu:** KBB `konya-ili-demografik-gostergeler_2025.xlsx` dosyasında Kadın/Erkek etiketleri yer değiştirmiş (Kadın 1.163.850 yazıyor; TÜİK'e göre bu sayı Erkek). Bu dosya kullanılmadı; TÜİK değerleri esas alındı.
- **KBB cami poligon adları:** bazı yerlerde iki caminin adları yer değiştirmiş görünüyor (Ladik Merkez / Yeşilbağlar, Cuma / Çarşı). Bunlar AMBIGUOUS bırakıldı.
- **TÜİK mahalle verisi:** mahalle düzeyinde nüfus, yaş ve eğitim verisi kamuya açık değil.
- **TÜİK veri dosyaları:** MEDAS dışa aktarımı (CSV/XLS) tarayıcıdan indirilemedi; değerler rapor tablosundan değiştirilmeden alındı. TÜİK verilerinin yeniden dağıtım koşulu ayrıca teyit edilmeli.
- **Diyanet ve ilçe belediyeleri:** makine okunur ve lisanslı bir liste bulunamadı.
- **OSM türbe sorgusu:** 2 denemede de indirilemedi (Overpass hatası).

**Doğrulanmamış (doğrulanmış gibi sunulmayan) kaynaklar:** NIP il kartının referans yılı, ilçe düzeyinde yabancı nüfus, EPDK–OSM ad eşleşmeleri.

**Lisanslar:**
- OSM verisi ODbL (atıf ve paylaşım koşulu).
- KBB verisi CC BY 4.0 (atıf).
- TÜİK verisi için kaynak gösterilmeli.
- Ham dosyalar Git dışında (`yuvaveriler/.gitignore`: `/raw/`, `/processed/*`, `/reports/**/*.json`).

## F. Teknik çıktılar

**Betikler (yeni; mevcut kod değişmedi):**
- `yuvaveriler/scripts/mahalle_endeksi_fetch.py`: OSM Overpass ve KBB CKAN indirme. Mevcut dosyaları atlar; `--force` ile eski dosya `.prev-*` olarak saklanır.
- `yuvaveriler/scripts/xlsx_stdlib.py`: standart kütüphane XLSX okuyucusu (yeni bağımlılık yok).
- `yuvaveriler/scripts/mahalle_endeksi_stage.py`: ham veriden normalize aşamalı kayıtlar ve dışlama gerekçeleri.
- `apps/api/prisma/mahalle-endeksi-a1-prepare.mjs`: PostGIS zenginleştirme (il, ilçe, KBB mahalle, pilot `neighborhoodId`), tekrar ayıklama, EPDK adres eşleştirme ve EDA.
  - Kalıcı tablolara yalnızca SELECT yapar; geçici tablolar kullanır ve ROLLBACK ile biter (`neighborhood-eda.mjs` ile aynı düzen).
- `yuvaveriler/scripts/mahalle_endeksi_demographics.py`: ilçe demografisi ve doğrulama.
- `apps/api/prisma/mahalle-endeksi-a1-figures.mjs`: SVG şekiller.
- `yuvaveriler/scripts/mahalle_endeksi_validate.py`: 20 test. **Sonuç: 20 PASS / 0 FAIL.**
- `yuvaveriler/scripts/build_mahalle_endeksi_a1_manifest.py`: kaynak manifesti.

**Ham veri (Git dışı):**
- `yuvaveriler/raw/osm_overpass_konya/mahalle-endeksi-a1/`
- `yuvaveriler/raw/konya_acikveri/mahalle-endeksi-a1/`
- `yuvaveriler/raw/demographics/tuik/` (3 JSON)

**İşlenmiş veri (`yuvaveriler/processed/mahalle-endeksi-a1/`, 16 MB):**
- `staged/*`
- `final/fuel.geojson`, `final/charging.geojson`, `final/worship.geojson`: CRS84, özgün geometri, `groupId`, `isCanonical`, `matchLevel/Rule`, `pilotNeighborhoodId`, `qualityFlags`, `attrs`.
- `final/epdk-charging-stations-2025.json`
- `final/pilot-mahalle-coverage.csv`
- `final/ambiguous-matches.json`
- `demographics/konya-ilce-demografi-2025.json`

**Raporlar:** `yuvaveriler/reports/mahalle-endeksi-a1/` altında `fetch-log.json`, `stage-summary.json`, `eda.json`, `demographics-validation.json` ve `validation.json`.

**Şekiller:** `docs/figures/mahalle-endeksi-a1/01-kaynak-bilesimi.svg`, `02-pilot-kapsam.svg` ve `03-epdk-sarj-ilce.svg`.

**Manifest:** `yuvaveriler/metadata/mahalle-endeksi-a1-sources.json`.

**Yeniden çalıştırma (repo kökünden, sırasıyla):**
```powershell
python -I yuvaveriler/scripts/mahalle_endeksi_fetch.py
```
```powershell
python -I -X utf8 yuvaveriler/scripts/mahalle_endeksi_stage.py
```
```powershell
node --env-file=.env apps/api/prisma/mahalle-endeksi-a1-prepare.mjs
```
```powershell
python -I -X utf8 yuvaveriler/scripts/mahalle_endeksi_demographics.py
```
```powershell
node apps/api/prisma/mahalle-endeksi-a1-figures.mjs
```
```powershell
python -I -X utf8 yuvaveriler/scripts/build_mahalle_endeksi_a1_manifest.py
```
```powershell
python -I -X utf8 yuvaveriler/scripts/mahalle_endeksi_validate.py
```
TÜİK MEDAS verileri etkileşimli arayüzden alındı. Betikle yeniden indirilemez; yeniden alma yöntemi ham JSON dosyalarındaki `accessMethod` alanında yazılı.

## G. Aşama 2'ye hazırlık

| Ölçüt | Durum | Kanıt |
|---|---|---|
| Akaryakıt, PostGIS'e aktarılabilir nokta/alan verisi | Hazır | `final/fuel.geojson` 647 kanonik kayıt; testler: Konya içi, geçerli geometri, tekil kanonik |
| İbadet yeri, PostGIS'e aktarılabilir veri | Hazır | `final/worship.geojson` 3.266 kanonik; türbe/kurs/bina-only dışlandı |
| EV şarj, koordinatlı istasyon | **Kısmen** | OSM yalnızca 17 istasyon. EPDK 341 istasyonun koordinatı yok; mahalle sayımı yalnızca adrese dayanıyor (222 pilot) |
| Pilot mahalle bağlantısı | Hazır | 204/204 mahalle kapsam satırı; `pilotNeighborhoodId` = mevcut `neighborhoods.id` |
| Demografi (bilgi amaçlı) | İlçe düzeyinde hazır | 31 ilçe, 2025, doğrulandı. Mahalle düzeyi yok |
| Kaynak izlenebilirliği | Hazır | Manifest (SHA-256, lisans, tarih) |

Aşama 2 açısından değerlendirme:
- Akaryakıt ve ibadet yeri Aşama 2'ye hazır.
- EV şarj için iki seçenek var:
  - (a) Kapsam göstergesi yalnızca istasyon sayısı (adres tabanlı) olarak kullanılır.
  - (b) EPDK'dan koordinatlı veri talep edilir.
- Mahalle düzeyinde demografi isteniyorsa TÜİK'e bilgi talebi gerekiyor.

## Aşama 2'ye bırakılan kararlar (§9, uygulanmadı)
- Arayüzde "Güvenli Muhit" adının "Mahalle Endeksi" olarak değiştirilmesi.
- Çevresel risk alanının kaldırılması.
- Akaryakıt ve EV şarjın Ulaşım kategorisine, ibadet yerinin Eğitim ve sosyal yaşam kategorisine eklenmesi.
- Demografinin yalnızca bilgi amaçlı gösterilmesi.
- 250 m ızgaranın korunması.
- Erişim eşiklerinin belirlenmesi.
- Algoritma sürümlerinin yükseltilmesi.

---

## H. Ek görev: Mahalle sınırlarının veri kalitesi ve doğruluğu

Bu bölümde veri tabanına yazılmadı. Sınırlar, adresler ve koordinatlar değiştirilmedi. Bütün sorgular geçici tablolar üzerinde ve ROLLBACK ile çalıştırıldı.

Betikler:
- `apps/api/prisma/mahalle-sinir-kalite-a1.mjs`
- `apps/api/prisma/mahalle-kismi-veri-a1.mjs`
- `yuvaveriler/scripts/mahalle_istatistik_stage.py`

Ayrıntılı sonuç: `yuvaveriler/reports/mahalle-endeksi-a1/boundary-qa.json`

### H.1 Örnek ilanın kök nedeni (`b8190492-…`, "Selçuklu'da Merkezi Konumda Kiralık Ofis")

Konum, 3 sınır kaynağına göre:

| Sınır kaynağı | Koordinatı kapsayan mahalle | Feritpaşa'ya uzaklık |
|---|---|---|
| Veri tabanı (OSM) | Fatih | 47,2 m |
| KBB 2024 (resmî) | FATİH | 34,1 m |
| KBB 2021 (resmî) | FATİH | 34,1 m |

- **Sınır hatası değil.**
  - OSM ve KBB, Feritpaşa ve Fatih sınırlarında 13–24 m (Hausdorff) içinde uyuşuyor.
  - Koordinat bütün kaynaklarda Fatih içinde kalıyor.
- **Çakışma değil.** Nokta tek poligonda; Feritpaşa ile Fatih arasında alan çakışması yok.
- **Algoritma doğru çalışıyor.**
  - Kayıtlı mahallenin poligonu 25 m toleransın dışında kaldığı için sonuç MISMATCH.
  - Resmî KBB sınırı kullanılsaydı da sonuç değişmezdi (34,1 m > 25 m).
- **Gerçek neden: demo kaydında iğne ile adres uyuşmuyor.**
  - Adres kurgusal: "Demo Ticaret Caddesi", "Demo Feritpaşa İş Merkezi". Bu sokak KBB 2025 cadde-sokak listesinde yok.
  - Konum elle iğneyle girilmiş (`MANUAL_PIN`, CONFIRMED).
  - İğne Fatih, Feritpaşa ve Musalla Bağları'nın kesiştiği noktaya yaklaşık 35–47 m mesafede, Fatih tarafında duruyor.
- Hangisinin doğru olduğu (adres mi, iğne mi) veriden çıkarılamaz. İlan sahibinin onayı gerekir. Kayıt değiştirilmedi.

Şekil: `docs/figures/mahalle-endeksi-a1/10-feritpasa-fatih-once-sonra.svg`

### H.2 Tespit algoritması (kaynak kod incelemesi)

- `spatial-query.service.ts`:
  - Kapsama testi `ST_Covers` ile yapılıyor.
  - Bir nokta birden çok poligona düşerse **en küçük alanlı poligon sessizce seçiliyor**. Çakışma kullanıcıya gösterilmiyor.
- `access-presentation.ts`:
  - `BOUNDARY_TOLERANCE_M = 25`.
  - Kapsayan poligon katalog mahallesi değilse, katalog poligonuna uzaklık ≤ 25 m ise sonuç BOUNDARY_AMBIGUOUS, aksi halde MISMATCH. İki durumda da endeks gösterilmiyor.
  - Tolerans değeri, OSM ile KBB arasındaki p95 *ortalama uzaklık* (22,6 m) esas alınarak belirlenmiş.
- Bu çalışmada ölçülen *en büyük sapma* (Hausdorff) daha yüksek: medyan 29,5 m, p95 162,6 m (149 OSM poligonu).

### H.3 204 pilot mahallenin resmî listelerle karşılaştırılması

| Liste (KBB açık veri) | Kayıt | Eksik | Fazla | Mükerrer | Yanlış ilçe |
|---|---|---|---|---|---|
| Kırsal/kırsal olmayan mahalleler 2024 | 204 | 0 | 0 | 0 | 0 |
| Cadde-sokak isim listesi 2025 | 204 | 0 | 0 | 0 | 0 |
| Mahalle sınırları 2024 | 204 | 0 | 0 | 0 | 0 |
| Mahalle sınırları 2021 (tarihsel) | 221 | 21 | 4 | 0 | 0 |

- 2021 farkları, 2021 sonrasında yapılan birleştirmeler ve yeni adlardan kaynaklanıyor. Örnekler:
  - Katalogdaki Araplar, İşgalaman, Karaaslan ve Sedirler 2021 listesinde yok.
  - 2021 listesindeki KAYACIKARAPLAR, KARAASLANDEDE ve KARAASLANÜZÜMCÜ katalogda yok.
  - Bunlar yalnızca **ad değişikliği adayı**; doğrulanmış kabul edilmedi.
  - Güncel 2024/2025 listelerinde fark yok.
- Zincirli ve Çomaklar ilk denemede "bulunamadı/yanlış ilçe" çıktı. Nedeni geoBoundaries ADM2 ilçe sınırlarının kaba olması (Zincirli poligonunun %65'i Karatay ADM2 dışında). İlçe ataması pilot poligonla eşleştirilince ikisi de bulundu.

### H.4 PostGIS sınır denetimi (pilot 204)

| Denetim | Önce: veri tabanı (149 OSM + 55 KBB) | Aday: KBB 2024 resmî |
|---|---|---|
| Geçersiz geometri | 0 | 0 (ham KBB'de de 0) |
| Boş geometri / mükerrer geometri | 0 / 0 | 0 / 0 |
| Örtüşen çift (alan > 0) | **43** (toplam 1,31 km²) | 4 (toplam 0,3 m², çizim kırıntısı) |
| Örtüşen çift ≥ 100 m² | 43 | 0 |
| İç boşluk (toplam) | 459 (0,97 km²) | 207 (4,6 m²) |
| İç boşluk ≥ 100 m² | **206** | 0 |
| İl dışına taşma > 1.000 m² | 0 | 8* |
| Kendi ilçesi dışına taşma > %1 | 46* | 46* |
| Katalog ↔ sınır kimlik/ad uyuşmazlığı | 0 | 0 |

\* Referans olarak kullanılan geoBoundaries ADM1/ADM2 sınırları kaba. KBB'nin resmî poligonları da aynı oranda "taşıyor". Bu yüzden bu satırlar **doğrulanamadı** olarak bırakıldı; hata olarak sayılmadı. Kesin denetim için resmî ilçe sınırı (TKGM/HGM) gerekir.

Kaynak karşılaştırması (OSM ↔ KBB 2024, ad + ilçe tekil eşleşme 204/204):
- 149 OSM poligonu: IoU en düşük 0,906, medyan 0,991.
- IoU < 0,95 olan mahalle: 2 (Hatıp 0,906; Hocacihan 0,938).
- Hausdorff > 25 m: 80 mahalle. Hausdorff > 100 m: 26 mahalle. En yüksekler:
  - Tatlıcak ve Ortakonak: 668 m
  - Alakova: 360 m
  - Hatıp: 355 m
- KBB kaynaklı 55 kayıt KBB 2024 ile birebir aynı (IoU 1).

**Örtüşme ve boşlukların nedeni:** 43 çiftin 43'ü de bir OSM poligonu ile bir KBB poligonundan oluşuyor. Veri tabanı iki kaynağı karıştırdığı için komşu poligonlar ortak kenarda birbirini tutmuyor. Boşluklar da aynı birleşme hattında toplanıyor (şekil 11'de görsel olarak doğrulandı; sayısal olarak hesaplanmadı).

En büyük örtüşmeler (m², küçük poligonun yüzdesi):

| Çift | Örtüşme | Küçük poligonun yüzdesi |
|---|---|---|
| Hatıp / Çayırbağı | 267.680 m² | %3,57 |
| Sarayköy / Hocacihan | 168.543 m² | %5,58 |
| Tatköy / Ardıçlı | 84.842 m² | %0,16 |
| Sarayköy / Hanaybaşı | 82.030 m² | %1,51 |
| Sızma / Ardıçlı | 72.308 m² | %0,14 |

Tam liste ve geometriler: `boundaries/overlaps-current-db.geojson`. Örtüşme alanlarında ilan ya da proje yok. Ortak kenara yalnızca temas eden çiftler `ST_Touches` ile dışarıda bırakıldı.

Boşlukların çözümü (KBB 2024 ile):
- 200 boşluk tek bir KBB mahallesinin içinde kalıyor; resmî kaynakla çözülebilir.
- 253 boşluk 100 m²'nin altında (çizim kırıntısı).
- 6 boşluk (74.395 m²) iki KBB mahallesine bölünüyor. Yama yöntemiyle **atanmadı**.
- Bu 6 alan, tam KBB 2024 setine geçilirse KBB'nin kendi çizimiyle kapanır. Çalışmada hiçbir alanın hangi mahalleye ait olduğu tahmin edilmedi.

Şekil: `docs/figures/mahalle-endeksi-a1/11-pilot-ortusme-bosluk-once-sonra.svg`

### H.5 İlan ve proje taraması (19 ilan + 6 proje)

| Durum | Adet |
|---|---|
| MATCH | 15 |
| MISMATCH | **3** |
| BOUNDARY_AMBIGUOUS | 0 |
| Pilot dışı (Ankara, İzmir, Antalya) | 6 |
| Koordinatsız | 1 |

Uyuşmayan 3 kayıt:

| Kayıt | Adresteki mahalle | Koordinatın düştüğü mahalle | Mesafe |
|---|---|---|---|
| Örnek ofis ilanı | Feritpaşa | Fatih | 47,2 m |
| "Meram'da Geniş Balkonlu 4+1" | Yaka | Köyceğiz | 94,8 m |
| Proje "Meram Vadi Evleri" | Yaka | Köyceğiz | 129,9 m |

Üçünde de:
- KBB 2024 sınırı da koordinatın düştüğü mahalleyi veriyor; sınırdan kaynaklanmıyor.
- Adres demo, konum elle girilmiş (`MANUAL_PIN`).

Notlar:
- Demo adreslerdeki sokak adları KBB 2025 listesinde yok. Bu yüzden sokak denetimi bu veri setinde ayırt edici değil.
- Kayıtlar değiştirilmedi.

Çıktı: `boundaries/listing-project-neighborhood-check.csv`

### H.6 Hazırlanan sınır dosyaları (`yuvaveriler/processed/mahalle-endeksi-a1/boundaries/`)

| Dosya | İçerik |
|---|---|
| `pilot-boundaries-current-db.geojson` | Önce: veri tabanındaki 204 sınırın değiştirilmemiş kopyası |
| `pilot-boundaries-kbb2024-candidate.geojson` | Sonra (aday): 204 mahallenin KBB 2024 resmî poligonu. Ad + ilçe tekil eşleşme; yalnızca `ST_MakeValid` uygulandı, kırpma ve yakalama yapılmadı. Karşılaştırma için IoU ve Hausdorff alanları var. Veri tabanına yazılmadı. |
| `overlaps-current-db.geojson`, `gaps-current-db.geojson`, `overlaps-kbb2024-candidate.geojson` | Sorunlu alanlar |
| `pilot-source-comparison.csv` | Mahalle bazında kaynak karşılaştırması |
| `kbb-mahalle-istatistik-2024.csv` | KBB yapı/konut/işyeri sayıları, xlsx'ten değiştirilmeden aktarıldı |
| `partial-neighborhoods.csv` | 108 kısmi mahallenin kanıt tablosu |

Ham kaynaklar `raw/konya_acikveri/mahalle-endeksi-a1/` altında, değiştirilmeden duruyor (manifest: 34 ham, 25 işlenmiş dosya).

### H.7 Kısmi verili 108 mahalle

Neden kırılımı (bir mahallede birden fazla neden olabilir):
- **106 mahalle:** çekirdek kentsel alan dışında. Bakkal/market (grocery) kapsaması orada doğrulanamadığı için puan boş bırakılıyor.
- **30 mahalle:** OSM yerleşim katmanı yetersiz olduğu için alan tabanlı örneklemeye (AREA_FALLBACK) düşülüyor.
- **2 mahalle:** çekirdek alanda ama AREA_FALLBACK.
- 62'si `RURAL_NEIGHBORHOOD`.

KBB 2024 yapı istatistiği (204/204 eşleşti):

| Gösterge | 108 kısmi mahalle | Tamamlanmış mahalleler |
|---|---|---|
| Konutu olan | 108'inin hepsi | — |
| İşyeri kaydı olan | 106 | — |
| Konut medyanı | 249 | 4.525 |
| İşyeri medyanı | 23 | 404 |

- 19 kısmi mahallede poligon içinde en az bir OSM market/bakkal noktası var.
- Yani bu mahalleler yerleşimsiz değil; eksik olan, ticari kapsamanın doğrulanabildiği bir kaynak.

Kaynak araştırması:

| Kaynak | Durum |
|---|---|
| KBB yapı, konut ve işyeri sayıları 2024 | İndirildi ve hazırlandı. Yerleşim ve işyeri varlığı için kanıt olarak kullanılabilir. `NUFUS` sütununun kaynağı belirtilmemiş; TÜİK değeri olarak sunulmadı. |
| KBB CKAN'da market, bakkal veya işyeri ruhsatı listesi | **Yok** ("market", "bakkal", "işyeri" aramaları 0 sonuç verdi). İlçe belediyelerinden ruhsat verisi talep edilmesi gerekir. |
| OSM bina izleri, Overture/Microsoft bina izleri | Yerleşim katmanını tamamlayabilir. Lisans ve disk değerlendirmesi Aşama 2'de yapılmalı (C: diskinde 296 MB boş yer var). İndirilmedi. |
| Selçuklu muhtarlık ofisleri (KBB) | Ham olarak indirildi. Kişisel ad ve telefon içerdiği için kullanılmadı. |

### H.8 Algoritma önerileri (tolerans artırılmadı, uygulanmadı)

1. Pilot sınırların tek kaynaktan (KBB 2024) alınması. Karışık kaynak, 43 örtüşmenin ve 206 boşluğun kaynağı.
2. Bir nokta birden çok poligona düşerse en küçük alanı sessizce seçmek yerine `OVERLAP_AMBIGUOUS` durumu üretilmesi.
3. Elle girilen iğne (`MANUAL_PIN`) kaydedilirken adresteki mahalle ile koordinatın düştüğü mahalle farklıysa, onaydan önce kullanıcıya uyarı gösterilmesi.
4. Adres doğrulamasında KBB cadde-sokak listesiyle sokak → mahalle tutarlılığının ikincil kanıt olarak kullanılması.
5. Demo ve test kayıtlarına bir işaret eklenmesi; bu kayıtların veri kalitesi metriklerinden dışlanması.
6. Toleransın gerekçesinin yeniden ölçülmesi (ortalama uzaklık yerine Hausdorff). Değerin kendisine dokunulmaması.
7. Kısmi veri için KBB işyeri sayısının "kapsama kanıtı" olarak değerlendirilmesi. Bu bir karar konusu; uygulanmadı.

### H.9 Özet sayılar

| Ölçüt | Değer |
|---|---|
| Beklenen pilot mahalle toplamı | 204 (Karatay 63, Meram 69, Selçuklu 72) |
| Mevcut | 204 |
| Eksik | 0 |
| Geçersiz geometri | 0 |
| Örtüşen çift | 43 (hepsi ≥ 100 m², toplam 1,31 km²) |
| Boşluk bölgesi | 459 (206'sı ≥ 100 m²; 0,97 km²) |
| Uyuşmayan ilan/proje | 3 (2 ilan, 1 proje; hepsi demo iğne/adres farkı) |
| Doğrulamayla çözülen | Örnek ilanın kök nedeni bulundu; 204/204 resmî ad eşleşmesi; aday KBB setinde 43 örtüşme ve 206 boşluk ≥ 100 m² kalmıyor (200 boşluk tek KBB mahallesine düşüyor); Zincirli/Çomaklar eşleşme sorunu çözüldü |
| Çözülemeyen | 3 iğne/adres uyuşmazlığı (sahip onayı gerekir); 6 bölünen boşluk (yalnızca yama yönteminde); 46 ilçe dışı taşma bayrağı (resmî ilçe sınırı yok); 108 kısmi mahalle (market kapsama kaynağı yok) |
| Aşama 2'ye önerilen düzeltme | Pilot sınırların KBB 2024 aday setiyle değiştirilmesi (migration ve onayla); `OVERLAP_AMBIGUOUS` durumu; iğne/adres uyarısı; demo işareti |

---

## I. Ek görev: EPDK Şarj İstasyonları REST servisi

- Bu bölümde veri tabanına yazılmadı; backend ve frontend değiştirilmedi.
- Betik: `apps/api/prisma/epdk-sarj-api-a1.mjs`. Geçici tablolarla çalışıyor, sonunda ROLLBACK yapıyor.
- Ayrıntılı sonuç: `yuvaveriler/reports/mahalle-endeksi-a1/epdk-api-konya.json`.

### I.1 Erişim ve istek biçimi (gerçek isteklerle doğrulandı)

| İstek | Sonuç |
|---|---|
| `GET https://apigateway.epdk.gov.tr/sarjIstasyonlari?swagger=` | 200. Swagger 2.0; GET, gövde `body` (JSON); kimlik doğrulama yok. |
| `GET …/sarjIstasyonlari/`, gövdesiz | 400 (ERR-241, "JSON Schema Validation policy failed") |
| `GET …/sarjIstasyonlari/`, `Content-Type: application/json`, gövde `{}` | **200**. 17.408 istasyon, 16,4 MB, yanıt süresi 1,8 sn. |
| Gövde `{"sarjIstasyonuNo":"…"}`, `{"hizmetSekli":"OZEL"}` | 429 (ERR-227, "QUOTA limit") |

Kota kuralı EPDK kılavuzunda yazılı:
- Parametresiz sorgu saatte en fazla 1 kez.
- Parametreli sorgu dakikada en fazla 1 kez.

Parametreli sorgunun yanıt biçimi bu nedenle **doğrulanamadı**. Tam liste zaten alınmış olduğu için tekrar denenmedi.

Notlar:
- Windows'ta curl, sertifika iptal sunucusuna ulaşamadığı için `--ssl-revoke-best-effort` gerektirdi.
- Ham dosyalar `yuvaveriler/raw/epdk_api/` altında, değiştirilmeden saklanıyor:
  - `sarj-istasyonlari-tum-2026-12-21.json` (sha256 `bb5d0c3f…2921`)
  - `swagger.json`
  - `kilavuz-sarj-istasyonlari-rest.docx`

### I.2 Alan envanteri (gerçek yanıt)

Zarf alanları: `statusCode`, `statusDescription`, `message`, `columnNames`, `numRows`, `result`, `elapsedTime`, `errors`, `data[]`.

İstasyon kaydı (15 alan, 17.408 kaydın hepsinde dolu):

| Alan | Anlam |
|---|---|
| `sarjIstasyonuNo` | İstasyon kimliği, ör. `ŞRJ/10031`. Tekil. |
| `sarjIstasyonuAdi` | İstasyon adı |
| `hizmetSekli` | `HALKA_ACIK` / `OZEL` |
| `yesilSarjIstasyonuMu` | `EVET` / `HAYIR` |
| `sarjAgiIsletmecisiUnvan`, `sarjAgiIsletmecisiLisansNo` | Şarj ağı işletmecisi ve lisans numarası |
| `sarjIstasyonuIsletmecisi` | İstasyon işletmecisi |
| `marka` | Marka |
| `olumluGorusVerenDagitimSirketiLisansNo`, `…LisansUnvani`, `dagitimSirketiOlumluGorusBelgeNumarasi` | Dağıtım şirketi bilgisi |
| `adres` | Serbest metin, ör. "… Mahallesi … Selçuklu / KONYA" |
| `enlem`, `boylam` | **WGS84 ondalık derece, sayısal. 17.408 kaydın hepsinde var.** |
| `soketler[]` | `soketNo` (tekil), `soketTipi` (AC/DC), `soketTuru` (AC_TYPE2, DC_CCS, DC_CHADEMO), `soketGucu` (kW, metin) |

Yanıtta bulunmayan alanlar:
- **Ayrı il, ilçe ve mahalle alanları yok.** Bunlar yalnızca `adres` metninden ayrıştırılabiliyor; ayrıştırılan değerler doğrulanmış sayılmadı.
- **Şarj ünitesi düzeyi yok.** Model iki katmanlı: istasyon → soket.
- Fiyat, anlık uygunluk ve çalışma saati yok.

Türkiye geneli:
- 13.322 halka açık, 4.086 özel istasyon.
- 51.251 soket.
- 1 soket kendi içinde tutarsız: `SKT/62480` tipi DC, türü AC_TYPE2.
- Koordinat hassasiyeti: 10.816 kayıt 6 ondalık basamaklı; 510 kayıt 3 veya daha az basamaklı (yaklaşık 110 m ya da daha kaba).

Örnek kayıt:

```json
{"sarjIstasyonuNo":"ŞRJ/10031","sarjIstasyonuAdi":"Shell Bedir Konya","sarjIstasyonuIsletmecisi":"TRUGO AKILLI ŞARJ ÇÖZÜMLERİ SANAYİ VE TİCARET ANONİM ŞİRKETİ",
 "sarjAgiIsletmecisiLisansNo":"ŞH/11009-3/00007","sarjAgiIsletmecisiUnvan":"TRUGO AKILLI ŞARJ ÇÖZÜMLERİ SANAYİ VE TİCARET ANONİM ŞİRKETİ",
 "adres":"Bedir Mahallesi Yeni İstanbul Caddesi  No:281 Selçuklu / KONYA","hizmetSekli":"HALKA_ACIK","marka":"Trugo",
 "olumluGorusVerenDagitimSirketiLisansNo":"ED/101-25/032","olumluGorusVerenDagitimSirketiLisansUnvani":"Meram Elektrik Dağıtım Anonim Şirketi",
 "enlem":37.900256,"boylam":32.489618,"yesilSarjIstasyonuMu":"EVET","dagitimSirketiOlumluGorusBelgeNumarasi":"111",
 "soketler":[{"soketNo":"SKT/24147","soketTipi":"DC","soketTuru":"DC_CCS","soketGucu":"180"},{"soketNo":"SKT/24148","soketTipi":"DC","soketTuru":"DC_CCS","soketGucu":"180"}]}
```

### I.3 Konya

Konya kümesi, koordinatı KBB 2024 mahalle sınırları birleşiminin içinde kalan istasyonlardır.

| Ölçüt | Değer |
|---|---|
| Konya istasyonu | **360** |
| Koordinatı olan | **360 (%100)** |
| Halka açık / özel | **303 / 57** |
| Soket (toplam / halka açık istasyonlarda) | 986 / 801 (AC_TYPE2 497, DC_CCS 489) |
| Yeşil şarj | 135 |
| Pilot 3 ilçedeki istasyon (halka açık) | 270 (217) |
| İstasyonlu pilot mahalle (halka açık istasyonlu) | 74 (68) / 204 |
| Adres ilçesi ile koordinatın düştüğü ilçe | Selçuklu 150/151, Meram 52/51, Karatay 68/68 |

Koordinat denetimleri:
- **Konya sınırı**
  - 359 kaydın hem adresi hem koordinatı Konya.
  - `ŞRJ/6610` ("LADİK GÖKKUŞAĞI RESTORANT"): adres Sarayönü/Konya, koordinat İstanbul'da (41,008 / 28,978). **Koordinat hatalı.** Kayıt Konya kümesine alınmadı; düzeltme tahmin edilmedi.
  - `ŞRJ/5647`: adreste il yazmıyor, koordinat Konya Ereğli'de. Kümeye alındı ve işaretlendi.
- **Mahalle eşleşmesi.** Adresteki mahalle ile koordinatın KBB'deki mahallesi:
  - 297 kayıtta aynı.
  - 61 kayıtta farklı (`ADDRESS_MAHALLE_DIFFERS_FROM_COORD`). Nedeni sınıra yakınlık ya da hatalı adres/koordinat olabilir; ayırt edilmedi.
  - 2 kayıtta karşılaştırma yapılamadı.
- **Aynı nokta:** 10 grupta 24 istasyon tam olarak aynı koordinatta. Örnek: aynı bayide farklı marka ünitelerinin ayrı lisanslanması (Attarlar Audi/Cupra). Bunlar istasyon numarasına göre ayrı kayıtlar ve **mükerrer sayılmadı**. 25 istasyonun 10 m içinde başka bir istasyon var.
- **Düşük hassasiyet:** 20 kayıtta 3 ya da daha az ondalık basamak var.
- **Geçersiz koordinat:** boş 0, Türkiye kutusu dışında 0, enlem/boylam yer değiştirmesi 0. Tek hatalı kayıt yukarıdaki `ŞRJ/6610`.

### I.4 Mevcut kaynaklarla karşılaştırma

**KBB portalındaki EPDK 2025 listesi (341 istasyon, koordinatsız)** ile istasyon numarası üzerinden:
- 288'i API'de de var; 53'ü API'de yok (büyük olasılıkla kapanmış ya da devredilmiş; doğrulanmadı).
- API'de olup eski listede olmayan Konya istasyonu: 73.
- Eşleşen 288 kayıtta görülen değişiklikler:

| Değişiklik | Kayıt |
|---|---|
| Ad | 13 |
| Adres | 3 |
| Soket sayısı | 7 |
| Hizmet şekli (HALKA_ACIK → OZEL) | 5 |

- Eski yöntem pilot mahalleyi adresten bulmuştu. Bunu API koordinatının düştüğü pilot mahalleyle karşılaştırdım:

| Sonuç | Kayıt |
|---|---|
| Aynı mahalle | 171 |
| Farklı pilot mahalle | **20** |
| Adresle bulunamamış, koordinatla pilot mahallede | 23 |
| İkisi de pilot dışı | 74 |

  Koordinat, adres eşleşmesinin yanılgılarını ortaya çıkarıyor.

**OSM (17 istasyon + 7 şarj noktası)** ile 50 m içinde, ad/marka belirteci üzerinden:

| OSM kaydı | Sonuç |
|---|---|
| İstasyon | 2 kesin eşleşme (mesafe + ad); 1 eşleşme birden çok aday arasından adla; 2 belirsiz (birden çok EPDK adayı); **12'sinin 50 m içinde EPDK kaydı yok** |
| Şarj noktası | 6'sı yalnızca mesafeyle eşleşti (doğrulanmadı); 1'i eşleşmedi |

- Eşleşmeyen 12 OSM istasyonunun bir kısmı EPDK'ya göre konum farkı olabilir (51–134 m). Bir kısmı kapanmış ya da kayıt dışı olabilir. Örnek: "Tesla Supercharger"ın en yakın EPDK kaydı 7 km uzakta; bu, Tesla'nın EPDK listesinde ayrı bir konumda olabileceğini düşündürüyor.
- Zorla eşleştirme yapılmadı.

### I.5 Lisans ve kullanım koşulları

Aranan yerler:
- EPDK web servisleri sayfası
- Swagger
- Kullanım kılavuzu (docx)
- Web araması

**Bulunan:**
- Açık bir lisans, yeniden yayım ya da ticari kullanım hükmü yok.
- Kılavuz yalnızca erişim ve kota kurallarını içeriyor.
- Servis herkese açık, kimlik doğrulama istemiyor.
- Şarj Hizmeti Yönetmeliği istasyon bilgisinin kamuya gösterilmesini amaçlıyor. Bu bir izin metni değil.

**Değerlendirme: kullanım koşulu belirsiz.**
- Kaynak gösterilerek ("Kaynak: EPDK Şarj İstasyonları Web Servisi") uygulama içinde nokta ve erişim hesabında kullanmak düşük riskli görünüyor. Bu bir hukuki görüş değildir.
- Ham verinin toplu olarak yeniden yayımlanması ve kalıcı saklanması için EPDK'dan **yazılı teyit** (Bilgi Edinme / CİMER) alınması önerilir.

**KVKK:**
- 5 işletmeci adı gerçek kişi adı görünümünde (11 Konya istasyonu).
- İşlenmiş çıktıda bu adlar boşaltıldı ve `OPERATOR_POSSIBLY_NATURAL_PERSON_REDACTED` işaretiyle belirtildi.
- Ham dosyada adlar duruyor; arayüzde istasyon işletmecisi gösterilmemeli.

**Kota:**
- Saatte 1 tam liste alınabiliyor; günlük ya da haftalık yenileme için yeterli.
- Uygulama API'yi canlı olarak çağırmamalı; anlık kullanım için uygun değil.

### I.6 Entegrasyon uygunluğu

| Kullanım | Uygunluk | Gerekçe |
|---|---|---|
| Haritada gösterim | **Uygun** | %100 koordinatlı; istasyon kimliği tekil; soketler ayrı tabloda |
| En yakın şarj istasyonu | **Uygun** (koşullu) | Konya'da 1 hatalı koordinat dışlandı; 20 düşük hassasiyetli kayıt işaretli; aynı noktadaki istasyonlar "konum" düzeyinde birleştirilmeli |
| Hizmet erişim puanı | **Uygun** (koşullu) | Yalnızca `HALKA_ACIK` (303) kullanılmalı; soket gücü (AC ≤ 22 kW, DC ≥ 60 kW) ayrı gösterge olabilir; eşikler Aşama 2 kararı |
| Mahalle ataması | Koordinattan yapılmalı | Adres mahallesi 61 kayıtta koordinattan farklı; adres tabanlı eşleşme 20 pilot kayıtta yanlış mahalle veriyordu |
| Öncelikli kaynak | **EPDK API** | OSM yalnızca tamamlayıcı ya da denetim kaynağı olmalı (17 kayıt; 12'si EPDK ile eşleşmiyor) |

Hazırlanan çıktılar (`yuvaveriler/processed/mahalle-endeksi-a1/epdk-api/`):
- `konya-sarj-istasyonlari.geojson`: 360 istasyon. Koordinatlar EPDK'dan geldiği gibi; kalite işaretleri, KBB mahallesi ve pilot mahalle eklendi.
- `konya-sarj-soketleri.csv`: 986 soket, istasyon numarasına bağlı.

Manifest güncellendi (37 ham, 27 işlenmiş dosya). Doğrulama 20/20 PASS.
