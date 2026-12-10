# FAZ 4B.2 Raporu: Profesyonel Başvuru ve Ortak Proje Paneli

Tarih: 10.12.2026 · Branch: `dev/entegrasyon` (HEAD `df38f73`, commit/push yapılmadı)

## Kanıtlar

- **Web:** `tsc --noEmit`, `npm run lint` ve `npm run build` temiz.
- **API:** `nest build` geçti. Unit testler 24 suite / **101 test** geçti.
- **API E2E:** `--runInBand`, `emlak_test` + `yuva-e2e-storage` üzerinde 13 suite / **109 test** geçti. Yeni assertion'lar:
  - sahip proje filtreleri (`cityId`/`districtId`/`sort`)
  - `summary.construction`
  - `documentCompletion`
  - profil alanını `null` ile temizleme
- **Tarayıcı kabulü:** Headless Chromium (CDP) ile izole test API (3101) ve web (3103) üzerinde, `emlak_test` verisiyle çalıştırıldı.
  - Ana koşu: **96/96 PASS**.
  - Ek görsel koşusu: **5/5 PASS** (kapak yükleme, logo kaldırma, 5 MB sınırı).
  - Ekran görüntüleri: `scratchpad/accept/shots4b2/`.
- **Docker:** `api` ve `web` imajları yeniden derlendi. `localhost:3002` → 200 döndü; `/proje-paneli`, `/profesyonel-basvuru`, `/api/v1/health` da 200 döndü.
- **Dev DB `emlak`:** Satır sayıları Docker yenilemesinden önce ve sonra aynı (diff boş).

## Kabul sonuçları

| Kriter | Sonuç | Kanıt |
| --- | --- | --- |
| PROFESSIONAL APPLICATION UI | PASS | 3 tip kartı; `/emlakci-basvuru` → `/profesyonel-basvuru` |
| THREE APPLICATION FORMS | PASS | Emlakçı: firma adı var, belge no yok. Müteahhit: firma adı yok, belge no var. İnşaat firması: ikisi de var |
| TC/VKN INPUT AND VALIDATION | PASS | Rakam dışı karakterler siliniyor, 11 hane sınırı var; 9 hane girilince doğrulama mesajı çıkıyor |
| DOCUMENT UPLOAD UI | PASS | Tipe göre 2/2 veya 3/3 belge; yanlış dosya türü reddediliyor; görüntüleme ve indirme ayrı butonlarda |
| APPLICATION LIFECYCLE | PASS | Kaydedilmemiş değişiklik veya eksik belge varken gönderim engelleniyor. PENDING salt okunur. REJECTED gerekçeyi gösteriyor ve "Başvuruyu düzenle" ile DRAFT'a dönüyor. Taslağın tipi onay penceresi + `DELETE /me` ile değişiyor |
| ROLE AND SESSION REDIRECTION | PASS | Onaylanınca oturum yenilenip `/proje-paneli`'ne gidiyor. Profesyonel kullanıcı başvuru sayfasına girerse paneline yönleniyor. Rol uyuşmazlığında erişim engeli ekranı çıkıyor |
| SHARED PROJECT PANEL | PASS | Müteahhit ve inşaat firması aynı kabuğu kullanıyor; kenar çubuğu ayrı localStorage anahtarında. USER, AGENT ve ADMIN engelleniyor. Askıya alınmış profil uyarısı görünüyor |
| PROJECT DASHBOARD | PASS | 6 kart gerçek sayılarla (4/3/1/0/1/1); inşaat grafiği, son projeler, ilan özeti, profil kartı |
| PROJECT LIST AND FILTERS | PASS | Sekmeler, arama, inşaat durumu filtresi, en eski/en yeni sıralama URL durumunda tutuluyor. Başka hesabın projesi listede yok. Public proje linki yok |
| PROJECT EDITOR | PASS | 7 adım. Tarih gg.aa.yyyy maskesiyle giriliyor, API'ye ISO gidiyor. Teslim tarihi başlangıçtan önce olamıyor. Sahte koordinat üretilmiyor (`latitude` null) |
| PROJECT DRAFT AND PUBLISHING | PASS | Konut tipi adımından önce taslak `clientRequestId` ile otomatik oluşturuluyor. Eksik alanlar listesi ve "Adıma git" çalışıyor. Yayınlanan proje ACTIVE oluyor |
| UNIT TYPE MANAGEMENT | PASS | Satıştaki ≤ toplam, net ≤ brüt kontrolleri var. Fiyat girilmezse "Fiyat belirtilmedi" yazıyor, 0 TL gösterilmiyor. Toplam konut otomatik hesaplanıyor |
| PROJECT AMENITIES UI | PASS | Olanaklar checkbox ile seçiliyor; "proje sahibinin beyanıdır" notu var |
| PROJECT GALLERY AND FLOOR PLANS | PASS | Dosya tipi kontrolü, çoklu yükleme, kapak seçme, sıralama, kat planı yükleme. Yayındaki projenin son görseli silinemiyor |
| PROJECT EDITING AND STATUS MANAGEMENT | PASS | Menüden onaylı pasife alma ve silme. Silme penceresi bağlı ilanların silinmeyeceğini söylüyor; silme soft delete. Kaydedilmemiş değişiklik uyarısı çıkıyor. Başka hesabın projesi "erişim yok" olarak açılıyor |
| NORMAL PROPERTY MANAGEMENT | PASS | `/developer-properties` ile mevcut liste ve editör kullanılıyor; yalnız hesabın kendi ilanları görünüyor; başka hesabın ilanı düzenlenemiyor |
| PROJECT PROPERTY SELECTION | PASS | Bağlı proje ilanda önceden seçili geliyor; seçimde yalnız hesabın kendi projeleri listeleniyor |
| PROFESSIONAL PROFILE UI | PASS | Firma için "Firma adı / Firma logosu", müteahhit için "Ad soyad / Profil fotoğrafı" etiketleri. Kilitli alanlar salt okunur. Kaydetme çalışıyor |
| PROFILE IMAGE AND COVER MANAGEMENT | PASS | Logo ve kapak yükleniyor; logo onayla kaldırılıyor ve kapak korunuyor; yanlış tür ve 5 MB üstü dosya reddediliyor |
| PROJECT AND PROPERTY SHOWCASE UI | PASS | Ortak seçim penceresi; ilan ve proje vitrini ayrı kaydediliyor (1/4 ve 2/4); yalnız yayındaki kayıtlar seçilebiliyor. Yayından düşen kayıt için uyarı çıkıyor ve sessizce kaydetme engelleniyor |
| REAL API INTEGRATION | PASS | Tüm ekranlar gerçek API ile çalışıyor; mock modda bilgi ekranı gösteriliyor. 404/403 için "erişim yok" ekranı, 409 için son görsel kuralı uygulanıyor |
| OWNERSHIP AND SESSION ISOLATION | PASS | İki hesap çapraz testi: proje ve ilan erişimi engelleniyor. Hesap değişince önceki hesabın verisi görünmüyor; cache anahtarları `['dev', userId]` ile ayrık |
| RESPONSIVE UI | PASS | 320/390/768/1024/1440/1920 genişliklerinde 6 panel sayfası ve başvuru sayfasında yatay taşma yok. Erişilebilirlik otomatik araçla (axe vb.) ölçülmedi |
| EXISTING SYSTEM REGRESSION | PASS | USER `/hesabim` ve `/ilan-ver`; AGENT profil ve ilanlar; ADMIN projeler ve başvurular; public `/`, `/ilanlar`, `/emlakcilar` çalışıyor. Unit ve E2E testlerin hepsi geçti |

