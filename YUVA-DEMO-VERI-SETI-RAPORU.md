# YUVA — Demo Veri Seti Raporu (2026-12-11)

Kapsam: dev ortamında (`emlak` DB, 5433, Docker API/web 3002) eski test verisinin temizlenmesi ve
gerçekçi demo verisinin kurulması. Yeni özellik, migration, bağımlılık, commit/push yok. Elif'in
modüllerine dokunulmadı.

## 1. Yedek

`docker-data/backups/` (gitignore):

- `emlak-pre-demo-20261211-105625.dump`: pg_dump. Geçici `emlak_backup_verify` DB'sine geri yüklendi ve tüm sayılar birebir eşleşti. Geçici DB sonra silindi.
- `storage-pre-demo-20261211-105625.tgz`: API volume'u, 84 dosya.
- `host-storage-pre-demo-20261211-105625.tgz`: host `storage/` ve `apps/api/storage/`, 1627 dosya. Bu klasörlere dokunulmadı.

## 2. Silinen kayıtlar

Komut: `cleanup.mjs --scope=all`. Önce dry-run, sonra apply; tek transaction'da çalıştı.

| Tablo | Silinen |
|---|---|
| users (admin hariç) | 28 |
| auth_sessions | 435 + adminin süresi dolmuş/iptal 128 oturumu |
| agent_applications / documents | 11 / 19 |
| agent_profiles / developer_profiles | 7 / 1 |
| properties (6 aktif + 138 silinmiş) / property_images | 144 / 47 |
| projects / unit_types / project_images / floor_plans | 1 / 1 / 2 / 1 |
| favorites / agent_showcase | 6 / 2 |
| stored_files | 72 bağlı + 1903 sahipsiz satır (1891'inin dosyası zaten yoktu) |
| volume dosyaları | 84, kalan 0 |

Silinen hesaplar arasında 3002'de elle açılmış hesaplar da vardı (nida@, aleyna@, xxx@, nisa@,
eda@mail.com…). Spec "admin hariç tümü" dediği için silindiler; gerekirse §1'deki yedekten geri
alınabilir.

Manifestler:

- `apps/api/tmp/demo-data/cleanup-all-dryrun-1796976236348.json`
- `apps/api/tmp/demo-data/cleanup-all-apply-1796976243371.json`

## 3. Korunanlar

- **admin@mail.com:** tüm kolonlar (id, hash, rol, tokenVersion, tarihler) her adımdan önce ve sonra karşılaştırıldı: **UNCHANGED**. Admin şifresi hiç kullanılmadı.
- **Katalog:** 82 il, 974 ilçe, 31923 mahalle. `location_boundaries` 12 satır.
- **Elif ve şema:** Elif'in tabloları (hazard_*, earthquake_events, fault_segments, property_hazard_assessments, neighborhood_*), `_prisma_migrations` (25) değişmedi; `git status` ile hazards, neighborhood-intelligence ve prisma klasörleri temiz.
- **audit_logs:** append-only (trigger), silinmedi. Seed sırasında uygulama normal akışla 53 kayıt ekledi (3199 → 3252).
- **Not:** 82. il kaydı "AdminCity 22" (sourceId boş, katalog dışı test kalıntısı) bırakıldı. Bu, FAZ 5.6 kapsamındaki madde.

## 4. Yeni veri

Hepsi çalışan API üzerinden, ilgili demo kullanıcının kendisi olarak oluşturuldu.

| Varlık | Adet |
|---|---|
| Kullanıcı | 18 demo + 1 admin |
| Bireysel | 3: Zeynep Arslan, Mert Koçak, Selin Ertuğrul |
| Emlak ofisi (onaylı) | 3: Meridyen Gayrimenkul, Ardıç Emlak Danışmanlığı, Vadi Gayrimenkul |
| İnşaat firması (onaylı) | 3: Arven Yapı, Mavera İnşaat, Natura Konut |
| Müteahhit (onaylı) | 3: Kerem Aydın, Emre Yalçın, Burak Demir |
| Bekleyen başvuru | 3: Lale Gayrimenkul, Okan Kılıç, Atlas Kule Yapı |
| Reddedilen başvuru | 3: Pusula Emlak, Serkan Uysal, Kuzey Yapı Grubu (gerekçeli) |
| Başvuru belgesi | 35 sentetik "DEMO — resmî belge değildir" PDF |
| Proje | 6, toplam konut 120/48/96/80/18/72 ve 16 birim tipi |
| İlan | 18: satılık daire, kiralık daire, müstakil, villa, arsa, işyeri; her kategoride 3 |
| İlan dağılımı | 7 emlakçı, 6 bireysel, 5 geliştirici; 2 geliştirici ilanı kendi projesine bağlı |
| Favori | her bireysel kullanıcıda 3 ilan + 3 proje |
| Vitrin | emlakçı 7 ilan; geliştirici 5 ilan + 6 proje |
| stored_files | 153; volume'da da 153 dosya |

