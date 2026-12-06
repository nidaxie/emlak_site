# Public firma vitrini sözleşmesi

FAZ 4.2.3 backend sözleşmesi, FAZ 4.2.4 public firma sayfası ve FAZ 4.2.5 profil yönetim ekranı. Yönetim arayüzü aşağıdaki mevcut endpointleri kullanır.

Mevcut `AgentProfile` kaydı genişletildi. Yeni bir emlakçı tablosu veya dosya sistemi yoktur.

## Veri modeli

`agent_profiles` üzerine eklenen alanlar:

| Alan | Anlam |
| --- | --- |
| `showcaseDescription` | Kısa vitrin açıklaması. En fazla 180 karakter. Boş olabilir. |
| `description` | Mevcut detaylı firma açıklaması. Değişmeden durur. |
| `showWhatsapp` | Firma telefonunun WhatsApp olarak gösterilme tercihi. Varsayılan `false`. Telefonun WhatsApp'a uygun olduğu varsayılmaz. |
| `coverFileId` | Tek geçerli kapak dosyası. Logo `logoFileId` alanından bağımsızdır. |

`agent_showcase_properties` firmanın kendi vitrin seçimidir. Site genelindeki ilan sırasından bağımsızdır. En fazla dört satır, `sortOrder` 1'den başlar. Aynı ilan bir profilde bir kez durabilir.

Migration: `20261203223000_agent_storefront`. Mevcut slug, firma adı, vergi numarası, şehir ve ilçe metinleri değiştirilmez. Yeni açıklama veya kapak uydurulmaz.

## Public liste

`GET /api/v1/agents`

Kimlik doğrulama gerekmez.

Görünen firmalar:

- `AgentProfile.isActive = true`
- bağlı `User.isActive = true`

Yayında ilanı olmayan firma da listelenir.

### Sorgu

| Parametre | Kural |
| --- | --- |
| `search` | Yalnız firma adında, büyük/küçük harf duyarsız `contains`. En fazla 120 karakter. Vergi numarası, e-posta ve kişisel ad aranmaz. |
| `city` | Lokasyon kataloğundaki şehirle büyük/küçük harf duyarsız eşleşir. Profildeki şehir metni de aynı şekilde eşleşir. `Konya` ile `konya` aynı filtredir. Farklı yazımlar birleştirilmez. |
| `district` | Şehir zorunludur. İlçe, seçilen şehrin kataloğundaki ilçeyle büyük/küçük harf duyarsız eşleşmelidir. |
| `sort` | `newest` (varsayılan), `name_asc`, `name_desc`, `listings`. |
| `page` | Varsayılan 1. |
| `limit` | Varsayılan 12. En fazla 100. |

İlçe şehir olmadan gönderilirse 400 `City is required when district is set`. Katalogda olmayan şehir veya o şehre ait olmayan ilçe boş sayfa döner. Geçersiz `sort`, `page` veya `limit` 400 döner.

`listings` sıralaması, o firmanın public görünür ilan sayısına göredir: `ACTIVE`, `moderationStatus = ALLOWED`, silinmemiş, `sellerType = AGENT`. Eşit sayıda ilanda `createdAt` azalan, sonra `id` azalan sıra kullanılır. Diğer sıralarda da `id` ikincil anahtardır. Sıralama veritabanında, sayfanın tamamı üzerinde yapılır.

Yanıt mevcut sayfalama şeklindedir: `items`, `page`, `limit`, `total`. `total` filtrelenmiş firma sayısıdır.

### Kart

```json
{
  "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "slug": "ornek-emlak",
  "companyName": "Örnek Emlak",
  "logoUrl": "/api/v1/files/...",
  "coverUrl": null,
  "city": "Konya",
  "district": "Selçuklu",
  "summary": "Kısa vitrin açıklaması"
}
```

`summary`, `showcaseDescription` doluysa odur. Değilse detaylı açıklamanın ilk 180 karakteridir. İkisi de yoksa `null` olur. Sahte tanıtım metni üretilmez.

Kartta ilan sayısı, satış, kiralama veya moderasyon bilgisi yoktur. `listings` sıralaması bu sayıyı hesaplar ama yanıtta göstermez.

## Public detay

`GET /api/v1/agents/:slug`

