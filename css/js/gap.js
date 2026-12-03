"use strict";
/*
 * gap.js - real-data baseline plus a complete alternative synthetic scenario dashboard.
 * Synthetic mode retains real station coordinates (284 sites) and VAHAN 2025-26 registrations,
 * replacing charger parameters/status with deterministic illustrative values for scenario testing.
 * Real-source confidence C is ALWAYS calculated solely from original source records.
 */
const CONF_WEIGHTS = { coord: 0.35, meta: 0.25, fresh: 0.25, boundary: 0.15 };
const CONF_THRESHOLD = 0.60;
const FRESH_WINDOW_DAYS = 180;
const COORD_UNKNOWN = 0.2;
const BOUNDARY_APPROX = 0.5;
const MAX_ANCHOR_KM = ZONE_MAX_KM;

function stationComponents(s) {
  const has = [s.conn.some(c => c.type !== "Unknown"), s.kw > 0, !!s.operator, !!s.access];
  const age = s.verified ? (Date.now() - new Date(s.verified).getTime()) / 864e5 : Infinity;
  return {
    coord: COORD_UNKNOWN,
    meta: has.filter(Boolean).length / 4,
    fresh: Math.max(0, 1 - age / FRESH_WINDOW_DAYS),
    boundary: BOUNDARY_APPROX
  };
}
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const pct = x => Math.round(x * 100) + "%";
const fmt = n => n.toLocaleString("en-IN");
const meter = (v, low) => `<div class="meter"><i><u class="${low ? "low" : ""}" style="width:${Math.round(v * 100)}%"></u></i><span>${pct(v)}</span></div>`;

// Derived copies so page calculations never mutate DATA.
const REAL_DATA = DATA.map(source => {
  const s = { ...source, conn: source.conn.map(c => ({ ...c })) };
  s.zone = zoneOf(s);
  s.comp = stationComponents(s);
  return s;
});

/* Repeatable synthetic parameters keyed to the real station ID; coordinates are untouched. */
function syntheticStation(s) {
  const r = seeded(hashStr("shakthinav-dashboard-synthetic-v1:" + s.id));
  const types = [
    { type: "CCS2", kw: 60 }, { type: "CCS2", kw: 120 }, { type: "CCS2", kw: 30 },
    { type: "Type 2 (AC)", kw: 7.4 }, { type: "Type 2 (AC)", kw: 22 },
    { type: "Bharat AC-001", kw: 3.3 }
  ];
  const n = 1 + Math.floor(r() * 3), conn = [];
  for (let i = 0; i < n; i++) {
    const c = types[Math.floor(r() * types.length)];
    conn.push({ type: c.type, kw: c.kw, qty: 1 + Math.floor(r() * 2) });
  }
  const statusRoll = r();
  const status = statusRoll < 0.62 ? "Operational" : statusRoll < 0.82 ? "Not Operational" : "Unknown";
  const connKnown = conn.reduce((sum, c) => sum + c.qty, 0);
  return { ...s, conn, kw: Math.max(...conn.map(c => c.kw)), known: true, connKnown, assumed: false, status,
    synthetic: true, syntheticOrigin: "ILLUSTRATIVE SYNTHETIC DATA" };
}
const SYNTHETIC_DATA = REAL_DATA.map(syntheticStation);

const FIELDS = [
  ["Charger type", s => s.conn.some(c => c.type !== "Unknown")],
  ["Power (kW)", s => s.kw > 0],
  ["Charger count", s => !s.assumed && s.connKnown > 0],
  ["Operator", s => !!s.operator],
  ["Access", s => !!s.access],
  ["Status", s => s.status !== "Unknown"],
  ["Verified date", s => !!s.verified]
];

let syntheticMode = false;

