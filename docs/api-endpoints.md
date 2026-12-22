# API endpoint referansı

Tüm path'ler `/api/v1` altındadır. Ayrıntılı akış, örnek JSON ve kurallar `docs/frontend-integration.md` içindedir. Tipler `docs/frontend-types.ts` içindedir.

Auth sütunu:

- `Yok`: token gerekmez
- `Opsiyonel`: Bearer yoksa anonim devam eder, varsa doğrulanır
- `Bearer`: `Authorization: Bearer <accessToken>`
- `Cookie`: HttpOnly `refresh_token`, `credentials: 'include'` ve eşleşen `Origin`

## Health

| Method | Path      | Auth | Role | Request | Response         | Purpose                    |
| ------ | --------- | ---- | ---- | ------- | ---------------- | -------------------------- |
| GET    | `/health` | Yok  | —    | —       | `HealthResponse` | API, PostgreSQL ve PostGIS |
| GET    | `/health/ready` | Yok | — | — | `ReadinessReport` | Hazır olma: veritabanı, PostGIS ve konum sınır verisi (Paket 4) |

## Auth

| Method | Path             | Auth               | Role | Request           | Response          | Purpose                            |
| ------ | ---------------- | ------------------ | ---- | ----------------- | ----------------- | ---------------------------------- |
| POST   | `/auth/register` | Yok                | —    | `RegisterRequest` | `AuthUser`, 201   | Hesap açar                         |
| POST   | `/auth/login`    | Cookie için Origin | —    | `LoginRequest`    | `LoginResponse`   | Access token ve refresh cookie     |
| POST   | `/auth/refresh`  | Cookie + Origin    | —    | —                 | `RefreshResponse` | Access token yeniler, cookie döner |
| POST   | `/auth/logout`   | Cookie + Origin    | —    | —                 | `LogoutResponse`  | Oturumu kapatır, cookie siler      |

## Users

| Method | Path        | Auth   | Role        | Request                    | Response      | Purpose            |
| ------ | ----------- | ------ | ----------- | -------------------------- | ------------- | ------------------ |
| GET    | `/users/me` | Bearer | Aktif hesap | —                          | `UserProfile` | Oturumdaki profil  |
| PATCH  | `/users/me` | Bearer | Aktif hesap | `UpdateUserProfileRequest` | `UserProfile` | Ad, soyad, telefon |

## Favorites

| Method | Path                     | Auth   | Role        | Request         | Response                        | Purpose            |
| ------ | ------------------------ | ------ | ----------- | --------------- | ------------------------------- | ------------------ |
| GET    | `/favorites`             | Bearer | Aktif hesap | `page`, `limit` | `FavoriteListResponse`          | Görünür favoriler  |
| POST   | `/favorites/:propertyId` | Bearer | Aktif hesap | —               | `FavoriteMutationResponse`, 200 | Idempotent ekleme  |
| DELETE | `/favorites/:propertyId` | Bearer | Aktif hesap | —               | `FavoriteRemovalResponse`, 200  | Idempotent çıkarma |

## Locations

| Method | Path                                             | Auth | Role | Request | Response         | Purpose    |
| ------ | ------------------------------------------------ | ---- | ---- | ------- | ---------------- | ---------- |
| GET    | `/locations/cities`                              | Yok  | —    | —       | `City[]`         | İller      |
| GET    | `/locations/cities/:cityId/districts`            | Yok  | —    | —       | `District[]`     | İlçeler    |
| GET    | `/locations/districts/:districtId/neighborhoods` | Yok  | —    | —       | `Neighborhood[]` | Mahalleler |

FAZ 5.2A: Uçlar yalnız güvenilir katalogdaki kayıtları döner (`sourceId` dolu; iller ayrıca `01`–`81` plaka kodlu). Katalog dışı bir il veya ilçe için alt liste `404` döner. `Neighborhood` yanıtına additive olarak `settlementType` (`NEIGHBORHOOD` / `VILLAGE`), `postalCode` (5 haneli string veya `null`) ve `postalCodeStatus` (`OFFICIAL` / `ESTIMATED` / `DERIVED` veya `null`) eklendi. İlan ve proje yazma uçları katalog dışı veya hiyerarşisi uyuşmayan `cityId` / `districtId` / `neighborhoodId` için `400 Invalid location` döner.

## Agent Applications

| Method | Path                                           | Auth   | Role        | Request                          | Response                     | Purpose                     |
| ------ | ---------------------------------------------- | ------ | ----------- | -------------------------------- | ---------------------------- | --------------------------- |
| POST   | `/agent-applications`                          | Bearer | `USER`      | `CreateAgentApplicationRequest`  | `AgentApplication`, 201      | Taslak başvuru              |
| GET    | `/agent-applications/me`                       | Bearer | Aktif hesap | —                                | `AgentApplication`           | Güncel başvuru              |
| PATCH  | `/agent-applications/me`                       | Bearer | Aktif hesap | `UpdateAgentApplicationRequest`  | `AgentApplication`           | Yalnız `DRAFT` güncelleme   |
| POST   | `/agent-applications/me/submit`                | Bearer | `USER`      | —                                | `AgentApplication`, 200      | Taslağı incelemeye gönderir |
| POST   | `/agent-applications/me/revise`                | Bearer | `USER`      | —                                | `AgentApplication`, 200      | `REJECTED` kaydı `DRAFT` yapar |
| POST   | `/agent-applications/me/documents`             | Bearer | `USER`      | multipart `file`, `documentType` | `UploadedAgentDocument`, 201 | Yalnız `DRAFT` iken belge   |
| GET    | `/agent-applications/me/documents`             | Bearer | Aktif hesap | —                                | `AgentApplicationDocument[]` | Güncel başvurunun belgeleri |
| GET    | `/agent-applications/me/documents/:documentId` | Bearer | Sahip       | —                                | dosya akışı                  | Kendi belgesini indirir     |

## Agents

| Method | Path                       | Auth      | Role    | Request                     | Response                          | Purpose                    |
| ------ | -------------------------- | --------- | ------- | --------------------------- | --------------------------------- | -------------------------- |
| GET    | `/agents`                      | Yok       | —       | `PublicAgentListQuery`      | `PaginatedResponse<PublicAgentCard>` | Public emlakçı listesi |
| GET    | `/agents/me`                   | Bearer    | `AGENT` | —                           | `AgentProfile`                    | Kendi profil               |
| GET    | `/agents/me/files/:fileId`     | Bearer    | `AGENT` | —                           | sahip logo veya kapak akışı       | Kendi mevcut logosu veya kapağı |
| PATCH  | `/agents/me`                   | Bearer    | `AGENT` | `UpdateAgentProfileRequest` | `AgentProfile`                    | Profil güncelleme          |
| POST   | `/agents/me/logo`              | Bearer    | `AGENT` | multipart `file`            | `AgentLogoResponse`, 201          | Logo                       |
| POST   | `/agents/me/cover`             | Bearer    | `AGENT` | multipart `file`            | `{ coverUrl }`, 201               | Kapak fotoğrafı            |
| DELETE | `/agents/me/cover`             | Bearer    | `AGENT` | —                           | `{ coverUrl: null }`              | Kapak fotoğrafını kaldırır |
| GET    | `/agents/me/showcase`          | Bearer    | `AGENT` | —                           | sahip vitrin seçimi               | Vitrin yönetimi            |
| PUT    | `/agents/me/showcase`          | Bearer    | `AGENT` | `{ propertyIds }`           | sahip vitrin seçimi               | Vitrin sırasını değiştirir |
| DELETE | `/agents/me/showcase/:propertyId` | Bearer | `AGENT` | —                        | sahip vitrin seçimi               | Vitrinden kaldırır         |
| GET    | `/agents/:slug/properties`     | Opsiyonel | —       | `AgentPropertyListQuery`    | `PaginatedResponse<PropertyCard>` | Emlakçının public ilanları |
| GET    | `/agents/:slug/showcase`       | Opsiyonel | —       | —                           | `{ items: PropertyCard[] }`       | Public vitrin              |
| GET    | `/agents/:slug`                | Yok       | —       | —                           | public firma detayı               | Public profil              |

## Properties

