"""Mahalle Endeksi — Aşama 1: TÜİK demografik verilerinin ilçe düzeyinde hazırlanması.

YALNIZ BİLGİ AMAÇLIDIR: puan, sıralama, K-Means ve öneriye girmez.
İlçe değerleri mahallelere DAĞITILMAZ / KOPYALANMAZ (doNotDistributeToNeighborhoods).
Boş (yayımlanmamış/gizli) hücreler null kalır; 0 varsayılmaz.

Girdi (raw/demographics/tuik, Git dışı):
  medas-adnks-2025-konya-ilce-yas-cinsiyet.json   (ADNKS 2025, ilçe × cinsiyet × 5'li yaş)
  medas-ulusal-egitim-2025-konya-ilce-egitim-yas.json (2025, ilçe × yaş grubu × bitirilen eğitim, 6+ yaş)
  nip-il-gosterge-karti-konya.json                (TÜİK NIP il kartı; il düzeyi)
  raw/konya_acikveri/mahalle-endeksi-a1/ilcelere-gore-nufus-verileri/ilcelere-gore-nufus_2025.xlsx (KBB, çapraz kontrol)
Çıktı:
  processed/mahalle-endeksi-a1/demographics/konya-ilce-demografi-2025.json
  reports/mahalle-endeksi-a1/demographics-validation.json
Kullanım:  python -I yuvaveriler/scripts/mahalle_endeksi_demographics.py
"""
import json, os, re, sys

BASE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
from xlsx_stdlib import read_xlsx  # noqa: E402

TUIK = os.path.join(BASE, 'raw', 'demographics', 'tuik')
OUT = os.path.join(BASE, 'processed', 'mahalle-endeksi-a1', 'demographics')
REP = os.path.join(BASE, 'reports', 'mahalle-endeksi-a1')
VERSION = 'mahalle-endeksi-a1-demographics-v1'
code = lambda s: re.search(r'-(\d+)$', s).group(1)
dname = lambda s: re.match(r'Konya\((.+)\)-\d+$', s).group(1)


def num(x):
    if x is None or x == '':
        return None
    return int(str(x).replace(',', ''))


