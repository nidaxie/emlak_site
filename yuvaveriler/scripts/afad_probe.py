"""AFAD / USGS / Kandilli probe. Run: .venv/bin/python scripts/afad_probe.py
Saves raw samples to data/raw/afad/ and logs to data/logs/afad_probe.log.
Public, unauthenticated endpoints only. Dates are UTC."""
import json, logging, pathlib, urllib.request, urllib.parse

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "data/raw/afad"; LOG = ROOT / "data/logs"
RAW.mkdir(parents=True, exist_ok=True); LOG.mkdir(parents=True, exist_ok=True)
logging.basicConfig(filename=LOG / "afad_probe.log", level=logging.INFO,
                    format="%(asctime)s %(message)s")
BOX = dict(minlat=37.4, maxlat=38.4, minlon=32.0, maxlon=33.0)  # Konya ~37.87,32.49
UA = {"User-Agent": "yuva-research/0.1"}

def get(name, url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            body = r.read()
            (RAW / name).write_bytes(body)
            logging.info("OK %s %s status=%s bytes=%d headers=%s", name, url, r.status, len(body), dict(r.headers))
            return body
    except Exception as e:
        logging.info("FAIL %s %s %r", name, url, e)

q = lambda base, **p: base + "?" + urllib.parse.urlencode(p)
for fmt in ("json", "csv", "geojson"):
    get(f"afad_konya_2024.{fmt}", q("https://deprem.afad.gov.tr/apiv2/event/filter",
        start="2024-01-01T00:00:00", end="2025-01-01T00:00:00", format=fmt, limit=1000, orderby="time", **BOX))
get("afad_gateway_konya.json", q("https://servis.afad.gov.tr/apiv2/event/filter",
    start="2024-01-01T00:00:00", end="2024-12-31T00:00:00", format="json", **BOX))
get("afad_depth_1990.json", q("https://deprem.afad.gov.tr/apiv2/event/filter",
    start="1990-01-01T00:00:00", end="2000-01-01T00:00:00", format="json", minmag=4, **BOX))
get("usgs_konya.geojson", q("https://earthquake.usgs.gov/fdsnws/event/1/query", format="geojson",
    starttime="2000-01-01", endtime="2025-01-01", minlatitude=37.4, maxlatitude=38.4,
    minlongitude=32.0, maxlongitude=33.0))
get("kandilli_lasteq.html", "http://www.koeri.boun.edu.tr/scripts/lasteq.asp")
