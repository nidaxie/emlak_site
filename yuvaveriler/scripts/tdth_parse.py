"""AFAD Türkiye Deprem Tehlike Haritası (TDTH) parametre dosyasını ayrıştırır.

Girdi : yuvaveriler/raw/afad_tdth/parametre.xlsx  (resmî indirme, değiştirilmez)
Çıktı : yuvaveriler/processed/afad_tdth/tdth_parameters_long.csv
        yuvaveriler/processed/afad_tdth/tdth_metadata.json

Yalnız Python standart kütüphanesi kullanılır (zipfile + xml). Dosya
salt okunur açılır; hiçbir değer tahmin edilmez veya doldurulmaz.

Çalıştırma:  python -I yuvaveriler/scripts/tdth_parse.py <repo-kökü>
"""

import csv
import hashlib
import json
import math
import statistics
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}

# Sütun -> (parametre, 50 yılda aşılma olasılığı %). Başlık satırları
# çalışma anında ayrıca doğrulanır; PGV sütunlarının sırası terstir.
COLUMNS = {
    "C": ("PGA", 2), "D": ("PGA", 10), "E": ("PGA", 50), "F": ("PGA", 68),
    "G": ("SS", 2), "H": ("SS", 10), "I": ("SS", 50), "J": ("SS", 68),
    "K": ("S1", 2), "L": ("S1", 10), "M": ("S1", 50), "N": ("S1", 68),
    "O": ("PGV", 68), "P": ("PGV", 50), "Q": ("PGV", 10), "R": ("PGV", 2),
}
# TBDY 2018 deprem yer hareketi düzeyleri (resmî TDTH arayüzündeki adlarla).
LEVELS = {
    2: ("DD-1", 2475), 10: ("DD-2", 475), 50: ("DD-3", 72), 68: ("DD-4", 43),
}
UNITS = {"PGA": "g", "SS": "g", "S1": "g", "PGV": "cm/s"}
HEADER_PREFIX = {"C": "PGA", "G": "SS", "K": "S1", "O": "PGV"}


