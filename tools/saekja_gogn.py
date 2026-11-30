"""Sækir færð á vegum og vegaveður frá Vegagerðinni og vistar sem þjappaðar JSON-skrár í data/.

Vegagerðin leyfir ekki að vafrar sæki gögnin beint af annarri vefsíðu, svo þessi skrifta keyrir
á GitHub (sjá .github/workflows/sida.yml) á um 15 mínútna fresti og birtir niðurstöðuna með síðunni.
Gögn: Vegagerðin, CC BY 4.0. Notar aðeins staðalsafn Python.

Keyrsla: python tools/saekja_gogn.py [úttaksmappa]   (sjálfgefið: data)
"""
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

UA = {"User-Agent": "vedur-kort/1.0 (opid hobbyverkefni; ein fyrirspurn a ~15 min)"}
GEOMETRY_URL = ("https://gagnaveita.vegagerdin.is/geoserver/gis/ows?service=WFS&version=1.0.0"
                "&request=GetFeature&typeName=gis:umferdinferlar2022_1&srsName=EPSG:4326&outputFormat=application/json")
FAERD_URL = "https://gagnaveita.vegagerdin.is/api/faerd2017_1"
UMFERD_URL = ("https://gagnaveita.vegagerdin.is/geoserver/gis/ows?service=WFS&version=1.0.0"
              "&request=GetFeature&typeName=gis:umferdvika_2021_1&srsName=EPSG:4326&outputFormat=application/json")
VEDUR_URL = "https://gagnaveita.vegagerdin.is/api/vedur2014_1"
GEOMETRY_MAX_AGE = 7 * 24 * 3600   # vegakaflar breytast sjaldan; sóttir aftur vikulega


