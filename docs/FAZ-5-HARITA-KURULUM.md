# FAZ 5 Harita Sistemi — Kurulum ve İşletim Rehberi

Son güncelleme: 2026-12-11 (Paket 4). Bu belge YUVA'nın konum, harita ve sınır doğrulama altyapısını sıfırdan kurmak, doğrulamak ve işletmek içindir.

## 1. Kapsam

- Yapılandırılmış adres: il, ilçe, mahalle, cadde/sokak, kapı numarası, numarasız adres, site/blok, posta kodu.
- Konum onayı: sağlayıcı adayı veya elle pin. Strict modda yalnız onaylı konum yayınlanır.
- Türkiye, il ve ilçe sınır doğrulaması PostGIS ile yapılır (geoBoundaries ADM0/1/2, yedek olarak Natural Earth).
- Public harita araması: kutu, yarıçap, kümeleme, önizleme kartı, liste/harita görünümü.

## 2. Gereksinimler

- PostgreSQL 16 + PostGIS 3 (Docker imajı `postgis/postgis`), port 5433.
- Node.js 22+ ve kökte `npm install`.
- İsteğe bağlı: Geoapify hesabı. Backend geocoding anahtarı ve ayrı bir tarayıcı karo anahtarı gerekir.

## 3. Ortam değişkenleri

| Değişken | Nerede | Varsayılan | Açıklama |
| -------- | ------ | ---------- | -------- |
| `GEOAPIFY_API_KEY` | API | boş | Backend geocoding anahtarı. Yalnız sunucuda tutulur; tarayıcıya ve bundle'a girmez. Boşsa adres araması `GEOCODING_UNAVAILABLE` döner, elle pin çalışır. |
| `VITE_GEOAPIFY_TILE_KEY` | Web (derleme) | boş | Karo anahtarı. Tarayıcıda görünür; Geoapify panelinden alan adı (HTTP referrer) kısıtlaması verin. |
| `LOCATION_PUBLISH_MODE` | API | `strict` | `strict`: onaysız konumla yayın yok. Kapatmayın. |
| `GEOCODING_RESULT_STORAGE` | API | `disabled` | Sağlayıcı sonucunun (sağlayıcı adı, güven, eşleşme düzeyi) kalıcı saklanması. Lisans izni yazılı olarak teyit edilmeden `disabled` kalmalı. |
| `GEOCODING_CACHE_ENABLED` | API | `false` | Sağlayıcı yanıt önbelleği. Lisans teyidine kadar kapalı. |
| `GEOCODING_BACKEND_DAILY_CREDITS` | API | `1500` | Günlük kota koruması; aşılınca sağlayıcı çağrılmaz. |
| `RUN_GEO_SETUP` | Docker api | `true` | Konteyner açılışında coğrafi veri kurulumu veya kontrolü (bkz. §6). |
| `GEOCODING_PROVIDER=fixture` | Yalnız test | — | Sahte sağlayıcı. Yalnız `NODE_ENV=test` ile kabul edilir. |

`.env.example` yalnız boş placeholder içerir. Gerçek anahtarı `.env` dosyasına yazın; depoya eklemeyin.

## 4. Veritabanı şeması

Migration'lar yalnız ekleme yapar (26 adet; Paket 4 yeni migration eklemedi). Kurulum:

```powershell
npm run db:deploy
```

`prisma migrate dev`, `migrate reset` ve `db push` kullanılmaz.

## 5. Coğrafi veri kaynakları

| Veri | Dosya | Lisans |
| ---- | ----- | ------ |
| İl / ilçe / mahalle kataloğu | `apps/api/prisma/data/turkey/*.json` | Proje kataloğu |
| Türkiye kıyı/bölge (yedek ADM0) | `data/boundaries/natural-earth-10m-tr-region.geojson` | Natural Earth, kamu malı |
| ADM0 / ADM1 | `data/boundaries/geoBoundaries-TUR-ADM0/1.geojson` | CC BY-SA 2.0 (OSM kaynaklı) |
| ADM2 (ilçe) | `data/boundaries/geoBoundaries-TUR-ADM2.geojson` | ODbL 1.0 |
| Meta veri ve sha256 | `data/boundaries/geoBoundaries-TUR.metadata.json` | — |

