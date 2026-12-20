# Frontend entegrasyon rehberi

Bu belge mevcut NestJS API'nin sözleşmesidir. Ekran tasarımını tanımlamaz. Başka bir frontend, `docs/api-endpoints.md` ve `docs/frontend-types.ts` ile birlikte yalnızca bu paketi okuyarak API'ye bağlanabilir.

Path örnekleri `/properties` biçimindedir. Tam adres `NEXT_PUBLIC_API_URL` + path'tir.

## 3.1 Proje ve Backend Özeti

Monorepo iki uygulamadan oluşur.

- `apps/web`: Next.js arayüzü. Bu sözleşmeyi kullanan hazır bir ürün arayüzü değildir.
- `apps/api`: NestJS 11 API. PostgreSQL ve PostGIS kullanır. Prisma 7.10 ORM'dir.

API sürümü URI ile verilir. Global prefix `api`, sürüm `1`.

```text
API Base URL (development örneği):
http://localhost:3001/api/v1
```

Frontend bu adresi hard-code etmez. `NEXT_PUBLIC_API_URL` ortamdan okunur.

Kimlik doğrulama iki parçalıdır. Access token JSON yanıtındadır ve `Authorization: Bearer` ile gönderilir. Refresh token HttpOnly cookie'dedir. JavaScript onu okuyamaz.

## 3.2 Environment Variables

Frontend kodunun okuduğu değişken:

```text
NEXT_PUBLIC_API_URL
```

Development örneği:

```text
NEXT_PUBLIC_API_URL=http://localhost:3001/api/v1
```

Değer yoksa mevcut web istemcisi hata verir. Sondaki `/` varsa atılır. Production değeri bu belgede sabitlenmez.

API'nin kendi `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN`, `COOKIE_SECURE` ve storage değişkenleri frontend'e verilmez.

## 3.3 Authentication Akışı

```text
POST /auth/register
↓
POST /auth/login
↓
accessToken JSON içinde
↓
Authorization: Bearer <accessToken>
↓
401 olursa POST /auth/refresh
↓
yeni accessToken
↓
POST /auth/logout
```

Kurallar:

- Refresh token `refresh_token` adlı HttpOnly cookie'dedir. Path'i `/api/v1/auth` olduğu için yalnız login, refresh ve logout isteklerine gider.
- Frontend `document.cookie` ile bu değeri okumaya çalışmaz.
- Login, refresh ve logout `credentials: 'include'` ister.
- Bu üç istekte `Origin`, API'nin `CORS_ORIGIN` listesindeki bir değer olmalıdır. Aksi halde 401 döner.
- Register origin kontrolü yapmaz ve cookie yazmaz. Yalnız `AuthUser` döner.
- Access token cookie değildir. Bellekte tutulur ve korumalı isteklere Bearer olarak eklenir.
- Access token süresi `JWT_ACCESS_EXPIRES_IN` ile ayarlanır. `.env.example` development değeri `15m` dir. Production süresi buradan tahmin edilmez.
- Refresh, veritabanındaki güncel rolü yeni access token'a yazar. Onaydan sonra eski token hâlâ `USER` taşıyabilir. Agent endpoint'inden önce refresh veya yeniden login gerekir.
- Logout refresh oturumunu kapatır ve cookie'yi siler. Frontend elindeki access token'ı da bellekten atmalıdır. Logout `tokenVersion` artırmaz; eski access token süre dolana kadar imza olarak geçerli kalabilir. Pasife alma `User.tokenVersion` değerini bir artırır. Access token bu değeri `ver` claim'i ile taşır. Claim yoksa guard onu 0 kabul eder. Yeniden aktif etme sürümü geri almaz, bu yüzden pasife almadan önceki access ve refresh tokenlar 401 kalır.
- Pasif kullanıcı login, refresh ve Bearer isteğinde 401 alır.

Süre dolunca önerilen akış bölüm 14'tedir.

## 3.4 Auth Örnekleri

### POST /auth/register

```json
{
  "email": "ada@example.com",
  "password": "password123",
  "firstName": "Ada",
  "lastName": "Yilmaz",
  "phone": "+905551110000"
}
```

`password` 8–128 karakterdir. `firstName`, `lastName` ve `phone` opsiyoneldir. Boş ad veya telefon `null` saklanır.

201:

```json
{
  "id": "6c5b9c2e-1e4a-4c1d-9c1a-0d0c2a6e9b11",
  "email": "ada@example.com",
  "firstName": "Ada",
  "lastName": "Yilmaz",
  "phone": "+905551110000",
  "role": "USER",
  "isActive": true,
  "createdAt": "2026-10-23T08:00:00.000Z"
}
```

### POST /auth/login

```json
{
  "email": "ada@example.com",
  "password": "password123"
}
```

200:

```json
{
  "user": {
    "id": "6c5b9c2e-1e4a-4c1d-9c1a-0d0c2a6e9b11",
    "email": "ada@example.com",
    "firstName": "Ada",
    "lastName": "Yilmaz",
    "phone": "+905551110000",
    "role": "USER",
    "isActive": true,
    "createdAt": "2026-10-23T08:00:00.000Z"
  },
  "accessToken": "<jwt>"
}
```

Aynı yanıt `Set-Cookie: refresh_token=...; HttpOnly` üretir. Refresh token gövdede yoktur.

### POST /auth/refresh

Gövde yoktur. Cookie ve `Origin` yeterlidir.

200 gövdesi login ile aynıdır: `user` ve yeni `accessToken`. Cookie yeni refresh token ile değişir.

### POST /auth/logout

Gövde yoktur. 200:

```json
{ "ok": true }
```

Cookie temizlenir.

### GET /users/me ve PATCH /users/me

`GET` gövde almaz ve `AuthUser` döner.

`PATCH` gövdesi:

```json
{
  "firstName": "Ada",
  "lastName": "Yilmaz",
  "phone": "+905551110000"
}
```

Üç alan da opsiyoneldir. Yanıt yine `AuthUser` şeklindedir. `password` alanı yoktur ve gönderilmez.

## 3.5 Roller

Rol, token içindeki eski kopyadan değil, her istekte veritabanından okunur.

### USER

Kayıt sonrası varsayılan roldür. Public site, kendi profili, favoriler ve emlakçı başvurusu bu role açıktır. İlan oluşturamaz. Başvuru `POST` ve belge yükleme yalnız `USER` ister. Onaydan sonra rol `AGENT` olur.

### AGENT

Kendi emlakçı profilini, logosunu ve ilanlarını yönetir. Fotoğraf yükler. Favori de kullanabilir. Başvuru oluşturma endpoint'i 403 döner. Profesyonel yazma işlemleri `AGENT` rolü, mevcut profil ve `AgentProfile.isActive = true` ister. Profil yoksa 403 `Agent profile not found` döner. Profil askıdaysa profil güncelleme, logo, ilan oluşturma, güncelleme, durum, silme ve fotoğraf mutation'ları 403 `Agent profile is inactive` döner. `GET /agents/me` ve kendi ilan listesi bu durumda açık kalır. Başka emlakçının ilanı 404 `Property not found` döner.

### ADMIN

Kullanıcı, başvuru, emlakçı, ilan moderasyonu ve audit okuma. İlan oluşturamaz. Favori kullanabilir. Admin ekranı bu depoda yoktur. Sözleşme endpoint'leri tanımlar.

Yanlış rol 403 `Forbidden` döner. Başka bir kullanıcının kaynağı 404 döner.

## 3.6 API Error Contract

```json
{
  "statusCode": 400,
  "message": "Invalid location",
  "error": "Bad Request",
  "timestamp": "2026-10-23T08:00:00.000Z",
  "path": "/api/v1/properties"
}
```

`message` tek hatada string, validation birden fazla alana takılırsa string dizisidir. Tanınmayan alan da 400 üretir.

| Kod | Frontend beklentisi                                                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 400 | Gövde, query, UUID, lokasyon veya aralık geçersiz                                                                                      |
| 401 | Token yok, token geçersiz, kullanıcı pasif veya login/refresh/logout origin'i uyuşmuyor                                                |
| 403 | Hesap geçerli, rol yetersiz                                                                                                            |
| 404 | Kayıt yok veya çağıranın göremeyeceği kayıt                                                                                            |
| 409 | Durum çakışması: mükerrer e-posta, bekleyen başvuru, geçersiz ilan durumu, eksik belge, fotoğraf limiti, adminin kendini pasife alması |
| 413 | Dosya `File is too large`                                                                                                              |
| 415 | İçerik izinli MIME değil                                                                                                               |
| 429 | `/auth` rate limit. Varsayılan development limiti 60 saniyede 10 istektir                                                              |
| 500 | Beklenmeyen sunucu hatası. Gövde `Internal server error` olur                                                                          |
| 503 | `GET /health` veritabanı veya PostGIS ayakta değil                                                                                     |

## 3.7 Pagination

Sayfalı yanıtlar düzdür. İç içe `pagination` nesnesi ve `totalPages` yoktur.

```json
{
  "items": [],
  "page": 1,
  "limit": 20,
  "total": 0
}
```

`page` varsayılanı 1, `limit` varsayılanı 20, üst sınır 100'dür. Frontend `Math.ceil(total / limit)` hesaplar.

Sayfalı endpoint'ler:

- `GET /properties`
- `GET /agents/:slug/properties`
- `GET /favorites`
- `GET /properties/me`
- `GET /admin/users`
- `GET /admin/agents`
- `GET /admin/agent-applications`
- `GET /admin/properties`
- `GET /admin/audit-logs`

Lokasyon ve belge listeleri dizidir, sayfa sarmalayıcısı yoktur.

## 3.8 Decimal Alanlar

Para, alan ve koordinat JSON'da string döner. Frontend bunları `number` kabul etmez.

```json
{
  "price": "4250000.50",
  "grossAreaM2": "145.00",
  "netAreaM2": "125.00",
  "latitude": "37.870000",
  "longitude": "32.490000"
}
```

Para ve alan iki ondalık basamaktır. Koordinat altı ondalık basamaktır. `netAreaM2` yoksa `null` olur.

Yazarken kanonik biçim bu string'lerdir. Sunucu, izinli basamak sayısını aşmayan bir JSON sayısını da aynı biçime çevirir. `4250000.5` yazılırsa saklanan değer `"4250000.50"` olur. Fazla basamak 400 döner. Fiyat ve alan sıfırdan büyük olmalıdır. Enlem -90 ile 90, boylam -180 ile 180 arasındadır.

`currency` istemciden gönderilmez. Sunucu `TRY` yazar.

## 3.9 Enum Referansı

```text
Role
USER | AGENT | ADMIN

ApplicationStatus
DRAFT | PENDING | APPROVED | REJECTED

ListingType
SALE | RENT

PropertyType
APARTMENT | HOUSE | VILLA | LAND | WORKPLACE

PropertyStatus
ACTIVE | INACTIVE | SOLD | RENTED

HeatingType
COMBI | CENTRAL | FLOOR_HEATING | STOVE | NONE | OTHER

Currency
TRY

FileVisibility
PUBLIC | PRIVATE

FileCategory
AGENT_LOGO | AGENT_TAX_DOCUMENT | AGENT_AUTHORIZATION_DOCUMENT | PROPERTY_IMAGE

AgentDocumentType
TAX_CERTIFICATE | AUTHORIZATION_CERTIFICATE

PropertySort
newest | price_asc | price_desc

AuditAction
AGENT_APPLICATION_APPROVED
AGENT_APPLICATION_REJECTED
USER_ACTIVATED
USER_DEACTIVATED
AGENT_PROFILE_ACTIVATED
AGENT_PROFILE_DEACTIVATED
PROPERTY_DEACTIVATED_BY_ADMIN
PROPERTY_DELETED_BY_ADMIN
AGENT_DOCUMENT_UPLOADED
AGENT_DOCUMENT_REPLACED
PROPERTY_IMAGE_DELETED_BY_ADMIN
```

`FileVisibility` ve `FileCategory` normal JSON yanıtında dönmez. Yükleme kurallarını adlandırmak için vardır.

İlan durum geçişleri:

```text
ACTIVE  → INACTIVE | SOLD | RENTED
INACTIVE → ACTIVE
SOLD    → ACTIVE
RENTED  → ACTIVE
```

Aynı duruma tekrar geçmek de 409 `Invalid status transition` döner.

# 4. Public web

## 4.1 Ana Sayfa

Kullanılabilecek mevcut endpoint'ler:

```text
GET /properties
GET /locations/cities
```

Özel bir site geneli öne çıkan ilan veya popüler bölge endpoint'i yoktur. Public emlakçı listesi `GET /agents` ile alınır. Firma detayı `GET /agents/:slug` yolundadır. Firma vitrini site geneli öne çıkan ilanlardan ayrıdır ve `GET /agents/:slug/showcase` ile okunur. Ayrıntı `docs/public-agent-storefront-contract.md` içindedir.

> Bu özellik için mevcut backend'de özel endpoint bulunmamaktadır.

## 4.2 İlan kartı

`PropertyCard`, public liste, emlakçı ilan listesi ve favori listesinde aynıdır. Liste öğesinde `images` ve `sellerDisplayName` yoktur. `sellerType` `AGENT` veya `INDIVIDUAL` olur. `sellerName`, kartta gösterilecek güvenli addır: emlakçı ilanında firma adı, bireysel ilanda `Bireysel`. AGENT kartında `agent` yalnız `slug` ve `companyName` taşır. INDIVIDUAL kartında `agent` `null` olur. Kişisel ad, e-posta ve telefon liste kartına yazılmaz.

