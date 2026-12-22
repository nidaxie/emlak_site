"""Bağımlılıksız XLSX okuyucu (zipfile + xml). Yalnız değerleri okur.

    from xlsx_stdlib import read_xlsx
    sheets = read_xlsx(path)  # {sayfa_adı: [[hücre, ...], ...]}

Paylaşılan dizgiler, satır içi dizgiler ve sayılar desteklenir. Tarih
biçimleri sayı olarak döner (çağıran yorumlar). Formüllerin önbellekteki
değeri okunur; hesaplama yapılmaz.
"""
import re
import xml.etree.ElementTree as ET
import zipfile

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
REL_NS = '{http://schemas.openxmlformats.org/package/2006/relationships}'


def _col(ref):
    letters = re.match(r'[A-Z]+', ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


def _text(el):
    return ''.join(t.text or '' for t in el.iter('{%s}t' % NS['m']))


def read_xlsx(path):
    with zipfile.ZipFile(path) as z:
        shared = []
        if 'xl/sharedStrings.xml' in z.namelist():
            root = ET.fromstring(z.read('xl/sharedStrings.xml'))
            shared = [_text(si) for si in root.findall('m:si', NS)]
        wb = ET.fromstring(z.read('xl/workbook.xml'))
        rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        target = {r.get('Id'): r.get('Target') for r in rels.findall(REL_NS + 'Relationship')}
        out = {}
        for s in wb.find('m:sheets', NS).findall('m:sheet', NS):
            rid = s.get('{%s}id' % NS['r'])
            t = target[rid].lstrip('/')
            t = t if t.startswith('xl/') else 'xl/' + t
            root = ET.fromstring(z.read(t))
            rows = []
            for row in root.iter('{%s}row' % NS['m']):
                cells = {}
                for c in row.findall('m:c', NS):
                    typ = c.get('t')
                    v = c.find('m:v', NS)
                    if typ == 's' and v is not None:
                        val = shared[int(v.text)]
                    elif typ == 'inlineStr':
                        val = _text(c)
                    elif v is not None and v.text is not None:
                        txt = v.text
                        if typ in ('str', 'e'):
                            val = txt
                        else:
                            try:
                                f = float(txt)
                                val = int(f) if f.is_integer() and 'E' not in txt.upper() else f
                            except ValueError:
                                val = txt
                    else:
                        val = None
                    cells[_col(c.get('r'))] = val
                if cells:
                    width = max(cells) + 1
                    rows.append([cells.get(i) for i in range(width)])
                else:
                    rows.append([])
            out[s.get('name')] = rows
        return out
