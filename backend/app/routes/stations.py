from fastapi import APIRouter, HTTPException
from ..data_store import store, to_json_records

router = APIRouter(prefix="/api/stations", tags=["stations"])


@router.get("")
def list_stations():
    return {
        "dataset": store.dataset_label,
        "warning": store.dataset_warning,
        "count": int(len(store.stations)),
        "stations": to_json_records(store.stations),
    }


@router.get("/{station_id}")
def get_station(station_id: str):
    hit = store.stations[store.stations["station_id"] == station_id]
    if hit.empty:
        raise HTTPException(status_code=404, detail="station not found")
    return to_json_records(hit)[0]
