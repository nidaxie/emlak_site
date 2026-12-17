"""Konya (TR-42) OSM POI indirme - yalnizca arastirma/dogrulama."""
import json, time, urllib.request, urllib.parse, sys
MIRRORS=["https://overpass-api.de/api/interpreter","https://overpass.kumi.systems/api/interpreter","https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
UA="YUVA-data-research/0.1 (academic project; contact: elifserbesoglu)"
Q={
"hospital":'nwr["amenity"="hospital"](area.a);',
"clinic_healthcentre":'nwr["amenity"~"clinic|doctors"](area.a);nwr["healthcare"="centre"](area.a);',
"police":'nwr["amenity"="police"](area.a);',
"fire_station":'nwr["amenity"="fire_station"](area.a);',
"assembly_point":'nwr["emergency"="assembly_point"](area.a);',
"pharmacy":'nwr["amenity"="pharmacy"](area.a);',
"bus_stop":'nwr["highway"="bus_stop"](area.a);',
}
for k,v in Q.items():
    data='[out:json][timeout:90];area["ISO3166-2"="TR-42"]->.a;('+v+');out center tags;'
    ok=False
    for m in MIRRORS:
        try:
            req=urllib.request.Request(m,data=urllib.parse.urlencode({"data":data}).encode(),headers={"User-Agent":UA,"Accept":"application/json"})
            body=urllib.request.urlopen(req,timeout=120).read()
            d=json.loads(body); open(f"data/raw/poi/{k}.json","wb").write(body)
            print(k,m.split('/')[2],len(d["elements"]),d.get("osm3s",{}).get("timestamp_osm_base")); ok=True; break
        except Exception as e: print(k,m.split('/')[2],"FAIL",repr(e)[:100])
    if not ok: print(k,"BLOCKED")
    time.sleep(6)
