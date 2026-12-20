"""EDA ve kalibrasyon JSON'larından rapor için statik SVG grafikleri üretir.

Yalnız Python standart kütüphanesi. Renkler doğrulanmış varsayılan
kategorik paletin ilk üç slotudur (mavi/turuncu/aqua; açık zemin).

  python -I yuvaveriler/scripts/render_eda_charts.py <repo-kökü>

Girdi : yuvaveriler/reports/eda-before-*.json, eda-after-*.json,
        match-calibration.json
Çıktı : docs/figures/faz6-paket1/*.svg
"""

import json
import math
import sys
from pathlib import Path
from xml.sax.saxutils import escape

S1, S2, S3 = "#257de0", "#f47230", "#00b894"  # AFAD, USGS, tekil olay
TEXT, TEXT2, GRID, SURF = "#191919", "#666666", "#e6e6e6", "#ffffff"
SEQ = ["#eaf2fc", "#c4dbf6", "#8fbbee", "#5a9be6", "#257de0", "#1a5ca6", "#103a6b"]
FONT = "font-family='Segoe UI, Helvetica, Arial, sans-serif'"


def svg(w, h, body, title):
    return (f"<svg xmlns='http://www.w3.org/2000/svg' width='{w}' height='{h}' viewBox='0 0 {w} {h}' {FONT}>"
            f"<title>{escape(title)}</title><rect width='{w}' height='{h}' fill='{SURF}'/>{body}</svg>")


def text(x, y, s, size=12, color=TEXT, anchor="start", weight="normal"):
    return (f"<text x='{x:.1f}' y='{y:.1f}' font-size='{size}' fill='{color}' text-anchor='{anchor}' "
            f"font-weight='{weight}'>{escape(str(s))}</text>")


def nice_ticks(vmax, n=5):
    if vmax <= 0:
        return [0, 1]
    raw = vmax / n
    mag = 10 ** math.floor(math.log10(raw))
    step = min((m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= raw), default=mag * 10)
    ticks, v = [], 0
    while v < vmax + step * 0.999:
        ticks.append(v)
        v += step
    return ticks


def fmt(v):
    if v >= 1000:
        return f"{v/1000:.0f} bin" if v % 1000 == 0 else f"{v/1000:.1f} bin"
    return f"{v:g}"


def legend(items, x, y):
    out, cx = "", x
    for label, color in items:
        out += f"<rect x='{cx}' y='{y-9}' width='10' height='10' rx='2' fill='{color}'/>"
        out += text(cx + 15, y, label, 12, TEXT2)
        cx += 30 + 7 * len(label)
    return out


def grouped_bars(path, title, subtitle, cats, series, ylabel, log=False, w=900, h=360, rot=False):
    """series: [(label, color, values)]; bars grouped by category."""
    ml, mr, mt, mb = 64, 16, 64, 56 if not rot else 70
    pw, ph = w - ml - mr, h - mt - mb
    vmax = max(max(v for v in vals) for _, _, vals in series)
    if log:
        top = 10 ** math.ceil(math.log10(max(vmax, 1)))
        ticks = [10 ** k for k in range(0, int(math.log10(top)) + 1)]
        ymap = lambda v: mt + ph - (math.log10(v) / math.log10(top) * ph if v >= 1 else 0)
    else:
        ticks = nice_ticks(vmax)
        top = ticks[-1]
        ymap = lambda v: mt + ph - v / top * ph
    body = text(ml, 24, title, 16, TEXT, weight="600") + text(ml, 44, subtitle, 12, TEXT2)
    for t in ticks:
        y = ymap(t)
        body += f"<line x1='{ml}' x2='{ml+pw}' y1='{y:.1f}' y2='{y:.1f}' stroke='{GRID}'/>"
        body += text(ml - 8, y + 4, fmt(t), 11, TEXT2, "end")
    body += text(14, mt + ph / 2, ylabel, 11, TEXT2, "middle").replace(
        "<text ", f"<text transform='rotate(-90 14 {mt+ph/2:.0f})' ")
    n, k = len(cats), len(series)
    band = pw / n
    gap = 2
    bw = max(1.0, (band * 0.8 - gap * (k - 1)) / k)
    for i, c in enumerate(cats):
        x0 = ml + i * band + band * 0.1
        for j, (_, color, vals) in enumerate(series):
            v = vals[i]
            if v <= 0 or (log and v < 1):
                continue
            y = ymap(v)
            x = x0 + j * (bw + gap)
            hgt = mt + ph - y
            r = min(2.0, bw / 2, hgt / 2)
            body += (f"<path d='M{x:.1f},{mt+ph:.1f} V{y+r:.1f} Q{x:.1f},{y:.1f} {x+r:.1f},{y:.1f} "
                     f"H{x+bw-r:.1f} Q{x+bw:.1f},{y:.1f} {x+bw:.1f},{y+r:.1f} V{mt+ph:.1f} Z' fill='{color}'/>")
        every = max(1, round(n / 18))
        if i % every == 0:
            lx = ml + i * band + band / 2
            if rot:
                body += (f"<text x='{lx:.1f}' y='{mt+ph+14:.1f}' font-size='11' fill='{TEXT2}' text-anchor='end' "
                         f"transform='rotate(-45 {lx:.1f} {mt+ph+14:.1f})'>{escape(str(c))}</text>")
            else:
                body += text(lx, mt + ph + 18, c, 11, TEXT2, "middle")
    body += f"<line x1='{ml}' x2='{ml+pw}' y1='{mt+ph}' y2='{mt+ph}' stroke='{TEXT2}'/>"
    if k > 1:
        body += legend([(l, c) for l, c, _ in series], ml + pw - 120 * k, 44)
    path.write_text(svg(w, h, body, title), encoding="utf-8")