def col_of(ref):
    return "".join(ch for ch in ref if ch.isalpha())


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main(root):
    root = Path(root)
    src = root / "yuvaveriler/raw/afad_tdth/parametre.xlsx"
    out_dir = root / "yuvaveriler/processed/afad_tdth"
    out_dir.mkdir(parents=True, exist_ok=True)

    z = zipfile.ZipFile(src)
    shared = [
        "".join(t.text or "" for t in si.iter("{%s}t" % NS["m"]))
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS)
    ]
    sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
    rows = sheet.findall(".//m:sheetData/m:row", NS)

    def cells(row):
        out = {}
        for c in row.findall("m:c", NS):
            v = c.find("m:v", NS)
            val = v.text if v is not None else None
            if c.get("t") == "s" and val is not None:
                val = shared[int(val)]
            out[col_of(c.get("r"))] = val
        return out

    # Başlık doğrulaması: kolon eşlemesi varsayım değil, dosyadan kontrol.
    h1, h2, h3 = cells(rows[0]), cells(rows[1]), cells(rows[2])
    problems = []
    for col, name in HEADER_PREFIX.items():
        if name not in (h1.get(col) or ""):
            problems.append(f"Başlık {col}1 beklenen '{name}' içermiyor")
        if "50 Y" not in (h2.get(col) or "") and "50 y" not in (h2.get(col) or ""):
            problems.append(f"Başlık {col}2 '50 yılda aşılma' değil")
    for col, (_, pct) in COLUMNS.items():
        label = (h3.get(col) or "").replace(" ", "")
        if label != f"%{pct}":
            problems.append(f"Başlık {col}3 '{h3.get(col)}' beklenen %{pct}")
    if (h3.get("A") or "").strip() != "Boylam" or (h3.get("B") or "").strip() != "Enlem":
        problems.append("A3/B3 Boylam/Enlem değil")
    if problems:
        raise SystemExit("Başlık doğrulaması başarısız: " + "; ".join(problems))

    records, missing, invalid, nonmono = [], 0, 0, 0
    keys = set()
    duplicates = 0
    lons, lats = set(), set()
    values = {(p, pct): [] for p, pct in COLUMNS.values()}
    for row in rows[3:]:
        c = cells(row)
        try:
            lon = round(float(c["A"]), 4)
            lat = round(float(c["B"]), 4)
        except (KeyError, TypeError, ValueError):
            invalid += 1
            continue
        if (lon, lat) in keys:
            duplicates += 1
            continue
        keys.add((lon, lat))
        lons.add(lon)
        lats.add(lat)
        per_param = {}
        for col, (param, pct) in COLUMNS.items():
            raw = c.get(col)
            if raw is None or raw == "":
                missing += 1
                continue
            v = float(raw)
            if not math.isfinite(v) or v <= 0:
                invalid += 1
                continue
            values[(param, pct)].append(v)
            per_param.setdefault(param, {})[pct] = v
            dd, rp = LEVELS[pct]
            records.append((lon, lat, param, dd, rp, pct, v, UNITS[param]))
        # Fiziksel tutarlılık: daha uzun dönüş periyodu daha büyük değer vermeli.
        for param, lv in per_param.items():
            seq = [lv.get(p) for p in (68, 50, 10, 2)]
            if None not in seq and any(seq[i] > seq[i + 1] for i in range(3)):
                nonmono += 1

    lon_sorted, lat_sorted = sorted(lons), sorted(lats)
    steps = sorted({round(b - a, 4) for a, b in zip(lon_sorted, lon_sorted[1:])} |
                   {round(b - a, 4) for a, b in zip(lat_sorted, lat_sorted[1:])})

    out_csv = out_dir / "tdth_parameters_long.csv"
    with open(out_csv, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["grid_cell_id", "longitude", "latitude", "parameter", "dd_level",
                    "return_period_years", "exceedance_pct_50y", "value", "unit"])
        for lon, lat, param, dd, rp, pct, v, unit in records:
            w.writerow([f"{lon:.2f}_{lat:.2f}", f"{lon:.2f}", f"{lat:.2f}", param, dd, rp, pct,
                        repr(v), unit])

    stats = {}
    for (param, pct), vs in values.items():
        dd, rp = LEVELS[pct]
        stats[f"{param}_{dd}"] = {
            "parameter": param, "ddLevel": dd, "returnPeriodYears": rp,
            "exceedancePct50y": pct, "unit": UNITS[param], "count": len(vs),
            "min": min(vs), "max": max(vs), "mean": statistics.fmean(vs),
            "median": statistics.median(vs),
        }

    meta = {
        "source": "AFAD Türkiye Deprem Tehlike Haritası (TDTH) — parametre değerleri",
        "sourceUrl": "https://tdth.afad.gov.tr/downloads/parametre.xlsx",
        "portalUrl": "https://tdth.afad.gov.tr/",
        "rawFile": "yuvaveriler/raw/afad_tdth/parametre.xlsx",
        "rawSha256": sha256(src),
        "rawBytes": src.stat().st_size,
        "sheet": "TDTH PARAMETRE DEĞERLERİ",
        "gridPoints": len(keys),
        "duplicateGridPoints": duplicates,
        "valuesWritten": len(records),
        "missingValues": missing,
        "invalidValues": invalid,
        "nonMonotonicPointParameters": nonmono,
        "gridStepDegrees": steps,
        "lonRange": [lon_sorted[0], lon_sorted[-1]],
        "latRange": [lat_sorted[0], lat_sorted[-1]],
        "distinctLongitudes": len(lon_sorted),
        "distinctLatitudes": len(lat_sorted),
        "fullRectangleCells": len(lon_sorted) * len(lat_sorted),
        "crs": "Coğrafi koordinat, ondalık derece (WGS84 / EPSG:4326 olarak işlendi)",
        "levels": {dd: {"returnPeriodYears": rp, "exceedancePct50y": pct}
                   for pct, (dd, rp) in LEVELS.items()},
        "units": UNITS,
        "processedFile": str(out_csv.relative_to(root)).replace("\\", "/"),
        "processedSha256": sha256(out_csv),
        "parameterStats": stats,
    }
    (out_dir / "tdth_metadata.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps({k: v for k, v in meta.items() if k != "parameterStats"},
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
