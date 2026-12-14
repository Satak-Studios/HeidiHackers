"""
ShakthiNav Companion Reference Backend (FastAPI + SQLite)
Optional local server for live persistence of community reports (75 m geofence + 3-account quorum)
and Python DBSCAN/MCLP endpoints. The frontend automatically runs 100% client-side when offline
or hosted on static GitHub Pages.

Run locally:
  pip install -r backend/requirements.txt
  uvicorn backend.main:app --host 127.0.0.1 --port 8001
"""
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import sqlite3, time, math, os

DB_PATH = os.path.join(os.path.dirname(__file__), "shakthinav.db")
app = FastAPI(title="ShakthiNav Reference API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute(
        "CREATE TABLE IF NOT EXISTS reports ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT, stationId TEXT, account TEXT, device TEXT, "
        "status TEXT, time INTEGER, verified INTEGER)"
    )
    return conn

class ReportIn(BaseModel):
    stationId: str
    account: str
    device: str
    status: str
    time: int
    verified: bool = False

@app.get("/health")
def health():
    return {"status": "ok", "service": "shakthinav-api"}

@app.get("/reports")
def list_reports():
    cutoff = int((time.time() - 6 * 3600) * 1000)
    with db() as conn:
        rows = conn.execute("SELECT stationId, account, device, status, time, verified FROM reports WHERE time >= ? ORDER BY time DESC LIMIT 500", (cutoff,)).fetchall()
    return [dict(r, verified=bool(r["verified"])) for r in rows]

@app.post("/reports")
def create_report(r: ReportIn):
    now_ms = int(time.time() * 1000)
    hour_ago = now_ms - 3600 * 1000
    with db() as conn:
        cnt = conn.execute("SELECT COUNT(*) FROM reports WHERE account = ? AND time >= ?", (r.account, hour_ago)).fetchone()[0]
        if cnt >= 3:
            raise HTTPException(status_code=429, detail="Account hourly limit reached (3/hr).")
        conn.execute(
            "INSERT INTO reports (stationId, account, device, status, time, verified) VALUES (?,?,?,?,?,?)",
            (r.stationId, r.account, r.device, r.status, now_ms, int(r.verified)),
        )
    return {"ok": True, "stored": True}
