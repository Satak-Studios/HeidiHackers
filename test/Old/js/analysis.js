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

// Empirical OLS log-linear time-series forecast: ln(y_t) = a + b*t with 95% Student-t prediction band.
function fitMonthlyLogLinear(series, horizonMonths = 12) {
  const n = series.length;
  if (n < 3) return null;
  const xs = series.map((_, i) => i);
  const ys = series.map(d => Math.max(1, d.y));
  const lys = ys.map(v => Math.log(v));
  const xBar = xs.reduce((a, b) => a + b, 0) / n;
  const lyBar = lys.reduce((a, b) => a + b, 0) / n;
  const yBar = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - xBar) ** 2;
    sxy += (xs[i] - xBar) * (lys[i] - lyBar);
  }
  const b = sxx > 0 ? sxy / sxx : 0;
  const a = lyBar - b * xBar;
  const fitted = xs.map(x => Math.exp(a + b * x));
  let ssResLog = 0, ssTotLog = 0, ssResOrig = 0, ssTotOrig = 0;
  for (let i = 0; i < n; i++) {
    const lhat = a + b * xs[i];
    ssResLog += (lys[i] - lhat) ** 2;
    ssTotLog += (lys[i] - lyBar) ** 2;
    ssResOrig += (ys[i] - fitted[i]) ** 2;
    ssTotOrig += (ys[i] - yBar) ** 2;
  }
  const seLog = Math.sqrt(ssResLog / Math.max(1, n - 2));
  const tCrit = 2.080; // two-sided 95% Student-t critical value for df = 21
  const forecast = [];
  for (let h = 1; h <= horizonMonths; h++) {
    const tf = (n - 1) + h;
    const lp = a + b * tf;
    const sePred = seLog * Math.sqrt(1 + 1 / n + ((tf - xBar) ** 2) / sxx);
    forecast.push({
      t: tf,
      h,
      y: Math.exp(lp),
      lo: Math.exp(lp - tCrit * sePred),
      hi: Math.exp(lp + tCrit * sePred)
    });
  }
  return {
    n, a, b,
    monthlyGrowth: Math.exp(b) - 1,
    annualCagr: Math.exp(b * 12) - 1,
    r2Log: ssTotLog > 0 ? 1 - ssResLog / ssTotLog : 0,
    r2Orig: ssTotOrig > 0 ? 1 - ssResOrig / ssTotOrig : 0,
    rmse: Math.sqrt(ssResOrig / n),
    seLog,
    fitted,
    forecast
  };
}

// Fleet-driven charger hardware allocation directly from VAHAN RTO vehicle classes:
// 2W + 3W -> LECCS / LEVDC / Bharat AC-001 (3.3–7.4 kW)
// 4W (LMV) -> 45% DC Fast CCS2 (60–120 kW) + 55% AC Type 2 Destination (7.4–22 kW)
// Heavy / Goods (HDV/LGV) -> 100% DC Fast CCS2 (60–240 kW)
function fleetChargerMix(z) {
  const w2 = z.w2 || 0, w3 = z.w3 || 0, w4 = z.w4 || 0, hdv = z.hdv || 0;
  const tot = w2 + w3 + w4 + hdv;
  if (!tot) {
    return { s2w: 0.5, s3w: 0.1, s4w: 0.35, shdv: 0.05, dcShare: 0.21, ac2Share: 0.19, lightShare: 0.60, archetype: "Balanced Mixed Hub" };
  }
  const s2w = w2 / tot, s3w = w3 / tot, s4w = w4 / tot, shdv = hdv / tot;
  const dcShare = 0.45 * s4w + shdv;
  const ac2Share = 0.55 * s4w;
  const lightShare = s2w + s3w;
  let archetype = "Mixed Urban Hub (LECCS + Type 2 + CCS2)";
  if (lightShare >= 0.85) archetype = "2W/3W micro-hub (light-EV chargers)";
  else if (s4w + shdv >= 0.30) archetype = "4W Fast + Dest Hub (CCS2 60–120 kW + Type 2)";
  return { s2w, s3w, s4w, shdv, dcShare, ac2Share, lightShare, archetype };
}