def heatmap(path, title, subtitle, cells, w=900, h=420):
    lon0, lon1, lat0, lat1 = 24, 46, 34, 43
    ml, mr, mt, mb = 50, 120, 64, 40
    pw, ph = w - ml - mr, h - mt - mb
    cw, chh = pw / (lon1 - lon0), ph / (lat1 - lat0)
    vmax = max((c["n"] for c in cells), default=1)
    body = text(ml, 24, title, 16, TEXT, weight="600") + text(ml, 44, subtitle, 12, TEXT2)
    body += f"<rect x='{ml}' y='{mt}' width='{pw}' height='{ph}' fill='#f7f7f7'/>"
    for c in cells:
        if not (lon0 <= c["lon"] < lon1 and lat0 <= c["lat"] < lat1):
            continue
        k = min(len(SEQ) - 1, int(math.log10(max(c["n"], 1)) / math.log10(max(vmax, 10)) * (len(SEQ) - 1) + 0.5))
        x = ml + (c["lon"] - lon0) * cw
        y = mt + (lat1 - 1 - c["lat"]) * chh
        body += f"<rect x='{x+1:.1f}' y='{y+1:.1f}' width='{cw-2:.1f}' height='{chh-2:.1f}' rx='2' fill='{SEQ[k]}'/>"
    for lon in range(lon0, lon1 + 1, 2):
        body += text(ml + (lon - lon0) * cw, mt + ph + 16, f"{lon}°D", 10, TEXT2, "middle")
    for lat in range(lat0, lat1 + 1, 1):
        body += text(ml - 6, mt + (lat1 - lat) * chh + 4, f"{lat}°K", 10, TEXT2, "end")
    lx = ml + pw + 20
    body += text(lx, mt + 4, "Olay sayısı / 1°", 11, TEXT2)
    for i, col in enumerate(SEQ):
        v = 10 ** (i / (len(SEQ) - 1) * math.log10(max(vmax, 10)))
        y = mt + 14 + i * 22
        body += f"<rect x='{lx}' y='{y}' width='16' height='16' rx='2' fill='{col}'/>"
        body += text(lx + 22, y + 12, f"≈{fmt(round(v))}", 11, TEXT2)
    path.write_text(svg(w, h, body, title), encoding="utf-8")


