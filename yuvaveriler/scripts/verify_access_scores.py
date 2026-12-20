"""FAZ 7 / Paket 2 - PostGIS erişim puanlarının bağımsız denetimi (yalnız standart kütüphane).

audit-sample.json içindeki mahallelerde her örnek noktanın her tesise WGS84
elipsoit mesafesini Vincenty ile kaba kuvvet hesaplar, puanları yeniden üretir.
Yeşil alan (poligon kenarı mesafesi) kapsam dışıdır; o SQL tarafında denetlenir.

    python yuvaveriler/scripts/verify_access_scores.py
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "processed/neighborhood/audit-sample.json"
OUT = ROOT / "reports/faz7-paket2/python-audit.json"
A, F = 6378137.0, 1 / 298.257223563
B = A * (1 - F)


def vincenty(lon1, lat1, lon2, lat2):
    if lon1 == lon2 and lat1 == lat2:
        return 0.0
    u1 = math.atan((1 - F) * math.tan(math.radians(lat1)))
    u2 = math.atan((1 - F) * math.tan(math.radians(lat2)))
    l = lam = math.radians(lon2 - lon1)
    su1, cu1, su2, cu2 = math.sin(u1), math.cos(u1), math.sin(u2), math.cos(u2)
    for _ in range(200):
        sl, cl = math.sin(lam), math.cos(lam)
        ss = math.hypot(cu2 * sl, cu1 * su2 - su1 * cu2 * cl)
        cs = su1 * su2 + cu1 * cu2 * cl
        sg = math.atan2(ss, cs)
        sa = cu1 * cu2 * sl / ss
        c2a = 1 - sa * sa
        c2m = cs - 2 * su1 * su2 / c2a if c2a else 0.0
        c = F / 16 * c2a * (4 + F * (4 - 3 * c2a))
        prev = lam
        lam = l + (1 - c) * F * sa * (sg + c * ss * (c2m + c * cs * (-1 + 2 * c2m * c2m)))
        if abs(lam - prev) < 1e-12:
            break
    up = c2a * (A * A - B * B) / (B * B)
    aa = 1 + up / 16384 * (4096 + up * (-768 + up * (320 - 175 * up)))
    bb = up / 1024 * (256 + up * (-128 + up * (74 - 47 * up)))
    ds = bb * ss * (c2m + bb / 4 * (cs * (-1 + 2 * c2m ** 2) - bb / 6 * c2m * (-3 + 4 * ss ** 2) * (-3 + 4 * c2m ** 2)))
    return B * aa * (sg - ds)


def main():
    data = json.loads(SRC.read_text(encoding="utf-8"))
    services = {}
    for s in data["services"]:
        services.setdefault(s["t"], []).append((s["x"], s["y"]))
    points = {}
    for p in data["points"]:
        points.setdefault(p["nid"], []).append((p["x"], p["y"]))
    rows, worst = [], 0.0
    for e in data["expected"]:
        for t, places in services.items():
            limit = data["thresholds"][t]
            dlat = limit / 110000 * 1.02
            covered = 0
            for x, y in points[e["id"]]:
                dlon = dlat / math.cos(math.radians(y))
                covered += any(abs(sy - y) <= dlat and abs(sx - x) <= dlon and vincenty(x, y, sx, sy) <= limit for sx, sy in places)
            mine = 100 * covered / len(points[e["id"]])
            diff = abs(mine - e["serviceScores"][t])
            worst = max(worst, diff)
            rows.append({"neighborhood": e["name"], "type": t, "python": round(mine, 4), "sql": round(e["serviceScores"][t], 4), "diff": round(diff, 6)})
        cats = e["categoryScores"]
        worst = max(worst, abs(sum(cats.values()) / 5 - e["overallScore"]))
    result = {"neighborhoods": len(data["expected"]), "points": len(data["points"]), "comparisons": len(rows), "maxAbsDiff": worst, "ok": worst < 1e-6, "rows": rows}
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    print({k: v for k, v in result.items() if k != "rows"})


if __name__ == "__main__":
    main()