function buildRealRows() {
  return ZONES.map(z => {
    const st = REAL_DATA.filter(s => s.zone === z.id), n = st.length;
    const c = {};
    Object.keys(CONF_WEIGHTS).forEach(k => c[k] = mean(st.map(s => s.comp[k])));
    const C = Object.keys(CONF_WEIGHTS).reduce((a, k) => a + CONF_WEIGHTS[k] * c[k], 0);
    return { ...z, st, n, c, C, ok: C >= CONF_THRESHOLD,
      cover: FIELDS.map(([, f]) => n ? st.filter(f).length / n : 0),
      ev: z.ev2025 + z.ev2026, growth: z.ev2026 / z.ev2025 - 1,
      per10k: n ? n / ((z.ev2025 + z.ev2026) / 1e4) : 0 };
  });
}

function buildSyntheticRows() {
  return ZONES.map(z => {
    const st = SYNTHETIC_DATA.filter(s => s.zone === z.id);
    const totalConn = st.reduce((sum, s) => sum + s.connKnown, 0);
    const opConn = st.filter(s => s.status === "Operational").reduce((sum, s) => sum + s.connKnown, 0);
    const unkConn = st.filter(s => s.status === "Unknown").reduce((sum, s) => sum + s.connKnown, 0);
    const faultConn = st.filter(s => s.status === "Not Operational").reduce((sum, s) => sum + s.connKnown, 0);
    const usable = st.reduce((sum, s) => sum + usableConnectors(s, 0), 0);
    return { ...z, st, n: st.length, totalConn, opConn, unkConn, faultConn, usable,
      ev: z.ev2025 + z.ev2026, growth: z.ev2026 / z.ev2025 - 1 };
  });
}