Veri seti kimliği: `geoboundaries-gbOpen-TUR-20261102`. Atıf koşulları için §15.

## 6. Tek komutla kurulum

```powershell
npm run db:setup-geo
```

`apps/api/prisma/setup-geo-data.mjs` sırayla şunları çalıştırır. Her adım yalnız kendi hazırlık kontrolü başarısızsa çalışır:

1. `import-turkey-locations.mjs`: il/ilçe/mahalle kataloğu.
2. `sync-location-catalog.mjs --apply`: katalog kaynak kimliklerinin eşlenmesi.
3. `import-location-boundaries.mjs`: Natural Earth Türkiye bölgesi.
4. `import-admin-boundaries.mjs --apply`: geoBoundaries ADM0/1/2. sha256 doğrulanır, tek transaction'da yüklenir ve etkinleştirilir; hata olursa geri alınır.

Ölçüm (temiz veritabanı, Paket 4): ilk kurulum 23,9 sn, tekrar çalıştırma 0,9 sn (hiçbir şey yeniden yüklenmez).

Docker'da `RUN_GEO_SETUP=true` aynı betiği migration'lardan sonra çalıştırır. Veri hazırsa yalnız kontrol yapar ve yeniden başlatmada içe aktarma tekrarlanmaz. Betik başarısız olursa konteyner açılmaz.

## 7. Doğrulama

```powershell
npm run db:check-geo
```

Salt okumadır. Hazırsa `READY`, değilse çıkış kodu 1 ve `npm run db:setup-geo` önerisi verir. Hazırlık ölçütleri:

- `sourceId > 0` olan 81 il ve 973 ilçe.
- Natural Earth TUR satırı.
- Meta veri setine ait etkin ADM0.
- Poligonsuz il veya ilçe yok.
- Başka veri setinden etkin satır yok.

## 8. Hazır olma ucu

`GET /api/v1/health/ready`

- Her şey hazırsa: `{ status: 'ok', checks: { database, postgis, locationBoundaries: 'up' } }`.
- Sınır verisi eksikse HTTP 200 ile `status: 'degraded'` ve `locationBoundaries: 'down'`. Public sayfalar çalışmaya devam eder; yalnız konum onayı kapanır.

`/health` canlılık içindir ve Docker sağlık kontrolü onu kullanır.

## 9. Sınır doğrulama politikası

- Türkiye: ADM0 içinde → geçer. 500 m'den uzak dışarıda veya komşu ülke poligonunda 50 m'den uzaksa → `LOCATION_OUTSIDE_TURKEY`.
- İl ve ilçe ayrı ayrı denetlenir. Sınıra 50 m (idari sınır) veya 500 m (kıyı) yakınlıkta → belirsiz; sağlayıcı sinyali belirleyicidir. Daha uzakta → 422 `LOCATION_PROVINCE_MISMATCH` / `LOCATION_DISTRICT_MISMATCH`.
- Toleranslar Paket 4'te gerçek verideki 14 senaryoyla yeniden doğrulandı ve değiştirilmedi.

## 10. Kapalı başarısızlık (fail closed)

Sınır verisi yüklü değilse veya seçilen il/ilçenin poligonu yoksa konum onayı `503 LOCATION_VALIDATION_UNAVAILABLE` döner. Mesaj: "Konum doğrulama hizmeti şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin."

- Aday yolu ve elle pin yolu aynı kurala uyar.
- Test ortamı için kodda istisna yoktur. E2E testleri sentetik `e2e-fixture` poligonları kullanır.
- Taslak konumsuz kaydedilebilir.

Bilinen sınırlama: geoBoundaries ADM2'de il kimliği olup ilçesi olmayan 26 adacık var. Bu adacıklardaki pinler ilçe kontrolünden geçemez ve kapalı başarısız olur.

## 11. Geoapify kullanımı

- Otomatik tamamlama, adres araması ve ters arama yalnız backend üzerinden yapılır. Tarayıcı `api.geoapify.com` adresine gitmez; yalnız `maps.geoapify.com` karolarını çeker.
- Otomatik testler `GEOAPIFY_API_KEY` boşken çalışır; gerçek kota kullanılmaz.
- Kullanım sayaçları `geocoding_usage_daily` tablosundadır.
- Daha önce paylaşılmış olabilecek anahtarları Geoapify panelinden yenileyin.

