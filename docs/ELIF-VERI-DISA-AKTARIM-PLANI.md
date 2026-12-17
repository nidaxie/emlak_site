# YUVA — Elif'in Mac'inden Güvenli Muhit / Deprem Verisi Dışa Aktarma Planı

Hazırlanma: 2026-12-17 · Hedef: Nida'nın Windows makinesi (`emlak_site`, Docker Postgres `5433`)

Bu belge sır içermez. `.env` dosyaları, kullanıcı/ilan/proje tabloları ve parolalar **aktarılmayacak**.

## 1. Neden gerekli

Nida'nın veritabanında aşağıdaki tablolar boş (0 satır). Elif'in raporladığı veriler yalnız Elif'in Docker volume'unda:

| Elif'in raporladığı | Nida'da |
|---|---|
| 392.246 AFAD kaydı | 0 |
| 13.458 USGS kaydı | 0 |
| 12.965 MTA fay segmenti | 0 |
| 13.089 mahalle eşleştirme / 11.815 güvenli eşleşme | tablo/dosya yok |
| Konya pilotunda 149 mahalle sınırı (Karatay 63, Meram 40, Selçuklu 46) | 0 |

Hiçbir dalda bu verileri yükleyen import betiği yok. Ayrıca `neighborhoods.id` UUID'leri iki makinede **farklı**; bu yüzden aktarım ID ile değil, il/ilçe/mahalle adı ve katalog `sourceId` ile yeniden eşlenecek.

## 2. İstenen eksiksiz liste

### 2.1 PostgreSQL tabloları

