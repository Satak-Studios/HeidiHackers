from fastapi import APIRouter
from ..data_store import store, to_json_records

router = APIRouter(prefix="/api/zones", tags=["zones"])


@router.get("")
def zones():
    if store.zones is None:
        return {"available": False, "zones": [],
                "reason": "No zone table yet (backend/data/zone_inputs.csv)."}
    return {"available": True, "zones": to_json_records(store.zones)}
