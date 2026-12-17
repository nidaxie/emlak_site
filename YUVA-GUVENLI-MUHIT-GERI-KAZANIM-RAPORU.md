# YUVA — Güvenli Muhit Geri Kazanım Raporu

Tarih: 2026-12-17 (kapanış kontrolleri aynı gün, §13) · Dal: `feature/deprem-guvenli-muhit` · Commit/push: **yapılmadı**

Kaynak rapor: `~/Downloads/YUVA_Guvenli_Muhit_Tespit_Geri_Kazanim_Raporu.pdf` (Elif, 17.12.2026). Rapordaki her iddia git nesneleri, kaynak kod ve salt okunur DB sorgularıyla yeniden doğrulandı.

---

## 1. Başlangıç Git durumu

| Alan | Değer |
|---|---|
| Dal | `feature/deprem-guvenli-muhit` |
| HEAD | `5917ae4` (Merge PR #14 fix/pr11-conflicts) = `origin/main` = `main` |
| Çalışma ağacı | temiz |
| main ile fark | yok (HEAD = main) |
| Son içerik commit'i | `9da8026` "yuva verileri." (Elif, 17.12) |

`git fetch origin` ile yalnız uzak izleme referansları güncellendi (`origin/fix/pr11-conflicts`, `origin/integration/entegrasyon-test`); hiçbir dal merge, rebase veya checkout edilmedi.

## 2. İncelenen eski dal ve commit'ler

| Referans | Durum | HEAD'in atası mı? |
|---|---|---|
| `ed91fef` feat(neighborhood): add real Konya boundary map and POI duplicate model (15.12) | Fetch sonrası erişilebilir (`origin/integration/entegrasyon-test` atası) | **Hayır, kayıp zincir** |
| `8e0bf4d` local demo accounts (11.12), `dd14aa4` integrate developer/project/location | aynı zincir | Hayır |
| `59e834d` = `origin/integration/entegrasyon-test` | uzakta var | Hayır |
| `backup/integration-before-main-sync-20261215` | **Bu bilgisayarda ve GitHub'da yok** (yalnız Elif'in makinesi) | — |
| `feature/neighborhood-intelligence` (`1ee7329`) | uzakta var | Evet |
| `dev/elif` (`482d879`), `63d82aa`, `b9df6f1`, `698228f` | var | Evet |
| `fix/pr11-conflicts` (`9da8026`), `508716a` | var | Evet |
| `f96d5a0`, `d6425e0` (hazards) | var | Evet |

`ed91fef` ile `59e834d` arasında NI/panel dosyalarında fark yok; zincirin Güvenli Muhit içeriğinin tamamı `ed91fef`'tedir.

## 3. Güncel projede zaten mevcut olanlar

| Özellik | Kaynak commit | Durum |
|---|---|---|
| NI modülü (controller, module, service, POI/demografi/analiz servisleri) | `698228f`, `63d82aa`, `b9df6f1` | Mevcut |
| POI kategorileri (17) ve `GET poi/stats` | `698228f`/`b9df6f1` | Mevcut |
| Demografik kategori listesi (8 anahtar) | `698228f` | Mevcut (yalnız liste) |
| Prisma modelleri `NeighborhoodDataSource/Boundary/Poi/Demographic/Analysis` + migration `20261206130000`, `20261207120000` | `698228f`, `b9df6f1` | Mevcut, her iki DB'de uygulanmış |
| Panel `admin-safe-neighborhood.tsx`, servis `neighborhood-intelligence.ts`, `/admin/guvenli-muhit` rotası, sidebar menüsü | `ed91fef` → `9da8026` ile geri getirilmiş | Mevcut (ed91fef ile byte-aynı) ama **typecheck + lint kırık** idi |
| Hazards modülü (AFAD/USGS/fay) | `f96d5a0`, `d6425e0` | Mevcut, dokunulmadı |

## 4. Gerçekten kaybolan geliştirmeler