| Method | Path                                    | Auth      | Role    | Request                       | Response                            | Purpose                 |
| ------ | --------------------------------------- | --------- | ------- | ----------------------------- | ----------------------------------- | ----------------------- |
| POST   | `/properties`                           | Bearer    | `AGENT` | `SavePropertyDraftRequest`    | `PropertyRecord`, 201               | Taslak oluşturur veya aynı `clientRequestId` ile günceller |
| POST   | `/properties/:id/publish`               | Bearer    | `AGENT` | —                             | `PropertyRecord`, 201               | Taslağı yayın koşulları sağlanınca `ACTIVE` yapar |
| GET    | `/properties/me`                        | Bearer    | `AGENT` | `MyPropertyListQuery`         | `PaginatedResponse<AgentPropertyListItem>` | Kendi ilanları; arama, görünürlük, engel, sıralama ve sayfalama |
| GET    | `/properties/me/summary`                | Bearer    | `AGENT` | `AgentPortfolioQuery`         | `AgentPortfolioSummary`         | Kendi portföy sayaçları ve isteğe bağlı zaman serisi |
| GET    | `/properties/me/files/:fileId`          | Bearer    | `AGENT` | —                             | sahip dosya akışı                   | Kendi ilan görseli      |
| GET    | `/properties/me/:id`                    | Bearer    | `AGENT` | —                             | `OwnerPropertyDetail`               | Kendi ilan detayı       |
| PATCH  | `/properties/:id`                       | Bearer    | `AGENT` | `UpdatePropertyRequest`       | `PropertyRecord`                    | Kendi ilanını günceller |
| PATCH  | `/properties/:id/status`                | Bearer    | `AGENT` | `UpdatePropertyStatusRequest` | `PropertyRecord`                    | Durum geçişi            |
| DELETE | `/properties/:id`                       | Bearer    | `AGENT` | —                             | `DeletePropertyResponse`            | Soft delete             |
| POST   | `/properties/:id/images`                | Bearer    | `AGENT` | multipart `file`, opsiyonel `clientImageId` | `UploadedPropertyImage`, 201 | Fotoğraf. Aynı `clientImageId` ikinci dosya oluşturmaz |
| PATCH  | `/properties/:id/images/order`          | Bearer    | `AGENT` | `PropertyImageOrderRequest`   | `PropertyImageOrderResponse`        | Sıra                    |
| PATCH  | `/properties/:id/images/:imageId/cover` | Bearer    | `AGENT` | —                             | `PropertyCoverResponse`             | Kapak                   |
| DELETE | `/properties/:id/images/:imageId`       | Bearer    | `AGENT` | —                             | `DeletedPropertyImageResponse`      | Fotoğraf siler          |
| GET    | `/properties`                           | Opsiyonel | —       | `PublicPropertyListQuery`     | `PaginatedResponse<PropertyCard>`   | Public liste            |
| GET    | `/properties/:id`                       | Opsiyonel | —       | —                             | `PropertyDetail`                    | Public detay. Müteahhit/firma ilanında `project` (`id`, `name`, `city`, `district`, `coverImageUrl`) yalnız bağlı proje yayında ise dolu, değilse `null` (proje engeli ilanı gizlemez). Liste yanıtlarında `project` yalnız `id` ve `name` taşır |

## User Properties

| Method | Path                                         | Auth   | Role   | Request                          | Response                                 | Purpose                          |
| ------ | -------------------------------------------- | ------ | ------ | -------------------------------- | ---------------------------------------- | -------------------------------- |
| POST   | `/user-properties`                           | Bearer | `USER` | `SavePropertyDraftRequest`       | `UserPropertyRecord`, 201                | Bireysel taslak oluşturur veya aynı `clientRequestId` ile günceller |
| POST   | `/user-properties/:id/publish`               | Bearer | `USER` | —                                | `UserPropertyRecord`, 201                | Taslağı yayın koşulları sağlanınca `ACTIVE` yapar |
| GET    | `/user-properties/me`                        | Bearer | `USER` | `MyPropertyListQuery`            | `PaginatedResponse<UserPropertyRecord>`  | Kendi bireysel ilanları. `status` yanında `search`, `listingType`, `propertyType`, `city`, `moderationStatus`, `publiclyVisible`, `sort` |
| GET    | `/user-properties/me/summary`                | Bearer | `USER` | —                                | `UserPortfolioSummary`                   | Sahibin silinmemiş ilan sayaçları. Sayfa dilimine bağlı değildir |
| GET    | `/user-properties/me/files/:fileId`          | Bearer | `USER` | —                                | sahip dosya akışı                        | Kendi ilan görseli               |
| GET    | `/user-properties/me/:id`                    | Bearer | `USER` | —                                | `UserPropertyDetail`                     | Kendi bireysel ilan detayı       |
| PATCH  | `/user-properties/:id`                       | Bearer | `USER` | `UpdatePropertyRequest`          | `UserPropertyRecord`                     | Kendi ilanını günceller          |
| PATCH  | `/user-properties/:id/status`                | Bearer | `USER` | `UpdateUserPropertyStatusRequest`| `UserPropertyRecord`                     | `ACTIVE` ↔ `INACTIVE`            |
| DELETE | `/user-properties/:id`                       | Bearer | `USER` | —                                | `DeletePropertyResponse`                 | Soft delete                      |
| POST   | `/user-properties/:id/images`                | Bearer | `USER` | multipart `file`, opsiyonel `clientImageId` | `UploadedPropertyImage`, 201        | Fotoğraf. Aynı `clientImageId` ikinci dosya oluşturmaz |
| PATCH  | `/user-properties/:id/images/order`          | Bearer | `USER` | `PropertyImageOrderRequest`      | `PropertyImageOrderResponse`             | Sıra                             |
| PATCH  | `/user-properties/:id/images/:imageId/cover` | Bearer | `USER` | —                                | `PropertyCoverResponse`                  | Kapak                            |
| DELETE | `/user-properties/:id/images/:imageId`       | Bearer | `USER` | —                                | `DeletedPropertyImageResponse`           | Fotoğraf siler                   |

`AGENT` ve `ADMIN` bu gruba 403 alır. Başka kullanıcının kaydı 404 döner. Public `PropertyCard` ve `PropertyDetail` `sellerType` taşır.

## Files

| Method | Path         | Auth | Role | Request | Response           | Purpose                |
| ------ | ------------ | ---- | ---- | ------- | ------------------ | ---------------------- |
| GET    | `/files/:id` | Yok  | —    | —       | public dosya akışı | Logo ve ilan fotoğrafı |

## Admin Users

| Method | Path                      | Auth   | Role    | Request               | Response                       | Purpose                  |
| ------ | ------------------------- | ------ | ------- | --------------------- | ------------------------------ | ------------------------ |
| GET    | `/admin/users`            | Bearer | `ADMIN` | `AdminUserListQuery`  | `PaginatedResponse<AdminUserListItem>` | Kullanıcı listesi        |
| GET    | `/admin/users/summary`    | Bearer | `ADMIN` | `AdminUserSummaryQuery` | `AdminUserSummary`                   | Kullanıcı sayaç ve kayıt eğilimi |
| GET    | `/admin/users/:id`        | Bearer | `ADMIN` | —                     | `AdminUserDetail`                      | Kullanıcı detayı         |
| PATCH  | `/admin/users/:id/status` | Bearer | `ADMIN` | `ActiveStatusRequest` | `ActiveStatusResponse`                 | Hesabı açar veya kapatır |

## Admin Agent Applications

| Method | Path                                                  | Auth   | Role    | Request                          | Response                                           | Purpose         |
| ------ | ----------------------------------------------------- | ------ | ------- | -------------------------------- | -------------------------------------------------- | --------------- |
| GET    | `/admin/agent-applications`                           | Bearer | `ADMIN` | `search`, `status`, `submitted`, `city`, `district`, `userId`, `createdFrom`, `createdTo`, `page`, `limit` | `PaginatedResponse<AdminAgentApplicationListItem>` | `submitted=true` yalnız gönderilmiş başvuruları `submittedAt` azalan sıralar. Varsayılan sıra değişmez. |
| GET    | `/admin/agent-applications/summary`                   | Bearer | `ADMIN` | `createdFrom`, `createdTo`, `bucket` birlikte veya hiçbiri | `AdminAgentApplicationSummary` | Durum sayaçları ve oluşturulma serisi |
| GET    | `/admin/agent-applications/:id`                       | Bearer | `ADMIN` | —                                | `AdminAgentApplication`                            | Başvuru detayı  |
| GET    | `/admin/agent-applications/:id/documents`             | Bearer | `ADMIN` | —                                | `AgentApplicationDocument[]`                       | Belge listesi   |
| GET    | `/admin/agent-applications/:id/documents/:documentId` | Bearer | `ADMIN` | —                                | dosya akışı                                        | Private belge   |
| POST   | `/admin/agent-applications/:id/approve`               | Bearer | `ADMIN` | —                                | `AgentApplicationApproval`, 200                    | Onay            |
| POST   | `/admin/agent-applications/:id/reject`                | Bearer | `ADMIN` | `ModerationReasonRequest`        | `AgentApplicationRejection`, 200                   | Red             |

## Admin Agents

