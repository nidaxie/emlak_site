# yuvaveriler — YUVA veri klasörü

YUVA'nın deprem, fay, mahalle sınırı ve POI verilerinin yerel deposu.
Ana kaynak, Elif'in 17 Aralık 2026'da hazırladığı `tumveriler.zip` arşividir.
Ayrıntılı inceleme ve sayılar: `../YUVA-ELIF-VERI-INCELEME-VE-AKTARIM-RAPORU.md`.

> Ham veri, yedekler ve ZIP Git'e girmez (bkz. "Git kuralları"). Bu klasörü
> başka bir makinede kurmak için `tumveriler.zip` dosyasını buraya koyup
> aşağıdaki "Yeniden kurulum" adımlarını izleyin.

## Klasör yapısı

```
yuvaveriler/
├── README.md                  bu dosya (Git'te)
├── manifest.json              her dosyanın yolu, kaynağı, lisansı, boyutu, SHA-256'sı ve
│                              dosyadan sayılan kayıt sayısı (Git'te)
├── tumveriler.zip             Elif'in orijinal arşivi — DEĞİŞTİRİLMEZ, SİLİNMEZ (Git dışı)
├── raw/                       arşivden açılan ham veri (Git dışı)
│   ├── earthquakes/afad/      afad_earthquakes.csv (392.246), afad_raw_import_stage.csv (416.795)
│   ├── earthquakes/usgs/      usgs_earthquakes.csv (13.458)
│   ├── faults/                mta_fault_segments.geojson (12.965)
│   │   └── source/            TDFH_2026.geojson (MTA orijinali, 12.966 obje)
│   ├── boundaries/catalog/    cities.csv (81), districts.csv (973) — Elif'in katalogu
│   ├── boundaries/source/     turkey-admin-boundaries.geojson (149.009 obje) + .osm.pbf
│   ├── neighborhoods/         yuva_neighborhood_boundaries.geojson (12.091 MultiPolygon)
│   │   └── matching/          safe-matches / spatial-matches-v1 CSV (11.815'er satır)
│   ├── poi/                   yuva_neighborhood_pois.csv (197.255)
│   ├── osm/                   kayapasa-source.osm.pbf (193 bayt, yalnız başlık)
│   ├── demographics/          BOŞ — arşivde demografi verisi yok
│   ├── konya_acikveri/        FAZ 7: Konya BB açık veri (CC BY 4.0) — mahalle sınırları, tesisler
│   └── osm_overpass_konya/    FAZ 7: Konya pilot Overpass çıkarımı (ODbL, 2026-12-18T20:36Z)
├── backups/                   yuva_full_backup_20261217.dump (Git dışı, KİŞİSEL VERİ İÇERİR)
├── processed/                 türetilmiş çıktılar için (Git dışı, README hariç)
├── metadata/elif-archive/     arşivdeki README, SHA256SUMS.txt, data_manifest.csv (Git'te)
├── reports/                   aktarım betiğinin JSON raporları (Git dışı)
├── scripts/                   build_manifest.py + eski araştırma betikleri (Git'te)
├── data/                      ESKİ ÖRNEK DOSYALAR (Git'te; aşağıya bakın)
└── research/                  araştırma notları (Git'te)
```

