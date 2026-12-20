"""Build yuvaveriler/manifest.json from the files on disk.

Every size, SHA-256 and record count in the manifest is computed here from
the file itself; nothing is copied from Elif's README. Run from anywhere:

    python -I yuvaveriler/scripts/build_manifest.py

Files that were left inside tumveriler.zip (not extracted, to save disk) are
hashed by streaming them out of the archive.
"""
import csv
import hashlib
import json
import os
import sys
import zipfile
from datetime import datetime, timezone

csv.field_size_limit(10**9)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
ZIP = 'tumveriler.zip'

AFAD = 'AFAD Deprem Veri Servisi (servisnet.afad.gov.tr apiv2/event/filter)'
USGS = 'USGS Earthquake Catalog (earthquake.usgs.gov/fdsnws/event/1/query)'
MTA = 'MTA Türkiye Diri Fay Haritası 2026 (Özel Yayın Serisi-60)'
OSM = 'OpenStreetMap contributors'
CATALOG = "YUVA konum kataloğu (TurkiyeAPI kaynaklı, Elif'in veritabanı)"

# path, archive path, kind, dataset, source, license, used by, count method
FILES = [
    ('raw/earthquakes/afad/afad_earthquakes.csv', 'earthquakes/afad/afad_earthquakes.csv',
     'csv', 'AFAD deprem olayları (işlenmiş, earthquake_events dışa aktarımı)', AFAD,
     'AFAD kullanım koşulları — doğrulanacak', 'hazards (earthquake_events)', 'rows'),
    ('raw/earthquakes/afad/afad_raw_import_stage.csv', 'earthquakes/afad/afad_raw_import_stage.csv',
     'csv', 'AFAD CSV ham aktarım staging tablosu (afad_csv_import_stage)', AFAD,
     'AFAD kullanım koşulları — doğrulanacak', 'yalnız provenance; uygulama tablosu yok', 'rows'),
    ('raw/earthquakes/usgs/usgs_earthquakes.csv', 'earthquakes/usgs/usgs_earthquakes.csv',
     'csv', 'USGS deprem olayları (earthquake_events dışa aktarımı)', USGS,
     'USGS: kamu malı (public domain)', 'hazards (earthquake_events)', 'rows'),
    ('raw/faults/mta_fault_segments.geojson', 'faults/mta/mta_fault_segments.geojson',
     'geojson', 'MTA fay segmentleri (fault_segments dışa aktarımı)', MTA,
     'MTA atıf zorunlu — kullanım koşulları doğrulanacak', 'hazards (fault_segments)', 'features'),
    ('raw/faults/source/TDFH_2026.geojson', 'source_files/mta/TDFH_2026.geojson',
     'geojson', 'MTA TDFH 2026 orijinal GeoJSON', MTA,
     'MTA atıf zorunlu — kullanım koşulları doğrulanacak', 'kaynak dosya', 'features'),
    ('raw/boundaries/catalog/cities.csv', 'boundaries/districts/cities.csv',
     'csv', 'İl kataloğu (Elif veritabanı)', CATALOG, 'TurkiyeAPI — doğrulanacak',
     'karşılaştırma (location catalog)', 'rows'),
    ('raw/boundaries/catalog/districts.csv', 'boundaries/districts/districts.csv',
     'csv', 'İlçe kataloğu (Elif veritabanı)', CATALOG, 'TurkiyeAPI — doğrulanacak',
     'karşılaştırma (location catalog)', 'rows'),
    ('raw/boundaries/source/turkey-admin-boundaries.geojson', 'source_files/boundaries/turkey-admin-boundaries.geojson',
     'geojson', 'OSM Türkiye idari sınır çıkarımı (nokta/çizgi/çokgen karışık)', OSM, 'ODbL-1.0',
     'kaynak dosya (mahalle sınırı üretimi)', 'features'),
    ('raw/boundaries/source/turkey-admin-boundaries.osm.pbf', 'source_files/osm/turkey-admin-boundaries.osm.pbf',
     'osm.pbf', 'OSM Türkiye idari sınır PBF', OSM, 'ODbL-1.0', 'kaynak dosya', None),
    ('raw/neighborhoods/yuva_neighborhood_boundaries.geojson', 'boundaries/neighborhoods/yuva_neighborhood_boundaries.geojson',
     'geojson', 'Mahalle sınırları (neighborhood_boundaries dışa aktarımı)', OSM, 'ODbL-1.0',
     'neighborhood-intelligence (neighborhood_boundaries, Güvenli Muhit haritası)', 'features'),
    ('raw/neighborhoods/matching/yuva-neighborhood-safe-matches.csv', 'source_files/matching/yuva-neighborhood-safe-matches.csv',
     'csv', 'OSM ↔ YUVA mahalle güvenli eşleşmeleri (kaynak çalışma)', OSM + ' + YUVA kataloğu', 'ODbL-1.0 (türetilmiş)',
     'provenance', 'rows'),
    ('raw/neighborhoods/matching/yuva-neighborhood-spatial-matches-v1.csv', 'source_files/matching/yuva-neighborhood-spatial-matches-v1.csv',
     'csv', 'OSM ↔ YUVA mahalle mekânsal eşleşmeleri v1 (kaynak çalışma)', OSM + ' + YUVA kataloğu', 'ODbL-1.0 (türetilmiş)',
     'provenance', 'rows'),
    ('raw/poi/yuva_neighborhood_pois.csv', 'pois/yuva_neighborhood_pois.csv',
     'csv', 'Mahalle POI kayıtları (neighborhood_pois dışa aktarımı)', OSM, 'ODbL-1.0',
     'neighborhood-intelligence (neighborhood_pois)', 'rows'),
    ('raw/osm/kayapasa-source.osm.pbf', 'source_files/osm/kayapasa-source.osm.pbf',
     'osm.pbf', 'Kayapaşa küçük OSM PBF (193 bayt; yalnız başlık bloğu)', OSM, 'ODbL-1.0', 'yok', None),
    ('backups/yuva_full_backup_20261217.dump', 'database/yuva_full_backup_20261217.dump',
     'pg_dump custom', "Elif'in tam PostgreSQL yedeği (kişisel veri içerir)", "Elif'in yerel emlak veritabanı",
     'özel — paylaşılmaz', 'yalnız izole emlak_elif_import incelemesi', None),
    ('metadata/elif-archive/README.md', 'README.md', 'md', 'Arşiv README (Elif)', 'Elif', '-', 'belge', None),
    ('metadata/elif-archive/SHA256SUMS.txt', 'SHA256SUMS.txt', 'txt', 'Arşiv checksum listesi (Elif)', 'Elif', '-', 'doğrulama', None),
    ('metadata/elif-archive/data_manifest.csv', 'data_manifest.csv', 'csv', 'Arşiv dosya listesi (Elif)', 'Elif', '-', 'belge', None),
]