| Tablo | Dış anahtar | Aktarım biçimi | Not |
|---|---|---|---|
| `hazard_data_sources` | — | data-only dump | kaynak/lisans kayıtları |
| `earthquake_events` | → hazard_data_sources | data-only dump | AFAD + USGS |
| `fault_segments` | → hazard_data_sources | data-only dump | MTA / Türkiye Diri Fay Haritası |
| `hazard_location_values` | → hazard_data_sources | data-only dump | varsa |
| `hazard_country_boundaries` | — | data-only dump | Türkiye sınırı |
| `neighborhood_data_sources` | — | data-only dump | OSM vb. kaynak kayıtları |
| `neighborhood_boundaries` | → neighborhoods | **CSV + eşleme kolonları** | 149 sınır |
| `neighborhood_pois` | → neighborhoods, data_sources | **CSV + eşleme kolonları** | varsa |
| `neighborhood_demographics` | → neighborhoods, data_sources | **CSV + eşleme kolonları** | varsa |
| `neighborhood_analyses` | → neighborhoods | CSV + eşleme kolonları | varsa (beklenen: 0) |
| `poi_duplicate_candidates` | → neighborhood_pois | CSV (POI externalId'leriyle) | varsa |
| Mahalle eşleştirme tablosu (13.089 / 11.815) | bilinmiyor | **Elif tablo adını bildirmeli** | migration'larda yok |
| `property_hazard_assessments` | → properties | **Aktarılmaz** | Elif'in yerel ilanlarına bağlı |
| `users`, `properties`, `projects`, `favorites`, profiller, `_prisma_migrations` verisi | — | **Aktarılmaz** | kişisel/demo veri |

### 2.2 Dosyalar

- Türkiye Diri Fay Haritası 2026 GeoJSON ve MTA kaynak dosyaları (indirme adresi + tarih + lisans notu).
- Mahalle sınırlarının ham kaynağı (OSM Overpass çıktısı, `.osm.pbf` kesiti veya GeoJSON).
- `yuvaveriler/data/raw/poi/*.json` (Overpass çıktıları — Nida'da yok; log boş).
- Tam AFAD dışa aktarımı (392.246 kaydın kaynak dosyaları), USGS ham dosyası.
- Mahalle eşleştirme çıktıları (CSV/JSON) ve eşleştirme kuralları.
- Eksik dosya: `yuvaveriler/data/raw/poi/turkey-latest.osm.pbf` Nida'da 3,6 MB (yarım). Tam dosya veya kullanılan bölge kesiti.

### 2.3 Betikler ve bağımlılıklar

- Sınır, fay, POI, AFAD/USGS toplu yükleme için kullanılan **tüm** SQL/Python/Node betikleri ve elle çalıştırılan `psql`/`ogr2ogr` komutları.
- `pip freeze` (yuvaveriler `.venv`), Python sürümü, `ogr2ogr --version` / GDAL, `osmium` vb. araç sürümleri.
- Elif'in Docker Postgres/PostGIS imaj sürümü.
- Git durumu: `backup/integration-before-main-sync-20261215` dalı ve push edilmemiş commit'ler için `git bundle`.

## 3. Elif'in Mac'inde çalıştırılacak komutlar (salt okunur)

Hepsi okuma yapar; veritabanını değiştirmez. Parola istemez, değer yazdırmaz (konteyner içindeki `$POSTGRES_USER` kullanılır).

```zsh
# Proje kökü (Elif'in raporundaki yol; farklıysa düzeltin)
cd ~/Downloads/yuva-adim6-test/yuva_git

# Postgres servis adını ve veritabanı adını doğrulayın
docker compose ps
docker compose config --services
SVC=postgres          # farklıysa değiştirin
DB=emlak              # farklıysa değiştirin

OUT=~/yuva-export-$(date +%Y%m%d)
mkdir -p "$OUT"

# Kısayol: konteyner içinde psql / pg_dump
q()  { docker compose exec -T "$SVC" sh -c "psql -U \"\$POSTGRES_USER\" -d $DB -v ON_ERROR_STOP=1 $1"; }
pd() { docker compose exec -T "$SVC" sh -c "pg_dump -U \"\$POSTGRES_USER\" -d $DB $1"; }

# 0) Envanter: tüm tablolar ve gerçek satır sayıları, sürümler, migration listesi
q "-At -F'|' -c \"select postgis_full_version()\"" > "$OUT/00-postgis.txt"
q "-At -F'|' -c \"select migration_name, finished_at from _prisma_migrations order by 1\"" > "$OUT/01-migrations.txt"
q "-At -c \"select format('select %L, count(*) from %I union all', tablename, tablename) from pg_tables where schemaname='public'\"" \
  | sed '$ s/ union all$//' > "$OUT/.count.sql"
docker compose exec -T "$SVC" sh -c "psql -U \"\$POSTGRES_USER\" -d $DB -At -F'|'" < "$OUT/.count.sql" > "$OUT/02-row-counts.txt"
rm "$OUT/.count.sql"

# 1) İlgili tabloların şeması (yalnız yapı)
pd "-s -t hazard_data_sources -t earthquake_events -t fault_segments -t hazard_location_values \
    -t hazard_country_boundaries -t neighborhood_data_sources -t neighborhood_boundaries \
    -t neighborhood_pois -t neighborhood_demographics -t neighborhood_analyses -t poi_duplicate_candidates" \
  > "$OUT/10-schema.sql"

# 2) Mahalleye bağlı OLMAYAN tablolar: data-only, custom format
pd "-Fc --data-only -t hazard_data_sources -t earthquake_events -t fault_segments \
    -t hazard_location_values -t hazard_country_boundaries -t neighborhood_data_sources" \
  > "$OUT/20-hazard-data.dump"

# 3) Mahalleye bağlı tablolar: eşleme kolonlarıyla CSV (UUID'ler iki makinede farklı)
#    SQL stdin'den okunur; tırnak kaçışı gerekmez. Her \copy tek satırdır.
csv() { docker compose exec -T "$SVC" sh -c "psql -U \"\$POSTGRES_USER\" -d $DB -v ON_ERROR_STOP=1 -q"; }

csv > "$OUT/30-neighborhood-boundaries.csv" <<'SQL'
\copy (select c.name as city, c."sourceId" as city_source_id, d.name as district, d."sourceId" as district_source_id, n.name as neighborhood, n."sourceId" as neighborhood_source_id, x."osmFeatureId", x.source, x."sourceLicense", x."lastVerifiedAt", ST_IsValid(x.geometry) as is_valid, ST_SRID(x.geometry) as srid, ST_AsGeoJSON(x.geometry) as geometry_geojson from neighborhood_boundaries x join neighborhoods n on n.id = x."neighborhoodId" join districts d on d.id = n."districtId" join cities c on c.id = d."cityId" order by 1, 3, 5) to stdout with csv header
SQL

csv > "$OUT/31-neighborhood-pois.csv" <<'SQL'
\copy (select c.name as city, c."sourceId" as city_source_id, d.name as district, d."sourceId" as district_source_id, n.name as neighborhood, n."sourceId" as neighborhood_source_id, s."sourceKey", x."externalId", x.category, x.name, x.address, x.latitude, x.longitude, x."isActive", x."lastVerifiedAt" from neighborhood_pois x join neighborhood_data_sources s on s.id = x."sourceId" left join neighborhoods n on n.id = x."neighborhoodId" left join districts d on d.id = n."districtId" left join cities c on c.id = d."cityId") to stdout with csv header
SQL

csv > "$OUT/32-neighborhood-demographics.csv" <<'SQL'
\copy (select c.name as city, c."sourceId" as city_source_id, d.name as district, d."sourceId" as district_source_id, n.name as neighborhood, n."sourceId" as neighborhood_source_id, s."sourceKey", x."metricKey", x.value, x.unit, x."periodYear" from neighborhood_demographics x join neighborhood_data_sources s on s.id = x."sourceId" join neighborhoods n on n.id = x."neighborhoodId" join districts d on d.id = n."districtId" join cities c on c.id = d."cityId") to stdout with csv header
SQL

csv > "$OUT/33-neighborhood-analyses.csv" <<'SQL'
\copy (select c.name as city, c."sourceId" as city_source_id, d.name as district, d."sourceId" as district_source_id, n.name as neighborhood, n."sourceId" as neighborhood_source_id, x."overallScore", x."dataCoverage", x."methodologyVersion", x.indicators, x."calculatedAt" from neighborhood_analyses x join neighborhoods n on n.id = x."neighborhoodId" join districts d on d.id = n."districtId" join cities c on c.id = d."cityId") to stdout with csv header
SQL

csv > "$OUT/34-poi-duplicate-candidates.csv" <<'SQL'
\copy (select sa."sourceKey" as a_source, a."externalId" as a_external_id, sb."sourceKey" as b_source, b."externalId" as b_external_id, x."distanceMeters", x."matchScore", x."matchReason", x.status, x."reviewedAt" from poi_duplicate_candidates x join neighborhood_pois a on a.id = x."poiAId" join neighborhood_pois b on b.id = x."poiBId" join neighborhood_data_sources sa on sa.id = a."sourceId" join neighborhood_data_sources sb on sb.id = b."sourceId") to stdout with csv header
SQL

# 4) Mahalle eşleştirme tablosu: önce adını 02-row-counts.txt içinde bulun, sonra
#    echo '\copy (select * from <TABLO_ADI>) to stdout with csv header' | csv > "$OUT/35-neighborhood-matching.csv"

# 5) Dosyalar ve betikler (.env HARİÇ)
mkdir -p "$OUT/files"
rsync -a --exclude '.venv' --exclude '.env*' --exclude '*.pem' --exclude '*.key' yuvaveriler/ "$OUT/files/yuvaveriler/"
# Elle kullanılan betik/SQL/notebook dosyalarını da $OUT/files/scripts/ altına kopyalayın.
( cd yuvaveriler && .venv/bin/pip freeze ) > "$OUT/40-pip-freeze.txt" 2>/dev/null || true
python3 --version > "$OUT/41-tools.txt" 2>&1; ogr2ogr --version >> "$OUT/41-tools.txt" 2>&1 || true
docker compose images >> "$OUT/41-tools.txt"

# 6) Git: kayıp dal ve push edilmemiş işler
git status --short --branch > "$OUT/50-git-status.txt"
git log --all --oneline --decorate -40 > "$OUT/51-git-log.txt"
git bundle create "$OUT/52-yuva-elif.bundle" --all

# 7) Sır kontrolü (çıktıda değer olmamalı; yalnız dosya adları)
grep -rIl -E "JWT_SECRET|PASSWORD=|API_KEY=|BEGIN .*PRIVATE KEY" "$OUT" && echo "UYARI: yukarıdaki dosyaları çıkarın" || echo "sir-yok"

# 8) Paket + bütünlük
( cd "$OUT" && find . -type f ! -name SHA256SUMS -exec shasum -a 256 {} + > SHA256SUMS )
tar -czf "$OUT.tar.gz" -C "$(dirname "$OUT")" "$(basename "$OUT")"
shasum -a 256 "$OUT.tar.gz"
```

Doğrulama: 0–3. adımlar 2026-12-17'de Nida'nın makinesinde (bash + aynı Docker Postgres) salt okunur denendi ve hatasız çalıştı. 5–8. adımlar macOS araçları (`rsync`, `shasum`) kullanır ve **denenmedi**.

Not: `git bundle --all` Elif'in yerel dallarının tamamını içerir. Bundle içinde `.env` dosyası olup olmadığını kontrol etmek için: `git bundle list-heads` ve `git log --all --name-only | grep -E '(^|/)\.env'`.

## 4. Windows'a aktarım

1. `yuva-export-YYYYMMDD.tar.gz` ve SHA-256 değeri **özel** bir kanal üzerinden (USB veya erişimi kısıtlı paylaşım) aktarılır. Herkese açık bağlantı kullanılmaz.
2. Windows'ta (Git Bash) dosya doğrulanır: `sha256sum yuva-export-*.tar.gz`. Değer Elif'in bildirdiğiyle aynı olmalıdır.
3. Paket proje dışında bir klasöre açılır (ör. `C:\Users\acer\yuva-import\`) ve git'e eklenmez.
4. `git bundle verify` ile bundle doğrulanır. Dallar yalnız referans olarak alınır: `git fetch <bundle> 'refs/heads/*:refs/remotes/elif/*'`. **Merge yapılmaz.**

## 5. İçe aktarma planı (ayrı onayla, FAZ 6 öncesi veri adımı)

1. Yedek: `emlak` ve `emlak_test` için `pg_dump -Fc` (docker-data/backups).
2. Ayrı bir staging veritabanı oluşturulur (`emlak_import_staging`, aynı konteynerde). Dosyalar önce yalnız buraya yüklenir.
3. Elif'in `10-schema.sql` dosyası ve migration listesi bizimkiyle karşılaştırılır. Farklı kolon varsa durulur.
4. Sınır doğrulaması: `is_valid`, SRID 4326, `ST_Multi`, Konya bbox, ilçe poligonu içinde kalma (`admin_boundaries` ADM2).
5. Mahalle eşleme sırası: `neighborhood_source_id` → (`district_source_id`, normalize mahalle adı) → eşleşmeyenler rapora. Adla tek başına eşleme yapılmaz.
6. Kuru çalıştırma raporu: eşleşen / eşleşmeyen / çakışan satır sayıları. Kullanıcı onayı alınır.
7. Önce `emlak_test`'e, testler geçerse yedekle birlikte `emlak`'a additive `INSERT` (DELETE/TRUNCATE yok).
8. AFAD/USGS için alternatif: API'deki `POST /hazards/admin/sync-afad` ve `sync-usgs` kaynaktan yeniden çekebilir. Hangi yolun kullanılacağı (Elif'in dump'ı mı, kaynaktan yeniden çekmek mi) kullanıcı kararıdır.
