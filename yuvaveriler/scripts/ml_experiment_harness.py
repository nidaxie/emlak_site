#!/usr/bin/env python3
"""YUVA ML experiment harness (K-Means / HDBSCAN) -- REAL DATA ONLY.

Does NOT generate synthetic data. Refuses to run unless:
  * the feature CSV exists and is non-empty,
  * a provenance sidecar `<csv>.meta.json` exists with
    {"source": str, "retrieved_at": str, "synthetic": false},
  * row count >= --min-rows, required columns exist, NaN ratio is acceptable.

Usage:
  .venv/bin/python scripts/ml_experiment_harness.py \
      --csv data/features/konya_features.csv \
      --id-col property_id --lat-col lat --lon-col lon \
      --distance-cols nearest_hospital_m nearest_police_m ... \
      --count-cols hospital_count_3km ...

Outputs (only after all guards pass): data/logs/ml_runs/<run_id>/
  experiments.csv  (PDF 35 table), profiles_*.csv, run_meta.json
"""
import argparse
import csv
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def die(msg, code=2):
    print(f"HATA: {msg}", file=sys.stderr)
    sys.exit(code)


def parse_args():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--csv", required=True, help="Gercek feature CSV yolu")
    p.add_argument("--id-col", default="property_id")
    p.add_argument("--lat-col", default=None, help="Mekansal bolme icin (opsiyonel)")
    p.add_argument("--lon-col", default=None)
    p.add_argument("--distance-cols", nargs="+", required=True, help="Metre cinsinden mesafe kolonlari (log1p uygulanir)")
    p.add_argument("--count-cols", nargs="*", default=[], help="Sayim kolonlari (log1p uygulanir)")
    p.add_argument("--scaler", choices=["standard", "robust"], default="robust")
    p.add_argument("--k-grid", nargs="+", type=int, default=[2, 3, 4, 5, 6])
    p.add_argument("--min-cluster-size-grid", nargs="+", type=int, default=[20, 50, 100])
    p.add_argument("--min-samples-grid", nargs="+", type=int, default=[5, 10])
    p.add_argument("--min-rows", type=int, default=200)
    p.add_argument("--max-nan-ratio", type=float, default=0.05, help="Kolon basina izin verilen NaN orani")
    p.add_argument("--max-distance-m", type=float, default=None,
                   help="Ust sinir (m); bunun ustu 'uzak' kabul edilip clip edilir (politika kayda gecer)")
    p.add_argument("--n-boot", type=int, default=30)
    p.add_argument("--seed", type=int, default=42)
    return p.parse_args()


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def guard_real_data(args):
    path = Path(args.csv)
    if not path.is_absolute():
        path = ROOT / path
    if not path.is_file():
        die(f"Feature CSV bulunamadi: {path}. Gercek veri yok; deney CALISTIRILMADI.")
    if path.stat().st_size == 0:
        die(f"Feature CSV bos: {path}. Deney CALISTIRILMADI.")
    meta_path = Path(str(path) + ".meta.json")
    if not meta_path.is_file():
        die(f"Provenance dosyasi yok: {meta_path} ({{source, retrieved_at, synthetic:false}} gerekli). "
            "Kaynagi belirsiz veri ile deney yapilmaz.")
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
    except Exception as e:  # noqa: BLE001
        die(f"Provenance JSON okunamadi: {e}")
    if meta.get("synthetic") is not False:
        die('Provenance "synthetic": false olarak acikca belirtilmeli.')
    for k in ("source", "retrieved_at"):
        if not meta.get(k):
            die(f"Provenance eksik alan: {k}")
    return path, meta