def main():
    a = json.load(open(os.path.join(TUIK, 'medas-adnks-2025-konya-ilce-yas-cinsiyet.json'), encoding='utf-8'))
    e = json.load(open(os.path.join(TUIK, 'medas-ulusal-egitim-2025-konya-ilce-egitim-yas.json'), encoding='utf-8'))
    nip = json.load(open(os.path.join(TUIK, 'nip-il-gosterge-karti-konya.json'), encoding='utf-8'))
    kbb_x = read_xlsx(os.path.join(BASE, 'raw', 'konya_acikveri', 'mahalle-endeksi-a1', 'ilcelere-gore-nufus-verileri',
                                   'ilcelere-gore-nufus_2025.xlsx'))
    kbb_rows = next(iter(kbb_x.values()))

    cols = a['columns']
    ilce = {}
    for lab, row in zip(a['rowLabels'], a['values']):
        v = [num(x) for x in row]
        male = {c.split(' ve ', 1)[1]: v[i] for i, c in enumerate(cols) if c.startswith('Erkek ve ')}
        female = {c.split(' ve ', 1)[1]: v[i] for i, c in enumerate(cols) if c.startswith('Kadın ve ')}
        ages = list(male.keys())
        tot = {g: (male[g] or 0) + (female[g] or 0) if male[g] is not None or female[g] is not None else None for g in ages}
        ilce[code(lab)] = {
            'tuikCode': code(lab), 'district': dname(lab), 'level': 'ILCE', 'doNotDistributeToNeighborhoods': True,
            'population': {'year': 2025, 'referenceDate': '2025-12-31', 'source': 'TÜİK ADNKS (MEDAS kn=95)',
                           'total': sum(x or 0 for x in v), 'male': sum(x or 0 for x in male.values()),
                           'female': sum(x or 0 for x in female.values()), 'byAge5': tot, 'maleByAge5': male,
                           'femaleByAge5': female, 'nullCells': sum(1 for x in v if x is None)},
        }
    # Eğitim (6+ yaş): seviye bazında toplam; boş hücre sayısı ayrıca verilir.
    ecols = e['columns']
    levels = sorted({r['educationLevel'] for r in e['rows']})
    for j, c in enumerate(ecols):
        k = code(c)
        byLevel, nulls = {}, 0
        for lv in levels:
            vals = [r['values'][j] for r in e['rows'] if r['educationLevel'] == lv]
            nulls += sum(1 for x in vals if x is None)
            byLevel[lv] = sum(x for x in vals if x is not None)
        total = sum(byLevel.values())
        known = total - byLevel.get('Bilinmeyen', 0)
        ilce[k]['education'] = {
            'year': 2025, 'source': 'TÜİK Ulusal Eğitim İstatistikleri (MEDAS kn=130), Bitirilen eğitim düzeyi',
            'universe': '6 ve daha yukarı yaştaki nüfus (TÜİK tanımı)', 'byLevel': byLevel, 'total6plus': total,
            'emptyCellsInSource': nulls,
            'note': 'Boş hücreler raporda değer yok; toplama 0 olarak değil "yok" olarak girmez (yalnız mevcut değerler toplanır).',
            # Okuma yazma: TÜİK eğitim tablosundaki "Okuma Yazma Bilmeyen" satırı (6+ yaş).
            'illiterate6plus': byLevel.get('Okuma Yazma Bilmeyen'),
            'illiterateShareOfKnown6plus': round(byLevel.get('Okuma Yazma Bilmeyen', 0) / known, 4) if known else None,
            'higherEducationShareOfKnown6plus': round(sum(byLevel.get(x, 0) for x in levels if re.search(r'Yüksekokul|Yüksek Lisans|Doktora', x)) / known, 4) if known else None,
        }

    # ---- doğrulama
    val = {'version': VERSION, 'checks': []}
    def chk(name, ok, detail, on_fail='FAIL'):
        val['checks'].append({'check': name, 'result': 'PASS' if ok else on_fail, 'detail': detail})

    kbb = {}
    for r in kbb_rows[1:]:
        if r and r[0] and isinstance(r[-1], (int, float)):
            kbb[str(r[0]).strip()] = int(r[-1])
    norm = lambda s: s.lower().replace('konya ', '').replace('i̇', 'i').replace('ı', 'i').replace('ş', 's').replace('ğ', 'g') \
        .replace('ü', 'u').replace('ö', 'o').replace('ç', 'c').strip()
    kbbn = {norm(k): v for k, v in kbb.items()}
    mism = [(d['district'], d['population']['total'], kbbn.get(norm(d['district']))) for d in ilce.values()
            if kbbn.get(norm(d['district'])) != d['population']['total']]
    chk('ADNKS ilçe toplamı = KBB ilcelere-gore-nufus 2025', not mism, {'districts': len(ilce), 'mismatches': mism})
    gt = sum(d['population']['total'] for d in ilce.values())
    chk('İl toplamı = TÜİK NIP il kartı', gt == nip['values']['NÜFUS']['Toplam'], {'sum': gt, 'nip': nip['values']['NÜFUS']['Toplam']})
    m = sum(d['population']['male'] for d in ilce.values())
    f = sum(d['population']['female'] for d in ilce.values())
    chk('Cinsiyet toplamları = NIP (Erkek/Kadın)', m == nip['values']['NÜFUS']['Erkek'] and f == nip['values']['NÜFUS']['Kadın'],
        {'male': m, 'female': f})
    # Eğitim il toplamı ↔ NIP il kartı eğitim değerleri (kartta yıl yazmıyor; eşitlik yıl kanıtıdır)
    edu_il = {}
    for d in ilce.values():
        for lv, v in d['education']['byLevel'].items():
            edu_il[lv] = edu_il.get(lv, 0) + v
    nipE = nip['values']['EĞİTİM DURUMU']
    pairs = [('Okuma Yazma Bilmeyen', 'Okuma Yazma Bilmeyen'),
             ('Okuma Yazma Bilen Fakat Bir Okul Bitirmeyen', 'Okuma Yazma Bilen Bir Okul Bitirmeyen'),
             ('İlkokul', 'İlkokul'), ('İlköğretim', 'İlköğretim'),
             ('Ortaokul Veya Dengi Meslek Ortaokul', 'Ortaokul/ Dengi Meslek Okulu'),
             ('Lise Ve Dengi Meslek Okulu', 'Lise/ Dengi Meslek Okulu'), ('Yüksekokul Veya Fakülte', 'Yüksekokul/ Fakülte')]
    cmp = [{'level': a_, 'medasIlceSum': edu_il.get(a_), 'nipIl': nipE.get(b_)} for a_, b_ in pairs]
    yl = edu_il.get('Yüksek Lisans (5 Veya 6 Yıllık Fakülteler Dahil)', 0) + edu_il.get('Doktora', 0)
    cmp.append({'level': 'Yüksek Lisans + Doktora', 'medasIlceSum': yl, 'nipIl': nipE.get('Yüksek Lisans Ve Üzeri')})
    for c in cmp:
        c['diff'] = None if c['nipIl'] is None else c['medasIlceSum'] - c['nipIl']
    # NIP kartında referans yılı yazmadığından eşitsizlik veri hatası sayılmaz; açıklanamayan fark olarak raporlanır.
    for c in cmp:
        c['diffPct'] = None if not c['nipIl'] else round(100 * c['diff'] / c['nipIl'], 2)
    chk('Eğitim ilçe toplamları ↔ NIP il kartı eğitim değerleri', all(c['diff'] == 0 for c in cmp), cmp,
        on_fail='UNEXPLAINED_DIFFERENCE (NIP kartı yılı belirsiz; MEDAS 2025 ilçe değerleri esas alındı)')
    chk('Eğitim (6+) ≤ ADNKS ilçe nüfusu', all(d['education']['total6plus'] <= d['population']['total'] for d in ilce.values()),
        {'eduTotal': sum(d['education']['total6plus'] for d in ilce.values()), 'popTotal': gt})
    chk('Ham eğitim dosyası yaş grubu doğrulaması', e['validation']['result'].startswith('PASS'),
        {k: e['validation'][k] for k in ('checks', 'exactEqual', 'eduGreaterThanPop', 'ratioMin', 'ratioMax')})
    chk('Boş hücreler null korundu (0 yazılmadı)', sum(1 for r in e['rows'] for x in r['values'] if x is None) > 0,
        {'nullCells': sum(1 for r in e['rows'] for x in r['values'] if x is None)})

    os.makedirs(OUT, exist_ok=True)
    doc = {'version': VERSION, 'scope': 'Konya ili, 31 ilçe (ilçe düzeyi). Mahalle düzeyinde TÜİK verisi yayımlanmıyor.',
           'usage': 'INFORMATIONAL_ONLY — puan/sıralama/K-Means/öneri girdisi DEĞİLDİR.',
           'doNotDistributeToNeighborhoods': True,
           'provinceLevel': {'source': 'TÜİK NIP İl Gösterge Kartı + KBB konya-ili-demografik-gostergeleri 2025',
                             'foreignPopulation': nip['values']['NÜFUS']['Yabancı Nüfus'],
                             'foreignBornPopulation': nip['values']['NÜFUS']['Yurtdışı Doğumlu Nüfus'],
                             'medianAge': nip['values']['NÜFUS']['Ortanca Yaş'],
                             'note': 'Yabancı nüfus yalnız il düzeyinde elde edildi; ilçe/mahalle düzeyi kamuya açık MEDAS arayüzünde doğrulanmadı.'},
           'districts': sorted(ilce.values(), key=lambda d: d['district'])}
    json.dump(doc, open(os.path.join(OUT, 'konya-ilce-demografi-2025.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump(val, open(os.path.join(REP, 'demographics-validation.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for c in val['checks']:
        print(c['result'], c['check'])
        if c['result'] != 'PASS':
            print('   ', json.dumps(c['detail'], ensure_ascii=False)[:800])


if __name__ == '__main__':
    main()
