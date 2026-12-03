"""Fetch Hyderabad charging stations from Open Charge Map and save locally.
Usage:  OCM_API_KEY=xxxx python scripts/fetch_ocm.py
Writes: data/raw/ocm_hyderabad.json (full response + retrieval time)
        data/stations.csv           (one row per connector; blanks stay blank)
Edit CITY below to reuse for another city."""
import csv, json, os, datetime as dt
from pathlib import Path
import requests

CITY = {
    "name": "hyderabad",
    "boundingbox": "(17.65,78.20),(17.20,78.70)",   # (top-left),(bottom-right) - check on a map
}
DATA = Path(__file__).resolve().parents[1] / "data"
key = os.environ.get("OCM_API_KEY")
if not key:
    raise SystemExit("Set the OCM_API_KEY environment variable first.")

params = {"output": "json", "countrycode": "IN", "boundingbox": CITY["boundingbox"],
          "maxresults": 5000, "compact": "false", "verbose": "false"}
r = requests.get("https://api.openchargemap.io/v3/poi", params=params,
                 headers={"X-API-Key": key}, timeout=90)
r.raise_for_status()
data = r.json()
retrieved = dt.datetime.now(dt.timezone.utc).isoformat()

(DATA / "raw").mkdir(exist_ok=True)
(DATA / f"raw/ocm_{CITY['name']}.json").write_text(
    json.dumps({"retrieved_at": retrieved, "params": params, "data": data}), encoding="utf-8")


def g(d, *path):
    for p in path:
        d = d.get(p) if isinstance(d, dict) else None
    return d


cols = ["station_id", "station_name", "latitude", "longitude", "operator", "address",
        "connector_type", "rated_power_kw", "quantity", "access_restrictions",
        "source_name", "source_url", "retrieval_date", "last_verified_date",
        "operational_status", "coordinate_quality", "data_kind"]
rows = []
for p in data:
    for c in (p.get("Connections") or [{}]):
        rows.append({
            "station_id": f"OCM-{p.get('ID')}",
            "station_name": g(p, "AddressInfo", "Title"),
            "latitude": g(p, "AddressInfo", "Latitude"),
            "longitude": g(p, "AddressInfo", "Longitude"),
            "address": g(p, "AddressInfo", "AddressLine1"),
            "operator": g(p, "OperatorInfo", "Title"),
            "connector_type": g(c, "ConnectionType", "Title"),
            "rated_power_kw": c.get("PowerKW"),
            "quantity": c.get("Quantity"),
            "access_restrictions": g(p, "UsageType", "Title"),
            "source_name": "Open Charge Map" + (f" / {g(p, 'DataProvider', 'Title')}" if g(p, "DataProvider", "Title") else ""),
            "source_url": f"https://openchargemap.org/site/poi/details/{p.get('ID')}",
            "retrieval_date": retrieved,
            "last_verified_date": p.get("DateLastVerified"),
            "operational_status": g(p, "StatusType", "Title"),
            "coordinate_quality": "",          # unknown: OCM does not say how a point was obtained
            "data_kind": "ocm_record",
        })
with (DATA / "stations.csv").open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=cols)
    w.writeheader(); w.writerows(rows)
print(f"{len(data)} stations, {len(rows)} connector rows saved. Open data/raw/*.json to inspect.")