```json
{
  "id": "6c5b9c2e-1e4a-4c1d-9c1a-0d0c2a6e9b11",
  "title": "Selcukluda 3+1 Satilik Daire",
  "description": "Genis ve aydinlik bir daire. Okula yakin.",
  "listingType": "SALE",
  "propertyType": "APARTMENT",
  "status": "ACTIVE",
  "price": "4250000.50",
  "currency": "TRY",
  "grossAreaM2": "145.00",
  "netAreaM2": "125.00",
  "rooms": 3,
  "livingRooms": 1,
  "buildingAge": 5,
  "floor": 4,
  "totalFloors": 8,
  "heatingType": "COMBI",
  "cityId": "11111111-1111-4111-8111-111111111111",
  "districtId": "22222222-2222-4222-8222-222222222222",
  "neighborhoodId": "33333333-3333-4333-8333-333333333333",
  "city": "Konya",
  "district": "Selçuklu",
  "neighborhood": "Yazır",
  "address": "Yazir Mahallesi 1",
  "latitude": "37.870000",
  "longitude": "32.490000",
  "isFurnished": false,
  "hasBalcony": true,
  "hasElevator": true,
  "hasParking": true,
  "inSite": true,
  "createdAt": "2026-10-23T08:00:00.000Z",
  "coverImageUrl": "/api/v1/files/44444444-4444-4444-8444-444444444444",
  "isFavorite": false,
  "sellerType": "AGENT",
  "sellerName": "Örnek Emlak",
  "agent": {
    "slug": "ornek-emlak",
    "companyName": "Örnek Emlak"
  }
}
```

`buildingAge`, `floor`, `totalFloors`, `heatingType` ve `netAreaM2` boşsa `null` olur. Fotoğraf yoksa `coverImageUrl` `null` olur. `neighborhood` bu API'de zorunlu bir addır, `null` değildir.

`coverImageUrl` ve `logoUrl` kökten başlayan path'tir: `/api/v1/files/<uuid>`. Bunları `NEXT_PUBLIC_API_URL` sonuna ekleme. API origin'ine ekle. Development'ta origin `http://localhost:3001` dir.

## 4.3 Public ilan listesi

`GET /properties`

Token yoksa çağrı açıktır. Token varsa ve geçerliyse `isFavorite` dolar. Token geçersizse veya kullanıcı pasifse 401 döner.

| Parametre      | Tip                                 | Zorunlu | Açıklama                                               |
| -------------- | ----------------------------------- | ------- | ------------------------------------------------------ |
| `listingType`  | `SALE` veya `RENT`                  | Hayır   | Eşitlik                                                |
| `propertyType` | `PropertyType`                      | Hayır   | Eşitlik                                                |
| `city`         | string, 1–80                        | Hayır   | Şehir adının tam ve büyük/küçük harf duyarlı eşleşmesi |
| `district`     | string, 1–80                        | Hayır   | İlçe adı, aynı eşleşme                                 |
| `neighborhood` | string, 1–80                        | Hayır   | Mahalle adı, aynı eşleşme                              |
| `minPrice`     | ondalık metin                       | Hayır   | `price >=`                                             |
| `maxPrice`     | ondalık metin                       | Hayır   | `price <=`                                             |
| `rooms`        | 0–50 tam sayı                       | Hayır   | Eşitlik                                                |
| `livingRooms`  | 0–20 tam sayı                       | Hayır   | Eşitlik                                                |
| `minArea`      | ondalık metin                       | Hayır   | `grossAreaM2 >=`                                       |
| `maxArea`      | ondalık metin                       | Hayır   | `grossAreaM2 <=`                                       |
| `sort`         | `newest`, `price_asc`, `price_desc` | Hayır   | Varsayılan `newest`                                    |
| `page`         | 1 ve üzeri                          | Hayır   | Varsayılan 1                                           |
| `limit`        | 1–100                               | Hayır   | Varsayılan 20                                          |

Şehir filtresi ID değil addır. `agentSlug` diye bir parametre yoktur. Gönderilirse 400 döner. Aralık tersyse 400 `Invalid price range` veya `Invalid area range` döner.

Görünen ilanlar `ACTIVE` ve silinmemiş olmalıdır. AGENT ilanında profil ve hesap aktiftir. INDIVIDUAL ilanında sahip hesabı (`User.isActive`) aktiftir. Pasif hesap bireysel ilanı public listeden ve detaydan gizler.

## 4.4 Sorting

Allowlist:

```text
newest
price_asc
price_desc
```

`newest` önce `createdAt` azalan, sonra `id` azalan sıradır. Fiyat sıraları eşit fiyatta `id` ile bağlanır. Kolon adı veya başka bir değer 400 döner.

## 4.5 İlan detay

`GET /properties/:id`

Liste kartının bütün alanlarını döner. Ek olarak `images`, `sellerDisplayName` ve daha geniş `agent` vardır. `images` `sortOrder` sırasındadır. Silinmiş fotoğraf gelmez. AGENT detayında `sellerDisplayName` firma adıdır ve `agent` `slug`, `companyName`, `phone`, `logoUrl` taşır. INDIVIDUAL detayında `sellerType` `INDIVIDUAL`, `sellerDisplayName` `Bireysel İlan Sahibi` ve `agent` `null` olur. Bireysel ilanda e-posta, telefon ve profil verisi yoktur.

`INDIVIDUAL_CONTACT_PUBLICATION = NOT_IMPLEMENTED`

```json
{
  "images": [
    {
      "id": "55555555-5555-4555-8555-555555555555",
      "url": "/api/v1/files/44444444-4444-4444-8444-444444444444",
      "sortOrder": 0,
      "isCover": true
    }
  ],
  "sellerDisplayName": "Örnek Emlak",
  "agent": {
    "slug": "ornek-emlak",
    "companyName": "Örnek Emlak",
    "phone": "+905551110000",
    "logoUrl": null
  },
  "isFavorite": true
}
```

Detayda vergi numarası, hesap e-postası ve `agentProfileId` yoktur. Public olmayan ilan 404 `Property not found` döner.

## 4.6 Emlakçı public profil

`GET /agents/:slug`

```json
{
  "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "slug": "ornek-emlak",
  "companyName": "Örnek Emlak",
  "logoUrl": null,
  "coverUrl": null,
  "showcaseDescription": null,
  "description": null,
  "city": "Konya",
  "district": "Selçuklu",
  "address": "Merkez Mahallesi 1",
  "phone": "+905551110000",
  "email": "ofis@ornek.test",
  "showWhatsapp": false,
  "createdAt": "2026-01-15T09:00:00.000Z",
  "statistics": {
    "published": 0,
    "sold": 0,
    "rented": 0,
    "portfolio": 0
  }
}
```

`address`, `phone` ve `email` firma alanlarıdır. Kullanıcı hesabının kişisel telefonu veya e-postası kullanılmaz. `createdAt` firmanın YUVA'ya katılım tarihidir; kuruluş tarihi değildir. Vergi numarası, belge ve `isActive` bu yanıtta yoktur. İlanlar gömülü değildir. İstatistiklerin kapsamı `docs/public-agent-storefront-contract.md` içindedir. Slug yoksa, profil pasifse veya bağlı kullanıcı hesabı pasifse 404 `Agent profile not found` döner (`AgentProfile.isActive = true` ve `User.isActive = true` birlikte gereklidir).

`city` ve `district` burada serbest metindir. Lokasyon tablosunun ID'si değildir.

## 4.7 Emlakçı ilanları

`GET /agents/:slug/properties`

Filtre, sıralama, sayfalama ve kart `GET /properties` ile aynıdır. İsteğe bağlı `search` ilan başlığında arar. Aynı `PropertyCard` kullanılır. Slug, emlakçıyı seçer. Sonuç yalnız o profilin public ilanlarıdır. Taslak, pasif, satılmış, kiralanmış, engelli ve silinmiş ilan gelmez. Bilinmeyen, askıdaki veya sahip hesabı pasif olan emlakçı slug'ı 404 döner.

## 4.8 Favoriler

```text
GET    /favorites
POST   /favorites/:propertyId
DELETE /favorites/:propertyId
```

Üçü de Bearer ister. `USER`, `AGENT` ve `ADMIN` kullanabilir. Anonim istek 401 döner.

Ekleme idempotenttir. İlk kayıt ve tekrar 200 döner. İkinci yanıt ilk `createdAt` değerini korur. 409 üretilmez.

```json
{
  "propertyId": "6c5b9c2e-1e4a-4c1d-9c1a-0d0c2a6e9b11",
  "createdAt": "2026-10-23T08:00:00.000Z"
}
```

Silme de idempotenttir. Kayıt yoksa da 200 ve `{ "propertyId": "..." }` döner. Başka kullanıcının satırı silinmez.

Public olmayan ilan favoriye eklenemez ve 404 döner. Listede de görünmez. `total` yalnız hâlâ public olan favorileri sayar. Satır veritabanında kalır. İlan yeniden public olursa listeye döner. Sıra favorinin `createdAt` değerine göredir.

Public kart ve detayda `isFavorite` her zaman vardır. Anonim çağrıda `false` olur.

# 5. Location

```text
GET /locations/cities
GET /locations/cities/:cityId/districts
GET /locations/districts/:districtId/neighborhoods
```

Üçü de public dizidir.

```json
{ "id": "...", "name": "Konya", "code": null }
```

```json
{ "id": "...", "cityId": "...", "name": "Selçuklu" }
```

```json
{ "id": "...", "districtId": "...", "name": "Yazır" }
```

Bilinmeyen şehir 404 `City not found`, bilinmeyen ilçe 404 `District not found` döner.

İlan oluşturma ve güncelleme ID gönderir. Mahalle zorunludur ve `null` değildir.

```json
{
  "cityId": "...",
  "districtId": "...",
  "neighborhoodId": "...",
  "latitude": "37.870000",
  "longitude": "32.490000"
}
```

Mahalle seçilen ilçeye, ilçe seçilen şehre ait değilse 400 `Invalid location` döner. Güncellemede bu üç ID'den biri gönderildiyse üçü birlikte gönderilir. Aksi halde 400 `Location fields must be updated together` döner.

İlan yanıtında hem ID hem ad vardır. Adlar string'dir. Enlem ve boylam yazma modelidir. Sunucu bunlardan spatial noktayı üretir. Frontend nokta göndermez.

Arama filtresi ID değil `city`, `district` ve `neighborhood` adlarını kullanır.

# 6. Agent application

| Endpoint                                           | Rol         | Kural                                                            |
| -------------------------------------------------- | ----------- | ---------------------------------------------------------------- |
| `POST /agent-applications`                         | `USER`      | 201, `DRAFT`, `submittedAt: null`                                |
| `GET /agent-applications/me`                       | Aktif hesap | Güncel başvuruyu döner. Yoksa 404                                |
| `PATCH /agent-applications/me`                     | Aktif hesap | Yalnız `DRAFT`. Değilse 409 `Application is not a draft`         |
| `POST /agent-applications/me/submit`               | `USER`      | Yalnız `DRAFT`. 200 ile `PENDING` ve `submittedAt`               |
| `POST /agent-applications/me/revise`               | `USER`      | Yalnız `REJECTED`. 200 ile aynı kayıt `DRAFT`                    |
| `POST /agent-applications/me/documents`            | `USER`      | `DRAFT` iken ekler veya aynı tipi değiştirir                     |
| `GET /agent-applications/me/documents`             | Aktif hesap | Güncel başvurunun belge dizisi                                   |
| `GET /agent-applications/me/documents/:documentId` | Sahip       | Dosya akışı. Başkasının belgesi 404                              |

Oluşturma gövdesi:

```json
{
  "companyName": "Örnek Emlak",
  "authorizedFirstName": "Ada",
  "authorizedLastName": "Yilmaz",
  "phone": "+905551110000",
  "email": "ofis@ornek.test",
  "taxNumber": "1234567890",
  "city": "Konya",
  "district": "Selçuklu",
  "address": "Ofis adresi 1",
  "description": "Kısa tanıtım"
}
```

`taxNumber` 10 veya 11 rakamdır. `description` opsiyoneldir. Bu şehir ve ilçe serbest metindir, lokasyon ID'si değildir.

`POST /agent-applications` başvuruyu `DRAFT` açar. `submittedAt` bu aşamada `null` olur. İncelemeye gönderme `POST /agent-applications/me/submit` ile yapılır. Submit, kayıt `DRAFT` iken ve silinmemiş `TAX_CERTIFICATE` ile `AUTHORIZATION_CERTIFICATE` birlikte varken `PENDING` yazar ve `submittedAt` doldurur. Eski `rejectionReason`, `reviewedById` ve `reviewedAt` bu geçişte temizlenir. Belge eksiği 409 `Required documents are missing` döner ve kayıt `DRAFT` kalır.

Güncelleme ve belge yükleme yalnız `DRAFT` kayda uygulanır. `PENDING` kayıt 409 `Application is not a draft` döner. Belge silme endpointi yoktur; aynı `documentType` yeniden yüklenince belge değişir.

`GET /agent-applications/me` güncel kaydı seçer. Sıra, `createdAt` azalan, eşitse `id` azalandır. Önce `PENDING`, yoksa `DRAFT`, ikisi de yoksa en yeni kayıt döner. Kayıt yoksa 404.

Aynı kullanıcıda açık bir `DRAFT` veya `PENDING` varken yeni başvuru 409 döner. `REJECTED` kayıt varken `POST /agent-applications` yeni satır açmaz; 409 `Rejected application can be revised` döner. `POST /agent-applications/me/revise` aynı satırı `DRAFT` yapar, `submittedAt` ve inceleme alanlarını temizler, belgeleri bırakır.

Onay için de `TAX_CERTIFICATE` ve `AUTHORIZATION_CERTIFICATE` birlikte olmalıdır. Eksikte admin onayı 409 `Required documents are missing` döner.

Kendi başvuru yanıtında `userId` ve `reviewedById` yoktur. `description`, `rejectionReason` ve `submittedAt` `null` olabilir. `reviewedAt` incelemeden önce `null` olur.

Belge listesi:

```json
[
  {
    "id": "...",
    "documentType": "TAX_CERTIFICATE",
    "originalName": "vergi.pdf",
    "mimeType": "application/pdf",
    "sizeBytes": 1200,
    "createdAt": "2026-10-23T08:00:00.000Z"
  }
]
```

Yükleme yanıtında `createdAt` yoktur: `id`, `documentType`, `originalName`, `mimeType`, `sizeBytes`.

İndirme JSON değildir. `Content-Disposition` attachment'tır. `Cache-Control: private, no-store`.

# 7. Agent profile

```text
GET    /agents/me
PATCH  /agents/me
POST   /agents/me/logo
POST   /agents/me/cover
DELETE /agents/me/cover
GET    /agents/me/showcase
PUT    /agents/me/showcase
DELETE /agents/me/showcase/:propertyId
```

Hepsi `AGENT` ister. Kapak ve vitrin yazmaları ayrıca aktif profil ister.