Aktif profil ve aktif hesap yoksa 404 `Agent profile not found`.

```json
{
  "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "slug": "ornek-emlak",
  "companyName": "Örnek Emlak",
  "logoUrl": null,
  "coverUrl": null,
  "showcaseDescription": null,
  "description": "Detaylı firma açıklaması",
  "city": "Konya",
  "district": "Selçuklu",
  "address": "Merkez Mahallesi 1",
  "phone": "+905551110000",
  "email": "ofis@ornek.test",
  "showWhatsapp": false,
  "createdAt": "2026-01-15T09:00:00.000Z",
  "statistics": {
    "published": 4,
    "sold": 1,
    "rented": 2,
    "portfolio": 7
  }
}
```

`phone`, `email` ve `address` firma alanlarıdır. Kullanıcı hesabının kişisel iletişim bilgisi yazılmaz. `createdAt` YUVA'ya katılım tarihidir; firmanın kuruluş tarihi veya deneyim süresi değildir.

Vergi numarası, kimlik numarası, başvuru belgesi, storage path, audit ve moderasyon gerekçesi yoktur.

### İstatistikler

Sayaçlar firmanın bütün ilanları üzerinden, sayfadaki ilanlardan değil, hesaplanır. Emlakçı bu sayıları düzenleyemez.

| Alan | Kapsam |
| --- | --- |
| `published` | Merkezi public görünürlük: `ACTIVE`, `ALLOWED`, silinmemiş, aktif profil, aktif hesap. Yalnız `ACTIVE` sayılmaz. |
| `sold` | `SOLD`, `ALLOWED`, silinmemiş profesyonel ilan. `BLOCKED` kayıt girmez. |
| `rented` | `RENTED`, `ALLOWED`, silinmemiş profesyonel ilan. `BLOCKED` kayıt girmez. |
| `portfolio` | `published + sold + rented` |

`DRAFT`, `INACTIVE`, `BLOCKED` ve silinmiş kayıtlar portföye girmez.

`SOLD` ve `RENTED` emlakçının ilan durumudur. Doğrulanmış tapu, sözleşme veya platform satışı değildir. Ayrı bir tarihsel işlem tablosu yoktur. İlan yeniden `ACTIVE` olunca ilgili sayıdan çıkar. Aynı ilanın durumu bir kez sayılır; tekrar tekrar `SOLD` yapılması mükerrer istatistik üretmez.

Emlakçı panelindeki `GET /properties/me/summary` `total` alanı taslak, pasif ve engelli ilanları da kapsar. Public `portfolio` ile aynı sayı değildir.

## Kapak fotoğrafı

`POST /api/v1/agents/me/cover` multipart alan adı `file`. Yalnız oturumdaki `AGENT` ve aktif profil. Başka `agentProfileId` kabul edilmez. `USER` 403 alır.

Kurallar logo ile aynı dosya politikasını kullanır:

- JPEG, PNG, WebP. İçerik imzası doğrulanır.
- En fazla 5 MB.
- Önerilen oran 16:5 ve çözünürlük 1600×500'tür. Zorunlu değildir.
- Geçersiz içerik 415 `Unsupported file type`. Boyut aşımı 413.

Yeni dosya önce kaydedilir. Veritabanı bağlantısı ancak ondan sonra değişir. İşlem başarısız olursa yeni dosya atılır ve eski kapak durur. Eski dosya, yenisi bağlandıktan sonra mevcut soft-delete ve storage cleanup ile kaldırılır.

`DELETE /api/v1/agents/me/cover` kapağı kaldırır ve logoya dokunmaz. Kapak yoksa `{ "coverUrl": null }` döner.

Sahip, mevcut kapağı `GET /api/v1/agents/me/files/:fileId` ile okur. Bu yol mevcut logoyu da okumaya devam eder. Askıdaki profil salt okumayı kapatmaz. `Cache-Control: private, no-store`.

Public `GET /api/v1/files/:id` kapağı yalnız dosya silinmemişse, kategori `AGENT_COVER` ise, dosya o profilin güncel kapağıysa, profil aktifse ve hesap aktifse verir. Askı veya pasif hesap 404 `File not found` döner. Storage path yanıtta yoktur.

## Profil güncelleme

