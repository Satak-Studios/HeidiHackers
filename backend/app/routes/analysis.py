from fastapi import APIRouter, Query, HTTPException
from ..data_store import store, to_json_records
from ..config import GAP_WEIGHTS, CONFIDENCE_THRESHOLD
from ..services.dbscan import run_dbscan
from ..services.gap_score import compute_zone_scores

router = APIRouter(prefix="/api/analysis", tags=["analysis"])


@router.get("/dbscan")
def dbscan(eps_km: float = Query(0.5, gt=0, le=50), min_pts: int = Query(4, ge=1, le=100)):
    st = store.stations
    if st.empty:
        raise HTTPException(status_code=503, detail="no station data loaded")
    result = run_dbscan(st["latitude"], st["longitude"], eps_km, min_pts)
    return {
        "dataset": store.dataset_label,
        "warning": store.dataset_warning,
        "eps_km": eps_km,
        "min_pts": min_pts,
        "cluster_count": result["cluster_count"],
        "noise_count": result["noise_count"],
        "cluster_sizes": result["cluster_sizes"],
        "points": [{"station_id": sid, "cluster": lab}
                   for sid, lab in zip(st["station_id"], result["labels"])],
        "note": "Noise points are isolated chargers, not charging deserts.",
    }


@router.get("/scores")
def scores(w_demand: float = Query(GAP_WEIGHTS[0], ge=0, le=1),
           w_access: float = Query(GAP_WEIGHTS[1], ge=0, le=1),
           w_mix: float = Query(GAP_WEIGHTS[2], ge=0, le=1),
           threshold: float = Query(CONFIDENCE_THRESHOLD, ge=0, le=1)):
    if store.zones is None:
        return {"available": False,
                "reason": "No zone table yet (backend/data/zone_inputs.csv). "
                          "It needs real VAHAN counts and zone boundaries."}
    try:
        z = compute_zone_scores(store.zones, (w_demand, w_access, w_mix), threshold)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return {"available": True, "weights": [w_demand, w_access, w_mix],
            "threshold": threshold, "zones": to_json_records(z)}
