// FAZ 5.1 — Türkiye adres test veri setini üretir (dataset/addresses.json + .csv).
// Kamuya açık kurum/yer adresleri kullanılır; bireysel konut adresi yoktur.
// ÖNEMLİ: Adres metinleri v0 taslaktır (addressSourceStatus = UNVERIFIED_DRAFT).
// Bina numarası yalnız hazırlayanın makul güvene sahip olduğu kayıtlarda doludur.
// Bağımsız referans koordinatı (referenceLatitude/Longitude) bilinçli olarak boştur:
// Geoapify veya başka bir geocoder çıktısı referans olarak kullanılmaz. Referanslar
// README'deki manuel ölçüm prosedürüyle doldurulmalıdır.
//
// Kullanım: node research/faz-5.1/scripts/build-dataset.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'dataset');

// [testId, category, province, district, neighborhood, street, buildingNumber,
//  buildingName, siteName, blockName, postalCode, expectedMatchLevel, notes]
const rows = [
  // ---------------- İstanbul (20)
  ['IST-01', 'BULVAR_BINA', 'İstanbul', 'Fatih', 'Kemalpaşa', '15 Temmuz Şehitleri Caddesi', '5', 'İBB Saraçhane Hizmet Binası', null, null, null, 'BUILDING', 'Büyükşehir belediye binası'],
  ['IST-02', 'CADDE_BINA', 'İstanbul', 'Kadıköy', 'Hasanpaşa', 'Fahrettin Kerim Gökay Caddesi', '2', 'Kadıköy Belediyesi', null, null, null, 'BUILDING', 'İlçe belediye binası'],
  ['IST-03', 'NUMARASIZ_LANDMARK', 'İstanbul', 'Beşiktaş', 'Vişnezade', 'Dolmabahçe Caddesi', null, 'Dolmabahçe Sarayı', null, null, null, 'AMENITY', 'Numarasız büyük yapı'],
  ['IST-04', 'KAMPUS', 'İstanbul', 'Sarıyer', 'Reşitpaşa', null, null, 'İTÜ Ayazağa Kampüsü', null, null, null, 'AMENITY', 'Geniş kampüs alanı; temsili nokta'],
  ['IST-05', 'CADDE', 'İstanbul', 'Beyoğlu', 'Tomtom', 'İstiklal Caddesi', null, null, null, null, null, 'STREET', 'Birden çok mahalleden geçen cadde'],
  ['IST-06', 'CADDE', 'İstanbul', 'Bakırköy', 'Zuhuratbaba', 'İstanbul Caddesi', null, null, null, null, null, 'STREET', 'Aynı isimli caddeler Konya/İstanbul'],
  ['IST-07', 'HASTANE', 'İstanbul', 'Fatih', 'Cerrahpaşa', 'Kocamustafapaşa Caddesi', '53', 'Cerrahpaşa Tıp Fakültesi Hastanesi', null, null, null, 'BUILDING', 'Hastane kompleksi'],
  ['IST-08', 'KAMPUS', 'İstanbul', 'Fatih', 'Beyazıt', null, null, 'İstanbul Üniversitesi Merkez Kampüsü', null, null, null, 'AMENITY', 'Numarasız kampüs'],
  ['IST-09', 'SITE_BLOK', 'İstanbul', 'Ataşehir', 'Barbaros', null, null, null, 'Varyap Meridian', 'A Blok', null, 'AMENITY', 'Site + blok; sokak ve no bilinmiyor'],
  ['IST-10', 'AYNI_ISIMLI_SOKAK', 'İstanbul', 'Kadıköy', 'Caferağa', 'Moda Caddesi', null, null, null, null, null, 'STREET', 'Sokak seviyesi'],
  ['IST-11', 'HARFLI_NO_SENTETIK', 'İstanbul', 'Şişli', 'Merkez', 'Abide-i Hürriyet Caddesi', '10A', null, null, null, null, 'BUILDING', 'SENTETİK harfli numara: davranış testi, doğruluk ölçülemez'],
  ['IST-12', 'YENI_YAPILASMA_HARFLI', 'İstanbul', 'Başakşehir', 'Başakşehir', 'G-434 Caddesi', '2L', 'Başakşehir Çam ve Sakura Şehir Hastanesi', null, null, null, 'BUILDING', 'Kodlu cadde adı + harfli no'],
  ['IST-13', 'CADDE', 'İstanbul', 'Üsküdar', 'Mimar Sinan', 'Hakimiyet-i Milliye Caddesi', null, null, null, null, null, 'STREET', 'Tireli cadde adı'],
  ['IST-14', 'KUCUK_ILCE', 'İstanbul', 'Şile', null, null, null, 'Şile Belediyesi', null, null, null, 'AMENITY', 'Mahalle bilinmiyor (eksik mahalle)'],
  ['IST-15', 'HASTANE', 'İstanbul', 'Kartal', 'Cevizli', null, null, 'Dr. Lütfi Kırdar Şehir Hastanesi', null, null, null, 'AMENITY', 'Büyük hastane kompleksi'],
  ['IST-16', 'NUMARASIZ_LANDMARK', 'İstanbul', 'Pendik', null, null, null, 'Sabiha Gökçen Havalimanı', null, null, null, 'AMENITY', 'Çok büyük alan'],
  ['IST-17', 'BULVAR', 'İstanbul', 'Esenyurt', 'Cumhuriyet', 'Doğan Araslı Bulvarı', null, null, null, null, null, 'STREET', 'Yaygın mahalle adı Cumhuriyet'],
  ['IST-18', 'AYNI_ISIMLI_SOKAK', 'İstanbul', 'Beylikdüzü', 'Barış', 'Cumhuriyet Caddesi', null, null, null, null, null, 'STREET', 'Çok yaygın cadde adı'],
  ['IST-19', 'MEYDAN_BINA', 'İstanbul', 'Fatih', 'Sultan Ahmet', 'Ayasofya Meydanı', '1', 'Ayasofya-i Kebir Camii', null, null, null, 'BUILDING', 'Meydan adresi'],
  ['IST-20', 'NUMARASIZ_LANDMARK', 'İstanbul', 'Fatih', 'Cankurtaran', null, null, 'Topkapı Sarayı', null, null, null, 'AMENITY', 'Numarasız tarihi yapı'],
  // ---------------- Ankara (15)
  ['ANK-01', 'CADDE_BINA', 'Ankara', 'Yenimahalle', 'Emniyet', 'Hipodrom Caddesi', '5', 'Ankara Büyükşehir Belediyesi', null, null, null, 'BUILDING', 'Büyükşehir belediye binası'],
  ['ANK-02', 'BULVAR_BINA', 'Ankara', 'Çankaya', 'Üniversiteler', 'Dumlupınar Bulvarı', '1', 'Orta Doğu Teknik Üniversitesi', null, null, null, 'BUILDING', 'Kampüs; aynı isimli bulvar Antalya'],
  ['ANK-03', 'NUMARASIZ_LANDMARK', 'Ankara', 'Çankaya', 'Anıttepe', null, null, 'Anıtkabir', null, null, null, 'AMENITY', 'Numarasız anıt'],
  ['ANK-04', 'BULVAR', 'Ankara', 'Çankaya', 'Kızılay', 'Atatürk Bulvarı', null, null, null, null, null, 'STREET', 'Çok yaygın bulvar adı'],
  ['ANK-05', 'EKSIK_MAHALLE', 'Ankara', 'Çankaya', null, null, null, 'Türkiye Büyük Millet Meclisi', null, null, null, 'AMENITY', 'Mahalle verilmedi'],
  ['ANK-06', 'NUMARASIZ_LANDMARK', 'Ankara', 'Altındağ', 'Hacı Bayram', null, null, 'Hacı Bayram Veli Camii', null, null, null, 'AMENITY', null],
  ['ANK-07', 'NUMARASIZ_LANDMARK', 'Ankara', 'Çankaya', 'Kocatepe', null, null, 'Kocatepe Camii', null, null, null, 'AMENITY', null],
  ['ANK-08', 'NUMARALI_CADDE_BINA', 'Ankara', 'Çankaya', 'Üniversiteler', '1604. Cadde', '9', 'Ankara Bilkent Şehir Hastanesi', null, null, null, 'BUILDING', 'Sayısal cadde adı'],
  ['ANK-09', 'KAMPUS', 'Ankara', 'Çankaya', 'Üniversiteler', null, null, 'Bilkent Üniversitesi', null, null, null, 'AMENITY', 'Aynı mahallede birden çok kampüs'],
  ['ANK-10', 'KUCUK_ILCE', 'Ankara', 'Etimesgut', null, null, null, 'Etimesgut Belediyesi', null, null, null, 'AMENITY', 'Eksik mahalle'],
  ['ANK-11', 'KUCUK_ILCE', 'Ankara', 'Polatlı', null, null, null, 'Polatlı Belediyesi', null, null, null, 'AMENITY', 'Eksik mahalle'],
  ['ANK-12', 'MAHALLE', 'Ankara', 'Gölbaşı', 'Bahçelievler', null, null, null, null, null, null, 'NEIGHBORHOOD', 'Aynı isimli mahalle Çankaya/Gölbaşı'],
  ['ANK-13', 'BULVAR', 'Ankara', 'Yenimahalle', 'Batıkent', 'Batı Bulvarı', null, null, null, null, null, 'STREET', 'Batıkent mahalle adı katalogda farklı olabilir'],
  ['ANK-14', 'BULVAR_BINA', 'Ankara', 'Çankaya', 'Kızılırmak', 'Dumlupınar Bulvarı', '3', 'Next Level', null, null, null, 'BUILDING', 'Yeni yapılaşma (Çukurambar)'],
  ['ANK-15', 'NUMARALI_CADDE', 'Ankara', 'Çankaya', 'Bahçelievler', '7. Cadde', null, null, null, null, null, 'STREET', 'Sayısal cadde adı'],
  // ---------------- İzmir (15)
  ['IZM-01', 'BULVAR_BINA', 'İzmir', 'Konak', 'Alsancak', 'Cumhuriyet Bulvarı', '144', 'Dokuz Eylül Üniversitesi Rektörlüğü', null, null, null, 'BUILDING', 'Mahalle adı katalogda farklı olabilir'],
  ['IZM-02', 'NUMARASIZ_LANDMARK', 'İzmir', 'Konak', 'Konak', null, null, 'Konak Saat Kulesi', null, null, null, 'AMENITY', 'Meydan'],
  ['IZM-03', 'KAMPUS', 'İzmir', 'Bornova', 'Erzene', null, null, 'Ege Üniversitesi Kampüsü', null, null, null, 'AMENITY', null],
  ['IZM-04', 'CADDE', 'İzmir', 'Karşıyaka', null, 'Cemal Gürsel Caddesi', null, null, null, null, null, 'STREET', 'Eksik mahalle'],
  ['IZM-05', 'NUMARALI_SOKAK', 'İzmir', 'Bornova', 'Kazımdirik', '372. Sokak', null, null, null, null, null, 'STREET', 'Sayısal sokak adı'],
  ['IZM-06', 'CADDE', 'İzmir', 'Konak', 'Alsancak', 'Kıbrıs Şehitleri Caddesi', null, null, null, null, null, 'STREET', null],
  ['IZM-07', 'YENI_YAPILASMA', 'İzmir', 'Bayraklı', null, 'Manas Bulvarı', null, null, null, null, null, 'STREET', 'Yeni gökdelen bölgesi'],
  ['IZM-08', 'MAHALLE', 'İzmir', 'Çiğli', 'Ataşehir', null, null, null, null, null, null, 'NEIGHBORHOOD', 'Aynı isimli mahalle/ilçe adı (İstanbul Ataşehir)'],
  ['IZM-09', 'KAMPUS', 'İzmir', 'Buca', null, null, null, 'Dokuz Eylül Üniversitesi Tınaztepe Yerleşkesi', null, null, null, 'AMENITY', null],
  ['IZM-10', 'KUCUK_ILCE', 'İzmir', 'Urla', 'İskele', null, null, null, null, null, null, 'NEIGHBORHOOD', null],
  ['IZM-11', 'KIRSAL_LANDMARK', 'İzmir', 'Selçuk', null, null, null, 'Efes Antik Kenti', null, null, null, 'AMENITY', 'Numarasız kırsal alan'],
  ['IZM-12', 'CADDE', 'İzmir', 'Konak', null, 'Anafartalar Caddesi', null, null, null, null, null, 'STREET', 'Kemeraltı; eksik mahalle'],
  ['IZM-13', 'NUMARASIZ_LANDMARK', 'İzmir', 'Gaziemir', null, null, null, 'Adnan Menderes Havalimanı', null, null, null, 'AMENITY', 'Çok büyük alan'],
  ['IZM-14', 'HASTANE', 'İzmir', 'Bayraklı', null, null, null, 'İzmir Şehir Hastanesi', null, null, null, 'AMENITY', null],
  ['IZM-15', 'AYNI_ISIMLI_SOKAK', 'İzmir', 'Narlıdere', null, 'Mithatpaşa Caddesi', null, null, null, null, null, 'STREET', 'Konak/Narlıdere boyunca uzanır'],
  // ---------------- Konya (20)
  ['KON-01', 'CADDE_BINA', 'Konya', 'Karatay', 'Aziziye', 'Mevlana Caddesi', '1', 'Mevlana Müzesi', null, null, null, 'BUILDING', null],
  ['KON-02', 'CADDE_BINA', 'Konya', 'Selçuklu', 'Akademi', 'Yeni İstanbul Caddesi', '369', 'Selçuk Üniversitesi Alaeddin Keykubat Yerleşkesi', null, null, '42130', 'BUILDING', 'Kampüs; posta kodu dolu'],
  ['KON-03', 'SLASHLI_NO', 'Konya', 'Karatay', 'Akabe', 'Adana Çevre Yolu Caddesi', '135/1', 'Konya Şehir Hastanesi', null, null, null, 'BUILDING', 'Eğik çizgili kapı no'],
  ['KON-04', 'CADDE_BINA', 'Konya', 'Karatay', 'Akabe', 'Alaaddin Kap Caddesi', '130', 'KTO Karatay Üniversitesi', null, null, null, 'BUILDING', null],
  ['KON-05', 'SOKAK_BINA', 'Konya', 'Meram', 'Dere Aşıklar', 'Demeç Sokak', '42', 'Necmettin Erbakan Üniversitesi Köyceğiz Yerleşkesi', null, null, null, 'BUILDING', 'Mahalle adı katalogla teyit edilmeli'],
  ['KON-06', 'NUMARASIZ_LANDMARK', 'Konya', 'Karatay', null, null, null, 'Alaeddin Camii', null, null, null, 'AMENITY', 'Alaaddin Tepesi; eksik mahalle; yazım Alaeddin/Alaaddin'],
  ['KON-07', 'CADDE', 'Konya', 'Selçuklu', null, 'Yeni İstanbul Caddesi', null, null, null, null, null, 'STREET', 'Çok uzun cadde; sokak merkezi riski'],
  ['KON-08', 'CADDE', 'Konya', 'Selçuklu', 'Feritpaşa', 'Kule Caddesi', null, 'Kule Site AVM', null, null, null, 'STREET', 'AVM; numara bilinmiyor'],
  ['KON-09', 'CADDE_BINA', 'Konya', 'Meram', null, 'Mimar Muzaffer Caddesi', '1', 'Konya Büyükşehir Belediyesi', null, null, null, 'BUILDING', 'İlçe ve mahalle teyit edilmeli'],
  ['KON-10', 'YENI_YAPILASMA', 'Konya', 'Selçuklu', 'Bosna Hersek', null, null, null, null, null, null, 'NEIGHBORHOOD', 'Yeni yapılaşma bölgesi'],
  ['KON-11', 'KIRSAL_MAHALLE', 'Konya', 'Selçuklu', 'Sille', null, null, null, null, null, null, 'NEIGHBORHOOD', 'Eski köy, bugün mahalle'],
  ['KON-12', 'NUMARASIZ_LANDMARK', 'Konya', 'Selçuklu', null, null, null, 'Konya Şehirlerarası Otobüs Terminali', null, null, null, 'AMENITY', null],
  ['KON-13', 'CADDE', 'Konya', 'Meram', null, 'Meram Yeni Yol Caddesi', null, null, null, null, null, 'STREET', null],
  ['KON-14', 'AYNI_ISIMLI_MAHALLE', 'Konya', 'Selçuklu', 'Cumhuriyet', null, null, null, null, null, null, 'NEIGHBORHOOD', 'Türkiye genelinde 346 Cumhuriyet mahallesi'],
  ['KON-15', 'AYNI_ISIMLI_SOKAK', 'Konya', 'Karatay', null, 'İstanbul Caddesi', null, null, null, null, null, 'STREET', 'İstanbul Caddesi Bakırköy ile aynı'],
  ['KON-16', 'KUCUK_ILCE', 'Konya', 'Ereğli', null, null, null, 'Ereğli Belediyesi', null, null, null, 'AMENITY', 'Aynı isimli ilçe (Zonguldak Ereğli)'],
  ['KON-17', 'KUCUK_ILCE', 'Konya', 'Beyşehir', null, null, null, 'Eşrefoğlu Camii', null, null, null, 'AMENITY', null],
  ['KON-18', 'KUCUK_ILCE', 'Konya', 'Akşehir', null, null, null, 'Nasreddin Hoca Türbesi', null, null, null, 'AMENITY', null],
  ['KON-19', 'KAMU_BINASI', 'Konya', 'Selçuklu', null, null, null, 'Selçuklu Belediyesi', null, null, null, 'AMENITY', 'Eksik mahalle'],
  ['KON-20', 'KAMU_BINASI', 'Konya', 'Meram', null, null, null, 'Meram Belediyesi', null, null, null, 'AMENITY', 'Eksik mahalle'],
  // ---------------- Antalya (10)
  ['ANT-01', 'BULVAR_BINA', 'Antalya', 'Muratpaşa', 'Yüksekalan', 'Adnan Menderes Bulvarı', '20', 'Antalya Büyükşehir Belediyesi', null, null, null, 'BUILDING', null],
  ['ANT-02', 'AYNI_ISIMLI_SOKAK', 'Antalya', 'Konyaaltı', 'Pınarbaşı', 'Dumlupınar Bulvarı', null, 'Akdeniz Üniversitesi', null, null, null, 'AMENITY', 'Ankara ODTÜ ile aynı bulvar adı'],
  ['ANT-03', 'NUMARASIZ_LANDMARK', 'Antalya', 'Muratpaşa', null, null, null, 'Hadrian Kapısı', null, null, null, 'AMENITY', 'Kaleiçi'],
  ['ANT-04', 'AYNI_ISIMLI_SOKAK', 'Antalya', 'Muratpaşa', null, 'Atatürk Caddesi', null, null, null, null, null, 'STREET', 'Çok yaygın cadde adı'],
  ['ANT-05', 'BULVAR', 'Antalya', 'Konyaaltı', null, 'Akdeniz Bulvarı', null, null, null, null, null, 'STREET', null],
  ['ANT-06', 'HASTANE', 'Antalya', 'Muratpaşa', 'Varlık', 'Kazım Karabekir Caddesi', null, 'Antalya Eğitim ve Araştırma Hastanesi', null, null, null, 'AMENITY', null],
  ['ANT-07', 'NUMARASIZ_LANDMARK', 'Antalya', 'Alanya', null, null, null, 'Alanya Kalesi', null, null, null, 'AMENITY', null],
  ['ANT-08', 'KUCUK_ILCE', 'Antalya', 'Kaş', null, null, null, 'Kaş Belediyesi', null, null, null, 'AMENITY', 'Kıyı; sınır dosyası kıyı hassasiyeti'],
  ['ANT-09', 'KIRSAL_LANDMARK', 'Antalya', 'Manavgat', null, null, null, 'Manavgat Şelalesi', null, null, null, 'AMENITY', null],
  ['ANT-10', 'CADDE', 'Antalya', 'Muratpaşa', null, 'Lara Caddesi', null, null, null, null, null, 'STREET', null],
  // ---------------- Gaziantep (10)
  ['GAZ-01', 'KAMPUS', 'Gaziantep', 'Şehitkamil', null, 'Üniversite Bulvarı', null, 'Gaziantep Üniversitesi', null, null, null, 'AMENITY', null],
  ['GAZ-02', 'BULVAR', 'Gaziantep', 'Şehitkamil', 'Mithatpaşa', 'Hacı Sani Konukoğlu Bulvarı', null, 'Zeugma Mozaik Müzesi', null, null, null, 'AMENITY', null],
  ['GAZ-03', 'NUMARASIZ_LANDMARK', 'Gaziantep', 'Şahinbey', null, null, null, 'Gaziantep Kalesi', null, null, null, 'AMENITY', null],
  ['GAZ-04', 'AYNI_ISIMLI_SOKAK', 'Gaziantep', 'Şahinbey', null, 'Atatürk Bulvarı', null, null, null, null, null, 'STREET', 'Ankara ile aynı bulvar adı'],
  ['GAZ-05', 'MAHALLE', 'Gaziantep', 'Şehitkamil', 'İncilipınar', null, null, null, null, null, null, 'NEIGHBORHOOD', null],
  ['GAZ-06', 'NUMARASIZ_LANDMARK', 'Gaziantep', 'Şahinbey', null, null, null, 'Bakırcılar Çarşısı', null, null, null, 'AMENITY', null],
  ['GAZ-07', 'HASTANE', 'Gaziantep', 'Şehitkamil', null, null, null, 'Gaziantep Şehir Hastanesi', null, null, null, 'AMENITY', null],
  ['GAZ-08', 'KUCUK_ILCE', 'Gaziantep', 'Nizip', null, null, null, 'Nizip Belediyesi', null, null, null, 'AMENITY', null],
  ['GAZ-09', 'KUCUK_ILCE', 'Gaziantep', 'İslahiye', null, null, null, 'İslahiye Belediyesi', null, null, null, 'AMENITY', null],
  ['GAZ-10', 'BULVAR', 'Gaziantep', 'Şehitkamil', null, 'Gazi Muhtar Paşa Bulvarı', null, null, null, null, null, 'STREET', null],
  // ---------------- Küçük ilçe / kırsal (10)
  ['RUR-01', 'KIRSAL_LANDMARK', 'Konya', 'Çumra', 'Küçükköy', null, null, 'Çatalhöyük Neolitik Kenti', null, null, null, 'AMENITY', 'Köy/kırsal, numarasız'],
  ['RUR-02', 'KUCUK_ILCE', 'Konya', 'Hadim', null, null, null, 'Hadim Belediyesi', null, null, null, 'AMENITY', null],
  ['RUR-03', 'KUCUK_ILCE', 'Konya', 'Derbent', null, null, null, 'Derbent Belediyesi', null, null, null, 'AMENITY', 'Katalogdaki en küçük ilçelerden'],
  ['RUR-04', 'KOY', 'Konya', 'Seydişehir', 'Ketenli', null, null, null, null, null, null, 'NEIGHBORHOOD', 'Köy; mevcut katalogda bulunmayabilir'],
  ['RUR-05', 'KUCUK_ILCE', 'Ankara', 'Beypazarı', null, null, null, 'Beypazarı Belediyesi', null, null, null, 'AMENITY', null],
  ['RUR-06', 'KIRSAL_MAHALLE', 'Nevşehir', 'Ürgüp', 'Mustafapaşa', null, null, null, null, null, null, 'NEIGHBORHOOD', 'Eski belde'],
  ['RUR-07', 'KUCUK_ILCE', 'Bayburt', 'Aydıntepe', null, null, null, 'Aydıntepe Belediyesi', null, null, null, 'AMENITY', null],
  ['RUR-08', 'KIRSAL_LANDMARK', 'Rize', 'Çamlıhemşin', null, null, null, 'Ayder Yaylası', null, null, null, 'AMENITY', 'Yayla'],
  ['RUR-09', 'KUCUK_ILCE', 'Konya', 'Ahırlı', null, null, null, 'Ahırlı Belediyesi', null, null, null, 'AMENITY', null],
  ['RUR-10', 'KOY', 'Muğla', 'Datça', 'Eski Datça', null, null, null, null, null, null, 'NEIGHBORHOOD', 'Köy/mahalle'],
];

