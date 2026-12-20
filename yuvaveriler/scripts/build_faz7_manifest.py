"""Build yuvaveriler/metadata/faz7-paket1-sources.json.

FAZ 7 / Paket 1 için indirilen ham dosyaların (raw/konya_acikveri,
raw/osm_overpass_konya) yolu, kaynak adresi, lisansı, boyutu, SHA-256'sı ve
dosyadan sayılan kayıt sayısı. Ham dosyalar Git dışındadır; bu manifest
Git'tedir. Çalıştırma:

    python -I yuvaveriler/scripts/build_faz7_manifest.py
"""
import csv
import hashlib
import io
import json
import os
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
KBB = 'Konya Büyükşehir Belediyesi Açık Veri Portalı (acikveri.konya.bel.tr, CKAN)'
KBB_LIC = 'CC-BY-4.0 (CKAN license_id cc-by-4)'
OSM = 'OpenStreetMap contributors, Overpass API (overpass-api.de), snapshot 2026-12-18T20:36Z'
OSM_LIC = 'ODbL-1.0'
DS = 'https://acikveri.konya.bel.tr/dataset/'

# path, dataset page, description, source, license, used in YUVA
FILES = [
    ('raw/konya_acikveri/mahalleler-2024.geojson', DS + 'konya-mahalleler', 'Konya mahalle sınırları 2024 (1.143 MultiPolygon)', KBB, KBB_LIC,
     'neighborhood_boundaries: eksik 55 pilot sınırı + 149 OSM sınırı için IoU denetimi'),
    ('raw/konya_acikveri/kirsal-ve-kirsal-olmayan-tum-mahalleler-2024.csv', DS + 'kirsal-ve-kirsal-olmayan-tum-mahalleler', 'İlçe–mahalle–mahalle türü listesi 2024', KBB, KBB_LIC,
     'eşleştirme doğrulaması, RURAL_NEIGHBORHOOD bayrağı'),
    ('raw/konya_acikveri/parklar.geojson', DS + 'parklar', 'Parklar (nokta, 2023-11)', KBB, KBB_LIC, 'neighborhood_pois: park / playground (pilot + 3 km)'),
    ('raw/konya_acikveri/acil-saglik-2024.geojson', DS + 'acil-saglik-hizmetleri', 'Acil sağlık hizmetleri istasyonları 2024 (ASHİ)', KBB, KBB_LIC,
     'neighborhood_pois: ambulance_station (pilot + 3 km)'),
    ('raw/konya_acikveri/hastaneler.geojson', DS + 'hastaneler', 'Hastaneler (2023-11)', KBB, KBB_LIC, 'yalnız kapsam denetimi (OSM ile karşılaştırma)'),
    ('raw/konya_acikveri/eczaneler.geojson', DS + 'eczaneler', 'Eczaneler (2022-06)', KBB, KBB_LIC, 'yalnız kapsam denetimi'),
    ('raw/konya_acikveri/okullar.geojson', DS + 'okullar', 'Okullar (poligon)', KBB, KBB_LIC, 'yalnız kapsam denetimi'),
    ('raw/konya_acikveri/itfaiyenoktalari.geojson', DS + 'itfaiyenoktalari', 'İtfaiye noktaları', KBB, KBB_LIC, 'yalnız kapsam denetimi'),
    ('raw/konya_acikveri/kutuphaneler.csv', DS + 'kutuphaneler', 'Kütüphaneler', KBB, KBB_LIC, 'yalnız kapsam denetimi'),
    ('raw/konya_acikveri/pazar_yerleri_konum.csv', DS + 'pazar-yeri-konumlari', 'Pazar yerleri konumları', KBB, KBB_LIC, 'yalnız kapsam denetimi'),
    ('raw/konya_acikveri/hatdurak.csv', DS + 'otobus-hat-durak-bilgisi', 'Hat–durak listesi (koordinatsız)', KBB, KBB_LIC, 'kullanılmadı: koordinat yok'),
    ('raw/konya_acikveri/hava-kalitesi-istasyon-konumlari.csv', DS + 'hava-kalitesi-istasyonlari-konum-bilgileri', 'Hava kalitesi istasyonları (10 nokta)', KBB, KBB_LIC,
     'kullanılmadı: mahalle çözünürlüğü yok (DATA_UNAVAILABLE)'),
    ('raw/konya_acikveri/gurultu_istasyonlari_2024.xlsx', DS + 'gurultu-olcum-istasyonlari-konum-bilgileri', 'Gürültü ölçüm istasyonları 2024', KBB, KBB_LIC,
     'kullanılmadı: mahalle çözünürlüğü yok (DATA_UNAVAILABLE)'),
    ('raw/konya_acikveri/kentsel-kirsal-nufus-2025.xlsx', DS + 'konya-ili-kentsel-ve-kirsal-nufus-bilgileri', 'Kentsel/kırsal nüfus 2025 (il düzeyi)', KBB, KBB_LIC, 'kullanılmadı: mahalle düzeyi değil'),
    ('raw/konya_acikveri/ilcelere-gore-nufus-2025.xlsx', DS + 'ilcelere-gore-nufus-verileri', 'İlçelere göre nüfus 2025', KBB, KBB_LIC, 'kullanılmadı: mahallelere dağıtılmaz'),
    ('raw/konya_acikveri/cinsiyete-gore-nufus.xlsx', DS + 'cinsiyete-gore-nufus-verileri', 'Cinsiyete göre nüfus (il düzeyi)', KBB, KBB_LIC, 'kullanılmadı: mahalle düzeyi değil'),
    ('raw/konya_acikveri/_ckan-package_search-20261218.json', 'https://acikveri.konya.bel.tr/api/3/action/package_search?rows=1000',
     'CKAN katalog dökümü (251 veri seti, lisans kanıtı)', KBB, 'meta veri', 'lisans ve tarih doğrulaması'),
    ('raw/osm_overpass_konya/poi-amenity.json', 'https://overpass-api.de/api/interpreter', 'Pilot kutusu amenity=* öğeleri', OSM, OSM_LIC,
     'neighborhood_pois: yeni kategoriler + mevcut kayıtların etiket zenginleştirmesi'),
    ('raw/osm_overpass_konya/poi-health-shop.json', 'https://overpass-api.de/api/interpreter', 'Pilot kutusu healthcare/shop öğeleri', OSM, OSM_LIC, 'neighborhood_pois'),
    ('raw/osm_overpass_konya/poi-leisure.json', 'https://overpass-api.de/api/interpreter', 'Pilot kutusu leisure=* öğeleri', OSM, OSM_LIC, 'neighborhood_pois'),
    ('raw/osm_overpass_konya/poi-transport.json', 'https://overpass-api.de/api/interpreter', 'Pilot kutusu durak/istasyon öğeleri', OSM, OSM_LIC, 'neighborhood_pois'),
    ('raw/osm_overpass_konya/pilot-green-geom.json', 'https://overpass-api.de/api/interpreter', 'Yeşil alan kapalı yol geometrileri', OSM, OSM_LIC,
     'neighborhood_pois.geometry (alan)'),
]


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def count(path):
    if path.endswith('.geojson'):
        with open(path, encoding='utf-8') as f:
            return len(json.load(f).get('features', [])), 'features'
    if path.endswith('.json'):
        with open(path, encoding='utf-8') as f:
            d = json.load(f)
        if 'elements' in d:
            return len(d['elements']), 'elements'
        if 'result' in d:
            return len(d['result'].get('results', [])), 'datasets'
        return None, None
    if path.endswith('.csv'):
        with open(path, encoding='utf-8-sig', newline='') as f:
            return max(sum(1 for _ in csv.reader(io.StringIO(f.read()))) - 1, 0), 'rows'
    return None, None


def main():
    out = []
    for rel, url, desc, src, lic, used in FILES:
        p = os.path.join(ROOT, rel)
        if not os.path.exists(p):
            out.append({'path': rel, 'missing': True})
            continue
        n, unit = count(p)
        out.append({'path': rel, 'url': url, 'dataset': desc, 'source': src, 'license': lic, 'usedBy': used,
                    'sizeBytes': os.path.getsize(p), 'sha256': sha256_file(p), 'records': n, 'recordUnit': unit})
    doc = {'generatedAt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
           'generatedBy': 'yuvaveriler/scripts/build_faz7_manifest.py',
           'note': 'Ham dosyalar Git dışıdır (yuvaveriler/.gitignore: /raw/). Erişilebilirlik yeniden yayın izni değildir; '
                   'lisans sütunu kaynağın kendi beyanıdır. CC BY 4.0 ve ODbL atıf gerektirir.',
           'files': out}
    target = os.path.join(ROOT, 'metadata', 'faz7-paket1-sources.json')
    with open(target, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(target, len(out), sum(1 for o in out if o.get('missing')), 'missing')


if __name__ == '__main__':
    main()
