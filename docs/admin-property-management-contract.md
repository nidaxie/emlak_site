# FAZ 3.5.2 admin ilan yönetimi sözleşmesi

Bu belge FAZ 3.5.1 backend sonucudur. Ekran bu fazda değiştirilmedi.

## İş kuralları

`PropertyStatus` ilan sahibinin durumudur: `ACTIVE`, `INACTIVE`, `SOLD`, `RENTED`. Geçerli geçişler aynı kaldı. Bireysel sahip yalnız `ACTIVE` ve `INACTIVE` arasında geçiş yapar.

`ModerationStatus` admin yayın engelidir:

- `ALLOWED`: engel yok. İçerik onaylandı anlamına gelmez. Yeni ilanın varsayılanıdır.
- `BLOCKED`: admin yayını kapatmıştır.

İki alan birbirinin yerine geçmez. Engel koyma veya kaldırma `status`, fiyat, başlık, açıklama, tür, sahip, görsel ve favori satırlarını değiştirmez. Engel kaldırma kullanıcıyı, emlakçı profilini veya silinmiş ilanı geri açmaz.

`publiclyVisible` ancak şu koşulların hepsi sağlanırsa doğrudur:

- `deletedAt` boş.
- `status` `ACTIVE`.
- `moderationStatus` `ALLOWED`.
- Bireysel ilanda sahip hesabı aktif.
- Profesyonel ilanda emlakçı profili ve bağlı kullanıcı hesabı aktif.

Aynı kural `publicPropertyWhere` içindedir. Public liste, public detay, public görsel, favori listesi, yeni favori, emlakçı portföyü ve admin kullanıcı/emlakçı `publiclyVisible` sayaçları bu kuralı kullanır.

`publiclyVisible` false ise `visibilityReasons` bir veya daha fazla neden taşır. True ise dizi boştur.

- `PROPERTY_DELETED`
- `PROPERTY_INACTIVE`
- `PROPERTY_SOLD`
- `PROPERTY_RENTED`
- `MODERATION_BLOCKED`
- `OWNER_ACCOUNT_INACTIVE`
- `AGENT_PROFILE_SUSPENDED`
- `AGENT_ACCOUNT_INACTIVE`

Silinmiş ilana block veya unblock uygulanmaz ve `404` döner. Kayıt geri yüklenmez. Hard delete yoktur.

Aynı moderasyon durumu tekrar gönderilirse gerekçe yine doğrulanır, yanıt `200` olur, audit yazılmaz ve son gerekçe, tarih ve aktör değişmez.

`moderationReason`, `moderatedAt` ve `moderatedById` son etkili işlemi tutar. Hiç engellenmemiş ilanda üçü de boştur. Engeli kaldırılmış ilanda `ALLOWED` ile birlikte son gerekçe durur. Geçmiş audit tablosundadır. `moderatedById` kullanıcıya foreign key değildir; aktör silinse de audit `actorUserId` kalır.

Sahip endpointleri moderation alanlarını kabul etmez. İçerik veya izinli durum değişikliği engeli kaldırmaz.

## Yetki

Bütün `/admin/properties` yolları aktif `ADMIN` ister. Oturumsuz `401`, `USER` ve `AGENT` `403`. Pasif admin mevcut JWT kontrolünde `401` alır. İşlem sırasında aktörün admin ve aktif olduğu transaction içinde yeniden okunur.

## Liste

`GET /api/v1/admin/properties`

Yanıt `{ items, page, limit, total }`. Varsayılan sıra `createdAt DESC, id DESC`. `limit` en fazla 100. Varsayılan sayfa silinmemiş kayıtlardır. `deleted=true` yalnız silinmiş kayıtları döndürür ve bu toplam normal toplama karışmaz.

Filtreler birlikte AND olur. Arama alanları OR olur: başlık, UUID, bireysel ad/soyad/e-posta, firma adı, emlakçı kullanıcısının adı/soyadı/e-postası. Arama trim edilir, en fazla 120 karakterdir ve en fazla dört kelimeye ayrılır. Ad ve soyad ters sırada da aranır. Dört kelime sınırı içinde her bölme noktası denenir. `Mehmet Ali` ad ve `Yilmaz` soyad, `Mehmet Ali Yilmaz` aramasıyla eşleşir.

Korunan filtreler: `ownerUserId`, `agentUserId`. Ek filtreler: `search`, `sellerType`, `status`, `moderationStatus`, `publiclyVisible`, `listingType`, `propertyType`, `city`, `cityId`, `districtId`, `neighborhoodId`, `agentProfileId`, `createdFrom`, `createdTo`, `minPrice`, `maxPrice`, `page`, `limit`, `sort`. `sort` yalnız `newest` kabul eder. Geçersiz enum, UUID, tarih, ters tarih, ters fiyat ve limit `400` döner.