Arşivde olup **açılmayan** iki dosya (manifest'te `path: null`):

- `source_files/osm/turkey-latest.osm.pbf` (625 MB): disk alanı için ZIP içinde
  bırakıldı; SHA-256'sı akış hâlinde doğrulandı. Gerekirse:
  `unzip -j tumveriler.zip tumveriler/source_files/osm/turkey-latest.osm.pbf -d raw/osm/`
- `source_files/osm/turkey-latest-project-copy.osm.pbf`: `data/raw/poi/turkey-latest.osm.pbf`
  ile bayt bayt aynı; ikinci kopya tutulmadı.

### Eski örnek dosyalar (`data/`)

`data/raw/afad/*.json` (1.000'er olaylık API örnekleri, bazıları boş),
`data/raw/afad/usgs_konya_2005_2025.geojson` (80 olay), `data/raw/gis/` (HDX
ADM0–2 meta) ve `data/raw/poi/turkey-latest.osm.pbf` (3,6 MB kısmi çıkarım) ilk
araştırma aşamasından kalma örneklerdir. Gerçek veri setleri değildir;
`scripts/afad_probe.py` ve `scripts/poi_overpass_fetch.py` bu yolları kullandığı
için yerlerinde bırakıldı.

## Git kuralları

`yuvaveriler/.gitignore` ve kök `.gitignore`:

| Yok sayılan | Neden |
|---|---|
| `tumveriler.zip`, `raw/` | 0,9–1,3 GB; ODbL / AFAD / MTA lisans koşulları; ZIP'ten yeniden üretilebilir |
| `backups/`, `*.dump`, `*.backup`, `*.sql(.gz)` | Elif'in yedeği kullanıcı, oturum ve parola hash'i içerir |
| `processed/*` (README hariç), `reports/*.json` | yeniden üretilebilir çıktılar |
| `.venv/`, `**/.venv/` | Python sanal ortamı |
| `.env`, `.env.*` (`!.env.example`) | sır içerebilir |

Git'te kalanlar: bu README, `manifest.json`, `metadata/elif-archive/*`,
`scripts/*`, `research/*`, eski `data/` örnekleri ve
`apps/api/prisma/import-elif-datasets.mjs`.

**Not:** `yuvaveriler/.venv/` ile kökteki `.env.backup-demo` ve `.env.before-db-url-fix-*`
18.12.2026'da `git rm --cached` ile takipten çıkarıldı (yerel dosyalar duruyor; commit
edilince uzak depodan kalkar, geçmişte kalır).

## Yeniden kurulum (başka makine)

```bash
cd yuvaveriler
df -h .                                   # ~1,5 GB boş alan gerekir (turkey-latest hariç)
unzip -tq tumveriler.zip                  # arşiv bütünlüğü
# raw/ yapısına açma: dosya → hedef eşlemesi manifest.json içindeki path/archivePath alanlarıdır.
python -I scripts/build_manifest.py       # SHA-256'ları Elif'in SHA256SUMS.txt'siyle karşılaştırır
```

## Veritabanı yedeğini inceleme (yalnız izole DB)

Yedek **hiçbir zaman** `emlak` veya `emlak_test` üzerine yüklenmez. Kişisel ve
uygulama tablolarının verisi atlanarak ayrı bir veritabanına yüklenir:

```bash
docker compose cp yuvaveriler/backups/yuva_full_backup_20261217.dump postgres:/tmp/elif.dump
docker compose exec -T postgres sh -c '
  createdb -U "$POSTGRES_USER" emlak_elif_import
  pg_restore -l /tmp/elif.dump | grep -v -E "TABLE DATA public (users|auth_sessions|audit_logs|agent_application_documents|agent_applications|agent_profiles|agent_showcase_properties|developer_profiles|developer_showcase_projects|developer_showcase_properties|favorites|project_favorites|project_floor_plans|project_images|project_unit_types|projects|properties|property_images|property_hazard_assessments|stored_files|geocoding_cache|geocoding_usage_daily) " > /tmp/elif.list
  pg_restore -U "$POSTGRES_USER" -d emlak_elif_import --no-owner --no-privileges -L /tmp/elif.list /tmp/elif.dump
  rm /tmp/elif.dump /tmp/elif.list'
```

## Aktarım

`apps/api/prisma/import-elif-datasets.mjs` — kaynak `SOURCE_DATABASE_URL`
(`emlak_elif_import`), hedef `DATABASE_URL`. Varsayılan dry-run (tek transaction,
doğrulama, ROLLBACK); `--apply` ile COMMIT. Hedef adı `_rehearsal` ile bitmiyorsa
`--apply` için `--confirm-target=<db>` zorunludur. Mahalle eşlemesi TurkiyeAPI
`sourceId` + il/ilçe `sourceId` + normalize ad ile yapılır; Elif'in mahalle
UUID'leri aktarılmaz. Ayrıntılar betiğin başındaki yorumda ve raporda.

## Lisanslar ve atıf

- OpenStreetMap verisi (sınırlar, POI): © OpenStreetMap katkıcıları, ODbL-1.0.
- MTA Türkiye Diri Fay Haritası 2026: Elmacı vd., 2026, MTA Özel Yayın Serisi-60 — atıf zorunlu.
- AFAD Deprem Veri Servisi: kullanım koşulları doğrulanmadı.
- USGS Earthquake Catalog: ABD kamu malı.

## FAZ 6 / Paket 1 — deprem verisi işlem hattı (18.12.2026)

Sıra (her adım tekrar çalıştırılabilir; ayrıntı:
`YUVA-FAZ6-PAKET1-DEPREM-VERI-HAZIRLAMA-VE-ON-ISLEME-RAPORU.md` §23):

1. `python -I yuvaveriler/scripts/tdth_parse.py .` — AFAD TDTH Excel → `processed/afad_tdth/`
2. `python -I yuvaveriler/scripts/tdth_reference_check.py .` — resmî TDTH servisiyle enterpolasyon doğrulaması (önbellekli; `--offline`)
3. `node apps/api/prisma/hazard-match-calibration.mjs --out=…` — AFAD–USGS eşik kalibrasyonu (salt okur)
4. `npx prisma migrate deploy` — `20261218120000_earthquake_preprocessing` (yalnız ekleme)
5. `node apps/api/prisma/preprocess-hazard-data.mjs [--apply --confirm-target=<db>]` — UTC, büyüklük türü, kalite bayrakları, tekrarlar, eşleştirme, TDTH yükleme
6. `node apps/api/prisma/hazard-eda.mjs --out=…` ve `python -I yuvaveriler/scripts/render_eda_charts.py .` — EDA ve grafikler

Kaynak bilgisi ve checksum'lar: `metadata/afad-tdth/source.json`.

## FAZ 7 / Paket 1 — Güvenli Muhit veri hazırlama (19.12.2026)

Ayrıntı: `../YUVA-FAZ7-PAKET1-GUVENLI-MUHIT-VERI-HAZIRLAMA-VE-ON-ISLEME-RAPORU.md`.

- Yeni ham kaynaklar (Git dışı): `raw/konya_acikveri/` (Konya Büyükşehir Belediyesi
  Açık Veri Portalı, CC BY 4.0 — CKAN `license_id` kanıtı `_ckan-package_search-20261218.json`)
  ve `raw/osm_overpass_konya/` (© OpenStreetMap contributors, ODbL).
- Dosya listesi, kaynak sayfası, lisans, boyut, SHA-256 ve kayıt sayısı:
  `metadata/faz7-paket1-sources.json` (Git'te). Yeniden üretmek için:
  `python -I yuvaveriler/scripts/build_faz7_manifest.py`.
- Aktarım: `apps/api/prisma/preprocess-neighborhood-data.mjs` (varsayılan dry-run;
  `--apply --confirm-target=emlak`). Raporlar `reports/faz7-paket1/` (JSON'lar Git dışı).
- Kullanılmayanlar: il/ilçe nüfus tabloları (mahallelere dağıtılmaz), hava kalitesi ve
  gürültü istasyonları (mahalle çözünürlüğü yok), koordinatsız hat–durak listesi.
- Atıf: "Konya Büyükşehir Belediyesi Açık Veri Portalı (CC BY 4.0)" ve
  "© OpenStreetMap contributors (ODbL)".

## FAZ 7 / Paket 2 — Güvenli Muhit analizi (19.12.2026)

Ayrıntı ve koşu sırası:
`../YUVA-FAZ7-PAKET2-GUVENLI-MUHIT-ANALIZ-ALGORITMASI-VE-MAKINE-OGRENMESI-RAPORU.md` §22.

- Git'te: `metadata/faz7-paket2-sources.json` (ham dosyalar), `faz7-paket2-algorithm.json`
  (eşik, ağırlık, K-Means parametreleri, çıktı SHA-256), `faz7-paket2-data-dictionary.csv`.
- Git dışında: `processed/neighborhood/` (özellik matrisi, puanlar, model) ve
  `reports/faz7-paket2/` JSON'ları.

## FAZ 7 / Paket 3 — Backend entegrasyonu (19.12.2026)

Mahalle endeksi artık API içinde, veritabanındaki örnekleme girdisinden hesaplanır; istekte Python çalışmaz.
Yerleşim verisi, sınır veya hizmet noktası değişirse `apps/api` içinde sıra:

1. `node prisma/analyze-neighborhood-access.mjs --quick --store-inputs --confirm-target=<db>`
   (örnek noktaları `neighborhood_sampling_inputs` tablosuna yazar; ~30 sn)
2. `npm run build`, sonra `node scripts/backfill-neighborhood-analyses.cjs` (kuru çalıştırma) ve `--apply`.

K-Means yeniden eğitilmez: kategori puanları değişen mahallenin eski profili silinir.
## FAZ 7 / Paket 4 — Arayüz (19.12.2026)

Yeni veri eklenmedi. Başka makinede kurulum sırası: `../docs/GUVENLI-MUHIT-KURULUM-VE-ISLETIM.md`.
