"""Mahalle Endeksi / Aşama 1 — ham veri indirme (yalnız Konya, TR-42).

İndirilenler (hepsi kamuya açık, toplulaştırılmış veya tesis düzeyi kayıt;
kişi düzeyinde veri YOK):
  1. OpenStreetMap (Overpass API, ODbL-1.0), Konya il alanı (ISO3166-2=TR-42):
       - amenity=fuel                         (node/way/relation, geometri + etiket)
       - amenity=charging_station, man_made=charge_point
       - amenity=place_of_worship, building=mosque/church/..., disused/was:
         place_of_worship, historic=tomb (türbe ayrımı için karşılaştırma)
  2. Konya Büyükşehir Belediyesi Açık Veri Portalı (CKAN, CC BY 4.0):
       benzin istasyonları, elektrikli araç şarj istasyonları (EPDK kaynaklı),
       camiler, tarihi camiler, il/ilçe demografik tablolar + her veri setinin
       CKAN package_show kaydı (lisans/tarih kanıtı).

Ham dosyalar DEĞİŞTİRİLMEZ; aynı adla dosya varsa indirme atlanır
(--force ile yenilenir, eski dosya .prev-<zaman> olarak saklanır).
Yalnız standart kütüphane. Çalıştırma (repo kökünden):

    python -I yuvaveriler/scripts/mahalle_endeksi_fetch.py [--only=osm|kbb] [--force]
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
RAW_OSM = os.path.join(ROOT, 'raw', 'osm_overpass_konya', 'mahalle-endeksi-a1')
RAW_KBB = os.path.join(ROOT, 'raw', 'konya_acikveri', 'mahalle-endeksi-a1')
LOG = os.path.join(ROOT, 'reports', 'mahalle-endeksi-a1', 'fetch-log.json')
UA = 'YUVA-data-research/0.2 (academic project; non-commercial)'
MIRRORS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
]
AREA = 'area["ISO3166-2"="TR-42"]["admin_level"="4"]->.a;'

# Her sorgu Konya il alanıyla sınırlıdır. "out body geom" yol/ilişki
# geometrisini (tekilleştirmede nokta↔alan kapsama için) ve tüm etiketleri verir.
OSM_QUERIES = {
    'fuel': 'nwr["amenity"="fuel"](area.a);',
    'charging': 'nwr["amenity"="charging_station"](area.a);nwr["man_made"="charge_point"](area.a);',
    'worship': (
        'nwr["amenity"="place_of_worship"](area.a);'
        'nwr["building"~"^(mosque|church|chapel|cathedral|synagogue|temple|shrine|religious)$"](area.a);'
        'nwr["disused:amenity"="place_of_worship"](area.a);'
        'nwr["was:amenity"="place_of_worship"](area.a);'
        'nwr["abandoned:amenity"="place_of_worship"](area.a);'
    ),
    'tomb': 'nwr["historic"="tomb"](area.a);nwr["tomb"](area.a);',
}

CKAN = 'https://acikveri.konya.bel.tr/api/3/action/'
# CKAN veri seti adı -> indirilecek kaynak dosya adları (portalın kendi adları).
KBB_DATASETS = {
    'benzin-istasyonlari-konumlari': None,          # tüm kaynaklar
    'elektrikli-arac-sarj-istasyonlari': None,
    'camiler': None,
    'tarihi-camiler': None,
    'konya-ili-demografik-gostergeleri': None,
    'ilcelere-gore-nufus-verileri': None,
    'cinsiyete-gore-nufus-verileri': None,
    'konya-ili-kentsel-ve-kirsal-nufus-bilgileri': None,
    'selcuklu-belediyesi-engelli-arac-sarj-istasyonlari': None,
    # Mahalle sınırı / resmî mahalle listesi kalite incelemesi (Aşama 1 eki)
    'konya-mahalleler': None,
    'kirsal-ve-kirsal-olmayan-tum-mahalleler': None,
    'mahalle-cadde-sokak-isim-listesi': None,
    'konya-ilce-mahalle-bazli-yapi-sayisi': None,
    'ilce-ve-mahallelere-ait-yol-sayilari': None,
    'selcuklu-belediyesi-muhtarlik-ofisleri': None,
}
# Demografi/kapsam için CKAN'da ek arama terimleri (yalnız meta veri kaydedilir).
KBB_SEARCH_TERMS = ['nüfus', 'yaş', 'eğitim durumu', 'okuma yazma', 'yabancı', 'akaryakıt', 'şarj', 'cami', 'ibadet', 'epdk',
                    'mahalle', 'sınır', 'market', 'bakkal', 'işyeri', 'yapı']

log = {'startedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'), 'osm': {}, 'kbb': {}, 'errors': []}


def http(url, data=None, timeout=180, accept='*/*'):
    req = urllib.request.Request(url, data=data, headers={'User-Agent': UA, 'Accept': accept})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(), dict(r.headers)


def save(path, body, force):
    if os.path.exists(path):
        if not force:
            return False
        os.replace(path, path + '.prev-' + datetime.now().strftime('%Y%m%d%H%M%S'))
    with open(path, 'wb') as f:
        f.write(body)
    return True


def fetch_osm(force):
    os.makedirs(RAW_OSM, exist_ok=True)
    for key, body_q in OSM_QUERIES.items():
        path = os.path.join(RAW_OSM, f'konya-{key}.json')
        if os.path.exists(path) and not force:
            log['osm'][key] = {'skipped': 'exists', 'path': os.path.relpath(path, ROOT)}
            continue
        query = f'[out:json][timeout:170];{AREA}({body_q});out body geom;'
        for m in MIRRORS:
            try:
                body, _ = http(m, urllib.parse.urlencode({'data': query}).encode(), accept='application/json')
                d = json.loads(body)
                if d.get('remark'):
                    raise RuntimeError('overpass remark: ' + d['remark'][:200])
                save(path, body, True)
                log['osm'][key] = {
                    'mirror': m, 'query': query, 'elements': len(d['elements']),
                    'osmBase': d.get('osm3s', {}).get('timestamp_osm_base'),
                    'areasBase': d.get('osm3s', {}).get('timestamp_areas_base'),
                    'bytes': len(body), 'path': os.path.relpath(path, ROOT),
                    'downloadedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
                }
                print('osm', key, len(d['elements']), d.get('osm3s', {}).get('timestamp_osm_base'))
                break
            except Exception as e:  # noqa: BLE001 — ayna değiştirip yeniden dene
                log['errors'].append({'osm': key, 'mirror': m, 'error': repr(e)[:300]})
                print('osm', key, m, 'FAIL', repr(e)[:150])
        time.sleep(5)


def fetch_kbb(force):
    os.makedirs(RAW_KBB, exist_ok=True)
    meta_dir = os.path.join(RAW_KBB, '_ckan')
    os.makedirs(meta_dir, exist_ok=True)
    for name in KBB_DATASETS:
        try:
            body, _ = http(CKAN + 'package_show?id=' + urllib.parse.quote(name), accept='application/json')
            pkg = json.loads(body)['result']
            save(os.path.join(meta_dir, f'{name}.package_show.json'), body, True)
        except Exception as e:  # noqa: BLE001
            log['errors'].append({'kbb': name, 'error': repr(e)[:300]})
            print('kbb', name, 'FAIL', repr(e)[:150])
            continue
        entry = {'title': pkg.get('title'), 'license_id': pkg.get('license_id'), 'license_title': pkg.get('license_title'),
                 'metadata_created': pkg.get('metadata_created'), 'metadata_modified': pkg.get('metadata_modified'),
                 'organization': (pkg.get('organization') or {}).get('title'), 'resources': []}
        for res in pkg.get('resources', []):
            url = res.get('url') or ''
            fname = urllib.parse.unquote(url.rsplit('/', 1)[-1]) or res['id']
            path = os.path.join(RAW_KBB, name, fname)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            r = {'id': res.get('id'), 'name': res.get('name'), 'format': res.get('format'), 'url': url,
                 'created': res.get('created'), 'last_modified': res.get('last_modified'),
                 'path': os.path.relpath(path, ROOT)}
            try:
                if os.path.exists(path) and not force:
                    r['skipped'] = 'exists'
                else:
                    body, headers = http(url, timeout=120)
                    save(path, body, True)
                    r['bytes'] = len(body)
                    r['contentType'] = headers.get('Content-Type')
                    r['downloadedAt'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
            except Exception as e:  # noqa: BLE001
                r['error'] = repr(e)[:300]
                log['errors'].append({'kbb': name, 'resource': url, 'error': repr(e)[:300]})
            entry['resources'].append(r)
            print('kbb', name, fname, r.get('bytes', r.get('skipped', r.get('error'))))
        log['kbb'][name] = entry
    search = {}
    for term in KBB_SEARCH_TERMS:
        try:
            body, _ = http(CKAN + 'package_search?rows=200&q=' + urllib.parse.quote(term), accept='application/json')
            res = json.loads(body)['result']
            search[term] = [{'name': p['name'], 'title': p['title'], 'license_id': p.get('license_id'),
                             'metadata_modified': p.get('metadata_modified'),
                             'formats': sorted({x.get('format') or '' for x in p.get('resources', [])})}
                            for p in res['results']]
        except Exception as e:  # noqa: BLE001
            log['errors'].append({'kbbSearch': term, 'error': repr(e)[:300]})
    with open(os.path.join(meta_dir, 'package_search-terms.json'), 'w', encoding='utf-8') as f:
        json.dump(search, f, ensure_ascii=False, indent=1)
    log['kbb']['_searchTerms'] = {t: len(v) for t, v in search.items()}


def main():
    only = next((a.split('=', 1)[1] for a in sys.argv[1:] if a.startswith('--only=')), None)
    force = '--force' in sys.argv
    if only in (None, 'osm'):
        fetch_osm(force)
    if only in (None, 'kbb'):
        fetch_kbb(force)
    log['finishedAt'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    prev = {}
    if os.path.exists(LOG):
        with open(LOG, encoding='utf-8') as f:
            prev = json.load(f)
    prev.setdefault('runs', []).append(log)
    with open(LOG, 'w', encoding='utf-8') as f:
        json.dump(prev, f, ensure_ascii=False, indent=1)
    print('errors:', len(log['errors']))


if __name__ == '__main__':
    main()