- EXISTING USER/AGENT/ADMIN SYSTEM = PRESERVED
- DEVELOPMENT DATA = PRESERVED (dev `emlak` satır sayıları değişmedi; yazma testleri yalnız `emlak_test` üzerinde yapıldı)
- ELIF SOURCE CODE = UNCHANGED (hazards, deprem, Neighborhood Intelligence, POI, demografi ve mahalle sınırı dosyalarına dokunulmadı)

## Değişiklik özeti

### Backend (küçük eklemeler)
- `/projects/me` sorgusuna `cityId`, `districtId` ve `sort` eklendi.
- `/projects/me/summary` yanıtına `construction` dağılımı eklendi.
- `GET /professional-applications/me` yanıtına `documentCompletion` eklendi.
- **Kabulde bulunan hata düzeltildi:** `PATCH /developers/me` isteği `description: null` ile gelince 500 dönüyordu. `blankToNull` artık null'a karşı güvenli.

### Web
Yeni dosyalar:
- `components/developer/developer-overview.tsx`
- `components/developer/developer-projects.tsx`
- `components/developer/project-editor.tsx`
- `components/developer/developer-profile.tsx`
- `components/developer/project-ui.tsx`
- `hooks/use-developer.ts`
- `services/developer-panel.ts`

Mevcut bileşenlerin yeniden kullanımı:
- `AgentShell` (`developer` varyantı)
- `PropertyEditor` (`DEVELOPER` modu ve bağlı proje seçimi)
- `UserListings` (`developer` modu)
- `ShowcasePickerDialog`: vitrin seçim penceresi emlakçı profilinden ortak bileşene çıkarıldı; emlakçı profili de aynı bileşeni kullanıyor.

### Dokümanlar
`docs/api-endpoints.md` ve `docs/frontend-integration.md` güncellendi.

## Notlar

- **Test ortamı:** Test API'si tohumlama için `AUTH_RATE_LIMIT=1000` ile çalıştırıldı. Bu yalnız test ortamının değişkeni; kod ve `.env` değişmedi.
- **Bilinen, kapsam dışı:** `GET /hazards/properties/:propertyId` yetkilendirme açığı ve hazards lint hataları (Elif'in kodu).
- Production-ready iddiası yoktur.

**FAZ 4B.2 = COMPLETE / FAZ 4B.3 = READY**
