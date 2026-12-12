# PAKET 4 — Harita Sistemi Finalizasyonu, Hardening, Regresyon Testleri ve FAZ 5 Kapanışı

Tarih: 2026-12-11 · Dal: `dev/entegrasyon` (HEAD `f30d167`) · Commit/push (Paket 4 kapsamında): yapılmadı · Son güncelleme: commit öncesi son kontrol

Etiketler: **OTOMATİK** = jest/E2E · **FIXTURE** = sahte sağlayıcıyla tarayıcıda · **GERÇEK** = gerçek Geoapify · **SALT OKUMA** = dev veritabanında okuma · **KOŞULMADI** = çalıştırılmadı.

## 1. Özet

Paket 4 yeni özellik eklemedi. Güvenlik sertleştirme, doğruluk düzeltmeleri, kurulum otomasyonu ve regresyon testleri yapıldı. FAZ 5 kapatıldı.

Kod düzeltmeleri:

1. Sınır verisi yoksa konum onayı artık açık kalmıyor, kapanıyor (503). Testlere özel istisna yok.
2. Harita aramasında filtreler 5000 aday sınırından önce uygulanıyor. Seçici filtre, ilk 5000 adayın dışındaki eşleşmeleri de buluyor.
3. Harita sorgu anahtarları mevcut önbellek önekleri altına taşındı. Değişiklikler public haritayı aynı oturumda yeniliyor.
4. Admin profesyonel moderasyonu public proje önbelleğini de geçersiz kılıyor.
5. Harita işaretçileri Enter ile açılmıyordu (Leaflet yalnız popup'lı işaretçide Enter işler). Enter ve Space eklendi. Önizlemede Escape ile kapatma ve odak geri dönüşü eklendi.
6. Yoğun alanda eşleşme bulunamayınca açıklayıcı durum mesajı gösteriliyor.

Altyapı:

- `GET /health/ready` hazır olma ucu.
- `npm run db:setup-geo` / `db:check-geo` ile idempotent coğrafi kurulum ve Docker `RUN_GEO_SETUP`.

Durum: **COMPLETE WITH EXTERNAL BLOCKERS**. İki dış engel var: Geoapify saklama lisansı ve Elif'in modülündeki hazards konum sızıntısı.

## 2. Başlangıç durumu (SALT OKUMA)

- 26 migration, şema güncel. Dev: 19 kullanıcı, 18 ilan, 6 proje.
- Sınır verisi: ADM0 1, ADM1 81 MATCHED, ADM2 973 MATCHED + 26 UNMATCHED. Veri seti `geoboundaries-gbOpen-TUR-20261102`. `location_boundaries` 12 satır.
- Docker postgres/api/web sağlıklı. `admin@mail.com` mevcut (ADMIN, aktif).
- `docs/FAZ-5-GELISTIRME-DEVIR.md` yok.

## 3. Sınır kontrolünün kapalı başarısızlığı (§3)

`location.service.ts` → `assertAdminArea` sırayla şunları uygular:

1. İl veya ilçe düzeyi `NOT_LOADED` → `503 LOCATION_VALIDATION_UNAVAILABLE`, mesaj "Konum doğrulama hizmeti şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin."
2. İl veya ilçe seçilmemiş → `STRUCTURED_ADDRESS_REQUIRED`.
3. `MISMATCH` → 422 il/ilçe uyuşmazlığı.
4. Seçili birimin poligonu yok (`UNAVAILABLE`) → aynı 503.

Aday yolu ve elle pin yolu aynı fonksiyonu çağırır. ADM0 eksikse Natural Earth yedeği devreye girer. Üç düzey ayrı ayrı denetlenir. İç neden (`ADMIN_BOUNDARY_NOT_LOADED` / `_MISSING`) yalnız sunucuda kalır; hata filtresi `reason` alanını istemciye göndermez.

Kodda test istisnası yoktur. E2E testleri Türkiye kutusunu kaplayan sentetik `e2e-fixture` ADM1/ADM2 poligonları yükler (`ensureTestBoundaries`).

Doğrulama (OTOMATİK): `it.each(['ADM2','ADM1'])` testi her iki düzey için 503 ve tam mesajı doğrular. Gövdede `reason`/`checks` olmadığını ve konumun yazılmadığını kontrol eder, veriyi geri yükleyip 200 alır. Birim testleri `NOT_LOADED` (tek ya da iki düzey) ve eksik il/ilçe durumlarını kapsar.

## 4. Sınır bütünlüğü ve hazır olma (§4, SALT OKUMA)

Dev veritabanı denetimi:

- Geçersiz geometri 0, boş geometri 0.
- SRID 4326; hepsi MULTIPOLYGON.
- Pasif satır 0.
- Poligonsuz il/ilçe 0, yinelenen etkin birim 0, üst birim uyuşmazlığı 0.
- 26 UNMATCHED satır yalnız `cityId` taşıyan adacıklar.
- Meta veri tam.
- 6 indeks (GIST dahil).

`GET /health/ready`:

- Yanıt `{status, checks:{database, postgis, locationBoundaries}}`.
- Yalnız indeksli sayım sorguları çalışır, geometri taranmaz.
- Sınır verisi eksikse HTTP 200 + `degraded`; public sayfalar etkilenmez.
- Sayı veya ayrıntı dönmez.
- `/health` (Docker canlılık kontrolü) değişmedi.

Testler: birim 4 yeni senaryo, E2E 1 yeni senaryo (ADM2 kapatılınca `degraded`, canlılık 200).

## 5. Belirsizlik politikası yeniden kontrolü (§5, SALT OKUMA)

Gerçek dev sınır verisiyle 14 senaryonun 14'ü beklendiği gibi sonuçlandı:

| Senaryo | Sonuç |
| ------- | ----- |
| Konya merkez | MATCH |
| Antalya pini, Konya adresi | il MISMATCH |
| Meram pini, Selçuklu adresi | ilçe MISMATCH |
| Kadıköy iskelesi | UNCERTAIN (kıyı, 2 m) |
| Bodrum marina | UNCERTAIN (143 m) |
| Cunda | INSIDE / MATCH |
| Meis, Midilli, Svilengrad, Halep | OUTSIDE |
| Marmara denizi, Antalya körfezi | OUTSIDE |
| Selçuklu sınırının 20 m dışı | UNCERTAIN |
| Selçuklu sınırının 200 m dışı | MISMATCH |

Toleranslar (50 m idari, 500 m kıyı) değiştirilmedi.

## 6. Public koordinat güvenliği (§6, OTOMATİK)

Yeni E2E testi şu uçları tarar:

- İlan listesi, detayı ve haritası.
- `agents/:slug`, `/showcase`, `/favorites`.

Yasak alanlar: `addressNote`, `addressFingerprint`, `confirmedAddressFingerprint`, `candidateId`, `geocodeProvider`, `geocodeConfidence`, `locationSource` ve özel not metni.

Sonuç: taslak hiçbir yerde görünmüyor. Onaysız ve bayat ilanlar listelerde görünüyor ama koordinatsız (tasarım gereği). Bütün kontroller PASS.

## 7. Konum onayı yetki matrisi ve aday saldırıları (§7, OTOMATİK)

Yeni describe, 3 test, 3/3 PASS:

1. Dört rol (kullanıcı, emlakçı, müteahhit, inşaat firması) birbirinin kaydını iki uçta da onaylayamaz (403/404).
   - Projelerde müteahhit ve firma birbirini 404 alır; kullanıcı ve emlakçı 403.
   - Anonim 401, ADMIN 403. Sahip olmayanların denemelerinden sonra hiçbir kayıt onaylanmamış olur.
   - Sahipler ardından 200 alır.
2. JWT_SECRET ile yeniden imzalanmış ama süresi dolmuş aday → `400 INVALID_CANDIDATE`. Aynı aday süresi dolmadan → 200.
3. Adres değişikliği içeren başarısız onay (Paris pini → 422) adresi, fingerprint'i ve konumu değiştirmez.

## 8. Geoapify saklama (§8)

- `GEOCODING_RESULT_STORAGE=disabled` korunuyor; lisans teyidi yok → **BLOCKED** (dış engel).
- FIXTURE: Fixture sağlayıcıyla doğrudan aday onayı tarayıcıda PASS (`GEOCODER_CONFIRMED`, `BUILDING`).
- GERÇEK: Gerçek modda onaylanan konum `MANUAL_PIN` olarak kaydedildi. Sağlayıcı adı, güven ve eşleşme düzeyi boş kaldı, `geocoding_cache` 0 satır.

## 9. Gerçek Geoapify tarayıcı testi (§9, GERÇEK)

API `emlak_p4_clean` üzerinde gerçek anahtar ve storage disabled ile, web gerçek karolarla çalıştı.

| Adım | Sonuç |
| ---- | ----- |
| "Yeni İstanbul" otomatik tamamlama | PASS: Yazır/Selçuklu önerileri geldi. Aynı metinli 3 tekrar öneri var (küçük bulgu). |
| Klavyeyle öneri seçimi (↓, Enter) | PASS: il/ilçe/mahalle korundu, "Adres değişti, konum yeniden doğrulanmalı" çıktı |
| Adresten konum bul | PASS: sokak düzeyinde yaklaşık sonuç, harita bölgede açıldı |
| Haritaya dokunarak pin | PASS: işaretçi sürüklenebilir |
| **İşaretçi sürükleme** | PASS: (420,483) → (493,449) CSS px; "Konum seçildi, onayınızı bekliyor" |
| Onay | PASS: "Konum doğrulandı ve kaydedildi", 37.9610 / 32.5164 |
| Karo atfı | PASS: Leaflet · © OpenStreetMap · Geoapify |

Kullanılan kota 4 istek: 1 otomatik tamamlama, 2 arama, 1 ters arama. Tarayıcı `api.geoapify.com` adresine 0 istek attı, yalnız `maps.geoapify.com` karolarını çekti. Loglarda ve bu raporda anahtar yok.

## 10. Hata ve kesinti davranışı (§10)

| Senaryo | Sonuç | Kaynak |
| ------- | ----- | ------ |
| Sağlayıcı hatası ve zaman aşımı | Türkçe mesajlar | OTOMATİK (fixture "Hata"/"Zaman") |
| Sonuç yok | Türkçe mesaj | OTOMATİK (fixture "Yok") |
| Anahtar yok | Türkçe mesaj | OTOMATİK |
| Öneri bulunamadı | "Öneri bulunamadı. Adresi elle yazabilirsiniz." | FIXTURE (tarayıcı) |
| Taslağı konumsuz kaydetme | Taslak kaydedildi | FIXTURE (proje taslağı UNVERIFIED, koordinatsız) |
| Sınır verisi yok | 503 Türkçe mesaj | OTOMATİK (§3) |

## 11. Hedefli önbellek geçersizleştirme (§11)

- `map-results.tsx` sorgu anahtarı: ilan `['properties','map',…]`, proje `['pub','map',…]`. Mevcut mutasyonların geçersiz kıldığı önekler artık haritayı da kapsıyor.
- `use-api.ts` → `invalidateAdminProfessionalSurfaces` artık `'pub'` önekini de geçersiz kılıyor.

## 12. Bayat veri senaryoları (§12, FIXTURE)

Kullanıcı public haritada ilanını gördü (1 işaretçi). Aynı SPA oturumunda "İlanlarım" sayfasından "Pasife al" → Onayla yaptı ve haritaya geri döndü. Sayfa yenilenmeden 0 işaretçi ve "Bu alanda ilan bulunamadı" görüldü. PASS.

Adres değişince onaylı konumun bayatlaması: editörde uyarı FIXTURE ile, public koordinatın gizlenmesi OTOMATİK ile PASS.

## 13. Rol regresyonları (Bölüm D)

| Rol | Tarayıcı (FIXTURE) | E2E |
| --- | ------------------ | --- |
| Kullanıcı | İlan oluştur → konum (aday + elle pin) → fotoğraf → yayın PASS | PASS |
| Emlakçı | KOŞULMADI (tarayıcı) | PASS (yetki matrisi, `properties`) |
| Müteahhit | Proje editörü il ve ilçe uyuşmazlık mesajları PASS | PASS |
| İnşaat firması | Proje editörü il ve ilçe uyuşmazlık mesajları PASS, doğru adresle onay PASS | PASS |
| Admin | KOŞULMADI (tarayıcı) | PASS (onay 403, moderasyon) |

Emlak tipleri:

- APARTMENT tarayıcıda yayınlandı.
- HOUSE, VILLA, LAND (ada/parsel) ve WORKPLACE mevcut E2E testleriyle PASS.
- Numarasız adres, site/blok ve `syncDraft` E2E ile PASS. Proje taslağı tarayıcıda konum onayından önce otomatik oluştu.

## 14. Kutu ve yarıçap testleri (OTOMATİK)

map-search E2E 21/21 PASS. Kapsam: sınır dahil kayıtlar, geçersiz alan 400, en fazla 12° × 24°, yarıçap 100 m – 50 km, mesafe sırası, kesişim.

## 15. Aday sınırı sıralaması (§18)

Eskiden önce 5000 uzamsal aday alınıyor, filtre sonra uygulanıyordu. Seçici bir filtre 5000'in dışındaki eşleşmeleri kaçırıyordu.

Düzeltme: `matchingCandidates` adayları mesafe sırasıyla 5001'lik partilerle okur ve her partiyi liste filtresinden geçirir. 5000 eşleşmede veya 8 partide durur; bütçe tükenirse `truncated` ve `totalIsLowerBound` döner.

Doğrulama:

- Birim: 5000 eşleşmeyen adayın arkasındaki eşleşme bulunuyor, bütçe tükenince alt sınır dönüyor, 5000 eşleşmede kesiliyor.
- Performans: "Türkiye + seçici fiyat" senaryosu ilk 5000 adayın dışındaki 16 eşleşmeyi buldu.

## 16. Filtre tutarlılığı, URL, kümeleme, boş ve hata durumları

| Kontrol | Sonuç | Kaynak |
| ------- | ----- | ------ |
| Liste ve harita aynı filtre fonksiyonunu kullanıyor | PASS | OTOMATİK |
| URL: `view=map&city&district` haritayı ilçeye açtı; kaydırınca `bbox` URL'ye yazıldı | PASS | FIXTURE |
| Boş durum: "Bu alanda ilan bulunamadı." | PASS | FIXTURE |
| Kümeleme | Paket 3 tarayıcı testi geçerli; bu pakette yoğun veriyle tarayıcıda yeniden koşulmadı | — |

## 17. Tarayıcıda eksik kalan üç test (§24)

| Test | Sonuç |
| ---- | ----- |
| 1. Gerçek Geoapify işaretçi sürükleme | PASS (§9) |
| 2. Proje editöründe il/ilçe uyuşmazlık mesajları, CONTRACTOR + CONSTRUCTION_COMPANY | PASS, dört mesajın dördü |
| 3. Haritanın uçtan uca klavyeyle kullanımı | PASS, Enter hatası bulunup düzeltildikten sonra (§19) |

Rol başına görülen mesajlar:

- "…belirttiğiniz **ilçenin** içinde bulunmuyor…" (Meram adresi, Selçuklu adayı).
- "…belirttiğiniz **ilin** içinde bulunmuyor…" (Antalya adresi, Konya pini).

Başarısız denemelerden sonra proje `UNVERIFIED` ve koordinatsız kaldı.

## 18. Paket 2 ve Paket 3 tarayıcı regresyonu (FIXTURE)

Kullanıcı editöründe koşulanlar, hepsi PASS:

- Zincirli il/ilçe/mahalle (Konya → 31 ilçe → Selçuklu → 72 mahalle).
- Posta kodu önerisi (42130).
- Öneri bulunamadı mesajı.
- AMBIGUOUS aday listesi (Aday 1/2) ve aday seçimi ile onay.
- Adres değişince yeniden onay uyarısı.
- İlçe uyuşmazlığı mesajı.
- Elle pin (Harita ortasına koy) ve onay.
- Klavye pin düğmeleri (Kuzeye/Güneye/Batıya/Doğuya) mevcut.
- Önizleme ekranı ve fotoğrafsız yayının engellenmesi ("Yayınlamak için en az bir fotoğraf gerekir.").
- Düzenleme ekranından yayın.

Paket 3 tarafında koşulanlar, hepsi PASS:

- Public detay haritası (1 işaretçi, atıf).
- Harita araması, işaretçi etiketi ("2,45 Mn TL · …").
- Önizleme kartı ve listede eşleşen satır.

Koşulmayanlar:

- Paket 2'nin 18 senaryosu tam liste olarak tek tek koşulmadı; yukarıdakiler temel akışları kapsıyor.
- Emlakçı ve admin tarayıcı akışları KOŞULMADI.

Not: Detay haritası `IntersectionObserver` ile tembel yüklenir. Tarayıcı paneli gizliyken yüklenmedi, panel görünür olunca yüklendi. Bu bir uygulama hatası değil.

## 19. Erişilebilirlik — klavye (FIXTURE, gerçek tuşlar)

Bulunan hata: harita işaretçileri `role="button"` ve `tabindex=0` taşıyordu ama **Enter tepki vermiyordu**. Leaflet 1.9, Enter'ı yalnız popup bağlı işaretçilerde (`Popup._onKeyPress`) işler.

Düzeltme: `map-search-canvas.tsx` → `keyActivates` keydown dinleyicisi Enter ve Space'i ikisini de işler.

Düzeltme sonrası:

| Tuş | Sonuç |
| --- | ----- |
| Enter | Önizleme açıldı, odak "Önizlemeyi kapat"a gitti |
| Space | Aynı davranış |
| Tab | Odak önizlemedeki ilan bağlantısına gitti |
| Escape | Önizleme kapandı, odak işaretçiye döndü |
| Ok tuşları | Harita kaydı (80 px), URL `bbox` güncellendi |
| `+` / `-` | Doğru keyCode'lu olayla yakınlaştırma çalıştı; otomasyon aracının "equal" tuşu keyCode göndermediği için gerçek tuşla doğrulanamadı |

Küçük bulgular (düzeltilmedi; kapsam dışı UI):

- Leaflet yakınlaştırma düğmesi başlıkları İngilizce ("Zoom in").
- Harita kapsayıcısının yakın üst öğelerinde `aria-label` bulunmadı.

## 20. Duyarlı tasarım (FIXTURE)

5 sayfa × 6 genişlik (320 / 390 / 768 / 1024 / 1440 / 1920). Sayfalar: harita araması, liste, ilan detayı, proje haritası, editör konum adımı.

- 29 kombinasyonda yatay taşma 0.
- 320 px ilan detayı iframe ölçümünde 9 px gösterdi. Gerçek 320 × 720 görüntü alanında yeniden ölçülünce 0 çıktı (masaüstü kaydırma çubuğu kaynaklı ölçüm hatası).
- Editör adım şeridi dar ekranda kendi içinde yatay kayar; sayfa taşmaz.

## 21. Performans (§ Bölüm G)

Ortam: `emlak_p4_clean`, 19 977 sentetik ilan. Her senaryo 3 ısınma + 30 sıralı istek. Sentetik satırlar sonra silindi.

| Senaryo | Medyan | p95 | Boyut / sonuç |
| ------- | ------ | --- | ------------- |
| Küçük kutu | 15,9 ms | 27,1 ms | 3,7 kB, 10 işaretçi |
| Yoğun Selçuklu kutusu | 120,5 ms | 168 ms | 108 kB, 300 / 3872 |
| Türkiye kutusu | 283,7 ms | 342 ms | 5000 (alt sınır) |
| Boş alan | 15,4 ms | — | 0 |
| Kutu + fiyat | 68,8 ms | — | 207 |
| Türkiye + seçici fiyat | 351,9 ms | 680 ms | 16 bulundu |
| Yarıçap 10 km + mesafe | 164,5 ms | — | 300 / 556 |
| Yarıçap 10 km + fiyat | 63,8 ms | — | 32 |
| Yarıçap 3 km + kiralık | 15,9 ms | — | 18 |
| Proje haritası | 15,6 ms | — | 0 |

EXPLAIN ANALYZE:

- Selçuklu kutusu: Bitmap Index Scan (`properties_location_gist`), 11,4 ms.
- Yarıçap: GIST, 8,1 ms.
- Türkiye kutusu: Parallel Seq Scan, 67,7 ms. Bütün satırlar eşleştiği için planlayıcının doğru seçimi.

## 22. Bundle karşılaştırması

| Parça | Paket 3 | Paket 4 |
| ----- | ------- | ------- |
| Ana `index` | 1.553,01 kB / gzip 377,35 | 1.553,02 kB / gzip 377,35 |
| `map-search-canvas` (tembel) | — | 7,09 kB / gzip 2,59 |
| `leaflet-maps` (tembel) | — | 5,78 kB / gzip 1,90 |

Leaflet yalnız harita açıldığında yüklenir.

## 23. Kota ve API anahtarı güvenliği

- Backend anahtarı web `dist` çıktısında aranıp bulunmadı. Bundle'da `api.geoapify.com` geçmiyor.
- `.env.example`: `GEOAPIFY_API_KEY=` ve `VITE_GEOAPIFY_TILE_KEY=` boş.
- E2E `GEOAPIFY_API_KEY` boşken çalıştı.
- Bu paketteki toplam gerçek kullanım 4 istek.
- **Öneri:** daha önceki oturumlarda terminal veya log çıktısına düşmüş olabilecek anahtarlar Geoapify panelinden yenilenmeli. Karo anahtarına referrer kısıtı verilmeli.

## 24. Dev verisi ve admin koruması

- Dev: 19 kullanıcı, 18 ilan, 6 proje (değişmedi).
- 24 demo kaydı `MANUAL_PIN` / `CONFIRMED` (değişmedi; Geoapify sonucu gibi işaretlenmedi).
- `admin@mail.com`: id, ADMIN rolü, aktif bayrağı ve parola hash'i Paket 3 temel değeriyle aynı. Hash yalnız md5 özetiyle, çıktıya yazılmadan karşılaştırıldı.
- Dev veritabanına yazan hiçbir test yapılmadı.

## 25. PostGIS bütünlüğü

§4'e bakın. Temiz kurulumda da 81 / 973 / 26 unmatched, poligonsuz birim 0.

## 26. Temiz kurulum (§34–35)

İzole veritabanı `emlak_p4_clean`:

| Adım | Sonuç |
| ---- | ----- |
| `migrate deploy` | 26 migration, 6 sn |
| `db:check-geo` (kurulum öncesi) | NOT READY, çıkış 1 |
| `db:setup-geo` | 23,9 sn. Katalog 81 / 973 / 31 922 mahalle, Natural Earth, ADM0/1/2 APPLIED → READY |
| Tekrar çalıştırma | 0,9 sn, içe aktarma yok → READY |

sha256 doğrulaması ve tek transaction (BEGIN/COMMIT/ROLLBACK) `import-admin-boundaries.mjs` içinde. Dev `--check` → READY. `emlak_test --check` → NOT READY (beklenen; E2E sentetik poligon kullanır).

Temiz API duman testi:

- `health` 200, `ready` ok.
- Katalog 81 il.
- Pin testleri: Antalya → 422 il, Meram → 422 ilçe, Selçuklu → 200 CONFIRMED.
- Harita uçları 200.

## 27. Geçici veritabanları (§36)

| Veritabanı | Durum | İçerik |
| ---------- | ----- | ------ |
| `emlak_p4_clean` | **Silindi** (2026-12-11, kullanıcının açık onayıyla, yalnız bu veritabanına `DROP DATABASE`) | Temiz kurulum, coğrafi veri, `p4-*@example.com` test hesapları ve test ilanları/projeleri. |
| `emlak_p3_boundary` | Paket 3 sonunda kullanıcı onayıyla silindi | — |

Silmeden önce doğrulananlar: ad birebir `emlak_p4_clean`; açık oturum 0; Docker API `emlak` kullanıyor; 3104/3106/3107 test servisleri kapatıldı; sonuçlar bu rapora (§26, §39) kaydedildi. Silme öncesi ve sonrası sayım farkı yalnız veritabanı listesinde: `emlak` (19 kullanıcı, 18 ilan, 6 proje, 26 migration, 82/974/31 923 katalog satırı, ADM0 1 / ADM1 81 / ADM2 999 etkin sınır), `emlak_test`, Elif tabloları, Docker volume'leri ve 7 yedek dosyası değişmedi. Kalan veritabanları: `emlak`, `emlak_test`, `postgres`.

## 28. Elif'in modülleri (Bölüm I)

- Kaynak koduna, tablolarına ve enum'larına dokunulmadı.
- **Hazards konum sızıntısı — AÇIK (güvenlik engeli).** `emlak_test` üzerinde geçici bir prob testiyle yeniden doğrulandı; test silindi.
  - `GET /hazards/properties/:id` anonim istekte taslak, silinmiş, engelli ve pasif hesaplı (UNVERIFIED) ilanlar için 200 ve kesin koordinat döndürüyor.
  - Neden: controller'da guard yok, servis yalnız id ile ham sorgu yapıyor ve görünürlük filtresi uygulamıyor.
- API lint'teki tek hata `hazards.service.ts:103`. Raporlandı, düzeltilmedi.

## 29. Testler

| Paket | Sonuç | Paket 3'e göre |
| ----- | ----- | -------------- |
| API birim | **231 / 231** (28 suite) | 222 → 231 (+9) |
| API E2E | **190 / 190** (16 suite) | 183 → 190 (+7) |
| API `nest build` | PASS | |
| API lint | 1 hata (hazards, Elif) | aynı |
| API `tsc --noEmit` (testler dahil) | 85 hata | önceden var olan; dokunulmayan test dosyalarında |
| Web `tsc` | PASS | |
| Web eslint | PASS | |
| Web build | PASS | |
| Prisma validate / migrate status | PASS / 26, güncel | |

Hiçbir test silinmedi, hiçbir assertion gevşetilmedi.

## 30. Docker

`docker compose build api web` ve `up -d api web` çalıştırıldı, çıkış 0. Postgres yeniden başlatılmadı; volume'lere dokunulmadı.

- API açılışı: 26 migration, "No pending migrations to apply." Ardından `setup-geo-data: … READY`; veri hazır olduğu için içe aktarma yapılmadı (yalnız kontrol).
- `api` ve `web` konteynerleri healthy. Web 3002 → 200.
- `/api/v1/health/ready` (3002 proxy ve konteyner içi) → `{"status":"ok",…,"locationBoundaries":"up"}`.
- `/api/v1/properties/map` (Konya bölgesi) demo ilanlarını döndürdü.
- Önceden var olan uyarılar: Prisma CLI konteynerde OpenSSL uyarısı veriyor, migration etkilenmiyor. `emlak-site_storage_data` volume'ü compose dışında oluşturulmuş.

## 31. Dokümantasyon

| Dosya | Değişiklik |
| ----- | ---------- |
| `docs/api-endpoints.md` | `/health/ready`, kapalı başarısızlık, 5000 sınırı semantiği, kurulum komutları, yetki matrisi |
| `docs/frontend-integration.md` | §17: önbellek anahtarları, klavye, yoğun alan, 503, hazır olma |
| `docs/frontend-types.ts` | `ReadinessReport` |
| `docs/FAZ-5-HARITA-KURULUM.md` (yeni) | 17 bölümlük kurulum ve işletim rehberi |
| `docs/FAZ-5-HARITA-SISTEMI-FINAL.md` (yeni) | FAZ 5 kapanış özeti |

## 32. Lisans ve atıf

- Karo atfı haritada görünür (tarayıcıda doğrulandı).
- Arama sonuçlarında "© OpenStreetMap katkıda bulunanlar (ODbL) · Powered by Geoapify" görünür (tarayıcıda doğrulandı).
- geoBoundaries ADM0/1 CC BY-SA 2.0, ADM2 ODbL 1.0 meta verisi tam.
- Saklama lisansı: BLOCKED (§8).

## 33. Değişen ve eklenen dosyalar (Paket 4)

Backend:

- `apps/api/src/modules/geocoding/location.service.ts`
- `apps/api/src/modules/geocoding/map-search.ts`
- `apps/api/src/modules/properties/properties.service.ts`
- `apps/api/src/modules/projects/projects.service.ts`
- `apps/api/src/health/health.service.ts`
- `apps/api/src/health/health.controller.ts`
- `apps/api/docker-entrypoint.mjs`
- `apps/api/package.json`
- `apps/api/prisma/setup-geo-data.mjs` (yeni)

Testler:

- `apps/api/src/modules/geocoding/map-search.spec.ts`
- `apps/api/src/health/health.service.spec.ts`
- `apps/api/test/catalog-fixture.ts`
- `apps/api/test/strict-location.ts`
- `apps/api/test/location-confirmation.e2e-spec.ts`
- `apps/api/test/structured-address.e2e-spec.ts`
- `apps/api/test/map-search.e2e-spec.ts`
- `apps/api/test/health.e2e-spec.ts`

Frontend:

- `apps/web/src/components/public/map-results.tsx`
- `apps/web/src/components/location/map-search-canvas.tsx`
- `apps/web/src/hooks/use-api.ts`

Kök: `docker-compose.yml`, `package.json`, dokümanlar (§31) ve bu rapor.

Migration eklenmedi. `prisma format` çalıştırılmadı.

## 34. Commit öncesi dikkat edilecekler

- **Düzeltme:** Önceki sürümde "Paket 1–4 commit edilmedi" yazıyordu; bu yanlıştı. Git geçmişine göre `f30d167` ("map entegrsayon adım 1.", 116 dosya) FAZ 5.1, FAZ 5.2A, Paket 1 ve Paket 2'yi içerir ve `origin/dev/entegrasyon` ile `origin/main` üzerinde push edilmiştir. Commit edilmemiş olanlar Paket 3, Paket 4 ve demo veri seti çalışmasıdır (33 değişmiş + 29 izlenmeyen dosya).
- `geoBoundaries-TUR-ADM0/1/2.geojson` (6,0 / 14,1 / 14,0 MB) `f30d167` ile zaten depoda; çalışma kopyasında değişmemişler, sha256 değerleri metadata ile birebir aynı. Git LFS kullanılmıyor ve eklenmedi. Dosyalar Docker imajında (`/app/apps/api/prisma/data/boundaries`) aynı sha256 ile mevcut.
- **Commit'e mutlaka girmeli:** `apps/api/prisma/data/boundaries/geoBoundaries-TUR.metadata.json` henüz izlenmiyor. Kurulum betiği ve içe aktarıcı bu dosyayı okuduğu için eksik olursa temiz klonda `db:setup-geo` çalışmaz.
- `yuva-e2e-storage/` gibi test çıktılarını commit etmeyin.
- `.env` commit edilmemeli; yalnız `.env.example` (boş placeholder).

## 35. Açık riskler

1. Hazards konum sızıntısı (Elif): production engeli.
2. Geoapify saklama lisansı: saklama ve önbellek kapalı kalmalı.
3. Daha önce açığa çıkmış olabilecek anahtarlar yenilenmeli.
4. 26 adacıkta konum onayı yapılamıyor (kapalı başarısızlık).
5. **Teknik borç:** `apps/api` içinde `tsc --noEmit` testler dahil 85 hata veriyor (admin-audit 53, admin-properties 29, public-agents 2, properties 1). Hepsi önceden var olan ve FAZ 5'te dokunulmayan E2E dosyalarında; `nest build` ve jest çalışmasını etkilemiyor. Bu görevde düzeltilmedi.
6. Klavyeyle küme açılınca odak `body`ye düşüyor (§39).

## 36. Kapsam dışı bırakılanlar

Yeni özellik, UI yeniden tasarımı, kümeleme kütüphanesi, alternatif sağlayıcı araştırması, production dağıtımı, Paket 5.

## 37. Çalıştırılan komutlar (özet)

- `npx jest` (API birim)
- E2E: `npm run test:e2e -- --runInBand`, `emlak_test` üzerinde, `GEOAPIFY_API_KEY` boş
- `npx nest build`, `npx eslint`, web `tsc` / `eslint` / `vite build`
- `prisma validate` ve `prisma migrate status`; temiz veritabanında `prisma migrate deploy`
- `node prisma/setup-geo-data.mjs [--check]`
- `docker compose build api web` ve `docker compose up -d api web`

Kullanılmayanlar: `migrate reset`, `migrate dev`, `db push`, `DROP SCHEMA`, volume silme, `git reset` / `git clean` / `git commit` / `git push`.

## 38. Kabul durumu

| Bölüm | Durum |
| ----- | ----- |
| A — Güvenlik sertleştirme | PASS |
| B — Geoapify | PASS; saklama lisansı BLOCKED |
| C — Önbellek | PASS |
| D — Rol regresyonları | PASS (emlakçı ve admin yalnız E2E) |
| E — Harita araması | PASS |
| F — Tarayıcı | PASS; 3 eksik test tamamlandı, 1 erişilebilirlik hatası düzeltildi |
| G — Performans | PASS |
| H — Veri ve kurulum | PASS |
| I — Elif'in modülleri | Hazards sızıntısı AÇIK (dış engel) |
| J — Doküman ve son testler | PASS |

## 39. Commit öncesi son tarayıcı kontrolleri (2026-12-11, FIXTURE, `emlak_p4_clean`)

Veri yazan bütün adımlar izole veritabanında yapıldı. Dev demo verisine dokunulmadı. Kümeleme için p4-agent2 hesabıyla API üzerinden 6 ilan oluşturuldu: 2'si aynı koordinatta, 3'ü 60 m içinde, 1'i 1,2 km uzakta. Firmanın onaylı proje taslağı yayına alındı.

| Kontrol | Sonuç |
| ------- | ----- |
| Emlakçı ilan editörü → adresten konum → onay | PASS ("Konum doğrulandı ve kaydedildi") |
| Admin ilan detayı: konum durumu, kaynak, koordinat | PASS ("Konum doğrulandı · Sahibi haritada işaretledi · 37.950000, 32.500000") |
| Admin proje detayı: onaylı ve onaysız proje | PASS (koordinat / "Konum henüz belirlenmedi · Belirtilmemiş") |
| Public ilan haritası | PASS: 6 ilan; pasif test ilanı hariç |
| Public proje haritası | PASS: "4,5 Mn TL’den" işaretçisi; Space ile önizleme; odak kapatma düğmesinde; detay bağlantısı doğru |
| Liste ↔ Harita geçişi | PASS: 6 kart ↔ 6'lık küme; `view=map` ekleniyor/kalkıyor. Listeye geçince `bbox` URL'den düşüyor (liste il/ilçe filtresini kullanır). |
| Fiyat değişikliği → işaretçi | PASS: 5,25 Mn TL → 4,75 Mn TL; aynı SPA oturumunda, sayfa yenilemeden |
| Kümeleme (klavye) | PASS: "6 kayıt" → Enter → "5 kayıt" + tekil → Enter → tekil işaretçiler |
| Aynı koordinat | PASS: etiket "Aynı konumda 2 kayıt: …"; önizlemede "Bu konumda 2 kayıt · 1/2", Önceki/Sonraki düğmeleri Tab ile erişilebilir, Enter ile 2/2; Escape odağı işaretçiye döndürdü |
| Klavyeyle harita | PASS: Enter, Space, Tab, Escape, ok tuşları |

**Bulgu (düzeltilmedi, yeni geliştirme yapılmadı):** Küme klavyeyle açılınca harita yakınlaşıyor ve küme işaretçisi yeniden çizildiği için odak `body`ye düşüyor. Klavye kullanıcısı haritaya tekrar Tab ile girmek zorunda kalıyor. Erişilebilirlik iyileştirmesi olarak sonraya bırakıldı.

---

## §49 Son durum

```
FAZ 5 = COMPLETE WITH EXTERNAL BLOCKERS
GELİŞTİRME / DEMO HAZIRLIĞI = HAZIR
PRODUCTION HAZIRLIĞI = HAZIR DEĞİL (hazards sızıntısı, saklama lisansı)
SINIR KONTROLÜ = FAIL CLOSED (503, test istisnası yok)
HAZIR OLMA UCU = /api/v1/health/ready
COĞRAFİ KURULUM = npm run db:setup-geo (idempotent, sha256, atomik)
STRICT MOD = AÇIK
GEOCODING_RESULT_STORAGE = KAPALI (lisans teyidi bekliyor — BLOCKED)
GEOCODING CACHE = KAPALI
TESTLER = birim 231/231, E2E 190/190
DEMO VERİSİ = DEĞİŞMEDİ (24 MANUAL_PIN), admin@mail.com KORUNDU
HAZARDS KONUM SIZINTISI = AÇIK (Elif kapsamı, dokunulmadı)
GEÇİCİ DB = emlak_p4_clean SİLİNDİ (kullanıcı onayıyla); emlak ve emlak_test korundu
COMMIT / PUSH = NOT DONE
NEXT DEVELOPMENT STARTED = NO
```
