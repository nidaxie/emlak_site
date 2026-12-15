# FAZ 5.2A: Yapılandırılmış adres altyapısı ve backend adres temeli

> Tarih: 2026-12-10 · Branch: `dev/entegrasyon` · HEAD: `888b9a5` · Commit / push yapılmadı.
> Sistem production-ready değildir. Hazards uçlarındaki bilinen veri sızıntısı release blocker olarak durur. Bu fazda o modüle dokunulmadı ve yeni adres altyapısı ona bağlanmadı.

## 1. Yönetici özeti

- Konum kataloğu güvenilir kaynağa (TurkiyeAPI 2025 veri dosyaları, `apps/api/prisma/data/turkey/*.json`) bağlandı. Her katalog satırı `sourceId` taşıyor. Public uçlar ve yazma validasyonu yalnız bu satırları kabul ediyor.
- 81 il, 973 ilçe ve 31.922 mahalle grubu gerçek ID'leri değişmeden eşleşti. Bağımlılığı olmayan 723 il, 761 ilçe ve 798 mahalle test satırı transaction içinde silindi. Bağımlı tek zincir (1 il, 1 ilçe, 1 mahalle, 1 silinmiş ilan) FAZ 5.6 listesine yazıldı.
- Posta kodu modeli eklendi: 5 haneli string ve kaynak durumu (`OFFICIAL` / `ESTIMATED` / `DERIVED`). 31.688 mahalleye kaynaktan dolduruldu. 235 mahallede kaynak çelişkili olduğu için boş bırakıldı.
- Köy desteği için veri modeli (`settlementType`) hazır. Köy verisi yüklenmedi: **BLOCKED: TRUSTED DATA SOURCE REQUIRED** (lisans belirsiz, indirme onayı yok; bkz. §7).
- İlan ve projeye yapılandırılmış adres alanları, ortak validasyon, standart `address` üretimi, normalizasyon ve SHA-256 fingerprint eklendi. Eski serbest metin akışı korunuyor.
- Testler:
  - API unit: 25 suite, 162/162 PASS (yeni `address.spec.ts` 61 test).
  - API E2E (`--runInBand`, emlak_test): 14 suite, 126/126 PASS (yeni suite 17 test).
  - Build, web typecheck/lint/build PASS. API lint: bizim dosyalarda 0, toplam 33 hata (hepsi Elif'in dosyalarında, baseline ile aynı).
  - Docker sağlıklı.
- FAZ 4B **tarayıcı** regresyonu bu fazda çalıştırılmadı (§25). Bu yüzden FAZ 4B REGRESSION = PARTIAL.

## 2. Başlangıç Git ve ortam durumu

| Öğe | Durum |
|---|---|
| Branch / HEAD | `dev/entegrasyon` / `888b9a5` |
| Çalışma ağacı | FAZ 5.1'den kalan izlenmeyen dosyalar (`FAZ-5.1-geoapify-raporu.md`, `research/faz-5.1/`) ve değişmiş `.env.example` (FAZ 5.2A öncesi) |
| Migration | 23 migration, dev (`emlak`) ve test (`emlak_test`) DB'de 23 uygulanmış |
| DB | PostgreSQL 16.9 + PostGIS 3.5.2, container `emlak-site-postgres-1`, host port 5433 |
| Baseline test | API unit 24 suite / 101, API E2E 13 suite / 109 (FAZ 4B.4 raporu) |
| Prisma drift | `emlak_test` üzerinde salt-okunur `migrate diff`: yalnız Elif'in önceden bilinen drift'i (6 hazard tablosu, 4 enum, GIST index'ler). Yeni FAZ 5.2A nesneleri sıfır fark üretir. Diff SQL'i **uygulanmadı** |

Yedek: `docker-data/backups/emlak-pre-faz52a-20261210-152017.dump` (1,58 MB, 41 TABLE DATA girdisi, `docker-data/` gitignore'da).

## 3. Mevcut konum kataloğunun başlangıç analizi

| Tablo | Satır | Kaynakta |
|---|---:|---:|
| cities | 805 | 81 |
| districts | 1.735 | 973 |
| neighborhoods | 32.721 | 32.254 satır / 31.922 (ilçe, ad) grubu |

- Fazla satırlar E2E fixture'larının dev DB'ye yazdığı test şehirleri ("AdminCity 22", "Phase5 …", "Faz361 Sehir …" gibi) ve gerçek illerin altına açılmış test ilçeleriydi. Bunların bir örneği gerçek Konya altındaki `Selcuklu`.
- Kaynakta 244 (ilçe, ad) grubu 576 satır kapsıyor. Aynı ilçede aynı isimli birden çok mahalle var. DB'de `(districtId, name)` unique olduğu için bunlar tek satırda tutuluyordu.
- 234 grupta posta kodları çelişiyor. Bütün kaynak posta kodlarının ilk iki hanesi il plakasıyla aynı (0 uyumsuzluk).

## 4. Gerçek ve test kaynaklı konumların ayrılması

Ayrım isim benzerliğiyle değil, güvenilir kaynakla eşleşmeyle yapıldı (`apps/api/prisma/sync-location-catalog.mjs`):

- **İl:** isim + plaka kodu kaynakla birebir eşleşmeli.
- **İlçe:** eşleşen ilin altında isimle eşleşmeli.
- **Mahalle:** eşleşen ilçenin altında isim grubuyla eşleşmeli. `sourceId` grubun en küçük kaynak ID'si olur.

Eşleşen satırlara `sourceId` yazıldı. Satır ID'lerine dokunulmadı. `sourceId IS NULL` olan satır katalog dışıdır.

- Public il filtresi: `sourceId IS NOT NULL AND code ∈ 01..81` (`address-catalog.ts` → `catalogCityWhere`).
- Yazma validasyonu: üç seviyede `sourceId IS NOT NULL` ve hiyerarşi tutarlılığı (`assertCatalogLocation`). Uyumsuzlukta `400 Invalid location`.
- Test fixture'ları sentetik `sourceId = -1` kullanır (`apps/api/test/catalog-fixture.ts`). Bu satırlar yalnız `emlak_test`'te var. Gerçek kaynak ID'leri pozitif.

Dry-run (dev): il 81/81, ilçe 973/973, mahalle grubu 31.922/31.922 eşleşti, çakışma 0.

### Katalog karşılaştırma tablosu

| Katalog | Önce | Sonra | Eklenen | Silinen | Public dışı bırakılan |
|---|---:|---:|---:|---:|---:|
| İl | 805 | 82 | 0 | 723 | 1 |
| İlçe | 1.735 | 974 | 0 | 761 | 1 |
| Mahalle | 32.721 | 31.923 | 0 | 798 | 1 |

"Eklenen" 0'dır: yeni konum satırı yaratılmadı, mevcut gerçek satırlar `sourceId` ile işaretlendi (81 / 973 / 31.922). Gerçek Konya altındaki test `Selcuklu` ilçesi (`4286c248-…`, 0 ilan, 0 proje, katalog mahallesi 0) silinenler arasında.

## 5. Katalog temizleme sonuçları

- Komut: `node prisma/sync-location-catalog.mjs --apply --cleanup-unreferenced --report=research/faz-5.2a/dev-catalog-sync.json`.
- Tek transaction. Silme sırası çocuktan ebeveyne: mahalle, sonra ilçe, sonra il. Her silme `NOT EXISTS` korumalı (ilan, proje, alt kayıt, Elif'in `neighborhood_pois` / `neighborhood_demographics` / `neighborhood_analyses` / `neighborhood_boundaries` tabloları). CASCADE'e güvenilmedi, FK kontrolleri kapatılmadı.
- Prova: aynı yedekten açılan `emlak_faz52a_rehearsal` DB'de birebir aynı sonuç alındı. İkinci koşu 0 güncelleme yaptı (idempotent). Prova DB'si sonra silindi.
- Rapor dosyası: `research/faz-5.2a/dev-catalog-sync.json`.

## 6. Temizlenemeyen bağımlı test kayıtları (FAZ 5.6 listesi)

| Seviye | ID | Ad | Bağımlılık |
|---|---|---|---|
| İl | `f7b29b9a-6efa-425f-8357-9e0c724b974d` | AdminCity 22 | 1 ilçe |
| İlçe | `8d439e8e-7111-4654-8af2-503b01515070` | Selcuklu | 1 mahalle, 1 ilan |
| Mahalle | `51fd250a-c827-40f3-b456-9fc681ee8077` | Yazir | 1 ilan |
| İlan | `e20bbca5-80e2-408e-948e-0f6fd8e61057` | "Phase4 bireysel favori" | INACTIVE, soft-deleted |

Zincir public listelerde görünmez ve yeni yazmalarda reddedilir (`sourceId` NULL). İlanın veya kullanıcının silinmesi FAZ 5.6 dummy veri düzenlemesine bırakıldı.

## 7. Köy adresi desteği ve veri kaynağı

- **Model hazır:** `neighborhoods.settlementType` (`NEIGHBORHOOD` varsayılan, `VILLAGE`). Standart adres köyde "Köyü" ekini kullanır (`address-format.ts` → `settlementLabel`). Testlerle doğrulandı (unit: "formats a village address", E2E: "supports village addresses").
- **Veri:** TurkiyeAPI deposunda `datasets/villages.json` (18.183 köy; id, ad, il, ilçe, posta kodu, durum) bulundu. Yüklenmedi, çünkü:
  1. Depo MIT lisanslı ama veri setinin kendi lisansı belirtilmemiş. Upstream kaynaklar TÜİK MEDAS, PTT, MSB vb.
  2. Dosyanın indirilmesi kullanıcı onayı gerektiriyor.
  3. Aynı ilçede aynı isimli köy ve mahalle `(districtId, name)` unique kısıtına takılabilir. Import öncesi çözüm kararı gerekiyor.
- Sahte köy satırı üretilmedi. Geoapify ile köy taraması yapılmadı.
- **Durum: BLOCKED: TRUSTED DATA SOURCE REQUIRED.** Gerekenler: lisans/kullanım izni teyidi, indirme onayı, isim çakışması kararı.

## 8. Posta kodu veri modeli ve import sonuçları

- Alanlar: `neighborhoods.postalCode VARCHAR(5)` ve `postalCodeStatus` (enum).
- CHECK kısıtları: biçim `^[0-9]{5}$`, ayrıca kod ve durum birlikte dolu ya da birlikte boş olmalı.
- Doldurma kaynaktan yapıldı ve idempotent. Grup içinde tüm satırlar aynı kodu taşımıyorsa kod yazılmadı. İsimden tahmini kod üretilmedi.

| Durum | Mahalle |
|---|---:|
| OFFICIAL | 31.583 |
| ESTIMATED | 36 |
| DERIVED | 69 |
| Boş (234 çelişkili grup + 1 bağımlı test mahallesi) | 235 |

- 0 ile başlayan kod sayısı 4.549. String tip baştaki sıfırı koruyor.
- API: `GET /locations/districts/:id/neighborhoods` yanıtına additive `settlementType`, `postalCode`, `postalCodeStatus` eklendi.
- İlan ve proje `postalCode` alanında ilk iki hane il plakasına eşit olmalı (`address-rules.ts`).

## 9. Property adres veri modeli

### Veri modeli tablosu

| Model | Alan | Tip | Nullable | Validasyon | Kullanım amacı |
|---|---|---|---|---|---|
| City | `sourceId` | INTEGER | Evet | — | Katalog kimliği. NULL = katalog dışı |
| District | `sourceId` | INTEGER | Evet | — | Katalog kimliği |
| Neighborhood | `sourceId` | INTEGER | Evet | — | Katalog kimliği |
| Neighborhood | `settlementType` | enum SettlementType | Hayır (varsayılan NEIGHBORHOOD) | NEIGHBORHOOD / VILLAGE | Mahalle / köy ayrımı |
| Neighborhood | `postalCode` | VARCHAR(5) | Evet | CHECK 5 hane | Posta kodu önerisi |
| Neighborhood | `postalCodeStatus` | enum PostalCodeStatus | Evet | CHECK kod ile çift | Kaynak güveni |
| Property | `addressKind` | enum AddressKind | Evet (NULL = legacy) | Tipe göre izinli küme | Adres türü |
| Property | `street` | VARCHAR(100) | Evet | ≤100, `<>` yok | Cadde / sokak |
| Property | `buildingNo` | VARCHAR(20) | Evet | `BUILDING_NO_PATTERN`, en az bir 1–9 rakamı | Dış kapı no (string) |
| Property | `buildingName` | VARCHAR(80) | Evet | ≤80 | Apartman adı |
| Property | `siteName` | VARCHAR(80) | Evet | ≤80, `inSite` gerekir | Site adı |
| Property | `blockName` | VARCHAR(30) | Evet | ≤30, `inSite` gerekir | Blok |
| Property | `postalCode` | VARCHAR(5) | Evet | CHECK + plaka uyumu | Posta kodu |
| Property | `addressNote` | VARCHAR(300) | Evet | ≤300, public'te gizli | Tarif / ek bilgi |
| Property | `cadastralBlock` | VARCHAR(20) | Evet | `CADASTRAL_PATTERN`; `0` = adasız parsel | Ada |
| Property | `parcelNumber` | VARCHAR(20) | Evet | `CADASTRAL_PATTERN`, 0 olamaz | Parsel |
| Property | `addressFingerprint` | CHAR(64) | Evet | CHECK `^[0-9a-f]{64}$`; istemci gönderemez | Tekrar / değişiklik tespiti |
| Project | yukarıdakiler, `buildingName` hariç | aynı | Evet | aynı + CHECK `addressKind <> 'PARCEL'` | Proje adresi |

- Yeni `formattedAddress` kolonu eklenmedi. Standart adres mevcut `address` alanına yazılıyor.
- Property'nin `latitude` / `longitude` / `location` (PostGIS) alanları ve `properties_sync_location` trigger'ı değişmedi.

## 10. Project adres veri modeli

- Alanlar tablodakiyle aynı, `buildingName` yok: proje adı kullanılıyor ve adres üretiminde bina adı geçmiyor.
- `blockCount` blok adı değildir. Yalnız bağlı ilanlarda blok zorunluluğunu tetikler (`blockCount > 1`).
- Project için PostGIS, koordinat zorunluluğu veya koordinat onayı eklenmedi (kapsam dışı).

## 11. Taşınmaz türüne göre adres kuralları

### Adres iş kuralları tablosu

| Alan | Daire | Müstakil ev | Villa | İşyeri | Arsa | Konut projesi |
|---|---|---|---|---|---|---|
| `addressKind` | BUILDING / UNNUMBERED | BUILDING / UNNUMBERED | BUILDING / UNNUMBERED | BUILDING / UNNUMBERED | yalnız PARCEL | BUILDING / UNNUMBERED (DB CHECK) |
| İl / ilçe / mahalle | Zorunlu, katalog | Zorunlu, katalog | Zorunlu, katalog | Zorunlu, katalog | Zorunlu, katalog | Zorunlu, katalog |
| `street` | BUILDING: zorunlu | BUILDING: zorunlu | BUILDING: zorunlu | BUILDING: zorunlu | Opsiyonel (Paket 1 düzeltmesi: kod baştan beri izin veriyordu, tablo hatalıydı) | BUILDING: zorunlu |
| `buildingNo` | BUILDING: zorunlu; UNNUMBERED: yasak | aynı | aynı | aynı | Yasak | BUILDING: zorunlu; UNNUMBERED: yasak |
| `buildingName` | Opsiyonel | Opsiyonel | Opsiyonel | Opsiyonel | Yasak | Alan yok |
| `siteName` | `inSite` ise zorunlu, değilse yasak | aynı | aynı | aynı | Yasak | Opsiyonel |
| `blockName` | `inSite` ve (proje `blockCount > 1` veya Paket 1 ile `siteHasMultipleBlocks=true`) ise zorunlu | aynı | aynı | aynı | Yasak | Opsiyonel |
| Ada / parsel | UNNUMBERED: not yoksa ikisi | aynı | aynı | aynı | İkisi zorunlu (ada `0` olabilir) | UNNUMBERED: not yoksa ikisi |
| `addressNote` | UNNUMBERED: ada/parsel yoksa ≥10 karakter | aynı | aynı | aynı | Opsiyonel | UNNUMBERED: ada/parsel yoksa ≥10 karakter |
| `postalCode` | Opsiyonel, plaka uyumlu | aynı | aynı | aynı | aynı | aynı |

- Kaynak: `apps/api/src/modules/address/address-rules.ts` (`allowedAddressKinds`, `forbiddenAddressFields`, `structuredAddressProblems`).
- Eksik alanlar taslakta kabul edilir. Yayındaki kayıtta ve yayına alırken engellenir. Tür uyumsuzluğu, posta kodu uyumsuzluğu ve yasak alan her durumda engellenir.

## 12. Numaralandırılmamış adres yaklaşımı

- `addressKind = UNNUMBERED`. Sahte değer kabul edilmez: `buildingNo` gönderilemez, ayrıca `0`, `-`, `yok`, `bilinmiyor` desenle reddedilir.
- Alternatif tanımlayıcı şarttır: ada + parsel **veya** en az 10 karakterlik `addressNote`.
- Unit testler: "accepts an unnumbered address only with an alternative identifier". E2E: "validates unnumbered, site and postal code rules", "supports unnumbered projects and incomplete drafts".

## 13. Arsa ada/parsel altyapısı

- Arsa yalnız `PARCEL` olabilir. Ada ve parsel zorunlu. Bina, site ve blok alanları yasak.
- Ada `0`, adası olmayan parseli gösterir (TKGM kullanımı; doğrulanmadı, §29). Ada boşsa standart adreste yalnız "Parsel: x" görünür. Boş ada asla "0" olarak gösterilmez.
- Normalizasyon baştaki sıfırları atar (`0125` → `125`).
- E2E: arsa kaydı, yayına alma, BUILDING ile arsa reddi, adasız arsanın yayında "Ada is required" ile engellenmesi.

## 14. Site ve blok kuralları

- İlanda `siteName` ve `blockName` için `inSite = true` gerekir. `inSite = true` iken site adı zorunludur.
- Bağlı projenin `blockCount > 1` ise blok zorunludur (`projectBlockCount`, `properties.service.ts`).
- İlan siteden çıkarılırsa (`inSite: false`) kayıtlı site ve blok değerleri otomatik temizlenir. İstekte açıkça gönderilirse 400 döner.
- E2E: "validates unnumbered, site and postal code rules", "protects other developers and never rewrites linked listings" (3 bloklu projede blok zorunluluğu).

## 15. Ortak adres validasyon servisi

Modül: `apps/api/src/modules/address/`

| Dosya | Görev |
|---|---|
| `address-normalizer.ts` | Metin temizleme, arama anahtarı, bina no / ada-parsel / posta kodu normalizasyonu ve desenleri |
| `address-format.ts` | Standart adres üretimi |
| `address-fingerprint.ts` | SHA-256 fingerprint |
| `address-rules.ts` | Türe göre kurallar ve problem listesi |
| `address-catalog.ts` | Katalog filtreleri ve `assertCatalogLocation` |
| `structured-address.ts` | `resolveStructuredAddress` (birleştirme, kural, katalog, üretim), sunum (owner / public) |
| `structured-address.dto.ts` | DTO mixin'leri (`WithPropertyAddressFields`, `WithProjectAddressFields`) |

- İlan servisleri (`/properties`, `/user-properties`, `/developer-properties` tek `PropertiesService`) ve `ProjectsService` aynı resolver'ı kullanır. Validasyon kopyalanmadı.
- Yayın kontrolleri `property-publication.ts` ve `project-rules.ts` içinde aynı kural fonksiyonunu çağırır.

## 16. Standart açık adres üretimi

- Biçim: `Mahalle/Köy, Cadde/Sokak, Site, Blok, Bina adı, No: x, [Ada: a, Parsel: p], [posta kodu ]İlçe/İl`.
- Örnek (E2E): `Yazır Mahallesi, Örnek Sokak, Yuva Apartmanı, No: 24/B, 42050 Selçuklu/Konya`.
- Boş parçalar atlanır; "null", ",," veya ", ," oluşmaz. "Mahallesi", "Köyü", "Blok" ekleri ve son sokak kelimesi tekrarlanmaz.
- İsimler katalogdan alınır, istemciden alınmaz.
- Üst sınır 500 karakter. Aşılırsa 400 döner; metin kırpılmaz.
- Konum eksik taslakta `address` ve fingerprint `null` kalır.

## 17. Adres normalizasyonu

- Unicode NFC. Görünmez karakterler (C0/C1 kontrol, zero-width, bidi, U+2028/2029, BOM) atılır. Boşluklar tekilleştirilir. Boş string `null` olur.
- Türkçe karakterler korunur. `Selçuklu` ve `Selcuklu` birleştirilmez (unit test).
- Arama anahtarı tr-TR küçük harf kullanır ve kısaltmaları açar: mah, cad/cd, sk/sok, blv, apt, sit, blk.
- `buildingNo`: "No:" öneki ve boşluklar atılır, büyük harfe çevrilir (`no: 24 / b` → `24/B`).
- `postalCode`: sayı olarak gelse bile string ve 5 hane. Baştaki sıfır korunur.
- `<` ve `>` içeren metin reddedilir.

## 18. Address fingerprint mekanizması

- SHA-256, girdi sabit sıralı JSON dizisi: `yuva-address-v1`, `TR`, il / ilçe / mahalle ID (küçük harf), tür, arama anahtarı normalize edilmiş sokak, bina no, bina adı, site, blok, ada, parsel, posta kodu.
- `addressNote`, fiyat, fotoğraf ve diğer alanlar girmez.
- Yalnız sunucu üretir. DTO whitelist'i istemcinin `addressFingerprint` göndermesini 400 ile reddeder.
- Unit: deterministik, boşluk/harf/kısaltma farkına duyarsız, 12 alanın her biri değişince değişiyor, not ve fiyat etkilemiyor.
- E2E: fiyat/açıklama PATCH'i fingerprint'i değiştirmiyor, `buildingNo` PATCH'i değiştiriyor, `addressNote` PATCH'i değiştirmiyor.

## 19. API sözleşmesi değişiklikleri

Hepsi additive:

- Locations: yalnız katalog satırları; katalog dışı ebeveyn için 404; mahalle yanıtında `settlementType`, `postalCode`, `postalCodeStatus`.
- İlan / proje create ve PATCH: yeni opsiyonel alanlar (§9).
- Yazmada katalog dışı veya hiyerarşisi uyuşmayan konum `400 Invalid location`. Bu, legacy kayıtlar için de geçerli; eskiden test şehirleri kabul ediliyordu.
- Yanıtlar: owner/admin tüm alanları alır. Public `addressNote` ve `addressFingerprint` almaz.
- Proje `publicationProblems` alan adlarını döner (`street`, `buildingNo`, `addressNote`…).
- Detay: `docs/api-endpoints.md` → "FAZ 5.2A: Yapılandırılmış adres".

## 20. Legacy uyumluluk ve geçiş stratejisi

- `addressKind = NULL` olan kayıt legacy sayılır. Serbest metin `address` eskisi gibi kabul edilir ve 5–300 karakter kuralıyla yayınlanır. Dev DB'deki 144 ilan ve 1 projenin tamamı legacy, hiçbiri değiştirilmedi.
- Legacy kayda `addressKind` olmadan yapılandırılmış alan gönderilirse 400 döner (örtük geçiş yok). `addressKind` ile birlikte gönderilirse kayıt yapılandırılmışa geçer ve `address` sunucuda üretilir.
- Yapılandırılmış kayıtta istemci `address` gönderirse 400 döner. `addressKind` temizlenemez.
- `REQUIRE_STRUCTURED_ADDRESS_FOR_PUBLISH = false` (`address-rules.ts`). FAZ 5.3'te yeni form yayına girince açılması planlanıyor.
- Mevcut web formu `address` göndermeye devam ediyor ve çalışıyor. Yeni form FAZ 5.2B'de.

## 21. Migration SQL ve güvenlik kontrolleri

Dosya: `apps/api/prisma/migrations/20261210120000_structured_address_catalog/migration.sql` (elle yazıldı, 69 satır).

- Yalnız `CREATE TYPE`, `ALTER TABLE … ADD COLUMN`, `ADD CONSTRAINT … CHECK`, `CREATE INDEX`.
- `DROP`, `RENAME`, tip değişikliği, veri güncellemesi yok.
- Yeni NOT NULL kolon yalnız `settlementType`, sabit `DEFAULT 'NEIGHBORHOOD'` ile.
- Uygulama sırası: `emlak_test` `migrate deploy`, sonra validate/generate, testler, sonra dev `migrate deploy`.
- `migrate dev`, `db push`, `migrate reset` kullanılmadı.
- `schema.prisma` aynı alanlarla güncellendi. `prisma validate` PASS. Read-only `migrate diff` yeni nesneler için fark vermiyor.
- Son durum: iki DB'de 24 migration, "Database schema is up to date".

## 22. Development DB öncesi/sonrası karşılaştırması

### Development veri bütünlüğü tablosu

| Tablo | Önce | Sonra | Fark | Açıklama |
|---|---:|---:|---:|---|
| _prisma_migrations | 23 | 24 | +1 | FAZ 5.2A migration |
| cities | 805 | 82 | −723 | Bağımsız test illeri silindi; 81 katalog + 1 bağımlı test ili |
| districts | 1.735 | 974 | −761 | 973 katalog + 1 bağımlı test ilçesi |
| neighborhoods | 32.721 | 31.923 | −798 | 31.922 katalog + 1 bağımlı test mahallesi |
| properties | 144 | 144 | 0 | Dokunulmadı; hepsi legacy |
| property_images | 47 | 47 | 0 | — |
| projects | 1 | 1 | 0 | — |
| project_images / unit_types / floor_plans | 2 / 1 / 1 | 2 / 1 / 1 | 0 | — |
| users | 29 | 29 | 0 | — |
| agent_profiles / developer_profiles | 7 / 1 | 7 / 1 | 0 | — |
| agent_applications / documents | 11 / 19 | 11 / 19 | 0 | — |
| favorites / agent_showcase_properties | 6 / 2 | 6 / 2 | 0 | — |
| stored_files | 1.975 | 1.975 | 0 | Storage'a dokunulmadı |
| audit_logs | 3.146 | 3.146 | 0 | — |
| auth_sessions | 563 | 563 | 0 | — |
| spatial_ref_sys | 8.500 | 8.500 | 0 | — |
| Hazard ve neighborhood-intelligence tabloları | 0 | 0 | 0 | Elif'in tabloları |

Ek kontroller (SQL): katalog dışı mahalleye bağlı ilan 1 (FAZ 5.6 ilanı); `address` boş veya 5 karakterden kısa ilan 0.

## 23. Elif'in şema nesnelerinin korunması

- Önce/sonra snapshot'ı alındı: enum, kolon, constraint, fonksiyon, index, trigger (`information_schema` / `pg_catalog`).
- Önceki 912 nesneden **hiçbiri kaybolmadı**. Eklenenler yalnız bu migration'ın 3 enum'u, 27 kolonu, 7 CHECK'i ve 3 index'i.
- Trigger'lar korundu: `audit_logs_immutable`, `earthquake_events_sync_location_trigger`, `hazard_location_values_sync_location_trigger`, `neighborhood_pois_sync_location`, `properties_sync_location`.
- Elif'in kaynak kodu, migration'ları, servisleri, DTO'ları, controller'ları ve frontend bileşenleri değiştirilmedi. Import süreçleri çalıştırılmadı.
- Temizlik, Elif'in mahalle tablolarına bağlı satırları `NOT EXISTS` ile korudu (dev'de bu tablolar boş).

## 24. Unit ve E2E test sonuçları

| Koşu | Sonuç |
|---|---|
| API unit (`npx jest`) | 25 suite, **162/162 PASS** (baseline 101 + yeni 61) |
| API E2E (`npm run test:e2e -- --runInBand`, `emlak_test`) | 14 suite, **126/126 PASS** (baseline 109 + yeni 17) |

- Yeni unit dosyası `apps/api/src/modules/address/address.spec.ts`: normalizasyon, adres üretimi (daire, site/blok, arsa, köy, numarasız, proje, boş alanlar, tekrar eden ekler, posta kodu), kurallar, DTO validasyonu, fingerprint, resolver (sahte DB ile), yayın kuralları.
- Yeni E2E dosyası `apps/api/test/structured-address.e2e-spec.ts`:
  - Katalog filtreleme ve 404.
  - Yeni mahalle alanları.
  - Katalog dışı ve uyumsuz ID reddi.
  - Dört rol için ilan adresi.
  - Arsa, köy, taslak, numarasız, site/blok, posta kodu, XSS ve istemci fingerprint reddi.
  - Kısmi PATCH, fingerprint kararlılığı, sahiplik ve legacy akış.
  - Proje adresleri, bağlı ilanlara dokunulmaması, public görünürlük, pasif kullanıcı/profil gizleme.
- Mevcut 10 E2E dosyasında yalnız konum fixture'larına `sourceId: TEST_CATALOG_SOURCE_ID` eklendi. Assertion zayıflatılmadı.
- Jest'in "worker failed to exit gracefully" uyarısı önceden de vardı. Bütün suite'ler geçiyor.

## 25. FAZ 4B regresyon sonuçları

- **API tarafı:** FAZ 4B ilan/proje/başvuru/admin akışlarının E2E suite'leri (`professional-accounts`, `properties`, `user-properties`, `admin-*`, `public-*`, `readiness`) 126/126 içinde PASS.
- **Tarayıcı kabulü (200 + 108 + 131 + 96 + 49 senaryo): NOT RUN.** Sürücüler önceki oturumun scratchpad'inde duruyor. Ama dev DB'deki hesaplarla ilan, proje ve fotoğraf oluşturup değiştiriyorlar. Bu, "dummy veriye dokunma" kuralıyla çelişiyor. Ayrıca UI bu fazda değişmedi: web `dist` çıktısı byte düzeyinde aynı (§26).
- Canlı smoke (Docker, localhost:3002): web 200, health 200, 81 il, Selçuklu 72 mahalle, Yazır `42130 OFFICIAL`, public ilanda not ve fingerprint yok, katalog dışı il 404.
- Durum: **PARTIAL**.

## 26. Build, lint, Prisma ve Docker sonuçları

| Kontrol | Sonuç |
|---|---|
| API `tsc --noEmit -p tsconfig.build.json` | PASS |
| API build (`nest build`) | PASS |
| API lint (`npm run lint`) | 33 hata, hepsi Elif'in dosyalarında (hazards ×5 dosya, neighborhood-intelligence ×2). Değişen/yeni dosyalarımızda 0 |
| Prisma validate / generate | PASS |
| Prisma migrate status | `emlak_test` ve `emlak`: 24 migration, güncel |
| Web typecheck / lint / build | PASS / PASS (0) / PASS (chunk boyutu uyarısı önceden vardı) |
| Docker | `docker compose up -d --build api web`; volume silinmedi. api yeni imajla healthy, postgres healthy, web healthy |

Notlar:

- Web imajı yeniden build edildi, ama değişiklik yalnız tip dosyası olduğu için `dist` aynı çıktı ve runner katmanları cache'ten geldi. Çalışan container güncel kaynağa karşılık geliyor.
- `apps/web/src/types/api.ts` için prettier uyarısı HEAD'de de vardı, düzeltilmedi.
- ESLint, `prisma/*.mjs` dosyalarını proje kapsamında görmüyor ("not found by the project service"). Bu, `npm run lint` kapsamı dışında ve mevcut import script'leri için de aynı. `node --check` PASS.

## 27. Güncellenen dokümanlar

- `docs/api-endpoints.md`: Locations notu ve "FAZ 5.2A: Yapılandırılmış adres" bölümü (alan/kural tablosu, davranışlar).
- `docs/frontend-integration.md`: "§14 FAZ 5.2A" bölümü.
- `docs/frontend-types.ts`: `SettlementType`, `PostalCodeStatus`, `AddressKind`, `ProjectStructuredAddress`, `PropertyStructuredAddress`; `Neighborhood`, `PropertyRecord`, `CreatePropertyRequest`, `ProjectFields`, `SaveProjectRequest` genişletildi. `tsc --strict` PASS.

## 28. Değiştirilen ve oluşturulan dosyalar

**Yeni:**

- `apps/api/prisma/migrations/20261210120000_structured_address_catalog/migration.sql`
- `apps/api/prisma/sync-location-catalog.mjs`
- `apps/api/src/modules/address/` (7 kaynak + `address.spec.ts`)
- `apps/api/test/catalog-fixture.ts`, `apps/api/test/structured-address.e2e-spec.ts`
- `research/faz-5.2a/dev-catalog-sync.json`
- `FAZ-5.2A-adres-altyapisi-raporu.md`

**Değişen:**

- `apps/api/prisma/schema.prisma`
- `apps/api/src/modules/locations/locations.service.ts`
- `apps/api/src/modules/properties/properties.service.ts`, `property-publication.ts`, `dto/save-property-draft.dto.ts`, `dto/update-property.dto.ts`
- `apps/api/src/modules/projects/projects.service.ts`, `project-rules.ts`, `dto/save-project.dto.ts`
- `apps/api/test/*.e2e-spec.ts` (10 dosya, yalnız konum fixture'ları)
- `apps/web/src/types/api.ts`
- `docs/api-endpoints.md`, `docs/frontend-integration.md`, `docs/frontend-types.ts`

**Bu fazdan olmayan:** `.env.example` (FAZ 5.2A başında zaten değişmişti; bu fazda yalnız anahtar değerleri boşaltıldı), `FAZ-5.1-geoapify-raporu.md`, `research/faz-5.1/`.

## 29. Açık riskler ve eksikler

1. **Köy verisi yok.** Lisans, indirme onayı ve isim çakışması kararı bekleniyor (§7).
2. **Aynı ilçede aynı isimli mahalleler** (244 grup / 576 kaynak satırı) DB'de tek satır. 234 grupta posta kodu boş. Ayrıştırmak `(districtId, name)` unique kısıtının değişmesini gerektirir; bu fazda yapılmadı.
3. **Ada `0` konvansiyonu** TKGM pratiğine dayanıyor, resmi kaynakla doğrulanmadı.
4. **`.env.example` gerçek görünen anahtarlar içeriyor.** `GEOAPIFY_API_KEY` ve `VITE_GEOAPIFY_TILE_KEY` satırları FAZ 5.2A öncesinde eklenmiş; değerler bu rapora yazılmadı. Dosya Git'te izleniyor. Commit edilirse anahtarlar sızar. Kullanıcı onayıyla iki satırın değeri boşaltıldı (`GEOAPIFY_API_KEY=`, `VITE_GEOAPIFY_TILE_KEY=`). Gerçek değerler yalnız Git'in izlemediği kök `.env` dosyasında kaldı. Anahtarlar bir kontrol sırasında komut çıktısında göründüğü için Geoapify panelinden yenilenmeleri önerilir.
5. **FAZ 4B tarayıcı regresyonu çalıştırılmadı** (§25).
6. **Legacy kayıtlar katalog dışı konuma taşınamıyor.** Eski istemci test şehri seçerse artık 400 alır; amaçlanan davranış bu.
7. **`REQUIRE_STRUCTURED_ADDRESS_FOR_PUBLISH` kapalı.** Yeni kayıtların yapılandırılmış adresle gelmesi zorunlu değil.
8. **Fingerprint yalnız üretiliyor.** Tekrar ilan tespiti için sorgu ve index yok (sonraki faz).
9. **Hazards veri sızıntısı** release blocker olarak açık.
10. **FAZ 5.1 canlı Geoapify testleri ve kullanım izni teyidi tamamlanmadı.** FAZ 5.2B için açık bağımlılık.

## 30. FAZ 5.2B için hazır olan altyapı

- Katalog uçları (il, ilçe, mahalle + köy türü + posta kodu önerisi).
- Yapılandırılmış alanları kabul eden ilan ve proje uçları, alan adlı 400 mesajları ve proje `publicationProblems`.
- Sunucu tarafı standart adres ve fingerprint. Form bunları göstermek için hazır yanıt alıyor.
- Web ve doküman tipleri (`PropertyStructuredAddress`, `ProjectStructuredAddress`).
- Eksik olanlar: form UI, harita/koordinat onayı, Geoapify (FAZ 5.1 bağımlılığı), köy verisi.

## 31. Sonuç

Çekirdek adres altyapısı tamamlandı ve testlerle doğrulandı. Bağımsız iki eksik açık kalıyor: köy verisi kaynağı (BLOCKED) ve FAZ 4B tarayıcı regresyonu (NOT RUN). FAZ 5.2B'ye başlanmadı; kullanıcı onayı bekleniyor.

### FAZ 5.2A kabul kriterleri

| Kriter | Durum |
|---|---|
| Gerçek konum ID'leri korundu | PASS |
| Test konumları public seçimlerde görünmüyor | PASS |
| Test konum ID'leri yeni kayıtlarda reddediliyor | PASS |
| Bağımlı test kayıtları güvenli yönetildi | PASS (FAZ 5.6 listesi) |
| Köy desteği / veri engeli raporlandı | Model PASS; veri BLOCKED (raporlandı) |
| Posta kodu desteği | PASS |
| Property yapılandırılmış adres alanları | PASS |
| Project yapılandırılmış adres alanları | PASS |
| Arsa ada/parsel | PASS |
| Türe göre validasyon | PASS |
| Numarasız adres istisnası | PASS |
| Site ve blok kuralları | PASS |
| Backend standart `address` üretimi | PASS |
| Deterministik fingerprint | PASS |
| Adres dışı güncelleme fingerprint'i değiştirmiyor | PASS |
| Legacy frontend ve API akışları | PASS (API E2E; tarayıcı koşulmadı) |
| Taslak davranışı | PASS |
| Mevcut ilan/proje kayıtları korundu | PASS |
| Property PostGIS korundu | PASS |
| Public adres görünürlüğü | PASS |
| Sahiplik ve RBAC | PASS |
| Yeni unit ve E2E testleri | PASS |
| FAZ 4B regresyonları | PARTIAL (API PASS, tarayıcı NOT RUN) |
| Migration güvenliği | PASS |
| Elif'in kaynak kodu ve DB nesneleri | PASS |
| Docker sağlığı | PASS |
| API dokümantasyonu | PASS |
| Geoapify entegrasyonu yapılmadı | PASS |
| FAZ 5.2B'ye başlanmadı | PASS |

## 33. Final sonuç bloğu

```text
LOCATION CATALOG                = PASS (81 il / 973 ilçe / 31.922 mahalle, sourceId ile işaretli)
REAL LOCATION IDS               = PASS (ID değişmedi)
TEST LOCATION CLEANUP           = PASS (723 / 761 / 798 silindi; 1 bağımlı zincir FAZ 5.6 listesinde)
PUBLIC CATALOG FILTERING        = PASS
VILLAGE DATA MODEL              = PASS
VILLAGE DATA IMPORT             = BLOCKED — TRUSTED DATA SOURCE REQUIRED
POSTAL CODE SUPPORT             = PASS (31.688 dolu; 235 çelişkili / bağımlı satır boş)
PROPERTY ADDRESS MODEL          = PASS
PROJECT ADDRESS MODEL           = PASS
LAND CADASTRAL FIELDS           = PASS
UNNUMBERED ADDRESS SUPPORT      = PASS
SITE / BLOCK RULES              = PASS
COMMON ADDRESS VALIDATION       = PASS
STANDARD ADDRESS GENERATION     = PASS
ADDRESS NORMALIZATION           = PASS
ADDRESS FINGERPRINT              = PASS
LEGACY API COMPATIBILITY        = PASS
DRAFT COMPATIBILITY             = PASS
PUBLIC ADDRESS VISIBILITY       = PASS
OWNERSHIP / RBAC                = PASS
PROPERTY POSTGIS                = PASS (kolonlar ve trigger değişmedi)
ADDITIVE MIGRATION              = PASS
PRISMA SCHEMA SAFETY             = PASS (validate / generate / status; drift SQL uygulanmadı)
DEV DATA                        = PASS (yalnız konum test satırları silindi; ilan/proje/kullanıcı/storage aynı)
ELIF SOURCE                     = PASS (değişmedi)
ELIF DATABASE OBJECTS            = PASS (912 nesnenin hepsi korundu)
API UNIT TESTS                  = PASS (25 suite, 162/162)
API E2E TESTS                   = PASS (14 suite, 126/126, emlak_test)
FAZ 4B REGRESSION               = PARTIAL (API E2E PASS; tarayıcı kabulü NOT RUN)
API BUILD                       = PASS
API LINT                        = FAIL (33 hata, hepsi Elif'in dosyalarında; bizim dosyalarda 0)
WEB TYPECHECK                   = PASS
WEB LINT                        = PASS
WEB BUILD                       = PASS
DOCKER HEALTH                   = PASS (api / web / postgres healthy, localhost:3002)
API DOCUMENTATION               = PASS
GEOAPIFY INTEGRATION             = NOT STARTED
COMMIT / PUSH                   = NOT DONE
FAZ 5.2A                        = COMPLETE WITH BLOCKER (köy verisi) · tarayıcı regresyonu bekliyor
FAZ 5.2B                        = NOT STARTED — kullanıcı onayı ve FAZ 5.1 canlı Geoapify testleri bekleniyor
```
