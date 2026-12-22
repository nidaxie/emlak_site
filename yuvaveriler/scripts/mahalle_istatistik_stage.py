"""KBB "Konya İlçe/Mahalle Bazlı Yapı Sayısı" 2024 (xlsx) → düz CSV (değer değiştirilmez).

Kaynak: acikveri.konya.bel.tr/dataset/konya-ilce-mahalle-bazli-yapi-sayisi (CC BY 4.0).
NUFUS sütununun kaynağı/tarihi veri setinde belirtilmemiş → TÜİK değeri olarak SUNULMAZ;
yalnız yerleşim/işyeri varlığı göstergesi (kısmi veri incelemesi) için kullanılır.
    python -I -X utf8 yuvaveriler/scripts/mahalle_istatistik_stage.py
"""
import csv, os, sys

BASE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
from xlsx_stdlib import read_xlsx  # noqa: E402

SRC = os.path.join(BASE, 'raw', 'konya_acikveri', 'mahalle-endeksi-a1', 'konya-ilce-mahalle-bazli-yapi-sayisi', '2024_ilce_mahalle_istatistik.xlsx')
OUT = os.path.join(BASE, 'processed', 'mahalle-endeksi-a1', 'boundaries', 'kbb-mahalle-istatistik-2024.csv')


def main():
    rows = next(iter(read_xlsx(SRC).values()))
    head = [h for h in rows[0]]
    keep = [i for i, h in enumerate(head) if h]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    n = 0
    with open(OUT, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow([head[i] for i in keep])
        for r in rows[1:]:
            if not r or not r[0]:
                continue
            w.writerow(['' if i >= len(r) or r[i] is None else r[i] for i in keep])
            n += 1
    print(OUT, n)


if __name__ == '__main__':
    main()