| Method | Path                              | Auth   | Role    | Request               | Response                                | Purpose                 |
| ------ | --------------------------------- | ------ | ------- | --------------------- | --------------------------------------- | ----------------------- |
| GET    | `/admin/agents`                   | Bearer | `ADMIN` | `AdminAgentListQuery` | `PaginatedResponse<AdminAgentListItem>` | Emlakçı listesi         |
| GET    | `/admin/agents/summary`           | Bearer | `ADMIN` | `AdminAgentSummaryQuery` | `AdminAgentSummary`                  | Sayaç, portföy ve yeni profil serisi |
| GET    | `/admin/agents/:id`               | Bearer | `ADMIN` | —                     | `AdminAgent`                            | Emlakçı detayı          |
| GET    | `/admin/agents/:id/files/:fileId` | Bearer | `ADMIN` | —                     | logo akışı                              | Mevcut private logo     |
| PATCH  | `/admin/agents/:id/status`        | Bearer | `ADMIN` | `AgentProfileStatusRequest` | `ActiveStatusResponse`            | `AgentProfile.isActive` |

## Admin Properties

| Method | Path                                    | Auth   | Role    | Request                   | Response                           | Purpose            |
| ------ | --------------------------------------- | ------ | ------- | ------------------------- | ---------------------------------- | ------------------ |
| GET    | `/admin/properties`                     | Bearer | `ADMIN` | `AdminPropertyListQuery` | `PaginatedResponse<AdminProperty>` | Yönetim listesi. Ayrıntı `docs/admin-property-management-contract.md` |
| GET    | `/admin/properties/summary`             | Bearer | `ADMIN` | `createdFrom`, `createdTo`, `bucket` | Global ilan özeti | Sayfa toplamından bağımsız |
| GET    | `/admin/properties/:id`                 | Bearer | `ADMIN` | —                         | `AdminPropertyDetail`              | Yönetim detayı |
| GET    | `/admin/properties/:id/files/:fileId`   | Bearer | `ADMIN` | —                         | binary image                       | Silinmemiş ilanın kendi görseli |
| PATCH  | `/admin/properties/:id/moderation`      | Bearer | `ADMIN` | `moderationStatus`, `reason` | `{ id, status, moderationStatus, publiclyVisible }` | Yayın engeli. `status` değişmez |
| PATCH  | `/admin/properties/:id/deactivate`      | Bearer | `ADMIN` | `ModerationReasonRequest` | aynı moderasyon yanıtı | Eski çağrı. `INACTIVE` yazmaz, `BLOCKED` uygular |
| DELETE | `/admin/properties/:id/images/:imageId` | Bearer | `ADMIN` | `ModerationReasonRequest` | `DeletedPropertyImageResponse`     | Gerekçeli fotoğraf siler |
| DELETE | `/admin/properties/:id`                 | Bearer | `ADMIN` | `ModerationReasonRequest` | `DeletePropertyResponse`           | Soft delete        |

## Audit

| Method | Path                | Auth   | Role    | Request             | Response                      | Purpose           |
| ------ | ------------------- | ------ | ------- | ------------------- | ----------------------------- | ----------------- |
| GET    | `/admin/audit-logs` | Bearer | `ADMIN` | `AuditLogListQuery` | `PaginatedResponse<AdminAuditEntry>` | Salt okunur liste |
| GET    | `/admin/audit-logs/summary` | Bearer | `ADMIN` | `AuditSummaryQuery` | `AuditSummary` | Kartlar ve işlem yoğunluğu |
| GET    | `/admin/audit-logs/:id` | Bearer | `ADMIN` | UUID | `AdminAuditEntry` | Salt okunur detay |

## FAZ 4B.1: Profesyonel başvurular

Mevcut `/agent-applications` ve `/admin/agent-applications` yolları aynen çalışır. Aynı controller `/professional-applications` ve `/admin/professional-applications` takma adlarıyla da yanıt verir. `applicationType` gönderilmezse `AGENT` kabul edilir.

| Method | Path | Auth | Role | Request | Response | Purpose |
| ------ | ---- | ---- | ---- | ------- | -------- | ------- |
| POST | `/professional-applications` | Bearer | `USER` | `CreateAgentApplicationRequest` (`applicationType`, `contractorLicenseNumber`) | `AgentApplication`, 201 | Taslak başvuru |
| GET | `/professional-applications/me` | Bearer | Aktif hesap | — | `AgentApplication` + `documentCompletion` (`requiredCount`, `completedCount`, `isComplete`, `missingTypes`) | Kendi başvurusu ve tipine göre zorunlu belge durumu |
| PATCH | `/professional-applications/me` | Bearer | Aktif hesap | `UpdateAgentApplicationRequest` | `AgentApplication` | Taslak veya reddedilmiş başvuruyu düzenler |
| DELETE | `/professional-applications/me` | Bearer | `USER` | — | silme sonucu | Yalnız `DRAFT` iptal edilir. `PENDING` 409 döner |
| POST | `/professional-applications/me/documents` | Bearer | `USER` | multipart `file`, `documentType` | belge | Türe göre zorunlu belge |
| POST | `/professional-applications/me/submit` | Bearer | `USER` | — | `AgentApplication` | `DRAFT` → `PENDING`. Eksik belge 400 ve `missingTypes` |
| GET | `/admin/professional-applications` | Bearer | `ADMIN` | `applicationType` dahil liste sorgusu | sayfalı liste | Tür filtresi |
| GET | `/admin/professional-applications/summary` | Bearer | `ADMIN` | `applicationType` | özet ve `types` | Türe göre sayaç |
| POST | `/admin/professional-applications/:id/approve` | Bearer | `ADMIN` | — | onay sonucu | Tek transaction: rol, profil (`AgentProfile` veya `DeveloperProfile`), audit |
| POST | `/admin/professional-applications/:id/reject` | Bearer | `ADMIN` | `reason` | ret sonucu | Ret |

Vergi/T.C. numarası yalnız biçim olarak doğrulanır (10 veya 11 hane). Yanıtlarda ve audit kayıtlarında açık değeri dönmez.

## FAZ 4B.1: Müteahhit / inşaat firması profili

`developer` rolleri: `CONTRACTOR`, `CONSTRUCTION_COMPANY`.

| Method | Path | Auth | Role | Request | Response | Purpose |
| ------ | ---- | ---- | ---- | ------- | -------- | ------- |
| GET | `/developers/me` | Bearer | developer | — | `DeveloperProfile` | Kendi profili |
| PATCH | `/developers/me` | Bearer | developer | `UpdateDeveloperProfileRequest` | `DeveloperProfile` | Kilitli alanlar (unvan, vergi no, belge no) değişmez |
| GET | `/developers/me/files/:fileId` | Bearer | developer | — | binary | Kendi logo/kapak dosyası |
| POST / DELETE | `/developers/me/logo`, `/developers/me/cover` | Bearer | developer | multipart `file` | `DeveloperProfile` | Görsel. Yanlış MIME 415 |
| GET | `/developers/me/showcase` | Bearer | developer | — | vitrin | İlan ve proje vitrini |
| PUT | `/developers/me/showcase/properties`, `/developers/me/showcase/projects` | Bearer | developer | id listesi | vitrin | En fazla 4 öğe, yalnız kendi yayındaki içerikleri |
| DELETE | `/developers/me/showcase/properties/:propertyId`, `/developers/me/showcase/projects/:projectId` | Bearer | developer | — | vitrin | Vitrinden çıkarır |
| GET | `/developers` | Yok | — | `search`, `city`, `district`, `profileType`, `sort` (`newest`, `name_asc`, `name_desc`) | sayfalı liste | Public liste |
| GET | `/developers/:slug` | Yok | — | — | public profil | Profil ve hesap aktif değilse 404. `statistics: { activeProjects, completedProjects, publishedProperties }`; `completedProjects` yayındaki projelerden inşaatı `COMPLETED` olanlardır. TC/VKN, yasal unvan, belge no ve belgeler dönmez |
| GET | `/developers/:slug/properties`, `/developers/:slug/projects`, `/developers/:slug/showcase` | Opsiyonel | — | sayfa | public liste | Yalnız public görünür içerik |
| GET | `/admin/developers` | Bearer | `ADMIN` | `search`, `city`, `profileType`, `isActive`, `userActive` | sayfalı liste | Yönetim listesi |
| GET | `/admin/developers/summary` | Bearer | `ADMIN` | opsiyonel `createdFrom`, `createdTo`, `bucket` (üçü birlikte) | özet | Sayaçlar. Aralık verilirse `created` ve türe göre `createdByType.{CONTRACTOR,CONSTRUCTION_COMPANY}` serileri (gerçek profil `createdAt`, başvuru değil); yoksa ikisi de `null`. `cities`: bütün profiller kayıtlı şehre göre, her profil bir kez; `items[].types` müteahhit/firma kırılımı, `otherCount`/`blankCount` ve `otherTypes`/`blankTypes` |
| GET | `/admin/developers/:id` | Bearer | `ADMIN` | — | detay ve `managementEvents` | Yönetim detayı |
| GET | `/admin/developers/:id/files/:fileId` | Bearer | `ADMIN` | — | binary | Logo/kapak |
| PATCH | `/admin/developers/:id/status` | Bearer | `ADMIN` | `isActive`, `reason` | `ActiveStatusResponse` | Askıya alma profil, proje ve ilanları public görünümden çıkarır. Audit yazar |

