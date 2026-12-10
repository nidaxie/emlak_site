# PAKET 2 — Frontend Adres Sistemi, Haritadan Konum Doğrulama ve Public Harita Entegrasyonu

Durum: **TAMAMLANDI (bazı maddeler açık — bkz. §16)** — Tarih: 2026-12-10 — Dal: `dev/entegrasyon` (HEAD `888b9a5`, commit/push yapılmadı)

> "Bekliyor" olarak işaretlenen maddeler doğrulanmadığı için PASS sayılmamıştır.

## 1. Özet

İlan (bireysel, emlakçı, müteahhit/firma) ve proje editörlerine yapılandırılmış adres formu ile Leaflet tabanlı "haritadan konum doğrulama" adımı eklendi. Sayısal enlem/boylam girişleri kaldırıldı. Public ilan ve proje detaylarında "Konum koordinatları" metni yerine, yalnız **onaylanmış** konumu gösteren tembel yüklenen harita geldi. Admin detaylarında yapısal adres alanları, konum durumu, kaynağı ve koordinat gösteriliyor. Backend'de strict yayın modu varsayılan oldu ve sağlayıcı sonucu saklama varsayılan olarak kapalı.

## 2. Kapsam ve öncelik

Ana prompt (44 bölüm) + ek (15 bölüm). Çakışmada ek öncelikli uygulandı (özellikle §10 lisans: sağlayıcı koordinatlarının kalıcı saklanması kapalı).

## 3. Başlangıç durumu (Paket 1 sonu)

API unit 206/206, API E2E 161/161, Docker sağlıklı. Dev DB: 144 ilan, 1 proje, 29 kullanıcı, 1975 stored_files, 25 migration.

## 4. Backend değişiklikleri

| Dosya | Değişiklik |
|---|---|
| `geocoding/geocoding.config.ts` | `locationPublishMode` yalnız `'legacy'` değerinde legacy, aksi halde **strict**. `resultStorageEnabled` gerçek sağlayıcıda yalnız `GEOCODING_RESULT_STORAGE=enabled` ile açık (varsayılan kapalı). |
| `geocoding/location-state.ts` | `publicCoordinates()` yalnız CONFIRMED kayıtta koordinat döner; `assertPublishedAddressUnchanged()` yayındaki kaydın adresinin konum onayı olmadan değişmesini engeller (`LOCATION_CONFIRMATION_REQUIRED`). |
| `geocoding/geocoding-errors.ts` | `PROVIDER_RESULT_STORAGE_DISABLED` (409). |
| `geocoding/location.service.ts` | Yanıtta `candidateStorage`; saklama kapalıyken `candidateId: null`; sınır verisi yoksa 503; `inSite` desteği. |
| `properties.service.ts`, `projects.service.ts` | Yayındaki kayıtta adres değişikliği kontrolü. |
| `providers/fixture.provider.ts` | Yalnız test ortamı için senaryolar (sokak öneki): `hata`→SERVER, `zaman`→TIMEOUT, `yok`→boş, `başka/baska`→il uyuşmazlığı, `yaklaşık/yaklasik`→sokak seviyesi, `belirsiz`→iki uzak aday, diğerleri→tek bina. Autocomplete: `ornek…` → 2 öneri. |

Migration eklenmedi. Elif'in modüllerine dokunulmadı.

## 5. Yeni frontend bileşenleri (`apps/web/src/components/location/`)

- `address-model.ts` — form modeli, adres türü kuralları, payload, Türkçe doğrulama mesajları, durum metinleri.
- `address-fields.tsx` — zincirli il/ilçe/mahalle(köy) seçimleri (üst değişince alt alanlar ve posta kodu temizlenir), adres türüne göre dinamik alanlar, site/blok kuralları, posta kodu önerisi.
- `address-autocomplete.tsx` — backend üzerinden öneri; 350 ms debounce, en az 3 karakter, eski istek iptali, klavye ile seçim, katalog kimliklerini değiştirmez.
- `location-confirm-panel.tsx` — "Adresten konumu bul", aday listesi, manuel pin, klavye ile taşıma (ortaya koy + 5 m K/G/B/D), onay, hata/uyarı metinleri, zorunlu uyarılar, eski yanıt koruması.
- `leaflet-maps.tsx` — tembel yüklenen Leaflet parçası (onay haritası + görüntüleme haritası, `ResizeObserver` ile gizli adımda ölçü düzeltmesi).
- `location-view-section.tsx` — public harita, "Haritada aç" / "Yol tarifi al", karo hatası durumu.
- `property-location-step.tsx` — editörler için ortak hook (`usePropertyLocation`); taslak oluşturma, proje adresini kullanma, `syncDraft`.
- `map-config.ts` — Geoapify raster karo, atıf, Türkiye görünümü.
- `admin-location-facts.ts` — admin satırları.
- `services/geocoding.ts` — `search`, `reverse`, `autocomplete`, `confirm` (PUT `…/:id/location`).

## 6. Editör entegrasyonu