def fetch_json(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            print(f"  endurtek ({e})")
            time.sleep(5 * (i + 1))


def simplify(points, tol):
    """Douglas-Peucker einföldun á línu (hnit í gráðum)."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = points[a]
        bx, by = points[b]
        dx, dy = bx - ax, by - ay
        norm = (dx * dx + dy * dy) or 1e-18
        best, idx = 0.0, -1
        for i in range(a + 1, b):
            px, py = points[i]
            t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / norm))
            ex, ey = ax + t * dx - px, ay + t * dy - py
            d = ex * ex + ey * ey
            if d > best:
                best, idx = d, i
        if idx >= 0 and best > tol * tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(points, keep) if k]


def road_geometry(out_dir):
    """Vegakaflar (línur) flokkaðir eftir IDBUTUR. Geymdir í skyndiminni í viku."""
    cache = os.path.join(out_dir, "vegakaflar.json")
    if os.path.exists(cache) and time.time() - os.path.getmtime(cache) < GEOMETRY_MAX_AGE:
        with open(cache, encoding="utf-8") as f:
            return json.load(f)
    print("Sæki vegakafla…")
    raw = fetch_json(GEOMETRY_URL)
    segs = {}
    for feat in raw["features"]:
        g, p = feat.get("geometry"), feat.get("properties", {})
        if not g or p.get("IDBUTUR") is None:
            continue
        lines = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        for line in lines:
            pts = [(round(c[0], 5), round(c[1], 5)) for c in line]
            pts = [[round(x, 4), round(y, 4)] for x, y in simplify(pts, 0.0003)]   # ~20–30 m
            if len(pts) >= 2:
                segs.setdefault(str(int(p["IDBUTUR"])), {"vegnr": p.get("VEGNR"), "lines": []})["lines"].append(pts)
    with open(cache, "w", encoding="utf-8") as f:
        json.dump(segs, f, ensure_ascii=False, separators=(",", ":"))
    return segs


# ---------- Spánet yfir Ísland (fyrir litaða veðurfleti á kortinu) ----------
# 25 x 40 punkta net (~17 x 15 km) úr HARMONIE (DMI) frá Open-Meteo. Sótt á 3 klst. fresti
# (um 8.000 punktafyrirspurnir á dag, undir ókeypis mörkum Open-Meteo).
GRID = {"lat0": 63.1, "dlat": 0.15, "nlat": 25, "lon0": -24.9, "dlon": 0.3, "nlon": 40}
GRID_MAX_AGE = 3 * 3600
# Hver breyta er geymd sem eitt bæti á punkt (255 = vantar): gildi = (bæti - offset) / scale
GRID_VARS = {
    "temperature_2m": ("hiti", 2, 100),       # °C, 0,5° nákvæmni, -50..+77
    "precipitation": ("urkoma", 10, 0),       # mm/klst, 0,1 mm, 0..25,4
    "wind_speed_10m": ("vindur", 4, 0),       # m/s, 0,25 m/s, 0..63,5
    "wind_direction_10m": ("att", 0.7, 0),    # gráður, ~1,4° nákvæmni
    "cloud_cover": ("sky", 2, 0),             # %, 0..100
}


def grid_points():
    lats, lons = [], []
    for i in range(GRID["nlat"]):
        for k in range(GRID["nlon"]):
            lats.append(f"{GRID['lat0'] + i * GRID['dlat']:.2f}")
            lons.append(f"{GRID['lon0'] + k * GRID['dlon']:.2f}")
    return lats, lons


def fetch_grid(out_dir):
    import base64
    path = os.path.join(out_dir, "net.json")
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
        age = time.time() - datetime.strptime(old["sott"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()
        if age < GRID_MAX_AGE and "models" in old:   # eldra snið (aðeins HARMONIE) er sótt aftur strax
            print(f"Spánet er {age / 60:.0f} mín. gamalt; ekki sótt aftur.")
            return
    except Exception:  # noqa: BLE001
        pass
    print("Sæki spánet (Open-Meteo)…")
    lats, lons = grid_points()
    # HARMONIE (2 km) fyrstu ~2–3 dagana, síðan ECMWF (9 km) út spátíma Veðurstofunnar (~10 dagar) – sama samsetning og í spáritinu.
    models = [("dmi_harmonie_arome_europe", "HARMONIE"), ("ecmwf_ifs", "ECMWF")]
    # Open-Meteo leyfir ~600 punkta á mínútu án endurgjalds, svo netið er sótt í tveimur hlutum með mínútu á milli.
    points = []
    half = (len(lats) + 1) // 2
    for n, (la, lo) in enumerate([(lats[:half], lons[:half]), (lats[half:], lons[half:])]):
        if n:
            time.sleep(65)
        body = urllib.parse.urlencode({
            "latitude": ",".join(la), "longitude": ",".join(lo),
            "hourly": ",".join(GRID_VARS), "wind_speed_unit": "ms", "forecast_days": 11,
            "models": ",".join(m for m, _ in models), "timezone": "GMT",
        }).encode()
        req = urllib.request.Request("https://api.open-meteo.com/v1/forecast", data=body,
                                     headers={**UA, "Content-Type": "application/x-www-form-urlencoded"})
        with urllib.request.urlopen(req, timeout=300) as r:
            points += json.loads(r.read().decode("utf-8"))
    times = points[0]["hourly"]["time"]
    now_h = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)

    def has(model, t):
        key = f"temperature_2m_{model}"
        return any(p["hourly"].get(key, [None] * (t + 1))[t] is not None for p in points[:60])

    # Velja ramma: HARMONIE á klukkustundar fresti þar sem það er til; síðan ECMWF á 3 klst. fresti
    # fyrstu 6 sólarhringana og 6 klst. fresti eftir það (eins og spátímar Veðurstofunnar gisna).
    frames_sel = []
    for t, ts in enumerate(times):
        dt = datetime.strptime(ts, "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc)
        if has(models[0][0], t):
            frames_sel.append((t, models[0]))
            continue
        lead = (dt - now_h).total_seconds() / 3600
        step = 3 if lead <= 144 else 6
        if dt.hour % step == 0 and has(models[1][0], t):
            frames_sel.append((t, models[1]))

    out = {"sott": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), **GRID,
           "times": [times[t] + "Z" for t, _ in frames_sel], "models": [name for _, (_, name) in frames_sel],
           "vars": {}, "scale": {}}
    for key, (name, scale, offset) in GRID_VARS.items():
        frames = []
        for t, (model, _) in frames_sel:
            col = f"{key}_{model}"
            b = bytearray()
            for p in points:
                v = p["hourly"][col][t]
                b.append(255 if v is None else max(0, min(254, round(v * scale + offset))))
            frames.append(base64.b64encode(bytes(b)).decode("ascii"))
        out["vars"][name] = frames
        out["scale"][name] = [scale, offset]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    n_h = sum(1 for _, (_, n) in frames_sel if n == "HARMONIE")
    print(f"  {len(points)} punktar, {len(frames_sel)} tímar ({n_h} HARMONIE, {len(frames_sel) - n_h} ECMWF), "
          f"til {out['times'][-1] if out['times'] else '—'}")


TALNINGAR_URL = ("https://gagnaveita.vegagerdin.is/geoserver/gis/ows?service=WFS&version=1.0.0&request=GetFeature"
                 "&outputFormat=application/json&typeName=gis:umf_talningar_stefnugreint&CQL_FILTER=")
SAGA_DAYS = 8   # dagurinn í dag + 7 dagar aftur (sami vikudagur í síðustu viku)


# ---------- Tjaldsvæði úr OpenStreetMap (ODbL) ----------
# Sótt einu sinni á dag. Borið saman við fyrri lista: ný svæði fá dagsetningu (merkt „Nýtt“ á síðunni)
# og svæði sem hverfa úr OpenStreetMap eru skráð í „horfin“.
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
            "https://overpass.private.coffee/api/interpreter"]
CAMP_QUERY = '[out:json][timeout:60];nwr["tourism"="camp_site"](63.2,-24.7,66.7,-13.2);out center tags;'


def fetch_campsites(out_dir, raw=None):
    """raw: áður sótt svar (til prófunar); annars sótt frá OpenStreetMap."""
    path = os.path.join(out_dir, "tjaldsvaedi.json")
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
    except Exception:  # noqa: BLE001
        old = None
    now = datetime.now(timezone.utc)
    if old and (now - datetime.strptime(old["sott"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).total_seconds() < 24 * 3600:
        return
    data = raw
    if data is None:
        print("Sæki tjaldsvæði (OpenStreetMap)…")
    body = urllib.parse.urlencode({"data": CAMP_QUERY}).encode()
    for url in (OVERPASS if data is None else []):   # þjónarnir eru stundum yfirhlaðnir; þá er reynt næsta, og annars á morgun
        try:
            req = urllib.request.Request(url, data=body, headers=UA)
            with urllib.request.urlopen(req, timeout=90) as r:
                data = json.loads(r.read().decode("utf-8"))
            break
        except Exception as e:  # noqa: BLE001
            print(f"  {url} svaraði ekki ({e})")
    if not data:
        print("  Tjaldsvæði ekki sótt núna; eldri listi heldur sér.")
        return

    def yes(v):
        return None if v is None else v in ("yes", "designated", "customers", "wlan", "free")

    sites = []
    for el in data.get("elements", []):
        t = el.get("tags", {})
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lon = el.get("lon") or el.get("center", {}).get("lon")
        if lat is None or lon is None:
            continue
        sites.append({
            "id": f"{el['type'][0]}{el['id']}",
            "nafn": t.get("name:is") or t.get("name") or t.get("name:en") or "Tjaldsvæði",
            "lat": round(lat, 5), "lon": round(lon, 5),
            "vefur": t.get("website") or t.get("contact:website") or t.get("url"),
            "simi": t.get("phone") or t.get("contact:phone"),
            "opid": t.get("opening_hours"),
            "gjald": yes(t.get("fee")), "salerni": yes(t.get("toilets")), "sturtur": yes(t.get("shower")),
            "vatn": yes(t.get("drinking_water")), "rafmagn": yes(t.get("power_supply")),
            "hjolhysi": yes(t.get("caravans")), "tjold": yes(t.get("tents")), "net": yes(t.get("internet_access")),
            "rekstur": t.get("operator"),
        })
    today = now.date().isoformat()
    nytt = dict(old.get("nytt", {})) if old else {}
    horfin = list(old.get("horfin", [])) if old else []
    if old:
        old_ids = {s["id"]: s for s in old["svaedi"]}
        new_ids = {s["id"] for s in sites}
        for s in sites:
            if s["id"] not in old_ids:
                nytt[s["id"]] = today
        for k, s in old_ids.items():
            if k not in new_ids:
                horfin.append({"id": k, "nafn": s["nafn"], "dags": today})
    cutoff = (now - timedelta(days=60)).date().isoformat()   # merkingar haldast í 60 daga
    nytt = {k: d for k, d in nytt.items() if d >= cutoff}
    horfin = [h for h in horfin if h["dags"] >= cutoff]
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"sott": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "svaedi": sites, "nytt": nytt, "horfin": horfin},
                  f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {len(sites)} tjaldsvæði" + (f", {sum(1 for d in nytt.values() if d == today)} ný, "
          f"{sum(1 for h in horfin if h['dags'] == today)} horfin" if old else ""))


_VI_BUILD = None


def vi_build_id():
    """Build-auðkenni nýja vefs Veðurstofunnar, sem þarf til að sækja gögn stöðvasíðna sem JSON."""
    global _VI_BUILD
    if _VI_BUILD is None:
        req = urllib.request.Request("https://www.vedur.is/vedur/athuganir/", headers=UA)
        with urllib.request.urlopen(req, timeout=60) as r:
            html = r.read().decode("utf-8", "replace")
        import re
        m = re.search(r'"buildId":"([^"]+)"', html)
        if not m:
            raise RuntimeError("fann ekki buildId á vedur.is")
        _VI_BUILD = m.group(1)
    return _VI_BUILD


def fetch_traffic_history(out_dir):
    """Umferð á klukkustund fyrir hvern teljara (allar stefnur) síðustu 8 daga, úr 10 mín. talningum Vegagerðarinnar.
    Til að hlífa Vegagerðinni er í hverri keyrslu aðeins sótt: síðustu ~2 klst., og í mesta lagi einn dagur sem vantar."""
    path = os.path.join(out_dir, "umferd_saga.json")
    try:
        with open(path, encoding="utf-8") as f:
            saga = json.load(f)
    except Exception:  # noqa: BLE001
        saga = {"ids": {}, "dagar": []}
    now = datetime.now(timezone.utc)
    today = now.date()
    keep = [(today - timedelta(days=i)).isoformat() for i in range(SAGA_DAYS)]

    def fetch_range(start, end):
        flt = f"DAGS > '{start:%Y-%m-%dT%H:%M:%SZ}' AND DAGS <= '{end:%Y-%m-%dT%H:%M:%SZ}'"
        return fetch_json(TALNINGAR_URL + urllib.parse.quote(flt)).get("features", [])

    def apply(rows, start, end):
        # Klukkustundir á bilinu eru endurreiknaðar frá grunni (ekki lagt við), svo skörun tvítelur ekki.
        buckets = {}
        for r in rows:
            p = r.get("properties", {})
            if p.get("STAERDARFLOKKUR", "all") != "all" or p.get("UMFERD") is None:
                continue
            t = datetime.strptime(p["DAGS"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc) - timedelta(minutes=1)
            buckets[(str(p["IDSTOD"]), t.date().isoformat(), t.hour)] = buckets.get((str(p["IDSTOD"]), t.date().isoformat(), t.hour), 0) + p["UMFERD"]
        h = start
        hours = []
        while h < end:
            hours.append((h.date().isoformat(), h.hour))
            h += timedelta(hours=1)
        for sid, days in saga["ids"].items():
            for d, hr in hours:
                if d in days:
                    days[d][hr] = None
        for (sid, d, hr), v in buckets.items():
            saga["ids"].setdefault(sid, {}).setdefault(d, [None] * 24)[hr] = v

    # 1) Einn dagur sem vantar (frá þeim elsta), sóttur í heilu lagi
    # Grafið notar sama dag fyrir viku og gærdaginn, svo þeir eru sóttir fyrst
    order = [keep[7], keep[1]] + [d for d in reversed(keep[2:7])]
    missing = [d for d in order if d not in saga["dagar"]]
    if missing:
        d = datetime.fromisoformat(missing[0]).replace(tzinfo=timezone.utc)
        print(f"Sæki umferðarsögu fyrir {missing[0]}…")
        apply(fetch_range(d, d + timedelta(days=1)), d, d + timedelta(days=1))
        saga["dagar"].append(missing[0])
    # 2) Síðustu 2 klst. (heilar klukkustundir), svo dagurinn í dag fyllist jafnóðum.
    #    Fyrsta keyrsla hvers dags sækir daginn frá miðnætti.
    start = now.replace(minute=0, second=0, microsecond=0) - timedelta(hours=2)
    if saga.get("idag") != today.isoformat():
        start = datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc)
        saga["idag"] = today.isoformat()
    apply(fetch_range(start, now), start, now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1))
    # Dagurinn í dag telst ekki „heill“; gamlir dagar eru felldir burt
    saga["dagar"] = [d for d in saga["dagar"] if d in keep and d != today.isoformat()]
    for sid in list(saga["ids"]):
        saga["ids"][sid] = {d: v for d, v in saga["ids"][sid].items() if d in keep}
        if not saga["ids"][sid]:
            del saga["ids"][sid]
    saga["sott"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(saga, f, separators=(",", ":"))
    print(f"  saga: {len(saga['ids'])} teljarar, heilir dagar: {len(saga['dagar'])}/{SAGA_DAYS - 1}")


def fetch_traffic(out_dir, now, segs, names):
    """Umferðartalningar Vegagerðarinnar: bílar síðustu 15 mín., meðalhraði, í dag og síðustu 7 daga.
    Stefnur sama talningastaðar eru sameinaðar í einn punkt."""
    print("Sæki umferð…")
    raw = fetch_json(UMFERD_URL)
    groups = {}
    for feat in raw.get("features", []):
        g, p = feat.get("geometry"), feat.get("properties", {})
        if not g or not p.get("NAFN"):
            continue
        lon, lat = g["coordinates"][:2]
        # Stefnur sama staðar liggja nokkrum metrum hvor frá annarri: sameinað eftir nafni og ~300 m hnitaramma
        key = (p["NAFN"].strip(), round(lat * 300), round(lon * 150))
        grp = groups.setdefault(key, {"nafn": p["NAFN"].strip(), "lat": round(lat, 5), "lon": round(lon, 5), "timi": None, "att": [], "ids": []})
        if p.get("IDSTOD") is not None and p["IDSTOD"] not in grp["ids"]:
            grp["ids"].append(p["IDSTOD"])
        # Teljari sem hefur ekki sent gögn síðustu 2 klst. telst óvirkur: 15 mín. tölur hans eru ekki sýndar sem „núna“
        timi = p.get("DAGS_SIDUSTUGAGNA")
        try:
            fresh = (datetime.now(timezone.utc) - datetime.strptime(timi, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).total_seconds() < 7200
        except Exception:  # noqa: BLE001
            fresh = False
        if fresh and (grp["timi"] is None or timi > grp["timi"]):
            grp["timi"] = timi
        grp["att"].append({
            "stefna": p.get("STEFNA"), "m15": p.get("UMF_15MIN") if fresh else None, "hradi": p.get("MEDALHRADI_15MIN") if fresh else None,
            "idag": p.get("UMF_I_DAG") if fresh else None, "dagar": [p.get(f"UMF_DAGUR{i}") for i in range(1, 8)], "virkur": fresh,
        })
    out = []
    for grp in groups.values():
        m15 = [a["m15"] for a in grp["att"] if a["m15"] is not None]
        grp["klst"] = sum(m15) * 4 if m15 else None   # bílar á klukkustund (allar stefnur), út frá síðustu 15 mín.
        out.append(grp)

    # Hver talningastaður er tengdur við næsta vegkafla (innan 400 m) svo hægt sé að lita veginn.
    def xy(lon, lat):
        return lon * 111320 * math.cos(math.radians(65)), lat * 110540

    def dist_to_line(px, py, pts):
        best = float("inf")
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            dx, dy = bx - ax, by - ay
            n = dx * dx + dy * dy or 1e-9
            t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / n))
            ex, ey = ax + t * dx - px, ay + t * dy - py
            best = min(best, ex * ex + ey * ey)
        return math.sqrt(best)

    seg_xy = {k: [[xy(*p) for p in line] for line in s["lines"]] for k, s in segs.items()}
    by_seg = {}
    for grp in out:
        px, py = xy(grp["lon"], grp["lat"])
        best_k, best_d = None, 400.0
        for k, lines in seg_xy.items():
            for line in lines:
                d = dist_to_line(px, py, line)
                if d < best_d:
                    best_k, best_d = k, d
        if best_k:
            by_seg.setdefault(best_k, []).append(grp)
    features = []
    for k, grps in by_seg.items():
        active = [g for g in grps if g["klst"] is not None]
        main = max(active, key=lambda g: g["klst"]) if active else grps[0]
        features.append({
            "type": "Feature",
            "geometry": {"type": "MultiLineString", "coordinates": segs[k]["lines"]},
            "properties": {"vegur": names.get(k) or "", "klst": main["klst"], "teljarar": grps},
        })
    with open(os.path.join(out_dir, "umferd.json"), "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "sott": now, "features": features}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {len(out)} talningastaðir, {sum(len(g) for g in by_seg.values())} tengdir við {len(features)} vegkafla")


def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "data"
    os.makedirs(out_dir, exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    try:
        fetch_grid(out_dir)
    except Exception as e:  # noqa: BLE001
        print(f"  Spánet mistókst: {e}")
    try:
        fetch_campsites(out_dir)
    except Exception as e:  # noqa: BLE001
        print(f"  Tjaldsvæði mistókust: {e}")

    # Vörn: ef færð var sótt fyrir minna en 10 mín. er ekki sótt aftur, svo tíðar ræsingar
    # (t.d. utan frá) auki ekki álag á Vegagerðina.
    try:
        with open(os.path.join(out_dir, "faerd.json"), encoding="utf-8") as f:
            prev = json.load(f).get("sott")
        age = time.time() - datetime.strptime(prev, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()
        if age < 600:
            print(f"Færð og vegaveður sótt fyrir {age / 60:.0f} mín.; ekki sótt aftur.")
            return
    except Exception:  # noqa: BLE001
        pass

    segs = road_geometry(out_dir)
    print("Sæki færð…")
    faerd = fetch_json(FAERD_URL)
    features = []
    for c in faerd:
        key = str(int(c["IdButur"]))
        seg = segs.get(key)
        if not seg:
            continue
        features.append({
            "type": "Feature",
            "geometry": {"type": "MultiLineString", "coordinates": seg["lines"]},
            "properties": {
                "nafn": c.get("FulltNafnButs") or c.get("StuttNafnButs"),
                "astand": c.get("AstandYfirbord"),
                "lysing": c.get("AstandLysing"),
                "vidbot": c.get("AstandVidbotaruppl"),
                "skrad": c.get("DagsSkrad"),
                "vegnr": seg.get("vegnr"),
                "_id": key,
            },
        })

    print("Sæki vegaveður…")
    stations = []
    for s in fetch_json(VEDUR_URL):
        if s.get("Breidd") is None or s.get("Lengd") is None:
            continue
        r1 = lambda v: None if v is None else round(v, 1)  # noqa: E731
        stations.append({
            "nr": s.get("Nr"), "nafn": s.get("Nafn"), "lat": round(s["Breidd"], 4), "lon": round(s["Lengd"], 4),
            "haed": s.get("Haed"), "timi": s.get("Dags"), "att": s.get("Vindatt"), "attTxt": s.get("VindattAsc"),
            "vindur": r1(s.get("Vindhradi")), "hvida": r1(s.get("Vindhvida")), "hiti": r1(s.get("Hiti")),
            "veghiti": r1(s.get("Veghiti")), "raki": r1(s.get("Raki")),
            "umf10": s.get("Umf10Min"), "umfSum": s.get("UmfSum"),   # bílar síðustu 10 mín. / það sem af er degi
            "butar": [str(int(s[k])) for k in ("IdButur1", "IdButur2") if s.get(k)],
            "vi": s.get("Nr_Vedurstofa"),
        })
    with open(os.path.join(out_dir, "vegavedur.json"), "w", encoding="utf-8") as f:
        json.dump({"sott": now, "stodvar": stations}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {len(stations)} veðurstöðvar")

    # Saga vegaveðurs: ein mæling á klukkustund fyrir hverja stöð, síðustu 3 sólarhringa.
    # Vegagerðin birtir aðeins nýjustu mælingu, svo sagan er byggð upp hér, keyrslu fyrir keyrslu.
    try:
        spath = os.path.join(out_dir, "vegavedur_saga.json")
        try:
            with open(spath, encoding="utf-8") as f:
                vsaga = json.load(f)
        except Exception:  # noqa: BLE001
            vsaga = {"st": {}}
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=72)).strftime("%Y-%m-%dT%H")
        for st in stations:
            try:
                t = datetime.strptime(st["timi"], "%d.%m.%Y %H:%M:%S")
            except Exception:  # noqa: BLE001
                continue
            hour = t.strftime("%Y-%m-%dT%H")   # íslenskur tími = UTC
            vsaga["st"].setdefault(str(st["nr"]), {})[hour] = [st["hiti"], st["veghiti"], st["vindur"], st["hvida"]]
        # Fyrri dagar: Vegagerðin geymir ekki eldri mælingar, en Veðurstofan birtir klukkutímamælingar síðustu
        # 4 daga fyrir stöðvar í sínu kerfi. Sótt einu sinni fyrir hverja stöð (allt að 90 í keyrslu).
        done = set(vsaga.get("vi_sott", []))
        todo = [st for st in stations if st.get("vi") and str(st["nr"]) not in done][:90]
        if todo:
            build = vi_build_id()
            for st in todo:
                try:
                    data = fetch_json(f"https://www.vedur.is/_next/data/{build}/is/vedur/athuganir/{st['vi']}.json?stationId={st['vi']}", tries=1)
                    hc = data.get("pageProps", {}).get("highchartData", {})
                    rec = vsaga["st"].setdefault(str(st["nr"]), {})
                    for p in hc.get("previousDays", []) + hc.get("today", []):
                        hour = str(p.get("time", ""))[:13]
                        if len(hour) == 13 and hour not in rec:   # eigin skráningar (með veghita) ganga fyrir
                            r1 = lambda v: None if v is None else round(v, 1)  # noqa: E731
                            rec[hour] = [r1(p.get("temperature")), None, r1(p.get("windSpeed")), r1(p.get("maxWindGust"))]
                    done.add(str(st["nr"]))
                except Exception as e:  # noqa: BLE001
                    print(f"  saga Veðurstofu fyrir {st['nafn']} mistókst: {e}")
                    if "404" in str(e):
                        done.add(str(st["nr"]))   # stöð sem Veðurstofan sýnir ekki: ekki reynt aftur
            vsaga["vi_sott"] = sorted(done)
            print(f"  saga frá Veðurstofu: {len(done)} stöðvar komnar")
        for nr in list(vsaga["st"]):
            vsaga["st"][nr] = {h: v for h, v in vsaga["st"][nr].items() if h >= cutoff}
            if not vsaga["st"][nr]:
                del vsaga["st"][nr]
        vsaga["sott"] = now
        with open(spath, "w", encoding="utf-8") as f:
            json.dump(vsaga, f, separators=(",", ":"))
        print(f"  vegaveðurssaga: {len(vsaga['st'])} stöðvar")
    except Exception as e:  # noqa: BLE001
        print(f"  Vegaveðurssaga mistókst: {e}")

    # Veðurstöðvar Vegagerðarinnar tengdar við vegkafla færðar: beint (IdButur) eða næsti kafli innan 1,5 km.
    by_seg = {}
    for st in stations:
        keys = [k for k in st["butar"] if k in segs]
        if not keys:
            px, py = st["lon"] * 111320 * math.cos(math.radians(65)), st["lat"] * 110540
            best_k, best_d = None, 1500.0 ** 2
            for k, seg in segs.items():
                for line in seg["lines"]:
                    for lon, lat in line:
                        d = (lon * 111320 * math.cos(math.radians(65)) - px) ** 2 + (lat * 110540 - py) ** 2
                        if d < best_d:
                            best_k, best_d = k, d
            keys = [best_k] if best_k else []
        for k in keys:
            by_seg.setdefault(k, []).append({kk: st[kk] for kk in ("nr", "nafn", "lat", "lon", "haed", "timi", "att", "attTxt", "vindur", "hvida", "hiti", "veghiti", "umf10", "umfSum")})
    n_linked = 0
    for feat in features:
        k = feat["properties"].pop("_id", None)
        if k in by_seg:
            feat["properties"]["vedur"] = by_seg[k]
            n_linked += 1
    with open(os.path.join(out_dir, "faerd.json"), "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "sott": now, "features": features}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {len(features)} vegakaflar með færð, {n_linked} með veðurstöð")

    try:
        names = {str(int(c["IdButur"])): c.get("FulltNafnButs") or c.get("StuttNafnButs") for c in faerd}
        fetch_traffic(out_dir, now, segs, names)
    except Exception as e:  # noqa: BLE001
        print(f"  Umferð mistókst: {e}")
    try:
        fetch_traffic_history(out_dir)
    except Exception as e:  # noqa: BLE001
        print(f"  Umferðarsaga mistókst: {e}")


if __name__ == "__main__":
    main()