`GET` ve `PATCH` yanıtı `AgentProfile` tipidir. Public profile alanlarına ek olarak `id`, `taxNumber`, `address`, `showcaseDescription`, `showWhatsapp`, `coverUrl`, `isActive`, `createdAt` ve `updatedAt` vardır. Sahip `logoUrl` ve `coverUrl` değerleri `/api/v1/agents/me/files/:fileId` yoludur.

`PATCH` ile değişebilen alanlar yalnız şunlardır:

```text
companyName
phone
email
address
description
showcaseDescription
showWhatsapp
```

Slug, vergi numarası, şehir, ilçe ve `isActive` bu endpoint ile değişmez. Boş gövde 400 `No fields to update` döner. Profil askıdaysa `PATCH` 403 `Agent profile is inactive` döner. Profil yoksa 403 `Agent profile not found` döner. `GET /agents/me` askıdaki profili 200 ile döndürür ve `isActive: false` görünür. Bu sahip yanıtındaki `logoUrl`, logo varsa `/api/v1/agents/me/files/<uuid>` olur. Public profil ve logo yükleme yanıtı `/api/v1/files/<uuid>` olarak kalır.

Logo `multipart` alan adı `file` dir. Yükleme yanıtı `{ "logoUrl": "/api/v1/files/..." }` olur. Profil askıdaysa logo yükleme 403 `Agent profile is inactive` döner. Logo silme endpointi yoktur.

`/panel/emlakci-profili` bu endpointleri üçe ayırır. Firma bilgileri `PATCH /agents/me` ile kaydedilir. Kapak ve logo seçilip önizlendikten sonra ayrı yüklenir; kapak `DELETE /agents/me/cover` ile kaldırılır. Vitrin seçimi ve sırası `PUT /agents/me/showcase` ile kaydedilir. Public görünürlüğünü kaybetmiş eski seçim `PUT` gövdesine konmaz; `DELETE /agents/me/showcase/:propertyId` ile hemen kaldırılır. Ayrıntı `docs/public-agent-storefront-contract.md` içindedir.

`GET /agents/me/files/:fileId` yalnız oturumdaki emlakçının mevcut logosunu veya mevcut kapak fotoğrafını okur. Askıdaki profil de bu salt okuma yolunu kullanır. Başka hesap, eski dosya ve silinmiş dosya 404 `File not found` döner. `USER` 403, oturumsuz istek 401 alır. Yanıt `Cache-Control: private, no-store` taşır. Public `/files/:id` kuralı logoda ve kapakta aynıdır: askıdaki veya pasif hesaptaki dosya 404 kalır.

# 8. Property management

Gerçek route'lar:

```text
POST   /properties
GET    /properties/me
GET    /properties/me/summary
GET    /properties/me/files/:fileId
GET    /properties/me/:id
PATCH  /properties/:id
PATCH  /properties/:id/status
DELETE /properties/:id
```

Hepsi `AGENT` ve Bearer ister. Yazma işlemleri ayrıca aktif `AgentProfile` ister. Askıdaki profilde `GET /properties/me` ve `GET /properties/me/:id` çalışır; oluşturma, güncelleme, durum, silme ve fotoğraf mutation'ları 403 `Agent profile is inactive` döner. Başka emlakçının ilanı 404 `Property not found` döner. İlan `sellerType = AGENT`, `ownerUserId = null` ve oturumdaki profil kimliğiyle yazılır. Gövdede gelen `agentProfileId` kullanılmaz.

`GET /properties/me` query'si `status`, `search`, `listingType`, `propertyType`, `city`, `moderationStatus`, `publiclyVisible`, `sort`, `page` ve `limit` dir. `sort` `newest` (varsayılan), `oldest`, `price_asc` veya `price_desc` olur. `search` başlıkta, kırpılmış ve büyük-küçük harf duyarsız arar; en fazla 120 karakterdir. `city` ilan şehrinin adıdır. `publiclyVisible=true` mevcut public görünürlük sözleşmesini kullanır; `ACTIVE` tek başına yetmez. `moderationStatus=BLOCKED` yayın engelini seçer ve ilan statüsünden bağımsızdır. `agentProfileId`, `ownerUserId` ve başka bir sahip kimliği kabul edilmez; kapsam her zaman oturumdaki emlakçının profilidir. Bilinmeyen alan 400 döner. Sayfalama sunucudadır; varsayılan `limit` 20, üst sınır 100'dür. Silinmiş ilanlar gelmez. Yanıt `AgentPropertyListItem` sayfasıdır: `PropertyRecord` alanları artı `coverImageUrl`. `moderationStatus`, `moderationReason` ve `moderatedAt` sahip yanıtında durur. Yönetici audit ayrıntısı eklenmez. `isFavorite` yoktur. `coverImageUrl` canlı kapak görselinin sahip dosya path'idir: `/api/v1/properties/me/files/<uuid>`. Kapak, silinmemiş `isCover = true` görseldir; kapak yoksa en düşük `sortOrder` değerine sahip canlı görsel kullanılır. Canlı görsel yoksa değer `null` olur. Galeri dönmez. `sellerType` `AGENT` olur. `agentProfileId`, `updatedAt` ve `deletedAt` vardır. Bu endpoint yalnız AGENT ilanlarını döner. Bireysel ilan ID'si verildiğinde 404 `Property not found` döner. Bireysel `GET /user-properties/me` bu yeni filtreleri almaz.

`GET /properties/me/summary` yalnız oturumdaki emlakçının silinmemiş ilanlarını sayar. Alanlar `total`, `draft`, `publiclyVisible`, `inactive`, `sold`, `rented` ve `blocked` dir. `total` taslaklar dahil bütün silinmemiş ilanlardır. `draft` yalnız `DRAFT` kayıtlarıdır ve `inactive` sayısına girmez. `publiclyVisible` public görünürlük sözleşmesidir. `blocked`, `moderationStatus = BLOCKED` olanları sayar ve diğer sayaçlarla toplanmaz. Tarih parametresi yoksa `created` `null` olur. `createdFrom`, `createdTo` ve `bucket` (`day` veya `month`) birlikte verilirse `created` o aralıktaki silinmemiş ilanların UTC zaman serisidir: `from`, `to`, `bucket`, `total` ve `points[{ bucketStart, count }]`. Aralık sayaçları değiştirmez. Eksik günler sıfırdır; geçmiş uydurulmaz. `USER` bu route'a 403 alır.

`GET /properties/me/files/:fileId` JSON değildir. `Content-Type` dosyanın MIME tipidir. `Content-Disposition` inline'dır. `Cache-Control: private, no-store`. Yalnız oturumdaki emlakçının kendi ilanındaki silinmemiş görseli döner. İlan `INACTIVE`, `SOLD` veya `RENTED` olsa da ve profil askıda olsa da sahip okuyabilir. Başka emlakçının dosyası, silinmiş görsel ve silinmiş ilan 404 `File not found` döner. `USER` 403 alır. Oturum yoksa 401 döner. Public `GET /files/:id` bu kuralla genişlemez.

`GET /properties/me/:id` yanıtı `OwnerPropertyDetail` (`PropertyRecord` + `sortOrder` sırasındaki canlı `images: PropertyImage[]`) döner. Silinmiş fotoğraflar dahil edilmez. `images[].url` public `/api/v1/files/<uuid>` path'i olarak kalır. Düzenleme formu bu kimliği `GET /properties/me/files/:fileId` ile, Bearer blob olarak gösterir. Public dosya sözleşmesi değişmez.

`DELETE` soft delete yapar ve `{ "id", "deletedAt" }` döner.

## 8.1 Property create

Yeni ilan `POST /properties` ve `POST /user-properties` ile doğrudan `ACTIVE` olmaz. İkisi de `DRAFT` kaydeder. Yayın `POST /properties/:id/publish` ve `POST /user-properties/:id/publish` ile yapılır ve 201 döner. Ayrıntı `docs/property-creation-and-publishing-contract.md` dosyasındadır.

`currency`, `agentProfileId`, `ownerUserId`, `status` ve `sellerType` gönderilmez. Gönderilirse 400 döner.

```json
{
  "title": "Selcukluda 3+1 Satilik Daire",
  "description": "Genis ve aydinlik bir daire. Okula yakin.",
  "listingType": "SALE",
  "propertyType": "APARTMENT",
  "price": "4250000.50",
  "grossAreaM2": "145.00",
  "netAreaM2": "125.00",
  "rooms": 3,
  "livingRooms": 1,
  "buildingAge": 5,
  "floor": 4,
  "totalFloors": 8,
  "heatingType": "COMBI",
  "cityId": "...",
  "districtId": "...",
  "neighborhoodId": "...",
  "address": "Yazir Mahallesi 1",
  "latitude": "37.870000",
  "longitude": "32.490000",
  "isFurnished": false,
  "hasBalcony": true,
  "hasElevator": true,
  "hasParking": true,
  "inSite": true
}
```

Zorunlu alanlar: `title` (5–160), `description` (20–5000), `listingType`, `propertyType`, `price`, `grossAreaM2`, `rooms` (0–50), `livingRooms` (0–20), üç lokasyon ID'si, `address` (5–300). `latitude` ve `longitude` opsiyoneldir; gönderilmezse kolonlar boş kalır ve silinmez. `propertyType` `LAND` olduğunda istemci `rooms` ve `livingRooms` göndermek zorundadır; API bu iki alanı `0` yazar, `floor`, `totalFloors` ve `heatingType` boş kalır, `hasElevator` `false` olur. Aynı kural güncellemede de geçerlidir. Bireysel ve emlakçı formları arsa seçilince bu alanları gizler.

Opsiyonel: `netAreaM2`, `buildingAge` (0–300), `floor` (-5–200), `totalFloors` (1–200), `heatingType`, beş boolean özellik. Boolean'lar gönderilmezse `false` olur. Net alan brüt alandan büyük olamaz. `floor`, `totalFloors` değerinden büyük olamaz.

Güncelleme aynı alanların bir alt kümesidir. Hiç alan yoksa 400 `No fields to update` döner. Lokasyon üçlüsü birlikte gider.

## 8.2 Property status

`PATCH /properties/:id/status`

```json
{ "status": "INACTIVE" }
```

Geçerli geçişler bölüm 3.9'daki listedir. Geçersiz geçiş 409 `Invalid status transition` döner. Yanıt güncel `PropertyRecord` olur.

## 8.3 Bireysel ilan yönetimi

Bu endpointler yalnız `USER` rolüne açıktır. Oturum yoksa 401 döner. `AGENT` ve `ADMIN` 403 `Forbidden` döner. Başka kullanıcının ilanı, silinmiş ilan ve AGENT ilanı 404 `Property not found` döner. 403 ile sahiplik sızdırılmaz.

```text
POST   /user-properties
GET    /user-properties/me
GET    /user-properties/me/files/:fileId
GET    /user-properties/me/:id
PATCH  /user-properties/:id
PATCH  /user-properties/:id/status
DELETE /user-properties/:id
```

`POST` gövdesi `CreatePropertyRequest` ile aynıdır. `sellerType`, `ownerUserId`, `agentProfileId`, `status`, `currency`, `createdAt`, `updatedAt` ve `deletedAt` gönderilirse 400 döner. Sunucu ilanı `sellerType = INDIVIDUAL`, `ownerUserId = current user`, `agentProfileId = null`, `status = ACTIVE`, `currency = TRY` olarak yazar. Yanıt `UserPropertyRecord` olur. `ownerUserId` yanıtta yoktur.

`GET /user-properties/me` aynı `page` / `limit` sözleşmesini kullanır: `{ items, page, limit, total }`. Yalnız current user'ın silinmemiş INDIVIDUAL ilanları gelir. Eski `status`, `page` ve `limit` sorguları durur. Ek olarak emlakçı listesiyle aynı `search`, `listingType`, `propertyType`, `city`, `moderationStatus`, `publiclyVisible` ve `sort` alanları kabul edilir. `publiclyVisible=true` mevcut public görünürlük sözleşmesidir; `ACTIVE` tek başına yetmez. `ownerUserId` ve `agentProfileId` kabul edilmez. Varsayılan `limit` 20'dir. Her öğede `coverImageUrl` vardır. Canlı kapak yoksa değer `null` olur. Dolu değer `/api/v1/user-properties/me/files/<uuid>` path'idir.

`GET /user-properties/me/summary` oturumdaki bireysel kullanıcının silinmemiş ilan sayaçlarını döner: `total`, `publiclyVisible`, `inactive`, `sold`, `rented`, `blocked`, `draft`. Sayaçlar sayfa dilimine bağlı değildir. `blocked` moderasyon durumudur ve diğer sayaçlardan ayrıdır. Grafik serisi yoktur.

Bireysel panel `UserShell` içindedir. Public navbar ve footer bu kabukta yoktur. Menü yalnız Genel Bakış (`/hesabim`), İlanlarım (`/hesabim/ilanlar`), Yeni İlan (`/ilan-ver`) ve Hesap Bilgilerim (`/hesabim/bilgiler`) olur. Sidebar tercihi `yuva-user-sidebar` anahtarındadır. Düzenleme `/hesabim/ilanlar/:id/duzenle` aynı `PropertyEditor` bileşenini `INDIVIDUAL` modunda açar. Durum geçişi yalnız `ACTIVE` ↔ `INACTIVE` dir; taslak status endpointinden yayınlanmaz. `/hesabim/favoriler` ortak `/favoriler` sayfasına döner. Favoriler public layout içinde kalır ve kullanıcı sidebar'ında yer almaz. Hesap güncellemesi mevcut `PATCH /users/me` sözleşmesidir; e-posta ve rol salt okunurdur.

`GET /user-properties/me/files/:fileId` sahip dosya akışıdır. `Cache-Control: private, no-store`. Pasif bireysel ilanın görseli sahibi için okunur. Başka kullanıcının dosyası 404 `File not found` döner. `AGENT` 403 alır. Oturum yoksa 401 döner. Public `GET /files/:id` pasif ilanı açmaz. Bireysel düzenleme formu `images[].url` içindeki dosya kimliğini bu sahip path'ine çevirir; public path sözleşmesi aynı kalır.

`GET /user-properties/me/:id` `UserPropertyDetail` döner. `cityId`, `districtId`, `neighborhoodId` ve canlı `images` (`id`, `url`, `sortOrder`, `isCover`, `sortOrder` artan) vardır. Silinmiş fotoğraf gelmez.

