"""SYNTHETIC test data only (not real chargers). Re-runs the PDF-style DBSCAN
experiment on 58 generated points. Results are whatever the data gives; the
generator is NOT tuned to hit the PDF's numbers (3 clusters / 11 noise etc.)."""
import sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.services.dbscan import run_dbscan


def make_synthetic(seed=42):
    rng = np.random.default_rng(seed)
    centres = [(17.42, 78.45), (17.45, 78.38), (17.38, 78.52)]
    pts = []
    for lat, lon in centres:                               # 3 blobs x 15
        pts += [(lat + rng.normal(0, 0.0025), lon + rng.normal(0, 0.0025)) for _ in range(15)]
    pts += [(rng.uniform(17.30, 17.55), rng.uniform(78.30, 78.60)) for _ in range(13)]  # scatter
    return np.array(pts)                                    # 58 points


if __name__ == "__main__":
    p = make_synthetic()
    print("SYNTHETIC data,", len(p), "points")
    for eps in (0.5, 1.0):
        r = run_dbscan(p[:, 0], p[:, 1], eps, 4)
        print(f"eps={eps} km, MinPts=4 -> clusters={r['cluster_count']}, noise={r['noise_count']}")
