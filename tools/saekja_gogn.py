"""Sækir færð á vegum og vegaveður frá Vegagerðinni og vistar sem þjappaðar JSON-skrár í data/.

Vegagerðin leyfir ekki að vafrar sæki gögnin beint af annarri vefsíðu, svo þessi skrifta keyrir
á GitHub (sjá .github/workflows/sida.yml) á um 15 mínútna fresti og birtir niðurstöðuna með síðunni.
Gögn: Vegagerðin, CC BY 4.0. Notar aðeins staðalsafn Python.

Keyrsla: python tools/saekja_gogn.py [úttaksmappa]   (sjálfgefið: data)
"""
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone

UA = {"User-Agent": "vedur-kort/1.0 (opid hobbyverkefni; ein fyrirspurn a ~15 min)"}
GEOMETRY_URL = ("https://gagnaveita.vegagerdin.is/geoserver/gis/ows?service=WFS&version=1.0.0"
                "&request=GetFeature&typeName=gis:umferdinferlar2022_1&srsName=EPSG:4326&outputFormat=application/json")
FAERD_URL = "https://gagnaveita.vegagerdin.is/api/faerd2017_1"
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


def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "data"
    os.makedirs(out_dir, exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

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
            },
        })
    with open(os.path.join(out_dir, "faerd.json"), "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "sott": now, "features": features}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {len(features)} vegakaflar með færð")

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
        })
    with open(os.path.join(out_dir, "vegavedur.json"), "w", encoding="utf-8") as f:
        json.dump({"sott": now, "stodvar": stations}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {len(stations)} veðurstöðvar")


if __name__ == "__main__":
    main()
