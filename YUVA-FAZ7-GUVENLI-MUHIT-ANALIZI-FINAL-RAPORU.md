# YUVA – FAZ 7: Güvenli Muhit Analizi Final Raporu

Tarih: 19.12.2026 · Yöntem `yuva-nbh-access-v1` · Pilot: Konya – Karatay, Meram, Selçuklu

Ayrıntılı kanıtlar dört paket raporundadır (`YUVA-FAZ7-PAKET1…4`). Bu belge bütünü anlatır.

## 1. Amaç

Bir ilanın veya projenin bulunduğu mahallenin temel hizmetlere konumsal erişimini açıklanabilir bir endeksle göstermek. Endeks **suç, bina veya yaşam güvenliğini ölçmez**; "Güvenli Muhit" modülün ürün adıdır.

## 2. Başlangıçtaki sistem ve veri

FAZ 5 konum onayı, harita ve sınır doğrulamayı; FAZ 6 deprem analizini ve ortak analiz yaşam döngüsünü sağlamıştı. Mahalle tarafında 197.255 hizmet noktası ve 12.091 sınır vardı; puan, demografi ve analiz kaydı yoktu.

## 3. Elif'in altyapısı ve verisi

Elif'in OpenStreetMap kaynaklı hizmet noktaları, mahalle sınırları ve ilk modül iskeleti temel alındı. **Sistem sıfırdan kurulmadı**, çünkü veri modeli, sınırlar ve uçlar kullanılabilir durumdaydı; yeniden yazmak çalışan işi atıp aynı veriyi tekrar toplamak olurdu. Ham alanlar değiştirilmedi, eklenen bilgi ayrı sütunlara yazıldı.

## 4. Yeni veri kaynakları

- **Konya Büyükşehir Belediyesi Açık Veri Portalı (CC BY 4.0):** sınırlar, parklar, acil istasyonları, duraklar ve seferler, aile sağlığı merkezleri, okullar, pazar yerleri, ATM ve market bayileri.
- **OpenStreetMap / Overpass (ODbL 1.0):** pilot hizmet noktaları ve yerleşim alanları.

Son durumda 206.685 ham, 135.998 kanonik hizmet noktası var.

## 5. Mahalle sınırlarının tamamlanması

204 pilot mahallenin 55'inin sınırı eksikti. Belediyenin resmî katmanından tamamlandı; yapay poligon üretilmedi. İki kaynağın ortak 149 sınırında örtüşme (IoU) ortancası 0,991'dir.

## 6. Ön işleme

Ad normalizasyonu, kalite bayrakları, mahalle ataması, alan geometrisi ve kaynak izi eklendi. Bütün migration'lar yalnız ekleme yapar.

## 7. Tekilleştirme ve kategoriler

Aynı OSM nesnesinin hem yol hem alan olarak yazıldığı görüldü. 69.669 kayıt silinmeden kanonik dışı işaretlendi. 44 ham kategori sürümlü bir sözlükle beş analiz kategorisine eşlendi. Karakol ve ibadet yeri, yanlış güvenlik veya inanç çıkarımı doğurmaması için endeks dışıdır.

## 8. Özellik çıkarma

Her mahallede 14 hizmet türü için en yakın tesise mesafe, eşik içi pay, sayı ve komşu mahalleden karşılanma oranı hesaplandı: 204 satır, 111 sütun.

## 9. Matematiksel endeks

```
Hizmet erişim puanı = 100 × eşik içindeki örnek nokta / geçerli örnek nokta
Kategori puanı      = hizmet puanlarının ortalaması
Endeks              = 0,20 × (Sağlık + Ulaşım + Eğitim + Yeşil alan + Günlük ihtiyaç)
```

Yazır örneği: 81,7, 92,9, 72,6, 77,7 ve 64,4 puanlarının ortalaması 77,9'dur. Puan, yerleşim noktalarının hizmetlere kuş uçuşu erişimini ölçer; hizmet kalitesini, kapasitesini veya yürüme süresini ölçmez.

## 10. Ağırlık ve eşikler

Ağırlıklar eşittir; farklı ağırlık verecek uzman çalışması yoktur. Eşiklerin bir kısmı Mekânsal Planlar Yapım Yönetmeliği'ne ve BM SKA 11.2'ye dayanır. Eczane, hastane, acil, pazar, banka ve sık sefer tanımı **YUVA varsayımıdır**. Market eşiği veri kalitesi görüldükten sonra 500 m'den 1.000 m'ye çıkarıldı.

## 11. Yerleşim örneklemesi

Mahalle ile konut alanının kesişimine 250 m ızgara kondu. 100 m ızgara beş kat maliyetle ortalama 0,45 puan fark üretti. Boş araziyi katmak puanı 42 puana kadar düşürebildiğinden yalnız yerleşim alanı örneklendi.

## 12. Duyarlılık

Sıralama ağırlıklara dayanıklıdır: kategori ağırlığı senaryolarında sıra korelasyonu en az 0,98. Sınıf ise eşiğe duyarlıdır: eşikler %20 daraltılınca 96 mahalleden 24'ünün sınıfı değişir. Bu yüzden arayüz sınıfı puan ve kategorilerle birlikte verir.

## 13. K-Means ve sınırı

