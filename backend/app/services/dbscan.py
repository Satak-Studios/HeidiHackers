"""DBSCAN with Haversine distance (PDF 5.2).
Noise is spatial context only. It is never a 'charging desert'."""
import numpy as np
from sklearn.cluster import DBSCAN
from ..config import EARTH_RADIUS_KM


def run_dbscan(lats, lons, eps_km: float, min_pts: int) -> dict:
    if eps_km <= 0:
        raise ValueError("eps_km must be > 0")
    if min_pts < 1:
        raise ValueError("min_pts must be >= 1")
    lats = np.asarray(lats, dtype=float)
    lons = np.asarray(lons, dtype=float)
    if len(lats) != len(lons):
        raise ValueError("lats and lons must have the same length")
    if len(lats) == 0:
        return {"labels": [], "cluster_count": 0, "noise_count": 0, "cluster_sizes": {}}

    coords = np.radians(np.column_stack([lats, lons]))
    labels = DBSCAN(
        eps=eps_km / EARTH_RADIUS_KM,
        min_samples=min_pts,
        metric="haversine",
    ).fit(coords).labels_

    ids, counts = np.unique(labels[labels >= 0], return_counts=True)
    return {
        "labels": [int(x) for x in labels],
        "cluster_count": int(len(ids)),
        "noise_count": int((labels == -1).sum()),
        "cluster_sizes": {int(i): int(c) for i, c in zip(ids, counts)},
    }
