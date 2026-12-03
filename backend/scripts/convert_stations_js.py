"""Converts the old demo data/stations.js into backend/data/area_reference_points.csv.
These rows are AREA-LEVEL reference points (locality names, rounded coordinates),
not verified charger locations. Nothing is added or guessed."""
import csv, re, sys
from pathlib import Path

src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("data/stations.js")
out = Path(__file__).resolve().parents[1] / "data" / "area_reference_points.csv"

text = src.read_text(encoding="utf-8")
block = text.split("const STATION_ROWS", 1)[1].split("];", 1)[0]
rows = re.findall(r'\[\s*"([^"]+)"\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\]', block)

cols = ["station_id", "station_name", "latitude", "longitude", "operator", "address",
        "connector_type", "rated_power_kw", "quantity", "access_restrictions",
        "source_name", "source_url", "retrieval_date", "last_verified_date",
        "operational_status", "coordinate_quality", "data_kind"]
with out.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=cols)
    w.writeheader()
    for i, (name, lat, lon, kw) in enumerate(rows, 1):
        w.writerow({
            "station_id": f"AREA-{i:03d}", "station_name": name,
            "latitude": lat, "longitude": lon, "rated_power_kw": kw or "",
            "source_name": "ShakthiNav demo list (no external source recorded)",
            "coordinate_quality": "centroid_fallback",   # ASSUMPTION: matches the demo banner
            "data_kind": "area_reference_point",
        })
print(f"wrote {len(rows)} rows to {out}")