# Left inside the archive on purpose (disk space / duplicate of a tracked file).
IN_ZIP_ONLY = [
    ('source_files/osm/turkey-latest.osm.pbf', 'osm.pbf', 'OSM Türkiye tam PBF (Geofabrik)', OSM, 'ODbL-1.0',
     'POI üretim kaynağı', 'Açılmadı: 625 MB, disk alanı ~5 GB; gerektiğinde ZIP içinden çıkarılır.'),
    ('source_files/osm/turkey-latest-project-copy.osm.pbf', 'osm.pbf', 'OSM Türkiye PBF proje kopyası', OSM, 'ODbL-1.0',
     'yok', 'Açılmadı: data/raw/poi/turkey-latest.osm.pbf ile bayt bayt aynı (SHA-256 eşit), kopya tutulmadı.'),
]


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def count(path, method):
    if method == 'rows':
        with open(path, encoding='utf-8-sig', newline='') as f:
            return sum(1 for _ in csv.DictReader(f))
    if method == 'features':
        with open(path, encoding='utf-8') as f:
            return len(json.load(f).get('features', []))
    return None


def main():
    zpath = os.path.join(ROOT, ZIP)
    elif_sums = {}
    with open(os.path.join(ROOT, 'metadata/elif-archive/SHA256SUMS.txt'), encoding='utf-8') as f:
        for line in f:
            parts = line.strip().split(None, 1)
            if len(parts) == 2:
                elif_sums[parts[1].lstrip('*')] = parts[0]

    entries = []
    for rel, arc, kind, dataset, source, lic, used_by, method in FILES:
        p = os.path.join(ROOT, rel)
        sha = sha256_file(p)
        entries.append({
            'path': rel, 'archivePath': 'tumveriler/' + arc, 'format': kind, 'dataset': dataset,
            'source': source, 'license': lic, 'usedBy': used_by,
            'sizeBytes': os.path.getsize(p), 'sha256': sha,
            'sha256MatchesElif': (elif_sums.get(arc) == sha) if arc in elif_sums else None,
            'records': count(p, method), 'recordUnit': method,
        })
    with zipfile.ZipFile(zpath) as z:
        for arc, kind, dataset, source, lic, used_by, note in IN_ZIP_ONLY:
            info = z.getinfo('tumveriler/' + arc)
            h = hashlib.sha256()
            with z.open(info) as f:
                for chunk in iter(lambda: f.read(1 << 20), b''):
                    h.update(chunk)
            entries.append({
                'path': None, 'archivePath': 'tumveriler/' + arc, 'format': kind, 'dataset': dataset,
                'source': source, 'license': lic, 'usedBy': used_by,
                'sizeBytes': info.file_size, 'sha256': h.hexdigest(),
                'sha256MatchesElif': elif_sums.get(arc) == h.hexdigest(),
                'records': None, 'recordUnit': None, 'note': note,
            })

    manifest = {
        'generatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'generatedBy': 'yuvaveriler/scripts/build_manifest.py',
        'archive': {'path': ZIP, 'sizeBytes': os.path.getsize(zpath), 'sha256': sha256_file(zpath),
                    'receivedFrom': 'Elif', 'createdAt': '2026-12-17', 'note': 'Orijinal arşiv; değiştirilmez, silinmez.'},
        'files': entries,
    }
    out = os.path.join(ROOT, 'manifest.json')
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write('\n')
    bad = [e['archivePath'] for e in entries if e['sha256MatchesElif'] is False]
    print(f'{len(entries)} entries written to manifest.json; checksum mismatches vs Elif: {len(bad)}')
    for b in bad:
        print('  MISMATCH', b)
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