Şehir adı filtresi mevcut tam eşleşmedir. `cityId` canonical ilişkidir.

Liste öğesi mevcut ilan alanlarını korur. Ek alanlar: `moderationStatus`, `publiclyVisible`, `visibilityReasons`, `coverImage`, `imageCount`, sahip `firstName` ve `lastName`. `city`, `district` ve `neighborhood` ad stringi olarak kalır. Liste öğesinde e-posta, şifre, token ve storage path yoktur.

Kapak:

```json
{ "coverImage": { "fileId": "uuid", "url": "/api/v1/admin/properties/{propertyId}/files/{fileId}" }, "imageCount": 1 }
```

Görsel yoksa `coverImage` null ve `imageCount` 0 olur. Kapak, silinmemiş görseller arasında `isCover DESC, sortOrder ASC` ilk kayıttır. Başka ilanın veya silinmiş görselin dosyası seçilmez.

Bireysel ilanda `agent` null, `owner` doludur. Profesyonel ilanda `owner` null, `agent` firma ve bağlı kullanıcı özetini taşır.

## Özet

`GET /api/v1/admin/properties/summary`

Route, `/:id` route'undan önce kayıtlıdır. Sayaçlar silinmemiş bütün ilanlardır ve liste sayfasından bağımsızdır. `deleted` silinmiş kayıt sayısıdır ve `total` içine girmez.

`statuses`, `moderation`, `sellerTypes`, `listingTypes` ve `propertyTypes` kendi anahtarlarının toplamında `total` ile eşittir. Olmayan kategori 0 döner. `publiclyVisible`, `ACTIVE` sayısına eşit olmak zorunda değildir. `BLOCKED`, bütün silinmemiş engelli ilanları sayar.

`statusModeration` her durum için `{ allowed, blocked }` verir. Hücrelerin toplamı `total` ile eşittir.

`cities` ilan kaydındaki şehir ilişkisinden gelir. İlk 10 şehir `items` içindedir. `otherCount` kalan şehirlerin ilan sayısı, `blankCount` şehiri çözülemeyen ilan sayısı, `distinctCount` farklı şehir sayısıdır. Şu an `cityId` zorunlu olduğu için `blankCount` 0 beklenir.

`createdFrom`, `createdTo` ve `bucket` birlikte gelmelidir. `bucket` `day` veya `month` olur. Günlük en fazla 366, aylık en fazla 36 kovadır. Boş kovaların `count` değeri 0 olur. Seri `createdAt` üzerinden ve silinmemiş ilanlar üzerinden hesaplanır. Aralık, global sayaçları değiştirmez. Aralık yoksa `created` null olur.

## Detay

`GET /api/v1/admin/properties/:id`

Mevcut ilan, sahip ve emlakçı alanları durur. Ek olarak moderasyon alanları, `moderatedById`, `publiclyVisible`, `visibilityReasons`, `coverImage`, `imageCount`, `favoriteCount` ve `managementEvents` döner.

`favoriteCount` saklanan favori satırlarıdır. Kullanıcının aktifliği bu sayıdan düşülmez. Engel favori satırını silmez. Public favori listesi engelli ilanı göstermez. Kullanıcı kendi favorisini silebilir. Yeni favori yalnız public ilana eklenir.

`images.url` mevcut public adrestir ve mevcut admin galerisi bunu kullanır. Public olmayan ilanda bu adres `404` verir. `images.adminUrl` ve `images.fileId` private erişim içindir.

`managementEvents` son 10 kayıttır. Sıra `createdAt DESC, id DESC`. `total` ayrıdır. Kapsam: moderasyon, admin ilan silme, eski `PROPERTY_DEACTIVATED_BY_ADMIN` ve bu ilana ait admin görsel silme. Eksik metadata uydurulmaz. Aktör adı üretilmez; `actorUserId` döner. Tam liste için `GET /admin/audit-logs?entityType=PROPERTY&entityId={id}` doğrudan ilan kayıtlarını döner. Görsel kayıtları `includeRelated=true` ile, metadata `propertyId` eşleşmesi üzerinden eklenir. `managementEvents` yanıtı değişmedi ve görsel silmeyi kendi sorgusuyla getirmeye devam eder.

## Moderasyon

```json
{ "moderationStatus": "BLOCKED", "reason": "İlan içeriği yönetim kurallarına uygun değil." }
```

`reason` zorunlu stringdir, trim edilir, 3–500 karakterdir ve yalnız boşluk olamaz. Başka alan `400` döner. Olmayan veya silinmiş ilan `404`. Geçersiz UUID `400`.

