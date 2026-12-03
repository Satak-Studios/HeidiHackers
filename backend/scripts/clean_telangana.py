"""Clean the Telangana government EV charging station list (April 2024) into the ShakthiNav station schema.
Usage:  python scripts/clean_telangana.py [path_to_csv]
Default input: data/raw/EV_Charging_stations_details_April_2024.csv
Writes: data/stations_tgov.csv           (cleaned rows, same columns as stations.csv + a few extras)
        data/stations_tgov_rejected.csv  (rows with no usable coordinates, with the reason)
Nothing is guessed: connector type, power, quantity, status and verification date stay blank/Unknown
because the source does not give them. Coordinates in degrees-minutes are converted and flagged."""
import re, sys, datetime as dt
from pathlib import Path
import pandas as pd

DATA = Path(__file__).resolve().parents[1] / "data"
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else DATA / "raw/EV_Charging_stations_details_April_2024.csv"
SOURCE_NAME = "Telangana Government open data: EV charging stations (April 2024)"
SOURCE_URL = ""            # TODO: paste the dataset page URL from the Telangana portal
DATA_AS_OF = "2024-04"
LAT_RANGE, LON_RANGE = (15.5, 20.0), (77.0, 82.0)   # Telangana plus margin

COLS = ["station_id", "station_name", "latitude", "longitude", "operator", "address", "connector_type",
        "rated_power_kw", "quantity", "access_restrictions", "source_name", "source_url", "retrieval_date",
        "last_verified_date", "operational_status", "coordinate_quality", "data_kind",
        "district", "operator_raw", "coord_parse", "colocated_with", "data_as_of"]


def to_deg(text):
    """Return (value, how) or (None, reason). Handles 17.5, '17.5,', 17°20'43.5, 17°24.291'N."""
    s = re.sub(r"\s+", "", str(text)).strip(",")
    if s in ("", "nan"):
        return None, "missing"
    m = re.fullmatch(r"(-?\d+(?:\.\d+)?)['\"]?([NSEW]?)", s, re.I)
    if m:
        v = float(m.group(1))
        return (-v if m.group(2).upper() in ("S", "W") else v), "decimal"
    if "°" in s:
        n = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", s)]
        v = n[0] + (n[1] / 60 if len(n) > 1 else 0) + (n[2] / 3600 if len(n) > 2 else 0)
        return (-v if re.search(r"[SW]\s*$", s, re.I) else v), "dms_converted"
    return None, "unparseable"


def in_range(la, lo):
    return LAT_RANGE[0] <= la <= LAT_RANGE[1] and LON_RANGE[0] <= lo <= LON_RANGE[1]


def operator_key(o):
    o = re.sub(r"\s+", " ", str(o)).strip()
    u = re.sub(r"[^A-Z ]", "", o.upper())
    if u.startswith("TATA POWER"):
        return "Tata Power Company Limited"
    if u.startswith("FORTUM"):
        return "Fortum Charge and Drive India Pvt Ltd"
    return o


def main():
    d = pd.read_csv(SRC, dtype=str, keep_default_na=False)
    d.columns = ["sno", "name", "state", "district", "address", "lat", "lon", "owner"]
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    good, bad = [], []
    for r in d.itertuples():
        la, h1 = to_deg(r.lat)
        lo, h2 = to_deg(r.lon)
        if la is None or lo is None:
            bad.append({**r._asdict(), "reason": f"lat {h1 if la is None else 'ok'}, lon {h2 if lo is None else 'ok'}"})
            continue
        if not in_range(la, lo) and in_range(lo, la):      # swapped columns
            la, lo = lo, la; h1 += "+swapped"
        if not in_range(la, lo):
            bad.append({**r._asdict(), "reason": "outside Telangana range"}); continue
        good.append({
            "station_id": f"TGOV-{r.sno}", "station_name": re.sub(r"\s+", " ", r.name).strip(),
            "latitude": round(la, 7), "longitude": round(lo, 7), "operator": operator_key(r.owner),
            "address": re.sub(r"\s+", " ", r.address).strip(), "connector_type": "Unknown", "rated_power_kw": "",
            "quantity": "", "access_restrictions": "", "source_name": SOURCE_NAME, "source_url": SOURCE_URL,
            "retrieval_date": now, "last_verified_date": "", "operational_status": "Unknown",
            "coordinate_quality": "", "data_kind": "tgov_record", "district": r.district.strip(),
            "operator_raw": r.owner.strip(), "coord_parse": h1 if h1 == h2 else f"{h1}/{h2}",
            "colocated_with": "", "data_as_of": DATA_AS_OF})
    out = pd.DataFrame(good, columns=COLS)
    n0 = len(out)
    out = out.drop_duplicates(["station_name", "latitude", "longitude"]).reset_index(drop=True)
    key = out.latitude.round(5).astype(str) + "," + out.longitude.round(5).astype(str)
    first = out.groupby(key).station_id.transform("first")
    out["colocated_with"] = [f if f != i else "" for f, i in zip(first, out.station_id)]
    out.to_csv(DATA / "stations_tgov.csv", index=False)
    pd.DataFrame(bad).to_csv(DATA / "stations_tgov_rejected.csv", index=False)
    print(f"{len(d)} rows read: {n0} with valid coordinates ({n0 - len(out)} exact duplicates removed), "
          f"{len(bad)} rejected")
    print(out.coord_parse.value_counts().to_string())
    print(f"{(out.colocated_with != '').sum()} rows share coordinates with another station (kept, flagged)")


if __name__ == "__main__":
    main()
