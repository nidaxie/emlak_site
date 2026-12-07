# İlan oluşturma ve yayınlama sözleşmesi

Bu sözleşme USER ve AGENT için ortaktır. Endpoint ayrımı ve sahiplik kuralları durur.

## Durumlar

`PropertyStatus`: `DRAFT`, `ACTIVE`, `INACTIVE`, `SOLD`, `RENTED`.

`DRAFT` taslaktır. `INACTIVE` pasif yayındır. İkisi birbirinin yerine kullanılmaz. `moderationStatus` bağımsızdır.

`DRAFT` public listede, public detayda, emlakçı public portföyünde, favorilerde ve `GET /files/:id` üzerinde görünmez. Sahip kendi paneli ve mevcut admin ilan yönetimi üzerinden görür. Düzenlenebilir, silinebilir ve yayın koşulları sağlandığında `ACTIVE` yapılabilir.

## Kayıt

Form adımları veritabanına ilan yazmaz. Kayıt yalnız `Taslak Olarak Kaydet` veya `İlanı Yayınla` ile başlar.

`POST /properties` ve `POST /user-properties` her zaman `DRAFT` oluşturur. Fotoğrafsız `ACTIVE` kayıt bu uçlardan çıkmaz. Gövdede `status`, `ownerUserId`, `agentProfileId` veya `sellerType` varsa istek 400 döner. Sahiplik oturumdan yazılır.

Taslakta gönderilen alanlar kendi doğrulamalarından geçmek zorundadır. Eksik alanlar sahte fiyat, adres veya placeholder ile doldurulmaz. Yayın için gereken alanların hepsi taslakta zorunlu değildir. Konum alanları birlikte gönderilir; kısmi konum 400 `Location fields must be updated together` döner.

`clientRequestId` opsiyonel UUID'dir. Aynı sahip ve aynı anahtar, silinmemiş kayıt varsa ikinci ilan açmaz. Kayıt hâlâ `DRAFT` ise gelen alanlarla güncellenir. `DRAFT` değilse mevcut kayıt değiştirilmeden döner. Eşzamanlı ilk kayıt `P2002` ile aynı satıra düşer.

## Yayın

`POST /properties/:id/publish` ve `POST /user-properties/:id/publish` 201 döner.

Yayın yalnız `DRAFT` kaydı `ACTIVE` yapar. Kayıt zaten `ACTIVE` ise moderasyonuna dokunmadan aynı kaydı döner. Başka durum 409 `Invalid status transition` döner.

`PATCH /properties/:id/status` ve `PATCH /user-properties/:id/status` `DRAFT` değerini `ACTIVE` yapamaz. `INACTIVE`, `SOLD` veya `RENTED` kaydı yeniden `ACTIVE` yapılırken aynı yayın koşulları tekrar kontrol edilir. Moderasyon durumu bu işlemle temizlenmez.

Yayın kontrolü:

- Oturumdaki sahip.
- Aktif kullanıcı. AGENT için aktif emlakçı profili.
- Başlık 5–160, açıklama 20–5000, ilan türü, emlak tipi.
- Fiyat ve brüt alan sıfırdan büyük. Net alan brüt alanı aşamaz.
- Geçerli şehir, ilçe ve mahalle.
- Arsa dışında oda ve salon. Kat, toplam katı aşamaz.
- En az bir silinmemiş fotoğraf ve tam bir kapak.

Eksik koşulda ilan `DRAFT` kalır. Başarılı yüklenen fotoğraflar durur.

## Fotoğraf

JPEG, PNG ve WebP. Fotoğraf başına en fazla 10 MB. İlan başına en fazla 20 canlı fotoğraf. İlk fotoğraf kaptır. Aynı anda bir kapak vardır.

`clientImageId` opsiyonel UUID'dir ve multipart alanıdır. Aynı ilanda aynı anahtar ikinci dosya oluşturmaz; mevcut görsel döner. Çakışmada yeni dosya `discard` edilir, eski dosya silinmez.

`ACTIVE` ilanın son fotoğrafını sahip silemez: 409 `Add another photo or deactivate the listing before deleting the last photo`. Kapak silinirse kalan en düşük `sortOrder` kapak olur. Taslak ve pasif ilanda fotoğrafsız kalmak serbesttir. Admin görsel silme gerekçesi ve audit yolu değişmez; son fotoğraf kilidi admin silmesine uygulanmaz.

Taslak fotoğrafının dosya satırı mevcut `PUBLIC` politikasında kalır. Public okuma `publicPropertyWhere` ile kapanır, bu yüzden `GET /files/:id` taslakta 404 döner.

## Form

USER ve AGENT aynı `PropertyEditor` bileşenini kullanır.

Rotalar: `/ilan-ver`, `/hesabim/ilanlar/:id/duzenle`, `/panel/ilanlar/yeni`, `/panel/ilanlar/:id/duzenle`.

Adımlar: İlan Bilgileri, Konum Bilgileri, Emlak Özellikleri, Fotoğraflar, Önizleme ve Yayın. Yeni ilanda eksik zorunlu adım ileri gitmez. Düzenlemede adımlar serbesttir. Seçilen fotoğraflar kayıt veya yayın başlayana kadar tarayıcıda durur ve `localStorage`a yazılmaz.

Yeni ilan ve `DRAFT` düzenlemede son işlemler `Taslak Olarak Kaydet` ve `İlanı Yayınla`dır. `ACTIVE`, `INACTIVE`, `SOLD` ve `RENTED` düzenlemede `Değişiklikleri Kaydet` statüyü değiştirmez. `BLOCKED` gerekçesi ekranda durur ve sahip işlemi engeli kaldırmaz.

Mevcut ilanın fotoğraf ekleme, kapak ve sıralama işlemleri hemen kaydedilir. Yeni ilanın fotoğrafları kayıt veya yayın isteğinde yüklenir. Başarısız kare `Başarısız` durumunda kalır, tekrar denenebilir veya listeden çıkarılabilir.

## Listeler

Toplam ilan, silinmemiş bütün kayıtları içerir. Taslak, yayında ve pasif sayıları ayrıdır. Taslak pasif sayıya girmez.

İlanlarım ekranlarında `Taslak` filtresi vardır. Taslakta public ilan bağlantısı yoktur. Düzenleme bağlantısı `Düzenlemeye Devam Et`tir. Admin listesi `DRAFT` etiketini gerçek durum olarak gösterir. Bu faz admin adına yayınlama eklemez.

Var olan fotoğrafsız ilanlar migration ile pasife alınmaz.