`PATCH /api/v1/agents/me` mevcut alanlara ek olarak `showcaseDescription` ve `showWhatsapp` kabul eder. Kısa açıklama en fazla 180 karakterdir; boş metin `null` olur.

Slug, vergi numarası, şehir, ilçe ve `isActive` hâlâ değişmez. Firma adı mevcut kuralıyla değişebilir.

## Vitrin seçimi

Yönetim, aktif emlakçının kendi profilidir.

`PUT /api/v1/agents/me/showcase`

```json
{ "propertyIds": ["...", "..."] }
```

- En fazla dört UUID.
- Aynı UUID iki kez gönderilemez. 400.
- Beşinci ilan 400.
- İlan emlakçıya ait, silinmemiş ve o anda public görünür olmalıdır. Aksi halde 404 `Property not found`.
- Dizi sırası `sortOrder` olur. Boş dizi seçimi temizler.
- Profil satırı kilitlenir. Eşzamanlı istekler dört sınırını aşamaz.

`DELETE /api/v1/agents/me/showcase/:propertyId` seçimi kaldırır ve kalan sırayı sıkıştırır.

`GET /api/v1/agents/me/showcase` askıdaki profilde de okunur.

```json
{
  "items": [
    {
      "propertyId": "...",
      "sortOrder": 1,
      "publiclyVisible": false,
      "title": "Örnek ilan",
      "status": "INACTIVE",
      "moderationStatus": "ALLOWED"
    }
  ]
}
```

İlan sonradan pasif, satılmış, kiralanmış, engelli veya silinmiş olursa satır durur ve `publiclyVisible` false olur. Sahip bunu görüp seçimi kaldırabilir.

`GET /api/v1/agents/:slug/showcase` yalnız hâlâ public olan ilanları `PropertyCard` olarak ve kayıtlı sırayla döner. Ayrı bir görünürlük kuralı yoktur. Giriş yapmış kullanıcının `isFavorite` değeri korunur. Kimliksiz istekte `isFavorite` false olur.

## Firma portföyü

`GET /api/v1/agents/:slug/properties`

Mevcut public ilan sorgusu kullanılır. İkinci bir filtre motoru yoktur. Sorgu çözülen profile kilitlenir.

Desteklenen parametreler `GET /properties` ile aynıdır: `search`, `listingType`, `propertyType`, `city`, `district`, `neighborhood`, `minPrice`, `maxPrice`, `rooms`, `livingRooms`, `minArea`, `maxArea`, `sort`, `page`, `limit`.

`sort` değerleri `newest` (varsayılan), `oldest`, `price_asc` ve `price_desc` dir. `oldest` oluşturulma zamanına göre artan sıradır. Aynı değer genel public ilan listesinde de geçerlidir. `/ilanlar` ekranı kendi sıralama menüsünü değiştirmez.

`search` başlıkta büyük/küçük harf duyarsız arar ve genel ilan listesinde de isteğe bağlıdır.

`DRAFT`, `INACTIVE`, `SOLD`, `RENTED`, `BLOCKED` ve silinmiş ilanlar gelmez. Yanıt `PropertyCard` sayfasıdır.

## Hatalar

| Durum | Yanıt |
| --- | --- |
| Bilinmeyen veya gizli firma | 404 `Agent profile not found` |
| İlçe var, şehir yok | 400 `City is required when district is set` |
| Geçersiz sayfa, limit veya sıralama | 400 |
| Boş profil güncellemesi | 400 `No fields to update` |
| Askıdayken yazma | 403 `Agent profile is inactive` |
| `USER` yönetim isteği | 403 |
| Oturumsuz yönetim isteği | 401 |
| Vitrin ilanı uygun değil | 404 `Property not found` |
| Beşten fazla veya tekrarlayan vitrin ilanı | 400 |
| Kapak tipi geçersiz | 415 `Unsupported file type` |
| Kapak 5 MB üzerinde | 413 |

## Önbellek

Public liste anahtarı `['public-agents', query]` şeklindedir. Firma detayı `['agent', slug]`, vitrin `['agent-showcase', slug]`, firma portföyü `['agent-properties', slug, query]` anahtarındadır. Liste ve firma sayfası, her kart için ayrı detay isteği yapmaz.

