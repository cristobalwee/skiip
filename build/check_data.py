"""Stop a bad download from replacing good snow data.

Usage: python3 build/check_data.py new-data.js current-data.js
"""
import json
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).parent
MAX_STALE_STATIONS = 3


def load(path):
    text = Path(path).read_text().strip()
    return json.loads(text.removeprefix("window.SKIIP_DATA=").removesuffix(";"))


def within(value, low, high):
    return isinstance(value, (int, float)) and low <= value <= high


def age(day, today):
    return (today - date.fromisoformat(day)).days


def problems(new, old, expected, today):
    found = []
    if abs(age(new["generated"], today)) > 1:
        found.append(f"data is dated {new['generated']}")
    if [r["id"] for r in new["resorts"]] != expected:
        found.append("resorts do not match resorts.json")
    stations = {r["id"]: r["station"]["id"] for r in old["resorts"]}
    days = {len(r["clim"]) for r in old["resorts"]}
    stale = []
    for r in new["resorts"]:
        name = r["name"]
        if stations.get(r["id"], r["station"]["id"]) != r["station"]["id"]:
            found.append(f"{name}: snow station changed to {r['station']['name']}; review it and rebuild by hand")
        if len(r["clim"]) not in days:
            found.append(f"{name}: snow history covers {len(r['clim'])} days")
        if not all(within(s, 0, 15) and within(p, 0, 1) and within(b, 0, 400) for s, p, b in r["clim"]):
            found.append(f"{name}: snow history is out of range")
        if not any(b for _, _, b in r["clim"]):
            found.append(f"{name}: snow history is empty")
        if len(r["fc"]) != 16 or abs(age(r["fc"][0][0], today)) > 1:
            found.append(f"{name}: forecast is incomplete or out of date")
        if not all(within(s, 0, 80) and within(hi, -60, 100) and within(lo, -60, 100) for _, s, hi, lo in r["fc"]):
            found.append(f"{name}: forecast is out of range")
        if not r["now"] or age(r["now"][0], today) > 4:
            stale.append(name)
        elif not within(r["now"][1], 0, 400):
            found.append(f"{name}: snow depth is {r['now'][1]} inches")
    # Single stations drop out now and then; many at once means the source is down.
    if len(stale) > MAX_STALE_STATIONS:
        found.append(f"no recent snow depth for {', '.join(stale)}")
    elif stale:
        print(f"No recent snow depth for {', '.join(stale)}")
    return found


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    expected = [r["id"] for r in json.loads((HERE / "resorts.json").read_text())]
    found = problems(load(sys.argv[1]), load(sys.argv[2]), expected, date.today())
    if found:
        sys.exit("Data check failed:\n- " + "\n- ".join(found))
    print("Data check passed")
