"""Mahalle Endeksi — Aşama 1: ham veriden aşamalı (staged) normalize kayıtlar.

Girdi (değiştirilmez, salt okunur):
  raw/osm_overpass_konya/mahalle-endeksi-a1/konya-{fuel,charging,worship}.json
  raw/konya_acikveri/mahalle-endeksi-a1/<veri seti>/<dosya>
Çıktı:
  processed/mahalle-endeksi-a1/staged/<kaynak>-<tür>.geojson   (koordinatlı kayıtlar)
  processed/mahalle-endeksi-a1/staged/epdk-charging-<yıl>.json (koordinatsız EPDK listesi)
  processed/mahalle-endeksi-a1/staged/excluded.json            (dışlananlar + gerekçe)
  reports/mahalle-endeksi-a1/stage-summary.json

Kurallar: eksik alan tahmin edilmez (null kalır); koordinat üretilmez;
soket/şarj noktası istasyon sayılmaz; türbe, kullanım dışı, yalnız bina etiketi
ve Kur'an kursu ibadet yeri sayılmaz; din/demografi çıkarımı yapılmaz.
Yalnız Python standart kütüphanesi. Kullanım:  python -I scripts/mahalle_endeksi_stage.py
"""
import json, os, re, sys, hashlib, datetime

BASE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
from xlsx_stdlib import read_xlsx  # noqa: E402

RAW_OSM = os.path.join(BASE, 'raw', 'osm_overpass_konya', 'mahalle-endeksi-a1')
RAW_KBB = os.path.join(BASE, 'raw', 'konya_acikveri', 'mahalle-endeksi-a1')
OUT = os.path.join(BASE, 'processed', 'mahalle-endeksi-a1', 'staged')
REP = os.path.join(BASE, 'reports', 'mahalle-endeksi-a1')
STAGE_VERSION = 'mahalle-endeksi-a1-stage-v1'

# Konya ili kaba sınır kutusu (yalnız geçersiz koordinat ön elemesi; asıl il
# testi PostGIS'te ADM1 poligonu ile yapılır).
KONYA_BBOX = (31.0, 36.6, 34.6, 39.4)  # minLon, minLat, maxLon, maxLat


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 16), b''):
            h.update(b)
    return h.hexdigest()


def clean(v):
    if v is None:
        return None
    if isinstance(v, str):
        v = re.sub(r'\s+', ' ', v).strip()
        return v or None
    return v


def coord_flags(lon, lat):
    f = []
    if lon is None or lat is None:
        return ['NO_COORDINATES']
    if not (-180 <= lon <= 180 and -90 <= lat <= 90) or (lon == 0 and lat == 0):
        return ['INVALID_COORDINATES']
    if not (KONYA_BBOX[0] <= lon <= KONYA_BBOX[2] and KONYA_BBOX[1] <= lat <= KONYA_BBOX[3]):
        f.append('OUTSIDE_KONYA_BBOX')
    return f


def ring_centroid(ring):
    """Düzlemsel alan ağırlık merkezi (lon/lat; küçük nesnelerde yeterli)."""
    a = cx = cy = 0.0
    n = len(ring)
    for i in range(n - 1):
        x0, y0 = ring[i][0], ring[i][1]
        x1, y1 = ring[i + 1][0], ring[i + 1][1]
        c = x0 * y1 - x1 * y0
        a += c
        cx += (x0 + x1) * c
        cy += (y0 + y1) * c
    if abs(a) < 1e-15:
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return sum(xs) / len(xs), sum(ys) / len(ys)
    return cx / (3 * a), cy / (3 * a)


# ---------------------------------------------------------------- OSM
def osm_load(name):
    p = os.path.join(RAW_OSM, f'konya-{name}.json')
    d = json.load(open(p, encoding='utf-8'))
    return p, d.get('osm3s', {}).get('timestamp_osm_base'), d['elements']


