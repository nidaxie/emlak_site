# İzole API test ortamı

Geliştirme veritabanının adı `emlak`dir. E2E ve faz doğrulaması bu veritabanına yazmaz.

## Ayrım

- Test veritabanı adı tam olarak `emlak_test` olmalıdır. Aynı PostgreSQL sunucusunda `CREATE DATABASE` ile oluşturulur. Ayrı bir volume silinmez ve geliştirme veritabanına `DROP`, `TRUNCATE` veya `prisma migrate reset` uygulanmaz.
- `apps/api/test/e2e-guard.ts`, `npm run test:e2e -w api` başlamadan önce çalışır. `DATABASE_URL` içindeki veritabanı adı `emlak_test` değilse süreç hata verir. Değişken boşsa da hata verir; `.env` içindeki geliştirme bağlantısına düşülmez.
- `STORAGE_LOCAL_ROOT` yolu `yuva-e2e-storage` içermeli ve `/app/storage` içermemelidir. Geliştirme storage volume'una test dosyası yazılmaz.
- Bağlantı parolası ve test admin parolası `.env` veya Git'e yazılmaz. Süreç ortam değişkeni olarak verilir.
- Mevcut 14 migration yalnız `prisma migrate deploy` ile test veritabanına uygulanır. Eksik deprem tabloları test sırasında oluşturulmaz. AFAD ve USGS aktarımı başlatılmaz.

## Çalıştırma

API sürecine geliştirme `DATABASE_URL` değerinin veritabanı adı `emlak_test` yapılmış hali verilir. `STORAGE_LOCAL_ROOT` izole dizindir. Test web ve test API, `localhost:3002` geliştirme yığınından farklı portlarda tutulur. Tarayıcı testi test API'sine ve `emlak_test` veritabanına gider.

`current_database()` sonucu `emlak_test` değilse yazma yapılmaz.

## Koruma

Geliştirme yığınındaki kullanıcı, emlakçı, ilan ve dosya sayıları testten önce ve sonra karşılaştırılır. Test kayıtları `emlak_test` içinde kalır. Geliştirme kayıtları silinmez.