`PATCH /user-properties/:id` `UpdatePropertyRequest` kullanır. Sahiplik, durum, para birimi ve `deletedAt` bu gövdeden değişmez. Durum ayrı endpointtir.

`PATCH /user-properties/:id/status` yalnız `ACTIVE` ve `INACTIVE` kabul eder. Başka durum 400 döner. İzinli geçişler `ACTIVE ↔ INACTIVE` dir. Aynı duruma geçiş 409 `Invalid status transition` döner. `SOLD` ve `RENTED` bu fazda USER lifecycle'ında yoktur.

`DELETE` soft delete yapar ve `{ "id", "deletedAt" }` döner. Sonrasında owner detail ve public detail 404 olur.

Fotoğraflar:

```text
POST   /user-properties/:id/images
PATCH  /user-properties/:id/images/order
PATCH  /user-properties/:id/images/:imageId/cover
DELETE /user-properties/:id/images/:imageId
```

Kurallar agent fotoğraf endpointleriyle aynıdır: JPEG, PNG, WebP, 10 MB, magic byte, en fazla 20, ilk fotoğraf kapak, kapak invariantı, soft delete ve disk temizliği. Dosya yolu `/api/v1/files/:id` olarak kalır. Başka kullanıcının fotoğrafı 404 döner.

Lokasyon alanları UUID'dir. Şehir, ilçe ve mahalle hiyerarşisi agent create/update ile aynı kontrolden geçer. Decimal alanlar string kalır.

# 9. Property images

```text
POST   /properties/:id/images
PATCH  /properties/:id/images/order
PATCH  /properties/:id/images/:imageId/cover
DELETE /properties/:id/images/:imageId
```

Dördü de sahip `AGENT` içindir. Multipart alan adı `file` dir.

İzinli MIME: `image/jpeg`, `image/png`, `image/webp`. Üst sınır 10 MB. İlan başına en fazla 20 canlı fotoğraf vardır. Aşım 409 `Property image limit reached` döner. İçerik magic byte ile okunur. SVG 415 döner.

İlk fotoğraf kapaktır. Sonrakiler kapak değildir.

Yükleme yanıtı:

```json
{
  "id": "...",
  "url": "/api/v1/files/...",
  "sortOrder": 0,
  "isCover": true,
  "createdAt": "2026-10-23T08:00:00.000Z"
}
```

Sıra gövdesi, ilandaki canlı fotoğrafların tamamını bir kez içermelidir.

```json
{ "imageIds": ["...", "..."] }
```

Eksik, fazla veya yabancı ID 400 `Image order must include every image once` döner. Yanıt aynı `imageIds` dizisidir.

Kapak yanıtı `{ "id", "isCover": true }` olur. Bir ilanda tek canlı kapak vardır.

Silme `{ "id" }` döner. Metadata soft delete edilir ve sıradaki fotoğraf kapak yapılır. Public listede silinmiş fotoğraf görünmez.

# 10. File upload

| Kullanım       | Endpoint                                | Field                                              | MIME            | Max size | Visibility |
| -------------- | --------------------------------------- | -------------------------------------------------- | --------------- | -------- | ---------- |
| Emlakçı logosu | `POST /agents/me/logo`                  | `file`                                             | jpeg, png, webp | 5 MB     | Public dosya; sahip okuması `/agents/me/files/:fileId` |
| Firma kapağı   | `POST /agents/me/cover`                 | `file`                                             | jpeg, png, webp | 5 MB     | Public dosya; sahip okuması aynı private dosya yolu. Kaldırma `DELETE /agents/me/cover` |
| Vergi levhası  | `POST /agent-applications/me/documents` | `file` ve `documentType=TAX_CERTIFICATE`           | pdf, jpeg, png  | 10 MB    | Private    |
| Yetki belgesi  | `POST /agent-applications/me/documents` | `file` ve `documentType=AUTHORIZATION_CERTIFICATE` | pdf, jpeg, png  | 10 MB    | Private    |
| İlan fotoğrafı | `POST /properties/:id/images`           | `file`                                             | jpeg, png, webp | 10 MB    | Public     |

İstemci `Content-Type` sınırını elle kurmaz. `FormData` kurar. Boş dosya 400 `File is required` döner. Depolanan ad, kullanıcının dosya adı değildir.

# 11. Public ve private dosyalar

Public:

```text
agent logo
property images
```

`GET /files/:id` JSON değildir. `Content-Type` dosyanın MIME tipidir. `Content-Disposition` inline'dır. `Cache-Control: public, max-age=86400`. Private belge, silinmiş dosya, pasif profilin logosu ve public olmayan ilanın fotoğrafı 404 döner.

Private:

```text
tax certificate
authorization certificate
owner property image
owner agent logo
```

Sahip logo: `GET /agents/me/files/:fileId`. Yalnız oturumdaki profilin mevcut logosu. Askı okumayı kapatmaz. Başka hesap 404.

Admin logo: `GET /admin/agents/:id/files/:fileId`. Yalnız aktif `ADMIN` ve profilin güncel `logoFileId` değeri. Askı veya pasif kullanıcı erişimi kapatmaz; `Cache-Control: private, no-store`, başka profil/belge/ilan görseli/eski veya silinmiş dosya 404 döner. Public `/files/:id` askıda ve pasif kullanıcıda 404 kalır.

Sahip ilan görseli: `GET /properties/me/files/:fileId` ve `GET /user-properties/me/files/:fileId`.

Sahip: `GET /agent-applications/me/documents/:documentId`

Admin: `GET /admin/agent-applications/:id/documents/:documentId`

İkisi de attachment akışıdır. `Cache-Control: private, no-store`. Public `/files/:id` bu belgeleri açmaz.

# 12. Admin backend contract

Hepsi Bearer ve `ADMIN` ister. `USER` ve `ADMIN` dışındaki roller 403 alır.

### Users

```text
GET   /admin/users
GET   /admin/users/summary
GET   /admin/users/:id
PATCH /admin/users/:id/status
```

Liste query'si `role`, `isActive` (`"true"` veya `"false"` string), `email`, `createdFrom`, `createdTo`, `page`, `limit`. `email` parametresi geriye uyumludur ve artık e-posta, ad, soyad ve iki parçalı ad-soyad aramasıdır. `contains` + `mode: insensitive` kullanılır. Boşluklar kırpılır. İki ve daha fazla kelimede ilk kelime ad, kalanı soyad olarak ve tersi de aranır. Bu PostgreSQL ortamında `İpek` araması `ipek` ile eşleşir. Noktasız `ı` için ayrı bir katlama iddiası yoktur.

`createdFrom` ve `createdTo` dahil sınırlardır. `YYYY-MM-DD` UTC günüdür: başlangıç `00:00:00.000Z`, bitiş `23:59:59.999Z`. Saatli değer `Z` veya `±HH:MM` taşımalıdır ve tam an olarak dahil edilir. Türkiye yerel günü için ofsetli an gönderilir, yalnız tarih gönderilmez. Geçersiz tarih ve `createdFrom > createdTo` 400 döner. Sıralama `createdAt DESC, id DESC`. `limit` en fazla 100. `total` aynı filtreden hesaplanır.

Liste öğesi `AdminUserListItem` tipidir. `individualListingCount` silinmemiş bireysel ilanları, `agentListingCount` profildeki silinmemiş emlakçı ilanlarını sayar. Profil yoksa ikincisi 0 ve `agentProfile` null olur. Pasif hesap sayacı değiştirmez. Public sayı bu alanlarda yoktur.

Detay hesap alanlarına `updatedAt` ekler. `agentProfile` `id`, `slug`, `companyName`, `isActive`, `city`, `district` taşır ve `User.isActive` ile ayrıdır. `individualListings` her zaman vardır. `agentListings` profil yoksa null olur. Sayaçlar `total`, `active`, `inactive`, `sold`, `rented`, `publiclyVisible` şeklindedir. `publiclyVisible` mevcut public ilan kuralıdır; `active` kayıtlı `ACTIVE` sayısıdır. `applications` son 20 kaydı ve `total` döner. Belge içeriği yoktur. Tam başvuru listesi `GET /admin/agent-applications?userId=` ile alınır. Bireysel ilanlar `GET /admin/properties?ownerUserId=`, emlakçı ilanları `GET /admin/properties?agentUserId=` ile alınır. İkisi birlikte verilirse koşullar AND olur. `managementEvents` hedefi `USER` ve bu kullanıcı olan son 10 audit kaydıdır. Tam sayfa `GET /admin/audit-logs?entityType=USER&entityId=` olur.

Durum gövdesi `{ "isActive": false }` olur. Yanıt `{ "id", "isActive" }` olur. Aynı durum yeniden gönderilirse audit yazılmaz, oturumlar değişmez ve `tokenVersion` artmaz. Gerçek pasife alma, aynı transaction içinde `tokenVersion` değerini bir artırır ve açık refresh oturumlarını `revokedAt` ile kapatır. Yeniden açılış eski refresh oturumunu ve eski access token'ı geri getirmez. Yeni login güncel sürümü taşıyan access token ve yeni refresh oturumu üretir. Admin kendi hesabını pasife alamaz: 409 `Admin cannot deactivate their own account`. Son aktif admin koruması transaction advisory lock içindedir. İkinci taraf beklerken pasife alınmışsa 403 `Forbidden` döner. Aktif admin kalmayacaksa 409 `At least one active admin must remain` döner. Rol, ilan status, `AgentProfile.isActive` ve başvuru durumu değişmez. Profil askıya alma ve başvuru onayı `tokenVersion` değiştirmez.

`passwordHash`, token ve session hash dönmez.

`GET /admin/users/summary` kullanıcı ekranının nüfus kartları ve kayıt grafiği içindir. Platform dashboard özeti değildir. Query yoksa `registrations` null döner; bu boş veri 200'dür, hata değildir.

Nüfus alanları tarih aralığından etkilenmez: `total`, `active`, `inactive` ve `roles.USER`, `roles.AGENT`, `roles.ADMIN`. Her rol `{ total, active, inactive }` taşır. Kayıt yoksa değer 0'dır. Bu sayılar `groupBy` sonucudur; `items.length` kullanılmaz.

Kayıt serisi için `createdFrom`, `createdTo` ve `bucket` (`day` veya `month`) birlikte zorunludur. Biri eksikse veya aralık tersse 400 döner. `day` en fazla 366 kova, `month` en fazla 36 kova kabul eder; aşım 400'dür. `registrations.total` aralıktaki kayıt sayısıdır. `points[].bucketStart` UTC kova başlangıcıdır. `points[].count` o kovada ve istenen an aralığında açılan hesaplardır. Aralıktaki boş gün veya ay `count: 0` ile döner; bu uydurma değer değil, gerçek boş kovadır. İlk ve son ay kovası, ayın tümü istenmemişse yalnız aralığın içini sayar.

Tek bir aralığın kayıt sayısı grafik olmadan da `GET /admin/users?createdFrom=&createdTo=&limit=1` yanıtındaki `total` alanıdır. Yine `items.length` değildir.

Kullanıcı kartındaki ilan dağılımı detaydaki `individualListings` ve `agentListings` alanlarıdır. Başvuru grafiği `applications`, işlem geçmişi `managementEvents` alanıdır. İlan, başvuru ve emlakçı platform özeti FAZ 3.7 kapsamındadır.

Kullanıcı ekranı `/admin/kullanicilar` ve `/admin/kullanicilar/:id` bu sözleşmeyi kullanır. Nüfus kartları ve rol grafikleri parametresiz summary çağrısıdır. Kayıt grafiği ayrı bir summary çağrısıdır; varsayılan son 30 UTC günü ve `bucket=day` olur. Son 7, 30 ve 90 gün `day`, son 12 ay `month` gönderir. Tarih alanındaki `YYYY-MM-DD` değeri UTC gün olarak gönderilir ve grafik etiketleri `timeZone: 'UTC'` ile basılır. Türkiye yerel günü gibi etiketlenmez. Liste filtreleri grafik aralığından bağımsızdır ve `email` parametresiyle ad, soyad veya e-posta arar. Liste `total` filtrelenmiş sonuçtur, nüfus kartı değildir.

Pasife alma ve yeniden aktif etme detay ekranındaki dialog ile yapılır. Başarıda `admin-users`, `admin-user`, `admin-user-summary`, emlakçı, ilan ve audit sorguları yenilenir. Tüm cache silinmez. Çıkış mevcut `queryClient.clear()` davranışını korur. `ACTIVE` ilan durumu ile `publiclyVisible` ayrı gösterilir. `publiclyVisible` donut dilimi değildir.

Ortak kullanıcı görselleri `apps/web/src/components/admin` altındadır: metrik kart, donut, yatay bar, kayıt sütun grafiği, baş harf avatarı. Recharts zaten bağımlılıktı; ikinci grafik kütüphanesi eklenmedi.

### Agent applications

```text
GET  /admin/agent-applications
GET  /admin/agent-applications/summary
GET  /admin/agent-applications/:id
GET  /admin/agent-applications/:id/documents
GET  /admin/agent-applications/:id/documents/:documentId
POST /admin/agent-applications/:id/approve
POST /admin/agent-applications/:id/reject
```

`summary` route'u `/:id` önündedir. Onay ve ret gövdesi değişmedi. Lifecycle değişmedi: `DRAFT`, `PENDING`, `APPROVED`, `REJECTED`. Yeni ara durum yoktur.

Liste query'si `search`, `status`, `city`, `district`, `userId`, `createdFrom`, `createdTo`, `page`, `limit`. `status` yoksa backend durum filtresi uygulamaz; `DRAFT` dahil bütün kayıtlar döner. İnceleme kuyruğu ekranı ayrıca `status=PENDING` ister. `search` trim edilir ve firma adı, başvuran ad/soyad (iki yön), hesap e-postası, başvuru iletişim e-postası ve vergi numarasında büyük/küçük harf duyarsız arar. Hesap e-postası `user.email`, iletişim e-postası başvuru `email` alanıdır. `city` ve `district` serbest metindir; ilişki id'si yoktur ve eşitlik duyarsızdır. `createdFrom` / `createdTo` başvurunun `createdAt` alanıdır, `submittedAt` değildir. `YYYY-MM-DD` UTC günüdür, sınırlar dahildir. Ters veya geçersiz tarih 400'dür. Filtreler AND birleşir. `total` aynı koşullardan gelir. Limit en fazla 100'dür.

