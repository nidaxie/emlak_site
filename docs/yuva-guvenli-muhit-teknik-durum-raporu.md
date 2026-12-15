# YUVA – Güvenli Muhit Teknik Durum Raporu

**Tarih:** 15 Aralık 2026
**Git dalı:** `integration/entegrasyon-test`
**Pilot:** Konya – Karatay, Meram ve Selçuklu

## 1. Yönetici Özeti

YUVA Güvenli Muhit modülünde örnek harita işaretlerinden gerçek mahalle sınır geometrilerine geçildi. Backend, PostGIS geometrilerini GeoJSON olarak sunuyor. Frontend bu verileri haritada gösteriyor ve seçilen mahalleyi detay paneline bağlıyor.

Konya pilotunda 204 mahalle bulunuyor. Mevcut veritabanında 149 mahalle sınırı bulunuyor; 55 mahallede sınır geometrisi eksik. Gerçek güvenli muhit puanları henüz hesaplanmıyor.

## 2. Teknik Altyapı

- Frontend: React, TypeScript, Vite
- Backend: NestJS, TypeScript
- Veritabanı: PostgreSQL ve PostGIS
- ORM: Prisma
- Harita: React Leaflet, Leaflet ve GeoJSON
- Çalıştırma: Docker Compose

## 3. Tamamlanan Geliştirmeler

### Backend

- `GET /api/v1/neighborhood-intelligence/boundaries` endpoint'i eklendi.
- Endpoint yönetici kimlik doğrulama ve rol kontrolleriyle korunuyor.
- PostGIS geometrileri `ST_AsGeoJSON` ile GeoJSON'a dönüştürülüyor.
- Sorgu Konya'nın Karatay, Meram ve Selçuklu ilçeleriyle sınırlandırılıyor.
- GeoJSON FeatureCollection ile birlikte toplam, sınırı bulunan ve eksik sınırı bulunan mahalle sayıları döndürülüyor.

### Frontend

- `neighborhood-intelligence` API servisi oluşturuldu.
- Güvenli Muhit ve Deprem Analizi sayfaları uygulamaya eklendi.
- Yönetim paneli menüsüne ilgili bağlantılar eklendi.
- Haritaya gerçek GeoJSON mahalle sınırları eklendi.
- İlçe filtresi ve poligona tıklayarak mahalle seçimi eklendi.
- Seçilen mahallenin adı ve ilçesi detay panelinde gösteriliyor.
- Gerçek analiz puanları henüz bulunmadığından demo puan paneli kaldırıldı.
- Geoapify anahtarı bulunmadığında OpenStreetMap karo katmanına geçiş sağlandı.

### Veritabanı ve Prisma

- POI mükerrer kayıt adayları için `PoiDuplicateStatus` enum'u eklendi.
- `PoiDuplicateCandidate` modeli ve ilişkileri eklendi.
- `prisma.config.ts` içinde veritabanı parolası yer tutucusunun URL kodlamasıyla çözülmesi sağlandı.
- Prisma şema değişikliği için migration ve mevcut veritabanı uyumluluğu ayrıca kontrol edilmelidir.

## 4. Pilot Mahalle Sınırları

Mevcut sınır kayıtlarının kaynağı OpenStreetMap, lisans alanı ODbL-1.0 olarak raporlanmıştır.

| İlçe | Toplam mahalle | Sınırı bulunan | Sınırı eksik |
|---|---:|---:|---:|
| Karatay | 63 | 63 | 0 |
| Meram | 69 | 40 | 29 |
| Selçuklu | 72 | 46 | 26 |
| **Toplam** | **204** | **149** | **55** |

Mevcut sınır kapsaması 149/204, yaklaşık %73'tür. Bu oran yalnızca geometri kaydı bulunan mahallelerin oranıdır; analiz puanı veya veri güvenilirliği değildir.

Eksik 55 sınırın 29'u Meram, 26'sı Selçuklu ilçesindedir. Karatay'da sınır kaydı tüm mahalleler için mevcuttur.

## 5. Güvenli Muhit Analiz Kategorileri