def osm_geom(e):
    """GeoJSON geometri + temsil noktası. Koordinat yalnız kaynaktan."""
    t = e['type']
    if t == 'node':
        return {'type': 'Point', 'coordinates': [e['lon'], e['lat']]}, e['lon'], e['lat'], 'node'
    if t == 'way' and e.get('geometry'):
        pts = [[g['lon'], g['lat']] for g in e['geometry'] if g]
        if len(pts) >= 4 and pts[0] == pts[-1]:
            lon, lat = ring_centroid(pts)
            return {'type': 'Polygon', 'coordinates': [pts]}, lon, lat, 'area'
        return {'type': 'LineString', 'coordinates': pts}, pts[len(pts) // 2][0], pts[len(pts) // 2][1], 'line'
    if t == 'relation':
        outers = []
        for m in e.get('members', []):
            if m.get('type') == 'way' and m.get('role') in ('outer', '') and m.get('geometry'):
                pts = [[g['lon'], g['lat']] for g in m['geometry'] if g]
                if len(pts) >= 4 and pts[0] == pts[-1]:
                    outers.append([pts])
        if outers:
            # temsil noktası: en büyük dış halkanın ağırlık merkezi
            big = max(outers, key=lambda r: len(r[0]))
            lon, lat = ring_centroid(big[0])
            return {'type': 'MultiPolygon', 'coordinates': outers}, lon, lat, 'area'
        b = e.get('bounds')
        if b:
            return None, (b['minlon'] + b['maxlon']) / 2, (b['minlat'] + b['maxlat']) / 2, 'relation_bounds'
    return None, None, None, 'none'


def osm_address(tags):
    keys = ['addr:street', 'addr:housenumber', 'addr:neighbourhood', 'addr:suburb',
            'addr:district', 'addr:city', 'addr:postcode', 'addr:full']
    a = {k.split(':', 1)[1]: tags[k] for k in keys if tags.get(k)}
    return a or None


def osm_access(tags):
    a = (tags.get('access') or '').lower()
    if a in ('private', 'no'):
        return 'private'
    if a in ('customers', 'permit', 'destination', 'delivery'):
        return 'restricted'
    if a in ('yes', 'public', 'permissive'):
        return 'public'
    return 'unknown'  # etiket yok → bilinmiyor (halka açık VARSAYILMAZ)


def osm_base(e, osm_ts, category):
    tags = e.get('tags', {})
    geom, lon, lat, gclass = osm_geom(e)
    flags = coord_flags(lon, lat)
    if gclass == 'relation_bounds':
        flags.append('GEOMETRY_FROM_BOUNDS')
    if geom is None and gclass != 'relation_bounds':
        flags.append('NO_GEOMETRY')
    return {
        'sourceKey': 'OSM_OVERPASS_KONYA_A1', 'sourceId': f"{e['type']}/{e['id']}",
        'category': category, 'name': clean(tags.get('name')),
        'brand': clean(tags.get('brand')), 'operator': clean(tags.get('operator')),
        'lon': lon, 'lat': lat, 'geomClass': gclass, 'access': osm_access(tags),
        'address': osm_address(tags), 'openingHours': clean(tags.get('opening_hours')),
        'sourceDate': osm_ts, 'qualityFlags': flags, 'attrs': {'osmTags': tags},
    }, geom


def stage_osm_fuel():
    p, ts, els = osm_load('fuel')
    recs, exc = [], []
    for e in els:
        tags = e.get('tags', {})
        r, g = osm_base(e, ts, 'fuel')
        r['attrs']['fuelTypes'] = sorted(k.split(':', 1)[1] for k, v in tags.items()
                                         if k.startswith('fuel:') and v == 'yes') or None
        if tags.get('amenity') != 'fuel':
            exc.append((r, 'NOT_AMENITY_FUEL'))
            continue
        if any(f in r['qualityFlags'] for f in ('INVALID_COORDINATES', 'NO_COORDINATES')):
            exc.append((r, 'INVALID_COORDINATES'))
            continue
        recs.append((r, g))
    return p, ts, len(els), recs, exc


SOCKET_RE = re.compile(r'^socket:([^:]+)$')


def as_int(v):
    try:
        return int(str(v).strip())
    except (TypeError, ValueError):
        return None


def stage_osm_charging():
    p, ts, els = osm_load('charging')
    recs, exc = [], []
    for e in els:
        tags = e.get('tags', {})
        if tags.get('amenity') == 'charging_station':
            cat = 'charging_station'
        elif tags.get('man_made') == 'charge_point':
            cat = 'charge_point'  # tek soket/nokta — istasyon SAYILMAZ
        else:
            cat = None
        r, g = osm_base(e, ts, cat or 'unknown')
        sockets = {}
        bad = []
        for k, v in tags.items():
            m = SOCKET_RE.match(k)
            if m:
                n = as_int(v)
                if n is None:
                    bad.append(k)  # 'yes' gibi sayısal olmayan değer: sayı tahmin edilmez
                sockets[m.group(1)] = n
        r['attrs'].update({
            'capacity': as_int(tags.get('capacity')), 'sockets': sockets or None,
            'socketCountKnown': (sum(sockets.values()) if sockets and not bad else None),
            'motorcar': tags.get('motorcar'), 'fee': tags.get('fee'),
        })
        if bad:
            r['qualityFlags'].append('SOCKET_COUNT_NON_NUMERIC')
        if cat is None:
            exc.append((r, 'NOT_CHARGING_TAG'))
            continue
        if any(f in r['qualityFlags'] for f in ('INVALID_COORDINATES', 'NO_COORDINATES')):
            exc.append((r, 'INVALID_COORDINATES'))
            continue
        if tags.get('motorcar') == 'no' and tags.get('bicycle') == 'yes':
            exc.append((r, 'NOT_CAR_CHARGER'))
            continue
        recs.append((r, g))
    return p, ts, len(els), recs, exc


WORSHIP_BUILDINGS = {'mosque', 'church', 'chapel', 'cathedral', 'synagogue', 'temple', 'shrine', 'religious'}
TOMB_NAME = re.compile(r't[üu]rbe', re.I)
NON_WORSHIP_NAME = re.compile(r"(kur'?an kursu|kuran kursu|\bkursu\b|m[üu]ze|museum)", re.I)
# Adında cami/mescit geçen kayıt etkin ibadet yeridir ("Türbe Camii",
# "X Camii ve Türbesi", "Y Cami ve Kuran Kursu"): dışlanmaz, bayraklanır.
MOSQUE_WORD = re.compile(r'(cam[iı]|camii|camisi|mescid|mescit)', re.I)


def name_reason(nm):
    if MOSQUE_WORD.search(nm):
        flags = []
        if TOMB_NAME.search(nm):
            flags.append('NAME_MENTIONS_TOMB')
        if NON_WORSHIP_NAME.search(nm):
            flags.append('NAME_MENTIONS_COURSE_OR_MUSEUM')
        return None, flags
    if TOMB_NAME.search(nm):
        return 'TOMB_OR_SHRINE', []
    if NON_WORSHIP_NAME.search(nm):
        return 'REPURPOSED_OR_NOT_WORSHIP', []
    return None, []


def stage_osm_worship():
    p, ts, els = osm_load('worship')
    recs, exc = [], []
    for e in els:
        tags = e.get('tags', {})
        r, g = osm_base(e, ts, 'place_of_worship')
        r['attrs'].update({
            'religion': tags.get('religion'), 'denomination': tags.get('denomination'),
            'placeOfWorshipType': tags.get('place_of_worship'), 'building': tags.get('building'),
            'historic': tags.get('historic'),
        })
        name = r['name'] or ''
        reason = None
        if any(tags.get(f'{p_}:amenity') == 'place_of_worship' for p_ in ('disused', 'was', 'abandoned')) \
                or tags.get('disused') == 'yes' or tags.get('abandoned') == 'yes':
            reason = 'DISUSED_OR_FORMER'
        elif tags.get('historic') == 'tomb' or 'tomb' in tags \
                or tags.get('place_of_worship') in ('tomb', 'mausoleum', 'shrine'):
            reason = 'TOMB_OR_SHRINE'
        elif tags.get('amenity') in ('grave_yard',) or tags.get('landuse') == 'cemetery':
            reason = 'CEMETERY'
        elif tags.get('tourism') == 'museum':
            reason = 'REPURPOSED_OR_NOT_WORSHIP'
        elif tags.get('amenity') != 'place_of_worship':
            reason = 'BUILDING_TAG_ONLY' if tags.get('building') in WORSHIP_BUILDINGS else 'NOT_PLACE_OF_WORSHIP'
        elif any(f in r['qualityFlags'] for f in ('INVALID_COORDINATES', 'NO_COORDINATES')):
            reason = 'INVALID_COORDINATES'
        if not reason:
            reason, nf = name_reason(name)
            r['qualityFlags'] += nf
        if reason:
            exc.append((r, reason))
            continue
        if tags.get('historic'):
            r['qualityFlags'].append('HISTORIC_TAGGED')  # tarihi ama etkin ibadet yeri olabilir
        if not tags.get('religion'):
            r['qualityFlags'].append('RELIGION_UNKNOWN')
        recs.append((r, g))
    return p, ts, len(els), recs, exc


# ---------------------------------------------------------------- KBB
def kbb_path(*a):
    return os.path.join(RAW_KBB, *a)


def ckan_meta(name):
    p = kbb_path('_ckan', f'{name}.package_show.json')
    if not os.path.exists(p):
        return {}
    d = json.load(open(p, encoding='utf-8'))
    d = d.get('result', d)
    return {'license': d.get('license_title') or d.get('license_id'),
            'organization': (d.get('organization') or {}).get('title'),
            'metadataCreated': d.get('metadata_created'), 'metadataModified': d.get('metadata_modified'),
            'resources': [{'name': r.get('name'), 'url': r.get('url'), 'lastModified': r.get('last_modified'),
                           'created': r.get('created')} for r in d.get('resources', [])]}


def stage_kbb_fuel():
    p = kbb_path('benzin-istasyonlari-konumlari', 'benzin-istasyonlari.geojson')
    d = json.load(open(p, encoding='utf-8'))
    recs, exc = [], []
    for f in d['features']:
        pr = f['properties']
        g = f.get('geometry')
        lon, lat = (g['coordinates'][0], g['coordinates'][1]) if g and g['type'] == 'Point' else (None, None)
        r = {'sourceKey': 'KONYA_KBB_ACIKVERI', 'sourceId': f"benzin-istasyonlari:{pr.get('POI_ID')}",
             'category': 'fuel', 'name': clean(pr.get('POI_ADI')), 'brand': None, 'operator': None,
             'lon': lon, 'lat': lat, 'geomClass': 'node', 'access': 'unknown', 'address': None,
             'openingHours': None, 'sourceDate': '2023-11-02', 'qualityFlags': coord_flags(lon, lat) + ['GENERIC_NAME_ONLY'],
             'attrs': {'kbb': pr, 'districtLabel': clean(pr.get('ILCEADI'))}}
        if any(x in r['qualityFlags'] for x in ('INVALID_COORDINATES', 'NO_COORDINATES')):
            exc.append((r, 'INVALID_COORDINATES'))
            continue
        recs.append((r, g))
    return p, len(d['features']), recs, exc


def stage_kbb_worship():
    p = kbb_path('camiler', '11_202103_cami.geojson')
    d = json.load(open(p, encoding='utf-8'))
    recs, exc = [], []
    for i, f in enumerate(d['features']):
        name = clean(f['properties'].get('NITELIK_AD'))
        g = f.get('geometry')
        lon = lat = None
        if g and g['type'] == 'Polygon':
            ring = [c[:2] for c in g['coordinates'][0]]
            g = {'type': 'Polygon', 'coordinates': [[c[:2] for c in rr] for rr in g['coordinates']]}
            lon, lat = ring_centroid(ring)
        r = {'sourceKey': 'KONYA_KBB_ACIKVERI', 'sourceId': f'camiler:11_202103_cami:{i}',
             'category': 'place_of_worship', 'name': name, 'brand': None, 'operator': None,
             'lon': lon, 'lat': lat, 'geomClass': 'area', 'access': 'unknown', 'address': None,
             'openingHours': None, 'sourceDate': '2021-03 (dosya adı); kaynak kaydı 2026-08-21 güncellenmiş',
             'qualityFlags': coord_flags(lon, lat), 'attrs': {'kbb': f['properties'], 'religion': None}}
        # KBB veri seti yalnız cami/mescit içerir; din alanı yok → null bırakılır.
        why, nf = name_reason(name or '')
        r['qualityFlags'] += nf
        if why:
            exc.append((r, why))
            continue
        if any(x in r['qualityFlags'] for x in ('INVALID_COORDINATES', 'NO_COORDINATES')):
            exc.append((r, 'INVALID_COORDINATES'))
            continue
        recs.append((r, g))
    return p, len(d['features']), recs, exc


def stage_kbb_worship_csv():
    """Aynı veri setinin nokta (CSV) kaynağı: yalnız çapraz kontrol için."""
    p = kbb_path('camiler', 'camiler.csv')
    rows = []
    with open(p, encoding='utf-8-sig') as f:
        head = f.readline()
        for line in f:
            parts = line.rstrip('\r\n').split(';')
            if len(parts) < 3:
                continue
            try:
                lat, lon = float(parts[1].replace(',', '.')), float(parts[2].replace(',', '.'))
            except ValueError:
                lat = lon = None
            rows.append({'name': clean(parts[0]), 'lon': lon, 'lat': lat})
    return p, head.strip(), rows


ADDR_MAH = re.compile(r'([A-Za-zÇĞİÖŞÜçğıöşü0-9\.\' -]+?)\s+(?:Mahallesi|Mah\.|MAHALLESİ|Mh\.)', re.I)
ADDR_ILCE = re.compile(r'([A-Za-zÇĞİÖŞÜçğıöşü]+)\s*/\s*KONYA\s*$', re.I)


def stage_epdk(fname, year):
    p = kbb_path('elektrikli-arac-sarj-istasyonlari', fname)
    wb = read_xlsx(p)
    rows = next(iter(wb.values()))
    head = rows[0]
    idx = {str(h).strip(): i for i, h in enumerate(head) if h}
    def col(r, *names):
        for n in names:
            if n in idx and idx[n] < len(r):
                return clean(r[idx[n]])
        return None
    stations, cur = [], None
    for r in rows[1:]:
        if r and r[0] not in (None, ''):
            addr = col(r, 'Adres')
            m = ADDR_MAH.search(addr or '')
            mi = ADDR_ILCE.search(addr or '')
            cur = {'sourceKey': 'EPDK_VIA_KONYA_KBB', 'sourceId': col(r, 'İstasyon No'),
                   'category': 'charging_station', 'name': col(r, 'İstasyon Adı'),
                   'serviceType': col(r, 'Hizmet Şekli'), 'brand': col(r, 'Marka'),
                   'networkOperator': col(r, 'Şarj Ağı İşletmecisi'),
                   'stationOperator': col(r, 'Şarj İstasyonu İşletmecisi'),
                   'green': col(r, 'Yeşil Şarj İstasyonu mu'), 'address': addr,
                   'addressMahalle': clean(m.group(1)) if m else None,
                   'addressDistrict': clean(mi.group(1)) if mi else None,
                   'lon': None, 'lat': None, 'sockets': [], 'sourceYear': year,
                   'qualityFlags': ['NO_COORDINATES']}
            if not m:
                cur['qualityFlags'].append('ADDRESS_MAHALLE_NOT_PARSED')
            if not mi:
                cur['qualityFlags'].append('ADDRESS_DISTRICT_NOT_PARSED')
            st = (cur['serviceType'] or '').upper()
            cur['access'] = 'public' if st == 'HALKA_ACIK' else ('private' if st else 'unknown')
            stations.append(cur)
        elif cur is not None:
            j = idx.get('Soket Bilgileri')
            sk = r[j:j + 4] if j is not None else []
            if sk and sk[0] and str(sk[0]).startswith('SKT'):
                cur['sockets'].append({'id': clean(sk[0]), 'current': clean(sk[1]) if len(sk) > 1 else None,
                                       'type': clean(sk[2]) if len(sk) > 2 else None,
                                       'kW': sk[3] if len(sk) > 3 else None})
    return p, len(rows) - 1, stations


def stage_mobility():
    p = kbb_path('selcuklu-belediyesi-engelli-arac-sarj-istasyonlari', 'engelli-arac-sarj-sitasyonlari.csv')
    n = sum(1 for _ in open(p, encoding='utf-8-sig')) - 1
    return p, n


# ---------------------------------------------------------------- yazma
def fc(recs):
    feats = []
    for r, g in recs:
        props = dict(r)
        feats.append({'type': 'Feature', 'geometry': g, 'properties': props})
    return {'type': 'FeatureCollection', 'stageVersion': STAGE_VERSION, 'features': feats}


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(REP, exist_ok=True)
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
    summary = {'stageVersion': STAGE_VERSION, 'generatedAt': now, 'inputs': [], 'outputs': {}, 'excludedByReason': {}}
    excluded = []

    def put(name, recs, exc, src_path, raw_n, extra=None):
        out = os.path.join(OUT, name + '.geojson')
        json.dump(fc(recs), open(out, 'w', encoding='utf-8'), ensure_ascii=False)
        reasons = {}
        for r, why in exc:
            reasons[why] = reasons.get(why, 0) + 1
            excluded.append({'dataset': name, 'reason': why, 'sourceKey': r['sourceKey'], 'sourceId': r['sourceId'],
                             'name': r['name'], 'lon': r['lon'], 'lat': r['lat']})
        summary['inputs'].append({'file': os.path.relpath(src_path, BASE).replace('\\', '/'), 'sha256': sha256(src_path),
                                  'bytes': os.path.getsize(src_path)})
        summary['outputs'][name] = {'raw': raw_n, 'staged': len(recs), 'excluded': len(exc), 'excludedByReason': reasons,
                                    **(extra or {})}

    p, ts, n, recs, exc = stage_osm_fuel()
    put('osm-fuel', recs, exc, p, n, {'osmBase': ts})
    p, ts, n, recs, exc = stage_osm_charging()
    put('osm-charging', recs, exc, p, n, {'osmBase': ts,
        'stations': sum(1 for r, _ in recs if r['category'] == 'charging_station'),
        'chargePoints': sum(1 for r, _ in recs if r['category'] == 'charge_point')})
    p, ts, n, recs, exc = stage_osm_worship()
    put('osm-worship', recs, exc, p, n, {'osmBase': ts})
    p, n, recs, exc = stage_kbb_fuel()
    put('kbb-fuel', recs, exc, p, n, {'ckan': ckan_meta('benzin-istasyonlari-konumlari')})
    p, n, recs, exc = stage_kbb_worship()
    put('kbb-worship', recs, exc, p, n, {'ckan': ckan_meta('camiler')})

    p, head, rows = stage_kbb_worship_csv()
    json.dump({'stageVersion': STAGE_VERSION, 'header': head, 'rows': rows},
              open(os.path.join(OUT, 'kbb-worship-csv-points.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    summary['inputs'].append({'file': os.path.relpath(p, BASE).replace('\\', '/'), 'sha256': sha256(p), 'bytes': os.path.getsize(p)})
    summary['outputs']['kbb-worship-csv-points'] = {'raw': len(rows), 'note': 'yalnız çapraz kontrol; nihai kayda eklenmez'}

    for fname, year in (('sarj_istasyonlari_2025.xlsx', 2025), ('sarj_istasyonlari.xlsx', 2024)):
        p, nrows, st = stage_epdk(fname, year)
        json.dump({'stageVersion': STAGE_VERSION, 'sourceYear': year, 'stations': st},
                  open(os.path.join(OUT, f'epdk-charging-{year}.json'), 'w', encoding='utf-8'), ensure_ascii=False)
        ids = [s['sourceId'] for s in st]
        summary['inputs'].append({'file': os.path.relpath(p, BASE).replace('\\', '/'), 'sha256': sha256(p), 'bytes': os.path.getsize(p)})
        summary['outputs'][f'epdk-charging-{year}'] = {
            'rawRows': nrows, 'stations': len(st), 'sockets': sum(len(s['sockets']) for s in st),
            'duplicateStationIds': len(ids) - len(set(ids)),
            'byServiceType': {k: sum(1 for s in st if s['serviceType'] == k) for k in sorted({s['serviceType'] or '' for s in st})},
            'byDistrict': {k: sum(1 for s in st if s['addressDistrict'] == k) for k in sorted({s['addressDistrict'] or '' for s in st})},
            'mahalleNotParsed': sum(1 for s in st if 'ADDRESS_MAHALLE_NOT_PARSED' in s['qualityFlags']),
            'withCoordinates': 0}
    p, n = stage_mobility()
    summary['inputs'].append({'file': os.path.relpath(p, BASE).replace('\\', '/'), 'sha256': sha256(p), 'bytes': os.path.getsize(p)})
    summary['outputs']['selcuklu-engelli-arac-sarj'] = {'raw': n, 'staged': 0, 'excluded': n,
        'excludedByReason': {'MOBILITY_DEVICE_CHARGER_NOT_EV': n}}

    for e in excluded:
        summary['excludedByReason'][e['reason']] = summary['excludedByReason'].get(e['reason'], 0) + 1
    json.dump({'stageVersion': STAGE_VERSION, 'records': excluded},
              open(os.path.join(OUT, 'excluded.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    json.dump(summary, open(os.path.join(REP, 'stage-summary.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for k, v in summary['outputs'].items():
        print(k, {x: y for x, y in v.items() if x not in ('ckan', 'byDistrict')})


if __name__ == '__main__':
    main()