## FAZ 4B.1: Konut projeleri

| Method | Path | Auth | Role | Request | Response | Purpose |
| ------ | ---- | ---- | ---- | ------- | -------- | ------- |
| POST | `/projects` | Bearer | developer | `SaveProjectRequest` | proje, 201 | Taslak (yalnız ad zorunlu) |
| GET | `/projects/me`, `/projects/me/summary`, `/projects/me/:id` | Bearer | developer | `status`, `moderationStatus`, `constructionStatus`, `search`, `cityId`, `districtId`, `sort` (`newest` \| `oldest`), `page`, `limit` (≤100) | liste / özet / detay | Kendi projeleri. Özet `construction` dağılımını (`PLANNED`, `UNDER_CONSTRUCTION`, `COMPLETED`, `UNSET`) de döner |
| GET | `/projects/me/files/:fileId` | Bearer | developer | — | binary | Kendi galeri ve kat planı dosyası |
| PATCH | `/projects/:id` | Bearer | developer | `SaveProjectRequest` | proje | Düzenleme |
| POST | `/projects/:id/publish` | Bearer | developer | — | proje | Eksik alan 400 ve mesaj dizisi. Yayındaysa idempotent |
| PATCH | `/projects/:id/status` | Bearer | developer | `status` (`ACTIVE`, `INACTIVE`) | proje | Yayın durumu |
| DELETE | `/projects/:id` | Bearer | developer | — | `ProjectDeletionResult` | Soft delete. Bağlı ilanların `projectId` alanı boşaltılır |
| POST / PATCH / DELETE | `/projects/:id/unit-types`, `/projects/:id/unit-types/:unitTypeId`, `PUT /projects/:id/unit-types/order` | Bearer | developer | `UnitTypeRequest` | proje | Konut tipleri. Toplam ve fiyat aralığı türetilir |
| POST / DELETE | `/projects/:id/unit-types/:unitTypeId/floor-plans[/:planId]` | Bearer | developer | multipart `file` | proje | Kat planı |
| POST / PATCH / DELETE | `/projects/:id/images`, `/projects/:id/images/order`, `/projects/:id/images/:imageId/cover`, `/projects/:id/images/:imageId` | Bearer | developer | multipart `file` / sıra | proje | Galeri, en fazla 20. JPEG/PNG/WebP, içerik imzası doğrulanır, en fazla 10 MB. Opsiyonel `clientImageId` tekrar denemede ikinci dosya oluşturmaz |
| GET | `/projects` | Opsiyonel | — | `search`, `city`, `district`, `neighborhood` (ad; `district` zorunlu, yoksa 400), `projectType`, `constructionStatus`, `developerType`, `rooms`, `minPrice`, `maxPrice`, `amenities` (virgülle ayrılmış, en fazla 20; proje hepsini beyan etmeli; geçersiz değer 400), `sort` (`newest`, `oldest`, `price_asc`, `price_desc`, `delivery_asc`) | sayfalı liste | Public liste. `rooms` ve fiyat aynı konut tipinde eşleşir. Fiyat sıralamasında fiyatsızlar sonda |
| GET | `/projects/:id` | Opsiyonel | — | — | public detay | Görünür değilse 404 |
| GET | `/projects/:id/properties` | Opsiyonel | — | sayfa | ilan listesi | Projeye bağlı public ilanlar |
| GET / POST / DELETE | `/favorites/projects[/:projectId]` | Bearer | Aktif hesap | — | favori | Idempotent proje favorisi |
| GET | `/admin/projects`, `/admin/projects/summary`, `/admin/projects/:id` | Bearer | `ADMIN` | `status`, `moderationStatus`, `constructionStatus`, `developerProfileId`, `developerType`, `cityId`, `publiclyVisible`, `deleted`, `search` | liste / özet / detay | Yönetim |
| GET | `/admin/projects/:id/files/:fileId` | Bearer | `ADMIN` | — | binary | Galeri ve kat planı |
| PATCH | `/admin/projects/:id/moderation` | Bearer | `ADMIN` | `moderationStatus`, `reason` | moderasyon sonucu | Aynı durum tekrar gönderilirse audit yazılmaz |
| DELETE | `/admin/projects/:id` | Bearer | `ADMIN` | `reason` | `ProjectDeletionResult` | Gerekçeli soft delete |

Yayın, inşaat ve moderasyon durumları birbirinden bağımsızdır. Public görünürlük tek predicate ile hesaplanır: proje `ACTIVE`, moderasyon `ALLOWED`, silinmemiş, profil ve hesap aktif.

## FAZ 4B.1: Müteahhit / firma ilanları

`/developer-properties` yolları `/properties/me` ile aynı Property servislerini kullanır. Role `CONTRACTOR` veya `CONSTRUCTION_COMPANY` gerekir.

| Method | Path | Request | Purpose |
| ------ | ---- | ------- | ------- |
| POST | `/developer-properties` | ilan taslağı ve isteğe bağlı `projectId` | `projectId` aynı profile ait, silinmemiş bir proje olmalı |
| GET | `/developer-properties/me`, `/me/summary`, `/me/:id`, `/me/files/:fileId` | — | Kendi ilanları |
| PATCH / DELETE | `/developer-properties/:id` | — | Düzenleme, soft delete |
| POST / PATCH | `/developer-properties/:id/publish`, `/:id/status` | — | Yayın |
| POST / PATCH / DELETE | `/developer-properties/:id/images...` | — | Fotoğraflar |

Public `GET /properties` yeni `sellerType` filtresi alır: `INDIVIDUAL`, `AGENT`, `CONTRACTOR`, `CONSTRUCTION_COMPANY`. `GET /admin/properties` `sellerType=DEVELOPER`, `developerProfileId`, `developerUserId`, `developerProfileType` ve `projectId` filtrelerini alır. `GET /admin/users` rol filtresi yeni rolleri kabul eder.

## FAZ 5.2A: Yapılandırılmış adres

İlan (`/properties`, `/user-properties`, `/developer-properties`) ve proje (`/projects`) create/PATCH gövdeleri şu opsiyonel alanları alır. Hepsi additive'dir. Gönderilmeyen alan değişmez. Boş string `null` sayılır.

| Alan | İlan | Proje | Kural |
| ---- | ---- | ----- | ----- |
| `addressKind` | ✓ | ✓ | `BUILDING`, `UNNUMBERED`, `PARCEL`. Arsa (`LAND`) yalnız `PARCEL`. Diğer tipler ve projeler `BUILDING` / `UNNUMBERED` |
| `street` | ✓ | ✓ | ≤100. `BUILDING` için zorunlu |
| `buildingNo` | ✓ | ✓ | ≤20, string. `24`, `24A`, `12/B`, `18-20`. `0`, `-`, `yok` reddedilir. `UNNUMBERED` ve `PARCEL` ile gönderilemez |
| `buildingName` | ✓ | — | ≤80. Projede yok, proje adı kullanılır |
| `siteName`, `blockName` | ✓ | ✓ | ≤80 / ≤30. İlanda `inSite=true` gerekir. `inSite=true` iken site adı zorunlu. Bağlı projenin `blockCount > 1` ise veya `siteHasMultipleBlocks=true` ise blok zorunlu |
| `siteHasMultipleBlocks` | ✓ | — | Boolean (Paket 1). Sitede birden fazla blok var. Yalnız `inSite=true` ve `PARCEL` dışı. Fingerprint'e girmez |
| `postalCode` | ✓ | ✓ | 5 hane, string, ilk iki hane il plaka koduna eşit |
| `addressNote` | ✓ | ✓ | ≤300. Public yanıtta yok |
| `cadastralBlock`, `parcelNumber` | ✓ | ✓ | Ada / parsel. `PARCEL` için ikisi zorunlu. Adası olmayan parsel için ada `0` (resmî kaynakla doğrulanmadı, Paket 1 raporu) |

Arsada (`PARCEL`) `street` opsiyoneldir ve gönderilebilir.

Davranış:

- `addressFingerprint` sunucu üretir. İstemci gönderirse `400` (whitelist).
- İlk yapılandırılmış kayıtta `addressKind` zorunludur. Kayıt yapılandırıldıktan sonra `address` sunucu tarafından üretilir. İstemcinin `address` göndermesi `400` döner. `addressKind` temizlenemez.
- `addressKind` gönderilmeyen eski kayıtlar serbest metin `address` ile eskisi gibi çalışır.
- Taslakta eksik adres kabul edilir. Yayındaki kayıtta ve yayına alırken eksik adres `400` döner.
- Adresle ilgisiz PATCH (fiyat, açıklama, fotoğraf) `address` ve fingerprint'i değiştirmez. `addressNote` fingerprint'e girmez; tek istisna, ada/parseli olmayan `UNNUMBERED` adreste notun yeri tanımlamasıdır (fingerprint `yuva-address-v2`).
- Proje adresi değişince bağlı ilanlara dokunulmaz.
- Owner ve admin yanıtları tüm alanları, public yanıtlar `addressNote` ve `addressFingerprint` hariç alanları döner.