- **PropertyEditor (App.tsx)** — Adım 2 "Konum Bilgileri" yeni bileşenle değiştirildi; önizlemede standart adres, konum durumu ve eksikler gösteriliyor; kaydedilmemiş değişiklik koruması adres değişikliğini de kapsıyor.
- **ProjectEditor** — Enlem/Boylam alanları kaldırıldı, aynı bileşen kullanılıyor; eksikler listesine konum onayı eklendi.
- **Taslak senkronu** — Arama veya onaydan önce taslak, ekrandaki form (tip, proje) ile güncelleniyor. Bu, tip değişince oluşan "adres türü uygun değil" hatasını giderdi.

## 7. Public ve admin

- İlan detayı (`/ilan/:id`) ve proje detayı (`/konut-projesi/:id`) — `LocationViewSection`; onaysız/eski kayıtta "Bu kayıt için doğrulanmış harita konumu bulunmuyor."
- Admin ilan ve proje detayı — adres türü, alanlar, posta kodu, konum durumu, kaynak ve koordinat (onaysızsa "(doğrulanmamış)").

## 8. Strict mod ve lisans (ek §10)

- Strict mod varsayılan: doğrudan lat/lng yazımı reddedilir; yayın için yapısal adres ve onaylı konum gerekir.
- `GEOCODING_RESULT_STORAGE` varsayılan `disabled`: sağlayıcı adayları yalnız yol gösterici; kullanıcı pini kendisi koyar.
- **Gerçek servis için sağlayıcı sonucunun kalıcı saklanması: BLOCKED** (kullanım izni teyit edilmedi).
- Risk notu: manuel pin, Geoapify karoları üzerinde konulduğu için sağlayıcı verisiyle ilişkili sayılabilir; lisans teyidi gerekir.
- Cache kapalı, ML yok.

## 9. Ortam değişkenleri

- `docker-compose.yml`: `LOCATION_PUBLISH_MODE:-strict`, `GEOCODING_RESULT_STORAGE:-disabled`, web build arg `VITE_GEOAPIFY_TILE_KEY`.
- `.env.example`: yalnız boş placeholder.
- `VITE_MAP_TILE_URL_TEMPLATE`: yalnız test/geliştirme override'ı.
- Backend geocoding anahtarı frontend'e girmiyor; frontend doğrudan Geoapify geocoding çağrısı yapmıyor.

## 10. Otomatik testler

