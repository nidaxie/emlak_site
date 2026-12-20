# YUVA – FAZ 7 / Paket 2: Güvenli Muhit Analiz Algoritması ve Makine Öğrenmesi Raporu

Tarih: 19.12.2026 · Dal: `feature/deprem-guvenli-muhit` (HEAD `fe1c349`, commit yapılmadı)
Algoritma: `yuva-nbh-access-v1` · Kümeleme: `yuva-nbh-kmeans-v1` · Veri: `konya-pilot-2026-12-19-361ee74d`

## Özet

- Konya'nın Karatay, Meram ve Selçuklu ilçelerindeki 204 mahallenin tamamı gerçek veriyle analiz edildi. **96 mahalle için tam endeks** üretildi. 108 mahalle `PARTIAL_DATA` durumunda kaldı ve bunlara puan verilmedi; 106'sında eksik olan, market verisinin kent dışında doğrulanamamasıdır.
- Endeks, mahalledeki konut noktalarının yüzde kaçının bir hizmete belirli mesafede olduğunu ölçer. 5 kategori ve 14 hizmet türü eşit ağırlıklıdır. Ortanca 86,0; en düşük 30,2 (Erler), en yüksek 99,9 (Kalenderhane).
- Mahalle sıralaması kararlıdır: denenen senaryolarda sıra korelasyonu 0,98 ve üzeri, rastgele 1.000 ağırlıkta ortanca 0,976. **Mutlak puan ve sınıf ise mesafe eşiklerine duyarlıdır**: eşikler %20 daraltılınca 96 mahalleden 24'ünün sınıfı değişir.
- K-Means k=2 seçti (Silhouette 0,581). Kümeler kent içi ile kent çeperini ayırır; pratikte endeksi 70 civarından bölmekle aynı sonucu verir. Bu, modelin yeni bir bilgi keşfettiği anlamına gelmez (§17).
- Puanlamaya başlamadan önce Paket 1 verisinde ciddi kapsam boşlukları bulundu (OSM, resmî otobüs duraklarının yalnız %21'ini içeriyordu). Belediyenin açık verisiyle tamamlandı.

> **Güvenli Muhit endeksi suç güvenliği, bina güvenliği veya kesin yaşam güvenliği ölçümü değildir.** Günlük hizmetlere kuş uçuşu erişimi ölçer. Deprem puanını ve demografiyi içermez.

---

## 1. Paket 2'nin amacı

Paket 1'de hazırlanan mahalle sınırları ve hizmet noktalarından (POI) matematiksel olarak açıklanabilir bir erişim puanı üretmek, mahalleleri benzer erişim profillerine ayırmak ve ilan/proje koordinatına özel erişimi hesaplamaktır. Uygulama API'si ve otomatik yaşam döngüsü Paket 3'ün, arayüz Paket 4'ün işidir; ikisine de başlanmadı.

## 2. Veri setleri ve başlangıç durumu

| Ölçü | Paket 2 öncesi | Sonrası |
|---|---:|---:|
| POI (ham) | 201.459 | 206.685 |
| POI (kanonik) | 131.790 | 135.998 |
| Mahalle sınırı | 12.146 | 12.146 |
| Migration | 30 | 31 |
| `neighborhood_analyses` | 0 | 204 |
| `location_analyses` (deprem) | 24 | 24 (tümü COMPLETED) |
| Kullanıcı / ilan / proje | 19 / 19 / 6 | 19 / 19 / 6 |

Mevcut POI'lerin ham alanları ve korunan 43 tablonun içeriği, ekleme işlemi öncesi ve sonrası parmak iziyle karşılaştırıldı; değişmedi.

**Bu pakette indirilen ek dosyalar.** Kapsam boşlukları görülünce aşağıdaki açık veriler indirildi. Her indirme için ayrıca onay istenmedi; Paket 1'deki "güvenilir kaynaklardan eksik verileri temin et" talimatına dayanıldı.

| Dosya | Kaynak ve lisans | Kullanım |
|---|---|---|
| GTFS 2026-11 | Konya BB, CC BY 4.0 | Duraklar ve sefer sıklığı |
| Aile sağlığı merkezleri 2024 | Konya BB, CC BY 4.0 | ASM |
| ATM konumları | Konya BB, CC BY 4.0 | Banka/ATM boşlukları |
| KonyaKart dolum noktaları | Konya BB (portalda CC BY 4.0 kayıtlı) | Bayi olan marketler |
| Bankalar, sağlık tesisleri, AVM | Konya BB, CC BY 4.0 | Yalnız kapsam denetimi |
| Konut alanları (`landuse=residential`) | OpenStreetMap, ODbL | Örnekleme alanı |

Okul ve pazar yeri kayıtları Paket 1'de indirilen dosyalardan geldi. Adres, boyut ve SHA-256 değerleri: `yuvaveriler/metadata/faz7-paket2-sources.json`.

## 3. Paket 1 teknik düzeltmeleri

### 3.1 POI sorguları

| Kontrol | Bulgu | İşlem |
|---|---|---|
| En yakın tesis sırası | 1.020 sonuçtan 1'i yanlış tesis (fark 0,996 m): PostGIS `<->` küre, `ST_Distance` elipsoit kullanır | 16 aday `<->` ile alınır, gerçek mesafeyle sıralanır |
| Mahalle dışı hizmet sayısı | Kayıtlı `neighborhoodId`'ye dayanıyordu; poligon yoksa "dışarıda" deniyordu | Poligona göre sayılır; poligon yoksa `NULL` |
| Kanonik kayıt zinciri / bozuk koordinat | 0 / 0 | – |
| Mahalle kimliği poligonla uyuşmayan pilot hizmet | 0 | – |
| Ön işleme betiğinin yeniden koşusu | Paket 2 eklerini tekrar sayıp 60 kayıt daha işaretleyecekti | Ekler o adımın dışında; kuru çalıştırmada değişecek kanonik kayıt 0 |

Sıra hatası için regresyon testi yazıldı. Test, eski sorgunun 5.000 m'deki tesisi 4.995 m'dekinin önüne koyduğu bir durumu kurar (`apps/api/test/neighborhood-service-access.e2e-spec.ts`).

### 3.2 Veri kapsamı

Puanlamadan önce OSM kapsamı resmî kayıtlarla karşılaştırıldı (pilot alan):

| Hizmet | Resmî kayıt | OSM'de ≤100 m eşi olan |
|---|---:|---:|
| Otobüs/tramvay durağı | 4.254 | 902 (%21) |
| Aile sağlığı merkezi | 85 | 18 (%21) |
| Okul | 459 | 312 (%68) |
| Semt pazarı | 60 | 15 (%25) |
| ATM | 204 | 84 (%41) |
| Eczane (≤250 m) | 509 | 476 (%94) |

OSM tek başına kullanılsaydı eksik harita verisi "düşük erişim" gibi görünecekti. 5.226 resmî kayıt eklendi: 4.256 durak, 479 okul, 225 market, 120 ATM, 86 ASM, 60 pazar. Aynı tesisin OSM kaydı silinmedi, resmî kayda bağlandı. İşlem tek transaction'dır; hata simülasyonunda geri alındı, ikinci koşuda 0 kayıt ekledi.

### 3.3 Demo konumları

12 demo ilan/proje pini, kayıtlı mahallesinin içine taşındı. Güncelleme uygulama API'siyle, demo sahipleri adına yapıldı; gerçek kullanıcı verisine dokunulmadı.

| Kayıt | Mahalle | Eski konum | Sınır dışı (m) | Yeni konum |
|---|---|---|---:|---|
| Güney Cepheli 2+1 Daire | Sancak | 37.95318, 32.48262 | 2.696 | 37.958076, 32.524032 |
| Eşyalı 1+1 Daire | Bosna Hersek | 37.94392, 32.50388 | 6.538 | 38.009909, 32.528556 |
| Aileye Uygun 3+1 Daire | Feritpaşa | 37.89231, 32.48684 | 327 | 37.886006, 32.4912 |
| Yenilenmiş 2+1 Daire | Fetih | 37.88012, 32.51796 | 874 | 37.873757, 32.540075 |
| Bahçeli 4+1 Müstakil Ev | Köyceğiz | 37.84105, 32.43572 | 1.757 | 37.866529, 32.422396 |
| Geniş Bahçeli 3+1 Ev | Akabe | 37.89512, 32.53147 | 2.823 | 37.864297, 32.535717 |
| Özel Havuzlu 5+1 Villa | Harmancık | 37.86014, 32.39978 | 5.333 | 37.827524, 32.457764 |
| Modern Tasarımlı 4+1 Villa | Kalabak (İzmir) | 38.34185, 26.75176 | 4.578 | 38.352543, 26.820158 |
| Yatırımlık Satılık Arsa | Akabe | 37.90233, 32.54371 | 3.704 | 37.86655, 32.535717 |
| Geniş Satılık Arsa | Ali Ulvi Kurucu | 37.82192, 32.43105 | 12.191 | 37.740257, 32.559517 |
| Arven Park Konutları | Yazır | 37.97122, 32.51846 | 234 | 37.959566, 32.504308 |
| Ege Bahçe Konutları | Zeytinalanı (İzmir) | 38.32962, 26.78512 | 5.930 | 38.368133, 26.840919 |

Mevcut yaşam döngüsü 12 deprem analizini yeni koordinatta yeniden hesapladı (ör. Arven Park 11,21 → 11,46; İzmir villa 88,90 → 89,85). Formül değişmedi, yalnız girdi koordinatı değişti. Mahalle uyuşmazlığı 16'dan 4'e indi. Kalan 4 kayıt sınıra yakındır ve düzeltme listesinde olmadığı için bırakıldı.

## 4. Özellik çıkarma süreci

1. Mahalle poligonu ile OSM konut alanı kesiştirilir.
2. Kesişime EPSG:3035 düzleminde 250 m ızgara yerleştirilir.
3. Her noktadan 14 hizmet türünün en yakın kanonik tesisine jeodezik mesafe hesaplanır. Sınır dışındaki tesisler de sayılır.
4. Mesafe özetleri, sayı, yoğunluk ve komşu mahalleden karşılanma payı mahalleye toplanır.

![Örnekleme](docs/figures/faz7-paket2/ornekleme-semasi.svg)

*Harmancık'ta 44 noktanın 5'i bir ASM'ye 500 m içindedir; ASM hizmet puanı 11,4'tür.*

## 5. Özellik matrisi ve veri sözlüğü

204 satır, 111 sütun. Sütun açıklamaları `yuvaveriler/metadata/faz7-paket2-data-dictionary.csv` dosyasındadır. Her tür için sayı, ortalama ve ortanca mesafe, eşik içi pay, uzak pay (eşiğin iki katından uzak) ve komşudan karşılanma payı; her kategori için sayı, çeşitlilik ve km² yoğunluğu bulunur.

![Mesafe dağılımları](docs/figures/faz7-paket2/ozellik-dagilimlari.svg)

*Parklar ve duraklar çoğu mahallede eşiğin çok altındadır. ASM'de tipik mesafe 500 m eşiğinin üzerindedir; kategoriler arasında en ayırt edici hizmetlerden biri budur.*

![Korelasyon](docs/figures/faz7-paket2/korelasyon.svg)

*Korelasyonlar 0,53–0,84 arasındadır. Kategoriler bağımsız değildir; ağırlık değişiminin sırayı az etkilemesinin nedeni budur.*

Puanlanmayan türler (kreş, üniversite, kütüphane, kültür, spor, fırın, posta, diş kliniği, doğal alan) için veri kapsamı doğrulanamadı.

## 6. Grid örnekleme yaklaşımı

| Izgara | Nokta | Süre | Ort. mutlak fark | En büyük fark | Sıra korelasyonu | Sınıfı değişen |
|---|---:|---:|---:|---:|---:|---:|
| 100 m | 192.207 | 133 sn | 0,45 | 1,99 | 0,998 | 2 |
| **250 m (seçilen)** | 34.733 | 26 sn | – | – | – | – |
| 500 m | 13.711 | 12 sn | 0,16 | 3,70 | 1,000 | 1 |
| Tüm alan, 250 m | 108.164 | 75 sn | 4,27 | 41,84 | 0,988 | 13 |

- **250 m seçildi**, çünkü 100 m beş kat maliyetle ortalama yarım puandan az fark üretir.
- 500 m'nin çok yakın çıkması kısmen yapısaldır: 20'den az nokta düşen mahallede adım yarılandığı için küçük mahallelerde iki çözüm aynı ızgarayı kullanır.
- Asıl önemli seçim **nereden örneklendiğidir**. Tarla ve boş araziyi katmak bir mahallenin puanını 42 puana kadar düşürür.
- Yerleşim poligonu olmayan veya hizmetlerin yarısından azını kapsayan 30 mahallede tüm alan örneklendi (`AREA_FALLBACK`). Bunların hiçbirine endeks verilmedi.

## 7. Mesafe ve kapsama hesapları

Mesafe, WGS84 elipsoidi üzerinde kuş uçuşudur; **yürüme mesafesi değildir** ve gerçek yolu olduğundan kısa gösterir. Alan geometrisi olan parklarda mesafe alanın kenarına ölçülür.

Bağımsız doğrulama: Python ile yazılmış ayrı bir Vincenty uygulaması 8 mahalle, 353 nokta ve 96 hizmet puanını kaba kuvvetle yeniden hesapladı. En büyük fark 1,4 × 10⁻¹⁴ oldu. Alan geometrisi kullanan park ve oyun alanı bu denetimin dışındadır.

## 8. Kategori puan formülleri

Hizmet türü *t*, mahallenin örnek noktaları *i* = 1…*n*, en yakın mesafe *d*, eşik *T*:

```
HizmetPuanı(t)  = 100 × |{ i : d(i,t) ≤ T(t) }| / n
KategoriPuanı(c) = kategorideki hizmet puanlarının aritmetik ortalaması
```

| Kategori | Hizmetler (eşik) | Ortalama | Ortanca |
|---|---|---:|---:|
| Sağlık ve acil | Hastane 3.000, ASM 500, eczane 750, acil/itfaiye 3.000 m | 72,6 | 82,1 |
| Ulaşım | Durak 500, sık seferli durak 500 m | 88,2 | 97,7 |
| Eğitim | İlkokul 500, ortaokul 1.000, lise 2.500 m | 79,4 | 84,7 |
| Yeşil alan | Park 500, çocuk oyun alanı 500 m | 85,0 | 93,2 |
| Günlük ihtiyaç | Market 1.000, semt pazarı 1.000, banka/ATM 1.000 m | 72,5 | 79,0 |

Sık seferli durak: hafta içi 07–19 arasında en az 48 kalkış.

![Kategori dağılımları](docs/figures/faz7-paket2/kategori-dagilimlari.svg)

## 9. Normalizasyon ve ağırlıklandırma

Puan zaten 0–100 arası bir orandır; min-max gibi örnekleme bağlı bir normalizasyon gerekmez. Bir mahallenin puanı diğer mahallelere göre değişmez. Tesis sayısı puana girmez: aynı kavşaktaki on eczane puanı on kat artırmaz.

Beş kategori 0,20 ağırlıktadır. Farklı ağırlık verecek bir uzman çalışması veya kullanıcı araştırması olmadığından eşit ağırlık en az varsayım içeren seçimdir. Etkisi §19'da ölçüldü.

## 10. Genel endeks formülü

```
Endeks = 0,20 × (Sağlık + Ulaşım + Eğitim + Yeşil alan + Günlük ihtiyaç)
```

Bir kategori eksikse endeks **hesaplanmaz**; ağırlık kalanlara dağıtılmaz, eksik değere sıfır yazılmaz. Bunun yerine eksik tür 0 veya 100 olsaydı çıkacak uç değerler ayrı alanda verilir.

![Endeks dağılımı](docs/figures/faz7-paket2/endeks-dagilimi.svg)

*96 mahallenin ortalaması 79,5; standart sapması 18,1. Dağılım yüksek uca yığılır: 60 mahalle 80'in üzerindedir. Endeks zayıf erişimi ayırt eder, iyi mahalleler arasında ince ayrım yapmaz.*

## 11. Eşik değerlerinin gerekçesi

| Hizmet | Eşik | Dayanak |
|---|---:|---|
| ASM, ilkokul, çocuk oyun alanı | 500 m | Mekânsal Planlar Yapım Yönetmeliği md. 12 (yürüme mesafesi) [1] |
| Park | 500 m | Aynı maddedeki açık alan değerlerine dayandırıldı [1] |
| Ortaokul / lise | 1.000 / 2.500 m | Aynı madde [1] |
| Durak | 500 m | BM SKA 11.2.1 göstergesi [2] |
| Sık seferli durak: 48 kalkış | 500 m | Mesafe [2]; "saatte ortalama 4" sıklık sınırı **YUVA varsayımı** |
| Market | 1.000 m | Avustralya kent erişim çalışmalarındaki ölçek [3] |
| Eczane 750, hastane ve acil 3.000, pazar ve banka 1.000 m | – | **YUVA varsayımı**; resmî değer değildir |

- Yönetmelik değerleri planlama içindir ve yürüme yolunu kastedebilir; burada kuş uçuşu uygulandı. Yönetmeliğin 4. ve sonraki fıkraları birebir okunmadı.
- **Market eşiği veri görüldükten sonra değişti.** Başlangıç hipotezi 500 m idi. Birini dışarıda bırakma sınamasında verinin isabeti 500 m'de 0,83; kent içinde 1.000 m'de 0,97 çıktı. Eşik, verinin taşıyabildiği çözünürlüğe çekildi. 500 m kullanılsaydı ortalama puan 1,28 düşer, 2 mahallenin sınıfı değişirdi.
- Yeşil alan için Dünya Sağlık Örgütü Avrupa'nın 300 m ölçütü [4] duyarlılık senaryosu olarak denendi.

**Sınıflar** 20/40/60/80 sınırlarıyla beş eşit aralıktır: çok sınırlı, sınırlı, orta düzey, iyi, çok iyi erişim. Veriden türetilmedi ve **resmî güvenlik sınıfı değildir**. Sınırlar 5 puan aşağı veya yukarı kaydırılınca 16 veya 12 mahallenin sınıfı değişir.

## 12. Veri kalitesi ve eksik veri yönetimi

| Durum | Anlam | Mahalle |
|---|---|---:|
| `COMPLETED` | Tüm zorunlu hizmetlerin kapsamı doğrulandı | 96 |
| `PARTIAL_DATA` | En az 3 kategori geçerli; endeks yok | 108 |
| `INSUFFICIENT_DATA`, `DATA_UNAVAILABLE` | Daha az veri | 0 |
| `LOCATION_NOT_CONFIRMED`, `OUTSIDE_PILOT_AREA`, `NEIGHBORHOOD_MISMATCH` | İlan/proje durumları | – |

- Market verisinin isabeti ana kentsel doku dışında 0,68'e düşer. Bu yüzden oradaki mahallelerde "market yok" denemez; günlük ihtiyaç puanı boş bırakıldı. 106 mahallede uç değer aralığı yaklaşık 6,7 puandır.
- Dere ve Akademi kent içindedir ama yerleşim poligonu temsil edici olmadığından endeks almadı.
- **Demografi:** mahalle düzeyinde veri yok (`neighborhood_demographics` 0 satır). İlçe nüfusu mahallelere dağıtılmadı. `DATA_UNAVAILABLE`.
- **Çevresel risk:** hava ve gürültü istasyonları mahalle çözünürlüğünde değil. `DATA_UNAVAILABLE`.

## 13. Neden K-Means?

Etiketli "iyi mahalle" verisi yoktur; bu yüzden denetimli öğrenme ve accuracy, precision veya F1 gibi ölçütler uygulanamaz. K-Means 5 boyutlu, 96 satırlık sayısal veri için uygundur ve merkezleri doğrudan kategori puanı olarak okunur. Sonuç K-Medoids ile karşılaştırıldı. Kümeleme puanı etkilemez; yalnız profil tanımlar.

## 14. Model ön işleme

- **Girdi:** tam veriye sahip 96 mahallenin 5 kategori puanı. Eksik değer doldurulmadı; kısmi 108 mahalle modele alınmadı.
- **Ölçekleme:** önceden yazılan seçim kuralı, Standard ve Robust ölçekleyici arasından Robust'ı (ortanca ve çeyrekler arası açıklık) seçti.
- **Denenen diğer özellikler:** log-ortanca mesafe ve log-yoğunluk; ikisi de daha zayıf ayrıştı.
- **Uygulama:** Lloyd algoritması, k-means++, 50 başlangıç, sabit tohum `20261219`. Yeni bağımlılık eklenmedi.

## 15. K değeri deneyleri

Üç özellik kümesi, iki ölçekleyici ve k=2…6 ile 30 deney yapıldı. Seçilen özellik ve ölçekleyicinin sonuçları:

| k | Silhouette | Referans %95 | Davies–Bouldin | Calinski–Harabasz | Küme boyutları | Tohum ARI | Alt örneklem ARI | K-Medoids ARI |
|---:|---:|---:|---:|---:|---|---:|---:|---:|
| **2** | **0,581** | 0,466 | **0,71** | **150** | 72/24 | 1,00 | 0,98 | 0,87 |
| 3 | 0,419 | 0,375 | 1,02 | 113 | 57/20/19 | 1,00 | 0,90 | 0,85 |
| 4 | 0,418 | 0,321 | 1,12 | 97 | 57/20/12/7 | 0,96 | 0,87 | 0,45 |
| 5 | 0,380 | 0,277 | 1,14 | 85 | 55/18/9/8/6 | 0,84 | 0,76 | 0,41 |
| 6 | 0,281 | 0,268 | 1,21 | 79 | 39/22/12/9/8/6 | 0,77 | 0,74 | 0,50 |

Diğer özellik kümelerinin en iyi Silhouette değerleri: log-yoğunluk 0,437; log-mesafe 0,399 (ikisi de k=2).

## 16. Kümeleme metrikleri

![Silhouette ve dirsek](docs/figures/faz7-paket2/silhouette-dirsek.svg)

k=2 her iç ölçütte en iyidir ve sonuç kararlıdır. Dirsek grafiğinde belirgin bir kırılma yoktur. Referans, kümesiz tek bir Gauss dağılımıdır; gerçek veri ise 100'de yığılı ve çarpık olduğundan bu karşılaştırma ayrışmayı olduğundan güçlü gösterebilir.

**İç ölçüt, gerçek dünya geçerliliği değildir.** Silhouette kümelerin geometrik ayrışmasını ölçer; bir mahallenin yaşamak için iyi olduğunu kanıtlamaz. Dış doğrulama (sakin anketi, uzman değerlendirmesi) yapılmadı.

## 17. Küme merkezleri ve mahalle profilleri

![Küme merkezleri](docs/figures/faz7-paket2/kume-merkezleri.svg)

| Profil | Mahalle | Sağlık | Ulaşım | Eğitim | Yeşil | Günlük | Endeks aralığı |
|---|---:|---:|---:|---:|---:|---:|---|
| Kent içi: dengeli yüksek erişim | 72 | 84,5 | 94,1 | 87,9 | 93,1 | 84,1 | 71,0–99,9 |
| Kent çeperi: sağlık ve günlük ihtiyaç sınırlı | 24 | 36,8 | 70,3 | 54,0 | 60,6 | 37,6 | 30,2–68,4 |

![PCA](docs/figures/faz7-paket2/pca-kumeler.svg)

**Dürüst yorum:** iki kümenin endeks aralıkları çakışmaz. Yani kümeleme, endeksi yaklaşık 70'ten kesmekle aynı gruplamayı verir. İlk temel bileşen varyansın %79'unu açıklar ve genel erişim düzeyidir. Kümelerin eklediği bilgi sınırlıdır: çeperde ulaşım görece korunurken sağlık ve günlük ihtiyaç belirgin düşer.

k=3 keşif amaçlı incelendi: 20 mahallelik bir geçiş grubu ayrılıyor (67/75/76/85/65). Daha ayrıntılı ama daha az ayrışmış olduğundan seçilmedi.

## 18. Gerçek mahalle sonuçları

![Endeks haritası](docs/figures/faz7-paket2/harita-endeks.svg)

![Küme haritası](docs/figures/faz7-paket2/harita-kume.svg)

*Modele konum verilmediği hâlde kümeler haritada bitişik çıktı; merkez–çeper yapısı verinin kendisinden geliyor.*

| Mahalle | Endeks | Sağlık | Ulaşım | Eğitim | Yeşil | Günlük |
|---|---:|---:|---:|---:|---:|---:|
| Kalenderhane | 99,9 | 99 | 100 | 100 | 100 | 100 |
| Nişantaş | 96,8 | 91 | 100 | 96 | 100 | 96 |
| Sancak | 84,7 | 76 | 94 | 81 | 93 | 79 |
| Harmancık | 65,1 | 39 | 74 | 71 | 88 | 54 |
| Horozluhan | 60,0 | 64 | 74 | 49 | 54 | 58 |
| Fevziçakmak | 57,9 | 59 | 72 | 53 | 59 | 46 |
| Kozağaç | 38,5 | 0 | 70 | 49 | 67 | 6 |
| Erler | 30,2 | 0 | 58 | 30 | 22 | 41 |

![Örnek mahalleler](docs/figures/faz7-paket2/ornek-mahalleler.svg)

**Beş mahallenin POI dağılımıyla incelenmesi**

![İncelenen mahalleler](docs/figures/faz7-paket2/incelenen-mahalleler.svg)

- **Kalenderhane (yüksek):** 0,29 km² merkez mahallesi. Ortanca nokta eczaneye 147 m, ASM'ye 279 m uzakta. Kapsanan noktalarda en yakın tesislerin ortalama %57'si komşu mahallede; yalnız kendi sınırına bakılsaydı puan haksız yere düşerdi.
- **Erler (düşük):** Sağlık puanı 0, çünkü ortanca nokta eczaneye 5,5 km, hastaneye 7,5 km uzakta. Durak var (%92) ama sık sefer az (%24).
- **Kozağaç (karma):** Lise ve park iyi, sağlık puanı 0, günlük ihtiyaç 6. Endeks tek başına bu dengesizliği gizler; kategori puanları birlikte gösterilmelidir.
- **Horozluhan (komşudan hizmet):** Hizmetlerin ortalama %80'i sınırın dışından karşılanıyor; komşu dahil edilmeseydi tamamen yanlış sonuç çıkardı.
- **Acıdort (kırsal, 66,8 km²):** Ortanca nokta hastaneye 24 km uzakta. Market kapsamı doğrulanamadığından endeks yok; olası aralık 19,7–26,4.

**İlan ve proje erişimi.** 24 kaydın tümü kendi koordinatından hesaplandı: 12 `COMPLETED`, 3 `PARTIAL_DATA`, 3 `NEIGHBORHOOD_MISMATCH`, 6 `OUTSIDE_PILOT_AREA`. Sonuç 0–100 puana çevrilmedi ve mahalle endeksinden ayrı tutuldu.

| Kayıt | Durak | ASM | Eczane | Hastane | Eşik içinde |
|---|---:|---:|---:|---:|---|
| Akabe, 3+1 müstakil ev | 12 m | 960 m | 531 m | 1.606 m | 13/14 |
| Akabe, yatırımlık arsa | 147 m | 911 m | 735 m | 1.766 m | 13/14 |
| Fetih, 2+1 daire | 60 m | 341 m | 317 m | 2.198 m | 14/14 |
| Harmancık, 5+1 villa | 160 m | 1.034 m | 941 m | 3.817 m | 8/14 |
| Ali Ulvi Kurucu, arsa | 60 m | 5.029 m | 4.959 m | 10 km içinde yok | 2/13 |

Aynı mahalledeki iki Akabe ilanının farklı değer alması hesabın konuma özel olduğunu gösterir. Her hizmet için tesis kimliği, adı, türü, kaynağı, koordinatı, mesafesi ve 500/1.000/2.000 m sayıları döner.

## 19. Duyarlılık analizi

![Duyarlılık](docs/figures/faz7-paket2/duyarlilik.svg)

- **Eşikler en etkili varsayımdır:** %20 daraltma ortalama 7,7 puan düşürür ve 24 mahallenin sınıfını değiştirir; %20 genişletme 5,2 puan yükseltir, 22 sınıf değişir.
- **Ağırlıklar az etkilidir:** bir kategorinin ağırlığını %0 veya %40 yapmak en çok 10,8 puan değiştirir; sıra korelasyonu 0,98 ve üzerindedir. Rastgele 1.000 ağırlıkta ortanca 0,976, en düşük 0,856.
- **Belirsiz tekrar kayıtları:** çıkarılınca hiçbir puan değişmedi. Beklenen sonuçtur, çünkü puan tesis sayısına değil en yakın tesise bakar.

Sonuç: sıralama ve göreli yorum güvenilir, tek bir mahallenin sınıf etiketi ise sınır yakınında kırılgandır. Arayüzde sınıf, puan ve kategorilerle birlikte verilmelidir.

## 20. Performans ve kaynak kullanımı

| İşlem | Süre |
|---|---:|
| 204 mahalle, seçilen ızgara (toplu) | ~60 sn |
| Tüm ızgara ve duyarlılık senaryoları | 321 sn (tepe bellek 385 MB) |
| K-Means deneylerinin tamamı | ~3 dk |
| Tek ilan/proje, `neighborhood_service_access` | 130–550 ms |
| Paket 1 profili, `poi_access_profile` | ~1,4–1,6 sn |

- `EXPLAIN ANALYZE`: 470 ms; tüm sayfalar bellekten okundu ve mekânsal GiST indeksi kullanıldı. Tekrarlı çağrı belirgin hızlanmadı (514 → 531 ms), yani süre disk değil hesap kaynaklıdır. Veritabanı yeniden başlatılmadığından gerçek soğuk başlangıç ölçülmedi.
- Bu süre her sayfa açılışında hesaplamak için uzundur. Paket 3 sonucu bir kez hesaplayıp `location_analyses`'te saklamalıdır.
- C: diskinde **3,7 GB** boş alan kaldı. Paket 3'ten önce yer açılması önerilir.

## 21. Sınırlılıklar

1. Mesafe kuş uçuşudur; yol, eğim, demiryolu ve kaldırım hesaba katılmaz.
2. Endeks hizmetin kalitesini, kapasitesini ve çalışma saatini ölçmez.
3. Puan nüfusa göre değil konut alanına göre ağırlıklıdır; mahalle nüfusu ve bina verisi yoktur.
4. Beş hizmetin eşiği ve sık sefer tanımı YUVA varsayımıdır.
5. Kaynak tarihleri farklıdır (2021–2026); belediye park verisi 2023 tarihlidir. Kapanan tesisler görünmeyebilir.
6. Endeks 204 mahallenin 96'sında vardır; kırsal mahalleler temsil edilmez.
7. Yüksek uçta yığılma vardır; iyi mahalleler arasındaki küçük farklar anlamlı değildir.
8. Kümeler dış veriyle doğrulanmadı.
9. Sonuçlar Konya'ya özgüdür; başka ile kapsam denetimi yapılmadan taşınamaz.

## 22. YUVA'ya entegrasyon planı

- Puanlama çekirdeği `service-access-scoring.ts` dosyasında, bağımlılıksız ve saf fonksiyonlardır. Toplu betik ve Paket 3 servisleri aynı kodu kullanır.
- Yeni tablo, kuyruk veya mikroservis eklenmedi. Migration `20261221120000_neighborhood_service_access` yalnız bir görünüm ve bir fonksiyon ekler, Paket 1'in bir fonksiyonunu düzeltir.
- 204 sonuç `neighborhood_analyses` tablosunda hazırdır. **Bugün hiçbir API veya ekran bunları göstermez.**

Yeniden üretim (`apps/api` klasöründen):

```
node prisma/supplement-neighborhood-services.mjs --apply --confirm-target=emlak
node prisma/analyze-neighborhood-access.mjs
python -I ../../yuvaveriler/scripts/kmeans_access_profiles.py
node prisma/analyze-neighborhood-access.mjs --quick --apply --confirm-target=emlak
node prisma/analyze-location-access.mjs
python -I ../../yuvaveriler/scripts/verify_access_scores.py
node prisma/neighborhood-access-figures.mjs
python -I ../../yuvaveriler/scripts/build_faz7_paket2_metadata.py
```

İki ayrı koşuda puan ve model girdi dosyaları bayt bayt aynı çıktı.

## 23. Paket 3'e aktarılacak sözleşme

**Mahalle** – `neighborhood_analyses`, `methodologyVersion = 'yuva-nbh-access-v1'`:

| Alan | İçerik |
|---|---|
| `overallScore`, `dataCoverage` | Endeks (yoksa `NULL`) ve 0–100 kapsam |
| `indicators.schema` | `neighborhood-access/1` |
| `indicators.status`, `accessClass`, `bounds` | Durum, sınıf, uç değerler |
| `indicators.categoryScores`, `serviceScores`, `missingServiceTypes` | Açıklama için alt puanlar |
| `indicators.features`, `sampling`, `boundary` | Mesafe özetleri ve örnekleme bilgisi |
| `indicators.clusterProfile` | K-Means profili (96 kayıt) |
| `indicators.demographics`, `environmentalRisk` | `DATA_UNAVAILABLE` |
| `indicators.dataVersion`, `weights`, `thresholdsM`, `disclaimer` | Sürüm, parametre, zorunlu uyarı |

**İlan/proje** – `neighborhood_service_access(lon, lat)` → `buildLocationAccess(ctx, rows)` → `location-access/1`.

Paket 3'te yapılacaklar:

1. `LocationAnalysisService` içine yeni analiz türü eklemek ve sonucu `location_analyses`'e yazmak. Enum değişikliği gerekirse yalnız ekleme yapılmalı.
2. SQL çağrısını `SpatialQueryService` üzerinden yapmak.
3. Konum değişince `LocationAnalysisEvents` ile sonucu geçersiz kılıp yeniden hesaplamak (deprem akışıyla aynı).
4. `NEIGHBORHOOD_MISMATCH` durumunda mahalle endeksini göstermemek.
5. `algorithmVersion` veya `dataVersion` değişince eski sonuçları yenilemek.
6. Yanıtta uyarı metnini ve OSM/Konya BB atıflarını zorunlu tutmak.
7. POI verisi değişince sırayla ek kayıt, analiz ve kümeleme betiklerini koşmak.

## 24. Test ve kabul sonuçları

| Test | Sonuç |
|---|---|
| API birim testleri | 31 paket, 267 test geçti (18'i yeni) |
| API E2E (`--runInBand`, `emlak_test`) | 19 paket, 218 test geçti (7'si yeni) |
| API derleme ve lint | Geçti |
| Web typecheck, lint, derleme | Geçti |
| `prisma validate`, `migrate status` | Geçerli; 31 migration iki veritabanında da güncel |
| Bağımsız Python denetimi | 96 karşılaştırma, fark ≤ 1,4 × 10⁻¹⁴ |
| `localhost:3002`, API sağlık | 200 |

Docker imajı yeniden derlenmedi, çünkü çalışan uygulamanın kodu değişmedi. Yönetici arayüzü tarayıcıda denetlenmedi; yönetici oturumu gerekir.

Yedekler: `docker-data/backups/emlak-pre-faz7-paket2-20261219-044425.dump` ve `…-paket2-analyses-20261219-051459.dump`.

Çalışma sırasında Docker Desktop eski soket dosyaları nedeniyle açılmadı. `%LOCALAPPDATA%\Docker\run` klasörü silinmeden `run.stale-20261219` olarak yeniden adlandırıldı; birimler ve veriler etkilenmedi.

### Kabul durumu

| Başlık | Durum | Not |
|---|---|---|
| PACKAGE 1 QUERY VALIDATION | PASS | |
| CANONICAL POI FILTERING | PASS | |
| SERVICE CATEGORY VALIDATION | PASS | Puanlanan 14 tür için; diğerleri puan dışı |
| DEMO LOCATION CORRECTIONS | PASS | |
| KONYA PILOT FEATURE MATRIX | PASS | |
| NEIGHBORHOOD SPATIAL SAMPLING | PASS | 30 mahallede tüm alan yedeği |
| GRID RESOLUTION COMPARISON | PASS | |
| NEIGHBORHOOD ACCESSIBILITY ANALYSIS | PASS | |
| PROPERTY ACCESSIBILITY ANALYSIS | PASS | Pilot alan içinde |
| PROJECT ACCESSIBILITY ANALYSIS | PASS | Pilot alan içinde |
| FIVE CATEGORY SCORES | PARTIAL | Beşi birden 96/204 mahallede |
| COMPOSITE ACCESSIBILITY INDEX | PARTIAL | 96/204; kalanında kapsam doğrulanamadı |
| MISSING DATA MANAGEMENT | PASS | |
| DEMOGRAPHIC DATA STATUS | BLOCKED | Mahalle düzeyinde veri yok |
| ENVIRONMENTAL RISK DATA STATUS | BLOCKED | Mahalle çözünürlüğünde veri yok |
| SCORING VALIDATION | PASS | Hesap doğruluğu; dış geçerlilik değil |
| WEIGHT SENSITIVITY ANALYSIS | PASS | |
| DISTANCE SENSITIVITY ANALYSIS | PASS | Sınıflar eşiğe duyarlı |
| POI DUPLICATE SENSITIVITY | PASS | |
| KMEANS FEATURE ENGINEERING | PASS | |
| KMEANS MODEL SELECTION | PASS | |
| CLUSTER STABILITY | PASS | |
| NEIGHBORHOOD PROFILE INTERPRETATION | PARTIAL | Kümeler endeksi büyük ölçüde tekrarlıyor |
| REPRODUCIBLE MODEL ARTIFACTS | PASS | |
| ALGORITHM VERSIONING | PASS | |
| PERFORMANCE VALIDATION | PARTIAL | Gerçek soğuk başlangıç ölçülmedi |
| EXISTING SPATIAL INFRASTRUCTURE PRESERVED | PASS | |
| EARTHQUAKE ANALYSIS PRESERVED | PASS | |
| DATABASE INTEGRITY | PASS | |
| API AND WEB REGRESSION | PASS | Yönetici arayüzü elle denetlenmedi |
| ACADEMIC TECHNICAL REPORT | PASS | |
| PACKAGE 3 INTEGRATION CONTRACT | PASS | |

**FAZ 7 PAKET 2 = PASS** (endeks kapsamı 96/204 mahalle ile sınırlı)
**FAZ 7 PAKET 3 = HAZIR, BAŞLANMADI**

## Kaynaklar

1. Mekânsal Planlar Yapım Yönetmeliği, md. 12. <https://www.lexpera.com.tr/mevzuat/yonetmelikler/mekansal-planlar-yapim-yonetmeligi>
2. BM İstatistik Birimi, SKA 11.2.1 üst verisi. <https://unstats.un.org/sdgs/metadata/files/Metadata-11-02-01.pdf>
3. Kentsel erişim çalışmaları: <https://link.springer.com/doi/10.1186/1476-072X-12-33>, <https://www.doi.org/10.1186/S12942-017-0106-8>
4. Kentsel yeşil alan erişim göstergesi. <https://pubmed.ncbi.nlm.nih.gov/26573907/>
5. Konya Büyükşehir Belediyesi Açık Veri Portalı, CC BY 4.0. <https://acikveri.konya.bel.tr>
6. © OpenStreetMap katkıcıları, ODbL. <https://www.openstreetmap.org/copyright>
