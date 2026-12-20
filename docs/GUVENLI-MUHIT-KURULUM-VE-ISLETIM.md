# Güvenli Muhit – Kurulum ve İşletim

Harita altyapısı önce kurulmuş olmalıdır: `docs/FAZ-5-HARITA-KURULUM.md`. Bu belgedeki tam sıra boş bir makinede baştan sona denenmedi; adımlar pakette tek tek çalıştırıldı.

## Gereksinimler

- Node.js ≥ 22.18, Docker, PostgreSQL 16 + PostGIS 3.5
- En az 5 GB boş disk
- Git dışında taşınacak veriler: `yuvaveriler/tumveriler.zip` (855 MB) ve `yuvaveriler/raw/` (635 MB). Dosya listesi, kaynak, lisans ve SHA-256: `yuvaveriler/metadata/faz7-paket1-sources.json`, `faz7-paket2-sources.json`
- `.env`: `.env.example` kopyalanıp doldurulur; Git'e eklenmez

## Veri sırası

`apps/api` içinde. `<db>` hedef veritabanının adıdır. Yazan betikler `--apply` olmadan kuru çalışır; önce yedek alın ve kuru çalıştırmayı inceleyin.

1. `npx prisma migrate deploy --config prisma7.config.ts` (`migrate dev`, `reset`, `db push` kullanılmaz)
2. Elif verisi: `prisma/import-elif-datasets.mjs` (ayrıntı `yuvaveriler/README.md`)
3. `node prisma/preprocess-neighborhood-data.mjs --apply --confirm-target=<db>`
4. `node prisma/supplement-neighborhood-services.mjs --apply --confirm-target=<db>`
5. `node prisma/analyze-neighborhood-access.mjs --quick --store-inputs --confirm-target=<db>` (örnek noktaları)
6. `npm run build`, sonra `node scripts/backfill-neighborhood-analyses.cjs` ve `--apply` (204 mahalle + ilan/proje)

Kaynak dosyaları aynıysa beklenen sonuç: 204 mahalle, 96 tam, 108 kısmi. K-Means ayrı ve isteğe bağlıdır (Paket 2 raporu §22); puanı etkilemez.

## Docker

```powershell
docker compose build api web
```
```powershell
docker compose up -d
```

Site `http://localhost:3002`, sağlık `http://localhost:3002/api/v1/health`. Web kodu değişince `web` imajı mutlaka yeniden derlenir.

## İşletim

- Konum değişikliği, yayın ve konum onayı ilgili ilanın analizini kendiliğinden yeniler.
- Hizmet veya sınır verisi değişince mahalle endeksi puansız (bayat) görünür. `/admin/guvenli-muhit` → "Kontrol et" → "Hesaplamayı başlat". İşlem denetim kaydına yazılır.
- Yerleşim verisi değişirse 5. ve 6. adımlar yinelenir.

## Sürümler

Yöntem `yuva-nbh-access-v1`, konum `yuva-loc-access-v1`, kümeleme `yuva-nbh-kmeans-v1`. `dataVersion` verinin içerik özetidir ve makineye göre değişebilir.

## Yayın koruması ve lisans

Üretimde `NEIGHBORHOOD_DATA_PUBLICATION_APPROVED=true` değilse kamu uçları `451` döner. ODbL ve CC BY koşulları netleşmeden açmayın. Atıflar (© OpenStreetMap katkıcıları, Konya Büyükşehir Belediyesi) ekranda kalmalıdır.

## Kapsam ve sınırlar

Yalnız Karatay, Meram, Selçuklu. Mesafe kuş uçuşudur. Demografi ve çevresel risk verisi yoktur. Endeks suç veya bina güvenliği ölçümü değildir.