Diğer ayrıntılar:

- **Başvuru akışı:** onay ve red, API konteyneri içinde `AgentApplicationsService.approve/reject` ile yapıldı (`admin-actions.cjs`). Böylece profil oluşturma ve rol değişimi backend kuralıyla gerçekleşti.
- **Proje istatistikleri:** `totalUnits` ve `startingPrice` sunucu tarafında hesaplandı; birim toplamı ve en düşük fiyatla eşleşiyor.
- **Arsa ilanları:** PARCEL adres (ada/parsel), bina alanı yok. Oda alanları backend taslak varsayılanı olarak 0 (`property-publication.ts`).
- **Demo ibaresi:** tüm ilan, proje ve profil açıklamalarına "YUVA demo veri seti… kurgusal ve temsilidir" notu eklendi.
- **Kişisel veri:** e-postalar `@example.com`, telefonlar `0500 000 …`, vergi numaraları `900000…`, belge numaraları `DEMO-…`. Gerçek kişi bilgisi yok.
- **Tarihler:** yalnız tarih kolonları SQL ile geriye yayıldı (Temmuz–Aralık 2026; ilanlar 07:4, 08:4, 09:3, 10:3, 11:4). Dashboard'da sabit (hardcode) değer yok.

## 5. Adres ve koordinat doğrulaması

- **Katalog eşleşmesi:** 24 kaydın (18 ilan + 6 proje) il/ilçe/mahalle adları katalogda tek eşleşme veriyor; posta kodları katalogdaki mahalle koduyla aynı.
- **Konum onayı:** strict mod korunarak yapıldı (`LOCATION_PUBLISH_MODE=strict`). Akış: `PUT …/:id/location` (MANUAL_PIN), ardından publish. Adres parmak izi = onaylı parmak izi (24/24).
- **Pin ön kontrolü:** mevcut `POST /geocoding/reverse` uç noktası kullanıldı; sonuç saklanmadı (`GEOCODING_RESULT_STORAGE=disabled`, cache 0 satır).

| Kontrol | Sonuç |
|---|---|
| il | 24/24 MATCH |
| ilçe | 22 MATCH, 2 MISSING (sağlayıcı ilçe döndürmedi), MISMATCH yok |
| mahalle | 6 MATCH, 17 MISMATCH, 1 MISSING |
| Türkiye sınırı | 24/24 INSIDE |

- Koordinatlar sentetik ve yaklaşıktır, gerçek mülk konumu değildir. Sistemde Geoapify sonucu olarak değil, MANUAL_PIN olarak duruyor.
- Aynı koordinatı paylaşan kayıt yok; en yakın çift 37 m, 1 km altında 6 çift var.
- Seed sırasında 96 Geoapify reverse isteği yapıldı (iki seed çalıştırması × 48).

## 6. Görsel kaynakları

Tümü yerelde üretildi: SVG sahneler `scenes/*.mjs`, render için yerel Playwright Chromium (`lib/render.mjs`).
İnternetten kopyalanmış görsel yok. Her görselde "YUVA demo · sentetik görsel" veya "temsili proje
görseli" filigranı var.

| Tür | Adet |
|---|---|
| ilan fotoğrafı (3 × 18) | 54 |
| proje görseli (gündüz/akşam render, vaziyet planı, ortak alan, iç mekân; 5 × 6) | 30 |
| kat planı ("Temsili kat planı · ölçüler yaklaşıktır") | 16 |
| logo + kapak | 9 + 9 |
| başvuru PDF'i | 35 |

Hepsi API'nin upload uç noktalarından (mevcut dosya politikası) storage'a yazıldı. Public detaylardaki
109 görsel URL'sinin 109'u açılıyor.

## 7. Test sonuçları