Sıralama, `status=PENDING` iken `submittedAt` azalan, sonra `id` azalandır. Böylece revise edilip yeniden gönderilen başvuru kuyrukta yeni gönderim zamanına göre durur. Diğer listeler `createdAt` azalan, `id` azalandır. `submittedAt` null olan bekleyen satır sonda kalır.

Liste öğesi firma, başvuru telefonu ve iletişim e-postası, şehir, ilçe, `createdAt`, `submittedAt`, `reviewedAt`, başvuran `user` özeti (`id`, `firstName`, `lastName`, `email`, `role`, `isActive`), `reviewedBy` (`id`, `firstName`, `lastName` veya null) ve `documentCompletion` taşır. Vergi numarası, adres ve açıklama listeye konmaz. Şifre ve oturum alanları yoktur.

`documentCompletion` zorunlu türleri sayar: `TAX_CERTIFICATE` ve `AUTHORIZATION_CERTIFICATE`. `requiredCount` 2'dir. `completedCount` silinmemiş dosyası olan benzersiz zorunlu tür sayısıdır; aynı türün ikinci yüklemesi sayıyı artırmaz. `missingTypes` eksik türlerdir. `isComplete`, mevcut submit ve onay belge koşuluyla aynıdır. Belge doğrulama durumu tutulmadığı için `verified` alanı yoktur.

Detay, mevcut başvuru alanlarına `userId`, `reviewedById`, `user`, `documentCompletion`, `reviewedBy` ve `agentProfile` ekler. `agentProfile` yalnız `APPROVED` başvuruda ve kullanıcının gerçek profili varsa `{ id, slug, companyName, isActive }` döner. Diğer durumlarda null'dur. Eski başvuruya mevcut profil otomatik bağlanmaz. Revise, `submittedAt`, `reviewedAt`, `reviewedById` ve ret gerekçesini temizler; detaydaki `reviewedBy` o zaman null olur.

```json
GET /admin/agent-applications/summary
```

Parametresiz çağrı bütün başvuruların güncel durum dağılımını verir. Zaman serisi istenmezse `created` null'dur; bu hata değildir.

```json
{
  "total": 0,
  "statuses": { "DRAFT": 0, "PENDING": 0, "APPROVED": 0, "REJECTED": 0 },
  "oldestPending": null,
  "created": null
}
```

`total`, dört durumun toplamıdır. Sayaçlar kayıtlı satırların güncel durumudur. Aynı satırın yeniden gönderilmesi toplamı artırmaz. Onay sayısı aktif emlakçı sayısı değildir. `oldestPending`, `submittedAt` değeri olan en eski `PENDING` başvurudur: `id`, `submittedAt`, `waitingMs`. Geçmiş ortalama inceleme süresi veya SLA üretilmez. Revise sonrası yeni `submittedAt` bekleme süresinin başlangıcıdır.

`createdFrom`, `createdTo` ve `bucket` (`day` veya `month`) birlikte zorunludur. Biri eksikse, aralık tersse veya geçersizse 400 döner. `day` en fazla 366, `month` en fazla 36 kova. Aşım 400'dür. Seri `createdAt` üzerinden yeni oluşturulan başvuru satırlarıdır; incelemeye gönderme denemesi değildir. `created.points[].bucketStart` UTC kova başlangıcıdır. Boş gün ve ay gerçek `count: 0` döner. Aralık, `statuses` sayaçlarını filtrelemez.

Görsel süreç için mevcut alanlar yeterlidir: `createdAt`, `submittedAt`, `reviewedAt`, `status`, `rejectionReason`. İncelemeye başlanma tarihi yoktur ve üretilmez. Onay/ret audit kaydı `AGENT_APPLICATION` ve başvuru id'sidir. Belge audit'i `AGENT_APPLICATION_DOCUMENT` ve belge id'sidir; başvuru detayına audit listesi eklenmez.

Admin ekranları `/admin/basvurular` ve `/admin/basvurular/:id` üzerindedir. Açılışta status yoksa ve `userId` yoksa liste `PENDING` ister. `userId` varken status yoksa veya `status=ALL` ise durum filtresi gönderilmez. Kullanıcı detayındaki Tüm başvurular bağlantısı `?userId=&status=ALL` taşır. Arama `search` parametresine 400 ms sonra yazılır. Şehir ve ilçe serbest metindir. Liste tarihi `createdFrom` / `createdTo` ile `createdAt` günüdür. Sayaçlar ve durum dağılımı parametresiz summary'den gelir. "Yeni Oluşturulan Başvurular" grafiği `created` serisidir; varsayılan son 30 UTC günüdür ve liste filtresinden bağımsızdır. Belge görüntüleme ve indirme authenticated blob ister; public `/files/:id` ve token query kullanılmaz. Onay ve ret yalnız PENDING detayında dialog ile açılır. 409 sonrası başarı mesajı gösterilmez ve detay yeniden alınır. Karar sonrası başvuru listesi, summary, kullanıcı listesi ve summary, kullanıcı detayı, emlakçı listesi ve audit sorguları geçersiz kılınır. Başvuru oluşturulma serisi karar yüzünden yeni nokta üretmez.

Belge indirme `private, no-store` olarak durur. Başvuru belgesi public dosya yoluna açılmaz.

Onay gövdesizdir ve 200 döner:

```json
{
  "application": {
    "id": "...",
    "status": "APPROVED",
    "userId": "...",
    "reviewedById": "...",
    "reviewedAt": "2026-10-23T08:00:00.000Z",
    "companyName": "Örnek Emlak"
  },
  "profile": {
    "id": "...",
    "userId": "...",
    "slug": "ornek-emlak",
    "companyName": "Örnek Emlak",
    "isActive": true
  },
  "user": { "id": "...", "role": "AGENT" }
}
```

Onay ve ret, transaction içinde başvuru satırını kilitler. Yazma yalnız `status = PENDING` satıra uygulanır. İkinci karar 409 `Application is no longer pending` döner ve ilk karar kalır.

Red gövdesi `{ "reason": "..." }` olur. `reason` trim edilir, 3–500 karakterdir. Boş ve yalnız boşluk değerler kabul edilmez. Yanıt `id`, `status`, `userId`, `companyName`, `rejectionReason`, `reviewedById`, `reviewedAt` taşır. Audit kaydı `AGENT_APPLICATION_REJECTED` ve metadata `{ "reason": "..." }` olur. Onay audit kaydı `AGENT_APPLICATION_APPROVED` olur; metadata boştur.

### Agents

```text
GET   /admin/agents
GET   /admin/agents/summary
GET   /admin/agents/:id
GET   /admin/agents/:id/files/:fileId
PATCH /admin/agents/:id/status
```

`summary`, `/:id` rotasından önce kayıtlıdır. Yalnız aktif `ADMIN` kullanır. Pasif admin 401 döner. `USER`, `AGENT` ve askıdaki `AGENT` 403 döner.

Liste query'si `search`, `isActive`, `userIsActive`, `companyName`, `city`, `district`, `userId`, `createdFrom`, `createdTo`, `page`, `limit`. `isActive` profil durumudur. `userIsActive` hesap durumudur. İkisi ayrı parametredir ve birlikte AND olur. `search` trim edilir, ardışık boşluklar tek boşluğa indirilir, boşsa yok sayılır. Firma adı, firma e-postası, vergi numarası, firma telefonu, hesap e-postası, hesap telefonu, ad, soyad ve çok kelimeli terimlerde sınırlandırılmış bölme noktalarıyla (`splitLimit = 5`, en fazla 4 bölme) iki yönlü ad soyad aranır. Başvurudaki yetkili adları aranmaz. Metin eşleşmesi Prisma `insensitive` üzerinden PostgreSQL `ILIKE` kullanır. Bu veritabanında `i` ile `İ` eşleşir. Ayrı bir Türkçe dönüştürme tablosu yoktur. `companyName`, `city` ve `district` profil metninde içerir aramasıdır; lokasyon FK'si değildir. `createdFrom` ve `createdTo` `AgentProfile.createdAt` üzerindedir, UTC günü dahilidir ve kullanıcının kayıt tarihi değildir. Saatli değer `Z` veya offset taşır. Geçersiz tarih, ters aralık, `limit > 100` ve geçersiz `userId` 400 döner. Sıra `createdAt DESC`, `id DESC` olarak durur. Sayfalama `{ items, page, limit, total }` şeklindedir. `total` aynı filtreyle hesaplanır.

Liste öğesi `id`, `slug`, `companyName`, `phone`, `email`, `city`, `district`, `isActive`, `createdAt`, `user` (`id`, `firstName`, `lastName`, `email`, `role`, `isActive`), `logo` ve `listingSummary` taşır. `phone` ve `email` firma iletişimidir. Vergi numarası, `passwordHash` ve `tokenVersion` listede yoktur. `logo` yoksa `null`, varsa `{ fileId, url }` olur. `url` `/api/v1/admin/agents/:id/files/:fileId` yoludur. `listingSummary` `total`, `active`, `inactive`, `sold`, `rented`, `publiclyVisible` alanlarıdır. `total`, dört durumun toplamıdır. `publiclyVisible` durum değildir; mevcut `publicPropertyWhere` ile yalnız o profilin profesyonel ilanlarını sayar. Soft-delete ve bireysel ilanlar portföye girmez. Sayfadaki profiller iki toplu `groupBy` ile sayılır; her profil için ayrı count açılmaz. `pg` havuzu üzerinden ölçülen SQL sorgu sayısı `listForAdmin` için sayfa boyutundan bağımsız sabit 5 sorgudur (`limit=1` ve `limit=20` için 5: profil sayfası, total count, bağlı kullanıcı batch seçimi ve 2 property `groupBy`), `getForAdmin` 9 sorgu, `summary` zaman serisiz 4 ve zaman serili 5 SQL sorgusu yürütür.

Detay, `AgentProfile` alanlarına `userId`, `user` (`AdminUser`), `logoUrl`, `logo`, `listingSummary`, `approvedApplications`, `propertiesPath` ve `managementEvents` ekler. `logoUrl` public dosya yoludur ve askıda veya pasif hesapta 404 verir. Admin görseli `logo.url` ile authenticated blob olarak alınır. Logo yoksa `logo` `null` olur. Detay `listingSummary` altı sayaca ek olarak `listingTypes` (`SALE`, `RENT`) ve `propertyTypes` (`APARTMENT`, `HOUSE`, `VILLA`, `LAND`, `WORKPLACE`) taşır. İkisi de yalnız bu profilin silinmemiş profesyonel ilanlarıdır. `propertiesPath` mevcut `GET /admin/properties?agentUserId=` filtresidir. İlan geçmişi detaya gömülmez.

`AgentApplication` ile `AgentProfile` arasında FK yoktur. `approvedApplications` tek başvuru seçmez. `{ userId, status: "APPROVED", total, listPath }` döner. `listPath`, o kullanıcının onaylı başvurularının filtrelenmiş listesidir. Birden fazla onaylı başvuru varsa `total` bunu söyler.

`managementEvents` hedefi `AGENT_PROFILE` ve bu profil olan son 10 audit kaydıdır. Sayfa şekli `{ items, page, limit, total }` olur. Tam sayfa `GET /admin/audit-logs?entityType=AGENT_PROFILE&entityId=` olur. Eski kayıtlarda `reason` olmayabilir.

Private logo yalnız bu profilin güncel `logoFileId` değeridir. Başka profil, başvuru belgesi, ilan görseli, silinmiş dosya ve değiştirilmiş eski logo 404 döner. Dosya diskte yoksa 404 `File not found` döner. Yanıt `Cache-Control: private, no-store` ve dosyanın MIME türünü taşır. Token URL'de yoktur. Public `/files/:id` kuralı değişmez.

Durum gövdesi `{ "isActive": false, "reason": "..." }` olur. `reason` trim edilir, 3–500 karakterdir ve boş olamaz. Geçersiz gerekçe, durum zaten aynı olsa bile 400 döner. Geçerli gerekçeyle aynı durum tekrar gönderilirse audit yazılmaz, ilan durumları, kullanıcı, rol ve `tokenVersion` değişmez. Yanıt `{ "id", "isActive" }` olur. Gerçek değişiklikte yalnız `AgentProfile.isActive` değişir. Kullanıcı, rol, başvuru, ilan durumları ve dosyalar durur. `tokenVersion` artmaz ve oturumlar kapatılmaz. Audit ile durum aynı transaction içindedir. Audit yazılamazsa durum geri alınır. Kayıt `AGENT_PROFILE_DEACTIVATED` veya `AGENT_PROFILE_ACTIVATED` olur. Metadata `{ previousIsActive, nextIsActive, reason }` taşır. Transaction profil satırını `FOR UPDATE` ile kilitler, ardından aktörün `users` satırını `FOR SHARE` ile kilitleyip hâlâ aktif `ADMIN` olduğunu doğrular; değilse 403 döner ve durum değişmez. Emlakçı yazma kapısı (`lockActiveAgent`) ise önce `users` satırını `FOR SHARE`, ardından `agent_profiles` satırını `FOR UPDATE` ile kilitler; böylece hesap pasife alma işlemi devam eden emlakçı yazma işlemiyle çakışmadan sıralanır.

FAZ 3.4.2 ekranları bu sözleşmeyi değiştirmez. Liste `AdminAgentsPanel`, detay `AdminAgentDetailPanel` içindedir. Admin görseli yalnız `logo.fileId` ile private blob ister. Decode `naturalWidth` sıfırsa placeholder gösterilir. Zaman serisi `createdFrom`, `createdTo` ve `bucket` üçlüsünü birlikte gönderir. Liste tarih filtresi ters aralıkta istek atmaz. Dialog kapanınca focus, durumu açan butona döner. Başarısız PATCH dialogu kapatmaz ve gerekçeyi silmez. İzole test veritabanı ve E2E koruması `docs/isolated-test-environment.md` dosyasındadır. Audit URL filtresi ilk liste isteğinde uygulanır.

