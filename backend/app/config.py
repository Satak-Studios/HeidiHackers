"""All tunable settings in one place. Values marked ASSUMPTION are not in the
submitted PDF and need a team decision."""
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = BASE_DIR / "data"

EARTH_RADIUS_KM = 6371.0

# Gap score weights (PDF 5.3): w1 demand, w2 access, w3 mix
GAP_WEIGHTS = (0.50, 0.30, 0.20)
CONFIDENCE_WEIGHTS = (0.35, 0.25, 0.25, 0.15)   # coord, meta, fresh, boundary
CONFIDENCE_THRESHOLD = 0.60
FRESHNESS_WINDOW_DAYS = 180.0

# Scenario growth (PDF 5.4)
GROWTH_RATES = {"low": 0.15, "base": 0.25, "high": 0.35}
DEFAULT_RATIO = 40.0
DEFAULT_YEARS = 3
DEFAULT_SITE_SIZE = 6

# Coordinate precision scale (PDF 5.3)
COORD_SCORES = {
    "gps_verified": 1.0,
    "reverse_geocoded": 0.7,
    "centroid_fallback": 0.2,
    "missing": 0.0,
}
# ASSUMPTION: the PDF has no value for "we don't know how the coordinate was
# obtained" (true for Open Charge Map records). Scored like the weakest
# non-missing tier until the team decides otherwise.
COORD_UNKNOWN_SCORE = 0.2

BOUNDARY_SCORES = {"clean_join": 1.0, "string_match": 0.5, "unresolved": 0.0}

# ASSUMPTION: the PDF names the classes but not the cut-offs.
GAP_CLASS_CUTOFFS = (0.30, 0.50, 0.70)
GAP_CLASSES = ("Lower need", "Moderate", "High need", "Priority review")
INSUFFICIENT = "Insufficient data"

# Duplicate review (Gemini brief / PDF: de-duplication)
DUPLICATE_MAX_METRES = 50.0
DUPLICATE_NAME_SIMILARITY = 0.80

ALLOWED_ORIGINS = [
    "https://satak-studios.github.io",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
]
