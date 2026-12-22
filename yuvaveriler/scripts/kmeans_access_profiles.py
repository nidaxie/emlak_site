"""FAZ 7 / Paket 2 - Mahalle erişim profilleri için K-Means (yalnız standart kütüphane).

Girdi : processed/neighborhood/kmeans-input.csv (.meta.json: synthetic=false zorunlu)
Çıktı : reports/faz7-paket2/kmeans-experiments.json  - tüm deneyler
        processed/neighborhood/kmeans-model.json      - sürümlü model (ölçekleyici, merkez, atama)

Model bir kez çevrimdışı üretilir; uygulama yalnız JSON'u okur. Kimlik, ad ve
ilçe özelliğe girmez; genel endeks de girmez. Küme numarası sıralı bir güvenlik
sınıfı değildir.

Seçim kuralı (deneylerden önce sabitlendi):
  1. en küçük küme >= max(5, n'nin %5'i)
  2. 30 tohum arasında ortalama ARI >= 0,95
  3. %80 alt örnekleme kararlılığı (ortalama ARI) >= 0,75
  4. Silhouette, aynı kovaryanslı tek-Gauss boş modelinin %95'lik değerinden büyük
  Uygunlar arasında en yüksek Silhouette; hiçbiri uymazsa model "yetersiz".
"""
import csv
import hashlib
import json
import math
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Aşama 2: --csv= --model= --report= --version= ile FAZ 7 çıktıları korunur (varsayılanlar değişmedi).
import sys
_ARGS = dict(a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a)
CSV = ROOT / _ARGS.get("csv", "processed/neighborhood/kmeans-input.csv")
MODEL = ROOT / _ARGS.get("model", "processed/neighborhood/kmeans-model.json")
REPORT = ROOT / _ARGS.get("report", "reports/faz7-paket2/kmeans-experiments.json")
VERSION = _ARGS.get("version", "yuva-nbh-kmeans-v1")
SEED = 20261219
CATS = ["HEALTH_EMERGENCY", "TRANSPORT", "EDUCATION_SOCIAL", "GREEN_ENVIRONMENT", "DAILY_NEEDS"]


def quantile(v, p):
    s = sorted(v)
    i = p * (len(s) - 1)
    lo = int(i)
    return s[lo] + (s[min(lo + 1, len(s) - 1)] - s[lo]) * (i - lo)


def fit_scaler(x, kind):
    cols = list(zip(*x))
    if kind == "standard":
        c = [sum(v) / len(v) for v in cols]
        s = [math.sqrt(sum((a - m) ** 2 for a in v) / len(v)) for v, m in zip(cols, c)]
    else:
        c = [quantile(v, 0.5) for v in cols]
        s = [quantile(v, 0.75) - quantile(v, 0.25) for v in cols]
    return c, [a or 1.0 for a in s]


def scale(x, sc):
    return [[(a - c) / s for a, c, s in zip(r, *sc)] for r in x]


def d2(a, b):
    return sum((p - q) ** 2 for p, q in zip(a, b))


def lloyd(x, k, rng):
    centers = [list(rng.choice(x))]
    while len(centers) < k:  # k-means++
        w = [min(d2(r, c) for c in centers) for r in x]
        centers.append(list(rng.choices(x, weights=w)[0] if sum(w) else rng.choice(x)))
    labels = None
    for _ in range(300):
        new = [min(range(k), key=lambda j: d2(r, centers[j])) for r in x]
        if new == labels:
            break
        labels = new
        for j in range(k):
            m = [r for r, l in zip(x, labels) if l == j]
            centers[j] = [sum(c) / len(m) for c in zip(*m)] if m else list(max(x, key=lambda r: min(d2(r, c) for c in centers)))
    return labels, centers, sum(d2(r, centers[l]) for r, l in zip(x, labels))


def kmeans(x, k, seed, n_init=20):
    rng = random.Random(seed)
    return min((lloyd(x, k, rng) for _ in range(n_init)), key=lambda t: t[2])


def kmedoids(x, k, seed, n_init=20):
    rng = random.Random(seed)
    dm = [[math.sqrt(d2(a, b)) for b in x] for a in x]
    best = None
    for _ in range(n_init):
        med = rng.sample(range(len(x)), k)
        while True:
            lab = [min(range(k), key=lambda j: dm[i][med[j]]) for i in range(len(x))]
            new = []
            for j in range(k):
                m = [i for i in range(len(x)) if lab[i] == j] or [med[j]]
                new.append(min(m, key=lambda i: sum(dm[i][o] for o in m)))
            if new == med:
                break
            med = new
        cost = sum(dm[i][med[lab[i]]] for i in range(len(x)))
        if best is None or cost < best[1]:
            best = (lab, cost)
    return best[0]