function renderRealDashboard(rows) {
  const outside = REAL_DATA.filter(s => s.zone === "outside").length;
  const withDetail = REAL_DATA.filter(s => s.known).length;
  const totalEv = rows.reduce((a, r) => a + r.ev, 0);

  $("#kpis").innerHTML = [
    [fmt(REAL_DATA.length), "real station locations"],
    [`${withDetail} (${pct(withDetail / REAL_DATA.length)})`, "have any source-reported charger details"],
    [fmt(totalEv), "EVs registered 2025–26 in the five zones"],
    [`${rows.filter(r => r.ok).length} of ${rows.length}`, "zones with enough REAL data confidence (C ≥ 0.60)"]
  ].map(([b, t]) => `<div class="kpi"><b>${b}</b><span>${t}</span></div>`).join("");

  $("#zone-table").innerHTML =
    `<tr><th>Zone</th><th class="num">Stations</th><th class="num">EVs registered 2025</th><th class="num">EVs registered 2026</th><th class="num">Change</th><th>REAL data confidence C</th><th>Gap result</th></tr>` +
    rows.map(r => `<tr><td><b>${r.short}</b> <span class="mut">${r.id}</span></td><td class="num">${r.n}</td><td class="num">${fmt(r.ev2025)}</td><td class="num">${fmt(r.ev2026)}</td>` +
      `<td class="num">+${Math.round(r.growth * 100)}%</td><td>${meter(r.C, !r.ok)}</td>` +
      `<td>${r.ok ? '<span class="pill ok">Can be classified</span>' : '<span class="pill bad">Insufficient data</span>'}</td></tr>`).join("") +
    `<tr><td class="mut">Outside the five zones</td><td class="num">${outside}</td><td colspan="5" class="mut">More than ${MAX_ANCHOR_KM} km from every zone anchor; not counted in any zone.</td></tr>`;

  $("#cover-table").innerHTML =
    `<tr><th>Zone</th>${FIELDS.map(([n]) => `<th>${n}</th>`).join("")}</tr>` +
    rows.map(r => `<tr><td><b>${r.short}</b></td>${r.cover.map(v => `<td>${meter(v, v < 0.25)}</td>`).join("")}</tr>`).join("") +
    `<tr><td><b>All ${REAL_DATA.length}</b></td>${FIELDS.map(([, f]) => { const v = REAL_DATA.filter(f).length / REAL_DATA.length; return `<td>${meter(v, v < 0.25)}</td>`; }).join("")}</tr>`;

  const maxP = Math.max(...rows.map(r => r.per10k));
  $("#sens-bars").innerHTML = rows.slice().sort((a, b) => a.per10k - b.per10k).map(r =>
    `<div class="r"><span><b>${r.short}</b> <span class="mut">${r.n} stations</span></span><div class="t"><i style="width:${Math.round(r.per10k / maxP * 100)}%"></i></div><span>${r.per10k.toFixed(1)} per 10,000</span></div>`).join("");

  $("#conf-table").innerHTML =
    `<tr><th>Zone</th><th>Coordinates (0.35)</th><th>Metadata (0.25)</th><th>Freshness (0.25)</th><th>Boundary (0.15)</th><th>REAL C</th></tr>` +
    rows.map(r => `<tr><td><b>${r.short}</b></td>${["coord", "meta", "fresh", "boundary"].map(k => `<td>${meter(r.c[k], r.c[k] < 0.3)}</td>`).join("")}<td><b>${r.C.toFixed(2)}</b></td></tr>`).join("");

  const tgov = REAL_DATA.filter(s => s.sources.includes("TGOV")).length;
  const dated = REAL_DATA.filter(s => s.verified).length;
  $("#todo").innerHTML = [
    `<b>Connector details.</b> ${REAL_DATA.length - withDetail} of ${REAL_DATA.length} stations have no charger type, power or count. The ${tgov} sites from the Telangana April 2024 list carry only a name and a location.`,
    `<b>Dates.</b> Only ${dated} stations have a last-verified date, so freshness scores 0 for the rest.`,
    `<b>Coordinate quality.</b> No source says how a coordinate was obtained, so every station scores ${COORD_UNKNOWN} until the team confirms a rule.`,
    `<b>Zone boundaries.</b> Zones are nearest-anchor approximations. Real RTA polygons would lift the boundary score.`,
    `<b>Operator feeds.</b> Station counts are far below the roughly 600 Hyderabad stations reported by state officials, so EVs per charger would be overstated.`
  ].map(t => `<li>${t}</li>`).join("");

  $("#dbscan-table").innerHTML = `<tr><th>Setting</th><th class="num">Clusters</th><th class="num">Isolated chargers</th><th class="num">Stations in a cluster</th></tr>` +
    [0.5, 1, 2.5, 5].map(e => { const r = runDbscan(REAL_DATA, e); return `<tr><td>ε = ${e} km, MinPts = 4</td><td class="num">${r.clusters}</td><td class="num">${r.noise}</td><td class="num">${REAL_DATA.length - r.noise} (${pct((REAL_DATA.length - r.noise) / REAL_DATA.length)})</td></tr>`; }).join("");

  renderRealRequirement(rows);
}

function renderRealRequirement(rows) {
  const r = +$("#in-r").value || 40, t = +$("#in-t").value || 3, k = +$("#in-k").value || 6, a = +$("#in-a").value || 0;
  const body = rows.map(z => {
    const existing = z.st.reduce((sum, s) => sum + usableConnectors(s, a), 0);
    const q = Object.fromEntries(Object.entries(GROWTH).map(([n, g]) => [n, requirement(z.ev, g, t, r, existing, k)]));
    return `<tr><td><b>${z.short}</b></td><td class="num">${fmt(z.ev)}</td><td class="num">${fmt(Math.round(existing))}</td>` +
      `<td class="num">${fmt(q.low.extra)}</td><td class="num">${fmt(q.base.extra)}</td><td class="num">${fmt(q.high.extra)}</td><td class="num">${fmt(q.base.sites)}</td></tr>`;
  }).join("");
  $("#req-table").innerHTML = `<tr><th>Zone</th><th class="num">EVs registered (E0)</th><th class="num">Existing usable connectors · source</th><th class="num">Extra · Low 15%</th><th class="num">Extra · Base 25%</th><th class="num">Extra · High 35%</th><th class="num">New sites (base)</th></tr>` + body;
  const w = requirement(36500, 0.25, 3, 40, 142, 6);
  $("#req-check").textContent = `Method check (Round 1 PDF worked example — 36,500 EVs, 142 connectors, base 25%, 3 years): ${fmt(Math.round(w.et))} / ${fmt(w.target)} / ${fmt(w.extra)} / ${fmt(w.sites)} (E_t / target / extra / sites).`;
}

