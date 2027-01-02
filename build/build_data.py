import json
import math
import sys
import time
import urllib.request
from datetime import date, timedelta
from pathlib import Path

HERE = Path(__file__).parent
OUT = Path(sys.argv[1])
AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1"
STATES = "CO,UT,CA,NV,WY,MT,ID,NM,WA"
FIRST_SEASON = 2006
LAST_SEASON = 2025
CLIM_START = (11, 20)
CLIM_DAYS = 199  # through June 6, the latest projected closing date
TODAY = date.today()


def get(url):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return json.load(r)
        except Exception as e:
            print("retry", attempt, url[:90], e, file=sys.stderr)
            time.sleep(2 + attempt * 3)
    raise RuntimeError(url)


def km(a, b, c, d):
    p = math.pi / 180
    x = (d - b) * p * math.cos((a + c) * p / 2)
    y = (c - a) * p
    return 6371 * math.hypot(x, y)


def pick_station(resort, stations, radius=35):
    mid = (resort["base"] + resort["top"]) / 2
    best = None
    for s in stations:
        dist = km(resort["lat"], resort["lon"], s["latitude"], s["longitude"])
        if dist > radius or s["beginDate"] > "2006-10-01" or not s["endDate"].startswith("2100"):
            continue
        cost = dist + abs(s["elevation"] - mid) / 250
        if best is None or cost < best[0]:
            best = (cost, s, dist)
    return best or pick_station(resort, stations, radius * 2)


def series(triplet, begin, end):
    url = f"{AWDB}/data?stationTriplets={triplet}&elements=WTEQ,SNWD&duration=DAILY&beginDate={begin}&endDate={end}&periodRef=END&centralTendencyType=NONE&returnFlags=false"
    data = get(url)[0]["data"]
    return {e["stationElement"]["elementCode"]: {v["date"]: v.get("value") for v in e["values"]} for e in data}


def new_snow(swe, depth, day, ratio):
    prev = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
    a, b = swe.get(prev), swe.get(day)
    da, db = depth.get(prev), depth.get(day)
    if None in (a, b, da, db):
        return None
    if b <= a or db < da - 1:
        return 0.0
    return min((b - a) * ratio, 36.0)


def season_days(season):
    start = date(season, *CLIM_START)
    return [start + timedelta(days=i) for i in range(CLIM_DAYS)]


def climatology(swe, depth, ratio):
    snow = [[] for _ in range(CLIM_DAYS)]
    base = [[] for _ in range(CLIM_DAYS)]
    for season in range(FIRST_SEASON, LAST_SEASON + 1):
        for i, d in enumerate(season_days(season)):
            key = d.isoformat()
            n = new_snow(swe, depth, key, ratio)
            if n is not None:
                snow[i].append(n)
            if depth.get(key) is not None:
                base[i].append(depth[key])
    rows = []
    for i in range(CLIM_DAYS):
        lo, hi = max(0, i - 3), min(CLIM_DAYS, i + 4)
        pool = [v for j in range(lo, hi) for v in snow[j]]
        depths = sorted(v for j in range(lo, hi) for v in base[j])
        mean = sum(pool) / len(pool) if pool else 0
        pow6 = sum(1 for v in pool if v >= 6) / len(pool) if pool else 0
        med = depths[len(depths) // 2] if depths else 0
        rows.append([round(mean, 2), round(pow6, 3), round(med)])
    return rows


def season_totals(swe, depth, ratio):
    out = []
    for season in range(FIRST_SEASON, LAST_SEASON + 1):
        vals = [new_snow(swe, depth, d.isoformat(), ratio) for d in season_days(season)]
        out.append(round(sum(v for v in vals if v)))
    return out


def forecast(resort):
    mid_m = round((resort["base"] + resort["top"]) / 2 * 0.3048)
    url = (
        "https://api.open-meteo.com/v1/forecast?"
        f"latitude={resort['lat']}&longitude={resort['lon']}&elevation={mid_m}"
        "&daily=snowfall_sum,temperature_2m_max,temperature_2m_min"
        "&forecast_days=16&timezone=auto&temperature_unit=fahrenheit&precipitation_unit=inch"
    )
    d = get(url)["daily"]
    return [[t, round(s or 0, 1), round(hi), round(lo)] for t, s, hi, lo in zip(d["time"], d["snowfall_sum"], d["temperature_2m_max"], d["temperature_2m_min"])]


def current_depth(triplet):
    s = series(triplet, (TODAY - timedelta(days=10)).isoformat(), TODAY.isoformat())
    vals = [(k, v) for k, v in sorted(s.get("SNWD", {}).items()) if v is not None]
    return vals[-1] if vals else None


def main():
    resorts = json.loads((HERE / "resorts.json").read_text())
    stations = [s for s in get(f"{AWDB}/stations?networkCds=SNTL&stateCds={STATES}&returnStationElements=false") if s["networkCode"] == "SNTL"]
    out = []
    for r in resorts:
        cost, st, dist = pick_station(r, stations)
        ratio = 10 if r["state"] in ("CA", "WA") else 12
        s = series(st["stationTriplet"], f"{FIRST_SEASON}-10-01", f"{LAST_SEASON + 1}-06-15")
        swe, depth = s.get("WTEQ", {}), s.get("SNWD", {})
        rec = dict(r)
        rec["station"] = {"id": st["stationTriplet"], "name": st["name"], "elev": round(st["elevation"]), "km": round(dist, 1)}
        rec["clim"] = climatology(swe, depth, ratio)
        rec["totals"] = season_totals(swe, depth, ratio)
        rec["now"] = current_depth(st["stationTriplet"])
        rec["fc"] = forecast(r)
        print(r["name"], st["name"], round(dist, 1), "km", "avg", round(sum(rec["totals"]) / len(rec["totals"])), "in", "now", rec["now"], file=sys.stderr)
        out.append(rec)
        time.sleep(0.3)
    payload = {"generated": TODAY.isoformat(), "climStart": f"{CLIM_START[0]:02d}-{CLIM_START[1]:02d}", "seasons": [FIRST_SEASON, LAST_SEASON], "resorts": out}
    OUT.write_text("window.SKIIP_DATA=" + json.dumps(payload, separators=(",", ":")) + ";\n")


main()
