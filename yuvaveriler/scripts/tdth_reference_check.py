"""TDTH grid değerlerini resmî AFAD TDTH sorgu servisiyle karşılaştırır.

Amaç: grid dışındaki (ara) noktalarda hangi konumsal sorgu yönteminin
(en yakın grid noktası / çift doğrusal enterpolasyon / ters mesafe ağırlıklı)
resmî portalın döndürdüğü değeri yeniden ürettiğini ölçmek.

- Resmî yanıtlar `yuvaveriler/raw/afad_tdth/reference_api/` altında ham
  JSON olarak saklanır; aynı nokta ikinci kez sorgulanmaz (önbellek).
- İstekler arasında 1 sn beklenir; toplam istek sayısı küçüktür.
- Sonuç `yuvaveriler/reports/tdth-reference-check.json` dosyasına yazılır.

Çalıştırma:  python -I yuvaveriler/scripts/tdth_reference_check.py <repo-kökü> [--offline]
"""

import csv
import json
import math
import sys
import time
import urllib.request
from pathlib import Path

LAYERS = [f"{p}_{rp}" for p in ("PGA", "PGV", "SS", "S1") for rp in (2475, 475, 72, 43)]
API = "https://tdth.afad.gov.tr/api/info?lon={lon}&lat={lat}&layers={layers}&includeDetails=false"

# Grid düğümleri (yöntemden bağımsız doğrulama) ve grid arası noktalar.
# Ara noktalar Türkiye'nin farklı bölgelerinden ve YUVA'daki ilan/proje
# bölgelerinden seçildi; koordinatlar elle yazılmış sabit test noktalarıdır.
POINTS = [
    # --- grid düğümleri ---
    ("node-konya", 32.55, 37.85), ("node-istanbul", 28.95, 41.05),
    ("node-izmir", 27.15, 38.45), ("node-erzincan", 39.45, 39.75),
    ("node-van", 43.35, 38.45), ("node-antalya", 30.75, 36.85),
    ("node-trabzon", 39.75, 40.95), ("node-ankara", 32.85, 39.95),
    # --- ara noktalar ---
    ("konya-karatay", 32.5302, 37.8742), ("konya-meram", 32.4510, 37.8390),
    ("konya-selcuklu", 32.4932, 37.9345), ("istanbul-kadikoy", 29.0277, 40.9903),
    ("istanbul-avcilar", 28.7219, 40.9799), ("izmir-urla", 26.7642, 38.3229),
    ("izmir-bornova", 27.2190, 38.4697), ("ankara-cankaya", 32.8597, 39.9179),
    ("bursa-osmangazi", 29.0610, 40.1956), ("kocaeli-izmit", 29.9187, 40.7654),
    ("duzce-merkez", 31.1626, 40.8438), ("erzincan-merkez", 39.4914, 39.7500),
    ("kahramanmaras", 36.9371, 37.5753), ("hatay-antakya", 36.1612, 36.2021),
    ("malatya", 38.3095, 38.3552), ("van-merkez", 43.3832, 38.5012),
    ("antalya-muratpasa", 30.7133, 36.8848), ("trabzon", 39.7168, 41.0027),
    ("diyarbakir", 40.2306, 37.9144), ("eskisehir", 30.5206, 39.7767),
    ("canakkale", 26.4086, 40.1553), ("bolu", 31.6061, 40.7350),
    ("sinop", 35.1530, 42.0231), ("mardin", 40.7350, 37.3212),
]