## Paket 1: Geocoding ve konum onayı

Hepsi `Authorization: Bearer` ister. Geocoding uçları `AGENT`, `USER`, `CONTRACTOR`, `CONSTRUCTION_COMPANY` içindir; kayıt sahipliği kontrol edilir (başkasının kaydı `404`). Sağlayıcı Geoapify'dır; istemci sağlayıcıyı hiç çağırmaz ve anahtar görmez.

| Metot | Yol | Açıklama |
| ----- | --- | -------- |
| POST | `/geocoding/search` | `{ target: 'property' \| 'project', id, address? }`. Sorguyu sunucu katalog adlarından kurar. Yanıt `200`: `outcome` (`MATCHED`, `AMBIGUOUS`, `APPROXIMATE`, `NOT_FOUND`, `MISMATCH`), `code`, `manualPinRecommended`, `addressFingerprint` (önerilen adresin), `standardAddress`, `mapStart`, `candidates[]`, `candidateExpiresInSeconds`, `provider`, `attribution`. Hiçbir şey kaydetmez |
| POST | `/geocoding/reverse` | `{ latitude, longitude, cityId?, districtId?, neighborhoodId? }` (sayı). Önce Türkiye sınırı, sonra sağlayıcı. Yanıt: `boundary`, `place`, `checks` |
| GET | `/geocoding/autocomplete` | `?text=` (3–100), `cityId`, `districtId`, `neighborhoodId`, `limit` (1–5). Seçili il/ilçe dışı öneriler elenir. Yanıt `{ items[], provider, attribution }` |
| PUT | `/properties/:id/location` | Emlakçı ilanı konum onayı |
| PUT | `/user-properties/:id/location` | Bireysel ilan konum onayı |
| PUT | `/developer-properties/:id/location` | Müteahhit/firma ilanı konum onayı |
| PUT | `/projects/:id/location` | Proje konum onayı |

PUT gövdesi: `{ addressFingerprint: string | null, candidateId? , latitude?, longitude?, address? }`. `addressFingerprint` istemcinin bildiği kayıtlı değerdir; farklıysa `409 STALE_ADDRESS_FINGERPRINT`. Ya `candidateId` (aramadan gelen, imzalı, 30 dk, kayda ve kullanıcıya bağlı) ya da `latitude`+`longitude` (elle pin) gönderilir. `address` opsiyonel adres değişikliğidir; adres ve konum tek işlemde yazılır. `locationStatus`, `geocodeMatchLevel`, `geocodeConfidence` gibi alanlar istemciden kabul edilmez (`400`). Yanıt: kaydın sahip görünümü + `locationCheck` (elle pin için `{ boundary, addressCheck, neighborhood }`, aday için `null`).

Yalnız `BUILDING` seviyesindeki, kapı numarası eşleşen, il/ilçe çelişmeyen sonuçlar `candidateId` taşır. Sokak/mahalle/ilçe sonuçları yalnız `mapStart` olarak döner.

Kayıt alanları (sahip ve admin yanıtlarında): `locationStatus` (`UNVERIFIED`, `GEOCODED`, `CONFIRMED`; Paket 1 `GEOCODED` yazmaz), `locationSource` (`GEOCODER_CONFIRMED`, `MANUAL_PIN`), `geocodeProvider`, `geocodeMatchLevel` (`BUILDING`, `STREET`, `NEIGHBORHOOD`, `DISTRICT`, `OTHER`), `geocodeConfidence` (0–1), `geocodedAt`, `locationConfirmedAt`, `locationConfirmedForCurrentAddress`. Public yanıtlarda bu alanlar yoktur.

Public `latitude`/`longitude`: onaylı ve onay mevcut adrese aitse gösterilir. `legacy` modda yapılandırılmamış (eski) kayıtların koordinatı eskisi gibi gösterilir. Yapılandırılmış kaydın onaysız veya eski adrese ait koordinatı `null` döner.

Adres değişince (fingerprint değişince) onay düşer, eski koordinat silinir. Fiyat, açıklama, fotoğraf, numaralı adreste not değişikliği onayı korur ve sağlayıcıyı çağırmaz.

Eski PATCH/create `latitude`/`longitude` alanları `legacy` modda çalışır: çift birlikte, aralıkta, `(0,0)` değil ve Türkiye dışında değil olmalıdır; asla onaylı sayılmaz. `strict` modda doğrudan koordinat yazımı `400 LOCATION_CONFIRMATION_REQUIRED` döner.

Yayın: `LOCATION_PUBLISH_MODE=legacy` (varsayılan) eskisi gibidir. `strict` modda yapılandırılmış adres ve mevcut adrese ait `CONFIRMED` konum zorunludur.

Hata gövdesi mevcut sözleşmeye ek olarak `code` taşır: `{ statusCode, message, error, code, timestamp, path }`.

| `code` | HTTP | Ne zaman |
| ------ | ---- | -------- |
| `GEOCODING_UNAVAILABLE` | 503 | Anahtar yok, sağlayıcı/ağ hatası |
| `GEOCODING_TIMEOUT` | 504 | Sağlayıcı 5 sn içinde yanıt vermedi |
| `GEOCODING_QUOTA_EXCEEDED` | 429 | Kullanıcı limiti, günlük backend bütçesi veya sağlayıcı 429 (yanıtta `scope`, varsa `retryAfterSeconds`) |
| `ADDRESS_NOT_FOUND` | 404 / arama yanıtında `code` | Sonuç yok |
| `ADDRESS_AMBIGUOUS` | 409 / arama yanıtında `code` | Birbirinden >300 m uzak birden çok bina adayı |
| `ADDRESS_MISMATCH` | 422 / arama yanıtında `code` | İl/ilçe açıkça çelişiyor |
| `INVALID_COORDINATES` | 400 | Eksik, aralık dışı, `(0,0)` |
| `LOCATION_OUTSIDE_TURKEY` | 422 | Türkiye sınırı dışında |
| `LOCATION_VALIDATION_UNAVAILABLE` | 503 | Kıyı/sınır yakını nokta ikinci sinyalle doğrulanamadı |
| `LOCATION_CONFIRMATION_REQUIRED` | 400 | `strict` modda onaysız yayın veya doğrudan koordinat yazımı |
| `STALE_ADDRESS_FINGERPRINT` | 409 | Adres bu arada değişti / aday eski adrese ait |
| `INVALID_CANDIDATE` | 400 | Aday imzası bozuk, süresi dolmuş, başka kayda/kullanıcıya ait |
| `STRUCTURED_ADDRESS_REQUIRED` | 400 | Kayıt yapılandırılmış ve eksiksiz adres taşımıyor |

Arama sonucu (`outcome`) HTTP `200` ile döner; `ADDRESS_*` kodları orada `code` alanındadır. Sağlayıcı sonuçları `attribution` ile birlikte gösterilmelidir (OSM/ODbL, Geoapify).

## Paket 3: Harita araması ve il/ilçe sınır doğrulaması

### Public harita araması

Kimlik doğrulama gerekmez. Liste uçlarının (`GET /properties`, `GET /projects`) tüm filtreleri aynen geçerlidir; aynı filtre fonksiyonu (`publicListWhere` / `publicProjectListWhere`) kullanılır. `page`/`limit` yok sayılır.

| Metot | Yol | Açıklama |
| ----- | --- | -------- |
| GET | `/properties/map` | İlan işaretçileri |
| GET | `/projects/map` | Proje işaretçileri (proje başına bir işaretçi) |
| GET | `/locations/area-bounds` | `?city=&district=` (katalog adları). Etkin il/ilçe poligonunun kutusu: `{ level: 'DISTRICT' \| 'CITY', west, south, east, north }` ya da `{ level: null }`. Mahalle sınırı yoktur; istemci ilçeye düşer |

Alan parametreleri (en az biri zorunlu; ikisi birlikte verilirse kesişim):

- Kutu: `north`, `south`, `east`, `west` (dördü birlikte). `north > south`, `east > west`, en fazla 12° × 24°. Kenardaki kayıtlar dahildir.
- Yarıçap: `centerLat`, `centerLng`, `radius` (metre, 100–50 000; arayüz 500 / 1000 / 3000 / 5000 / 10000 sunar). Sınırdaki kayıt dahildir.
- `markerLimit` 1–500 (varsayılan 300). `mapSort=distance` (yarıçapta varsayılan) yakından uzağa sıralar; `relevance` liste sıralamasını (`sort`) korur.

Geçersiz alan `400` döner.

