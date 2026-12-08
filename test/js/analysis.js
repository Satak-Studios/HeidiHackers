"use strict";
/*
  analysis.js - geometry, DBSCAN and the future-requirement formula. No page code lives here.
  Methods follow the submitted Round 1 PDF: Haversine DBSCAN (MinPts 4) and
  Target = ceil(E_t / r), Extra = max(0, Target - Existing), Sites = ceil(Extra / k), E_t = E0 (1+g)^t.
*/
const GROWTH = { low: 0.15, base: 0.25, high: 0.35 };

function haversineKm(la1, lo1, la2, lo2) {
  const r = d => d * Math.PI / 180;
  const a = Math.sin(r(la2 - la1) / 2) ** 2 + Math.cos(r(la1)) * Math.cos(r(la2)) * Math.sin(r(lo2 - lo1) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

// DBSCAN on stations with {lat, lon}. labels[i] = cluster index, or -1 for an isolated charger (noise).
function runDbscan(pts, epsKm, minPts = 4) {
  const n = pts.length, labels = new Array(n).fill(undefined);
  const near = i => { const out = []; for (let j = 0; j < n; j++) if (haversineKm(pts[i].lat, pts[i].lon, pts[j].lat, pts[j].lon) <= epsKm) out.push(j); return out; };
  let clusters = 0;
  for (let i = 0; i < n; i++) {
    if (labels[i] !== undefined) continue;
    const seeds = near(i);
    if (seeds.length < minPts) { labels[i] = -1; continue; }
    labels[i] = clusters;
    const queue = [...seeds];
    while (queue.length) {
      const j = queue.pop();
      if (labels[j] === -1) labels[j] = clusters;
      if (labels[j] !== undefined) continue;
      labels[j] = clusters;
      const next = near(j);
      if (next.length >= minPts) queue.push(...next);
    }
    clusters++;
  }
  return { labels, clusters, noise: labels.filter(l => l < 0).length };
}

// Usable connectors of one station: Operational 1, unknown 0.5, Not Operational 0 (per connector).
// `assumedPerUnknown` = connectors assumed at stations whose count is not reported (default 0 = none).
function usableConnectors(s, assumedPerUnknown = 0) {
  const u = s.status === "Operational" ? 1 : s.status === "Not Operational" ? 0 : 0.5;
  return u * (s.connKnown || assumedPerUnknown);
}

function requirement(ev0, growth, years, ratio, existing, perSite) {
  const et = ev0 * Math.pow(1 + growth, years);
  const target = Math.ceil(et / ratio);
  const extra = Math.max(0, target - Math.round(existing));
  return { et, target, extra, sites: Math.ceil(extra / perSite) };
}

// Zone of a station = zone of its nearest anchor (zones.js), or "outside" if none is within ZONE_MAX_KM.
const ZONE_MAX_KM = 10;   // ASSUMPTION: open team decision
function zoneOf(s) {
  let best = null;
  ZONE_ANCHORS.forEach(([zone, , la, lo]) => { const km = haversineKm(s.lat, s.lon, la, lo); if (!best || km < best.km) best = { zone, km }; });
  return best.km <= ZONE_MAX_KM ? best.zone : "outside";
}

// Official Round 1 Gap Score weights: G = 0.5D + 0.3A + 0.2M with percentile ranks capped at P95 (0.95).
const GAP_WEIGHTS = { D: 0.5, A: 0.3, M: 0.2 };

function percentileRanksP95(values) {
  const n = values.length;
  if (!n) return [];
  if (n === 1) return [0.5];
  const p95 = [...values].sort((x, y) => x - y)[Math.min(n - 1, Math.ceil(0.95 * n) - 1)];
  const cap = values.map(v => Math.min(v, p95));            // X_capped = min(X, P95(X)), as in the method note
  return cap.map(v => (cap.filter(x => x < v).length + 0.5 * (cap.filter(x => x === v).length - 1)) / (n - 1));
}

function computeGapScore(d, a, m) {
  return GAP_WEIGHTS.D * d + GAP_WEIGHTS.A * a + GAP_WEIGHTS.M * m;
}
