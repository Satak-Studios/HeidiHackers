"""Fetch ALL Open Charge Map records for India, with Hyderabad flagged as the focus area.
Usage:  OCM_API_KEY=xxxx python scripts/fetch_ocm_india.py [--opendata]
Writes: data/raw/ocm_india.json    (full response + retrieval time)
        data/stations_india_ocm.csv (one row per connector; same columns as stations.csv + state, town, focus)
--opendata asks OCM for records with an open-data licence only. Decide as a team and check OCM's
terms and attribution rules before showing the data. OCM positions are contributor-submitted,
so treat nationwide points as approximate; coverage differs a lot between states.
Tip: for repeated bulk pulls OCM prefers its data export over many API calls."""
import csv, json, os, sys, datetime as dt
from pathlib import Path
import requests

HYD = (17.20, 78.20, 17.65, 78.70)    # south, west, north, east: the focus area
DATA = Path(__file__).resolve().parents[1] / "data"
key = os.environ.get("OCM_API_KEY")
if not key:
    raise SystemExit("Set the OCM_API_KEY environment variable first.")

params = {"output": "json", "countrycode": "IN", "maxresults": 50000, "compact": "false", "verbose": "false"}
if "--opendata" in sys.argv:
    params["opendata"] = "true"
r = requests.get("https://api.openchargemap.io/v3/poi", params=params, headers={"X-API-Key": key}, timeout=300)
r.raise_for_status()
data = r.json()
retrieved = dt.datetime.now(dt.timezone.utc).isoformat()
(DATA / "raw").mkdir(parents=True, exist_ok=True)
(DATA / "raw/ocm_india.json").write_text(json.dumps({"retrieved_at": retrieved, "params": params, "data": data}),
                                         encoding="utf-8")


def g(d, *path):
    for p in path:
        d = d.get(p) if isinstance(d, dict) else None
    return d


cols = ["station_id", "station_name", "latitude", "longitude", "operator", "address", "connector_type",
        "rated_power_kw", "quantity", "access_restrictions", "source_name", "source_url", "retrieval_date",
        "last_verified_date", "operational_status", "coordinate_quality", "data_kind", "state", "town", "focus"]
rows = []
for p in data:
    la, lo = g(p, "AddressInfo", "Latitude"), g(p, "AddressInfo", "Longitude")
    if la is None or lo is None:
        continue
    focus = "hyderabad" if HYD[0] <= la <= HYD[2] and HYD[1] <= lo <= HYD[3] else "india"
    for c in (p.get("Connections") or [{}]):
        rows.append({
            "station_id": f"OCM-{p.get('ID')}", "station_name": g(p, "AddressInfo", "Title"),
            "latitude": la, "longitude": lo, "operator": g(p, "OperatorInfo", "Title"),
            "address": g(p, "AddressInfo", "AddressLine1"), "connector_type": g(c, "ConnectionType", "Title"),
            "rated_power_kw": c.get("PowerKW"), "quantity": c.get("Quantity"),
            "access_restrictions": g(p, "UsageType", "Title"),
            "source_name": "Open Charge Map" + (f" / {g(p, 'DataProvider', 'Title')}" if g(p, "DataProvider", "Title") else ""),
            "source_url": f"https://openchargemap.org/site/poi/details/{p.get('ID')}",
            "retrieval_date": retrieved, "last_verified_date": p.get("DateLastVerified"),
            "operational_status": g(p, "StatusType", "Title"), "coordinate_quality": "", "data_kind": "ocm_record",
            "state": g(p, "AddressInfo", "StateOrProvince"), "town": g(p, "AddressInfo", "Town"), "focus": focus})
with (DATA / "stations_india_ocm.csv").open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=cols)
    w.writeheader(); w.writerows(rows)
hy = len({x["station_id"] for x in rows if x["focus"] == "hyderabad"})
print(f"{len(data)} India stations, {len(rows)} connector rows saved ({hy} stations in the Hyderabad focus area).")
