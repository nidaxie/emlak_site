# YUVA – Mahalle Endeksi / Aşama 3: Nihai Entegrasyon

**Tarih:** 22.12.2026
**Dal:** `feature/deprem-guvenli-muhit`. Commit, push, merge ve deployment yapılmadı.
**Ortam:** Yalnız yerel Docker (`emlak`, 127.0.0.1:5433; site http://localhost:3002). Canlı ortama bağlanılmadı.
**Kapsam:** Konya; Karatay, Meram ve Selçuklu'daki 204 pilot mahalle ile platformdaki 24 ilan/proje.

---

## A. Özet

Mahalle Endeksi ve Deprem Analizi yerel Docker ortamında yeni arayüzle çalışıyor. Akaryakıt istasyonları ve ibadethaneler puana girdi (`yuva-nbh-access-v2`). Yönetim paneline Türkiye deprem haritası ve genişletilmiş Mahalle Endeksi ekranı eklendi.

| Konu | Durum |
|---|---|
| 204 KBB 2024 sınırı, 503 akaryakıt, 3.266 ibadethane | Doğrulandı |
| Güncelliği doğrulanamayan 144 akaryakıt kaydı | Pasif; silinmedi |
| 204 mahalle + 24 ilan/proje hesabı | Hatasız; 96 tam, 108 kısmi |
| 24 deprem analizi | Aşama 3 öncesiyle birebir aynı |
| Senaryo C | Sonuçları ve arayüzü yok |
| EPDK şarj verisi | Kapalı; veri yüklü değil |
| Yönetim ekranları (§13, §14) | Tamamlandı, tarayıcıda doğrulandı |
| Yedekten geri yükleme ve rollback | Veri içeren geçici veri tabanında doğrulandı |
| api ve web imajları | Yenilendi, sağlıklı |
| Karatay eğitim dağılımı | **Etkin**; boş hücre resmî toplamdan türetildi (§B.3) |

### Bu aşamada bulunan ve düzeltilen hatalar

| Hata | Nasıl bulundu | Düzeltme |
|---|---|---|
| Yönetim haritasında ülke ölçeğinde fay çizgileri çizilmiyordu. Sunucu 486 fay için boş geometri döndürüyordu. | Tarayıcıda çizilen piksel sayıldı | Geometri birleştirme düzeltildi; E2E testine çizilebilir geometri kontrolü eklendi |
| Rollback betiği veri içeren veri tabanında hata veriyordu (tek etkin eşleme sürümü kısıtı). | Geçici veri tabanında deneme | Güncelleme iki adıma ayrıldı; deneme yinelendi ve geçti |
| Yönetim Deprem ekranı 768 ve 1024 pikselde yatay taşıyordu. | Tarayıcı turu | Düzen düzeltildi |
| Yönetim Deprem ekranı telefonda (375 piksel) sağda boş şerit bırakıyordu. | 3002'de gerçek yönetici oturumu | Tablodaki gizli etiket kaydırma kutusunun içine alındı |
| Deprem büyüklüğü süzgeci 1440 pikselde alt alta diziliyordu. | Ekran görüntüsü incelemesi | Düzen düzeltildi |
| Adı olmayan yerlerde `hospital (w1202373632)` gibi teknik adlar görünüyordu. | Ekran görüntüsü incelemesi | "Hastane (adı kayıtlı değil)" biçiminde gösteriliyor |

---

## B. Veri setleri

### B.1 Hizmet verileri

| Veri | Aşama 2 | Aşama 3 |
|---|---|---|
| Akaryakıt istasyonu (puanda) | 647 kayıt, puanda değil | **503**, Ulaşım kategorisinde |
| Çıkarılan akaryakıt kaydı | – | **144** (yalnız KBB 2023 listesinde bulunan, güncelliği doğrulanamayan) |
| İbadethane (puanda) | 3.266 kayıt, puanda değil | **3.266**, Eğitim ve sosyal yaşam kategorisinde |
| Elektrikli araç şarjı (EPDK) | Yüklenmedi | Yüklenmedi; senkron ve yayın kapalı |
| Mahalle sınırı | 204 (KBB 2024) | Değişmedi |

Kaynaklar: OpenStreetMap (ODbL 1.0) ve Konya Büyükşehir Belediyesi Açık Veri Portalı (CC BY 4.0).

### B.2 Demografi

- **Kaynak:** TÜİK MEDAS 2025, ilçe düzeyi. Eğitim için tek kaynak MEDAS Ulusal Eğitim İstatistikleri'dir (kn=130).
- **Neden bu kaynak:** 2025 yılına ait, ilçe düzeyinde ve yaş kırılımlı. NIP il kartı yalnız karşılaştırma içindir ve birleştirilmedi.
- Demografi ilçe düzeyindedir, mahallelere dağıtılmaz ve puana girmez.

| İlçe | Doğrulanan değer | Eğitim dağılımı |
|---|---|---|
| Karatay | 74 / 74 | Gösteriliyor; 1 hücre türetildi, ayrı bayraklı |
| Meram | 74 / 74 | Gösteriliyor |
| Selçuklu | 74 / 74 | Gösteriliyor |

### B.3 Karatay eğitim verisi

Kaynakta tek boş hücre var: **18–21 yaş × İlköğretim**. Kapanış çalışmasında dört koşul ham dosyalardan yeniden hesaplandı ve TÜİK'in kendi sayfalarından denetlendi.

| Koşul | Sonuç | Kanıt |
|---|---|---|
| Aynı yıl ve nüfus kapsamı | Sağlandı | İki tablo da 2025, 6 yaş ve üzeri, aynı 31 ilçe ve 13 yaş grubu. TÜİK metaverisine göre kitle T.C. vatandaşlarıdır |
| Kategoriler ayrık ve eksiksiz | Sağlandı | TÜİK her kişi için tek bir "bitirilen en yüksek eğitim düzeyi" belirliyor. Kategori toplamları okuryazarlık tablosuyla 403/403 yaş–ilçe çiftinde aynı; 156 çiftte hiç boş hücre yok |
| Türetme tam 0 | Sağlandı | 23.231 okuryazar − (142 + 700 + 7.599 + 14.157 + 633) = **0** |
| Gizleme ve kullanım kuralları engel değil | Sağlandı | Aşağıda |

**Dördüncü koşulun dayanakları**
- TÜİK'in bu veri için açıkladığı gizlilik kuralı, bilgi talebiyle istenen *mahalle* düzeyi verilerde 15'in altındaki hücreler içindir ([metaveri, 7.2](https://veriportali.tuik.gov.tr/tr/press/58002/metadata)). İlçe tablosunda 1 ve 2 değerleri açıkça yayımlanmış (256 ve 183 hücre).
- MEDAS gizli veriyi "(1)" koduyla işaretliyor; bu hücrede kod yok.
- Herkese açık kaynaktan elde edilen veri gizli sayılmıyor ([5429 sayılı Kanun, m. 13](https://alomaliye.com/2005/11/18/turkiye-istatistik-kanunu-5429-sayili-kanun/)). Sonuç 0 kişi olduğundan kimse tanımlanamaz.
- Veriler kaynak gösterilerek izinsiz yeniden kullanılabiliyor ([TÜİK Yasal Uyarı](https://www.tuik.gov.tr/Kurumsal/Yasal_Uyari)).
- Sınır: TÜİK hücrenin neden boş olduğunu yazmıyor. Kanun metni ikincil bir siteden okundu, çünkü Resmî Gazete sitesine bu ağdan erişilemedi. Bu değerlendirme hukuki görüş değildir.

**Uygulama**
- Boş hücre sıfır varsayılmadı; değer yayımlanmış toplamdan hesaplandı. Ham dosyalar değişmedi, hücre kaynakta boş duruyor.
- Hiçbir sayı değişmedi; 12 satırın yalnız doğrulama durumu güncellendi.
- Hesabına bu hücre giren üç satır (İlköğretim, toplam, okuryazarlık oranı) `DERIVED_ZERO_FROM_VERIFIED_TOTAL` bayrağını ve hesap kanıtını taşıyor.
- Kullanıcı ekranında bir değerin TÜİK toplamından hesaplandığı yazıyor; yönetim ekranı da bunu gösteriyor.
- Betik (`prisma/derive-karatay-education.mjs`) koşulları her çalıştırmada yeniden sınar. Farklı yıl, farklı kapsam, gizli veri kodu, ikinci boş hücre ve 1 kişilik fark içeren beş bozuk girdinin beşini de reddetti. `--revert` ile geri alınabilir.
- Boş hücresi olan ve pilot dışında kalan diğer ilçelerde gizleme sürüyor.

Kanıt: `yuvaveriler/reports/mahalle-endeksi-a3/karatay-egitim-turetme.json`.

---

## C. Yöntem

| Konu | v1 | v2 |
|---|---|---|
| Hizmet türü | 14 | **16** |
| Ulaşım | Durak, sık seferli durak | + akaryakıt istasyonu (3 km) |
| Eğitim ve sosyal yaşam | İlkokul, ortaokul, lise | + ibadethane (400 m) |
| Kategori ağırlığı | 5 kategori, eşit (0,20) | Değişmedi |
| Kategori içi | Türlerin eşit ortalaması | Değişmedi |

- Hizmet puanı, mahalledeki örnek noktaların yüzde kaçının eşik uzaklığı içinde kaldığını gösterir. Uzaklık kuş uçuşudur.
- **3 km ve 400 m YUVA'nın yöntem varsayımıdır, resmî standart değildir.** 400 m için Mekânsal Planlar Yapım Yönetmeliği'ndeki semt camisi yürüme mesafesi dayanak alındı. 3 km için Türkiye'ye özgü bir standart bulunamadı.
- **K-Means v1 korundu.** Model v1'in kategori puanlarıyla çalışmaya devam ediyor. Girdiler 204/204 mahallede aynı, 51/51 profil değişmeden taşındı.
- v1 sonuçları silinmedi.

---

## D. Analiz sonuçları

### D.1 Genel puan (tam analizli 96 mahalle)

| | v1 | v2 |
|---|---|---|
| Ortalama | 79,50 | **80,76** |
| Ortanca | 86,01 | 86,75 |
| En düşük / en yüksek | 30,18 / 99,86 | 30,47 / 99,86 |
| Tam / kısmi | 96 / 108 | 96 / 108 |

Sıralama neredeyse aynı kaldı: Spearman 0,9982, ortalama sıra değişimi 1,19. 10 sıradan fazla değişen mahalle yok.

![Puan farkı dağılımı](docs/figures/mahalle-endeksi-a3/grafikler/puan-farki-dagilimi.png)

| En çok artan | Fark | Azalan | Fark |
|---|---|---|---|
| Hatıp | +4,80 | Beyhekim | −1,79 |
| Saraçoğlu | +4,65 | Selahaddini Eyyubi | −0,88 |
| Sille Ak | +4,39 | | |
| Uluğbey | +4,38 | | |
| Ayanbey | +3,98 | | |

### D.2 Kategoriler ve ilçeler

![Kategori ortalamaları](docs/figures/mahalle-endeksi-a3/grafikler/kategori-v1-v2.png)

| İlçe (tam analizli mahalle) | v1 | v2 |
|---|---|---|
| Karatay (29) | 78,71 | 80,00 |
| Meram (31) | 73,55 | 75,33 |
| Selçuklu (36) | 85,27 | 86,04 |

### D.3 İlan ve projeler

- **Mahalle:** 24 kaydın 12'si tam, 6'sı kısmi; 6'sında mahalle verisi yok (pilot bölge dışı).
- **Deprem:** 24/24 kayıt aynı; sonuç içeriklerinin özeti (md5) birebir eşit.
- Adres ile harita noktası uyuşmayan kayıtlarda genel puan gösterilmiyor. 25 m kontrolü korunuyor.

### D.4 Eşik duyarlılığı

![Eşik duyarlılığı](docs/figures/mahalle-endeksi-a3/grafikler/esik-duyarliligi.png)

- **Akaryakıt:** Kent çekirdeğinde 2 km'den sonra puan az değişiyor. Kırsalda eşik belirleyici: 3 km'de 14, 10 km'de 71.
- **İbadethane:** 400 m'den sonra artış yavaşlıyor. 250 m'ye inilseydi kent çekirdeği ortalaması 89'dan 72'ye düşerdi.

### D.5 İbadethanelerin Eğitim ve sosyal yaşam kategorisine etkisi

İbadethaneler kategorinin dörtte birini, genel puanın yüzde 5'ini oluşturuyor.

| Grup | Eğitim (v1) | İbadethane | Kategori (v2) |
|---|---|---|---|
| Tam analizli 96 mahalle | 79,4 | 91,2 | 82,4 |
| Kısmi 108 mahalle | 15,8 | 58,1 | 26,4 |
| Farkı 30 puanı aşan 64 mahalle | 14,9 | 86,0 | 32,7 |

**64 mahalledeki fark**
- Hepsinde ibadethane erişimi okul erişiminden yüksek; ters yönde fark yok.
- 59'u kısmi veri durumunda ve genel puan almıyor. Kalan 5'i: Hatıp (54), Ayanbey (47), Osman Gazi (36), Karahüyük (31), Erenköy (30).
- Bu mahallelerde kategori puanı okul erişimini olduğundan iyi gösterebilir. Okul puanı ortalaması 15 iken kategori 33 görünüyor.

**Ağırlık değişse ne olurdu? (96 mahalle)**

| Seçenek | Ortalama puan farkı | En büyük düşüş | Sınıfı değişen | Spearman |
|---|---|---|---|---|
| Uygulanan yöntem (dörtte bir) | – | – | – | – |
| İbadethaneye yarım ağırlık | −0,25 | −1,16 | 4 | 0,9997 |
| İbadethane hariç | −0,59 | −2,71 | 8 | 0,9991 |

**Değerlendirme:** Genel puan ve sıralama üzerindeki etki küçük. Onaylı yöntemi değiştirmek için yeterli gerekçe yok ve **değiştirilmedi**. Asıl sınırlama kategori puanının okunmasında. Tür bazlı ayrıntı kategori kartında açılıyor. Eğitim ile sosyal yaşamı ayrı göstermek ileride ele alınabilir.

---

## E. Kullanıcı ekranları

### E.1 Deprem Analizi

| Önce | Sonra |
|---|---|
| ![önce](docs/figures/mahalle-endeksi-a3/once/ilan-deprem-1440.png) | ![sonra](docs/figures/mahalle-endeksi-a3/sonra/ilan-deprem-1440.png) |

- **Kaldırılan:** Teknik ayrıntılar bölümü, AFAD parametre tablosu, sürüm bilgileri, "yüzdelik sıra" gibi terimler.
- **Eklenen:** Kaydedilen deprem sayısı kartı; iki grafiğin tablo görünümü.
- **Sadeleştirilen:** Skor açıklaması tek cümle. Skorun olasılık olmadığı ve bina dayanıklılığını göstermediği belirtiliyor.
- **Süzgeçler:** Uzaklık, zaman aralığı ve deprem büyüklüğü.
- **Harita:** Renkli altlık; fay ve deprem katmanları açılıp kapanıyor.

Hesaplama yöntemi, API sözleşmesi ve kayıtlı puanlar değişmedi.

### E.2 Mahalle Endeksi

| Önce | Sonra |
|---|---|
| ![önce](docs/figures/mahalle-endeksi-a3/once/ilan-mahalle-1440.png) | ![sonra](docs/figures/mahalle-endeksi-a3/sonra/ilan-mahalle-1440.png) |

- **Kaldırılan:** Çevresel Riskler ve formüllü anlatım. "Güvenli Muhit" adı arayüzde kalmadı.
- **Eklenen:** Kategori başına tür ayrıntısı, ilçe demografisi, en yakın akaryakıt istasyonu ve ibadethane.
- **Eksik veri:** Kısmi mahallelerde nedeni yazılıyor; düşük puan gibi gösterilmiyor.
- **Uyuşmazlık:** Adres ve konum farklı mahalledeyse puan yerine açıklama var ([önce](docs/figures/mahalle-endeksi-a3/once/ilan-uyusmazlik-1440.png), [sonra](docs/figures/mahalle-endeksi-a3/sonra/ilan-uyusmazlik-1440.png)).

Proje ekranları: deprem ([önce](docs/figures/mahalle-endeksi-a3/once/proje-deprem-1440.png), [sonra](docs/figures/mahalle-endeksi-a3/sonra/proje-deprem-1440.png)), mahalle ([önce](docs/figures/mahalle-endeksi-a3/once/proje-mahalle-1440.png), [sonra](docs/figures/mahalle-endeksi-a3/sonra/proje-mahalle-1440.png)). Mobil örnekler: [ilan deprem](docs/figures/mahalle-endeksi-a3/sonra/ilan-deprem-375.png), [ilan mahalle](docs/figures/mahalle-endeksi-a3/sonra/ilan-mahalle-375.png).

---

## F. Yönetim paneli

### F.1 Deprem Analizi

![Türkiye deprem haritası](docs/figures/mahalle-endeksi-a3/sonra/yonetim-deprem-secili-proje.png)

- **Harita:** MTA diri fayları, AFAD ve USGS depremleri, ilanlar ve projeler; dört katman ayrı açılıp kapanıyor.
- **Süzgeçler:** En küçük büyüklük, dönem ve kaynak.
- **Seçim:** İlan veya proje seçilince harita kayda gidiyor, 50 km daire çiziliyor ve kaydın tam analizi altta açılıyor.
- **Pencereler:** Depremde tarih, büyüklük ve türü, derinlik, yer, kaynak. Fayda ad ve kaynak.
- **Yük:** Yalnız görünen alan isteniyor. 401.133 olaydan en fazla 1.000'i, en büyükten başlayarak geliyor; sınıra ulaşıldığında ekranda yazıyor.
- İstatistikler, kaynaklar, yeniden hesaplama ve kayıt tablosu korundu. Deneysel deprem kümelemesi geri getirilmedi.

Ek görüntüler: [tüm ekran](docs/figures/mahalle-endeksi-a3/sonra/yonetim-deprem-1440.png), [yalnız faylar](docs/figures/mahalle-endeksi-a3/sonra/yonetim-deprem-yalniz-faylar.png), [mobil](docs/figures/mahalle-endeksi-a3/sonra/yonetim-deprem-375.png). Bu ekranın "önce" görüntüsü alınmadı; eski ekranda harita yoktu.

### F.2 Mahalle Endeksi

| Önce (FAZ 7) | Sonra |
|---|---|
| ![önce](docs/figures/faz7-paket4/admin-genel.png) | ![sonra](docs/figures/mahalle-endeksi-a3/sonra/yonetim-mahalle-1440.png) |

- **Beş kart:** Toplam 204, tam 96, kısmi 108, eksik/başarısız 0, güncellenmesi gereken 0.
- **Harita:** 204 sınır v2 puanına göre renkli. Kısmi mahalleler kesikli gri-mavi; sıfır puan rengi kullanılmıyor.
- **Hizmet katmanları:** Sağlık, toplu taşıma, eğitim, yeşil alan, günlük ihtiyaç, akaryakıt, ibadethane.
- **Ayrıntı:** Haritadan veya tablodan seçim ([tam](docs/figures/mahalle-endeksi-a3/sonra/yonetim-mahalle-detay-tam.png), [kısmi](docs/figures/mahalle-endeksi-a3/sonra/yonetim-mahalle-detay-kismi.png)).
- **Demografi ve veri kalitesi:** Yıl, düzey, kaynak ve doğrulanan değer sayısı ([Meram](docs/figures/mahalle-endeksi-a3/sonra/yonetim-mahalle-demografi-meram.png)).

### F.3 Yeni API uçları (salt okunur, yalnız ADMIN)

| Uç | Sınır | Gerçek veride ölçüm |
|---|---|---|
| `GET /hazards/admin/earthquake-map/events` | 2.000 kayıt (varsayılan 1.000) | 0,3 sn, 230 KB |
| `GET /hazards/admin/earthquake-map/faults` | 4.000 kayıt; uzakta sadeleştirilmiş | Sorgu: ülke ölçeğinde 0,34 sn, 371 KB; kent ölçeğinde 1–2 ms (ayrıntı aşağıda) |
| `GET /hazards/admin/earthquake-map/subjects` | Platform kayıtları | 0,03 sn |
| `GET /neighborhood-intelligence/admin/service-points` | 2.000 kayıt | 0,1–0,2 sn; yeni başlamış sistemde ilk istekler 3–6 sn |
| `GET /neighborhood-intelligence/admin/demographics` | 3 ilçe | 0,02 sn |

**Düzeltilen fay sorgusu** (yeni API imajı, `emlak` verisi, her görünüm 5 kez; HTTP ve oturum denetimi hariç)

| Görünüm | Fay / segment | Ortanca (ilk istek) | Boyut | Boş geometri |
|---|---|---|---|---|
| Türkiye, yakınlık 6 | 486 fay | 343 ms (388 ms) | 371 KB | 0 |
| Bölge, yakınlık 8 | 105 fay | 15 ms (624 ms) | 58 KB | 0 |
| Konya, yakınlık 10 | 28 segment | 1 ms (2 ms) | 8 KB | 0 |
| Konya merkez, yakınlık 12 | 5 segment | 1 ms (1 ms) | 2 KB | 0 |

Ülke ve bölge ölçeğinde çizgilerin haritada göründüğü, düzeltmeden sonra gerçek verinin geçici kopyasında tarayıcıyla doğrulandı. Son kontrolde ülke (yakınlık 6) ve kent (yakınlık 11) ölçeğinde çizgilerin göründüğü 3002'de gerçek yönetici oturumuyla da doğrulandı. Oturum denetimi dahil istekler ülke ölçeğinde 0,07–0,77 sn, kent ölçeğinde 7–11 ms sürdü.

---

## G. Docker ve veri tabanı

- **Migration:** `20261224120000_mahalle_endeksi_a3` aktif veri tabanında ve `emlak_test`'te uygulandı. Kapanışta `20261225120000_district_demographics_quality` eklendi: yalnız boş geçilebilir iki kolon.
- **Yedek:** `docker-data/backups/emlak-pre-mahalle-endeksi-a3-20261221.dump` (161.892.774 bayt, sha256 `f3c78e2a…bde4f18`). Karatay değişikliğinden önce demografi ve sürüm tabloları ayrıca yedeklendi: `emlak-demografi-pre-karatay-20261222.dump`.

### Geri yükleme ve rollback denemesi

Yalnız bu iş için açılan `emlak_a3_verify` veri tabanında yapıldı; aktif veri tabanına dokunulmadı.

| Adım | Sonuç |
|---|---|
| Yedeği geri yükleme | Hatasız, 50 sn; 405.704 deprem kaydı, 210.598 hizmet noktası, 19 ilan, 6 proje |
| Migration + veri düzenlemesi + yeniden hesaplama | 204/204 ve 24/24; puanlar aktif veri tabanıyla aynı |
| Rollback, ilk deneme | **Hata.** İşlem bütünüyle geri sarıldı, yarım durum kalmadı |
| Rollback, düzeltmeden sonra | Başarılı: 647 akaryakıt, eski eşleme, 14 tür, v1 puanları yedekle aynı |
| Yeniden uygulama | Başarılı; aktif veri tabanıyla aynı |

Rollback şunları **geri getirmez**: Senaryo C satırları, sürüm kayıtları ve demografi doğrulama durumları. Bunlar için yedek gerekir. Karatay eğitim durumu ayrıca `derive-karatay-education.mjs --revert` ile geri alınır. v2 satırları rollback sonrasında da saklanır.

Deneme sonunda geçici veri tabanı silindi.

### İmajlar

- `api` ve `web` kapanış değişikliklerinden sonra yeniden derlendi ve başlatıldı. Üç servis de sağlıklı.
- PostgreSQL kapsayıcısı yeniden oluşturulmadı, volume'e dokunulmadı.
- Aktif veri tabanının analiz ve kullanıcı verisi özetleri işlem öncesi ve sonrasında aynı.
- C: sürücüsünde 6,7 GB boş alan kaldı (%98 dolu).

---

## H. Testler

| Test | Sonuç |
|---|---|
| Birim testleri | **PASS** 320/320 |
| E2E testleri (yeni yönetim uçlarının yetki testleri dahil) | **PASS** 244/244 |
| Aşama 1 veri doğrulaması | **PASS** 20/20 |
| ESLint (API ve web), web TypeScript, web üretim derlemesi | **PASS** |
| API TypeScript (`src`) | **PASS** 0 hata |
| API TypeScript (`test`) | **PASS** 0 hata (önce 85) |
| Dört kullanıcı ekranı × 5 genişlik (3002) | **PASS** 120/120 kontrol |
| İki yönetim ekranı × 5 genişlik | **PASS** 50/50 kontrol |
| Deprem haritası etkileşimi (yönetim) | **PASS** 10/10 |
| Mahalle haritası etkileşimi (yönetim) | **PASS**; ilk turda 14/16. Kalan ikisi test betiğinden kaynaklandı: harita tıklaması yeniden denenip geçti (2/2), ayrıntı içeriği çıktıdan doğrulandı |
| Kullanıcı ekranı süzgeç, katman ve uyuşmazlık kontrolleri | **PASS** 7/7 |
| Web birim testleri | **NOT RUN**; projede yok |
| 3002 kullanıcı ekranı, Karatay ilanı (yeni imaj) | **PASS**; eğitim dağılımı ve türetme notu görünüyor |
| 3002'de gerçek yönetici oturumuyla deneme (oturumu kullanıcı açtı) | **PASS**; bulunan bir mobil taşma düzeltildi ve yeniden denendi |
| Ekran okuyucu ve otomatik erişilebilirlik taraması | **NOT RUN** |

Genişlikler: 375, 768, 1024, 1440 ve 1920 piksel. Her ekranda harita altlığı, harita verisi, yatay taşma, konsol hatası ve eski adlar denetlendi.

**Notlar**
- Yönetim ekranları, gerçek verinin geçici kopyası ve test yöneticisiyle ayrı bir sunucuda denendi. Kapanışta 3002'deki yedi yönetim ucu da oturumsuz ve sahte anahtarlı isteği 401 ile reddetti. Yönetici olmayan rollerin 403 aldığı E2E ile doğrulandı.
- **85 TypeScript hatası:** Aynı 85 hata, deprem ve mahalle geliştirmelerinden önceki `f30d167` (10.12.2026) sürümünde de var. İki yardımcı işlevin dönüş türü, bir dizi türü ve bir boş değer denetimi düzeltildi. `any` kullanılmadı, test beklentileri değişmedi.
- **Kapanış E2E'si:** İlk tur 201/244 ile başarısız oldu. 43 hatanın tümü 5 saniyelik süre aşımıydı; 42'si tek bir test dosyasının açılışından kaynaklandı. Süre sınırı ve kod değiştirilmeden yinelenen tam tur 244/244 geçti. Yavaşlığın kök nedeni ayrıca araştırılmadı.
- **Okul ve ibadethane ayrımı:** 3002'de Akabe (Karatay) ilanında İlkokul 69,8, Ortaokul 83,7, Lise 100 ve İbadethane 95,4 ayrı satırlarda ve ayrı açıklamalarla görünüyor. Ayrım kategori satırı açılınca görülür; kapalı satırda yalnız birleşik puan yazar.
- **Yönetici oturumu (3002):** Deprem ekranında kartlar (24 toplam, 24 güncel), fay çizgileri ve kayıt seçimi; Mahalle Endeksi ekranında kartlar (204 / 96 / 108 / 0 / 0), 204 sınır, akaryakıt, ibadethane ve sağlık katmanları, mahalle ayrıntısı ve demografi tablosu denetlendi. Yeniden hesaplama çalıştırılmadı, parola görülmedi veya kaydedilmedi.
- **Taşma ölçütü:** Önceki turun ölçütü mobil taşmayı kaçırabiliyordu. Düzeltmeden sonra yönetim ekranları 375, 768, 1024 ve 1920 pikselde, ilan ekranları 375 ve 768 pikselde, proje ekranları 375 pikselde doğru ölçütle yeniden denetlendi; taşma yok.
- **İlk istek yavaşlığı:** Yeni başlamış sistemde bazı yönetim istekleri bir kez 1,6–5,6 saniye sürdü. Aynı istekler ısındıktan sonra 0,2 saniyenin altında; veri tabanı sorgusu 0,12 saniye.
- **Veri özeti:** 24/24 deprem analizi, v1 ve v2 puanları ile kullanıcı verisi kapanış öncesiyle birebir aynı.
- E2E'nin ilk iki turunda sırasıyla 4 ve 2 test başarısız oldu. Bir test, makine meşgulken 5 saniyelik sınırı aştı ve ardından gelen testleri bozdu. Boş makinede aynı test 2,5 saniye sürdü ve tam tur geçti. Test süresi sınırı değiştirilmedi.
- Kapsayıcı yeni başlamışken üç tarayıcıyla yüklenildiğinde ilan deprem haritası iki kez 30 saniyede açılmadı. Yinelenen turlarda sorun görülmedi; ilk istek 0,7 saniye sürdü.

---

## I. Değiştirilen dosyalar

Kaldırılan dosya yok.

| Alan | Dosyalar | Gerekçe |
|---|---|---|
| Veri tabanı | `prisma/migrations/20261224120000_mahalle_endeksi_a3/`, `prisma/sql/mahalle-endeksi-a3-rollback.sql`, `import-mahalle-endeksi-a3.mjs`, `mahalle-endeksi-a3-sensitivity.mjs` | v2 görünümü, 144 kaydın pasifleştirilmesi, duyarlılık ölçümü |
| Endeks | `analysis/service-access-scoring.ts`, `neighborhood-features.ts`, `access-presentation.ts`, `informational-services.ts`, `neighborhood-index.service.ts`, `location-neighborhood.service.ts` | 16 tür, v1 girdilerinin korunması |
| Demografi | `demographics/demographics.service.ts`; `prisma/derive-karatay-education.mjs`, `migrations/20261225120000_district_demographics_quality/` (kapanış) | Yönetim özeti, veri kalitesi, türetme bayrağı ve kanıtı |
| Yönetim API'si | `hazards/earthquake-admin-map.service.ts`, `neighborhood-admin-map.service.ts` ve DTO'ları, iki controller ve modül | Harita verisi |
| Deprem sorguları | `earthquake-analysis.queries.ts` | Yalnız iki yardımcı dışa açıldı; hesap değişmedi |
| Yönetim arayüzü | `admin-earthquake-map.tsx`, `admin-map-parts.tsx`, `admin-district-demographics.tsx` (yeni); `admin-earthquake-analysis.tsx`, `admin-safe-neighborhood.tsx` | §F |
| Kullanıcı arayüzü | `components/analysis/*`, `components/location/*`, `project-detail-page.tsx` | §E |
| Testler | `mahalle-endeksi-a3.spec.ts`, `earthquake-admin-map.spec.ts`, iki E2E dosyası ve ortak test verisi | v2 değerleri ve yönetim uçları |
| Tür düzeltmeleri (kapanış) | `admin-audit`, `admin-properties`, `properties`, `public-agents` E2E dosyaları | 85 TypeScript hatası |

Çıktılar: `yuvaveriler/reports/mahalle-endeksi-a3/` ve `docs/figures/mahalle-endeksi-a3/`.

---

## J. Kalan sınırlamalar

**Veri**
- 108 mahalle genel puan alamıyor. 106'sında market kapsamı doğrulanamadı; 30'unda yerleşim alanı verisi yetersiz. Bir mahallede iki neden birlikte bulunabilir.
- Karatay eğitim dağılımında bir hücre türetilmiş değerdir (§B.3).
- Demografi mahalle düzeyinde yayımlanmıyor.
- Uzaklıklar kuş uçuşu; yol ağı kullanılmıyor.

**Yöntem**
- 3 km ve 400 m eşikleri YUVA varsayımı.
- Okula uzak, ibadethaneye yakın mahallelerde Eğitim ve sosyal yaşam puanı okul erişimini olduğundan iyi gösterebilir (§D.5).

**Yayından önce çözülmesi gerekenler**
- AFAD ve MTA verilerinin yayın izni.
- EPDK verisinin saklama ve yayın izni.
- OpenStreetMap türev verisi için ODbL yükümlülüklerinin değerlendirilmesi.
- Disk doluluğu (%98).
