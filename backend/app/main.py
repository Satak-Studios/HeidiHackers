from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .config import ALLOWED_ORIGINS
from .data_store import store
from .routes import stations, analysis, zones, requirements

app = FastAPI(title="ShakthiNav API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

app.include_router(stations.router)
app.include_router(analysis.router)
app.include_router(zones.router)
app.include_router(requirements.router)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "dataset": store.dataset_label,
        "stations_loaded": int(len(store.stations)),
        "zone_table_loaded": store.zones is not None,
        "warning": store.dataset_warning,
    }