function renderSyntheticDashboard(realRows) {
  const simRows = buildSyntheticRows();
  const rVal = +$("#sim-r").value || 40, tVal = +$("#sim-t").value || 3, kVal = +$("#sim-k").value || 6;

  // All-Hyderabad simulated infrastructure totals (all 284 real locations)
  const totalConnAll = SYNTHETIC_DATA.reduce((sum, s) => sum + s.connKnown, 0);
  const opConnAll = SYNTHETIC_DATA.filter(s => s.status === "Operational").reduce((sum, s) => sum + s.connKnown, 0);
  const unkConnAll = SYNTHETIC_DATA.filter(s => s.status === "Unknown").reduce((sum, s) => sum + s.connKnown, 0);
  const faultConnAll = SYNTHETIC_DATA.filter(s => s.status === "Not Operational").reduce((sum, s) => sum + s.connKnown, 0);
  const usableAll = SYNTHETIC_DATA.reduce((sum, s) => sum + usableConnectors(s, 0), 0);

  // Five-zone totals for VAHAN comparison
  const zoneEv0 = simRows.reduce((sum, z) => sum + z.ev, 0);
  const zoneUsable = simRows.reduce((sum, z) => sum + z.usable, 0);

  $("#sim-kpis").innerHTML = [
    [fmt(SYNTHETIC_DATA.length), "simulated stations (real coordinates)", false],
    [fmt(totalConnAll), "total simulated connectors", false],
    [fmt(opConnAll), "operational connectors (weight 1.0)", false],
    [fmt(unkConnAll), "unknown-status connectors (weight 0.5)", false],
    [fmt(faultConnAll), "faulted connectors (weight 0.0)", false],
    [fmt(Math.round(usableAll)), "usable simulated connector capacity", true]
  ].map(([b, t, accent]) => `<div class="kpi${accent ? " kpi-accent" : ""}"><b>${b}</b><span>${t}</span></div>`).join("");

  // Connector status stacked bar
  const pOp = opConnAll / totalConnAll, pUnk = unkConnAll / totalConnAll, pFault = faultConnAll / totalConnAll;
  $("#sim-status-chart").innerHTML =
    `<div class="stacked-bar" aria-label="Connector status proportions">` +
    `<span class="seg-op" style="width:${(pOp * 100).toFixed(1)}%"></span>` +
    `<span class="seg-unk" style="width:${(pUnk * 100).toFixed(1)}%"></span>` +
    `<span class="seg-fault" style="width:${(pFault * 100).toFixed(1)}%"></span></div>` +
    `<div class="stat-list">` +
    `<div class="stat-row"><span class="stat-label"><i class="swatch op"></i>Operational (×1.0)</span><b>${fmt(opConnAll)} (${pct(pOp)})</b></div>` +
    `<div class="stat-row"><span class="stat-label"><i class="swatch unk"></i>Unknown status (×0.5)</span><b>${fmt(unkConnAll)} (${pct(pUnk)})</b></div>` +
    `<div class="stat-row"><span class="stat-label"><i class="swatch fault"></i>Faulted / Not Operational (×0.0)</span><b>${fmt(faultConnAll)} (${pct(pFault)})</b></div>` +
    `<div class="stat-row" style="border-top:1px solid var(--border);padding-top:6px"><span><b>Usable capacity (all 284 sites)</b></span><b>${fmt(Math.round(usableAll))} connectors</b></div>` +
    `</div>`;

  // Connector type mix
  const mixCounts = {};
  SYNTHETIC_DATA.forEach(s => s.conn.forEach(c => { mixCounts[c.type] = (mixCounts[c.type] || 0) + c.qty; }));
  const mixSorted = Object.entries(mixCounts).sort((a, b) => b[1] - a[1]);
  $("#sim-mix-chart").innerHTML = `<div class="mix-bars">` +
    mixSorted.map(([type, count]) =>
      `<div class="mix-row"><span><b>${esc(type)}</b></span>` +
      `<div class="mix-track"><i style="width:${Math.round(count / totalConnAll * 100)}%"></i></div>` +
      `<span class="num">${fmt(count)} (${pct(count / totalConnAll)})</span></div>`
    ).join("") + `</div>`;

  // Scenario-level demand forecast & requirements (Low / Base / High across the 5 RTA zones)
  const scenarioDefs = [
    ["Low growth", "15% / yr", GROWTH.low],
    ["Base growth", "25% / yr", GROWTH.base],
    ["High growth", "35% / yr", GROWTH.high]
  ];
  const scenarioResults = scenarioDefs.map(([label, rate, g]) => {
    const q = requirement(zoneEv0, g, tVal, rVal, zoneUsable, kVal);
    return { label, rate, g, ...q };
  });

  $("#sim-scenario-table").innerHTML =
    `<tr><th>Growth scenario</th><th class="num">Annual rate</th><th class="num">Forecast EV demand (E<sub>t</sub>)</th>` +
    `<th class="num">Target connectors</th><th class="num">Usable simulated</th><th class="num">Additional connectors</th><th class="num">Additional sites</th></tr>` +
    scenarioResults.map(s =>
      `<tr><td><b>${s.label}</b></td><td class="num">${s.rate}</td><td class="num">${fmt(Math.round(s.et))}</td>` +
      `<td class="num">${fmt(s.target)}</td><td class="num">${fmt(Math.round(zoneUsable))}</td>` +
      `<td class="num"><b>${fmt(s.extra)}</b></td><td class="num"><b>${fmt(s.sites)}</b></td></tr>`
    ).join("");

  // Visual bar comparison for Low / Base / High
  const maxTarget = Math.max(...scenarioResults.map(s => s.target), 1);
  $("#sim-scenario-chart").innerHTML =
    `<div class="req-chart-legend">` +
    `<span class="stat-label"><i class="swatch op"></i>Existing usable simulated (${fmt(Math.round(zoneUsable))})</span>` +
    `<span class="stat-label"><i class="swatch c1"></i>Additional connectors required</span></div>` +
    scenarioResults.map(s => {
      const existW = Math.min(100, (zoneUsable / maxTarget) * 100);
      const extraW = Math.min(100 - existW, (s.extra / maxTarget) * 100);
      return `<div class="req-chart-row"><span><b>${s.label}</b> (${s.rate})</span>` +
        `<div class="req-bar-track"><div class="req-bar-existing" style="width:${existW.toFixed(1)}%"></div><div class="req-bar-extra" style="width:${extraW.toFixed(1)}%"></div></div>` +
        `<span class="num"><b>+${fmt(s.extra)}</b> (${fmt(s.sites)} sites)</span></div>`;
    }).join("");

  // Zone-by-zone simulated capacity & requirements
  $("#sim-zone-table").innerHTML =
    `<tr><th>Zone</th><th class="num">Stations</th><th class="num">Sim connectors</th><th class="num">Usable sim</th>` +
    `<th class="num">EVs 2025–26 (E<sub>0</sub>)</th><th class="num">Forecast EVs (Base)</th>` +
    `<th class="num">Extra · Low</th><th class="num">Extra · Base</th><th class="num">Extra · High</th><th class="num">Sites (Base)</th></tr>` +
    simRows.map(z => {
      const qLow = requirement(z.ev, GROWTH.low, tVal, rVal, z.usable, kVal);
      const qBase = requirement(z.ev, GROWTH.base, tVal, rVal, z.usable, kVal);
      const qHigh = requirement(z.ev, GROWTH.high, tVal, rVal, z.usable, kVal);
      return `<tr><td><b>${z.short}</b> <span class="mut">${z.id}</span></td><td class="num">${z.n}</td>` +
        `<td class="num">${fmt(z.totalConn)}</td><td class="num">${fmt(Math.round(z.usable))}</td>` +
        `<td class="num">${fmt(z.ev)}</td><td class="num">${fmt(Math.round(qBase.et))}</td>` +
        `<td class="num">${fmt(qLow.extra)}</td><td class="num"><b>${fmt(qBase.extra)}</b></td>` +
        `<td class="num">${fmt(qHigh.extra)}</td><td class="num"><b>${fmt(qBase.sites)}</b></td></tr>`;
    }).join("");

  // Explicit calculation assumptions
  $("#sim-assumptions").innerHTML =
    `<div class="assump-grid">` +
    `<div class="assump-item"><b>EV growth rates (g)</b>Low 15% · Base 25% · High 35% / year</div>` +
    `<div class="assump-item"><b>Planning ratio (r)</b>${rVal} EVs per connector</div>` +
    `<div class="assump-item"><b>Site sizing (k)</b>${kVal} connectors per new site</div>` +
    `<div class="assump-item"><b>Forecast horizon (t)</b>${tVal} years (E<sub>t</sub> = E<sub>0</sub>(1+g)<sup>t</sup>)</div>` +
    `<div class="assump-item"><b>Connector weighting</b>Operational 1.0 · Unknown 0.5 · Faulted 0.0</div>` +
    `<div class="assump-item"><b>Formulas</b>Target = ceil(E<sub>t</sub>/r) · Sites = ceil(Extra/k)</div>` +
    `</div>`;

  // Real confidence kept strictly separate
  const avgRealC = mean(realRows.map(r => r.C));
  const okZones = realRows.filter(r => r.ok).length;
  $("#sim-real-conf-note").innerHTML =
    `Real-source confidence across the five zones remains <b>${avgRealC.toFixed(2)} (${pct(avgRealC)})</b> — ` +
    `<b>${okZones} of ${realRows.length}</b> zones meet the 0.60 threshold. ` +
    `Synthetic parameters never inflate real confidence or produce a verified real-world gap score G.`;
  const w = requirement(36500, 0.25, 3, 40, 142, 6);
  $("#sim-method-check").textContent =
    `Round 1 PDF worked-example check (36,500 EVs, 142 connectors, base 25%, 3 yrs): ${fmt(Math.round(w.et))} EVs / ${fmt(w.target)} target / ${fmt(w.extra)} extra / ${fmt(w.sites)} sites.`;
}

