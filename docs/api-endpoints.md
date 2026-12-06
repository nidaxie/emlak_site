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
| GET    | `/properties/:id`                       | Opsiyonel | —       | —                             | `PropertyDetail`                    | Public detay            |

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