1. Sağlık ve acil hizmetler
2. Ulaşım ve erişilebilirlik
3. Eğitim ve sosyal altyapı
4. Yeşil alanlar ve çevre
5. Günlük ihtiyaçlara erişim
6. Demografik yapı
7. Çevresel riskler

Gerçek kategori ve genel puanları henüz hesaplanmıyor. Eksik veri sıfır puan kabul edilmemeli; kapsam, güncellik ve doğruluk ayrı değerlendirilmelidir.

## 6. Test ve Doğrulama

Bu aşamada:

- `npm run build:web` başarılı tamamlandı.
- `docker compose up -d --build web` başarılı tamamlandı.
- PostgreSQL ve API konteynerleri sağlıklı olarak raporlandı.
- Web konteyneri başlatıldı.
- Tarayıcıda gerçek mahalle sınırları görüntülendi.
- Harita poligonuna tıklama ile mahalle seçimi ve detay paneli doğrulandı.

Derleme sırasında sourcemap ve büyük JavaScript chunk uyarıları görüldü; derleme başarılı tamamlandı.

Henüz yapılmayan testler:

- Otomatik frontend ve backend testleri.
- Farklı kullanıcı rolleriyle yetkilendirme testleri.
- API hata ve boş veri senaryoları.
- GeoJSON geometri geçerliliği ve performans testleri.
- Prisma migration ve mevcut veritabanı uyumluluk kontrolü.

## 7. Kalan İşler ve Öncelikler

### Öncelik 1 – Eksik sınırlar
- Meram ve Selçuklu'daki 55 mahalle sınırını doğrulanmış kaynaklardan tamamlamak.
- Mahalle adı, ilçe ve geometri eşleşmelerini doğrulamak.
- Kaynak, lisans ve veri tarihi bilgilerini korumak.

### Öncelik 2 – Sağlık ve acil hizmetler
- Hastane, aile sağlığı merkezi, poliklinik, eczane, 112, itfaiye ve polis noktalarını toplamak.
- Resmî kaynakları önceliklendirmek.
- POI kayıtlarını doğrulamak ve mükerrerleri tekilleştirmek.
- Mahalle temsil noktalarından erişim ve rota sürelerini hesaplamak.

### Öncelik 3 – Diğer kategoriler
- Ulaşım ve erişilebilirlik.
- Eğitim ve sosyal altyapı.
- Yeşil alanlar ve çevre.
- Günlük ihtiyaçlara erişim.
- Demografik yapı.
- Çevresel riskler.

### Öncelik 4 – Analiz motoru
- Kategori ve genel puan hesaplaması.
- Eksik veri için kontrollü ağırlık dağılımı.
- Kapsama, güncellik ve güvenilirlik göstergeleri.
- Mahalle karşılaştırmaları ve profesyonel PDF raporları.
- Performans, güvenlik ve otomasyon testleri.

## 8. Teknik Riskler

- 55 mahallede geometri eksiktir.
- OSM lisans ve atıf koşulları korunmalıdır.
- Büyük GeoJSON yanıtları harita performansını etkileyebilir.
- POI mükerrer aday modeli için Prisma migration durumu doğrulanmalıdır.
- Prisma bağlantı yapılandırması farklı ortam değişkenleriyle test edilmelidir.
- Ortam dosyaları, yerel yedekler ve geçici dosyalar Git'e eklenmemelidir.

## 9. Sonuç

Güvenli Muhit modülünün temel gerçek harita veri akışı kurulmuştur. Konya pilotundaki 204 mahallenin 149'u için mevcut sınır geometrileri haritada gösterilmekte ve mahalle seçimi detay paneline yansıtılmaktadır.

Bir sonraki öncelik eksik 55 mahalle sınırını tamamlamak ve ardından sağlık/acil hizmetler kategorisinin gerçek veri entegrasyonuna başlamaktır.

**Not:** Bu rapor, paylaşılan kod farkları, SQL sonuçları, build/Docker çıktıları ve tarayıcı görüntülerine dayanır; bağımsız kod veya güvenlik denetimi yerine geçmez.
