"use strict";

/*
 * analysis.js
 * Geometry, station model, DBSCAN clustering, gap / confidence scoring
 * and the future-requirement estimate. No DOM code lives here.
 */

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

const EARTH_RADIUS_KM = 6371;

const REGIONS = ["Central", "West", "North", "East", "South", "Outskirts"];

// Approximate centre of each region [lat, lon]. "Outskirts" is anything
// further than OUTSKIRTS_KM from the city centre.
const REGION_CENTERS = {
  Central:   [17.415, 78.465],
  West:      [17.440, 78.370],
  North:     [17.510, 78.480],
  East:      [17.400, 78.560],
  South:     [17.330, 78.430],
  Outskirts: [17.385, 78.4867]
};
const CITY_CENTER = [17.385, 78.4867];
const OUTSKIRTS_KM = 24;

// Registered EVs per region. PLACEHOLDER values until the aggregate
// VAHAN join is built; replace with real counts when available.
const REGION_EV_COUNT = {
  Central: 34000,
  West: 52000,
  North: 19000,
  East: 28000,
  South: 22000,
  Outskirts: 8000
};

const GAP_WEIGHTS = { demand: 0.50, access: 0.30, mix: 0.20 };
const CONFIDENCE_THRESHOLD = 0.60;           // below this: "Insufficient data"
const GROWTH_RATES = { low: 0.15, base: 0.25, high: 0.35 };
const DEFAULT_PLANNING_RATIO = 40;           // target EVs per public connector
const DEFAULT_YEARS = 3;
const DEFAULT_SITE_SIZE = 6;                 // connectors per site

const GAP_CLASSES = [
  "Lower need",
  "Moderate",
  "High need",
  "Priority review",
  "Insufficient data"
];

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

function toRadians(deg) {
  return deg * Math.PI / 180;
}

// Great-circle distance in kilometres (Haversine formula).
function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) *
            Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

