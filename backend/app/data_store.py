"""Loads local data files once at startup. No network calls here."""
import json
import pandas as pd
from .config import DATA_DIR
from .services.data_cleaning import load_stations_csv, classify_power, flag_duplicates
from .services.confidence_score import station_components

STATIONS_FILE = DATA_DIR / "stations.csv"                    # real data (from fetch_ocm.py)
AREA_FILE = DATA_DIR / "area_reference_points.csv"           # demo fallback
ZONES_FILE = DATA_DIR / "zone_inputs.csv"                    # built from real data later


def to_json_records(df: pd.DataFrame):
    """NaN -> null, numpy -> plain python."""
    return json.loads(df.to_json(orient="records", date_format="iso"))


class DataStore:
    def __init__(self):
        self.load()

    def load(self):
        if STATIONS_FILE.exists():
            self.raw = load_stations_csv(STATIONS_FILE)
            self.dataset_label = "stations.csv"
            self.dataset_warning = None
        elif AREA_FILE.exists():
            self.raw = load_stations_csv(AREA_FILE)
            self.dataset_label = "area_reference_points.csv"
            self.dataset_warning = ("These are area-level reference points from the demo. "
                                    "They are NOT verified charger locations, and power, "
                                    "connector counts and verification dates are unknown.")
        else:
            self.raw = pd.DataFrame()
            self.dataset_label = "none"
            self.dataset_warning = "No station data file found in backend/data/."

        if len(self.raw):
            st = self.raw.drop_duplicates("station_id").copy()
            st = st[st["coord_valid"]].reset_index(drop=True)
            st["power_class"] = st["rated_power_kw"].map(classify_power)
            comps = [station_components(r) for r in st.to_dict("records")]
            st = pd.concat([st, pd.DataFrame(comps)], axis=1)
            self.stations = flag_duplicates(st)
        else:
            self.stations = pd.DataFrame()

        self.zones = pd.read_csv(ZONES_FILE) if ZONES_FILE.exists() else None


store = DataStore()
