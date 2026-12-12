# FAZ 5 — Commit Öncesi Son Kontrol

Tarih: 2026-12-11 · Dal: `dev/entegrasyon` · HEAD `f30d167` · Commit/push yapılmadı. Yeni geliştirme, Paket 5 veya benzersiz ilan kontrolü başlatılmadı.

## 1. Geçici DB temizliği

`emlak_p4_clean`, kullanıcının açık onayıyla ve yalnız bu veritabanına `DROP DATABASE` ile silindi.

Silmeden önce doğrulananlar:

- Veritabanının adı birebir `emlak_p4_clean`.
- Açık oturum sayısı 0.
- Docker API `emlak` veritabanını kullanıyor.
- 3104, 3106 ve 3107 portlarındaki test servisleri kapatıldı.
- Test sonuçları Paket 4 raporunun §26 ve §39 bölümlerine yazıldı.

Silme öncesi ve sonrası sayımlar arasındaki tek fark, veritabanı listesinden `emlak_p4_clean`'in çıkması.

| Korunan | Değer |
| ------- | ----- |
| Veritabanları | `emlak`, `emlak_test` (+ `postgres`) |
| Dev kullanıcı / ilan / proje | 19 / 18 / 6 |
| Migration | 26 (ikisinde de) |
| Katalog | 82 il satırı (81 katalog), 974 ilçe satırı (973 katalog), 31 923 mahalle |
| Etkin sınır (dev) | ADM0 1, ADM1 81, ADM2 999 (973 eşleşmiş + 26 adacık) |
| Elif tabloları | değişmedi |
| Docker volume'leri | değişmedi |
| `docker-data/backups` | 7 dosya, değişmedi |
| admin@mail.com | id, rol (ADMIN), aktif bayrağı, parola hash'i aynı |

## 2. Son tarayıcı testleri (izole DB, fixture sağlayıcı)

| Kontrol | Sonuç |
| ------- | ----- |
| Emlakçı ilan editörü ve konum onayı | PASS |
| Admin ilan konum detayı | PASS |
| Admin proje konum detayı (onaylı ve onaysız) | PASS |
| Public ilan haritası | PASS |
| Public konut projesi haritası | PASS |
| Liste ↔ Harita geçişi | PASS |
| Fiyat değişikliği → işaretçi güncellemesi | PASS (5,25 → 4,75 Mn TL, sayfa yenilemeden) |
| Kümeleme | PASS |
| Aynı koordinattaki kayıtlar (etiket, 1/2 ↔ 2/2, Önceki/Sonraki, Escape) | PASS |
| Klavyeyle harita | PASS |

**Bulgu (düzeltilmedi):** Küme klavyeyle açılınca harita yakınlaşıyor ve odak sayfa gövdesine (`body`) düşüyor. Ayrıntılar Paket 4 raporu §39'da.

Çalıştırılamayan kontrol yok.

## 3. Development veri bütünlüğü

| Kontrol | Sonuç |
| ------- | ----- |
| Docker konteynerleri (postgres, api, web) | healthy |
| `/api/v1/health/ready` | `ok` (`database`, `postgis` ve `locationBoundaries` up) |
| Migration | 26 uygulanmış, şema güncel |
| Etkin sınırlar | 81 il ve 973 ilçe |
| Demo koordinatları | 24/24 `CONFIRMED`, fingerprint güncel; hepsi kendi il ve ilçe poligonunun içinde (50 m tolerans); kaynak `MANUAL_PIN` |
| API ortamı | `LOCATION_PUBLISH_MODE=strict`, `GEOCODING_RESULT_STORAGE=disabled`, `GEOCODING_CACHE_ENABLED=false` |
| Elif'in modülleri | `hazards` ve `neighborhood-intelligence` klasörlerinde commit edilmemiş değişiklik yok |

## 4. Git kapsamı

Git geçmişine göre `f30d167` ("map entegrsayon adım 1.", 116 dosya, `origin/dev/entegrasyon` ve `origin/main` üzerinde) şunları içeriyor:

- FAZ 5.1, FAZ 5.2A, Paket 1 ve Paket 2.
- Üç geoBoundaries GeoJSON dosyası.

Paket 4 raporundaki "Paket 1–4 commit edilmedi" ifadesi yanlıştı ve düzeltildi.

Henüz commit edilmemiş olanlar: Paket 3, Paket 4 ve demo veri seti çalışması. Toplam 33 değişmiş ve 29 izlenmeyen dosya; staged değişiklik yok (`git diff --cached` boş).

GeoJSON kontrolü:

- ADM0/1/2 (6,0 / 14,1 / 14,0 MB) depoda, çalışma kopyasında değişmemiş.
- sha256 değerleri metadata ile birebir aynı.
- Lisanslar (ADM0/1 CC BY-SA 2.0, ADM2 ODbL 1.0) ve kaynakları metadata dosyasında ve `docs/FAZ-5-HARITA-KURULUM.md` §5 ve §15'te belgeli. Ayrı bir LICENSE dosyası yok.
- Docker imajında `/app/apps/api/prisma/data/boundaries` altında aynı sha256 değerleriyle bulunuyorlar. `.dockerignore` bu dosyaları dışlamıyor.
- Kurulum betiği dosyalara `prisma/data/boundaries` yoluyla erişiyor. Temiz kurulumda doğrulandı (Paket 4 §26).
- Git LFS kullanılmıyor ve eklenmedi.

Git geçmişinin hiçbir commit'inde gerçek Geoapify anahtarı yok.

## 5. Commit'e dahil edilecek dosyalar

**Paket 3 + Paket 4 kodu (değişmiş):**