Yanıt: `{ items, total, returned, limit, limited, totalIsLowerBound }`. `limited` true ise eşleşen kayıt sayısı gösterilenden fazladır (işaretçi sınırı veya 5000 eşleşme sınırı); `totalIsLowerBound` true ise `total` alt sınırdır.

Filtreler 5000 sınırından önce uygulanır (Paket 4): uzamsal adaylar mesafe sırasıyla 5001'lik partiler halinde okunur, her parti liste filtresinden geçirilir ve 5000 eşleşmeye ulaşılınca ya da 8 parti (40 008 aday) tarandığında durulur. Seçici bir filtre, ilk 5000 adayın dışında kalan eşleşmeleri de bulur. Bütçe tükenirse `totalIsLowerBound: true` döner; hiç eşleşme bulunamamışsa arayüz "yakınlaştırın veya filtreleri daraltın" der.

İlan işaretçisi: `id, title, listingType, propertyType, price, currency, latitude, longitude, rooms, livingRooms, grossAreaM2, city, district, neighborhood, projectId, coverImageUrl, distanceM`.

Proje işaretçisi: `id, name, projectType, constructionStatus, startingPrice, currency, totalUnits, deliveryDate, latitude, longitude, city, district, neighborhood, coverImageUrl, developerName, distanceM`.

Açıklama, adres notu, sahip/kişisel veri, aday, fingerprint ve sağlayıcı metaverisi dönmez. `distanceM` yalnız yarıçap aramasında doludur.

Kapsam: liste görünürlüğü (yayında, engelsiz, silinmemiş, profili ve hesabı aktif) artı mevcut adrese ait `CONFIRMED` konum. Taslak, pasif, silinmiş, engelli, askıdaki profil, pasif hesap, onaysız ve eski adrese ait (fingerprint uyuşmayan) kayıtlar dönmez.

Uzamsal koşul GIST indeksli `location` sütununda çalışır: `&&` + `ST_Intersects(ST_MakeEnvelope(...))`, `ST_DWithin(geography)`, `ST_Distance`.

### İl/ilçe sınır doğrulaması

Konum onayında (aday ve elle pin) nokta, seçilen il ve ilçenin etkin geoBoundaries poligonuyla veritabanında karşılaştırılır. Bu kontrol için sağlayıcı çağrılmaz.

- Türkiye kontrolü önce etkin ADM0 poligonunu kullanır: içeride → geçer. 500 m'den uzak dışarıda → `LOCATION_OUTSIDE_TURKEY`. Komşu ülke poligonunda ve 50 m'den uzaksa → `LOCATION_OUTSIDE_TURKEY`. Kıyı/sınır şeridi → ikinci sinyal. Etkin ADM0 yoksa eski Natural Earth kontrolü çalışır.
- İl/ilçe: poligon içinde → eşleşir. Sınıra en fazla 50 m (başka birimin içindeyse) veya 500 m (hiçbir birimin içinde değilse, kıyı) uzaklıkta → belirsiz, reddedilmez. Daha uzakta → reddedilir.
- Seçilen il/ilçenin poligonu yoksa → `503 LOCATION_VALIDATION_UNAVAILABLE`; otomatik geçmez.
- Paket 4: Sınır verisi hiç yüklü değilse (ADM1 veya ADM2 düzeyinde etkin satır yoksa) de aynı `503` döner, mesaj: "Konum doğrulama hizmeti şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin." Kontrol artık hiçbir ortamda atlanmaz; `NODE_ENV=test` bir istisna değildir. E2E testleri sentetik `e2e-fixture` poligonları yükler (`test/catalog-fixture.ts` → `ensureTestBoundaries`). İç neden (`ADMIN_BOUNDARY_NOT_LOADED` / `ADMIN_BOUNDARY_MISSING`) yalnız sunucu tarafında kalır; hata filtresi istemciye `reason` göndermez.
- Mahalle için poligon yoktur; mahalle kontrolü yapılmaz.

| `code` | HTTP | Ne zaman |
| ------ | ---- | -------- |
| `LOCATION_PROVINCE_MISMATCH` | 422 | Nokta seçilen ilin dışında |
| `LOCATION_DISTRICT_MISMATCH` | 422 | Nokta seçilen ilin içinde, ilçenin dışında |

Elle pin yanıtındaki `locationCheck` artık `province` ve `district` alanlarını da taşır: `MATCH`, `UNCERTAIN`, `MISMATCH`, `UNAVAILABLE` veya `NOT_LOADED`.

## Paket 4: Sertleştirme ve hazır olma

### `GET /health/ready`

Kimlik doğrulama gerekmez. Sınır verisi eksikse HTTP 200 ve `status: "degraded"` döner; public sayfaları düşürmez. Veritabanı veya PostGIS erişilemezse `/health` gibi 503 döner. Docker sağlık kontrolü `/health` (canlılık) kullanmaya devam eder.

```json
{ "status": "ok", "checks": { "database": "up", "postgis": "up", "locationBoundaries": "up" } }
```

- `locationBoundaries: "up"` için: etkin bir ADM0 (admin ADM0 veya Natural Earth TUR) ve `sourceId` taşıyan her katalog il/ilçesi için etkin, eşleşmiş ADM1/ADM2 poligonu bulunmalı.
- Eksik sınır verisi veya sınır sorgusunun hatası → `locationBoundaries: "down"` ve `status: "degraded"`. Sayı veya ayrıntı dönmez; hata loglanır.
- Kontrol geometri taramaz; yalnız indeksli sayım sorgularıdır.

### Kurulum komutları

| Komut | Açıklama |
| ----- | -------- |
| `npm run db:setup-geo` | Katalog (il/ilçe/mahalle), Natural Earth ve geoBoundaries ADM0/1/2 verisini yükler. Her adım yalnız eksikse çalışır; idempotenttir. |
| `npm run db:check-geo` | Salt okuma; hazır değilse çıkış kodu 1. |

Docker'da `RUN_GEO_SETUP` (varsayılan `true`) migration'lardan sonra aynı betiği çalıştırır; veri hazırsa yalnız kontrol yapar. Ayrıntı: `docs/FAZ-5-HARITA-KURULUM.md`.

### Konum onayı yetki matrisi (değişmedi, E2E ile doğrulandı)

| Yol | Rol | Başkasının kaydı |
| --- | --- | ---------------- |
| `/properties/:id/location/*` | AGENT | 403/404 |
| `/user-properties/:id/location/*` | USER | 403/404 |
| `/developer-properties/:id/location/*` | CONTRACTOR, CONSTRUCTION_COMPANY | 404 |
| `/projects/:id/location/*` | CONTRACTOR, CONSTRUCTION_COMPANY | 404 |

Anonim → 401. ADMIN → 403 (admin moderasyon yapar, konum onaylamaz). Süresi dolmuş veya başka kayda ait aday → `400 INVALID_CANDIDATE`. Başarısız onay adresi, fingerprint'i ve konumu değiştirmez.

## FAZ 6 Paket 2: Deprem analiz motoru (Hazards)

Ayrıntılı yöntem: `YUVA-FAZ6-PAKET2-DEPREM-ANALIZ-MOTORU-RAPORU.md`. Tipler: `docs/frontend-types.ts` (`EarthquakeAnalysisResponse` ve diğerleri).

**Erişim:** `Opsiyonel` uçlarda kayıt kamuya açıksa (merkezî `publicPropertyWhere` / `publicProjectWhere` kuralları) herkes görür. Kamuya açık değilse (taslak, pasif, silinmiş, moderasyonla engellenmiş, hesabı veya profili askıda) yalnız sahibi ve ADMIN görür, diğerlerine `404` döner (varlık sızdırılmaz). Konumu doğrulanmamış kayıt için analiz yapılmaz; `status: NO_DATA`, `statusReason: LOCATION_NOT_CONFIRMED` döner ve koordinat verilmez.

