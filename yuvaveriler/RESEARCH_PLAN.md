# YUVA Araştırma Planı (2026-11-24)
Kaynak: pdf_text.txt (PDF, 22 sayfa, 42 başlık; PDF §41'deki 15 soru yanıtlanacak).
Kural: uygulama kodu yok; yalnızca araştırma/indirme/doğrulama. Üretim sistemine aktarım yok.
Durum etiketleri: VERIFIED (gerçek istek/indirme + içerik incelendi), PARTIAL, UNVERIFIED, BLOCKED.

## Ajanlar ve çıktı dosyaları (çakışmayı önlemek için ayrı dizinler)
1. POI/kamu: research/poi/FINDINGS.md, data/raw/poi/  (hastane, SM, polis, jandarma, itfaiye, toplanma alanı, eczane, toplu taşıma; Konya doğrulaması; OSM Overpass, Sağlık Bakanlığı, AFAD AYDES/toplanma alanı, TÜİK/Konya BB açık veri, lisanslar)
2. AFAD/MTA/deprem: research/afad_mta/FINDINGS.md, data/raw/afad, data/raw/mta (AFAD event API gerçek test, TDTH PGA/SA erişimi, MTA fay, zemin Vs30, bina verisi, lisanslar)
3. GIS/koordinat: research/gis/FINDINGS.md, data/raw/gis (PostGIS geography/ST_DWithin, SRID, idari sınırlar, koordinat doğrulama, ETL formatı, Konya sınırları; PostGIS yerel kurulu ise sorgu testi)
4. ML/mimari: research/ml/FINDINGS.md (KMeans/HDBSCAN deney tasarımı, sentetik OLMAYAN veriyle ancak veri gelince; metrikler, scaler, mimari, cache/versiyonlama)
Aşama: Konya doğrulaması -> Türkiye geneli.
Ana ajan: birleştirir -> 6 teslimat .md + data/logs.
