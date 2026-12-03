"use strict";

/*
 * api.js - talks to the Python (FastAPI) backend.
 * Set API_BASE to the deployed backend URL before publishing.
 * If the backend is unreachable, the local JavaScript DBSCAN is used instead,
 * and the result's `source` says which one produced it.
 */
const API_BASE = "http://127.0.0.1:8001";

async function dbscanViaApi(stations, epsKm, minPts = 4) {
  try {
    const response = await fetch(`${API_BASE}/api/analysis/dbscan?eps_km=${epsKm}&min_pts=${minPts}`);
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (data.points.length !== stations.length) throw new Error("dataset mismatch");
    return { labels: data.points.map(p => p.cluster), clusterCount: data.cluster_count, source: "python" };
  } catch (error) {
    console.warn("Python API unavailable, using local DBSCAN:", error);
    const local = runDbscan(stations, epsKm, minPts);
    return { ...local, source: "js-fallback" };
  }
}
