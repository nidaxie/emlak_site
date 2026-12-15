# FAZ 5 — Harita Sistemi Kapanış Özeti

Tarih: 2026-12-11. Dal: `dev/entegrasyon`. FAZ 5, Paket 1–4 ile kapatıldı. FAZ 5.1, 5.2A, Paket 1 ve Paket 2 `f30d167` ile commit/push edildi; Paket 3 ve Paket 4 henüz commit edilmedi.

## Durum

**COMPLETE WITH EXTERNAL BLOCKERS**

| Hazırlık | Durum |
| -------- | ----- |
| Geliştirme / demo | Hazır |
| Production | Hazır değil (aşağıdaki iki dış engel) |

## Teslim edilenler

| Paket | İçerik |
| ----- | ------ |
| FAZ 5.2A | Yapılandırılmış adres, katalog (81 il, 973 ilçe, ~32 bin mahalle), numarasız adres, site/blok, posta kodu önerisi |
| Paket 1 | Backend geocoding (Geoapify, kota koruması, fixture sağlayıcı), HMAC aday belirteçleri, konum onayı, strict yayın modu, public koordinat filtresi |
| Paket 2 | Bütün editörlerde konum onay paneli (kullanıcı, emlakçı, müteahhit, inşaat firması, proje), elle pin, klavyeyle pin taşıma, adres değişince yeniden onay |
| Paket 3 | Public harita araması (kutu/yarıçap, kümeleme, önizleme, URL durumu), geoBoundaries ADM0/1/2 ile il/ilçe sınır doğrulaması |
| Paket 4 | Kapalı başarısızlık, `/health/ready`, 5000 sınırından önce filtreleme, harita önbellek geçersizleştirme, klavye düzeltmeleri, tek komutla coğrafi kurulum, yetki ve sızıntı regresyon testleri, performans ölçümü |

## Kalite kapıları (Paket 4 son çalıştırma)

| Kontrol | Sonuç |
| ------- | ----- |
| API birim testleri | 231 / 231 |
| API E2E (`emlak_test`, gerçek anahtar yok) | 190 / 190 |
| API derleme | PASS |
| API lint | 1 hata: `hazards.service.ts:103` (Elif'in modülü, dokunulmadı) |
| Web typecheck / lint / build | PASS |
| Ana bundle | 1.553,02 kB (gzip 377,35); Paket 3 ile aynı |
| Prisma | validate PASS; 26 migration, şema güncel |
| Temiz kurulum | 26 migration + coğrafi kurulum 23,9 sn; tekrar 0,9 sn |

## Dış engeller

1. **Geoapify sonuç saklama lisansı:** Yazılı izin yok. `GEOCODING_RESULT_STORAGE=disabled` ve önbellek kapalı kalmalı. Kod hazır; yalnız iş/lisans kararı bekleniyor.
2. **Hazards konum sızıntısı (Elif'in modülü):** `GET /hazards/properties/:propertyId` kimlik ve görünürlük kontrolü olmadan taslak, silinmiş, engelli ve pasif hesaplı ilanların kesin koordinatını döndürüyor. Paket 4'te izole veritabanında yeniden doğrulandı. Production öncesi modül sahibi tarafından kapatılmalı.

## Bilinen sınırlamalar

- geoBoundaries ADM2'de ilçesi eşlenmemiş 26 adacıkta konum onayı kapalı başarısız olur.
- Mahalle poligonu yoktur; mahalle düzeyinde nokta kontrolü yapılmaz.
- Leaflet yakınlaştırma düğmelerinin başlıkları İngilizcedir ("Zoom in" / "Zoom out").
- Gerçek otomatik tamamlamada aynı metinli tekrar öneriler görülebilir (sağlayıcı yanıtı).
- Daha önce paylaşılmış olabilecek Geoapify anahtarları yenilenmelidir.
- Klavyeyle küme açılınca odak sayfa gövdesine düşer.
- Teknik borç: API test dosyalarında önceden var olan 85 TypeScript hatası (`tsc --noEmit`).

## Belgeler

- Kurulum ve işletim: `docs/FAZ-5-HARITA-KURULUM.md`
- API: `docs/api-endpoints.md` (FAZ 5.2A, Paket 1, Paket 3, Paket 4 bölümleri)
- Ön yüz: `docs/frontend-integration.md` §14–17, `docs/frontend-types.ts`
- Paket raporları: `PAKET-3-harita-arama-ve-konumsal-filtreleme-raporu.md`, `PAKET-4-harita-finalizasyon-ve-faz-5-kapanis-raporu.md`
