"""Fetch Hyderabad charging stations from OpenStreetMap (Overpass API).
Usage:  python scripts/fetch_osm.py          (no API key needed)
Writes: data/raw/osm_hyderabad.json   (full response + retrieval time)
        data/stations_osm.csv         (same columns as stations.csv; one row per socket type)
Data licence: ODbL. Credit "OpenStreetMap contributors" wherever it is shown.
Edit CITY to reuse for another city. Blanks stay blank; nothing is guessed."""
import csv, json, re, datetime as dt
from pathlib import Path
import requests

CITY = {"name": "hyderabad", "bbox": (17.20, 78.20, 17.65, 78.70)}  # south, west, north, east
DATA = Path(__file__).resolve().parents[1] / "data"
ENDPOINTS = ["https://overpass-api.de/api/interpreter",
             "https://overpass.kumi.systems/api/interpreter"]

SOCKETS = {"type2": "Type 2", "type2_combo": "CCS (Type 2)", "type2_cable": "Type 2 (Tethered Connector)",
           "chademo": "CHAdeMO", "type1": "Type 1 (J1772)", "type1_combo": "CCS (Type 1)",
           "schuko": "Schuko", "tesla_supercharger": "Tesla Supercharger", "gb_t": "GB/T",
           "tesla_destination": "Tesla Destination"}

COLS = ["station_id", "station_name", "latitude", "longitude", "operator", "address",
        "connector_type", "rated_power_kw", "quantity", "access_restrictions",
        "source_name", "source_url", "retrieval_date", "last_verified_date",
        "operational_status", "coordinate_quality", "data_kind"]


def query():
    s, w, n, e = CITY["bbox"]
    return (f'[out:json][timeout:90];(node["amenity"="charging_station"]({s},{w},{n},{e});'
            f'way["amenity"="charging_station"]({s},{w},{n},{e}););out center tags meta;')


def num(text):
    m = re.search(r"\d+(?:\.\d+)?", str(text or ""))
    return float(m.group()) if m else ""


def address(t):
    if t.get("addr:full"):
        return t["addr:full"]
    parts = [t.get(k) for k in ("addr:housenumber", "addr:street", "addr:suburb", "addr:city") if t.get(k)]
    return ", ".join(parts)


def rows_for(el, retrieved):
    t = el.get("tags", {})
    lat = el.get("lat") or (el.get("center") or {}).get("lat")
    lon = el.get("lon") or (el.get("center") or {}).get("lon")
    if lat is None or lon is None:
        return []
    kind = el["type"]
    base = {
        "station_id": f"OSM-{kind}-{el['id']}",
        "station_name": t.get("name") or t.get("brand") or t.get("operator") or "(unnamed)",
        "latitude": lat, "longitude": lon,
        "operator": t.get("operator") or t.get("brand") or "",
        "address": address(t),
        "access_restrictions": t.get("access", ""),
        "source_name": "OpenStreetMap contributors (ODbL)",
        "source_url": f"https://www.openstreetmap.org/{kind}/{el['id']}",
        "retrieval_date": retrieved,
        "last_verified_date": t.get("check_date", ""),  # OSM has no verification date; only if tagged
        "operational_status": "Unknown",                 # OSM does not carry live status
        "coordinate_quality": "",                        # team decision, as for OCM
        "data_kind": "osm_record",
    }
    out = []
    for k, v in t.items():
        parts = k.split(":")
        if len(parts) == 2 and parts[0] == "socket" and v not in ("no", ""):
            out.append({**base, "connector_type": SOCKETS.get(parts[1], parts[1]),
                        "rated_power_kw": num(t.get(f"socket:{parts[1]}:output")),
                        "quantity": int(v) if v.isdigit() else ""})
    if not out:
        out.append({**base, "connector_type": "Unknown", "rated_power_kw": "",
                    "quantity": int(t["capacity"]) if str(t.get("capacity", "")).isdigit() else ""})
    return out


def main():
    resp = None
    for url in ENDPOINTS:
        try:
            resp = requests.post(url, data={"data": query()}, timeout=120,
                                 headers={"User-Agent": "ShakthiNav-student-project/1.0"})
            resp.raise_for_status()
            break
        except requests.RequestException as err:
            print(f"{url} failed: {err}")
            resp = None
    if resp is None:
        raise SystemExit("All Overpass servers failed. Try again in a few minutes.")
    data = resp.json()
    retrieved = dt.datetime.now(dt.timezone.utc).isoformat()
    (DATA / "raw").mkdir(parents=True, exist_ok=True)
    (DATA / f"raw/osm_{CITY['name']}.json").write_text(
        json.dumps({"retrieved_at": retrieved, "query": query(), "data": data}), encoding="utf-8")
    rows = [r for el in data.get("elements", []) for r in rows_for(el, retrieved)]
    with (DATA / "stations_osm.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader(); w.writerows(rows)
    print(f"{len(data.get('elements', []))} stations, {len(rows)} rows saved to data/stations_osm.csv")


if __name__ == "__main__":
    main()