İlan yayınlama, durum, moderasyon ve emlakçı profili, logo veya kapak güncellemesinden sonra `public-agents`, `agent`, `agent-properties` ve `agent-showcase` sorguları geçersiz kılınır. Firma adı ve logo ayrıca public ilan listesi ile ilan detay önbelleğini de geçersiz kılar. Vitrin kaydı `agent-me-showcase`, ilgili `agent` ve `agent-showcase` anahtarlarını geçersiz kılar; bütün sorgu önbelleği temizlenmez. Favori değişimi aynı ilanın vitrin ve portföy kartlarındaki `isFavorite` değerini birlikte günceller. Başarısız mutation önbelleği başarılı sonuçla değiştirmez.

## Public firma sayfası

Route `PublicLayout` içinde `/emlakci/:slug` olarak kalır. Sayfa `GET /agents/:slug` ile açılır. Sekme ve portföy filtreleri URL'dedir.

| Adres | İçerik |
| --- | --- |
| `/emlakci/:slug` | Firma Vitrini. Kapak, kimlik, istatistik ve vitrin aynı kalır. |
| `/emlakci/:slug?tab=ilanlar` | Firmanın public ilanları. `GET /agents/:slug/properties`. |
| `/emlakci/:slug?tab=hakkimizda` | Detaylı açıklama ve public iletişim. |

Geçersiz `tab` değeri vitrine döner. Sekme değişimi firma detayını yeniden istemez. Vitrin sorguları yalnız vitrin sekmesinde, portföy sorgusu yalnız ilanlar sekmesinde çalışır.

Kapak `coverUrl` public dosya adresinden, logo `logoUrl` adresinden yüklenir. Eksik veya hatalı görsel marka rengi ya da firma baş harfleriyle değiştirilir. Logo kapak yerine kullanılmaz.

Kimlik alanı firma adını H1 yapar. Konum profilin şehir ve ilçesidir. Üyelik metni `createdAt` ay ve yılıdır; kuruluş tarihi değildir. Kısa metin `showcaseDescription`, yoksa `description` alanının ilk 180 karakteridir. İkisi de yoksa metin üretilmez.

Telefon, e-posta ve WhatsApp yalnız public profil alanlarından gelir. WhatsApp `showWhatsapp` doğruysa ve telefon Türkiye cep numarasına (`905…`, 12 hane) dönüyorsa açılır. Paylaşım kanonik `/emlakci/:slug` adresini kullanır. Web Share iptali başarı sayılmaz. Kopyalama hatası başarı bildirimi göstermez.

Dört istatistik `statistics.portfolio`, `published`, `sold` ve `rented` alanlarıdır. `/emlakcilar` kartlarına eklenmez. Altındaki metin, sayıların emlakçının işaretlediği satıldı ve kiralandı ilanları olduğunu söyler.

Vitrin `GET /agents/:slug/showcase` sırasını en fazla dört kartla gösterir. Seçim yoksa bölüm gizlenir. Son ilanlar `GET /agents/:slug/properties?sort=newest&limit=6` ile gelir. Tümünü Gör, Satılık ve Kiralık bağlantıları aynı firmanın ilanlar sekmesini açar. Satılık ve kiralık için `listingType=SALE` veya `RENT` yazılır. Sayım uydurulmaz.

İlanlar sekmesi mevcut public ilan kartını, filtre panelini ve sayfalama bileşenini kullanır. Başlık araması URL'de `q`, API'de `search` olur. Sayfa boyutu 12'dir. Filtre değişince sayfa 1'e döner. Şehir değişince ilçe ve mahalle, ilçe değişince mahalle sıfırlanır. Firma ofis şehri ilan filtresine yazılmaz.

Hakkımızda `description` metnini HTML çalıştırmadan gösterir. Adres, public profile `address` alanıdır ve firma iş adresidir. Kullanıcı hesabının adresi değildir. Harita yoktur.

Sayfa başlığı `{firma adı} | YUVA` olur. Meta açıklama kısa firma metninden, kanonik bağlantı `/emlakci/{slug}` adresinden gelir.

## Emlakçı profil yönetimi

Route `/panel/emlakci-profili` korunur. Ekran mevcut endpointleri kullanır. Yeni profil modeli, migration veya logo silme endpointi yoktur.

