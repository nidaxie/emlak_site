"""Build yuvaveriler/metadata/mahalle-endeksi-a1-sources.json.

Mahalle Endeksi Aşama 1 için indirilen ham dosyaların (Git dışı) kaynak adresi,
lisansı, kaynak tarihi, indirme tarihi, boyutu ve SHA-256'sı; ayrıca üretilen
işlenmiş dosyaların SHA-256'sı. Manifest Git'e girebilir; ham dosyalar girmez.
Kaynak tarihleri CKAN package_show (raw/.../_ckan) ve Overpass osm_base'den okunur.

    python -I yuvaveriler/scripts/build_mahalle_endeksi_a1_manifest.py
"""
import glob, hashlib, json, os
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
KBB_DIR = 'raw/konya_acikveri/mahalle-endeksi-a1'
OSM_DIR = 'raw/osm_overpass_konya/mahalle-endeksi-a1'
TUIK_DIR = 'raw/demographics/tuik'
OSM_LIC = 'ODbL-1.0 (© OpenStreetMap contributors)'


def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 16), b''):
            h.update(b)
    return h.hexdigest()


def ckan_index():
    idx = {}
    for p in glob.glob(os.path.join(ROOT, KBB_DIR, '_ckan', '*.package_show.json')):
        d = json.load(open(p, encoding='utf-8'))
        d = d.get('result', d)
        for r in d.get('resources', []):
            idx[os.path.basename(r.get('url', ''))] = {
                'dataset': d.get('name'), 'datasetUrl': 'https://acikveri.konya.bel.tr/dataset/' + d.get('name', ''),
                'resourceUrl': r.get('url'), 'organization': (d.get('organization') or {}).get('title'),
                'license': d.get('license_title') or d.get('license_id'),
                'resourceLastModified': r.get('last_modified'), 'resourceCreated': r.get('created'),
                'datasetModified': d.get('metadata_modified')}
    return idx


def downloaded_at():
    log = os.path.join(ROOT, 'reports', 'mahalle-endeksi-a1', 'fetch-log.json')
    out = {}
    if os.path.exists(log):
        for run in json.load(open(log, encoding='utf-8')).get('runs', []):
            for ds in (run.get('kbb') or {}).values():
                for r in ds.get('resources', []) if isinstance(ds, dict) else []:
                    if r.get('path') and r.get('downloadedAt'):
                        out[r['path'].replace('\\', '/')] = r['downloadedAt']
            for name, o in (run.get('osm') or {}).items():
                if isinstance(o, dict) and o.get('path') and o.get('downloadedAt'):
                    out[o['path'].replace('\\', '/')] = o['downloadedAt']
    return out


def main():
    ck = ckan_index()
    dl = downloaded_at()
    files = []
    for p in sorted(glob.glob(os.path.join(ROOT, KBB_DIR, '*', '*'))):
        rel = os.path.relpath(p, ROOT).replace('\\', '/')
        if '/_ckan/' in rel or '.prev-' in rel:
            continue
        m = ck.get(os.path.basename(p), {})
        files.append({'path': rel, 'bytes': os.path.getsize(p), 'sha256': sha(p), 'source': 'Konya Büyükşehir Belediyesi Açık Veri Portalı (CKAN)',
                      **m, 'downloadedAt': dl.get(rel)})
    for p in sorted(glob.glob(os.path.join(ROOT, OSM_DIR, '*.json'))):
        rel = os.path.relpath(p, ROOT).replace('\\', '/')
        d = json.load(open(p, encoding='utf-8'))
        files.append({'path': rel, 'bytes': os.path.getsize(p), 'sha256': sha(p), 'source': 'OpenStreetMap / Overpass API',
                      'resourceUrl': 'https://overpass-api.de/api/interpreter (sorgu: scripts/mahalle_endeksi_fetch.py)',
                      'license': OSM_LIC, 'osmBase': d.get('osm3s', {}).get('timestamp_osm_base'),
                      'elements': len(d.get('elements', [])), 'downloadedAt': dl.get(rel)})
    for p in sorted(glob.glob(os.path.join(ROOT, TUIK_DIR, '*.json'))):
        rel = os.path.relpath(p, ROOT).replace('\\', '/')
        d = json.load(open(p, encoding='utf-8'))
        files.append({'path': rel, 'bytes': os.path.getsize(p), 'sha256': sha(p), 'source': d.get('source'),
                      'resourceUrl': d.get('url'), 'period': d.get('period'), 'level': d.get('level'),
                      'license': 'TÜİK yayımı — kaynak gösterilerek kullanılabilir (TÜİK kullanım koşulları); dağıtım koşulu ayrıca teyit edilmeli',
                      'accessMethod': d.get('accessMethod'), 'downloadedAt': d.get('capturedAt')})
    epdk_meta = {
        'sarj-istasyonlari-tum-2026-12-21.json': {'resourceUrl': 'https://apigateway.epdk.gov.tr/sarjIstasyonlari/', 'accessMethod': 'GET, Content-Type application/json, gövde "{}" (tüm Türkiye)'},
        'swagger.json': {'resourceUrl': 'https://apigateway.epdk.gov.tr/sarjIstasyonlari?swagger='},
        'kilavuz-sarj-istasyonlari-rest.docx': {'resourceUrl': 'https://epdk.gov.tr/Detay/DownloadDocument?id=mqXhIJuluA8='},
    }
    for p in sorted(glob.glob(os.path.join(ROOT, 'raw', 'epdk_api', '*'))):
        rel = os.path.relpath(p, ROOT).replace('\\', '/')
        files.append({'path': rel, 'bytes': os.path.getsize(p), 'sha256': sha(p), 'source': 'EPDK Şarj İstasyonları REST web servisi',
                      'license': 'Açık lisans metni bulunamadı (EPDK sayfası, kılavuz ve Swagger\'da yok); yeniden yayım koşulu EPDK\'dan teyit edilmeli',
                      'downloadedAt': '2026-12-21', **epdk_meta.get(os.path.basename(p), {})})
    outputs = []
    for p in sorted(glob.glob(os.path.join(ROOT, 'processed', 'mahalle-endeksi-a1', '**', '*.*'), recursive=True)):
        outputs.append({'path': os.path.relpath(p, ROOT).replace('\\', '/'), 'bytes': os.path.getsize(p), 'sha256': sha(p)})
    doc = {'phase': 'Mahalle Endeksi — Aşama 1 (veri araştırması, toplama, hazırlama)',
           'generatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
           'scope': 'Yalnız Konya ili; pilot değerlendirme: Karatay, Meram, Selçuklu (204 mahalle)',
           'gitPolicy': 'raw/ ve processed/ Git dışıdır (yuvaveriler/.gitignore); bu manifest ve betikler Git adayıdır.',
           'rawFiles': files, 'processedFiles': outputs}
    out = os.path.join(ROOT, 'metadata', 'mahalle-endeksi-a1-sources.json')
    json.dump(doc, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(out, len(files), 'raw,', len(outputs), 'processed')


if __name__ == '__main__':
    main()