| Method | Path | Auth | Role | Request | Response | Purpose |
| ------ | ---- | ---- | ---- | ------- | -------- | ------- |
| GET | `/hazards/sources` | Yok | — | — | kaynaklar, sürüm, sınıf tablosu | Veri kapsamı, kaynak atıfları, `dataVersion`, `officialClassification: false` |
| GET | `/hazards/properties/:id/earthquake-analysis` | Opsiyonel | — | — | `EarthquakeAnalysisResponse` (özet) | Göreli skor + sınıf, DD-2 TDTH değerleri, en yakın 3 fay, 10/25/50 km birikimli sayımlar |
| GET | `/hazards/properties/:id/earthquake-analysis/details` | Opsiyonel | — | — | `EarthquakeAnalysisResponse` (tam) | + DD-1..DD-4 × PGA/PGV/SS/S1, yıllık dağılım (grafik), büyüklük/derinlik/tür dağılımları, kaynak ve belirsizlik sayımları |
| GET | `/hazards/properties/:id/earthquake-analysis/map` | Opsiyonel | — | — | `EarthquakeAnalysisMapResponse` | En yakın 3 fayın 50 km içindeki sadeleştirilmiş geometrileri + 50 km içindeki M ≥ 3,0 depremler (en çok 500) |
| GET | `/hazards/properties/:id/earthquake-analysis/status` | Opsiyonel | — | — | `EarthquakeAnalysisStatusResponse` | Durum ve güncellik (hesaplama yapmaz) |
| GET | `/hazards/projects/:id/earthquake-analysis` | Opsiyonel | — | — | özet | Konut projesi için aynı analiz |
| GET | `/hazards/projects/:id/earthquake-analysis/details` | Opsiyonel | — | — | tam | |
| GET | `/hazards/projects/:id/earthquake-analysis/map` | Opsiyonel | — | — | harita | |
| GET | `/hazards/projects/:id/earthquake-analysis/status` | Opsiyonel | — | — | durum | |
| GET | `/hazards/properties/:propertyId` | Opsiyonel | — | — | eski ayrıntılı görünüm | Admin deprem analizi ekranı (yanıt biçimi korundu). FAZ 6 P2: görünürlük + doğrulanmış konum zorunlu (önceden kimlik doğrulamasız ve herkese açıktı) |
| GET | `/hazards/properties/:id/earthquake-analysis/history` | Opsiyonel | — | `?radiusKm=10\|25\|50&years=1\|5\|10\|30&minMagnitude=0\|3\|4\|5` (vars. 50/10/3) | `EarthquakeHistoryScopeResponse` | FAZ 6 P3: seçilen yarıçap × dönem × büyüklük kapsamında tekil deprem sayısı, en büyük deprem, yıllık/büyüklük/derinlik dağılımı ve harita için en büyük 500 olay (`eventsTruncated`). Salt okunur; skoru değiştirmez, yeniden hesaplama tetiklemez. Geçersiz değer → 400 |
| GET | `/hazards/projects/:id/earthquake-analysis/history` | Opsiyonel | — | aynı | aynı | Konut projesi için |
| GET | `/hazards/admin/earthquake-analysis/analyses` | Bearer | ADMIN | `?kind=property\|project&status=<durum>&page&limit≤100` | `EarthquakeAdminAnalysisList` | FAZ 6 P3: analiz kayıtları listesi (başlık, il/ilçe, etkin durum, skor, PGA, sürümler, deneme sayısı, hata) |
| GET | `/hazards/admin/earthquake-analysis/stats` | Bearer | ADMIN | — | durum sayımları | Analiz kayıtlarının durum/sürüm dağılımı |
| POST | `/hazards/admin/earthquake-analysis/recompute` | Bearer | ADMIN | `{ kind?, ids?, force?, dryRun?, limit? }` | toplu işlem özeti, 200 | Toplu (yeniden) hesaplama; güncel kayıtlar atlanır, `force` ile zorlanır |

**Skor:** `S(x) = 100 × |{i : p_i < x}| / N`. `x` konumun AFAD TDTH-2018 DD-2 (475 yıl) referans kaya PGA değeri, `p_i` Türkiye kara alanında eşit alanlı referans örnekleridir. Sınıflar: `[0,20)` Çok düşük, `[20,40)` Düşük, `[40,60)` Orta, `[60,80)` Yüksek, `[80,100]` Çok yüksek. Bunlar **YUVA göreli kategorileridir, AFAD resmî sınıflandırması değildir.** Skor deprem olasılığı, bina hasarı veya güvenlik bildirmez. Fay mesafesi ve tarihsel depremler skora girmez.

**Durumlar:** `PENDING` Bekliyor, `RUNNING` Hesaplanıyor, `COMPLETED` Tamamlandı, `PARTIAL` Kısmi veri (ör. PGA yok → skor `null`, `scoreReason: PGA_NOT_AVAILABLE`), `STALE` Güncelliğini kaybetmiş (konum veya veri sürümü değişti), `FAILED` Başarısız, `NO_DATA` Veri mevcut değil.

**Yaşam döngüsü:** ilan/proje yayınlanınca, durumu ACTIVE'e alınınca veya konumu onaylanınca analiz arka planda hesaplanır; yayın beklemez. Konum sütunları değişince veritabanı trigger'ı kaydı `STALE` yapar. Okumada bayat veya eksik kayıt yeniden hesaplanır. Aynı kayıt için eş zamanlı hesaplama süreç içi tek uçuş ve PostgreSQL advisory lock ile engellenir.

**Toplu analiz:** `node scripts/backfill-earthquake-analyses.cjs` (varsayılan dry-run; `--apply`, `--force`, `--kind`, `--limit`). Önce `npm run build` gerekir.

**Lisans:** AFAD TDTH ve MTA Diri Fay Haritası verilerinin yayın/dağıtım izni netleşmemiştir. Bu uçlar ve türetilmiş çıktılar yalnız yerel geliştirme kapsamındadır; production'a açılmamalıdır.

**Yayın koruması (FAZ 6 P3):** `NODE_ENV=production` iken `EARTHQUAKE_DATA_PUBLICATION_APPROVED=true` tanımlı değilse tüm `/hazards` deprem uçları `451 { code: 'EARTHQUAKE_DATA_NOT_LICENSED' }` döner; arayüz bunu "Deprem verilerinin yayın izni bulunmuyor" durumu olarak gösterir. Geliştirme ve yerel Docker (NODE_ENV=development) etkilenmez. Bayrak yalnız AFAD/MTA izinleri yazılı olarak alındıktan sonra açılmalıdır.

## FAZ 7 Paket 3: Güvenli Muhit (Neighborhood Intelligence)

Yöntem: `YUVA-FAZ7-PAKET2-…-RAPORU.md`; entegrasyon: `YUVA-FAZ7-PAKET3-GUVENLI-MUHIT-BACKEND-ENTEGRASYON-RAPORU.md`. Tipler: `docs/frontend-types.ts` (FAZ 7 / Paket 3 bölümü; gerçek geliştirme yanıtlarıyla derlenerek doğrulandı).

**Endeks, hizmetlere kuş uçuşu erişimi ölçer. Suç, bina veya yaşam güvenliği ölçümü değildir; deprem skorunu içermez.** `null` puan 0 demek değildir: veri doğrulanmamıştır.

### Kamuya açık uçlar

`Opsiyonel`: kayıt kamuya açıksa herkes görür. Değilse yalnız sahibi ve ADMIN görür, diğerlerine `404` döner.

| Method | Path | Auth | Request | Response | Purpose |
| ------ | ---- | ---- | ------- | -------- | ------- |
| GET | `/neighborhood-intelligence/properties/:propertyId` | Opsiyonel | — | `LocationNeighborhoodResponse` | Mahalle endeksi + ilan koordinatının kendi erişimi. Kayıt yoksa veya bayatsa okurken hesaplar |
| GET | `/neighborhood-intelligence/properties/:propertyId/status` | Opsiyonel | — | `LocationNeighborhoodStatusResponse` | Durum ve sürüm; hesaplama başlatmaz |
| GET | `/neighborhood-intelligence/properties/:propertyId/services` | Opsiyonel | `?radiusM=500\|1000\|2000` (1000) `&category&serviceType&scoringType&sort=distance\|name&limit≤500` (200) | `NearbyServicesResponse` | Harita noktaları, sayaçlar, filtre. Kayıtlı sonucu değiştirmez |
| GET | `/neighborhood-intelligence/projects/:projectId` (+ `/status`, `/services`) | Opsiyonel | aynı | aynı | Konut projesi için aynı sözleşme |
| GET | `/neighborhood-intelligence/neighborhoods/:id` | Yok | — | `NeighborhoodPublicResponse` | Pilot mahallenin kayıtlı endeksi; pilot dışı `404`. Poligon içermez |

- `serviceType` genel türdür (`school`, `grocery`, `bus_stop`…; `counts.byServiceType` anahtarları). `scoringType` endekste puanlanan 14 türdür (`primary_school`, `grocery`…; `counts.byScoringType` anahtarları). Yakın hizmet kartındaki sayı ile harita aynı sayıyı göstersin diye karttan haritaya geçerken `scoringType` kullanın: `serviceType=grocery` kasap ve manavı da sayar, `scoringType=grocery` yalnız market ve bakkalı.
- `total` filtreye uyan tüm kayıtlardır; `items` `limit` ile kısıtlıdır (`truncated`).
- Geçersiz veya bilinmeyen parametre `400`.

Tam sonuç örneği (kısaltılmış, gerçek geliştirme verisi):