- `apps/api`: `docker-entrypoint.mjs`, `package.json`, `prisma/schema.prisma`.
- `apps/api/src`: `health/*`, `modules/geocoding/{geocoding-errors,location.service,turkey-boundary.service}.ts`, `modules/locations/*`, `modules/projects/{projects.controller,projects.service,dto/list-projects-query.dto}.ts`, `modules/properties/{properties.controller,properties.service,dto/list-properties-query.dto}.ts`.
- `apps/api/test`: `catalog-fixture.ts`, `health.e2e-spec.ts`, `location-confirmation.e2e-spec.ts`, `strict-location.ts`, `structured-address.e2e-spec.ts`.
- `apps/web/src`: `App.tsx`, `components/location/location-confirm-panel.tsx`, `components/public/public-projects-page.tsx`, `hooks/use-api.ts`, `index.css`, `types/api.ts`.
- Kök: `docker-compose.yml`, `package.json`, `docs/api-endpoints.md`, `docs/frontend-integration.md`, `docs/frontend-types.ts`.

**Paket 3 + Paket 4 (yeni):**

- **`apps/api/prisma/data/boundaries/geoBoundaries-TUR.metadata.json` (zorunlu: yoksa temiz klonda kurulum çalışmaz)**
- `apps/api/prisma/import-admin-boundaries.mjs`
- `apps/api/prisma/setup-geo-data.mjs`
- `apps/api/prisma/migrations/20261212120000_admin_boundaries/migration.sql`
- `apps/api/src/modules/geocoding/map-search.ts`, `map-search.spec.ts`
- `apps/api/test/map-search.e2e-spec.ts`
- `apps/web/src/components/location/map-search-canvas.tsx`
- `apps/web/src/components/public/map-results.tsx`, `view-toggle.tsx`
- `apps/web/src/services/map-search.ts`
- `docs/FAZ-5-HARITA-KURULUM.md`, `docs/FAZ-5-HARITA-SISTEMI-FINAL.md`
- `PAKET-3-…-raporu.md`, `PAKET-4-…-raporu.md`, bu dosya

**Karar sizde (FAZ 5 dışı, demo veri seti):**

- `apps/api/scripts/demo-data/**` (13 dosya): Parola içermiyor; ortak demo şifresi çalışma anında üretilip ignore edilen `apps/api/tmp/` altına yazılıyor.
- `YUVA-DEMO-VERI-SETI-RAPORU.md`: Parola içermiyor.

İkisi ayrı bir commit olarak daha anlaşılır olur.

## 6. Commit dışında tutulacak dosyalar

Hepsi zaten `.gitignore` kapsamında; ek işlem gerekmiyor.

| Dosya / klasör | Neden |
| -------------- | ----- |
| `.env` | Gerçek anahtarlar ve DB parolası |
| `apps/api/tmp/` (`.demo-password`, `DEMO-GIRIS-BILGILERI.md`, `seed-run*.log`) | Demo şifresi ve loglar. Şifre depoda yalnız bu iki ignore edilen dosyada geçiyor. |
| `docker-data/` (`backups/*.dump`, 7 dosya) | Veritabanı yedekleri |
| `yuva-e2e-storage/`, `storage/`, `apps/api/storage/` | Test ve yükleme çıktıları |
| `apps/api/dist/`, `apps/web/dist/`, `apps/api/src/generated/` | Build çıktıları |
| `research/faz-5.1/results/*` | Canlı Geoapify çalıştırma çıktıları ve log |
| `.cursor/settings.json` | Editör ayarı |

Geçici test betikleri yalnız oturumun scratchpad klasöründe, depo dışında. `apps/api/test/` altında geçici prob dosyası kalmadı.

Bilgi: `apps/api/src/modules/hazards/*.bak` (5 dosya) Elif'in commit'iyle (`d6425e0`) zaten izleniyor. Dokunulmadı.

Gözlem: `f30d167` içinde Elif'in dosyalarında (`hazards/*`, `neighborhood-intelligence/*`, 7 dosya) biçimlendirme ve küçük kod değişiklikleri var. Bunlar push edilmiş durumda ve bu görevde değiştirilmedi.

## 7. Açık dış bağımlılıklar

1. **Geoapify sonuç saklama lisansı:** Yazılı teyit yok. Saklama ve önbellek kapalı kalıyor.
2. **Hazards konum sızıntısı (Elif'in modülü):** `GET /hazards/properties/:propertyId` taslak, silinmiş ve engelli ilanların koordinatını anonim istekle döndürüyor. Production engeli.
3. **Anahtar rotasyonu:** Daha önce açığa çıkmış olabilecek Geoapify anahtarları panelden yenilenmeli. Karo anahtarına referrer kısıtı verilmeli.
4. **Teknik borç:** `apps/api` içinde `tsc --noEmit` testler dahil 85 hata veriyor (admin-audit 53, admin-properties 29, public-agents 2, properties 1). Hepsi önceden var olan E2E dosyalarında; build ve testleri etkilemiyor. Düzeltilmedi.

## 8. FAZ 5 son durum

```
FAZ 5 = COMPLETE WITH EXTERNAL BLOCKERS
GELİŞTİRME / DEMO = HAZIR
PRODUCTION = HAZIR DEĞİL (hazards sızıntısı, saklama lisansı)
GEÇİCİ DB emlak_p4_clean = SİLİNDİ (onaylı)
DEV VERİSİ = DEĞİŞMEDİ, admin@mail.com KORUNDU
GEOJSON = DEPODA (f30d167), metadata.json COMMIT'E EKLENMELİ, LFS YOK
COMMIT / PUSH = NOT DONE
NEXT DEVELOPMENT STARTED = NO
```
