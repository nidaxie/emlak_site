# YUVA ML Deney Tasarımı ve Mimari Araştırması — FINDINGS

Tarih: 2026-11-24. Kapsam: PDF §10-15, §25-26, §32-36.

## 0. Doğrulama durumu ve dürüstlük notu

- Ortamda `read_url_content` ve `run_command` izin istemi zaman aşımına uğradı → **resmi dokümanlar doğrudan indirilemedi**.
- Bilgiler `search_web` özetlerinden alındı (ikincil). Etiket: **PARTIAL**. Aşağıdaki "Doğrulanacak resmi URL" sütunundaki sayfalar insan/ajan tarafından açılıp teyit edilmelidir.
- Atıfların DOI'leri arama özetinde verilen bilgidir; DOI sayfasında teyit edilmedi (PARTIAL).
- **Gerçek feature verisi yok**: `data/features/` mevcut değil → **VERİ YOK, harness çalıştırılmadı, hiçbir sonuç üretilmedi.**
- `.venv`'e scikit-learn kurulumu komut izni alınamadığı için **yapılmadı** (BLOCKED).

## 1. Algoritma / metrik / ölçekleyici bilgileri

| Konu | Bilgi (PARTIAL) | Doğrulanacak resmi URL |
|---|---|---|
| `sklearn.cluster.HDBSCAN` | sklearn ≥1.3. Parametreler: `min_cluster_size=5`, `min_samples=None`(=min_cluster_size), `cluster_selection_epsilon`, `cluster_selection_method='eom'`, `metric='euclidean'`. `labels_` (gürültü = -1), `probabilities_`. | https://scikit-learn.org/stable/modules/generated/sklearn.cluster.HDBSCAN.html |
| K-Means, Silhouette, Davies-Bouldin, Calinski-Harabasz | sklearn kümeleme kılavuzu ve `sklearn.metrics`. Hepsi etiketsiz (içsel) metrik; dışbükey/küresel kümeye yanlı. | https://scikit-learn.org/stable/modules/clustering.html |
| StandardScaler / RobustScaler | Robust: medyan/IQR; aykırı değere dayanıklı. Mesafe verisi çarpık+uzak değerli olduğundan RobustScaler (log1p sonrası) deneyde karşılaştırılmalı. | https://scikit-learn.org/stable/modules/generated/sklearn.preprocessing.RobustScaler.html |
| DBCV | Moulavi, Jaskowiak, Campello, Zimek, Sander. "Density-Based Clustering Validation", SIAM SDM 2014, s.839-847. Aralık [-1,1]. Uygulama: `hdbscan.validity.validity_index` (hdbscan paketi). **sklearn'de DBCV yok.** | https://hdbscan.readthedocs.io/en/latest/api.html |
| Küme kararlılığı | Resmi tek bir "bootstrap ARI" fonksiyonu yok; yöntem: bootstrap alt-örnek ile model kur, tam veriye predict et, `adjusted_rand_score` ile karşılaştır (harness'te). HDBSCAN `predict` sağlamadığından (sklearn) bootstrap ARI yalnız K-Means için uygulandı; HDBSCAN için `probabilities_` ve parametre-duyarlılık ızgarası kullanılır. | https://scikit-learn.org/stable/modules/generated/sklearn.metrics.adjusted_rand_score.html |

Not: PDF §14 yalnızca Silhouette/DB istiyor; DBCV yalnızca HDBSCAN'de, Calinski-Harabasz ek olarak raporlanır. Silhouette'in HDBSCAN'de yalnızca gürültü-dışı noktalarda hesaplandığı ve gürültü oranıyla birlikte raporlanması gerektiği harness'e işlendi.

## 2. Ön işleme tasarımı

- **Çarpıklık:** Mesafeler (m) sağa çarpık → `log1p`; sayımlar (count) için de `log1p`. Ardından RobustScaler **ve** StandardScaler karşılaştırması (deney tablosunda ayrı satır olarak).
- **Eksik/uzak değer politikası:** (a) POI yoksa `nearest*` NaN olur: sessizce 0'la doldurma yasak. (b) Konya dışı/POI'ye çok uzak değerler için `--max-distance-m` üst sınırı (ör. arama yarıçapı) + "capped" bayrak kolonu önerilir; politika run_meta.json'a yazılır. (c) NaN oranı >%5 olan kolonda harness durur.
- **Korelasyon:** Sayısal özellikler arası Spearman matrisi bakılmalı; |ρ|>0.9 çiftlerden biri çıkarılmalı (Euclidean tabanlı K-Means'te korele özellik o boyuta örtük ağırlık verir). Bu bir tasarım kuralıdır, kaynak gerektiren iddia değil.
- **Mekânsal otokorelasyon / sızıntı:** Komşu ilanlar aynı POI'leri paylaşır → özellikler mekânsal otokorelidir; rastgele train/test bölmesi kararlılığı şişirir. Önerilen: mekânsal blok (grid/mahalle) bazlı bölme. Kaynak: Roberts vd. 2017, *Cross-validation strategies for data with temporal, spatial, hierarchical, or phylogenetic structure*, Ecography, DOI 10.1111/ecog.02881 (PARTIAL: arama özeti). Not: kümeleme gözetimsiz olduğundan "leakage" asıl olarak (i) kararlılık/bootstrap değerlendirmesinde ve (ii) ileride gözetimli model çıkarsa söz konusudur; blok-bölme uygulaması harness'te henüz YOK (sonraki adım).

## 3. Skor baseline (PDF §10)

- 0.30/0.25/0.20/0.15/0.10 ağırlıkları **PDF'in kendi ifadesiyle "yalnızca örnek başlangıç formülü"dür; bilimsel gerçek olarak sunulmamalıdır.** Arayüz/rapor ifadesi önerisi: *"Ağırlıklar uzman varsayımıdır, ampirik olarak türetilmemiştir; duyarlılık analiziyle test edilmiştir."* Ağırlıkların kaynağı olan bir literatür bulunmadı → uydurma atıf yok.
- **Duyarlılık analizi planı:** (1) Her ağırlığı ±%50 çarpıp simplex üzerinde normalize et; (2) Monte-Carlo (Dirichlet(1) örneklemi, ≥1000 çekim) ile her ilanın sıra/segment değişimini ölç; (3) Spearman ρ (taban skor vs. varyantlar) ve segment (Düşük/Orta/Yüksek) değişim oranı; (4) eşit ağırlık ve PCA-tabanlı alternatif ile karşılaştır; (5) tek-boyut-çıkarma (one-at-a-time) testi. Bu yöntemler gözetimsiz bileşik indeks literatürünün standart pratiğidir (genel bilgi; spesifik kaynak aranacak — TODO).
- **Mesafe→0-100 normalizasyonu seçenekleri:** doğrusal min-max (aykırıya duyarlı), kantil/persentil (dağılıma bağlı, ilanlar arası göreli), eşikli parçalı doğrusal (ör. ≤d₁ → 100, ≥d₂ → 0), üstel mesafe-azalımı `100·exp(-d/β)`, Gauss azalımı. Eşik d₁/d₂ ve β **veri veya standarttan** türetilmeli, keyfi seçilmemeli.
- **Literatür:** 15-dk şehir kavramı: Moreno vd. 2021, *Smart Cities* 4(1), DOI 10.3390/smartcities4010006 (PARTIAL; arama özeti). Bu çalışma yürüme ~15 dk (≈1,2 km civarı) bağlamı için kavramsal dayanaktır; **sağlık/polis/toplanma alanı için ağırlık veya eşik vermez.** WHO veya AFAD'ın toplanma alanı mesafe standardı bu turda **doğrulanamadı** (UNVERIFIED) — `research/poi` ajanı veya sonraki tur AFAD "Afet ve Acil Durum Yönetimi" toplanma alanı mevzuatını teyit etmeli.

## 4. Deprem tarafı

- **Random Forest neden uygun değil:** gözetimli öğrenme güvenilir hedef etikete ihtiyaç duyar; YUVA'da gerçek hasar/risk etiketi yok. Eşikten üretilen LOW/MEDIUM/HIGH etiketiyle RF eğitmek yalnızca eşik kuralını geri öğrenir (döngüsel; model etiketi üreten kuralın kendisini yeniden üretir), tahmin gücü ölçülemez. PDF §25-26/§36 aynı sonucu belirtir.
- **Etiket araştırması:** TBDY 2018 DD-2 (50 yılda %10 aşılma, 475 yıl) bir **yer hareketi düzeyi**dir, risk sınıfı değildir. Arama özetine göre TBDY'de PGA için resmi "düşük/orta/yüksek" üçlü sınıflandırması **yoktur**; özette geçen 0.15g/0.40g bantları kaynaksız/yaklaşık yorumdur → **kullanılmamalı** (UNVERIFIED, resmi değil). Resmi kaynak: AFAD TDTH (https://tdth.afad.gov.tr) ve TBDY 2018 (AFAD yayını) — metin doğrudan okunarak teyit edilmeli.
- **Önerilen yol:** Etiketsiz profilleme (K-Means/HDBSCAN: PGA, fay mesafesi, tarihsel deprem yoğunluğu, maxMagnitude ± bina yaşı), çıktı adı "YUVA veri profili", AFAD sınıfı değil (PDF §26). Eşikler için önce AFAD/TBDY/akademik kaynak.

## 5. Mimari

- **Prisma + PostGIS:** `geography(Point,4326)` Prisma'da `Unsupported("geography(Point, 4326)")` ile tanımlanır; bu alanlar için Prisma Client CRUD kullanılamaz → `$queryRaw`/`$executeRaw` zorunlu (ST_DWithin, ST_Distance, `<->`). Koordinat sırası ST_MakePoint(lon, lat). Kaynak (PARTIAL): https://www.prisma.io/docs/orm/prisma-schema/data-model/unsupported-database-features ve https://www.prisma.io/docs/orm/prisma-client/using-raw-sql/raw-queries. Mekânsal indeks (GIST) migration'da raw SQL ile oluşturulur. Parametreler tagged template ile bağlanır (SQL injection önlemi).
- **ETL:** Dış veri → import/ETL → PostgreSQL+PostGIS (PDF §6); runtime'da dış API yok. Her kayıtta source, sourceVersion, importedAt, license (PDF §37).
- **PropertyAnalysis cache (PDF §32):** `propertyId, analysisType, resultJson, modelVersion, dataVersion, calculatedAt`; koordinat/dataVersion/modelVersion değişince yeniden hesap. (+ öneri: `featureVersion`, benzersiz anahtar `(propertyId, analysisType)`.)
- **Model sürümleme (PDF §33):** `modelName, modelVersion, trainedAt, featureVersion, datasetVersion` + scaler parametreleri (center/scale) + küme→etiket eşlemesi; ör. `neighborhood-kmeans-v1`. Harness `run_meta.json` içinde csv_sha256 ve provenance saklar.
- **Python offline batch vs NestJS:** sklearn Python'dadır; eğitim offline batch (Python), çıktı olarak (scaler param + centroid + etiket eşlemesi) JSON/DB. NestJS çalışma zamanında yalnızca centroid'e en yakın küme ataması (basit mesafe) yapabilir ya da toplu sonuçlar `PropertyAnalysis`'e batch yazılır. HDBSCAN için sklearn `predict` yok → yeni noktalar için batch yeniden hesap gerekir. Kullanıcı isteğinde model eğitimi **yapılmaz**.

## 6. PDF §35 deney tablosu şablonu (doldurulmadı — veri yok)

| # | Model | Feature seti (n) | Ön işleme | Parametre | Silhouette | DB | CH | DBCV | Gürültü % | Boot ARI | Min küme % | Yorum / seçim gerekçesi |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | K-Means | 6 | log1p+Robust | k=3 | – | – | – | n/a | n/a | – | – | – |
| 2 | K-Means | 8 | log1p+Robust | k=4 | – | – | – | n/a | n/a | – | – | – |
| 3 | HDBSCAN | 8 | log1p+Robust | mcs=…, ms=… | – | – | – | – | – | n/a | – | – |

Seçim gerekçesi zorunlu: yalnızca "K-Means kullandık" yazılmaz. Harness bu tabloyu `data/logs/ml_runs/<run>/experiments.csv` olarak üretir (yalnız gerçek veride).

## 7. Harness

[scripts/ml_experiment_harness.py](file:///Users/elifserbesoglu/Desktop/yuvaveriler/scripts/ml_experiment_harness.py)

- Giriş: feature CSV + `<csv>.meta.json` (`source`, `retrieved_at`, `"synthetic": false`).
- Veri yoksa/boşsa/provenance yoksa/satır < 200/NaN > %5 → net hata, çıkış kodu 2, çıktı yok.
- Sentetik veri üretimi yok. **Henüz çalıştırılmadı/sınanmadı** (komut izni yok).

## 8. Engeller
1. Komut ve URL okuma izinleri zaman aşımı → resmi doküman teyidi ve `.venv` kurulumu yapılamadı; harness söz dizimi çalıştırılarak test edilmedi.
2. `data/features/*.csv` yok → deney yok.
3. WHO/AFAD toplanma alanı mesafe standardı doğrulanamadı.

## 9. Sonraki adımlar
1. `.venv/bin/pip install scikit-learn pandas numpy hdbscan` ve `python scripts/ml_experiment_harness.py --csv data/features/<dosya>.csv ...` guard testi (dosyasız hata vermeli).
2. POI ajanından feature CSV + `.meta.json` gelince harness çalıştır; sonuçları ML_EXPERIMENT_REPORT.md'ye aktar.
3. Resmi sklearn/hdbscan/Prisma sayfalarını açıp §1 tablosunu VERIFIED'a yükselt; DOI sayfalarını teyit et.
4. Mekânsal blok kararlılık testi ve duyarlılık analizi (Dirichlet) betiklerini ekle.
5. TBDY 2018 / AFAD TDTH metninde PGA sınıf eşiği olup olmadığını birincil kaynaktan teyit et.