Üç kayıt birbirinden ayrıdır:

- Firma adı, kısa açıklama, detaylı açıklama, telefon, e-posta, `showWhatsapp` ve açık adres `Değişiklikleri Kaydet` ile `PATCH /agents/me` olur. Başarılı yanıt formu günceller. Değişiklik yoksa veya form geçersizse düğme pasiftir. Vazgeç yalnız bu formu son başarılı profile döndürür.
- Kapak ve logo önce seçilir ve önizlenir. Yükleme düğmesi `POST /agents/me/cover` veya `POST /agents/me/logo` çağırır. İkisi de JPEG, PNG, WebP ve en fazla 5 MB ister. 1600 × 500 öneridir, minimum boyut değildir. Kapak kaldırma onaydan sonra `DELETE /agents/me/cover` olur ve logoyu değiştirmez. Logo silme endpointi yoktur; logo yalnız yeni dosyayla değişir. Başarısız yükleme mevcut dosyayı düşürmez. Bu işlemler anında kalıcıdır ve Vazgeç ile geri alınmaz.
- Vitrin seçimi ve sırası yerel taslaktır. `Vitrini Kaydet` `PUT /agents/me/showcase` gövdesine `{ "propertyIds": [...] }` yazar. Sıra dizi sırasıdır. Boş dizi seçimi temizler. Sayacın `n / 4` değeri kayıtlı seçim sayısıdır, public görünen sayı değildir.

`GET /agents/me/showcase` fiyat ve kapak döndürmez. Yönetim satırı fiyat ve ilan kapağını `GET /properties/me/:id` ile okur. Kapak yoksa yer tutucu kullanılır; firma logosu ilan görseli yapılmaz. Seçim modalı `GET /properties/me?publiclyVisible=true` ile arar ve sayfalar. İptal, kayıtlı vitrini değiştirmez.

Public görünürlüğünü kaybetmiş eski seçim listede kalır ve “Bu ilan şu anda public vitrininizde gösterilmiyor.” notunu taşır. `PUT` böyle bir ilanı 404 ile reddettiği için sıra kaydı, bu ilan dururken kapalıdır. Kaldırma `DELETE /agents/me/showcase/:propertyId` ile hemen kalıcıdır. Ekran bu ilanı kendiliğinden silmez veya yerine başka ilan seçmez. İlan yeniden public görünür olursa mevcut seçim ilişkisi public vitrinde yine görünür.

WhatsApp butonu public sayfada `showWhatsapp` açıksa ve telefon Türkiye cep formatına (`905…`, 12 hane) normalize edilebiliyorsa görünür. Sabit telefon reddedilmez ve buton üretmez. Tercih, telefon değişince kendiliğinden değişmez.

Public bağlantı `window.location.origin + /emlakci/:slug` olur. Profil public görünür değilse bağlantı aktif gösterilmez. Kopyalama başarısız olursa başarı mesajı yoktur. Şehir, ilçe, vergi numarası ve slug salt okunurdur. Firma adı slug’ı değiştirmez. E-posta ve açık adres veritabanında zorunlu olduğu için bu formda temizlenerek boş bırakılamaz. Kısa ve detaylı açıklama boş kaydedilebilir; boş kısa açıklama `null` olur.

Kapak ve logo panelde `/api/v1/agents/me/files/:fileId` üzerinden authenticated blob ile okunur. Public sayfalar `/api/v1/files/:id` kullanır. Yükleme yanıtındaki public adres, panel önbelleğinde sahip adresine çevrilir.

Kaydedilmemiş firma formu, vitrin taslağı veya henüz yüklenmemiş görsel seçimi varken mevcut çıkış uyarısı açılır. Uyarı, hangi bölümün kaydedileceğini yazar. Yüklenmemiş görsel bu kayıtla yüklenmez. Kayıt hatasında sayfa terk edilmez. Başarılı ve zaten kalıcı kapak veya logo, kaydedilmemiş değişiklik sayılmaz. Oturum değişince form, vitrin taslağı, önizleme adresleri ve sahip profil sorguları temizlenir. Gecikmiş yanıt, isteğin başladığı kullanıcı değişmişse önbelleğe yazılmaz.