- **API birim testleri:** `npx jest` → **208/208 PASS**.
- **E2E:** `npm run test:e2e -- --runInBand`, `emlak_test` + `yuva-e2e-storage` → **165/165 PASS**.
  - İlk koşu 50 FAIL verdi: test ortamı kök `.env`'den gerçek `GEOAPIFY_API_KEY` aldı ve fixture adları gerçek yerlerle eşleşmediği için `ADDRESS_MISMATCH` döndü.
  - Anahtar unset edilerek yeniden koşuldu. Kod değişikliği yapılmadı.
- **Veri doğrulaması:** `verify.mjs` → **41/41 PASS** (son koşu `verify-1796978696004.json`). Giriş kontrolleri `--logins` ile önceki koşuda yapıldı: 6/6 PASS. O koşudaki 4 FAIL betiğin yanlış beklentisiydi (türe göre 3 onay, satılık dükkân = işyeri, arsa oda=0, liste alanı `items`); beklentiler düzeltildi.
  - Kapsadığı kontroller: kayıt sayıları, kategoriler, görseller, MANUAL_PIN, proje istatistikleri, favori/vitrin sahipliği, public liste/detay/profil, 109 görsel URL, storage ↔ DB tutarlılığı.
  - Admin dashboard servisleri (`summary()`) ile DB sayıları eşit: users 19, properties 18, projects 6, agents 3, developers 6, applications 15.
  - Her rol/durumdan 1 hesapla giriş denendi; Elif'in modülleri değişmemiş.
- **Tarayıcı (3002):** kontrol edilen sayfalar ve sonuçlar:
  - Ana sayfa, ilan listesi, ilan detayı (galeri + Leaflet harita + pin), proje detayı (birim tipleri, kat planı), müteahhit ve emlakçı vitrini.
  - Bireysel kullanıcı: favoriler ve ilanlarım.
  - Emlakçı paneli ve proje paneli.
  - Bekleyen başvurunun "İnceleniyor" ekranı.
  - **Admin paneli tarayıcıda açılmadı** (gerçek admin şifresi kullanılmaz); sayılar servis üzerinden doğrulandı.

## 8. Açık maddeler

1. Mahalle eşleşmesi: pinlerin 17'si sağlayıcı verisine göre seçilen mahallede değil. Uygulama bunu kaydetmiyor, yalnız onay anında uyarı olarak dönüyor. Daha isabetli pinler için yerel mahalle sınırı verisi gerekir (`neighborhood_boundaries` boş). Geoapify sonuçlarını koordinat olarak kullanmak, sonuç saklama kararı nedeniyle yapılmadı.
2. E2E ortamı kök `.env`'deki Geoapify anahtarını devralıyor. Test komutundan önce `GEOAPIFY_API_KEY` unset edilmeli.
3. Emlakçı panelindeki "son 30 gün" grafiği boş görünür, çünkü ilan tarihleri Temmuz–Kasım'a yayıldı.
4. Admin panelinin görsel kontrolü yapılmadı (sebep §7).
5. "AdminCity 22" katalog dışı kaydı duruyor (FAZ 5.6).

## 9. Yeniden çalıştırma

Betikler `apps/api/scripts/demo-data/` altında. Yalnız dev; ortam koruması `lib/guard.mjs` (`.env` + konteyner `NODE_ENV=development`, DB `emlak`, port 5433, admin var).

```
node apps/api/scripts/demo-data/images.mjs                                    # görseller (deterministik)
node apps/api/scripts/demo-data/seed.mjs                                      # dry-run
node apps/api/scripts/demo-data/seed.mjs --apply --confirm=emlak [--reset]    # kur (--reset: önce demo verisini siler)
node apps/api/scripts/demo-data/verify.mjs [--logins]                         # salt okunur doğrulama
node apps/api/scripts/demo-data/cleanup.mjs [--scope=demo|all] [--apply --confirm=emlak]
```

- **Davranış:** seed kayıt ve giriş isteklerini auth rate limit'e göre bekletir (~7 dk). Demo kullanıcıları varsa `--reset` olmadan durur. Hata olursa `cleanup --scope=demo` ile kendini geri alır; bu, ilk denemede gerçekten çalıştı.
- **Manifest:** `apps/api/tmp/demo-data/seed-apply-*.json`.
- **Giriş bilgileri:** `apps/api/tmp/demo-data/DEMO-GIRIS-BILGILERI.md` (git-ignored, ortak demo şifresi burada; admin bilgisi yok).
