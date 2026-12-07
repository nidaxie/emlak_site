# Admin audit yönetimi sözleşmesi

Bu sözleşme FAZ 3.6.2 ekranı için salt okunur audit API'sini tanımlar. Kayıtlar append-only kalır. Yeni tablo ve migration yoktur. Mevcut `managementEvents` yanıtları değişmez.

Aktör ve hedef alanları işlemin yapıldığı andaki kopya değildir. Bunlar okuma anındaki güncel kayıtlardır. Kayıt silinmiş veya bulunamıyorsa audit satırı durur; ad alanları boş ve `found` false olur.

## Yetki

Üç endpoint de `JwtAuthGuard` ve `RolesGuard` altındadır. Yalnız aktif `ADMIN` okur.

| Çağıran | Sonuç |
| --- | --- |
| Anonymous | 401 |
| `USER` | 403 |
| `AGENT` | 403 |
| Pasif `ADMIN` | 401 |
| Aktif `ADMIN` | 200 |

`PATCH` ve `DELETE` route'u yoktur. Veritabanı trigger'ı `audit_logs` üzerinde `UPDATE` ve `DELETE` işlemini `audit_logs are immutable` ile reddeder.

## Liste

```text
GET /api/v1/admin/audit-logs
```

Sıra `createdAt DESC, id DESC`. Sayfalama veritabanında uygulanır. Varsayılan `page=1`, `limit=20`, üst sınır `100`.

| Parametre | Davranış |
| --- | --- |
| `search` | 1–120 karakter. Aktör adı, hedef adı, gerekçe ve UUID |
| `action` | `AuditAction` enum değeri |
| `module` | `USER`, `AGENT` veya `PROPERTY` |
| `actorUserId` | UUID |
| `entityType` | 1–80 karakter. Doğrudan eşleşme |
| `entityId` | UUID. Doğrudan eşleşme |
| `includeRelated` | `true` veya `false`. Varsayılan kapalı |
| `reason` | 1–500 karakter. Metadata `reason` içinde, büyük küçük harf duyarlı |
| `createdFrom` | UTC gün başı veya tam zaman |
| `createdTo` | UTC gün sonu veya tam zaman |
| `page`, `limit` | Sayfalama |

Tarih sınırlarından biri verilebilir. Ters aralık `400` döner. Boş arama bütün kayıtları döndürmez; eşleşme yoksa sayfa boştur.

`search` ad ve unvanlarda büyük küçük harf duyarsızdır. İki, üç veya dört kelime, ad ve soyad bölmeleri olarak da denenir. Gerekçe araması metadata `reason` alanındadır ve büyük küçük harf duyarlıdır. Tam UUID aktör veya hedef kimliği olarak eşleşir. İlişki aramaları toplu yapılır ve tür başına en fazla 50 kimlik okunur.

Modüller çift sayılmaz:

| Modül | `entityType` |
| --- | --- |
| `USER` | `USER` |
| `AGENT` | `AGENT_PROFILE`, `AGENT_APPLICATION`, `AGENT_APPLICATION_DOCUMENT` |
| `PROPERTY` | `PROPERTY`, `PROPERTY_IMAGE` |

Bilinmeyen tür summary içinde `other` olur.

### Doğrudan ve ilişkili geçmiş

`includeRelated` kapalıyken `entityType` ve `entityId` yalnız o satırları döner. Mevcut kullanıcı, emlakçı, başvuru ve ilan bağlantıları bu yüzden aynı sonucu verir.

`includeRelated=true` yalnız iki türde ve her iki kimlik de varken genişler:

- `PROPERTY`: aynı ilanın `PROPERTY` kayıtları ve metadata `propertyId` değeri bu ilan olan `PROPERTY_IMAGE` kayıtları.
- `AGENT_APPLICATION`: aynı başvurunun kayıtları ve güncel `applicationId` foreign key'i bu başvuru olan belge kayıtları.

Başka ilanın veya başvurunun kayıtları karışmaz. Aynı satır iki kez dönmez. Eski satırlara eksik `propertyId` yazılmaz. Belge satırı silinmişse foreign key kalmadığı için ilişki uydurulmaz.

FAZ 3.6.2 bağlantıları:

```text
/admin/audit-logs?entityType=USER&entityId={userId}
/admin/audit-logs?entityType=AGENT_PROFILE&entityId={profileId}
/admin/audit-logs?entityType=AGENT_APPLICATION&entityId={applicationId}&includeRelated=true
/admin/audit-logs?entityType=PROPERTY&entityId={propertyId}&includeRelated=true
```

İlk istekte URL filtresinin ekranda uygulanması FAZ 3.6.2 işidir. Backend ilk istekte query'yi uygular.

## Liste ve detay kaydı