function assignRegion(lat, lon) {
  if (haversineKm(lat, lon, CITY_CENTER[0], CITY_CENTER[1]) > OUTSKIRTS_KM) {
    return "Outskirts";
  }
  let best = null;
  let bestDistance = Infinity;
  for (const region of REGIONS.slice(0, 5)) {
    const [cLat, cLon] = REGION_CENTERS[region];
    const distance = haversineKm(lat, lon, cLat, cLon);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = region;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Station model                                                       */
/* ------------------------------------------------------------------ */

// Small seeded random generator so placeholder attributes stay stable
// between page loads.
function createRng(seed) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function classifyPower(kw) {
  if (!kw) return "Unknown";
  if (kw < 22) return "Slow AC";
  if (kw <= 60) return "Fast DC";
  return "Ultra-Fast";
}

/*
 * Turns raw rows into station objects.
 * Power, connector count and verification age are PLACEHOLDER values
 * (generated) unless the row supplies power. Replace the generated
 * fields with real operator data when it is available.
 */
function buildStations(rows) {
  const rng = createRng(7);
  const pick = list => list[Math.floor(rng() * list.length)];

  return rows.map(([name, lat, lon, powerKw], index) => {
    const region = assignRegion(lat, lon);
    const kw = powerKw != null ? powerKw : pick([7, 15, 22, 30, 50, 60, 120, 0, 0]);
    const daysSinceVerified = Math.floor(5 + rng() * 215);
    const connectors = 2 + Math.floor(rng() * 5);

    // Data-confidence components (each 0..1)
    const coordinateQuality = region === "Outskirts" ? pick([0.2, 0.7, 0.2])
                                                     : pick([1, 0.7, 0.7, 0.7]);
    const metadataFields = 2 + (kw > 0 ? 1 : 0) + (rng() > 0.5 ? 1 : 0);   // of 4
    const boundaryMatch = region === "Outskirts" ? pick([0.5, 1, 0.5])
                                                 : pick([1, 1, 0.5]);
    const freshness = Math.max(0, 1 - daysSinceVerified / 180);

    const confidence = 0.35 * coordinateQuality +
                       0.25 * (metadataFields / 4) +
                       0.25 * freshness +
                       0.15 * boundaryMatch;

    // Usable connectors: unknown power halves the weight, stale (>90 days)
    // listings halve it again.
    const usableConnectors = connectors * (kw ? 1 : 0.5) * (daysSinceVerified > 90 ? 0.5 : 1);

    return {
      id: "HH-" + String(index + 1).padStart(3, "0"),
      name, lat, lon, region,
      powerKw: kw,
      powerClass: classifyPower(kw),
      connectors,
      usableConnectors,
      daysSinceVerified,
      confidence
    };
  });
}

/* ------------------------------------------------------------------ */
/* DBSCAN (Haversine)                                                  */
/* ------------------------------------------------------------------ */

// Returns { labels, clusterCount }. labels[i] is the cluster index of
// station i, or -1 for noise.
function runDbscan(stations, epsKm, minPts = 4) {
  const n = stations.length;
  const labels = new Array(n).fill(undefined);
  let clusterCount = 0;

  const neighbours = i => {
    const result = [];
    for (let j = 0; j < n; j++) {
      if (haversineKm(stations[i].lat, stations[i].lon, stations[j].lat, stations[j].lon) <= epsKm) {
        result.push(j);
      }
    }
    return result;
  };

  for (let i = 0; i < n; i++) {
    if (labels[i] !== undefined) continue;

    const seeds = neighbours(i);
    if (seeds.length < minPts) {
      labels[i] = -1;                      // noise (may become a border point later)
      continue;
    }

    labels[i] = clusterCount;
    const queue = [...seeds];
    while (queue.length) {
      const j = queue.pop();
      if (labels[j] === -1) labels[j] = clusterCount;
      if (labels[j] !== undefined) continue;
      labels[j] = clusterCount;
      const next = neighbours(j);
      if (next.length >= minPts) queue.push(...next);
    }
    clusterCount++;
  }

  return { labels, clusterCount };
}

function countNoise(dbscan) {
  return dbscan.labels.filter(label => label < 0).length;
}

/* ------------------------------------------------------------------ */
/* Gap and confidence scoring                                          */
/* ------------------------------------------------------------------ */

// Rank of a value within a list, scaled to 0..1.
function percentileRank(values, value) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.indexOf(value) / (sorted.length - 1);
}

// Caps values at the 95th percentile to limit the effect of outliers.
function capAtP95(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const cap = sorted[Math.min(sorted.length - 1, Math.floor(0.95 * (sorted.length - 1) + 0.999))];
  return values.map(v => Math.min(v, cap));
}

/*
 * One result object per region:
 *   pressure   EVs per usable connector
 *   demand     D  (percentile of capped pressure)
 *   access     A  (percentile of distance from region centre to nearest station)
 *   mix        M  (percentile of slow/unknown connector share)
 *   gap        G  = 0.5 D + 0.3 A + 0.2 M
 *   confidence C  (mean station confidence)
 *   classIndex index into GAP_CLASSES (4 = insufficient data)
 */
function computeZones(stations, dbscan) {
  const zones = REGIONS.map(region => {
    const members = stations
      .map((station, index) => ({ station, index }))
      .filter(item => item.station.region === region);

    const usable = members.reduce((sum, m) => sum + m.station.usableConnectors, 0);
    const connectors = members.reduce((sum, m) => sum + m.station.connectors, 0);
    const slowOrUnknown = members.reduce(
      (sum, m) => sum + (m.station.powerKw < 22 ? m.station.connectors : 0), 0);
    const clusterIds = new Set(
      members.map(m => dbscan.labels[m.index]).filter(label => label >= 0));

    return {
      region,
      stationCount: members.length,
      usableConnectors: usable,
      evCount: REGION_EV_COUNT[region],
      pressure: REGION_EV_COUNT[region] / Math.max(usable, 1),
      accessKm: Math.min(...members.map(m =>
        haversineKm(REGION_CENTERS[region][0], REGION_CENTERS[region][1], m.station.lat, m.station.lon))),
      slowShare: slowOrUnknown / Math.max(connectors, 1),
      confidence: members.reduce((sum, m) => sum + m.station.confidence, 0) / Math.max(members.length, 1),
      clusterCount: clusterIds.size,
      noiseCount: members.filter(m => dbscan.labels[m.index] === -1).length
    };
  });

  const cappedPressure = capAtP95(zones.map(z => z.pressure));
  zones.forEach((zone, i) => {
    zone.demand = percentileRank(cappedPressure, cappedPressure[i]);
    zone.access = percentileRank(zones.map(z => z.accessKm), zone.accessKm);
    zone.mix = percentileRank(zones.map(z => z.slowShare), zone.slowShare);
    zone.gap = GAP_WEIGHTS.demand * zone.demand +
               GAP_WEIGHTS.access * zone.access +
               GAP_WEIGHTS.mix * zone.mix;

    if (zone.confidence < CONFIDENCE_THRESHOLD) zone.classIndex = 4;
    else if (zone.gap < 0.3) zone.classIndex = 0;
    else if (zone.gap < 0.5) zone.classIndex = 1;
    else if (zone.gap < 0.7) zone.classIndex = 2;
    else zone.classIndex = 3;
  });

  return zones;
}

/* ------------------------------------------------------------------ */
/* Future requirement                                                  */
/* ------------------------------------------------------------------ */

// Extra usable connectors needed in a zone after `years` of growth.
//   Target = ceiling( EVs * (1 + growth)^years / ratio )
//   Extra  = max(0, Target - existing usable connectors)
function additionalConnectors(zone, growth, years, ratio) {
  const target = Math.ceil(zone.evCount * Math.pow(1 + growth, years) / ratio);
  return Math.max(0, target - Math.round(zone.usableConnectors));
}