def main(root):
    root = Path(root)
    rep = root / "yuvaveriler/reports"
    out = root / "docs/figures/faz6-paket1"
    out.mkdir(parents=True, exist_ok=True)
    before = json.loads(next(rep.glob("eda-before-*.json")).read_text(encoding="utf-8"))
    after_files = sorted(rep.glob("eda-after-*.json"))
    after = json.loads(after_files[-1].read_text(encoding="utf-8")) if after_files else None

    a_year = {r["year"]: r["n"] for r in before["afad"]["byYear"]}
    u_year = {r["year"]: r["n"] for r in before["usgs"]["byYear"]}
    years = list(range(min(a_year), max(a_year) + 1))
    series = [("AFAD", S1, [a_year.get(y, 0) for y in years]), ("USGS", S2, [u_year.get(y, 0) for y in years])]
    if after and after.get("canonicalAll"):
        c_year = {r["year"]: r["n"] for r in after["canonicalAll"]["byYear"]}
        series.append(("Tekil olay (ön işleme sonrası)", S3, [c_year.get(y, 0) for y in years]))
    grouped_bars(out / "yillara-gore-deprem-sayisi.svg", "Yıllara göre kayıtlı deprem sayısı",
                 "Logaritmik eksen. AFAD küçük depremleri çok daha fazla kaydeder; artış ağ kapasitesini de yansıtır.",
                 [str(y) for y in years], series, "olay sayısı (log)", log=True, rot=True)

    a_mag = {r["bin"]: r["n"] for r in before["afad"]["magHist"]}
    u_mag = {r["bin"]: r["n"] for r in before["usgs"]["magHist"]}
    bins = [b / 2 for b in range(0, 17)]
    grouped_bars(out / "buyukluk-dagilimi.svg", "Büyüklük dağılımı (0,5 birimlik sınıflar)",
                 "Logaritmik eksen. Büyüklük türleri (ML, Md, Mw, mb) karışıktır; birbirine dönüştürülmedi.",
                 [f"{b:.1f}" for b in bins],
                 [("AFAD", S1, [a_mag.get(b, 0) for b in bins]), ("USGS", S2, [u_mag.get(b, 0) for b in bins])],
                 "olay sayısı (log)", log=True)

    order = ["0-5", "5-10", "10-15", "15-20", "20-30", "30-50", "50-70", "70-150", "150+"]
    a_dep = {r["bin"]: r["n"] for r in before["afad"]["depthHist"]}
    u_dep = {r["bin"]: r["n"] for r in before["usgs"]["depthHist"]}
    grouped_bars(out / "derinlik-dagilimi.svg", "Derinlik dağılımı (km)",
                 "Logaritmik eksen. AFAD'da 7 km, USGS'te 10 km yığılması olası sabit derinlik çözümlerini gösterir.",
                 order, [("AFAD", S1, [a_dep.get(b, 0) for b in order]), ("USGS", S2, [u_dep.get(b, 0) for b in order])],
                 "olay sayısı (log)", log=True)

    heatmap(out / "cografi-kapsam-afad.svg", "AFAD kayıtlarının coğrafi kapsamı",
            "1°×1° hücrelerde olay sayısı (logaritmik renk ölçeği).", before["afad"]["geoCells"])
    heatmap(out / "cografi-kapsam-usgs.svg", "USGS kayıtlarının coğrafi kapsamı",
            "1°×1° hücrelerde olay sayısı (logaritmik renk ölçeği). USGS sorgusu M≥2 ve Türkiye çalışma alanıyla sınırlı.",
            before["usgs"]["geoCells"])

    cal_path = rep / "match-calibration.json"
    if cal_path.exists():
        cal = json.loads(cal_path.read_text(encoding="utf-8"))
        dt = cal["dtHistogram"][:30]
        grouped_bars(out / "eslestirme-zaman-farki.svg", "AFAD–USGS aday çiftlerinde zaman farkı (|Δt|, mesafe ≤ 60 km)",
                     "Gerçek veri ile zamanı kaydırılmış veri (tesadüfi çakışma, 8 kaydırmanın ortalaması) karşılaştırması.",
                     [f"{b['from']}" for b in dt],
                     [("Gerçek veri", S1, [b["real"] for b in dt]), ("Kaydırılmış (tesadüf)", S2, [b["null"] for b in dt])],
                     "çift sayısı (log)", log=True)
        dd = cal["distanceHistogram"]
        grouped_bars(out / "eslestirme-mesafe.svg", "AFAD–USGS aday çiftlerinde merkez üssü mesafesi (|Δt| ≤ 5 sn)",
                     "Gerçek veri ile zamanı kaydırılmış veri karşılaştırması; 5 km'lik sınıflar.",
                     [f"{b['from']}" for b in dd],
                     [("Gerçek veri", S1, [b["real"] for b in dd]), ("Kaydırılmış (tesadüf)", S2, [b["null"] for b in dd])],
                     "çift sayısı (log)", log=True)
    print("SVG:", ", ".join(sorted(p.name for p in out.glob("*.svg"))))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
