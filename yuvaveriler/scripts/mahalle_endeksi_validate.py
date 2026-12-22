"""Mahalle Endeksi — Aşama 1 çıktı doğrulama testleri (salt okur, stdlib).

    python -I yuvaveriler/scripts/mahalle_endeksi_validate.py
Çıkış kodu: 0 = tüm testler PASS, 1 = en az bir FAIL.
Sonuç: reports/mahalle-endeksi-a1/validation.json
"""
import json, os, re, sys, hashlib

BASE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
P = lambda *a: os.path.join(BASE, *a)
ST = P('processed', 'mahalle-endeksi-a1', 'staged')
FI = P('processed', 'mahalle-endeksi-a1', 'final')
results = []


def test(name, cond, detail=None):
    results.append({'test': name, 'result': 'PASS' if cond else 'FAIL', 'detail': detail})


def load(p):
    return json.load(open(p, encoding='utf-8'))


def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 16), b''):
            h.update(b)
    return h.hexdigest()


def main():
    summ = load(P('reports', 'mahalle-endeksi-a1', 'stage-summary.json'))
    # 1) Ham dosyalar değişmedi (stage sırasında alınan SHA-256 ile)
    changed = [i['file'] for i in summ['inputs'] if sha(P(i['file'])) != i['sha256']]
    test('Ham girdiler değiştirilmedi (SHA-256)', not changed, {'files': len(summ['inputs']), 'changed': changed})
    # 2) Ham = aşamalı + dışlanan
    bad = {k: v for k, v in summ['outputs'].items() if 'staged' in v and v['raw'] != v['staged'] + v['excluded']}
    test('Ham kayıt = aşamalı + dışlanan (her veri seti)', not bad, bad or None)

    feats = {k: load(os.path.join(FI, f'{k}.geojson'))['features'] for k in ('fuel', 'charging', 'worship')}
    staged_n = {'fuel': summ['outputs']['osm-fuel']['staged'] + summ['outputs']['kbb-fuel']['staged'],
                'charging': summ['outputs']['osm-charging']['staged'],
                'worship': summ['outputs']['osm-worship']['staged'] + summ['outputs']['kbb-worship']['staged']}
    test('Her aşamalı kayıt nihai çıktıda tam bir kez', all(len(feats[k]) == staged_n[k] for k in feats) and
         all(len({(f['properties']['sourceKey'], f['properties']['sourceId']) for f in feats[k]}) == len(feats[k]) for k in feats),
         {k: [len(feats[k]), staged_n[k]] for k in feats})
    groups = {}
    for k, fs in feats.items():
        for f in fs:
            g = groups.setdefault(f['properties']['groupId'], [0, 0])
            g[0] += 1
            g[1] += f['properties']['isCanonical']
    test('Her grupta tam bir kanonik kayıt', all(c == 1 for _, c in groups.values()), {'groups': len(groups)})
    allf = [f for fs in feats.values() for f in fs]
    test('Tüm kayıtlar Konya il sınırı içinde (ADM1)', all(f['properties']['inKonya'] for f in allf),
         {'outside': sum(1 for f in allf if not f['properties']['inKonya'])})
    test('Koordinatlar geçerli ve kaynaktan (lon/lat dolu, Konya kutusu içinde)',
         all(31 <= f['properties']['lon'] <= 34.6 and 36.6 <= f['properties']['lat'] <= 39.4 for f in allf))
    test('Geometri her kayıtta mevcut (nokta veya alan)', all(f['geometry'] for f in allf),
         {'missing': sum(1 for f in allf if not f['geometry'])})
    # 3) Şarj: soket/nokta istasyon sayılmaz
    eda = load(P('reports', 'mahalle-endeksi-a1', 'eda.json'))
    st_can = sum(1 for f in feats['charging'] if f['properties']['isCanonical'] and f['properties']['category'] == 'charging_station')
    test('OSM charge_point istasyon sayısına girmez', eda['cleaning']['charging']['finalStations'] == st_can and
         all(f['properties']['category'] in ('charging_station', 'charge_point') for f in feats['charging']),
         {'stations': st_can, 'chargePoints': sum(1 for f in feats['charging'] if f['properties']['category'] == 'charge_point')})
    ep = load(os.path.join(FI, 'epdk-charging-stations-2025.json'))['stations']
    test('EPDK: istasyon kimlikleri tekil, koordinat üretilmedi', len({s['sourceId'] for s in ep}) == len(ep) and
         all(s['lon'] is None and s['lat'] is None for s in ep), {'stations': len(ep)})
    test('EPDK: soket sayısı istasyon sayısından ayrı tutuldu', summ['outputs']['epdk-charging-2025']['sockets'] ==
         sum(len(s['sockets']) for s in ep), {'sockets': sum(len(s['sockets']) for s in ep)})
    test('Engelli/mobilite şarj noktaları EV verisine girmedi',
         not any('engelli' in (f['properties']['sourceId'] or '') for f in feats['charging']))
    # 4) İbadet yeri: türbe/kullanım dışı/yalnız bina dışlandı; din alanı çıkarılmadı
    exc = load(os.path.join(ST, 'excluded.json'))['records']
    worship_ids = {(f['properties']['sourceKey'], f['properties']['sourceId']) for f in feats['worship']}
    test('Dışlanan kayıt nihai çıktıda yok', not any((e['sourceKey'], e['sourceId']) in worship_ids for e in exc))
    test('KBB kayıtlarında din alanı doldurulmadı (çıkarım yok)',
         all(f['properties']['attrs'].get('religion') is None for f in feats['worship'] if f['properties']['sourceKey'] == 'KONYA_KBB_ACIKVERI'))
    test('Adında yalnız türbe geçen kayıt yok', not any(
        f['properties']['name'] and re.search(r't[üu]rbe', f['properties']['name'], re.I) and
        not re.search(r'cam|mesci', f['properties']['name'], re.I) for f in feats['worship']))
    # 5) Belirsiz eşleşmeler zorla birleştirilmedi
    amb = load(os.path.join(FI, 'ambiguous-matches.json'))
    amb_ids = {a['a'] for a in amb['fuel'] + amb['worship']}
    byid = {f['properties']['sourceId']: f['properties'] for fs in feats.values() for f in fs}
    forced = [i for i in amb_ids if byid.get(i, {}).get('matchLevel') not in ('UNIQUE', None) and
              byid[i]['matchRule'] and 'KBB_' in byid[i]['matchRule'] and byid[i]['matchLevel'] == 'PROBABLE']
    test('AMBIGUOUS kayıtlar PROBABLE olarak birleştirilmedi', not forced, {'ambiguous': len(amb_ids), 'forced': forced[:5]})
    # 6) Pilot kapsam dosyası
    lines = open(os.path.join(FI, 'pilot-mahalle-coverage.csv'), encoding='utf-8-sig').read().strip().split('\n')
    test('Pilot kapsam tablosu 204 mahalle içerir', len(lines) - 1 == 204, {'rows': len(lines) - 1})
    test('Kapsam durumları "kayıt yok" ile "kaynak kapsamıyor" ayrımını içerir',
         all(re.search(r'(HAS_RECORD|NO_RECORD_IN_COVERING_SOURCES)$', l) for l in lines[1:]))
    # 7) Demografi
    dv = load(P('reports', 'mahalle-endeksi-a1', 'demographics-validation.json'))
    critical = [c for c in dv['checks'] if c['result'] == 'FAIL']
    test('Demografi kritik kontrolleri FAIL içermez', not critical, [c['check'] for c in critical] or None)
    dm = load(P('processed', 'mahalle-endeksi-a1', 'demographics', 'konya-ilce-demografi-2025.json'))
    test('Demografi yalnız ilçe düzeyinde; mahalleye dağıtılmadı',
         dm['doNotDistributeToNeighborhoods'] and all(d['level'] == 'ILCE' for d in dm['districts']) and len(dm['districts']) == 31)
    test('Nihai POI çıktılarında demografik alan yok', not any(
        k in f['properties'] for f in allf for k in ('population', 'education', 'age', 'demographics')))

    out = {'results': results, 'pass': sum(r['result'] == 'PASS' for r in results), 'fail': sum(r['result'] == 'FAIL' for r in results)}
    json.dump(out, open(P('reports', 'mahalle-endeksi-a1', 'validation.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for r in results:
        print(r['result'], r['test'], '' if r['result'] == 'PASS' else json.dumps(r['detail'], ensure_ascii=False)[:300])
    print(f"{out['pass']} PASS / {out['fail']} FAIL")
    sys.exit(1 if out['fail'] else 0)


if __name__ == '__main__':
    main()
