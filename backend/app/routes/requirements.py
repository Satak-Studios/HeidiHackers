from typing import Optional
from fastapi import APIRouter, Query, HTTPException
from ..data_store import store
from ..config import GROWTH_RATES, DEFAULT_RATIO, DEFAULT_YEARS
from ..services.requirement_model import requirement, requirement_all_scenarios

router = APIRouter(prefix="/api/requirements", tags=["requirements"])


@router.get("")
def requirements(scenario: str = Query("base"),
                 years: int = Query(DEFAULT_YEARS, ge=0, le=30),
                 ratio: float = Query(DEFAULT_RATIO, gt=0),
                 k: Optional[float] = Query(None, gt=0, description="connectors per site; omit to hide sites"),
                 growth: Optional[float] = Query(None, gt=-1, description="override annual growth"),
                 e0: Optional[float] = Query(None, ge=0, description="ad-hoc baseline EVs"),
                 existing: Optional[float] = Query(None, ge=0, description="ad-hoc usable connectors")):
    if scenario not in GROWTH_RATES:
        raise HTTPException(status_code=422, detail=f"scenario must be one of {list(GROWTH_RATES)}")
    g = growth if growth is not None else GROWTH_RATES[scenario]
    params = {"scenario": scenario, "growth": g, "years": years, "ratio": ratio, "k": k}

    if e0 is not None and existing is not None:           # single ad-hoc calculation
        return {"available": True, "params": params,
                "result": requirement(e0, existing, g, years, ratio, k)}

    if store.zones is None:
        return {"available": False, "params": params,
                "reason": "No zone table yet (backend/data/zone_inputs.csv). "
                          "Pass e0 and existing for a single calculation."}
    rows = []
    for r in store.zones.itertuples():
        rows.append({"zone_id": r.zone_id, **requirement(r.ev_count, r.existing_usable, g, years, ratio, k)})
    return {"available": True, "params": params, "zones": rows}