def fetch(lon, lat, cache_dir, offline):
    path = cache_dir / f"info_{lon:.4f}_{lat:.4f}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    if offline:
        return None
    url = API.format(lon=lon, lat=lat, layers=",".join(LAYERS))
    req = urllib.request.Request(url, headers={"User-Agent": "yuva-data-check/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read().decode("utf-8")
        data = json.loads(body)
    except (ValueError, OSError) as exc:
        # Boş/geçersiz yanıt (ör. su alanı veya geçici hata): değer üretilmez.
        print(f"uyarı: {lon},{lat} için yanıt alınamadı: {exc}", file=sys.stderr)
        time.sleep(2.0)
        return None
    # Adres alanı gereksiz; yalnız katman değerleri saklanır.
    keep = {"lon": data.get("lon"), "lat": data.get("lat"),
            "items": data.get("items"), "retrievedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    path.write_text(json.dumps(keep, ensure_ascii=False, indent=1), encoding="utf-8")
    time.sleep(1.0)
    return keep


def load_grid(root):
    grid = {}
    with open(root / "yuvaveriler/processed/afad_tdth/tdth_parameters_long.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            key = f"{r['parameter']}_{r['return_period_years']}"
            grid[(round(float(r["longitude"]), 2), round(float(r["latitude"]), 2), key)] = float(r["value"])
    return grid


def corners(lon, lat):
    # Düğümler x.x5 konumunda; 0.1° aralık.
    x0 = math.floor((lon - 0.05) / 0.1) * 0.1 + 0.05
    y0 = math.floor((lat - 0.05) / 0.1) * 0.1 + 0.05
    return round(x0, 2), round(y0, 2), round(x0 + 0.1, 2), round(y0 + 0.1, 2)


def bilinear(grid, lon, lat, key):
    x0, y0, x1, y1 = corners(lon, lat)
    q = [grid.get((x, y, key)) for x, y in ((x0, y0), (x1, y0), (x0, y1), (x1, y1))]
    if None in q:
        return None
    tx, ty = (lon - x0) / 0.1, (lat - y0) / 0.1
    return (q[0] * (1 - tx) * (1 - ty) + q[1] * tx * (1 - ty)
            + q[2] * (1 - tx) * ty + q[3] * tx * ty)


def nearest(grid, lon, lat, key):
    x = round(math.floor(lon * 10) / 10 + 0.05, 2)
    y = round(math.floor(lat * 10) / 10 + 0.05, 2)
    return grid.get((x, y, key))


def idw(grid, lon, lat, key, power=2):
    x0, y0, x1, y1 = corners(lon, lat)
    num = den = 0.0
    for x, y in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
        v = grid.get((x, y, key))
        if v is None:
            return None
        d = math.hypot((lon - x) * math.cos(math.radians(lat)), lat - y)
        if d < 1e-9:
            return v
        w = 1 / d ** power
        num += w * v
        den += w
    return num / den


def main(root, offline):
    root = Path(root)
    cache = root / "yuvaveriler/raw/afad_tdth/reference_api"
    cache.mkdir(parents=True, exist_ok=True)
    grid = load_grid(root)
    rows, errors = [], {"nearest": [], "bilinear": [], "idw": []}
    for name, lon, lat in POINTS:
        data = fetch(lon, lat, cache, offline)
        if not data:
            continue
        for it in data.get("items") or []:
            key, official = it["layer"], it.get("value")
            if official is None:
                continue
            row = {"point": name, "lon": lon, "lat": lat, "layer": key, "official": official}
            for m, fn in (("nearest", nearest), ("bilinear", bilinear), ("idw", idw)):
                v = fn(grid, lon, lat, key)
                row[m] = v
                if v is not None:
                    rel = abs(v - official) / official if official else None
                    row[m + "_relErr"] = rel
                    if not name.startswith("node-"):
                        errors[m].append(rel)
            rows.append(row)

    def summary(vals):
        if not vals:
            return None
        s = sorted(vals)
        return {"n": len(s), "meanRelErr": sum(s) / len(s), "medianRelErr": s[len(s) // 2],
                "p95RelErr": s[int(0.95 * (len(s) - 1))], "maxRelErr": s[-1],
                "within1pct": sum(1 for v in s if v <= 0.01) / len(s),
                "within3pct": sum(1 for v in s if v <= 0.03) / len(s)}

    node_rows = [r for r in rows if r["point"].startswith("node-")]
    node_err = [abs(r["nearest"] - r["official"]) for r in node_rows if r["nearest"] is not None]
    result = {
        "officialApi": "https://tdth.afad.gov.tr/api/info",
        "points": len(POINTS), "comparisons": len(rows),
        "gridNodes": {"comparisons": len(node_rows),
                      "maxAbsDiff": max(node_err) if node_err else None,
                      "allWithinRounding": all(
                          abs(r["nearest"] - r["official"]) <= 0.0005 + 1e-6 * r["official"] or
                          abs(r["nearest"] - r["official"]) <= 0.0006
                          for r in node_rows if r["nearest"] is not None)},
        "offGrid": {m: summary(v) for m, v in errors.items()},
        "rows": rows,
    }
    out = root / "yuvaveriler/reports/tdth-reference-check.json"
    out.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps({k: v for k, v in result.items() if k != "rows"}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".", "--offline" in sys.argv)