| Kontrol | Sonuç |
|---|---|
| API unit | **208/208 PASS** |
| API E2E (15 suite) | **165/165 PASS** (fixture'lar strict ürün kurallarına göre güncellendi; gevşetme yok) |
| Konum E2E | 39/39 PASS |
| Web typecheck | PASS |
| Web eslint `src` | PASS |
| Web build / API build | PASS |
| API full lint | 1 hata — `hazards.service.ts:103` (Elif'in modülü, önceden var, dokunulmadı) |

## 11. E2E fixture güncellemeleri

Ortak yardımcı `apps/api/test/strict-location.ts` (`TEST_STRUCTURED_ADDRESS`, `TEST_PARCEL_ADDRESS`, `confirmTestLocation`). Suite'ler yayından önce gerçek PUT location çağırıyor. Legacy sözleşme testi tek testte, try/finally içinde `LOCATION_PUBLISH_MODE=legacy` ile korunuyor.

## 12. Tarayıcı kabul testleri (izole: API 3101 / `emlak_test`, Vite 3103, karo fixture 3104)

| # | Akış | Sonuç |
|---|---|---|
| 1 | Zincirli il/ilçe/mahalle, köy etiketi, posta kodu önerisi | PASS |
| 2 | Autocomplete (debounce, klavye seçimi, katalog sabit) | PASS |
| 3 | MATCHED → aday → onay | PASS |
| 4 | AMBIGUOUS: otomatik seçim yok, aday seçimi + 5 m kaydırma + onay | PASS |
| 5 | APPROXIMATE / NOT_FOUND / MISMATCH: onay pasif, Türkçe mesaj | PASS |
| 6 | Servis hatası / zaman aşımı mesajları | PASS |
| 7 | Adres değişince "yeniden doğrulanmalı", geri alınca "doğrulandı" | PASS |
| 8 | Yayındaki ilanda adres değişikliği: direkt kayıt engelli, harita onayıyla atomik güncelleme | PASS |
| 9 | Haritaya tıklayarak manuel pin + onay | PASS |
| 10 | Saklama kapalı: adaylar yalnız ipucu, pin kullanıcıda, kaynak `MANUAL_PIN` | PASS |
| 11 | Arsa: yalnız ada/parsel; eksik adada arama engeli | PASS |
| 12 | Numarasız adres: ≥10 karakter tarif kuralı | PASS |
| 13 | Çok bloklu proje: blok zorunlu | PASS |
| 14 | Projeye bağlı ilan: adres önerisi, bağımsız onay, `projectId` bağlı | PASS |
| 15 | Taslak konumsuz kaydedilir; adres değişince onay düşer; kaydedilmemiş değişiklik diyaloğu | PASS |
| 16 | Onaysız konumda "Yayınla" sunulmuyor; onay + fotoğrafla yayın (ACTIVE) | PASS |
| 17 | Public harita, "Haritada aç" / "Yol tarifi al", uyarı metni; "Konum koordinatları" yok; onaysız kayıtta harita yok | PASS |
| 18 | Proje editörü: Enlem/Boylam yok, tek taslak, onay korunuyor | PASS |
| — | Admin ilan ve proje detay satırları | PASS |
| — | Karo hatası kaplaması (editör + public), karo ve geocoding birlikte çökünce manuel pin önerilmiyor | PASS |
| — | Karo anahtarı yokken "Harita şu anda kullanılamıyor" | PASS |
| — | Erişilebilirlik: tüm kontrollerin adı var, combobox ARIA, `role=status/alert`, harita `aria-label`, klavye grubu `role=group` | PASS |

Notlar:
- Vite geliştirme ortamı Leaflet'i ilk açılışta optimize edip sayfayı bir kez yeniledi. Bu yalnız dev ortamına özgü; production build'de yok.
- Doğrulanmamış iddia sayılmaması için: proje **yayınlama** ve public proje haritası, onaylı bir projeyle uçtan uca denenmedi (yalnız onaysız proje sayfası denendi). Durum: **bekliyor**.

## 13. Responsive

Ölçülen genişlikler: 320, 390, 768, 1024, 1440, 1920.

| Sayfa | Sonuç |
|---|---|
| Editör konum adımı | Tüm genişliklerde yatay taşma yok; harita 253–845 px genişlik, karolar yüklü. |
| Public ilan detayı | 390 ve üstünde taşma yok. |

320 px'te public ilan detayında 22 px yatay taşma var. Konum bölümü gizlendiğinde de taşma sürüyor; kaynağı galeri ve özellikler bölümü. Önceden var olan bir sorun, bu pakette düzeltilmedi.

## 14. Bundle

| Parça | Önce | Sonra |
|---|---|---|
| Ana JS | 1,489.70 kB (gzip 361.17) | 1,545.93 kB (gzip 375.07) |
| Leaflet (tembel parça) | — | 158.71 kB JS (gzip 46.24) + 15.61 kB CSS |
| admin-charts | 455.24 kB | değişmedi |

## 15. Bu turda bulunan ve düzeltilen hatalar

- Gizli wizard adımında Leaflet 0×0 ölçülüp karo yüklemiyordu. Çözüm: `ResizeObserver` + `invalidateSize`.
- İlan tipi değişince sunucudaki taslak eski tipte kalıyor ve arama "adres türü uygun değil" hatası veriyordu. Çözüm: arama ve onaydan önce `syncDraft`.

## 16. Docker doğrulaması ve açık maddeler

Doğrulananlar (PASS):
- `docker compose build api web` başarılı; api/web/postgres healthy.
- Container içinde `LOCATION_PUBLISH_MODE=strict`, `GEOCODING_RESULT_STORAGE=disabled`.
- Site (3002) 200; yayındaki bundle yeni konum adımını içeriyor; onaysız ilanların public yanıtında koordinat yok.
- Dev DB sayımları değişmedi: 144 ilan, 1 proje, 29 kullanıcı, 1975 stored_files, 25 migration.
- `prisma validate` geçerli; `migrate status` güncel (25 migration, yeni migration yok).

Not: Strict mod nedeniyle mevcut 144 dummy ilan, sahipleri konumu haritada onaylayana kadar public haritada görünmez (beklenen ürün kuralı).

Açık maddeler (PASS değil):
- Gerçek Geoapify smoke testi — yapılmadı.
- `docs/api-endpoints.md`, `docs/frontend-integration.md`, `docs/frontend-types.ts` — güncellenmedi.
- Onaylı proje yayınlanıp public proje haritası uçtan uca denenmedi.
- Son UI düzeltmeleri (`syncDraft`, `role=group`) yalnız web tarafında. API kodu 165/165 E2E koşumundan sonra değişmediği için E2E tekrarlanmadı.

## 17. Diğer

- Paket 1 raporundaki "FAZ 5.2B NOT STARTED" satırı güncellendi.
- Test kullanıcıları ve kayıtları yalnız `emlak_test` veritabanında.
- Dev DB'ye yazım yapılmadı.
- Anahtar ve şifreler rapora yazılmadı.

## 18. Son durum

```
PAKET 2 DURUMU           : TAMAMLANDI (açık maddeler §16)
Frontend adres + harita  : TAMAM (tarayıcı kabulü PASS)
Public / Admin           : TAMAM (proje yayın uçtan uca: bekliyor)
Unit / E2E               : 208/208, 165/165 PASS
Docker strict doğrulama  : PASS
Gerçek Geoapify smoke    : YAPILMADI
Kalıcı sağlayıcı saklama : BLOCKED (lisans teyidi yok)
Dokümanlar (docs/)       : GÜNCELLENMEDİ
Commit / Push            : YAPILMADI
```