def silhouettes(x, lab):
    groups = {j: [i for i, l in enumerate(lab) if l == j] for j in set(lab)}
    out = []
    for i, r in enumerate(x):
        own = groups[lab[i]]
        if len(own) == 1:
            out.append(0.0)
            continue
        a = sum(math.sqrt(d2(r, x[o])) for o in own) / (len(own) - 1)
        b = min(sum(math.sqrt(d2(r, x[o])) for o in g) / len(g) for j, g in groups.items() if j != lab[i])
        out.append((b - a) / max(a, b) if max(a, b) else 0.0)
    return out


def davies_bouldin(x, lab, cen):
    k = len(cen)
    s = []
    for j in range(k):
        m = [r for r, l in zip(x, lab) if l == j]
        s.append(sum(math.sqrt(d2(r, cen[j])) for r in m) / len(m))
    return sum(max((s[i] + s[j]) / math.sqrt(d2(cen[i], cen[j])) for j in range(k) if j != i) for i in range(k)) / k


def calinski(x, lab, cen, inertia):
    mu = [sum(c) / len(x) for c in zip(*x)]
    k = len(cen)
    b = sum(lab.count(j) * d2(cen[j], mu) for j in range(k))
    return (b / (k - 1)) / (inertia / (len(x) - k))


def ari(a, b):
    c2 = lambda n: n * (n - 1) / 2
    table = {}
    for p in zip(a, b):
        table[p] = table.get(p, 0) + 1
    s = sum(c2(v) for v in table.values())
    sa = sum(c2(a.count(v)) for v in set(a))
    sb = sum(c2(b.count(v)) for v in set(b))
    e = sa * sb / c2(len(a))
    m = (sa + sb) / 2
    return 1.0 if m == e else (s - e) / (m - e)


def covariance(x):
    mu = [sum(c) / len(x) for c in zip(*x)]
    p = len(mu)
    return mu, [[sum((r[i] - mu[i]) * (r[j] - mu[j]) for r in x) / len(x) for j in range(p)] for i in range(p)]


def jacobi(m):
    n = len(m)
    a = [r[:] for r in m]
    v = [[float(i == j) for j in range(n)] for i in range(n)]
    for _ in range(100):
        if sum(a[i][j] ** 2 for i in range(n) for j in range(n) if i != j) < 1e-22:
            break
        for p in range(n):
            for q in range(p + 1, n):
                if abs(a[p][q]) < 1e-300:
                    continue
                t = 0.5 * math.atan2(2 * a[p][q], a[q][q] - a[p][p])
                c, s = math.cos(t), math.sin(t)
                for k in range(n):
                    a[k][p], a[k][q] = c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]
                for k in range(n):
                    a[p][k], a[q][k] = c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]
                for k in range(n):
                    v[k][p], v[k][q] = c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]
    order = sorted(range(n), key=lambda i: -a[i][i])
    return [a[i][i] for i in order], [[v[r][i] for r in range(n)] for i in order]


def null_silhouette(x, k, reps=40):
    """Aynı ortalama/kovaryanslı tek Gauss: küme yapısı olmayan referans."""
    mu, cov = covariance(x)
    val, vec = jacobi(cov)
    rng = random.Random(SEED + k)
    out = []
    for r in range(reps):
        y = []
        for _ in x:
            z = [rng.gauss(0, math.sqrt(max(v, 0))) for v in val]
            y.append([m + sum(z[i] * vec[i][j] for i in range(len(z))) for j, m in enumerate(mu)])
        lab, _, _ = kmeans(y, k, r, 5)
        out.append(sum(silhouettes(y, lab)) / len(y))
    return quantile(out, 0.5), quantile(out, 0.95)


def evaluate(x, k):
    lab, cen, inertia = kmeans(x, k, SEED, 50)
    runs = [kmeans(x, k, s, 10)[0] for s in range(30)]
    seed_ari = [ari(lab, r) for r in runs]
    single = [ari(lab, lloyd(x, k, random.Random(1000 + s))[0]) for s in range(30)]
    rng = random.Random(SEED)
    boot = []
    for b in range(50):
        idx = rng.sample(range(len(x)), int(0.8 * len(x)))
        sub = kmeans([x[i] for i in idx], k, b, 10)[0]
        boot.append(ari([lab[i] for i in idx], sub))
    sil = silhouettes(x, lab)
    med, p95 = null_silhouette(x, k)
    return {
        "k": k, "silhouette": sum(sil) / len(sil), "negativeSilhouettes": sum(s < 0 for s in sil),
        "daviesBouldin": davies_bouldin(x, lab, cen), "calinskiHarabasz": calinski(x, lab, cen, inertia), "inertia": inertia,
        "sizes": sorted((lab.count(j) for j in range(k)), reverse=True), "seedAriMean": sum(seed_ari) / 30, "seedAriMin": min(seed_ari),
        "singleStartAriMean": sum(single) / 30, "subsampleAriMean": sum(boot) / len(boot), "subsampleAriMin": min(boot),
        "kmedoidsAri": ari(lab, kmedoids(x, k, SEED)), "nullSilhouetteMedian": med, "nullSilhouetteP95": p95,
    }, lab, cen