```json
{
  "subject": { "kind": "property", "id": "db770dad-…" },
  "status": "COMPLETED", "statusLabel": "Tamamlandı",
  "scope": { "pilotRegion": true, "supported": true },
  "neighborhood": { "id": "ecdd5599-…", "name": "Yazır", "district": "Selçuklu", "boundaryDistanceM": 412.8,
    "address": { "id": "ecdd5599-…", "name": "Yazır", "districtName": "Selçuklu", "distanceM": 0 },
    "matchStatus": "MATCH", "toleranceM": 25 },
  "neighborhoodAnalysis": { "status": "COMPLETED", "fresh": true, "score": 77.86,
    "classification": { "code": "GOOD", "label": "İyi erişim" }, "bounds": null,
    "categories": [ { "key": "HEALTH_EMERGENCY", "label": "Sağlık ve acil durum", "weight": 0.2, "score": 81.72, "status": "AVAILABLE",
      "diversity": { "present": 3, "total": 4 },
      "services": [ { "type": "family_health_center", "label": "Aile sağlığı merkezi", "score": 31.09, "thresholdM": 500, "thresholdBasis": "OFFICIAL",
        "countInside": 3, "medianDistanceM": 695.6, "meanDistanceM": 743.8, "farPct": 25.21, "servedByNeighborPct": 5.41, "missingReason": null } ] } ],
    "dataCoverage": { "percent": 100, "usedServiceTypes": 14, "totalServiceTypes": 14, "missingServiceTypes": [], "missingReasons": [], "comparable": true },
    "profile": { "experimental": true, "affectsScore": false, "clusterId": 0, "label": "Kent içi: dengeli yüksek erişim" } },
  "locationAccessibility": { "status": "COMPLETED", "distanceMethod": "STRAIGHT_LINE_GEODESIC", "thresholdsMet": { "met": 13, "evaluated": 14 },
    "nearestServices": [ { "serviceType": "banking", "label": "Banka ve ATM", "thresholdM": 1000, "withinThreshold": true, "coverageVerified": true,
      "nearest": { "id": "52bf01fa-…", "name": "Türkiye İş Bankası Bankamatik", "latitude": 37.9599891, "longitude": 32.5085457, "distanceM": 779.8,
        "inOtherNeighborhood": false, "sourceKey": "KONYA_KBB_HIZMET_KAYITLARI", "lastVerifiedAt": "2024-07-26T07:50:09.000Z" },
      "countsByRadius": { "500": 0, "1000": 1, "2000": 8 }, "outsideNeighborhoodByRadius": { "500": 0, "1000": 0, "2000": 0 } } ],
    "radiusSummaries": [ { "radiusM": 500, "total": 34, "byCategory": { "TRANSPORT": 11, "GREEN_ENVIRONMENT": 17 }, "outsideNeighborhood": 3 } ] },
  "demographics": { "status": "DATA_UNAVAILABLE", "reason": "…" },
  "environmentalRisks": { "status": "DATA_UNAVAILABLE", "reason": "…" },
  "metadata": { "algorithmVersion": "yuva-nbh-access-v1", "locationAlgorithmVersion": "yuva-loc-access-v1", "dataVersion": "nbv-49adeab9a3ab2514",
    "attributions": ["© OpenStreetMap katkıcıları (ODbL 1.0)", "…"], "fresh": true }
}
```

Kısmi sonuç (Bosna Hersek): `status: "PARTIAL_DATA"`, `neighborhoodAnalysis.score: null`, `DAILY_NEEDS.score: null` ve `status: "MISSING_DATA"`, `dataCoverage.missingReasons: [SERVICE_COVERAGE_NOT_VERIFIED, SETTLEMENT_DATA_INSUFFICIENT]`. Diğer dört kategori ve `locationAccessibility` doludur.

Pilot dışı (Antalya): `200`, `status: "OUTSIDE_PILOT_AREA"`, `scope: { "pilotRegion": false, "supported": false }`, `neighborhood.id: null`, `locationAccessibility: null`.

**Durumlar (`status`):**

| Kod | Anlam | Endeks | Yakın hizmetler |
|---|---|---|---|
| `COMPLETED` | Tam sonuç | var | var |
| `PARTIAL_DATA` | Mahallenin verisi eksik; endeks üretilmedi | `null` | var |
| `INSUFFICIENT_DATA`, `DATA_UNAVAILABLE` | Mahalle puanlanamadı veya kaydı yok | `null` | var |
| `STALE` | Veri veya algoritma değişti, mahalle endeksi yenilenmeyi bekliyor | `null` | var (güncel) |
| `NEIGHBORHOOD_MISMATCH` | Adresteki mahalle ile koordinatın mahallesi farklı (sınırdan > 25 m) | `null` | var |
| `BOUNDARY_AMBIGUOUS` | Farklı, ama konum adresteki mahalleye ≤ 25 m | `null` | var |
| `NO_GEOMETRY` | Adres pilot bölgede, koordinat hiçbir poligonda değil | `null` | yok |
| `OUTSIDE_PILOT_AREA` | Karatay, Meram, Selçuklu dışında | `null` | yok |
| `LOCATION_NOT_CONFIRMED` | Konum onaylanmamış | `null` | yok |
| `COMPUTING`, `FAILED` | Hesaplanıyor / başarısız (sonraki okuma yeniden dener) | `null` | yok |

### Yönetim uçları (Bearer, ADMIN)

| Method | Path | Request | Response | Purpose |
| ------ | ---- | ------- | -------- | ------- |
| GET | `/neighborhood-intelligence/admin/summary` | — | `NeighborhoodAdminSummary` | Kapsam, ilçe kırılımı, endeks ve kategori dağılımı, sınıflar, eksik nedenleri, profiller, veri bileşenleri, ilan/proje analiz sayıları |
| GET | `/neighborhood-intelligence/admin/neighborhoods` | `?districtId&q&status&accessClass&minScore&maxScore&clusterId&sort=name\|district\|score\|coverage\|calculatedAt&order&page&limit≤100` | `NeighborhoodAdminList` | Mahalle listesi |
| GET | `/neighborhood-intelligence/admin/neighborhoods/:id` | — | `NeighborhoodAdminDetail` | Poligon, örnekleme girdisi, tüm puanlar. Bayat kaydın eski değerleri de döner (`fresh: false`) |
| GET | `/neighborhood-intelligence/boundaries` | — | `NeighborhoodBoundariesResponse` | 204 poligon + `status`, `overallScore`, `accessClass` (yanıt ~1,5 MB) |
| GET | `/neighborhood-intelligence/admin/recompute` | — | `{ job }` | Son işin ilerlemesi; süreç belleğindedir, API yeniden başlarsa `null` |
| POST | `/neighborhood-intelligence/admin/recompute` | `{ scope?: NEIGHBORHOODS\|LOCATIONS\|ALL, neighborhoodIds?, kind?, subjectIds?, force?, dryRun? }` | `NeighborhoodRecomputeResponse`, 200 | `dryRun: true` yalnız etkilenecekleri listeler. Aksi hâlde arka planda çalışır; denetim kaydı yazar. Süren iş varsa `409` |

Önceki `GET /neighborhood-intelligence`, `poi/categories`, `poi/stats`, `demographics/categories` ve `analysis/status` uçları aynı yoldadır. `analysis/status` yanıtı artık etkin durumu ve sürümleri verir; `dataAvailable` alanı kaldırıldı.

**Yaşam döngüsü:** yayınlama, ACTIVE'e alma ve konum onayı analizi arka planda başlatır. Konum değişince yalnız o ilan/projenin analizi bayatlar, mahalle endeksi yeniden hesaplanmaz. Veri sürümü değişince ilan/proje analizi sonraki okumada yenilenir; mahalle endeksi admin yeniden hesaplamasını bekler.

**Toplu işlem:** `npm run build`, sonra `node scripts/backfill-neighborhood-analyses.cjs` (varsayılan kuru çalıştırma; `--apply`, `--force`, `--scope=neighborhoods|locations|all`).

**Lisans ve yayın koruması:** OpenStreetMap (ODbL 1.0) ve Konya BB açık verisi (CC BY 4.0). `metadata.attributions` gösterilmek zorundadır. `NODE_ENV=production` iken `NEIGHBORHOOD_DATA_PUBLICATION_APPROVED=true` değilse kamuya açık uçlar `451 { code: 'NEIGHBORHOOD_DATA_NOT_LICENSED' }` döner. Deprem bayrağından bağımsızdır.
### FAZ 7 Paket 4 eklemeleri (yalnız ek alan)

- `neighborhoodAnalysis.categories[].classification`: kategorinin sınıfı; puan yoksa `null`.
- `neighborhoodAnalysis.dataCoverage.gridM`: örnekleme aralığı (m).
- `…/services` `items[].label`: hizmet türünün Türkçe adı.
- `GET …/admin/neighborhoods`: `missingReason=SERVICE_COVERAGE_NOT_VERIFIED|SETTLEMENT_DATA_INSUFFICIENT` filtresi; yanıtta `matchingIds` (sayfadan bağımsız, haritayı süzmek için).
- `GET …/admin/summary`: `profiles[].modelSilhouette`.