`GET /admin/agents/summary` platformdaki bütün profilleri sayar. Liste filtresi ve zaman serisi bu sayaçları değiştirmez. Aralık yoksa `created` `null` olur. `createdFrom`, `createdTo` ve `bucket` (`day` veya `month`) birlikte zorunludur. Günlük en fazla 366, aylık en fazla 36 kovadır. Boş kova `0` döner. Seri `AgentProfile.createdAt` üzerindedir; başvuru veya onay sayısı değildir.

```json
{
  "total": 0,
  "active": 0,
  "suspended": 0,
  "publiclyVisible": 0,
  "accountStatuses": { "active": 0, "inactive": 0 },
  "profileAccounts": {
    "activeProfileActiveAccount": 0,
    "activeProfileInactiveAccount": 0,
    "suspendedProfileActiveAccount": 0,
    "suspendedProfileInactiveAccount": 0
  },
  "listingSummary": {
    "total": 0,
    "active": 0,
    "inactive": 0,
    "sold": 0,
    "rented": 0,
    "publiclyVisible": 0
  },
  "cities": {
    "basis": "stored-city-name",
    "items": [{ "city": "Konya", "count": 1 }],
    "otherCount": 0,
    "blankCount": 0,
    "distinctCount": 1
  },
  "created": null
}
```

`active` profil aktifliğidir. `suspended` askıdaki profildir. `publiclyVisible` profil sayısı, public profil kuralıdır: profil ve hesap birlikte aktiftir. `profileAccounts` dört kombinasyonun toplamı `total` ile aynıdır. `listingSummary` bütün profillerin silinmemiş profesyonel ilanlarıdır. Askı veya pasif hesap, kayıtlı ilanı bu toplamdan çıkarmaz. `cities` `AgentProfile.city` metnidir, `City` tablosuna bağlanmaz ve büyük küçük harfi ayrı tutar. Boş veya yalnız boşluk şehir bir isme yazılmaz; `blankCount` olur. `items` en yüksek 10 adlandırılmış şehirdir. Kalan adlandırılmış toplam `otherCount` olur. `created`, kullanıcı summary'sindeki `registrations` ile aynı kova şeklindedir: `from`, `to`, `bucket`, `total`, `points`. `points` öğesi `{ bucketStart, count }` olur. Grafik adı "Yeni Emlakçı Profilleri" bu seridir.

### Properties

```text
GET    /admin/properties
GET    /admin/properties/summary
GET    /admin/properties/:id
GET    /admin/properties/:id/files/:fileId
PATCH  /admin/properties/:id/moderation
PATCH  /admin/properties/:id/deactivate
DELETE /admin/properties/:id/images/:imageId
DELETE /admin/properties/:id

`deactivate` mevcut ekranın çağrısıdır ve FAZ 3.5.1'den sonra ilanın `status` alanını değiştirmez. Gerekçe zorunludur ve işlem `moderationStatus=BLOCKED` yazar. Yeni ekran `PATCH /admin/properties/:id/moderation` kullanmalıdır. `DELETE /admin/properties/:id/images/:imageId` gövdesinde trim sonrası 3–500 karakter `reason` ister. Yeni silme ekranı yoktur. Sözleşme `docs/admin-property-management-contract.md` dosyasındadır. Mevcut galeri `images.url` public adresini kullanmaya devam eder. `coverImage.url` ve `images.adminUrl` admin oturumuyla alınır; düz `img` etiketi Authorization göndermez.
```

Liste query'si `status`, `listingType`, `city` (adın tam eşleşmesi), `deleted` (`"true"` / `"false"`, varsayılan silinmemişler), `ownerUserId`, `agentUserId`, `page`, `limit`. `ownerUserId` bireysel sahip, `agentUserId` emlakçı hesabıdır. İkisi birlikte verilirse iki koşul AND olur.

Liste öğesi `PropertyRecord` artı `sellerType` taşır. AGENT ilanında kısa `agent` korunur: `id`, `slug`, `companyName`, `isActive`, `user: { id, role, isActive }`. `owner` bu kayıtta `null` olur. INDIVIDUAL ilanında `agent` `null` olur ve `owner` `{ id, role, isActive }` döner.

Detayda AGENT `agent` daha geniştir (`phone`, `email`, `city`, `district`, `user.email` eklenir). INDIVIDUAL detayında `owner` `{ id, email, role, isActive }` olur. Şifre ve parola özeti yoktur. Silinmemiş canlı fotoğraflar `sortOrder` sırasında `images: PropertyImage[]` olarak taşınır. Pasife alma ve silme iki satıcı tipinde de çalışır.

Pasife alma ve silme `{ "reason" }` ister. Pasife alma `PropertyRecord` döner. Silme `{ "id", "deletedAt" }` döner. Fotoğraf silme `{ "id" }` döner.

### Documents

Admin belge liste ve indirme route'ları başvuru grubundadır. Ayrı bir `/admin/files` route'u yoktur.

### Audit

```text
GET /admin/audit-logs
GET /admin/audit-logs/summary
GET /admin/audit-logs/:id
```

Sözleşme `docs/admin-audit-management-contract.md` dosyasındadır. Liste `search`, `action`, `module`, `actorUserId`, `entityType`, `entityId`, `includeRelated`, `reason`, `createdFrom`, `createdTo`, `page` ve `limit` kabul eder. Doğrudan `entityType` + `entityId` filtresi değişmedi. `includeRelated=true` ilan görsellerini ve başvuru belgelerini yalnız ilgili kayıtla birlikte getirir. Summary kartları liste filtresinden bağımsızdır. `created` serisi `createdFrom`, `createdTo` ve `bucket` birlikte verilince dolar.

`/admin/audit-logs` ekranı URL filtresini ilk render'da okur ve ilk liste isteğine uygular. İlan detayı `includeRelated=true` taşır. Başvuru detayı da aynı parametreyi taşır. Kullanıcı ve emlakçı bağlantıları doğrudan hedef filtresidir. Ekranda altı işlem kartı ve tek işlem yoğunluğu bar grafiği vardır. Modül, action ve aktör dağılım grafikleri çizilmez. Detay paneli salt okunurdur. Aktör ve hedef adları güncel kayıttır. Liste, summary ve detay sorguları ayrı yüklenir. Yönetim mutation'ları `admin-audit-logs` ve `admin-audit-summary` anahtarlarını geçersiz kılar. `FAZ 3.6.2 = COMPLETE`.

`/admin` yönetim paneli mevcut summary ve liste sözleşmelerini kullanır. Kartlar ve takip satırları boş summary sorgusudur. Platform gelişimi grafiği aynı üç summary endpointine yalnız `createdFrom`, `createdTo` ve `bucket` ile ayrı sorgu atar; aralık kartları ve son listeleri değiştirmez. Yeni emlakçı serisi `AgentProfile.createdAt` (`created.points`) değeridir. İlan serisi silinmemiş kayıtlardır. Son başvurular `GET /admin/agent-applications?submitted=true&page=1&limit=5` ile alınır. Son ilanlar `deleted=false&sort=newest&limit=5` ve private `AdminPropertyImage` kullanır. Son işlemler `GET /admin/audit-logs?page=1&limit=5` kullanır. Kullanıcı `isActive`, emlakçı `isActive`, ilan `moderationStatus` ve `publiclyVisible` URL değerleri ilgili panelin ilk state değeridir. Deprem bileşenleri `admin-earthquake-sync.tsx` ve `admin-earthquake-analysis.tsx` dosyalarında durur; `App.tsx` içindeki `AdminHome` bu iki bileşeni mount etmez. Geri almak için aynı layout içine bu iki bileşen yeniden eklenir. `FAZ 3.7 = COMPLETE`.

FAZ 3.8 yalnız admin kabuğunu değiştirir. `AdminShell` sidebar, drawer ve navbar'ı `Guard` içinde render eder. Aktif menü `useLocation` yolundan okunur; query string menüyü değiştirmez. Kullanıcı, emlakçı, ilan ve başvuru listeleri detaya giderken `sessionStorage` kaydı yazar. Detay dönüş bağlantısı bu kaydın arama metnini kullanır. Doğrudan açılan filtreli URL, dönüş işareti yoksa ilk liste isteğinin kaynağı olmaya devam eder. Yeni backend endpoint, deprem menüsü veya public site değişikliği yoktur. `FAZ 3.8 = COMPLETE`.

FAZ 3.9 `DELETE /admin/properties/:id/images/:imageId` için `reason` gövdesini zorunlu kılar. Yeni silme ekranı yoktur. Çıkış, yetkisiz oturum kapanışı ve farklı kullanıcıya refresh, bekleyen sorguları iptal eder ve `yuva-admin-list:` hafızasını siler. `FAZ 3.9 = COMPLETE`.

FAZ 4.1 grafik tarih seçimini sayfa başlığına taşır ve özel aralığı arayüzden kaldırır. Emlakçı paneli `AgentShell` kullanır. AGENT favorileri `/favoriler` ortak sayfasındadır. Canlı emlakçı oturumu bu notta doğrulanmadı.

# 13. API client önerisi

```ts
const API_URL = process.env.NEXT_PUBLIC_API_URL!.replace(/\/$/, '');

await fetch(`${API_URL}/properties`, {
  credentials: 'include',
});

await fetch(`${API_URL}/users/me`, {
  credentials: 'include',
  headers: {
    Authorization: `Bearer ${accessToken}`,
  },
});
```

JSON gövdeli istek `Content-Type: application/json` kullanır. `FormData` isteği bu başlığı elle koymaz.

# 14. Token refresh önerisi

```text
korumalı istek → 401
↓
bu istek zaten /auth/refresh değilse bir kez POST /auth/refresh
↓
yeni accessToken
↓
orijinal isteği bir kez tekrarla
```

Refresh de 401 dönerse döngüye girilmez. Access token bellekten silinir ve kullanıcı logged-out kabul edilir. Aynı anda birden fazla 401, tek bir refresh çağrısını beklemelidir.

Rol ve hesap durumu her istekte veritabanından okunur: başvuru onayıyla verilen rol mevcut access token ile hemen
geçerli olur; hesabın pasife alınması `tokenVersion`'ı artırdığı için eski access/refresh token'lar 401 alır.
Frontend rol değişince `/auth/refresh` ile oturumu tazeler ve önbelleği temizler.

# 15. Route mapping önerisi

Bu path'ler backend route'u değildir.

```text
Frontend                          Backend

/                                 GET /properties
/ilan/:id                         GET /properties/:id
/emlakcilar                       GET /agents
/emlakci/:slug                    GET /agents/:slug
                                  GET /agents/:slug/showcase
                                  GET /agents/:slug/properties
                                  Sekmeler: tab=ilanlar, tab=hakkimizda
                                  Portföy: q, listingType, propertyType,
                                  city, district, neighborhood, minPrice,
                                  maxPrice, rooms, livingRooms, minArea,
                                  maxArea, sort, page
/favoriler                        GET /favorites (İlanlar sekmesi), ?tab=projeler → GET /favorites/projects
/konut-projeleri                  GET /projects (q→search, city, district, neighborhood, projectType,
                                  constructionStatus, developerType, rooms, minPrice, maxPrice,
                                  amenities, sort, page URL'de)
/konut-projesi/:id                GET /projects/:id, GET /projects/:id/properties, POST/DELETE /favorites/projects/:id
/muteahhitler-insaat-firmalari    GET /developers (q→search, type→profileType, city, district, sort, page)
/profesyonel/:slug                GET /developers/:slug, /showcase, /projects, /properties
                                  (?tab=vitrin|projeler|ilanlar|hakkinda; geçersiz sekme vitrine döner)
/giris                            POST /auth/login
/kayit                            POST /auth/register
/profesyonel-basvuru              /professional-applications/me (+ /documents, /submit, /revise, DELETE /me)
/emlakci-basvuru                  /profesyonel-basvuru adresine yönlenir (eski bağlantı)
/proje-paneli                     GET /projects/me/summary, /developer-properties/me/summary, /developers/me
/proje-paneli/projeler            GET /projects/me (tab, search, construction, cityId, districtId, sort, page URL'de)
/proje-paneli/projeler/yeni       POST /projects (clientRequestId), unit-types, images, floor-plans, publish
/proje-paneli/projeler/:id/duzenle  GET/PATCH /projects/:id, aynı alt kaynaklar, /status
/proje-paneli/ilanlar[/yeni|/:id/duzenle]  /developer-properties... (isteğe bağlı projectId)
/proje-paneli/profil              /developers/me, /logo, /cover, /showcase/properties, /showcase/projects
/panel/ilanlar                    /properties/me ve ilan yönetim API'leri
/admin/...                        /admin/...
```

Navbar sırası: Ana Sayfa | İlanlar (açılır: Emlak İlanları `/ilanlar`, Konut Projeleri `/konut-projeleri`) |
Profesyonel Kullanıcılar (açılır: Emlakçılar, Müteahhitler / İnşaat Firmaları) | Favoriler | İlan Ver | hesap menüsü.
İki açılır menü aynı bileşeni kullanır; biri açılınca diğeri kapanır. Navbar'da başvuru bağlantısı yoktur;
"Profesyonel Kullanıcı Başvurusu" yalnız footer'dadır ve `/profesyonel-basvuru` mevcut başvuru durumunu gösterir.
Bütün panel sidebar'larının (Hesabım, Emlakçı Paneli, Proje Paneli, Yönetim Paneli) en altında ortak
`PanelSiteReturn` ("Siteye Dön" → `/`) bulunur; oturum korunur, kaydedilmemiş değişiklik uyarısı çalışır.

Public sorgu anahtarları `['pub', <kullanıcı id | 'anon'>, ...]` biçimindedir; `isFavorite` hesaba özeldir
ve çıkış / hesap değişiminde başka hesaba sızmaz. İlan veya proje değişikliğinden sonra `['pub']` geçersiz kılınır.

Sayfalama `page` URL parametresiyle tutulur (favoriler dahil). Filtre, sıralama veya sekme değişince `page` silinir.
Son sayfadan büyük bir `page` (eski bağlantı, silinen kayıt) public listelerde, favorilerde, Projelerim'de ve admin
başvuru/profil/proje listelerinde son geçerli sayfaya yönlendirilir. Arama kutuları URL'yi yalnız kullanıcı yazdığında
günceller; geri/ileri veya bağlantıyla gelen URL her zaman önceliklidir.