Başarılı yanıt:

```json
{
  "id": "uuid",
  "status": "ACTIVE",
  "moderationStatus": "BLOCKED",
  "publiclyVisible": false
}
```

`status` işlemden önceki değerdir.

Audit metadata:

```json
{
  "previousModerationStatus": "ALLOWED",
  "nextModerationStatus": "BLOCKED",
  "reason": "Yayın kurallarına uygun olmayan içerik.",
  "propertyStatus": "ACTIVE",
  "sellerType": "INDIVIDUAL",
  "ownerUserId": "uuid"
}
```

Profesyonel ilanda `ownerUserId` yerine `agentProfileId` bulunur. Güncelleme ve audit aynı transaction içindedir. Audit yazılamazsa moderasyon geri alınır. Aynı ilana iki eşzamanlı işlem ilan satırında kilitlenir. Aynı duruma geçen ikinci işlem audit yazmaz.

`PATCH /admin/properties/:id/deactivate` aynı block işlemini çağırır. Yanıt tam `PropertyRecord` değildir. Yeni admin ekranı bu yolu çağırmaz; `PATCH /admin/properties/:id/moderation` kullanır. Eski endpoint uyumluluk için durur. İkinci aynı durum çağrısı no-op olur.

## Soft delete ve görsel silme

`DELETE /admin/properties/:id` gerekçe ister, `deletedAt` yazar, `status` ve `moderationStatus` alanlarını değiştirmez, görselleri diskten toplu silmez ve favorileri ayrıca silmez. Kayıt public olmaktan çıkar. İkinci silme `404` döner.

`DELETE /admin/properties/:id/images/:imageId` mevcut admin işlemidir. Gövde `reason` ister; trim sonrası 3–500 karakterdir. Veritabanı ve audit aynı transaction içindedir. Fiziksel `discard` commit sonrasındadır ve hata yutulur; transaction geri alınırsa dosya silinmez. Audit `PROPERTY_IMAGE_DELETED_BY_ADMIN`, aktör, görsel `entityId`, metadata `propertyId` ve `reason` yazar. Yeni silme ekranı yoktur. Kapak silinirse mevcut kapak seçimi korunur. Yayın engelinin yerine geçmez.

## Private görsel

`GET /api/v1/admin/properties/{propertyId}/files/{fileId}`

Yanıt binary görseldir. Başlıklar: `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, doğrulanmış `image/jpeg`, `image/png` veya `image/webp`, güvenli inline `Content-Disposition`.

Dosya o ilanın silinmemiş `PROPERTY_IMAGE` kaydı olmalıdır. Silinmiş ilan, başka ilan, logo, başvuru belgesi, silinmiş görsel ve diskte olmayan dosya `404` döner. İstemci storage path seçemez. Public görünürlük aranmaz: pasif, satılmış, engelli, pasif hesaplı ve askıdaki emlakçı ilanı okunabilir.

## Sorgu sayıları

Liste iki sorgudur: sayfalı `findMany` ve `count`. Kapak, sahip ve emlakçı aynı sorgudadır. Özet, tarih serisi yokken 11 agregasyon sorgusudur; seri istenirse bir parametreli `date_trunc` sorgusu eklenir. Detay üç sorgudur: ilan, son olaylar ve olay toplamı. Bu sayılar kaynak kodundaki çağrılardan okunmuştur.

## FAZ 3.5.2 cache anahtarları

Moderasyon mutation sonrasında yenilenmesi gereken mevcut anahtarlar:

- `['admin-properties']`
- `['admin-property', id]`
- `['admin-property-summary', query]` global kartlar için boş sorgu, zaman serisi için `createdFrom`, `createdTo` ve `bucket` taşır
- `['properties']`
- `['property', id]`
- `['agent-properties']`
- `['favorites']`
- `['admin-users']`, `['admin-user']`, `['admin-user-summary']`
- `['admin-agents']`, `['admin-agent']`, `['admin-agent-summary']`
- `['admin-audit-logs']`
- `['my-properties']`, `['my-property', id]`
- `['user-properties']`, `['user-property', id]`

Mevcut `deactivate` mutation'ı admin ilan, audit ve marketplace anahtarlarını zaten yeniler. Yeni moderasyon çağrısı aynı kümeyi kullanmalıdır. Query cache'in tamamı silinmemelidir.

## Bilinen ayrı konu

`GET /api/v1/hazards/properties/:propertyId` bu fazda değiştirilmedi. Guard taşımaz ve ilanı public görünürlük kuralından bağımsız okur. Deprem tablolarındaki eksiklik ve hazards lint hataları bu fazın sonucu değildir.
