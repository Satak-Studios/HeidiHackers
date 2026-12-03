"""Gap score (PDF 5.3): G = w1*D + w2*A + w3*M
   D, A, M are percentile ranks (Rank-1)/(N-1) over the N comparison zones.
   Pressure is capped at its 95th percentile before ranking.
   Zones with C < threshold are 'Insufficient data': gap is suppressed."""
import numpy as np
import pandas as pd
from ..config import (GAP_WEIGHTS, CONFIDENCE_THRESHOLD, GAP_CLASS_CUTOFFS,
                      GAP_CLASSES, INSUFFICIENT)
from .confidence_score import confidence

REQUIRED = ["zone_id", "ev_count", "existing_usable", "slow_or_unknown_connectors",
            "access_km", "c_coord", "c_meta", "c_fresh", "c_boundary"]


def gap_from_components(d, a, m, weights=GAP_WEIGHTS) -> float:
    w1, w2, w3 = weights
    return w1 * d + w2 * a + w3 * m


def validate_weights(weights):
    if len(weights) != 3 or any(w < 0 for w in weights):
        raise ValueError("weights must be three non-negative numbers")
    if abs(sum(weights) - 1.0) > 1e-6:
        raise ValueError("weights must sum to 1")


def cap_p95(values: pd.Series) -> pd.Series:
    cap = np.percentile(values.dropna(), 95)
    return values.clip(upper=cap)


def percentile_rank(values: pd.Series) -> pd.Series:
    """(Rank - 1) / (N - 1); ties share the average rank."""
    n = values.notna().sum()
    if n < 2:
        raise ValueError("need at least 2 zones to rank")
    return (values.rank(method="average") - 1) / (n - 1)


def classify_gap(g: float, cutoffs=GAP_CLASS_CUTOFFS) -> str:
    # ASSUMPTION: cut-offs are provisional (PDF names classes only)
    for cut, name in zip(cutoffs, GAP_CLASSES):
        if g < cut:
            return name
    return GAP_CLASSES[-1]


def compute_zone_scores(zones: pd.DataFrame, weights=GAP_WEIGHTS,
                        threshold: float = CONFIDENCE_THRESHOLD) -> pd.DataFrame:
    validate_weights(weights)
    missing = [c for c in REQUIRED if c not in zones.columns]
    if missing:
        raise ValueError(f"zone table is missing columns: {missing}")

    z = zones.copy().reset_index(drop=True)
    z["confidence"] = [confidence(r.c_coord, r.c_meta, r.c_fresh, r.c_boundary)
                       for r in z.itertuples()]
    z["confidence_sufficient"] = z["confidence"] >= threshold

    has_supply = z["existing_usable"] > 0
    denom = z["existing_usable"].where(has_supply)
    z["pressure"] = z["ev_count"] / denom
    z["mix_raw"] = z["slow_or_unknown_connectors"] / denom

    z["demand_D"] = percentile_rank(cap_p95(z["pressure"]))
    z["access_A"] = percentile_rank(z["access_km"])
    z["mix_M"] = percentile_rank(z["mix_raw"])

    raw_gap = [gap_from_components(r.demand_D, r.access_A, r.mix_M, weights)
               for r in z.itertuples()]

    classes, gaps, notes = [], [], []
    for r, g in zip(z.itertuples(), raw_gap):
        if not r.confidence_sufficient:
            classes.append(INSUFFICIENT); gaps.append(None)
            notes.append("confidence below threshold; gap severity suppressed")
        elif pd.isna(g):
            classes.append(INSUFFICIENT); gaps.append(None)
            notes.append("no usable connectors; pressure undefined")
        else:
            classes.append(classify_gap(g)); gaps.append(float(g))
            notes.append("")
    z["gap_class"] = classes
    z["gap_score"] = gaps
    z["note"] = notes
    return z