# 16. SEO notları

SEO üreten bir backend endpoint'i yoktur.

İlan detayından metadata için kullanılabilecek alanlar:

```text
title
description
price
city
district
coverImageUrl
```

Emlakçı profilinden:

```text
companyName
description
logoUrl
city
district
```

Bunlar Next.js `generateMetadata` içinde kullanılabilir. Canonical URL frontend'in sorumluluğundadır. Backend slug'ı yalnız emlakçı profilinde vardır. İlanın public slug'ı yoktur. İlan URL'si ilan `id` değeriyle kurulur.

# 17. Admin ilan yönetimi ekranı

`/admin/ilanlar` ve `/admin/ilanlar/:id` gerçek admin API'sini kullanır. Global kartlar ve grafikler `GET /admin/properties/summary` sonucudur. Liste filtreleri ve zaman aralığı bu kart sorgusuna eklenmez. Zaman grafiği aynı endpoint'e `createdFrom`, `createdTo` ve `bucket` ile ayrı sorgu atar. Eksik veya ters özel aralıkta bu sorgu gönderilmez.

Liste `GET /admin/properties` kullanır. `ownerUserId`, `agentUserId` ve `agentProfileId` adres parametreleri ilk istekte gider. Sıralama yalnız `newest` değeridir. Sayfa boyutu 20, 50 veya 100 olabilir. Kapak görseli `coverImage.fileId` ile `GET /admin/properties/:propertyId/files/:fileId` üzerinden blob olarak yüklenir. Public dosya adresine düşülmez. Token sorguya yazılmaz.

Detay galerisi `images[].adminUrl` yerine `images[].fileId` ile aynı private ucu kullanır. Galeride seçim kapak fotoğrafını değiştirmez. Moderasyon `PATCH /admin/properties/:id/moderation` ve silme `DELETE /admin/properties/:id` gerekçe dialoguyla çağrılır. Gerekçe trim sonrası 3–500 karakterdir. Başarı metni `publiclyVisible` true değilse ilanı yeniden yayına alındı diye anlatmaz. Görsel silme ekranı eklenmedi: mevcut delete ucu gerekçe almaz ve dosyayı depodan kaldırır.

İlan durumu, moderasyon ve public görünürlük ayrı etiketlerdir. `ACTIVE` tek başına yayında anlamına gelmez. `visibilityReasons` backend kodlarından okunur. Audit bağlantısı `/admin/audit-logs?entityType=PROPERTY&entityId=&includeRelated=true` şeklindedir. İlk liste isteği bu filtreyi uygular.

Cache temizliği `queryClient.clear()` kullanmaz. Moderasyon ve silme `admin-properties`, `admin-property-summary`, `admin-property`, kullanıcı, emlakçı, public ilan, favori, owner ve audit anahtarlarını yeniler.

FAZ 3.5.2 kapanışı izole ortamda doğrulandı. Bireysel ve profesyonel block/unblock, public 404, admin private blob, gerekçeli soft-delete, sayfa 2, URL filtrelerinin ilk liste isteği ve başarısız mutation sonrası sahte başarı olmaması geçti. Geliştirme veritabanı değişmedi. Hazards lint, eksik deprem tabloları ve guardsuz hazards ucu açık borçtur. (FAZ 6 Paket 2 notu: hazards lint hatası ve kimlik doğrulamasız `GET /hazards/properties/:id` ucu kapatıldı; uç artık merkezî görünürlük kuralları ve doğrulanmış konumla çalışır. Ayrıntı: `docs/api-endpoints.md`, FAZ 6 Paket 2 bölümü.)

# 13. FAZ 4B.1: Müteahhit, inşaat firması ve konut projeleri

Uç noktalar `docs/api-endpoints.md` içindeki FAZ 4B.1 bölümlerindedir. Tipler `docs/frontend-types.ts` sonundaki FAZ 4B.1 bloğundadır.

## 13.1 Roller ve başvuru

- Yeni roller `CONTRACTOR` (müteahhit) ve `CONSTRUCTION_COMPANY` (inşaat firması). İkisi de `DeveloperProfile` sahibidir.
- Başvuru tek akıştır: `applicationType` `AGENT`, `CONTRACTOR` veya `CONSTRUCTION_COMPANY`. Alan gönderilmezse `AGENT` sayılır; eski istemciler değişmeden çalışır.
- Zorunlu belgeler: emlakçı için vergi levhası ve yetki belgesi; müteahhit için vergi levhası ve müteahhitlik yetki belgesi; inşaat firması için bunlara ek imza sirküleri.
- Müteahhit başvurusunda `companyName` isteğe bağlıdır. Ekranda unvan yoksa yetkili ad soyad gösterilir.
- Durumlar: `DRAFT` → `PENDING` → `APPROVED` / `REJECTED`. Yalnız `DRAFT` silinebilir.
- Onay tek transaction içinde rolü değiştirir, profili oluşturur ve audit kaydı yazar.

## 13.2 Profil

- `GET/PATCH /developers/me`. Unvan, vergi numarası ve yetki belge numarası onaydan gelir ve kilitlidir.
- Public profil `GET /developers/:slug`. Profil veya hesap pasifse 404 döner.
- İki vitrin vardır: ilan vitrini ve proje vitrini. Her biri en fazla 4 öğe alır.

## 13.3 Konut projeleri

- Proje taslak olarak yalnız adla açılır. Yayın için eksik alanlar 400 ve mesaj dizisiyle döner; ilan yayınlama ile aynı sözleşmedir.
- Üç bağımsız durum: yayın (`status`), inşaat (`constructionStatus`) ve admin moderasyonu (`moderationStatus`).
- Toplam konut, satıştaki konut ve fiyat aralığı konut tiplerinden türetilir; istemci yazmaz.
- Galeri en fazla 20 görsel. Kat planı konut tipine bağlıdır.
- Proje silinirse bağlı ilanlar silinmez, yalnız proje bağlantısı kalkar.

## 13.4 İlanlar

- Müteahhit ve firma ilanları `/developer-properties` altındadır ve mevcut ilan kurallarını kullanır. `sellerType` değeri `DEVELOPER` olur.
- İlan kartında `developer` (`slug`, `displayName`, `profileType`) ve yalnız public projeler için `project` (`id`, `name`) alanları gelir.
- Developer rolleri bireysel `İlan Ver` akışını kullanmaz. Panel ekranları FAZ 4B.2 kapsamındadır.

## 13.5 Admin ekranları

- `/admin/basvurular`: "Profesyonel İlan Başvuruları", `applicationType` filtresi.
- `/admin/muteahhitler` ve `/admin/muteahhitler/:id`: liste, detay, gerekçeli askıya alma ve aktifleştirme.
- `/admin/projeler` ve `/admin/projeler/:id`: liste, detay, gerekçeli yayın engeli, kaldırma ve soft delete.
- Proje yayın engeli yalnız projeyi gizler. Projeye bağlı, kendi yayın koşullarını sağlayan normal ilan yayında
  kalır; ilan detayındaki `project` alanı proje görünür olmayana kadar `null` döner. Proje silinince bağlı ilanlar
  silinmez, `projectId` bağlantısı kaldırılır. Sahip, admin engelini kaldıramaz.
- Proje formundan kaydedilmemiş değişiklikle ayrılırken açılan pencerede "Kaydet" başarılı olursa kullanıcı gitmek
  istediği sayfaya devam eder; kayıt başarısızsa formda kalır.
- Kullanıcı, ilan ve dashboard ekranlarında yeni rol ve satıcı filtreleri vardır. Audit ekranı yeni işlemleri etiketler.

# 14. FAZ 5.2A: Yapılandırılmış adres altyapısı

Bu fazda yalnız backend ve tipler değişti. Yeni adres formu ve harita FAZ 5.2B'dedir.

- Lokasyon listeleri artık yalnız güvenilir katalogdan gelir: 81 il, 973 ilçe ve katalog mahalleleri. Eski test satırları listede görünmez.
- `Neighborhood` yanıtı `settlementType`, `postalCode` ve `postalCodeStatus` taşır. Posta kodu bilinmiyorsa `null` gelir. Form posta kodunu önerebilir ama kullanıcı değiştirebilir. `ESTIMATED` ve `DERIVED` kodlar kesin gösterilmemelidir.
- Köy kayıtları henüz yüklenmedi. `settlementType: 'VILLAGE'` ileride gelecektir.
- İlan ve proje tiplerine `PropertyStructuredAddress` / `ProjectStructuredAddress` alanları opsiyonel olarak eklendi (`docs/frontend-types.ts`). Mevcut ekranlar değişmeden çalışır.
- Yapılandırılmış kayıtta `address` alanını göndermeyin. Sunucu standart adresi üretir. Örnek: `Yazır Mahallesi, Örnek Sokak, Yuva Apartmanı, No: 24/B, 42050 Selçuklu/Konya`.
- Arsa için `addressKind: 'PARCEL'` ile `cadastralBlock` ve `parcelNumber`, numarasız yapı için `addressKind: 'UNNUMBERED'` ile ada/parsel veya en az 10 karakterlik `addressNote` gönderin.
- `400` yanıtları alan adını mesajda taşır (`Street is required`, `Ada is required`, `Site name is required`, `Block is required`). Proje `publicationProblems` listesi alan adlarını döner (`street`, `buildingNo`, `addressNote`...).


# 15. Paket 1: Konum onayı (Paket 2 için sözleşme)

Backend hazır; form ve harita Paket 2'de yapılacak. Uç noktalar ve hata kodları: `docs/api-endpoints.md` → "Paket 1". Tipler: `docs/frontend-types.ts` (`GeocodeSearchResponse`, `UpdateLocationRequest`, `LocationState` vb.).

## 15.1 Önerilen akış

1. Kullanıcı il → ilçe → mahalle seçer (`/locations`), yapılandırılmış adresi girer ve taslağı kaydeder (`POST`/`PATCH`). Yanıttaki `addressFingerprint` saklanır.
2. `POST /geocoding/search { target, id }`. Adres henüz kaydedilmediyse değişiklik `address` ile gönderilebilir; hiçbir şey kaydedilmez.
3. Sonuç:
   - `MATCHED`: tek bina adayı. Harita adayda açılır, kullanıcı "Konum doğru" der → `PUT …/:id/location { addressFingerprint, candidateId }`.
   - `AMBIGUOUS`: adaylar listelenir, kullanıcı birini seçer ya da pini taşır.
   - `APPROXIMATE` / `NOT_FOUND` / `MISMATCH`: harita `mapStart` (yoksa mahalle/ilçe) noktasında açılır, kullanıcı pini bırakır → `PUT …/:id/location { addressFingerprint, latitude, longitude }`.
   - Sokak/mahalle merkezi asla onaylı konum gibi gösterilmez; yalnız haritanın başlangıcıdır.
4. Kullanıcı aday üzerinde pini taşırsa bu elle pindir (`latitude`/`longitude`), aday değil.
5. Adres ve konum aynı anda değişiyorsa `PUT` gövdesine `address` eklenir; ikisi tek işlemde yazılır.
6. `409 STALE_ADDRESS_FINGERPRINT`: adres bu arada değişmiştir. Kaydı yeniden okuyup aramayı tekrarlayın.
7. `INVALID_CANDIDATE`: aday 30 dakikayı geçti veya başka kayda aittir; yeniden arayın.
8. Konum onayı yanıtında `locationCheck.addressCheck = 'UNVERIFIED'` ise sağlayıcıya ulaşılamamıştır; konum yine de onaylıdır. Kullanıcıya bilgi notu gösterilebilir.
9. `GEOCODING_UNAVAILABLE` / `GEOCODING_TIMEOUT` / `GEOCODING_QUOTA_EXCEEDED`: arama yerine elle pin önerin. Elle pin anahtarsız da çalışır (Türkiye sınırı kontrolü veritabanında).
10. Sağlayıcı verisi gösterilen her yerde `attribution` metni görünmelidir.

## 15.2 Autocomplete

`GET /geocoding/autocomplete?text=…&cityId=…&districtId=…` yalnız seçili il/ilçe içindeki önerileri döner. En az 3 karakter. Kullanıcı başına dakikada 60 istek; istemci tarafında en az 300 ms debounce önerilir. Öneriler adres alanlarını doldurmaya yardım eder; konumu onaylamaz.

## 15.3 Görünürlük

- Sahip ekranları: `locationStatus`, `locationSource`, `geocodeMatchLevel`, `locationConfirmedForCurrentAddress`. "Konum onaylandı" rozeti yalnız `locationConfirmedForCurrentAddress === true` iken.
- Public ekranlar: `latitude`/`longitude` `null` olabilir. Yapılandırılmış ama onaysız kayıtta harita yerine mahalle bilgisi gösterilmeli.

## 15.4 Paket 2'de kapatılacak eski parçalar

| Eski parça | Yer | Paket 2 işi |
| ---------- | --- | ----------- |
| Serbest metin `address` ile yayın | ilan/proje formları | Yapılandırılmış adres formu; ardından `LOCATION_PUBLISH_MODE=strict` |
| Formdan doğrudan `latitude`/`longitude` gönderimi | `App.tsx` ilan editörü, `project-editor.tsx` | Kaldırılacak; konum yalnız `PUT …/location` ile |
| Public detayda ham "Konum koordinatları" metni | `App.tsx` public ilan detayı | Harita + onay durumu |
| Eski kayıtların onaysız koordinatlarının public gösterimi | backend `legacy` modu | `strict` modda otomatik kapanır |
| `REQUIRE_STRUCTURED_ADDRESS_FOR_PUBLISH` sabiti | kaldırıldı | Yerine `LOCATION_PUBLISH_MODE` |

`strict` mod kalıcı bir bypass içermez: açıldığında yapılandırılmış adres ve onaylı konum olmadan yayın yapılamaz, doğrudan koordinat yazımı reddedilir.

# 16. Paket 3: Liste / Harita görünümü

Uçlar: `docs/api-endpoints.md` → "Paket 3". Tipler: `docs/frontend-types.ts` (`PropertyMapMarker`, `ProjectMapMarker`, `MapSearchResponse`, `AreaBounds`).

## 16.1 Yerleşim