const fields = ['testId', 'category', 'province', 'district', 'neighborhood', 'street', 'buildingNumber', 'buildingName', 'siteName', 'blockName', 'postalCode', 'expectedMatchLevel', 'notes'];

const withSuffix = (name) => (name && !/mahalles/i.test(name) ? `${name} Mahallesi` : name);

export function formatAddress(a) {
  const streetPart = [a.street, a.buildingNumber ? `No:${a.buildingNumber}` : null].filter(Boolean).join(' ');
  const parts = [
    withSuffix(a.neighborhood),
    streetPart || null,
    a.siteName, a.blockName,
    a.buildingName,
    a.postalCode,
    a.district && a.province ? `${a.district}/${a.province}` : a.province,
  ];
  return parts.filter(Boolean).join(', ');
}

const records = rows.map((row) => {
  if (row.length !== fields.length) throw new Error(`Bad row ${row[0]}`);
  const r = Object.fromEntries(fields.map((f, i) => [f, row[i]]));
  return {
    testId: r.testId,
    category: r.category,
    province: r.province,
    district: r.district,
    neighborhood: r.neighborhood,
    street: r.street,
    buildingNumber: r.buildingNumber,
    buildingName: r.buildingName,
    siteName: r.siteName,
    blockName: r.blockName,
    postalCode: r.postalCode,
    formattedAddress: formatAddress(r),
    referenceLatitude: null,
    referenceLongitude: null,
    referenceSource: null,
    referenceAccuracy: null,
    expectedMatchLevel: r.expectedMatchLevel,
    addressSourceStatus: r.category.endsWith('SENTETIK') ? 'SYNTHETIC' : 'UNVERIFIED_DRAFT',
    notes: r.notes,
  };
});

const ids = new Set(records.map((r) => r.testId));
if (ids.size !== records.length) throw new Error('duplicate testId');

writeFileSync(join(out, 'addresses.json'), JSON.stringify(records, null, 2) + '\n');
const csvCell = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const cols = Object.keys(records[0]);
writeFileSync(
  join(out, 'addresses.csv'),
  [cols.join(','), ...records.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n',
);

const by = (k) => records.reduce((m, r) => ((m[r[k]] = (m[r[k]] ?? 0) + 1), m), {});
const byRegion = records.reduce((m, r) => ((m[r.testId.slice(0, 3)] = (m[r.testId.slice(0, 3)] ?? 0) + 1), m), {});
console.log(JSON.stringify({ total: records.length, byRegion, byExpected: by('expectedMatchLevel'), byCategory: by('category'), withBuildingNumber: records.filter((r) => r.buildingNumber).length }));