def main():
    meta = json.loads(Path(str(CSV) + ".meta.json").read_text(encoding="utf-8"))
    assert meta["synthetic"] is False
    rows = list(csv.DictReader(CSV.open(encoding="utf-8")))
    n = len(rows)
    sets = {
        "category_scores": CATS,
        "log_median_distance": [c for c in rows[0] if c.startswith("log_median_")],
        "log_density": [c for c in rows[0] if c.startswith("log_density_")],
    }
    experiments, keep = [], {}
    for name, cols in sets.items():
        raw = [[float(r[c]) for c in cols] for r in rows]
        for kind in ("standard", "robust"):
            sc = fit_scaler(raw, kind)
            x = scale(raw, sc)
            for k in range(2, 7):
                e, lab, cen = evaluate(x, k)
                e.update(features=name, scaler=kind)
                e["eligible"] = (min(e["sizes"]) >= max(5, 0.05 * n) and e["seedAriMean"] >= 0.95 and e["subsampleAriMean"] >= 0.75
                                 and e["silhouette"] > e["nullSilhouetteP95"])
                experiments.append(e)
                keep[name, kind, k] = (cols, sc, x, lab, cen)
                print(f"{name:20} {kind:8} k={k} sil={e['silhouette']:.3f} (boş p95 {e['nullSilhouetteP95']:.3f}) DB={e['daviesBouldin']:.2f} "
                      f"CH={e['calinskiHarabasz']:.0f} ARI tohum={e['seedAriMean']:.2f} alt={e['subsampleAriMean']:.2f} medoid={e['kmedoidsAri']:.2f} {e['sizes']} {'UYGUN' if e['eligible'] else ''}")
    # Ana özellik kümesi önceden belirlendi: beş kategori puanı. Diğerleri karşılaştırmadır.
    main_exp = [e for e in experiments if e["features"] == "category_scores"]
    ok = [e for e in main_exp if e["eligible"]]
    best = max(ok, key=lambda e: e["silhouette"]) if ok else None
    result = {"version": VERSION, "seed": SEED, "input": {**meta, "csvSha256": hashlib.sha256(CSV.read_bytes()).hexdigest()}, "n": n,
              "selectionRule": __doc__.split("Seçim kuralı")[1].strip(), "experiments": experiments, "selected": best}
    if best:
        cols, sc, x, lab, cen = keep["category_scores", best["scaler"], best["k"]]
        raw = [[float(r[c]) for c in cols] for r in rows]
        order = sorted(range(best["k"]), key=lambda j: -lab.count(j))  # numara yalnız büyüklük sırası
        new = {old: i for i, old in enumerate(order)}
        sil = silhouettes(x, lab)
        mu, cov = covariance(x)
        val, vec = jacobi(cov)
        pcs = [[sum((r[j] - mu[j]) * vec[i][j] for j in range(len(mu))) for i in range(2)] for r in x]
        model = {
            "version": VERSION, "algorithm": "k-means (Lloyd, k-means++, n_init=50)", "seed": SEED, "k": best["k"],
            "featureOrder": cols, "scaler": {"kind": best["scaler"], "center": sc[0], "scale": sc[1]},
            "input": result["input"], "metrics": best,
            "clusters": [{"id": i, "size": lab.count(old), "scaledCenter": cen[old],
                          "centerScores": [c * s + m for c, m, s in zip(cen[old], *sc)],
                          "medianScores": [quantile([raw[r][f] for r in range(n) if lab[r] == old], 0.5) for f in range(len(cols))]}
                         for i, old in enumerate(order)],
            "pca": {"explained": [v / sum(val) for v in val], "components": vec[:2]},
            "assignments": [{"neighborhoodId": r["neighborhoodId"], "district": r["district"], "name": r["name"], "cluster": new[l],
                             "silhouette": round(s, 4), "pc": [round(v, 4) for v in p]} for r, l, s, p in zip(rows, lab, sil, pcs)],
            "note": "Küme kimliği sıralı bir güvenlik veya kalite sınıfı değildir.",
        }
        MODEL.write_text(json.dumps(model, ensure_ascii=False, indent=1), encoding="utf-8")
        print("SEÇİLEN", best["scaler"], best["k"], "PCA", [round(v / sum(val), 3) for v in val])
        for c in model["clusters"]:
            print(c["id"], c["size"], dict(zip(cols, (round(v, 1) for v in c["centerScores"]))),
                  [a["name"] for a in model["assignments"] if a["cluster"] == c["id"]][:14])
    else:
        print("Uygun model yok")
    REPORT.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