def main():
    args = parse_args()
    path, meta = guard_real_data(args)

    try:
        import numpy as np
        import pandas as pd
        from sklearn.cluster import HDBSCAN, KMeans
        from sklearn.metrics import (adjusted_rand_score, calinski_harabasz_score,
                                     davies_bouldin_score, silhouette_score)
        from sklearn.preprocessing import RobustScaler, StandardScaler
    except ImportError as e:
        die(f"Bagimlilik eksik ({e}). `.venv/bin/pip install scikit-learn pandas numpy` calistirin.")

    df = pd.read_csv(path)
    feats = list(args.distance_cols) + list(args.count_cols)
    missing = [c for c in [args.id_col] + feats if c not in df.columns]
    if missing:
        die(f"CSV'de eksik kolon(lar): {missing}")
    if len(df) < args.min_rows:
        die(f"Satir sayisi {len(df)} < --min-rows {args.min_rows}. Deney anlamli degil; CALISTIRILMADI.")
    if df[args.id_col].duplicated().any():
        die("id kolonunda tekrar eden degerler var.")
    nan_ratio = df[feats].isna().mean()
    bad = nan_ratio[nan_ratio > args.max_nan_ratio]
    if len(bad):
        die(f"NaN orani esigi asildi: {bad.to_dict()}. Once veri/ETL duzeltilmeli (sessiz doldurma yapilmaz).")
    df = df.dropna(subset=feats).reset_index(drop=True)  # politika: satir dusurme, kayda gecer
    n_dropped = int(len(pd.read_csv(path)) - len(df))

    X = df[feats].astype(float).copy()
    clip_policy = None
    if args.max_distance_m is not None:
        X[args.distance_cols] = X[args.distance_cols].clip(upper=args.max_distance_m)
        clip_policy = f"distance clip upper={args.max_distance_m} m"
    if (X < 0).any().any():
        die("Negatif deger var (mesafe/sayim >= 0 olmali).")
    X = np.log1p(X)
    scaler = RobustScaler() if args.scaler == "robust" else StandardScaler()
    Z = scaler.fit_transform(X.values)

    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = ROOT / "data" / "logs" / "ml_runs" / run_id
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(args.seed)
    rows = []

    def boot_ari(make_model, labels_full):
        """Bootstrap kararliligi: alt-orneklem modeli tum noktalari etiketler; tam model ile ARI."""
        aris = []
        n = len(Z)
        for _ in range(args.n_boot):
            idx = rng.choice(n, size=n, replace=True)
            m = make_model().fit(Z[idx])
            if not hasattr(m, "predict"):
                return None
            aris.append(adjusted_rand_score(labels_full, m.predict(Z)))
        return float(np.mean(aris)), float(np.std(aris))

    for k in args.k_grid:
        mk = lambda k=k: KMeans(n_clusters=k, n_init=10, random_state=args.seed)  # noqa: E731
        lab = mk().fit_predict(Z)
        sil = silhouette_score(Z, lab, sample_size=min(10000, len(Z)), random_state=args.seed)
        stab = boot_ari(mk, lab)
        rows.append(dict(model="K-Means", n_features=len(feats), params=f"k={k}",
                         n_clusters=k, noise_frac="", silhouette=sil,
                         davies_bouldin=davies_bouldin_score(Z, lab),
                         calinski_harabasz=calinski_harabasz_score(Z, lab), dbcv="",
                         boot_ari_mean=stab[0], boot_ari_std=stab[1],
                         min_cluster_frac=float(np.bincount(lab).min() / len(lab))))
        prof = pd.DataFrame(X.values, columns=feats).assign(cluster=lab).groupby("cluster").agg(["mean", "median", "count"])
        prof.to_csv(out / f"profile_kmeans_k{k}.csv")

    try:
        from hdbscan.validity import validity_index  # type: ignore
    except Exception:  # noqa: BLE001
        validity_index = None
    for mcs in args.min_cluster_size_grid:
        for ms in args.min_samples_grid:
            lab = HDBSCAN(min_cluster_size=mcs, min_samples=ms).fit_predict(Z)
            mask = lab != -1
            ncl = len(set(lab[mask]))
            row = dict(model="HDBSCAN", n_features=len(feats), params=f"min_cluster_size={mcs},min_samples={ms}",
                       n_clusters=ncl, noise_frac=float((~mask).mean()), silhouette="",
                       davies_bouldin="", calinski_harabasz="", dbcv="",
                       boot_ari_mean="", boot_ari_std="", min_cluster_frac="")
            if ncl >= 2:
                row["silhouette"] = silhouette_score(Z[mask], lab[mask], sample_size=min(10000, int(mask.sum())), random_state=args.seed)
                row["davies_bouldin"] = davies_bouldin_score(Z[mask], lab[mask])
                row["calinski_harabasz"] = calinski_harabasz_score(Z[mask], lab[mask])
                if validity_index is not None:
                    row["dbcv"] = float(validity_index(Z[mask].astype("float64"), lab[mask]))
            rows.append(row)

    with open(out / "experiments.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    run_meta = dict(run_id=run_id, csv=str(path), csv_sha256=sha256(path), provenance=meta,
                    n_rows_used=int(len(df)), n_rows_dropped_nan=n_dropped, features=feats,
                    transforms=["log1p", f"{args.scaler}_scaler"], clip_policy=clip_policy,
                    dbcv_available=validity_index is not None, seed=args.seed,
                    note="Spatial autocorrelation: kume kararliligi icin mekansal blok bolme ayrica uygulanmali "
                         "(bkz. research/ml/FINDINGS.md).")
    (out / "run_meta.json").write_text(json.dumps(run_meta, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Tamam: {out}")


if __name__ == "__main__":
    main()