k=2 seçildi (Silhouette 0,581): 72 kent içi, 24 kent çeperi mahallesi. Kümeler endeksi yaklaşık 70'ten bölmekle aynı gruplamayı verir ve dış veriyle doğrulanmadı. Yeni bilgi katmadığı ve puanı açıklamadığı için yardımcı kaldı: puana girmez, kamu ekranında yer almaz, yönetimde "deneysel" görünür.

## 14. Ortak konumsal mimari

| Parça | Kaynak |
|---|---|
| Harita, pin, küme, karo, konum onayı | FAZ 5 |
| Görünürlük, konum parmak izi, olaylar, kilit, analiz kaydı | FAZ 6 |
| Sekmeli detay sayfası, etiket düzeni | FAZ 6 |
| Mahalle endeksi, hizmet sorgusu, sürümleme | FAZ 7 |

Yeni servis, kuyruk veya bağımlılık eklenmedi.

## 15. Otomatik ilan ve proje analizi

İlan yayınlanınca veya konumu onaylanınca sistem onaylı koordinatı alır, noktayı içeren mahalle poligonunu bulur ve o noktadan en yakın hizmetleri hesaplayıp saklar. Mahallenin kayıtlı endeksi yanıta eklenir. Konum değişince yalnız o kaydın analizi yenilenir. Adresteki mahalle ile koordinat çelişirse (25 m'den fazla) endeks gösterilmez.

## 16. Backend sözleşmesi

`/api/v1/neighborhood-intelligence` altında ilan, proje, mahalle, yakın hizmet ve yönetim uçları vardır. Ayrıntı: `docs/api-endpoints.md`.

## 17. Kamu arayüzü

İlan ve proje sekmesi ortak bileşendir. Mahalle puanı ile ilanın kendi çevresi ayrı gösterilir. Fiyat kartı etiketi aynı veriyi kullanır.

![İlan](docs/figures/faz7-paket4/ilan-tam-endeks.png)

## 18. Yönetim ekranı

Özet, 204 poligonlu harita, filtreler, mahalle ayrıntısı, veri kapsamı ve denetim kaydı yazan kontrollü yeniden hesaplama.

![Yönetim](docs/figures/faz7-paket4/admin-genel.png)

## 19. Harita ve grafikler

500 m, 1 km ve 2 km yarıçap ile beş kategori filtresi. Harita, liste ve sayılar aynı yanıttan gelir. Kategoriler renk ve harfle ayrılır.

![Harita](docs/figures/faz7-paket4/yaricap-kategori-filtresi.png)

## 20. Veri yeterliliği

**204 mahallenin 96'sında tam endeks var, 108'inde yok.** 106 mahallede market verisi kent dokusu dışında doğrulanamadı, 30 mahallede yerleşim alanı verisi yetersiz (28'i ortak). Eksik kategori sıfır sayılsaydı veri boşluğu "kötü mahalle" gibi görünürdü; bu nedenle genel puan verilmez, geçerli kategoriler gösterilir. Demografi ve çevresel risk için mahalle düzeyinde uygun açık veri bulunamadı.

## 21. Performans

Kayıtlı analiz 12 ms, hizmet sorgusu 44–58 ms, yeni analiz 147 ms. 204 mahallenin yeniden hesabı test ortamında 41 sn. Harita ana pakete girmez.

## 22. Testler

289 birim, 242 E2E; tarayıcıda 103 kamu, 42 yönetim ve gerçek veriyle 18 denetim geçti. Puanlar bağımsız bir Python uygulamasıyla da doğrulandı (en büyük fark 1,4 × 10⁻¹⁴). Kapsam sınırları Paket 4 raporunun 4. bölümündedir.

## 23. Kaynaklar ve lisanslar

© OpenStreetMap katkıcıları (ODbL 1.0); Konya Büyükşehir Belediyesi Açık Veri Portalı (CC BY 4.0). Üretimde uçlar, yayın bayrağı bilinçli açılmadıkça `451` döner. ODbL'nin türev veritabanı yükümlülüğü ve kaynakların birlikte yayını netleşmeden bayrak açılmamalıdır. AFAD/MTA koruması ayrıdır.

## 24. Akademik sınırlılıklar

1. Mesafe kuş uçuşudur; yol, eğim ve engeller hesaba katılmaz.
2. Bazı eşikler varsayımdır; sınıf sınırları resmî değildir.
3. Puan nüfusa değil yerleşim alanına göre ağırlıklıdır.
4. Kaynak tarihleri 2021–2026 arasındadır.
5. Sakin anketi veya uzman değerlendirmesiyle dış doğrulama yapılmadı.
6. Sonuçlar Konya'ya özgüdür; kırsal mahalleler endekste temsil edilmez.
7. Yüksek puanlarda yığılma vardır; küçük farklar anlamlı değildir.

## 25. Tamamlanan ve açık kalan

**Tamamlandı:** veri hazırlama, endeks, otomatik analiz, API, kamu ve yönetim arayüzü, Docker sürümü.

**Açık:** demografi ve çevresel risk verisi, 108 mahallenin eksik kapsamı, üretim yayın izni, geliştirme ortamında gerçek admin oturumuyla deneme, axe taraması, adresi koordinatıyla çelişen iki ilan ve bir projenin sahibince düzeltilmesi.

```
FAZ 7 PAKET 4 = COMPLETE
FAZ 7 CORE DEVELOPMENT = COMPLETE
DATA COVERAGE = PARTIAL
PRODUCTION READINESS = BLOCKED BY EXTERNAL REQUIREMENTS
```