- `/ilanlar` ve `/konut-projeleri` araç çubuğunda "Liste / Harita" düğmesi vardır (`components/public/view-toggle.tsx`).
- Harita görünümü `components/public/map-results.tsx` dosyasındadır. Leaflet tuvali `components/location/map-search-canvas.tsx` dosyasındadır. İkisi de lazy chunk'tır; liste görünümü Leaflet yüklemez.
- Filtre paneli ve filtre çipleri harita görünümünde de çalışır; aynı filtreler `GET …/map` uçlarına gider.

## 16.2 URL durumu

- `view=map`: harita görünümü. Liste ↔ harita geçişi tarayıcı geçmişine yeni kayıt ekler (geri/ileri çalışır).
- `bbox=batı,güney,doğu,kuzey` veya `center=enlem,boylam&radius=metre`: harita alanı. Harita hareketi `replace` ile yazılır, geçmişi doldurmaz.
- Şehir/ilçe/mahalle filtresi değişince alan parametreleri silinir; harita yeni yerde açılır.

Haritanın açılış sırası:

1. URL'deki alan.
2. İlçe kutusu (mahalle seçiliyse de ilçe), `/locations/area-bounds` ile.
3. Şehir kutusu.
4. Türkiye kutusu ile arama, ardından sonuçların sınırına sığdırma.
5. Sonuç yoksa Türkiye görünümü.

## 16.3 Davranış

- "Harita hareket ettikçe ara" varsayılan açıktır. Hareket bittikten 450 ms sonra arama yapılır. Kapalıyken "Bu bölgede ara" düğmesi çıkar.
- Eski yanıtlar gösterilmez: sorgu anahtarı alana bağlıdır, önceki istek `AbortSignal` ile iptal edilir, yeni yanıt gelene kadar eski işaretçiler kalır.
- İşaretçiler fiyat gösterir: `4,85 Mn TL`, `850.000 TL`, kiralıkta `16.500 TL/ay`. Projelerde `5,1 Mn TL’den`; fiyat yoksa nötr işaretçi.
- Kümeleme ek paket kullanmaz. Ekranda 56 px'ten yakın işaretçiler sayılı baloncuk olur; tıklayınca yakınlaşır. Aynı koordinattaki kayıtlar tek işaretçide sayaçla gösterilir; önizleme kartında kayıtlar arasında gezinilir.
- İşaretçi tıklanınca önizleme kartı açılır ve listedeki satır vurgulanır. Listedeki konum düğmesi haritayı kayda götürür. Üzerine gelme veya odaklanma işaretçiyi vurgular.
- Yarıçap: 500 m / 1 / 3 / 5 / 10 km. Merkez, harita merkezidir; haritaya dokunarak taşınır. Çember çizilir, sonuçlar yakından uzağa sıralanır ve mesafe gösterilir.
- `limited` true ise uyarı çıkar: "Bu alanda N ilan var; haritada M tanesi gösteriliyor…".
- Mock veri modunda harita görünümü "gerçek API" uyarısı gösterir.

## 16.4 Erişilebilirlik ve kota

- İşaretçiler klavyeyle odaklanır ve `title` taşır. Haritanın `aria-label` metni yan listeyi alternatif olarak anar. Sonuç sayısı `aria-live="polite"` ile duyurulur.
- İşaretçiler için geocoding çağrılmaz; koordinatlar API'den gelir. Kart başına harita yoktur. Harita yalnız harita görünümünde yüklenir.
- Karo atıfı (OSM + Geoapify) haritada her zaman görünür.

## 16.5 Konum onayı hata kodları

`LOCATION_PROVINCE_MISMATCH` / `LOCATION_DISTRICT_MISMATCH` (422) konum onay panelinde şu mesajla gösterilir: "Haritada seçtiğiniz konum, adres bilgilerinde belirttiğiniz ilin/ilçenin içinde bulunmuyor…".

# 17. Paket 4: Sertleştirme

## 17.1 Önbellek anahtarları

- Harita sorguları mevcut liste önbelleği önekleriyle başlar: ilan haritası `['properties', 'map', filters, area]`, proje haritası `['pub', 'map', filters, area]`. İlan/proje oluşturma, düzenleme, durum değişikliği, konum onayı ve admin moderasyonu bu önekleri zaten geçersiz kıldığı için harita ayrıca yenilenir; sayfa yenilemek gerekmez.
- Admin profesyonel yüzey moderasyonu (`invalidateAdminProfessionalSurfaces`) artık `'pub'` önekini de geçersiz kılar; askıya alınan firma veya engellenen proje public liste, detay ve haritadan aynı oturumda düşer.
- Tarayıcıda doğrulandı: kullanıcı ilanı "Pasife al" ile kaldırınca public harita yeniden yüklemeden "Bu alanda ilan bulunamadı" gösterdi.

## 17.2 Klavye

- Harita işaretçileri ve küme baloncukları `role="button"` taşır; **Enter** ve **Space** ikisi de etkinleştirir. Leaflet Enter'ı yalnız popup bağlı işaretçilerde işlediği için `map-search-canvas.tsx` (`keyActivates`) iki tuşu da kendisi dinler.
- Klavyeyle açılan önizlemede odak "Önizlemeyi kapat" düğmesine gider; **Escape** veya kapatma düğmesi önizlemeyi kapatır ve odağı açan işaretçiye geri verir. Fareyle açılışta odak taşınmaz.
- Ok tuşları haritayı kaydırır, `+` / `-` yakınlaştırır (Leaflet varsayılanı).

## 17.3 Yoğun alan durumu

`total === 0` ve `totalIsLowerBound === true` ise (tarama bütçesi doldu, eşleşme bulunamadı) durum satırı: "Bu alan bu filtrelerle taranamayacak kadar yoğun; sonuç görmek için yakınlaştırın veya filtreleri daraltın."

## 17.4 Sınır verisi yoksa

Konum onayı `503 LOCATION_VALIDATION_UNAVAILABLE` döndürürse panel sunucunun Türkçe mesajını gösterir ("Konum doğrulama hizmeti şu anda kullanılamıyor…"). Taslak konumsuz kaydedilebilir.

## 17.5 Hazır olma

`GET /health/ready` → `ReadinessReport` (bkz. `frontend-types.ts`). Arayüz bunu kullanmaz; dağıtım ve izleme içindir.

## FAZ 6 Paket 3: Sekmeli detay sayfaları ve deprem analizi arayüzü

- **Sekmeler:** `components/analysis/detail-tabs.tsx` (`DetailTabs`, `useDetailTab`, `openDetailTab`), Radix Tabs üzerine kuruludur (`tablist`/`tab`/`tabpanel`, ok tuşları, Home/End). Etkin sekme `?sekme=` parametresinde tutulur; varsayılan sekmede parametre yazılmaz. Etkin olmayan sekmelerin içeriği DOM'a bağlanmaz, bu yüzden istek de atmaz.
  - İlan (`/ilan/:id`): `ozellikler` (varsayılan), `konum`, `aciklama`, `deprem`, `guvenli-muhit`.
  - Proje (`/konut-projesi/:id`): `proje` (varsayılan), `konut-tipleri`, `olanaklar`, `konum`, `deprem`, `guvenli-muhit`.
- **Sağ kart etiketleri:** `analysis-summary-labels.tsx`. "Deprem tehlikesi" etiketi yalnız özet ucunu (`GET …/earthquake-analysis`) çağırır. Sonuç yalnız `COMPLETED`/`PARTIAL`, `fresh=true` ve skor+sınıf varsa gösterilir; diğer durumlar nötr metindir. Sınıf frontendde hesaplanmaz. "Güvenli Muhit" etiketi FAZ 7'ye kadar gri "Analiz henüz mevcut değil" gösterir. Etikete tıklamak ilgili sekmeyi açar, sekme alanına kaydırır ve sekme düğmesine odaklanır.
- **Deprem sekmesi:** `earthquake-analysis-tab.tsx` paneli tembel yükler (`earthquake-analysis-panel` parçası; grafikler recharts). Sekme açılınca `…/details`, `…/history?radiusKm&years&minMagnitude` ve `…/map` çağrılır. Filtreler URL'de tutulur (`yaricap`, `donem`, `buyukluk`; varsayılan 50/10/3) ve yalnız `history` sorgusunu değiştirir. Metrik kartlar, grafikler ve harita aynı `history` yanıtından beslendiği için aynı kapsamı gösterir. Skor değişmez.
- **Harita:** `EarthquakeAnalysisMap` (`leaflet-maps.tsx` parçası; Konum haritasıyla aynı karo, işaretçi ve `SizeWatcher`). `preferCanvas` kullanır; katman anahtarları faylar ve merkez üsleri içindir. Gizli sekmede başlatılmadığından boyut sorunu oluşmaz.
- **Önbellek:** TanStack Query anahtarı `['earthquake-analysis', viewer, kind, id, lat,lon, …]`. Konum değişince eski analiz başka anahtarda kalır ve gösterilmez. `PENDING`/`RUNNING`/`STALE` iken 5 sn arayla en çok 24 kez yoklanır. 4xx ve 451 yanıtları yeniden denenmez.
- **Admin:** `/admin/deprem-analizi` → `admin-earthquake-analysis.tsx` (FAZ 5'in bağlanmamış eski bileşeninin yerine). Bölümler: kaynak ve sürüm bilgisi (`/hazards/sources`), durum sayımları, filtrelenebilir analiz listesi, satır incelemesi (ortak panel) ve yeniden hesaplama (önce kuru çalıştırma; satır bazında `force`). `admin-earthquake-sync.tsx` dış veri yazdığı için bağlanmadı.

## FAZ 7 Paket 3: Güvenli Muhit API sözleşmesi (Paket 4 için)

Uçlar ve durum tablosu: `docs/api-endpoints.md` → "FAZ 7 Paket 3". Tipler: `docs/frontend-types.ts`. Bu pakette ekran yapılmadı.

**İki ayrı sonuç, iki ayrı gösterim:**

1. `neighborhoodAnalysis`: mahallenin kayıtlı endeksi. Aynı mahalledeki tüm ilanlarda aynıdır.
2. `locationAccessibility`: ilanın kendi koordinatına göre en yakın hizmetler ve 500/1000/2000 m sayıları. Aynı mahallede iki ilanda farklıdır. Tek bir puana çevrilmez; `thresholdsMet` (ör. 13/14) gösterilebilir.

**Kurallar**

- `score === null` iken 0, kırmızı renk veya "düşük" yazmayın. `statusLabel` ve `missingReasons[].label` metinlerini gösterin.
- Sınıf ve etiketleri API'den alın, frontendde hesaplamayın. `score`, `classification` ile birlikte ve yalnız `fresh === true` iken gösterilir.
- `NEIGHBORHOOD_MISMATCH`: iki mahalle adını da (`neighborhood.name` ve `neighborhood.address.name`) belirtin, endeks göstermeyin, yakın hizmetleri gösterin.
- `withinThreshold === null`: "kapsamı doğrulanmadı". "Uzak" demeyin.
- Mesafeler kuş uçuşudur; "yürüme mesafesi" veya dakika yazmayın.
- `disclaimer` ve `metadata.attributions` panelde görünür olmalı.
- `profile` deneyseldir: yalnız admin ekranında veya "deneysel" etiketiyle kullanın; puan, sıralama veya güvenlik sınıfı gibi sunmayın.
- `demographics` ve `environmentalRisks` için grafik yapmayın; `reason` metnini "veri mevcut değil" kartında gösterin.
- `451`: "yayın izni bulunmuyor" durumu; yeniden denemeyin.

**İstek düzeni**

- Fiyat kartı etiketi ve sekme aynı ucu (`GET …/properties/:id`) kullanabilir (~19 KB). Önerilen anahtar: `['neighborhood-analysis', viewer, kind, id, lat, lon]`.
- Harita ve filtreler `…/services` ucunu çağırır; filtre değişince endeks değişmez. Metrik, liste ve harita aynı yanıttan beslenmelidir.
- Yakın hizmet kartından haritaya geçerken `scoringType` kullanın (kart ve harita aynı sayıyı verir).
- `total > returned` ise "ilk N kayıt" uyarısı gösterin.
- `status: COMPUTING` iken `…/status` ucunu yoklayın; `STALE` mahalle endeksi yoklamayla düzelmez, admin yeniden hesaplaması gerekir.

**Paket 4 ekranları ve uçları**

| Ekran | Uç |
|---|---|
| İlan "Güvenli Muhit" sekmesi | `GET …/properties/:id` |
| Proje "Güvenli Muhit" sekmesi | `GET …/projects/:id` |
| Fiyat kartındaki etiket | Aynı uç: `status`, `score`, `classification` |
| Beş kategori kartı | `neighborhoodAnalysis.categories` |
| İki eksik kategori kartı | `demographics`, `environmentalRisks` |
| Yakın hizmetler haritası | `GET …/services` |
| Filtreler ve grafikler | `…/services` `counts`, `radiusSummaries`, `categories[].services` |
| Admin haritası (204 poligon) | `GET …/boundaries` (tek istek, önbelleğe alın) |
| Admin liste, detay, kapsam | `GET …/admin/neighborhoods`, `…/:id`, `…/admin/summary` |
| Admin yeniden hesaplama | `POST …/admin/recompute` (`dryRun` → onay → başlat), `GET …/admin/recompute` ile izleme |
## FAZ 7 Paket 4: Güvenli Muhit arayüzü

- `useNeighborhoodAnalysis` (etiket ve sekme ortak sorgu), `useNearbyServices` (yalnız sekme açıkken): `hooks/use-neighborhood-analysis.ts`.
- Durumdan metne tek çeviri yeri: `components/analysis/neighborhood-presentation.ts` → `neighborhoodView()`.
- Sekme `NeighborhoodAnalysisTab`, harita `NeighborhoodServicesMap`; ikisi de tembel yüklenir. Kategori görünümü (`CategoryScores`) kamu ve yönetimde ortaktır.
- URL: `?sekme=guvenli-muhit&muhit-yaricap=500|2000&muhit-kategori=<KEY>`; varsayılan 1 km ve tüm kategoriler URL'ye yazılmaz.
- Yönetim: `/admin/guvenli-muhit`. Yeniden hesaplama `dryRun` → onay → ilerleme; iş bitince ilgili sorgular yenilenir.
- Kurulum ve işletim: `docs/GUVENLI-MUHIT-KURULUM-VE-ISLETIM.md`.