## 12. Sonuç saklama ve lisans

`GEOCODING_RESULT_STORAGE=disabled` iken onaylanan konum `MANUAL_PIN` olarak saklanır. Sağlayıcı adı, güven ve eşleşme düzeyi boş kalır, önbelleğe yazılmaz. Kullanıcının konumu onaylaması sağlayıcı lisans izni sayılmaz. Saklamayı açmadan önce Geoapify ile yazılı teyit gerekir.

## 13. Harita araması

- `GET /properties/map` ve `GET /projects/map`: kutu (en fazla 12° × 24°) ve/veya yarıçap (100 m – 50 km). En fazla 500 işaretçi döner, varsayılan 300.
- Liste filtreleri 5000 sınırından önce uygulanır: adaylar mesafe sırasıyla 5001'lik partilerle, en fazla 8 parti taranır.
- Yalnız `CONFIRMED` ve fingerprint'i güncel konumlar döner. Adres notu, sağlayıcı verisi ve kişisel veri dönmez.

## 14. Performans (Paket 4 ölçümü)

Ölçüm 19 977 sentetik ilanla, istek başına sırayla yapıldı:

| Senaryo | Medyan | p95 |
| ------- | ------ | --- |
| Küçük kutu | 15,9 ms | 27,1 ms |
| Yoğun ilçe kutusu (300 işaretçi) | 120,5 ms | 168 ms |
| Türkiye kutusu | 283,7 ms | 342 ms |
| Türkiye + seçici fiyat filtresi | 351,9 ms | 680 ms |
| Yarıçap 10 km + mesafe sırası | 164,5 ms | — |

İlçe kutusu ve yarıçap sorguları GIST indeksini kullanır. Türkiye kutusunda planlayıcı sıralı taramayı seçer, çünkü bütün satırlar eşleşir.

## 15. Atıf ve lisans yükümlülükleri

- Haritada her zaman "© OpenStreetMap katkıda bulunanlar · Geoapify" atfı görünür.
- Arama sonuçları altında "© OpenStreetMap katkıda bulunanlar (ODbL) · Powered by Geoapify" yazar.
- geoBoundaries ADM0/1 (CC BY-SA 2.0) ve ADM2 (ODbL 1.0) sınır verileri yalnız sunucu tarafında doğrulama için kullanılır ve kullanıcıya gösterilmez. Türetilmiş veri dağıtılırsa aynı lisansla paylaşma yükümlülüğü doğar.

## 16. Sorun giderme

| Belirti | Neden | Çözüm |
| ------- | ----- | ----- |
| Onayda 503 "Konum doğrulama hizmeti…" | Sınır verisi yok veya eksik | `npm run db:check-geo`, ardından `npm run db:setup-geo` |
| `/health/ready` → `degraded` | Aynı neden | Aynı çözüm |
| Adres aramasında `GEOCODING_UNAVAILABLE` | Anahtar yok, kota doldu veya sağlayıcı kesintisi | Elle pin kullanın; anahtarı ve kotayı kontrol edin |
| Harita gri kalıyor | `VITE_GEOAPIFY_TILE_KEY` yok veya alan adı kısıtı uymuyor | Karo anahtarını ve referrer ayarını kontrol edin |
| Konteyner açılmıyor | `setup-geo-data.mjs` başarısız | `docker compose logs api`; veri dosyalarının sha256 değerini doğrulayın |

## 17. Güvenlik notları

- Backend anahtarı yalnız API ortamında bulunur. Paket 4'te web bundle'ında olmadığı doğrulandı.
- Konum onayını yalnız kaydın sahibi yapabilir. ADMIN onaylayamaz (403). Aday belirteçleri HMAC ile imzalıdır ve 30 dakika geçerlidir.
- Public uçlar onaysız veya bayat konumun koordinatını döndürmez.
- **Açık güvenlik engeli (FAZ 5 dışı):** `GET /hazards/properties/:propertyId` kimlik veya görünürlük kontrolü olmadan taslak, silinmiş ve engelli ilanların kesin koordinatlarını döndürüyor. Bu modül Elif'e aittir ve dokunulmadı. Production öncesi kapatılmalıdır.
