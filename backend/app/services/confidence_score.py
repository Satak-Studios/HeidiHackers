"""Data confidence score (PDF 5.3).
   C = 0.35*C_coord + 0.25*C_meta + 0.25*C_fresh + 0.15*C_boundary
   C >= 0.60 -> gap can be classified; otherwise 'Insufficient data'."""
import pandas as pd
from ..config import (COORD_SCORES, COORD_UNKNOWN_SCORE, BOUNDARY_SCORES,
                      CONFIDENCE_WEIGHTS, CONFIDENCE_THRESHOLD, FRESHNESS_WINDOW_DAYS)

META_FIELDS = ("connector_type", "rated_power_kw", "operator", "access_restrictions")


def coord_score(label) -> float:
    if label is None or (isinstance(label, float) and pd.isna(label)):
        return COORD_UNKNOWN_SCORE
    return COORD_SCORES.get(str(label).strip().lower(), COORD_UNKNOWN_SCORE)


def boundary_score(label) -> float:
    return BOUNDARY_SCORES.get(str(label).strip().lower(), 0.0)


def _present(v) -> bool:
    if v is None:
        return False
    try:
        if pd.isna(v):
            return False
    except (TypeError, ValueError):
        pass
    return str(v).strip() != ""


def meta_score(record: dict) -> float:
    """Fraction of the 4 core attributes that are present (not guessed)."""
    return sum(_present(record.get(f)) for f in META_FIELDS) / len(META_FIELDS)


def fresh_score(last_verified, today=None) -> float:
    """max(0, 1 - age/180 days). A missing date scores 0.0 and stays unknown."""
    if not _present(last_verified):
        return 0.0
    ts = pd.to_datetime(last_verified, errors="coerce", utc=True)
    if pd.isna(ts):
        return 0.0
    now = pd.Timestamp(today, tz="UTC") if today is not None else pd.Timestamp.now(tz="UTC")
    age_days = max(0.0, (now - ts).total_seconds() / 86400.0)
    return max(0.0, 1.0 - age_days / FRESHNESS_WINDOW_DAYS)


def confidence(c_coord, c_meta, c_fresh, c_boundary) -> float:
    w = CONFIDENCE_WEIGHTS
    return w[0] * c_coord + w[1] * c_meta + w[2] * c_fresh + w[3] * c_boundary


def is_sufficient(c: float, threshold: float = CONFIDENCE_THRESHOLD) -> bool:
    return c >= threshold


def station_components(record: dict, today=None) -> dict:
    """Per-station components. c_boundary is added later by the zone join."""
    return {
        "c_coord": coord_score(record.get("coordinate_quality")),
        "c_meta": meta_score(record),
        "c_fresh": fresh_score(record.get("last_verified_date"), today),
    }
