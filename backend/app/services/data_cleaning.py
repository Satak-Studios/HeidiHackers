"""Loading, standardising and checking station data.
Rules: never invent a value. Missing stays missing (None / NaN)."""
from difflib import SequenceMatcher
import numpy as np
import pandas as pd
from ..config import DUPLICATE_MAX_METRES, DUPLICATE_NAME_SIMILARITY
from .geo import haversine_km

STATION_COLUMNS = [
    "station_id", "station_name", "latitude", "longitude", "operator", "address",
    "connector_type", "rated_power_kw", "quantity", "access_restrictions",
    "source_name", "source_url", "retrieval_date", "last_verified_date",
    "operational_status", "coordinate_quality", "data_kind",
]


def load_stations_csv(path) -> pd.DataFrame:
    df = pd.read_csv(path)
    for col in STATION_COLUMNS:
        if col not in df.columns:
            df[col] = np.nan            # absent field stays unknown
    df["latitude"] = pd.to_numeric(df["latitude"], errors="coerce")
    df["longitude"] = pd.to_numeric(df["longitude"], errors="coerce")
    df["rated_power_kw"] = pd.to_numeric(df["rated_power_kw"], errors="coerce")
    df["quantity"] = pd.to_numeric(df["quantity"], errors="coerce")
    df["coord_valid"] = (df["latitude"].between(-90, 90)
                         & df["longitude"].between(-180, 180))
    df["station_id"] = df["station_id"].astype(str)
    return df


def classify_power(kw) -> str:
    """Slow AC <22 kW / Fast DC 22-60 / Ultra-Fast >60 / Unknown (PDF 5.1)."""
    if kw is None or pd.isna(kw) or kw <= 0:
        return "Unknown"
    if kw < 22:
        return "Slow AC"
    if kw <= 60:
        return "Fast DC"
    return "Ultra-Fast"


_ZERO_STATUS = ("faulted", "offline", "not operational", "temporarily unavailable",
                "removed", "decommission", "planned", "demolished", "out of order")
_FULL_STATUS = ("operational", "available", "occupied", "in use")


def connector_usability(status, existence="verified", accessibility=1.0, verification=1.0) -> float:
    """u_j (PDF 5.1). Demolished/duplicate pins -> 0; faulted/offline -> 0;
    unknown status -> provisional 0.50.
    ASSUMPTIONS: 'stale' and unrecognised statuses are treated as unknown (0.50);
    accessibility and verification factors default to 1.0 until the team defines them."""
    if str(existence).lower() in ("demolished", "duplicate", "unverified_duplicate"):
        return 0.0
    s = "" if status is None or (isinstance(status, float) and pd.isna(status)) else str(status).strip().lower()
    if any(z in s for z in _ZERO_STATUS):
        base = 0.0
    elif s in _FULL_STATUS or s.startswith("operational"):
        base = 1.0
    else:
        base = 0.50
    return base * accessibility * verification


def flag_duplicates(stations: pd.DataFrame, max_m=DUPLICATE_MAX_METRES,
                    name_sim=DUPLICATE_NAME_SIMILARITY) -> pd.DataFrame:
    """Marks (does not delete) later records within max_m of an earlier one whose
    names are similar. Adds duplicate_of (station_id or None)."""
    df = stations.reset_index(drop=True).copy()
    df["duplicate_of"] = None
    lat, lon = df["latitude"].to_numpy(), df["longitude"].to_numpy()
    names = df["station_name"].fillna("").astype(str).str.lower().to_numpy()
    for j in range(1, len(df)):
        if np.isnan(lat[j]) or np.isnan(lon[j]):
            continue
        dist_km = haversine_km(lat[:j], lon[:j], lat[j], lon[j])
        for i in np.where(dist_km * 1000 <= max_m)[0]:
            if names[i] and names[j] and SequenceMatcher(None, names[i], names[j]).ratio() >= name_sim:
                df.at[j, "duplicate_of"] = df.at[i, "station_id"]
                break
    return df