```text
GET /api/v1/admin/audit-logs/:id
```

Geçersiz UUID `400`, olmayan kayıt `404` döner. Gövde liste öğesiyle aynıdır.

Eski alanlar durur: `id`, `actorUserId`, `action`, `entityType`, `entityId`, `metadata`, `createdAt`.

Ek alanlar:

```json
{
  "module": "PROPERTY",
  "actor": {
    "id": "uuid",
    "firstName": "Ada",
    "lastName": "Yilmaz",
    "role": "ADMIN",
    "isActive": true,
    "found": true
  },
  "target": {
    "found": true,
    "deleted": false,
    "label": "Manzara Daire",
    "documentType": null,
    "property": { "id": "uuid", "title": "Manzara Daire", "found": true, "deleted": false },
    "application": null
  },
  "reason": "Yayin engeli",
  "changes": [
    { "field": "moderationStatus", "previous": "ALLOWED", "next": "BLOCKED" }
  ],
  "related": { "propertyId": "uuid", "applicationId": null }
}
```

Hedef etiketi türe göredir:

| Tür | Etiket |
| --- | --- |
| `USER` | Güncel ad soyad |
| `AGENT_PROFILE` | Güncel firma adı |
| `AGENT_APPLICATION` | Güncel firma adı |
| `AGENT_APPLICATION_DOCUMENT` | Güncel başvuru firma adı ve belge türü |
| `PROPERTY` | Güncel ilan başlığı. Soft-delete satırı `deleted: true` ile durur |
| `PROPERTY_IMAGE` | İlgili ilanın güncel başlığı |

Belge türü metadata `documentType` doluysa oradan, değilse güncel belge satırından okunur. İkisi de yoksa `null` olur. İlan görselinde `propertyId` önce kayıtlı metadata'dan, metadata yoksa ve görsel satırı duruyorsa görselin foreign key'inden alınır.

`reason` yalnız metadata içinde boş olmayan `reason` string'idir. Yoksa `null` olur. `changes` yalnız iki değer de kayıtlıysa döner: `previousModerationStatus` / `nextModerationStatus` veya `previousIsActive` / `nextIsActive`. Tek taraf varsa değişiklik uydurulmaz.

`metadata` içindeki diğer kayıtlı alanlar durur. Anahtar adında `password`, `passwordhash`, `refreshtoken`, `token`, `secret`, `storagekey`, `hash` veya `path` geçen alanlar, iç içe nesnelerde de, okuma yanıtından çıkar. Bu projection action bazlı ayrı bir allowlist değildir; aynı yasak küme bütün action'lara uygulanır.

## Summary

```text
GET /api/v1/admin/audit-logs/summary
```

Kartlar liste filtresinden ve summary tarih parametresinden bağımsızdır. Yalnız gerçek audit satırları sayılır.

| Alan | Anlam |
| --- | --- |
| `total` | Bütün kayıtlar |
| `today` | Bugünün UTC başlangıcından şimdiye |
| `last7Days` | Bugünün UTC başlangıcından altı gün önce, şimdiye |
| `modules` | `USER`, `AGENT`, `PROPERTY`, `other`. Toplamları `total` |
| `actions` | `{ action, count }`, sayıya göre azalan. Toplamları `total` |
| `actors.items` | En çok işlem yapan 10 aktör. Güncel ad, rol, `isActive`, `found`, `count` |
| `actors.otherCount` | İlk 10 dışındaki işlem sayısı. `items` toplamı ile birlikte `total` |
| `created` | Tarih serisi veya `null` |

`createdFrom`, `createdTo` ve `bucket` birlikte verilmezse `created` null'dur. Biri eksikse veya aralık tersse `400` döner. `bucket` `day` veya `month` olur. Gün serisi 366 kovayı, ay serisi 36 kovayı aşamaz. Seri `{ from, to, bucket, total, points: [{ bucketStart, count }] }` şeklindedir. Boş kovalar 0 ile doldurulur. Seri toplamı kart `total` değerini değiştirmez.

Önerilen ekran aralıkları son 7, 30 ve 90 gün, son 12 ay ve özel aralıktır. Bunlar mevcut UTC `createdFrom` / `createdTo` / `bucket` sözleşmesiyle kurulur.

## Korunan davranış

- `AuditService.record` ve iş transaction'ları değişmedi.
- `managementEvents` seçimi ve yanıtı değişmedi. İlan detayındaki son 10 kayıt görsel silmeyi kendi sorgusuyla getirmeye devam eder.
- Legacy `DELETE /admin/properties/:id/images/:imageId` gerekçe ister. Audit metadata `propertyId` ve `reason` taşır. Depolama `discard` commit sonrasındadır.
- Audit geçmişi yeniden yazılmaz.