function renderDashboard() {
  const realRows = buildRealRows();
  $("#real-dashboard").hidden = syntheticMode;
  $("#synthetic-dashboard-view").hidden = !syntheticMode;
  const badge = $("#mode-badge");
  badge.textContent = syntheticMode ? "SIMULATION MODE" : "REAL SOURCE DATA";
  badge.className = "badge " + (syntheticMode ? "mode-sim" : "mode-real");
  $("#gap-lede").textContent = syntheticMode
    ? "Alternative scenario view using 284 real Hyderabad locations with illustrative connector and status parameters."
    : "Where our data is thin, zone by zone, so we know what to fix first. Gap severity and data confidence are kept separate.";

  if (syntheticMode) renderSyntheticDashboard(realRows);
  else renderRealDashboard(realRows);
}

$("#synthetic-dashboard").addEventListener("change", e => {
  syntheticMode = e.target.checked;
  renderDashboard();
  say(syntheticMode ? "Simulation mode enabled. Showing synthetic infrastructure scenario dashboard." : "Simulation mode disabled. Showing real source-data dashboard.");
});

["in-r", "in-t", "in-k", "in-a"].forEach(i => $("#" + i).addEventListener("input", () => {
  if (!syntheticMode) renderRealRequirement(buildRealRows());
}));
["sim-r", "sim-t", "sim-k"].forEach(i => $("#" + i).addEventListener("input", () => {
  if (syntheticMode) renderSyntheticDashboard(buildRealRows());
}));

renderDashboard();
