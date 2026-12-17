# AFAD / MTA / Zemin / Bina — Bulgular

> [!IMPORTANT]
> **Canlı doğrulama YAPILAMADI.** Bu oturumda `run_command` ve `read_url_content` izin istemi zaman aşımına uğradı (kullanıcı onaylamadı). Bu yüzden hiçbir gerçek HTTP isteği atılmadı, `data/raw/afad|mta/` altına örnek yanıt kaydedilmedi, kayıt sayısı / koordinat kalitesi / limit ölçülmedi. Aşağıdaki bilgiler yalnızca web arama özetlerinden gelir ve **UNVERIFIED** işaretlidir; birincil kaynak (resmi doküman) sayfası doğrudan okunmadı. Hiçbir sayı uydurulmadı.
> Çalıştırılmaya hazır script: [afad_probe.py](file:///Users/elifserbesoglu/Desktop/yuvaveriler/scripts/afad_probe.py) (`.venv/bin/python scripts/afad_probe.py`; log: `data/logs/afad_probe.log`).

## Veri seti tablosu

| Veri seti | Kaynak adresi | İndirme/erişim | Dosya | Kayıt sayısı | Koordinat kalitesi | Lisans | Güncellik | Türkiye kapsamı | Durum |
|---|---|---|---|---|---|---|---|---|---|
| AFAD Deprem Olay Servisi | afad.gov.tr (Deprem Katalogu) | `https://deprem.afad.gov.tr/apiv2/event/filter` (gateway: `servis.afad.gov.tr`, PDF'e göre) | yok | ölçülmedi | ölçülmedi | Kaynak bulunamadı; kullanım koşulu doğrulanmadı | anlık/sürekli | Türkiye+çevre | **UNVERIFIED** |
| Kandilli (KRDAE) son depremler | koeri.boun.edu.tr | `lasteq.asp` (HTML/metin), resmi JSON API yok (arama özeti) | yok | – | – | doğrulanmadı | anlık | Türkiye+çevre | **UNVERIFIED** |
| USGS FDSN Event | earthquake.usgs.gov/fdsnws/event/1 | `/query?format=geojson&...` | yok | – | – | ABD kamu malı (genel bilgi; sayfa okunmadı) | anlık | global | **UNVERIFIED** (limit 20.000/istek, arama özeti) |
| TDTH (PGA, Ss, S1, DD-1..4) | tdth.afad.gov.tr | e-Devlet girişi gerekli, PDF rapor; belgelenmiş açık API yok (arama özeti) | yok | – | – | Telif AFAD'a ait; yazılı izinsiz toplu indirme/API olarak sunma yasak (arama özeti, thbb.org alıntısı) | 2018 harita (yürürlük 1 Ocak 2019) | Türkiye | **BLOCKED** (programatik, izinli yol yok) |
| MTA Diri Fay Haritası | yerbilimleri.mta.gov.tr, tdfh.mta.gov.tr | WMS/WFS var iddiası doğrulanmadı; shapefile resmi talep gerekebilir | yok | – | bölgesel ölçek; parsel bazlı değil | MTA telifli, ticari kullanım yasak, kaynak zorunlu (arama özeti) | – | Türkiye | **UNVERIFIED / BLOCKED (lisans)** |
| USGS Vs30 (Wald & Allen eğim tabanlı / hibrit) | earthquake.usgs.gov (Vs30 global) | raster (GeoTIFF) | yok | raster | ~1 km çözünürlük (literatür; doğrulanmadı) | doğrulanmadı | statik | global | **UNVERIFIED** |
| AFAD zemin sınıfı, MTA jeoloji, belediye mikrobölgeleme | – | – | – | – | – | – | – | kısmi/şehre özgü | **UNVERIFIED** (Konya için araştırılmadı) |
| TÜİK bina sayımı, Bina Envanteri, DASK, Kentsel dönüşüm, OSM building | – | – | – | – | – | – | – | – | **UNVERIFIED** (araştırılamadı) |

## (a) AFAD Olay Servisi — arama özetinden (UNVERIFIED)
- Uç nokta: `https://deprem.afad.gov.tr/apiv2/event/filter`
- Parametreler: `start`, `end` (`YYYY-MM-DDThh:mm:ss`), `minlat/maxlat/minlon/maxlon`, `lat/lon/maxrad/minrad` (arama özeti: metre; **doğrulanmalı**, bazı kaynaklar km der), `mindepth/maxdepth`, `minmag/maxmag`, `magtype`, `limit`, `offset`, `orderby` (`time,timedesc,magnitude,magnitudedesc`), `eventid`, `format` (`json,xml,csv,kml,geojson`).
- PDF §19: tarihler UTC; yeni gateway servisinde "son 1000 deprem" üzerinde filtre (limit/tarihsel derinlik **test edilmeli** — bu ifade tarihsel sorguları kısıtlıyor olabilir).
- Konya filtresi önerisi: bbox 37.4–38.4N, 32.0–33.0E veya `lat=37.87&lon=32.49` + yarıçap.
- Test edilmedi: gerçek limit, sayfalama davranışı, tarihsel derinlik, rate limit, kullanım koşulları.

## (b) TDTH — sonuç: BLOCKED (programatik)
- Girişte e-Devlet gerekli; Ss, S1, PGA koordinat bazlı sorgulanır, TBDY formatlı PDF rapor üretilir. Belgelenmiş açık REST API yok (arama özeti).
- DD düzeyleri: DD-1 %2/50y (2475 yıl), DD-2 %10/50y (475), DD-3 %50/50y (72), DD-4 %68/50y (43) — PDF ve arama özetiyle tutarlı.
- Kimlik doğrulamalı sistem; kurala göre erişilmedi. **Scrape ile production dataset önerilmez.**
- Telif/yasal: haklar AFAD'a ait; atıf `AFAD, 2018. Türkiye Deprem Tehlike Haritası`; yazılı izinsiz toplu kopyalama/API olarak yeniden sunma yasak (ikincil kaynak; resmi metin okunmadı).
- Konya PGA karşılaştırması: doğrulanabilir değer bulunamadı → yapılmadı.
- **Önerilen yol:** AFAD'a (İçişleri Bakanlığı) yazılı başvuru: noktasal/ızgara PGA, Ss, S1 (DD-2, tercihen DD-1..4) için akademik/proje kullanım izni, format (CSV/GeoTIFF) ve atıf şartları. Alternatif: proje için her ilan noktasında rapor alınması (manuel, ölçeklenmez); PDF tabanlı doğrulama için 10 örnek lokasyon manuel.

## (c) MTA diri fay
- Arama özeti: telif MTA'da, ticari kullanım yasak, değişiklik izinsiz yasak, atıf zorunlu; bölgesel ölçek, parsel bazlı kritik kullanıma uygun değil. WMS/WFS iddiası ve Konya fayları test edilmedi. Konya çevresi fayları (örn. Konya-Akşehir ile ilişkili yapılar) tarafımızca doğrulanmadı — isim vermiyoruz.
- Sonraki adım: yerbilimleri.mta.gov.tr ve data.mta.gov.tr'de GetCapabilities (WFS/WMS) denemesi; yoksa MTA'ya yazılı veri talebi.

## (e) Eşikler (Soru 15)
- TBDY-2018'de doğrudan PGA→Düşük/Orta/Yüksek tablosu **yok** (arama özeti; birincil kaynak okunmadı). Bina bazında Deprem Tasarım Sınıfı (DTS 1–4) SDS/SD1 ve bina kullanım sınıfından türer — konum tabanlı "tehlike" göstergesi için doğrudan eşik değildir.
- Eurocode 8: a_g (475 yıl, kaya) ≤0.04g çok düşük, ≤0.08g düşük (ulusal eklere bağlı); >0.08g ise "düşük sismisite" dışı. Bu **tasarım kuralı kapsamı** eşiğidir, kullanıcıya yönelik tehlike sınıfı değil.
- **Sonuç:** Düşük/Orta/Yüksek için bilimsel/resmi dayanak doğrulanmadı → **eşik üretilemez**. Seçenek: ham PGA(g) + DD-2 ve atıf göstermek, sınıflandırmayı sunmamak; ya da bir akademik/AFAD kaynağından sınıf aralıklarını bulup atıfla kullanmak. ASCE 7 / literatür taranmadı.

## PDF §41 soru 8–15 yanıtları
8. **TDTH programatik?** Doğrulanmış izinli yol yok; e-Devlet + PDF rapor. BLOCKED → AFAD yazılı izni.
9. **Resmi indirilebilir dataset/API?** Olay servisi için evet (apiv2, UNVERIFIED); TDTH için hayır (bulunamadı).
10. **PGA?** Öneri: DD-2 (475 yıl) PGA, standart zemin (ZB/kaya) varsayımıyla; DD-1/3/4 ve Ss/S1 ek bilgi. Zemin etkisi dahil değil (PDF §18). Veri izne bağlı.
11. **MTA fay erişimi?** WMS/WFS veya shapefile — doğrulanmadı; lisans ticari kullanımı yasaklıyor; MTA izni gerek.
12. **Fay mesafesi geometrisi?** Fay çizgi (LineString) geometrisi, PostGIS `geography` + `ST_Distance` en yakın segment; hat kodu/aktivite sınıfı alanlarıyla; ölçek belirsizliği belirtilmeli. Veri alınamadığı için henüz denenmedi.
13. **Olay API alanları?** Önerilen: eventID, date (UTC), latitude, longitude, depth, magnitude, type (magtype), location, province/district. Gerçek alan adları doğrulanmadı.
14. **Tarih aralığı?** Doğrulanmadı. Öneri: 50 km / 10 yıl ve 100 km / 20 yıl (PDF §20); katalog tamlığı (küçük M için eski yıllar eksik) ve gateway tarihsel limiti test edilmeli; M≥ eşiği ile ve UTC saklama.
15. **Eşikler?** Eşik üretilemez (yukarıya bak).

## Engeller
1. run_command / read_url_content izin zaman aşımı → canlı test yok.
2. TDTH kimlik doğrulamalı ve telifli.
3. MTA lisansı ticari kullanımı kısıtlıyor (ikincil kaynak).
4. Zemin/bina araştırması hiç yapılamadı.

## Sonraki adımlar
1. Komut/ağ izni verip `scripts/afad_probe.py` çalıştırmak; ardından kayıt sayısı, alan adı, limit, UTC doğrulaması.
2. AFAD, MTA yazılı başvuru taslakları.
3. Birincil kaynak sayfalarından lisans metinlerini okuyup bu tabloyu güncellemek.
4. Vs30 (USGS), TÜİK, OSM building, DASK, TBDY metni için ayrı araştırma.
