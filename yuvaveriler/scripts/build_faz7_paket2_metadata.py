"""FAZ 7 / Paket 2 için Git'te tutulan üst veriyi üretir:

  metadata/faz7-paket2-sources.json     ham dosyalar (URL, lisans, boyut, SHA-256)
  metadata/faz7-paket2-algorithm.json   algoritma ve K-Means parametreleri, çıktı özetleri
  metadata/faz7-paket2-data-dictionary.csv  özellik matrisi sözlüğü

    python -I yuvaveriler/scripts/build_faz7_paket2_metadata.py
"""
import csv
import hashlib
import json
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DS = 'https://acikveri.konya.bel.tr/dataset/'
KBB = ('Konya Büyükşehir Belediyesi Açık Veri Portalı', 'CC-BY-4.0')
K = 'raw/konya_acikveri/'
FILES = [
    (K + 'gtfs_11_2026.zip', DS + 'toplu-tasima-gtfs-verileri', KBB, 'durak ve hafta içi 07–19 sefer sayısı'),
    (K + 'aile-sagligi-merkezleri-2024.geojson', DS + 'aile-sagligi-merkezleri', KBB, 'aile sağlığı merkezi'),
    (K + 'okullar.geojson', DS + 'okullar', KBB, 'ilkokul / ortaokul / lise'),
    (K + 'pazar_yerleri_konum.csv', DS + 'pazar-yeri-konumlari', KBB, 'semt pazarı'),
    (K + 'atm_konumlari.csv', DS + 'atm-konumlari', KBB, 'banka/ATM (boşluk doldurma)'),
    (K + 'konyakart-dolumnoktalari.html', 'https://konyakart.konya.bel.tr/sayfa/elkart-dolum-noktalari', KBB, 'market (KonyaKart bayisi); portal veri seti: konyakart-dolum-noktalari'),
    (K + 'bankalar.geojson', DS + 'bankalar', KBB, 'yalnız kapsam denetimi'),
    (K + 'salk-tesisleri.csv', DS + 'saglik-tesisleri', KBB, 'yalnız kapsam denetimi'),
    (K + 'avm_2024.geojson', DS + 'alisveris-merkezleri', KBB, 'yalnız kapsam denetimi'),
    ('raw/osm_overpass_konya/landuse-residential.json', 'https://overpass-api.de/api/interpreter', ('OpenStreetMap contributors', 'ODbL-1.0'), 'yerleşim alanı (örnekleme)'),
]


def load(rel):
    with open(os.path.join(ROOT, rel), encoding='utf-8') as f:
        return json.load(f)


def sha(rel):
    with open(os.path.join(ROOT, rel), 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def dump(rel, obj):
    with open(os.path.join(ROOT, rel), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print(rel)


dump('metadata/faz7-paket2-sources.json', {
    'note': 'Ham dosyalar Git dışıdır. CC BY 4.0 ve ODbL atıf gerektirir.',
    'files': [{'path': p, 'url': u, 'source': s[0], 'license': s[1], 'usedBy': use,
               'sizeBytes': os.path.getsize(os.path.join(ROOT, p)), 'sha256': sha(p)} for p, u, s, use in FILES]})

a = load('reports/faz7-paket2/analysis-summary.json')
m = load('processed/neighborhood/kmeans-model.json')
P = 'processed/neighborhood/'
dump('metadata/faz7-paket2-algorithm.json', {
    'algorithmVersion': a['algorithmVersion'], 'dataVersion': a['dataVersion'], 'primaryGrid': a['primaryGrid'],
    'rules': a['rules'], 'services': a['thresholds'], 'weights': a['weights'], 'classes': a['classes'], 'inputs': a['inputs'],
    'kmeans': {k: m[k] for k in ('version', 'algorithm', 'seed', 'k', 'featureOrder', 'scaler', 'input', 'metrics', 'pca', 'note')} |
              {'clusters': [{k: v for k, v in c.items() if k != 'members'} for c in m['clusters']]},
    'outputsSha256': {f: sha(P + f) for f in ('feature-matrix.csv', 'neighborhood-scores.csv', 'kmeans-input.csv')}})

DESC = {
    'neighborhoodId': ('metin', 'Katalog mahalle kimliği'), 'district': ('metin', 'İlçe'), 'name': ('metin', 'Mahalle'),
    'rural': ('mantıksal', 'Belediye listesinde kırsal mahalle'), 'areaKm2': ('km²', 'İdari poligon alanı (jeodezik)'),
    'settlementKm2': ('km²', 'OSM yerleşim poligonlarının mahalle içindeki alanı'), 'coreUrban': ('mantıksal', 'Yerleşimin en az %50’si ana kentsel yığılmada'),
    'coreShare': ('0–1', 'Örnek noktaların ana yığılmadaki payı'), 'settlementRepresentation': ('0–1', 'Mahalledeki hizmetlerin yerleşim poligonuna ≤100 m olan payı'),
    'samplingBasis': ('kod', 'SETTLEMENT veya AREA_FALLBACK'), 'samplePoints': ('adet', 'Örnek nokta sayısı'), 'sampleStepM': ('m', 'Kullanılan ızgara adımı')}
SUF = {'poiCount': ('adet', 'Mahalle poligonundaki hizmet sayısı'), 'serviceTypes': ('adet', 'Bulunan farklı hizmet türü'),
       'densityPerKm2': ('adet/km²', 'Hizmet yoğunluğu'), 'count': ('adet', 'Mahalle poligonundaki tesis sayısı'),
       'meanM': ('m', 'Noktalardan en yakın tesise ortalama kuş uçuşu mesafe'), 'medianM': ('m', 'Noktalardan en yakın tesise ortanca kuş uçuşu mesafe'),
       'withinPct': ('%', 'En yakın tesisi eşik içinde olan nokta payı (ham hizmet puanı)'), 'farPct': ('%', 'En yakın tesisi eşiğin iki katından uzakta olan nokta payı'),
       'neighborServedPct': ('%', 'Eşik içindeki noktalardan, en yakın tesisi mahalle sınırı dışında olanların payı; kapsanan nokta yoksa boş')}
with open(os.path.join(ROOT, P + 'feature-matrix.csv'), encoding='utf-8') as f:
    cols = next(csv.reader(f))
with open(os.path.join(ROOT, 'metadata/faz7-paket2-data-dictionary.csv'), 'w', encoding='utf-8', newline='') as f:
    w = csv.writer(f, lineterminator='\n')
    w.writerow(['sutun', 'grup', 'birim', 'aciklama'])
    for c in cols:
        if c in DESC:
            w.writerow([c, 'mahalle', *DESC[c]])
        else:
            g, s = c.rsplit('_', 1)
            w.writerow([c, g, *SUF[s]])
print('metadata/faz7-paket2-data-dictionary.csv', len(cols))