| Özellik | Eski commit | Güncel durum (başlangıç) | Yapılan işlem |
|---|---|---|---|
| `GET /neighborhood-intelligence/boundaries` (PostGIS → GeoJSON + kapsam) | `ed91fef` | **Eksik** — panel 404 alıyordu | Geri kazanıldı (uyarlandı) |
| POI duplicate modeli (`PoiDuplicateStatus`, `PoiDuplicateCandidate`) + migration `20261215120000_add_poi_duplicate_candidates` | `ed91fef` | **Eksik** | Geri kazanıldı (migration byte-aynı) |
| Mahalle haritası (GeoJSON poligon, ilçe filtresi, tıklama seçimi) | `ed91fef` | Kısmi (UI var, API yok) | Geri kazanıldı + düzeltildi |
| 7 kategori listesi, genel değerlendirme, veri kapsamı/güvenilirlik alanları | `ed91fef` öncesi yedek `.before-real-selection` | Kısmi (ed91fef'te kaldırılmıştı) | Puansız durumla geri getirildi |
| Puana göre renklendirme | yedekler (demo CircleMarker) | Eksik (tüm poligonlar yeşil) | Renk sözleşmesi + nötr renk |
| Geoapify yoksa OSM karo fallback (`map-config.ts`) | `ed91fef` | Eksik | **Bilinçli olarak geri getirilmedi** (FAZ 5 harita yapılandırması korunur) |
| `/admin/deprem-analizi` rotası + menü | `ed91fef` | Eksik | **Getirilmedi** — FAZ 3.7'de bilinçli kapatılmış (`App.tsx:1817`); kapsam dışı, karar gerekli |
| `prisma.config.ts` parola yer tutucu kodlaması | `ed91fef` | Eksik | Getirilmedi — Güvenli Muhit dışı, mevcut yapılandırma çalışıyor |
| `local-demo-accounts.service.ts` | `8e0bf4d` | Eksik | Getirilmedi — güncel demo veri sistemi (`apps/api/scripts/demo-data/`) var |
| `docs/yuva-guvenli-muhit-teknik-durum-raporu.md` | `ed91fef` | Eksik | Getirilmedi; bu rapor yerine geçer, içerik §8–9'da özetlendi |
| POI duplicate **tespit** mantığı | — | Hiç yazılmamış | Sonraki faz |
| Mahalle sınırı import betiği | — | Hiçbir dalda yok (149 sınır elle yüklenmiş) | Elif'ten temin edilmeli |
| Puanlama motoru | **bulunamadı** | — | FAZ 6 |

## 5. Geri kazanılan özellikler

**Backend**
- `GET /api/v1/neighborhood-intelligence/boundaries` — mevcut sınıf düzeyi `JwtAuthGuard + RolesGuard + @Roles(ADMIN)` altında.
  - Pilot: `cities.name='Konya'`, `districts.name ∈ {Karatay, Meram, Selçuklu}` (ikisi de DB'de unique kısıtlı); sınırlar `neighborhoodId` FK ile birleşir, ad eşleştirmesi yok.
  - Yanıt: eski alanlar korunarak (`features[].properties.{id, neighborhoodName, districtName}`, `coverage.{totalNeighborhoods, boundaryCount, missingBoundaryCount}`) genişletildi: `cityId`, `districtId`, `sourceId`, sınır kaynağı/lisansı/doğrulama tarihi, `neighborhoods[]` (sınırsızlar dahil, `hasBoundary`), ilçe bazlı kapsam, `analysedCount`.
  - Puan **hesaplanmaz**: yalnız `neighborhood_analyses` tablosundaki son kayıt okunur; kayıt yoksa `analysis: null`.
- Prisma: `PoiDuplicateStatus` + `PoiDuplicateCandidate` (ed91fef ile aynı tanım). Migration dosyası git blob hash'i ed91fef ile aynı (`8155933…`) → Elif'in DB'sinde uygulanmışsa checksum çakışmaz. Kapanışta dev `emlak`'a da uygulandı (§13.2).

**Frontend** (`/admin/guvenli-muhit`)
- İlçe filtresi (Tümü/Karatay/Meram/Selçuklu) + mahalle seçimi açılır listesi (sınırı olmayanlar "(sınır yok)" etiketiyle).
- Poligon tıklama ile seçim **ID ile** (eski sürüm mahalle adıyla seçiyordu); popup açık kalır, seçili poligon kalın çerçeveli.
- Renk sözleşmesi: 80–100 `#26966a` Yüksek, 60–79 `#d5a33d` Orta, 0–59 `#d45f57` Düşük, puan yok/aralık dışı `#9aa5a0` nötr.
- Detay paneli: genel değerlendirme (puan halkası veya "henüz hesaplanmadı · veri eksikliği düşük puan anlamına gelmez"), sınır kaynağı/lisansı/tarihi, veri kapsamı (yalnız kayıtlı analizden), güvenilirlik "Belirlenmedi".
- Yedi kategori ikon ve renkleriyle, her biri "Hesaplanmadı".
- Özet kartları ve pilot kapsamı API'den (eski sabit `204`, `82/100`, `%86`, `63/69/72` kaldırıldı).
- Harita sınırlara otomatik sığar; karo anahtarı yoksa altlık çizilmez, yalnız poligonlar + açıklama (FAZ 5 kuralı).
- Mahalle adları popup'a metin olarak yazılır (eski sürümde HTML enjeksiyonuna açık şablon vardı).
- `AdminLazyPage` zorunlu `mockText` eklendi (typecheck hatası).

## 6. Değiştirilen dosyalar

| Dosya | Değişiklik |
|---|---|
| `apps/api/prisma/schema.prisma` | +POI duplicate enum/model ve iki ters ilişki |
| `apps/api/prisma/migrations/20261215120000_add_poi_duplicate_candidates/migration.sql` | yeni (ed91fef'ten aynen) |
| `apps/api/src/modules/neighborhood-intelligence/neighborhood-intelligence.service.ts` | `boundaries()` |
| `apps/api/src/modules/neighborhood-intelligence/neighborhood-intelligence.controller.ts` | `@Get('boundaries')` (eslint --fix baştaki boş satırı sildi) |
| `apps/api/test/neighborhood-intelligence.e2e-spec.ts` | yeni E2E (2 test) |
| `apps/web/src/services/neighborhood-intelligence.ts` | yanıt tipleri genişletildi |
| `apps/web/src/components/admin/admin-safe-neighborhood.tsx` | panel yeniden düzenlendi |
| `apps/web/src/App.tsx` | rotaya `mockText` |
| `YUVA-GUVENLI-MUHIT-GERI-KAZANIM-RAPORU.md` | bu rapor |

Yedek dosyalara (`*.before-*`, `*.bak`, `.env.*`, `110590`, `App.tsx.before-demo-picker`) dokunulmadı.

## 7. Gerçek puanlama algoritması

**NOT FOUND.** Tüm yerel/uzak dallar, backup dalları ve kayıp zincir (`ed91fef`, `59e834d`, `dd14aa4`, `8e0bf4d`, `7402041`) `score|scoring|weight|normaliz|puan|min-max` için tarandı. Bulunanlar yalnız adres normalizasyonu ve demo görsel betikleridir.
- `analysis.service.ts` tüm sürümlerde yalnız `status()` döndürür (`INITIALIZED`, `dataAvailable: false`).
- Eski paneldeki puanlar (kategori 85/78/91/76/88/80/74; mahalle 68–88; `%86`, "Eşit ağırlıklı") kaynakta sabit demo değerleridir. Elif'in tespiti doğru.
- `neighborhood_analyses` tablosu (puan sütunları, `methodologyVersion`, `indicators`) şemada var ama hiçbir kod yazmıyor; her iki DB'de 0 satır.

Yeni algoritma yazılmadı; FAZ 6'ya bırakıldı.

## 8. `yuvaveriler/` envanteri

| Yol | İçerik | Not |
|---|---|---|
| `RESEARCH_PLAN.md`, `pdf_text.txt`, `YUVA_Bolge_Guvenligi_AFAD_Entegrasyon_Yol_Haritasi.pdf` | araştırma planı / yol haritası | metin |
| `research/afad_mta/FINDINGS.md`, `research/gis/FINDINGS.md` (çoğu UNVERIFIED/BLOCKED), `research/gis/contract_draft.md`, `research/ml/FINDINGS.md` | araştırma notları | |
| `scripts/afad_probe.py`, `scripts/poi_overpass_fetch.py`, `scripts/ml_experiment_harness.py` | prob/indirme betikleri | DB'ye **import yapmazlar** |
| `data/raw/afad/last_30d.json`, `last_nofilter.json` | 1.000'er AFAD kaydı (11–24.11.2026) | |
| `data/raw/afad/usgs_konya_2005_2025.geojson` | 80 USGS kaydı | |
| `data/raw/afad/konya_20y.json`, `tr_2025_m4.json`, `konya_event_2025.json` | boş (0 kayıt) | |
| `data/raw/gis/tur_admin_boundaries.geojson.zip` | HDX COD-AB admin0/1/2 + nokta/çizgi | **mahalle (ADM4) yok** |
| `data/raw/gis/*_meta.json` | metadata | |
| `data/raw/poi/turkey-latest.osm.pbf` | 3,6 MB | Geofabrik Türkiye dosyası yüzlerce MB olmalı → **eksik/yarım indirme** |
| `data/logs/*.log` | AFAD kalite, erişilebilirlik; POI logu boş | |
| `.venv/` (~60 MB, macOS python3.9) | `9da8026` ile kısmen git'e eklenmiş | Windows'ta çalışmaz |

Mahalle sınırı, POI JSON, MTA fay, eşleştirme tablosu veya import betiği **yok**.

## 9. Veritabanı durumu (salt okunur, `COUNT(*)`)

Docker: `postgres` (postgis 16-3.5, PostGIS 3.5.2, 5433), `api` (healthy), `web` (3002). Volume `emlak-site_postgres_data`; hiçbir volume silinmedi.

| Tablo | `emlak` (dev) | `emlak_test` |
|---|---:|---:|
| earthquake_events | 0 | 0 |
| fault_segments | 0 | 0 |
| hazard_* / property_hazard_assessments | 0 | 0 |
| neighborhood_boundaries | 0 | 0 |
| neighborhood_pois / demographics / analyses / data_sources | 0 | 0 |
| neighborhoods | 31.923 | 1.906 (fixture) |
| Konya pilot mahalle (Karatay/Meram/Selçuklu) | 63 / 69 / 72 = **204** | — |
| poi_duplicate_candidates | tablo var, 0 satır (kapanışta uygulandı, §13.2) | tablo var, 0 satır |

Elif'in bildirdiği sayıların doğrulaması:

| İddia | Bu bilgisayar |
|---|---|
| 392.246 AFAD kaydı | **Yok** (DB 0; dosyada 2×1.000 örnek) |
| 13.458 USGS kaydı | **Yok** (DB 0; dosyada 80) |
| 12.965 MTA fay segmenti | **Yok** (DB 0; dosya yok) |
| 13.089 mahalle eşleştirme / 11.815 güvenli eşleşme | **Yok** (tablo/dosya bulunamadı) |
| 204 pilot mahalle | **Doğrulandı** (katalogda) |
| 149 sınır geometrisi (Karatay 63, Meram 40, Selçuklu 46) | **Yok** (0); kaynak OSM/ODbL, yalnız Elif'in DB'sinde |

Kimlikler (dev): Konya `sourceId=42`; Karatay 1814, Meram 1827, Selçuklu 1839; pilot mahalle adlarında ilçeler arası çakışma yok.

Korunan dev verisi: users 19, properties 19, projects 6, favorites 9, developer_profiles 6, agent_profiles 3 — oturum öncesi ve sonrası aynı. Toplu veri aktarımı yapılmadı.

## 10. Test ve tarayıcı sonuçları

| Kontrol | Sonuç |
|---|---|
| `prisma validate` | PASS |
| `migrate deploy` (yalnız emlak_test) + `migrate diff` | PASS — POI duplicate için drift yok; kalan drift bilinen hazard tablo/GIST farkı (önceden vardı) |
| API unit (`jest`) | **231/231 PASS** |
| API E2E (`emlak_test`, `--runInBand`) | **192/192 PASS** (190 önceki + 2 yeni) |
| API build | PASS |
| API lint | **FAIL (önceden var)**: `src/modules/hazards/hazards.service.ts:103` `no-unsafe-assignment` (f30d167'den beri; Elif modülü, dokunulmadı). Yeni/değişen dosyalar lint temiz |
| Web typecheck | PASS (başlangıçta FAIL: 9da8026 panel + `mockText`) |
| Web lint | PASS (başlangıçta 5 hata) |
| Web build | PASS (`admin-safe-neighborhood` chunk 28,5 kB) |

Tarayıcı kabulü (yerleşik tarayıcı; izole API 3101 + Vite 3103, `emlak_test`, etiketli `gmb-*` fixture: 5 mahalle, 4 poligon, 3 analiz kaydı `browser-fixture`; sonra temizlendi, kalan 0):

| Kontrol | Sonuç |
|---|---|
| Sidebar "Güvenli Muhit", aktif durum (`aria-current=page`), breadcrumb | PASS |
| GeoJSON poligon gösterimi | PASS (4 poligon) |
| Renk sözleşmesi (86→yeşil, 65→turuncu, 42→kırmızı, puansız→nötr) | PASS |
| Poligon tıklama → detay paneli + popup | PASS (popup kapanma hatası bulunup düzeltildi) |
| İlçe filtresi (Meram → 1 poligon, liste daralır, gizlenen seçim temizlenir) | PASS |
| Sınırı olmayan mahallenin listeden seçimi + veri eksikliği metni | PASS |
| Altlık anahtarı yokken davranış | PASS (yalnız poligon + açıklama) |
| Admin yetkisi (API: anonim 401, USER 403, ADMIN 200) | PASS (E2E) |
| Responsive 375 px (taşma yok, harita 360 px, menü düğmesi) | PASS |
| Regresyon: `/admin`, `/admin/ilanlar`, `/admin/projeler`, `/admin/muteahhitler`, `/ilanlar`, harita görünümü, `/konut-projeleri` | PASS (sayfalar yüklendi) |
| Gerçek Konya verisiyle (149 sınır) görsel kontrol | **NOT VERIFIED** — dev DB'de sınır yok |
| Dev Docker (3002) üzerinde kontrol | Endpoint PASS, admin ekranı **NOT VERIFIED** (§13.4) |

## 11. Geri kazanılamayanlar ve nedenleri

1. **149 mahalle sınırı, AFAD/USGS/MTA kayıtları, eşleştirme tabloları** — yalnız Elif'in Docker volume'unda. Önerilen: Elif'ten `pg_dump --data-only -t neighborhood_boundaries -t neighborhoods(eşleşme için id/sourceId) -t earthquake_events -t fault_segments -t hazard_data_sources …` çıktısı ve sınırları yükleyen betik/sorgu. İçe aktarma, mahalle `id` yerine katalog `sourceId` (veya il/ilçe/mahalle adı + ilçe sourceId) ile eşlenmeli; Elif'in DB'sindeki mahalle UUID'leri bu makinedekilerle aynı değildir.
2. **`backup/integration-before-main-sync-20261215` dalı** — bu makinede/GitHub'da yok. İçerik `ed91fef` üzerinden erişilebildiği için kod kaybı yok; daldaki commit'lenmemiş çalışma varsa Elif'ten `git bundle` istenmeli.
3. **Puanlama algoritması** — hiç yazılmamış.
4. **POI duplicate tespiti** — yalnız model vardı; tespit/inceleme servisi hiç yazılmamış.
5. **Deprem Analizi admin sayfası** — kapsam dışı; FAZ 3.7 kararıyla kapalı. Açılması ayrıca onay ister.

## 12. FAZ 6.0 öncesinde kalan işler

1. **Güvenlik (acil):** sızan sırlar ve temizleme/yenileme planı için §13.5.
2. `yuvaveriler/.venv` (macOS, ~60 MB) ve `110590` boş dosyası git'e eklenmiş — izlemeden çıkarılması önerilir.
3. ~~Dev `emlak`'a migration ve imaj yenileme~~ — kapanışta yapıldı (§13). Kalan: 3002 admin ekranının admin oturumuyla görsel kontrolü.
4. Elif'ten sınır + hazard verisinin ve import betiklerinin temini (§11.1); `yuvaveriler/data/raw/poi/turkey-latest.osm.pbf` yeniden indirilmeli.
5. Bilinen şema drift'i (hazard tabloları ve GIST indexleri `schema.prisma`'da yok) — `prisma migrate dev` kullanılmamalı.
6. `hazards.service.ts:103` lint hatası (Elif).
7. FAZ 6: puanlama motoru (yön, normalizasyon, ağırlık, eksik veri, güvenilirlik), `neighborhood_analyses` yazımı, POI duplicate tespiti, 7 kategori göstergeleri.

## 13. Kapanış kontrolleri (2026-12-17, ikinci tur)

### 13.1 Dev veritabanı yedeği

- `docker-data/backups/emlak-pre-guvenli-muhit-20261217-211558.dump` (pg_dump `-Fc`, 22,9 MB, 45 tablo verisi; `pg_restore -l` ile okunabildi).
- SHA-256: `e44796958a97df67025508c06174398833fafed00304bae7a2666c49daf81671`.
- Klasör `.gitignore` kapsamında (`docker-data/`). Eski yedekler korunuyor.

### 13.2 POI duplicate migration — `emlak`

| Adım | Sonuç |
|---|---|
| Önkoşul | `_prisma_migrations`'ta başarısız/geri alınmış kayıt yok; `poi_duplicate_candidates` tablosu ve `PoiDuplicateStatus` tipi yok; `neighborhood_pois` mevcut |
| Kuru çalıştırma | `BEGIN; <migration.sql>; ROLLBACK;` — tüm ifadeler hatasız |
| Uyum | `emlak_test`'te `migrate diff` POI duplicate için fark üretmedi (§10) |
| Uygulama | `prisma migrate deploy` (hedef `/emlak` önceden doğrulandı) → `20261215120000_add_poi_duplicate_candidates` uygulandı; `migrate status`: up to date |
| İçerik | 0 satır, yeni boş tablo + enum; additive, mevcut tablolara dokunmaz |

### 13.3 Docker imajları

- C: sürücüsünde 2,1 GB boş alan vardı. Docker sanal diski C:'de durduğu için yalnız **3 günden eski, kullanılmayan build cache** temizlendi (`docker builder prune --filter until=72h`, 1,25 GB). Image, konteyner ve volume'ler silinmedi.
- `docker compose up -d --build --no-deps api web` çalıştırıldı; postgres yeniden başlatılmadı.
- Sonuç: `api` healthy, `web` healthy `0.0.0.0:3002->3000`, `postgres` `5433` (6 haftalık konteyner, aynı). Volume'ler `emlak-site_postgres_data`, `emlak-site_storage_data` yerinde.
- **Uyarı:** C:'de hâlâ ~2,1 GB boş alan var; sonraki derlemeler için yer açılması önerilir.

### 13.4 `localhost:3002` doğrulaması

| Kontrol | Sonuç |
|---|---|
| `GET /` (web) | 200 PASS |
| `GET /api/v1/neighborhood-intelligence/boundaries` anonim (3002 üzerinden) | 401 PASS |
| Aynı endpoint ADMIN olarak (konteyner içi, mevcut admin kullanıcısı için 5 dk'lık token; token hiçbir çıktıya yazılmadı, DB'ye yazma yok) | **200 PASS** |
| Yanıt içeriği (dev) | 204 pilot mahalle (Karatay 63, Meram 69, Selçuklu 72), `features: 0`, `boundaryCount: 0`, `analysedCount: 0`; tüm mahallelerde `hasBoundary:false`, `analysis:null`; `sourceId` dolu (ör. 194885) |
| Sahte puan/geometri üretimi | **Yok** — doğrulandı |
| `/admin/guvenli-muhit` anonim | `/giris?returnTo=%2Fadmin%2Fguvenli-muhit`'e yönlendirme PASS |
| `/admin/guvenli-muhit` admin oturumuyla görsel kontrol | **NOT VERIFIED** — yerleşik tarayıcıda admin oturumu yok; gerçek admin parolası Claude tarafından girilmez. Kullanıcı girişi bekleniyor |
| Gerçek sınır poligonlarıyla harita | **NOT VERIFIED** — dev'de sınır verisi yok (beklenen boş durum: "Bu seçimde gösterilecek mahalle sınırı yok…") |

### 13.5 Korunan veri

Önce/sonra karşılaştırması: satır sayısı **ve** içerik parmak izi (id + durum/`updatedAt` md5) birebir aynı.

| Tablo | Satır |
|---|---:|
| users | 19 |
| properties | 19 |
| projects | 6 |
| favorites | 9 |
| project_favorites | 9 |
| agent_profiles | 3 |
| developer_profiles | 6 |
| agent_applications | 15 |
| neighborhoods / admin_boundaries | 31.923 / 1.081 |

### 13.6 Git'teki gizli bilgiler (değerler yazılmadı)

Tarama: HEAD'deki izlenen dosyalar + tüm dalların geçmişi; canlı `.env` değerleriyle ve sızan dosyalardaki değerlerle **yalnız eşleşme** karşılaştırması; genel kalıplar (özel anahtar, JWT, `ghp_`, `sk-`, `AKIA`, `apiKey=`).

| Dosya | Commit | origin/main'de | İçerdiği anahtarlar | Canlı (Nida) `.env` ile |
|---|---|---|---|---|
| `.env.backup-demo` | `9da8026` (Elif) | **Evet** | POSTGRES_PASSWORD, DATABASE_URL, JWT_SECRET, JWT_REFRESH_SECRET, ADMIN_PASSWORD | Farklı → **Elif'in yerel sırları** |
| `.env.before-db-url-fix-1797365599192` | `9da8026` (Elif) | **Evet** | yukarıdakiler + DEMO_ACCOUNTS_PASSWORD | Farklı → Elif'in yerel sırları |
| `.env.example` | `ebf1fb1` (Nida, 26.10) | Evet | POSTGRES_PASSWORD, ADMIN_PASSWORD, JWT_* | **POSTGRES_PASSWORD ve ADMIN_PASSWORD canlı değerle AYNI**; JWT farklı |
| `apps/api/src/modules/auth/local-admin.service.spec.ts` | — | Evet | test parolası | **Canlı ADMIN_PASSWORD ile AYNI** (yani canlı admin parolası herkese açık bir test sabiti) |

- Genel kalıp taraması: eşleşme yok. Geoapify anahtarları hiçbir izlenen dosyada veya `.env.example` geçmişinde bulunmadı.
- İzlenen ama sır içermeyen gereksiz dosyalar: `yuvaveriler/.venv/` (1.956 dosya; içindeki `cacert.pem` herkese açık CA paketi), `110590` (boş), `*.bak`, `*.before-*` yedekleri.
- Neden: `.gitignore` yalnız `.env`, `.env.local`, `.env.*.local`'i yok sayıyor; `.env.backup-demo` gibi adlar kapsam dışı.

**Güvenli temizleme ve anahtar yenileme planı (onay bekliyor; geçmiş değiştirilmedi):**

1. **Önce yenile, sonra temizle.** Repo herkese açıksa veya erişen biri varsa sızan değerler zaten ele geçmiş sayılır; geçmişi temizlemek tek başına yetmez.
   - Elif: kendi makinesinde `JWT_SECRET`, `JWT_REFRESH_SECRET`, `POSTGRES_PASSWORD`, `ADMIN_PASSWORD`, `DEMO_ACCOUNTS_PASSWORD` değerlerini yenilemeli; aynı değerleri başka yerde kullandıysa oralarda da değiştirmeli.
   - Nida: canlı `ADMIN_PASSWORD` ve `POSTGRES_PASSWORD` değiştirilmeli. Postgres parolası değişimi: `ALTER ROLE ... PASSWORD` + `.env` güncelleme + `docker compose up -d` (volume silinmeden). JWT değişimi tüm oturumları düşürür (beklenen).
   - `.env.example` ve spec dosyasındaki değerler açıkça yer tutucu yapılmalı (ör. `change-me-…`); canlı ortam bu değerleri kullanmamalı.
2. **İzlemeden çıkar (geçmişi değiştirmeden, normal commit):** `git rm --cached .env.backup-demo .env.before-db-url-fix-1797365599192 110590` ve `git rm -r --cached yuvaveriler/.venv`; dosyalar diskte kalır. `.gitignore`'a `.env.*`, `!.env.example`, `**/.venv/` eklenir.
3. **Geçmişten silme (ayrı, açık onayla):** `git filter-repo --invert-paths --path .env.backup-demo --path .env.before-db-url-fix-1797365599192` (+ istenirse `yuvaveriler/.venv`). Bu işlem tüm commit hash'lerini değiştirir ve **force push** gerektirir; Elif'in klonu yeniden alınmalıdır. GitHub'da açık PR'lar, çatallar ve önbellek (`refs/pull/*`) eski commit'leri tutmaya devam edebilir; gerekirse GitHub Support'tan önbellek temizliği istenir. Bu adımın yapılıp yapılmayacağı kullanıcı kararıdır.
4. **Önleme:** commit öncesi `git diff --cached --name-only | grep -E '(^|/)\.env'` kontrolü; GitHub secret scanning / push protection açılması.

### 13.7 `yuvaveriler/` örnek ve eksik dosyalar

| Dosya | Tür | Durum |
|---|---|---|
| `data/raw/afad/last_30d.json`, `last_nofilter.json` | AFAD örnek | 1.000'er kayıt, aynı boyut (muhtemelen aynı sorgu); 392.246'lık tam set değil |
| `data/raw/afad/sample.geojson` | örnek | 1 kayıt |
| `data/raw/afad/usgs_konya_2005_2025.geojson` | örnek | 80 kayıt (M≥2,5); 13.458'lik set değil |
| `data/raw/afad/konya_20y.json`, `tr_2025_m4.json`, `konya_event_2025.json` | **boş** | 0 kayıt (2 bayt) |
| `data/raw/gis/tur_admin_boundaries.geojson.zip` | HDX COD-AB | yalnız ADM0–2; **mahalle sınırı yok** |
| `data/raw/gis/*_meta.json` | metadata | tam |
| `data/raw/poi/turkey-latest.osm.pbf` | OSM | **yarım** (3,6 MB) |
| `data/raw/poi/*.json` | Overpass çıktısı | **yok** (`poi_overpass_fetch.log` boş) |
| `data/raw/mta/` | fay verisi | **yok** (klasör bile yok) |
| `research/gis/FINDINGS.md` | not | çoğu UNVERIFIED/BLOCKED |
| `scripts/*.py` | prob/indirme | DB'ye yazmaz; import betiği yok |
| `.venv/` | macOS python3.9 | Windows'ta çalışmaz; git'te izleniyor |

### 13.8 Elif'ten temin edilecekler

Eksiksiz tablo/dosya/betik/bağımlılık listesi, Mac dışa aktarma komutları ve Windows aktarım/içe aktarma planı: [docs/ELIF-VERI-DISA-AKTARIM-PLANI.md](docs/ELIF-VERI-DISA-AKTARIM-PLANI.md).
- Komutların 0–3. adımları bu makinede salt okunur denendi ve çalıştı; 5–8. adımlar (macOS araçları) **denenmedi**.
- Kritik nokta: mahalle UUID'leri makineler arasında farklı; eşleme `sourceId` → (ilçe `sourceId`, mahalle adı) ile yapılmalı.
- Toplu veri aktarımı **yapılmadı**.

### 13.9 Doğrulanamayan maddeler

1. `/admin/guvenli-muhit` ekranının 3002'de admin oturumuyla görsel kontrolü (kullanıcı girişi gerekli).
2. Gerçek Konya sınırlarıyla harita, renk ve seçim davranışı (veri yok; yalnız fixture ile doğrulandı).
3. Elif'in raporladığı tüm veri sayıları (yalnız Elif'in DB'sinde).
4. Dışa aktarma komutlarının macOS'taki 5–8. adımları.
5. Sızan sırların başka sistemlerde kullanılıp kullanılmadığı.

---

```
OLD DEVELOPMENT DISCOVERY      = PARTIAL   (ed91fef zinciri bulundu; backup dalı ve Elif'in DB verisi bu makinede yok)
LOST FEATURES IDENTIFICATION   = PASS
SAFE NEIGHBORHOOD UI RECOVERY  = PASS      (fixture ile; 3002 admin görsel kontrolü NOT VERIFIED)
NEIGHBORHOOD MAP RECOVERY      = PARTIAL   (kod + fixture ile doğrulandı; gerçek 149 sınır yok)
POI INFRASTRUCTURE RECOVERY    = PASS      (duplicate modeli + migration emlak_test ve emlak'ta; POI verisi yok)
EXISTING SCORING ALGORITHM     = NOT FOUND
DEMO AND REAL DATA SEPARATION  = PASS      (dev endpoint: 0 geometri, 0 analiz, sahte değer yok)
EXISTING MAP SYSTEM            = PRESERVED
EXISTING PLATFORM              = PRESERVED (korunan tablolar sayı + parmak izi aynı)
OLD BRANCH MERGE               = NOT PERFORMED
DEVELOPMENT DATA               = PRESERVED (yedek: emlak-pre-guvenli-muhit-20261217-211558.dump)
DOCKER REBUILD                 = PASS      (api/web healthy, portlar ve volume'ler korundu)
SECRET EXPOSURE                = FOUND     (origin/main'de 2 .env yedeği; canlı admin/db parolası .env.example'da) — plan hazır, uygulanmadı
REGRESSION                     = PASS      (unit 231, E2E 192, build, tarayıcı; API lint'teki tek hata önceden vardı)
RECOVERY                       = PARTIAL   (kod tamam; veri Elif'in makinesinde)
FAZ 6.0                        = BLOCKED   (gerçek sınır/POI/hazard verisi yok; sızan sırlar yenilenmeli)
```
