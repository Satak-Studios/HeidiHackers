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
const COORD_OFFICIAL = 0.6;
const BOUNDARY_APPROX = 0.5;
const MAX_ANCHOR_KM = ZONE_MAX_KM;

function stationComponents(s) {
  const has = [s.conn.some(c => c.type !== "Unknown"), s.kw > 0, !!s.operator, !!s.access];
  const age = s.verified ? (Date.now() - new Date(s.verified).getTime()) / 864e5 : Infinity;
  const src = String(s.sources || "");
  const coord = /TGOV|CPO|OCM|BEE/i.test(src) ? COORD_OFFICIAL : COORD_UNKNOWN;
  return {
    coord,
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
  const base = ZONES.map(z => {
    const st = REAL_DATA.filter(s => s.zone === z.id), n = st.length;
    const c = {};
    Object.keys(CONF_WEIGHTS).forEach(k => c[k] = mean(st.map(s => s.comp[k])));
    const C = Object.keys(CONF_WEIGHTS).reduce((a, k) => a + CONF_WEIGHTS[k] * c[k], 0);
    const ev = z.ev2025 + z.ev2026;
    const realUsable = st.reduce((sum, s) => sum + usableConnectors(s, 0), 0);
    let lightUsable = 0, carUsable = 0;
    st.forEach(s => { const bc = usableConnectorsByClass(s); lightUsable += bc.light; carUsable += bc.car; });
    const mismatch = fleetMismatchPressure(z, lightUsable, carUsable);
    const anchors = ZONE_ANCHORS.filter(([zid]) => zid === z.id);
    const meanAccessKm = anchors.length && REAL_DATA.length
      ? mean(anchors.map(([, , la, lo]) => Math.min(...REAL_DATA.map(s => haversineKm(la, lo, s.lat, s.lon)))))
      : 0;
    return { ...z, st, n, c, C, ok: C >= CONF_THRESHOLD,
      cover: FIELDS.map(([, f]) => n ? st.filter(f).length / n : 0),
      ev, growth: z.ev2026 / z.ev2025 - 1,
      evPerStation: n ? ev / n : null,
      realUsable,
      lightUsable,
      carUsable,
      mismatch,
      meanAccessKm,
      evPerRealConn: mismatch.weightedPressure,
      per10k: n ? n / (ev / 1e4) : 0 };
  });
  const dRanks = percentileRanksP95(base.map(z => z.ev));
  const aRanks = percentileRanksP95(base.map(z => z.meanAccessKm));
  const mRanks = percentileRanksP95(base.map(z => z.mismatch.weightedPressure));
  return base.map((z, i) => ({ ...z, D: dRanks[i], A: aRanks[i], M: mRanks[i], G: computeGapScore(dRanks[i], aRanks[i], mRanks[i]) }));
}

function buildSyntheticRows() {
  const opStations = SYNTHETIC_DATA.filter(s => s.status === "Operational");
  const baseRows = ZONES.map(z => {
    const st = SYNTHETIC_DATA.filter(s => s.zone === z.id);
    const totalConn = st.reduce((sum, s) => sum + s.connKnown, 0);
    const opConn = st.filter(s => s.status === "Operational").reduce((sum, s) => sum + s.connKnown, 0);
    const unkConn = st.filter(s => s.status === "Unknown").reduce((sum, s) => sum + s.connKnown, 0);
    const faultConn = st.filter(s => s.status === "Not Operational").reduce((sum, s) => sum + s.connKnown, 0);
    const usable = st.reduce((sum, s) => sum + usableConnectors(s, 0), 0);
    const substations = st.filter(s => s.isSubstation).length;
    const ev = z.ev2025 + z.ev2026;
    const evPerConn = usable > 0 ? ev / usable : 9999;
    // Accessibility proxy: mean distance (km) from this zone's anchors to nearest operational simulated charger
    const anchors = ZONE_ANCHORS.filter(([zid]) => zid === z.id);
    const meanAccessKm = anchors.length && opStations.length
      ? mean(anchors.map(([, , la, lo]) => Math.min(...opStations.map(s => haversineKm(la, lo, s.lat, s.lon)))))
      : 0;
    return { ...z, st, n: st.length, totalConn, opConn, unkConn, faultConn, usable, substations,
      ev, evPerConn, meanAccessKm, growth: z.ev2026 / z.ev2025 - 1 };
  });
  const dRanks = percentileRanksP95(baseRows.map(z => z.ev));
  const aRanks = percentileRanksP95(baseRows.map(z => z.meanAccessKm));
  const mRanks = percentileRanksP95(baseRows.map(z => z.evPerConn));
  return baseRows.map((z, i) => {
    const D = dRanks[i], A = aRanks[i], M = mRanks[i];
    const G = computeGapScore(D, A, M);
    return { ...z, D, A, M, G };
  });
}

const PAL = { ok: "#14794f", unk: "#77B1D4", bad: "#c94a43", warn: "#d98b1c", deep: "#517891", bright: "#57B9FF", light: "#90D5FF" };

function donut(items, big, small) {
  const tot = items.reduce((a, i) => a + i.value, 0) || 1, R = 52, C = 2 * Math.PI * R;
  let off = 0;
  const arcs = items.map(i => {
    const len = i.value / tot * C;
    const out = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${i.color}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`;
    off += len; return out;
  }).join("");
  const legend = items.map(i => `<li><i style="background:${i.color}"></i><span>${esc(i.label)}</span><b>${pct(i.value / tot)}</b></li>`).join("");
  return `<div class="donut-wrap"><svg viewBox="0 0 140 140" class="donut" role="img" aria-label="${esc(small || "donut chart")}">${arcs}` +
    `<text x="70" y="72" class="d-big" text-anchor="middle">${big}</text><text x="70" y="88" class="d-sm" text-anchor="middle">${esc(small || "")}</text></svg><ul class="legend">${legend}</ul></div>`;
}

function hbars(items, avg) {
  const m = Math.max(...items.map(i => i.value), avg || 0, 1) * 1.05;
  return `<div class="hb">` + items.map(i =>
    `<div class="hb-r"><span class="hb-l">${esc(i.label)}</span><div class="hb-t"><i style="width:${Math.max(2, i.value / m * 100)}%;background:${i.color}"></i>` +
    (avg != null ? `<u style="left:${avg / m * 100}%"></u>` : "") + `</div><b>${i.text}</b></div>`).join("") + `</div>` +
    (avg != null ? `<p class="hb-note"><u></u> average across zones</p>` : "");
}

function groupedCols(groups, legend) {
  const W = 470, H = 250, L = 42, T = 18, B = 34, R = 8;
  const vmax = Math.max(...groups.flatMap(g => g.bars.map(b => b.v)), 1) * 1.12;
  const Y = v => H - B - v / vmax * (H - T - B);
  const gw = (W - L - R) / groups.length, bw = Math.min(26, (gw - 14) / groups[0].bars.length);
  let out = "";
  [0, 0.5, 1].forEach(f => { const y = Y(vmax / 1.12 * f); out += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="gl"/><text x="${L - 5}" y="${y + 4}" class="gt" text-anchor="end">${fmt(Math.round(vmax / 1.12 * f))}</text>`; });
  groups.forEach((g, gi) => {
    const x0 = L + gi * gw + (gw - bw * g.bars.length) / 2;
    g.bars.forEach((b, bi) => {
      const x = x0 + bi * bw, y = Y(b.v);
      out += `<rect x="${x}" y="${y}" width="${bw - 2}" height="${H - B - y}" fill="${b.color}" rx="2"/>`;
      if (g.bars.length <= 3) out += `<text x="${x + (bw - 2) / 2}" y="${y - 4}" class="gv" text-anchor="middle">${fmt(b.v)}</text>`;
    });
    out += `<text x="${L + gi * gw + gw / 2}" y="${H - 12}" class="gx" text-anchor="middle">${esc(g.label)}</text>`;
  });
  const leg = legend.map(l => `<span><i style="background:${l.color}"></i>${esc(l.label)}</span>`).join("");
  return `<div class="col-legend">${leg}</div><svg viewBox="0 0 ${W} ${H}" class="col-svg" role="img">${out}</svg>`;
}

function renderConfPanel(rows) {
  const comp = {};
  Object.keys(CONF_WEIGHTS).forEach(k => comp[k] = mean(REAL_DATA.map(s => s.comp[k])));
  const C = Object.keys(CONF_WEIGHTS).reduce((a, k) => a + CONF_WEIGHTS[k] * comp[k], 0);
  const labels = { coord: "Coordinates", meta: "Metadata", fresh: "Freshness", boundary: "Boundary" };
  const R = 52, Cc = 2 * Math.PI * R, ang = (CONF_THRESHOLD * 360 - 90) * Math.PI / 180;
  const tx1 = 70 + (R - 15) * Math.cos(ang), ty1 = 70 + (R - 15) * Math.sin(ang), tx2 = 70 + (R + 15) * Math.cos(ang), ty2 = 70 + (R + 15) * Math.sin(ang);
  const ring = `<svg viewBox="0 0 140 140" class="donut" role="img" aria-label="Confidence ${C.toFixed(2)} of 1, threshold 0.60">` +
    `<circle r="${R}" cx="70" cy="70" fill="none" stroke="var(--bar-track)" stroke-width="22"/>` +
    `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${C >= CONF_THRESHOLD ? PAL.ok : PAL.bad}" stroke-width="22" stroke-dasharray="${C * Cc} ${Cc}" transform="rotate(-90 70 70)"/>` +
    `<line x1="${tx1}" y1="${ty1}" x2="${tx2}" y2="${ty2}" stroke="#172b38" stroke-width="3"/>` +
    `<text x="70" y="75" class="d-big" text-anchor="middle">${C.toFixed(2)}</text><text x="70" y="91" class="d-sm" text-anchor="middle">of 1.00</text></svg>`;
  const parts = Object.keys(CONF_WEIGHTS).map(k =>
    `<div class="conf-part"><div class="conf-part-top"><b>${labels[k]}</b><span>×${CONF_WEIGHTS[k]}</span></div>${meter(comp[k], comp[k] < 0.3)}</div>`).join("");
  $("#conf-panel").innerHTML = `<div class="conf-row">${ring}<div class="conf-parts-col">${parts}</div></div>` +
    (C >= CONF_THRESHOLD
      ? ""
      : `<p class="verdict bad">Below the 0.60 line (tick on ring): gap verdicts suppressed, zones shown as <b>Insufficient data</b>.</p>`);
}

function renderQuadrant(rows) {
  const host = $("#quad-chart");
  if (!host) return;
  const W = 460, H = 270, L = 50, R = 12, T = 16, B = 40;
  const mx = mean(rows.map(r => r.n)), my = mean(rows.map(r => r.ev));
  const xMax = Math.max(...rows.map(r => r.n), mx * 1.6) * 1.12, yMax = Math.max(...rows.map(r => r.ev), my * 1.6) * 1.12;
  const X = v => L + v / xMax * (W - L - R), Y = v => H - B - v / yMax * (H - T - B);
  const dots = rows.map(r => `<g><circle cx="${X(r.n)}" cy="${Y(r.ev)}" r="7" class="qd"/><text x="${X(r.n) + 11}" y="${Y(r.ev) + 4}" class="ql">${esc(r.short)}</text></g>`).join("");
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="quad-svg" role="img" aria-label="EV registrations against station count by zone">` +
    `<rect x="${L}" y="${T}" width="${X(mx) - L}" height="${Y(my) - T}" class="qa"/>` +
    `<rect x="${X(mx)}" y="${Y(my)}" width="${W - R - X(mx)}" height="${H - B - Y(my)}" class="qb"/>` +
    `<line x1="${X(mx)}" x2="${X(mx)}" y1="${T}" y2="${H - B}" class="qline"/><line x1="${L}" x2="${W - R}" y1="${Y(my)}" y2="${Y(my)}" class="qline"/>` +
    `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="qaxis"/><line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" class="qaxis"/>` +
    `<text x="${L + 6}" y="${T + 14}" class="qt">More EVs than stations</text><text x="${W - R - 6}" y="${T + 14}" class="qt" text-anchor="end">Both high</text>` +
    `<text x="${L + 6}" y="${H - B - 8}" class="qt">Both low</text><text x="${W - R - 6}" y="${H - B - 8}" class="qt" text-anchor="end">More stations than EVs</text>` +
    dots +
    `<text x="${(L + W - R) / 2}" y="${H - 8}" class="qax" text-anchor="middle">Mapped stations in zone</text>` +
    `<text x="13" y="${(T + H - B) / 2}" class="qax" text-anchor="middle" transform="rotate(-90 13 ${(T + H - B) / 2})">EVs registered 2025–26</text></svg>`;
}

function renderEvPerStation(rows) {
  const tot = rows.reduce((a, r) => a + r.ev, 0), n = rows.reduce((a, r) => a + r.n, 0), avg = n ? tot / n : null;
  const sorted = rows.slice().sort((a, b) => (b.evPerStation || 0) - (a.evPerStation || 0));
  $("#ch-evps").innerHTML = hbars(sorted.map(r => ({
    label: r.short, value: r.evPerStation || 0, text: fmt(Math.round(r.evPerStation || 0)),
    color: avg && r.evPerStation > avg * 1.3 ? PAL.bad : r.evPerStation > avg ? PAL.warn : PAL.bright
  })), avg);
  const top = sorted[0];
  const avgC = mean(rows.map(r => r.C));
  const topGap = rows.slice().sort((a, b) => b.G - a.G)[0];
  if ($("#real-takeaway")) $("#real-takeaway").remove();
}

function renderRealDashboard(rows) {
  const outside = REAL_DATA.filter(s => s.zone === "outside").length;
  const withDetail = REAL_DATA.filter(s => s.known).length;
  const totalEv = rows.reduce((a, r) => a + r.ev, 0);

  const overallC = Object.keys(CONF_WEIGHTS).reduce((a, k) => a + CONF_WEIGHTS[k] * mean(REAL_DATA.map(s => s.comp[k])), 0);
  const topGapZ = rows.slice().sort((a, b) => b.G - a.G)[0];
  $("#kpis").innerHTML = [
    [fmt(REAL_DATA.length), "real charging sites (Hyderabad)", " kpi-t-blue"],
    [fmt(totalEv), "registered EVs · VAHAN 2025–26", " kpi-t-teal"],
    [`${topGapZ.short} (${topGapZ.G.toFixed(2)})`, `#1 priority gap · ${fmt(Math.round(topGapZ.mismatch.pLight))}:1 2W/3W`, " kpi-t-red"],
    [`${overallC.toFixed(2)}`, `data confidence C (${rows.filter(r => r.ok).length}/${rows.length} zones ≥ 0.60)`, overallC >= CONF_THRESHOLD ? " kpi-t-green" : " kpi-bad"]
  ].map(([b, t, c]) => `<div class="kpi${c}"><b>${b}</b><span>${t}</span></div>`).join("");
  if ($("#ch-gap-real")) {
    const gapSorted = rows.slice().sort((a, b) => b.G - a.G);
    $("#ch-gap-real").innerHTML = hbars(gapSorted.map(z => ({
      label: `${z.short}`, value: z.G, text: z.G.toFixed(2),
      color: z.G >= 0.65 ? PAL.bad : z.G >= 0.40 ? PAL.warn : PAL.bright
    }))) + `<p class="hb-note"><span class="dot" style="background:${PAL.bad}"></span>High gap ≥ 0.65 <span class="dot" style="background:${PAL.warn}"></span>Moderate ≥ 0.40 <span class="dot" style="background:${PAL.bright}"></span>Lower</p>`;
  }
  renderConfPanel(rows);
  renderFleetMix(rows);
  renderVahanForecast();
  renderQuadrant(rows);
  renderEvPerStation(rows);

  $("#zone-table").innerHTML =
    `<tr><th>Zone</th><th class="num">Stations</th><th class="num">EVs 2025</th><th class="num">EVs 2026</th><th class="num">YoY</th><th class="num">EVs / station</th><th>REAL confidence C</th><th>Gap result</th></tr>` +
    rows.map(r => `<tr><td><b>${r.short}</b> <span class="mut">${r.id}</span></td><td class="num">${r.n}</td><td class="num">${fmt(r.ev2025)}</td><td class="num">${fmt(r.ev2026)}</td>` +
      `<td class="num">+${Math.round(r.growth * 100)}%</td><td class="num"><b>${r.evPerStation ? fmt(r.evPerStation ? Math.round(r.evPerStation) : 0) : "—"}</b></td><td>${meter(r.C, !r.ok)}</td>` +
      `<td>${!r.ok ? '<span class="pill bad">Insufficient data</span>' : (r.G >= 0.65 ? `<span class="pill bad">High gap (G ${r.G.toFixed(2)})</span>` : r.G >= 0.40 ? `<span class="pill warn">Moderate (G ${r.G.toFixed(2)})</span>` : `<span class="pill ok">Lower need (G ${r.G.toFixed(2)})</span>`)}</td></tr>`).join("") +
    `<tr><td class="mut">Outside the five zones</td><td class="num">${outside}</td><td colspan="6" class="mut">More than ${MAX_ANCHOR_KM} km from every zone anchor; not counted in any zone.</td></tr>`;

  $("#cover-table").innerHTML =
    `<tr><th>Zone</th>${FIELDS.map(([n]) => `<th>${n}</th>`).join("")}</tr>` +
    rows.map(r => `<tr><td><b>${r.short}</b></td>${r.cover.map(v => `<td>${meter(v, v < 0.25)}</td>`).join("")}</tr>`).join("") +
    `<tr><td><b>All ${REAL_DATA.length}</b></td>${FIELDS.map(([, f]) => { const v = REAL_DATA.filter(f).length / REAL_DATA.length; return `<td>${meter(v, v < 0.25)}</td>`; }).join("")}</tr>`;

  const maxP = Math.max(...rows.map(r => r.per10k), 0.0001);
  $("#sens-bars").innerHTML = rows.slice().sort((a, b) => a.per10k - b.per10k).map(r =>
    `<div class="r"><span><b>${r.short}</b> <span class="mut">${r.n} sites</span></span><div class="t"><i style="width:${Math.round(r.per10k / maxP * 100)}%"></i></div><span>${r.per10k.toFixed(1)}/10k · <b>${fmt(r.evPerStation ? Math.round(r.evPerStation) : 0)}</b> EVs/site</span></div>`).join("");

  $("#conf-table").innerHTML =
    `<tr><th>Zone</th><th>Coordinates (0.35)</th><th>Metadata (0.25)</th><th>Freshness (0.25)</th><th>Boundary (0.15)</th><th>REAL C</th></tr>` +
    rows.map(r => `<tr><td><b>${r.short}</b></td>${["coord", "meta", "fresh", "boundary"].map(k => `<td>${meter(r.c[k], r.c[k] < 0.3)}</td>`).join("")}<td><b>${r.C.toFixed(2)}</b></td></tr>`).join("");

  const tgov = REAL_DATA.filter(s => s.sources.includes("TGOV")).length;
  const dated = REAL_DATA.filter(s => s.verified).length;
  $("#todo").innerHTML = [
    `<b>Connector details.</b> ${REAL_DATA.length - withDetail} of ${REAL_DATA.length} stations have no charger type, power or count. The ${tgov} sites from the Telangana April 2024 list carry only a name and a location.`,
    `<b>Dates.</b> Only ${dated} stations have a last-verified date, so freshness scores 0 for the rest.`,
    `<b>Coordinate quality.</b> Official/CPO API coordinates score ${COORD_OFFICIAL}; field GPS verification would lift them to 1.00.`,
    `<b>Zone boundaries.</b> Zones are nearest-anchor approximations. Real RTA polygons would lift the boundary score.`,
    `<b>Operator feeds.</b> Station counts are far below the roughly 600 Hyderabad stations reported by state officials, so EVs per charger would be overstated.`
  ].map(t => `<li>${t}</li>`).join("");

  $("#dbscan-table").innerHTML = `<tr><th>Setting</th><th class="num">Clusters</th><th class="num">Isolated chargers</th><th class="num">Stations in a cluster</th></tr>` +
    [0.5, 1, 2.5, 5].map(e => { const r = runDbscan(REAL_DATA, e); return `<tr><td>ε = ${e} km, MinPts = 4</td><td class="num">${r.clusters}</td><td class="num">${r.noise}</td><td class="num">${REAL_DATA.length - r.noise} (${pct((REAL_DATA.length - r.noise) / REAL_DATA.length)})</td></tr>`; }).join("");

  renderFleetMismatchTable(rows);
  renderSensitivityTable(rows);
  renderRealRequirement(rows);
  renderTopZoneGuide(rows);
  renderRealRecommendations(rows);
}

const ZONE_HUBS = {
  TG9: "Commercial cores, metro interchanges & hospital/office parking (Somajiguda, Banjara Hills, Jubilee Hills)",
  TG10: "Secunderabad transit hubs, residential colonies & NH-44 commuter corridors (Trimulgherry, Malkajgiri)",
  TG11: "Inner Ring Road, Uppal/Nagole metro parking & retail plazas (Dilsukhnagar, Malakpet)",
  TG12: "High-density 2W/3W commercial clusters, bus depots & arterial junctions (Charminar, Falaknuma, Chandrayangutta)",
  TG13: "IT/office campuses, malls & ORR access corridors (Gachibowli, HITEC City, Kondapur, Mehdipatnam)"
};

function renderTopZoneGuide(rows) {
  const host = $("#top-zone-guide");
  if (!host) return;
  const activeRows = rows || buildRealRows();
  const pills = ZONES.map(z => {
    const areas = ZONE_ANCHORS.filter(([zid]) => zid === z.id).map(r => r[1]).join(", ");
    const row = activeRows.find(r => r.id === z.id);
    return `<div class="zone-pill-card">` +
      `<div class="zone-pill-top"><b>${esc(z.short)} (${esc(z.id)})</b><span>${row ? row.n : 0} sites · ${fmt(z.ev2025 + z.ev2026)} EVs</span></div>` +
      `<div class="zone-pill-areas">${esc(areas)}</div>` +
      `</div>`;
  }).join("");
  host.innerHTML =
    `<div class="zone-strip-head"><b>Where are the RTA zones?</b><span>Nearest-anchor approximation (TG9–TG13)</span></div>` +
    `<div class="zone-strip-grid">${pills}</div>`;
}

let selectedZoneFilter = "ALL";

function renderRealZoneTilesAndDropdown(rows) {
  const sel = $("#zone-select");
  const gridEl = $("#real-rec-grid");
  if (!gridEl) return;
  if (sel) sel.value = selectedZoneFilter;

  const ranked = rows.slice().sort((a, b) => (b.evPerStation || 0) - (a.evPerStation || 0));
  const visibleRows = selectedZoneFilter === "ALL" ? ranked : ranked.filter(r => r.id === selectedZoneFilter);

  gridEl.innerHTML = visibleRows.map(z => {
    const idx = ranked.findIndex(r => r.id === z.id);
    const tier = idx === 0 ? ["p1", "bad", "Audit Priority 1"] : idx <= 2 ? ["p2", "sim", "Audit Priority 2"] : ["p3", "mode-real", "Audit Priority 3"];
    const missingMeta = z.st.filter(s => !s.known).length;
    return `<div class="rec-card ${tier[0]}">` +
      `<div class="rec-head"><b>#${idx + 1} ${z.short} (${z.id})</b><span class="badge ${tier[1]}">${tier[2]}</span></div>` +
      `<div class="rec-metrics">` +
      `<div><b>${fmt(Math.round(z.evPerStation))}</b><span>EVs per mapped site</span></div>` +
      `<div><b>+${Math.round(z.growth * 100)}%</b><span>YoY EV growth (${fmt(z.ev2026)} in 2026)</span></div>` +
      `</div>` +
      `<ul class="rec-actions">` +
      `<li><b>Verify connector metadata:</b> ${missingMeta} of ${z.n} sites lack connector type/power/count.</li>` +
      `<li><b>Target focus area:</b> ${ZONE_HUBS[z.id] || "Key transit & commercial nodes"}.</li>` +
      (z.st.filter(s => s.isSubstation).length ? `<li><b>Grid-ready anchor:</b> ${z.st.filter(s => s.isSubstation).length} substation-hosted charging site(s) already mapped in this zone (grid-access proxy).</li>` : "") +
      `${z.ok ? `<li><b>Confidence cleared (C = ${z.C.toFixed(2)} ≥ 0.60):</b> Real Gap Score <b>G = ${z.G.toFixed(2)}</b> unlocked; adding official RTA polygons will lift boundary score to 1.00.</li>` : `<li><b>Lift confidence C (${z.C.toFixed(2)} → ≥0.60):</b> Ingest official RTA boundary polygon &amp; operator status feed before locking site plans.</li>`}` +
      `</ul>` +
      `<div class="rec-foot">${z.ok ? `Real-data gap verdict unlocked: G = ${z.G.toFixed(2)} (C = ${z.C.toFixed(2)} ≥ 0.60).` : "Real-data audit priority · final gap score G remains suppressed until C ≥ 0.60."}</div>` +
      `</div>`;
  }).join("");
}

function renderSimZoneTilesAndDetail(scoredZones, recLabel, tVal, kVal) {
  const tilesEl = $("#sim-zone-tiles");
  const detailEl = $("#sim-zone-detail");
  if (!tilesEl || !detailEl) return;

  tilesEl.innerHTML = scoredZones.map((z, idx) => {
    const active = selectedZoneFilter === z.id ? " is-selected" : "";
    return `<button type="button" class="zone-plan-tile${active}" data-zone="${esc(z.id)}">` +
      `<div class="zt-head"><span class="zt-name">${esc(z.short)} (${esc(z.id)})</span><span class="zt-rank">P${idx + 1} · G ${z.G.toFixed(2)}</span></div>` +
      `<div class="zt-kpi">${z.evPerConn.toFixed(1)} : 1 <span>EVs / usable charger</span></div>` +
      `<div class="zt-meta">+${fmt(z.q.sites)} sites (+${fmt(z.q.extra)} conn) · ${z.substations} sub-stn</div>` +
      `</button>`;
  }).join("");

  $$(".zone-plan-tile", tilesEl).forEach(btn => {
    btn.onclick = () => {
      const zId = btn.dataset.zone;
      selectedZoneFilter = (selectedZoneFilter === zId) ? "ALL" : zId;
      renderDashboard();
    };
  });

  if (selectedZoneFilter === "ALL") {
    detailEl.hidden = true;
    detailEl.innerHTML = "";
  } else {
    const z = scoredZones.find(r => r.id === selectedZoneFilter);
    if (z) {
      const anchors = ZONE_ANCHORS.filter(([zid]) => zid === z.id).map(r => r[1]);
      detailEl.hidden = false;
      detailEl.innerHTML =
        `<div class="zd-top"><b>${esc(z.short)} (${esc(z.id)}) — Scenario Planning Tile (${esc(recLabel)}, ${tVal} yrs, ${kVal} bays/site)</b>` +
        `<button type="button" class="btn alt zd-clear" id="btn-clear-sim-zone">Show all 5 zones</button></div>` +
        `<div class="zd-grid">` +
        `<div><b>${z.evPerConn.toFixed(1)} : 1 (${z.mult.toFixed(1)}×)</b><span>EVs per usable charger vs target</span></div>` +
        `<div><b>+${fmt(z.q.sites)} sites (+${fmt(z.q.extra)})</b><span>Recommended new ${kVal}-bay hubs &amp; connectors</span></div>` +
        `</div>` +
        `<p class="note" style="margin:8px 0 0"><b>Localities:</b> ${esc(anchors.join(", "))} · <b>Mix:</b> ~${fmt(z.dcFast)} ${ChargerLabels.isSimple() ? "Fast Car" : "DC Fast"}, ~${fmt(z.acDest)} ${ChargerLabels.isSimple() ? "Standard Car" : "AC Type 2"}, ~${fmt(z.acLight)} 2W/3W bays.</p>`;
      const clr = $("#btn-clear-sim-zone");
      if (clr) clr.onclick = () => { selectedZoneFilter = "ALL"; renderDashboard(); };
    }
  }
}

function renderRealRecommendations(rows) {
  renderRealZoneTilesAndDropdown(rows);
}


function renderFleetMismatchTable(rows) {
  const el = $("#mismatch-table");
  if (!el) return;
  const sorted = rows.slice().sort((a, b) => b.G - a.G);
  el.innerHTML =
    `<tr><th>Zone</th><th class="num">Sites</th><th class="num">2W/3W : conn</th><th class="num">4W/HDV : conn</th><th class="num">Gap Score G</th><th>Primary Bottleneck</th></tr>` +
    sorted.map(r => {
      const m = r.mismatch;
      const gPill = r.G >= 0.65 ? `<span class="pill bad">${r.G.toFixed(2)}</span>` : r.G >= 0.40 ? `<span class="pill warn">${r.G.toFixed(2)}</span>` : `<span class="pill ok">${r.G.toFixed(2)}</span>`;
      const bottleneck = (m.pLight > 250 && m.pCar > 60)
        ? '<span class="pill bad">Dual 2W/3W + 4W crunch</span>'
        : m.pLight > 250
        ? '<span class="pill bad">2W/3W light-EV deficit</span>'
        : m.pCar > 60
        ? '<span class="pill warn">4W fast/AC deficit</span>'
        : '<span class="pill ok">Relatively balanced</span>';
      return `<tr><td><b>${esc(r.short)}</b> <span class="mut">${esc(r.id)}</span></td>` +
        `<td class="num">${r.n}</td>` +
        `<td class="num"><b>${fmt(Math.round(m.pLight))}:1</b> <span class="mut">(${m.lightUsable.toFixed(0)}c)</span></td>` +
        `<td class="num"><b>${fmt(Math.round(m.pCar))}:1</b> <span class="mut">(${m.carUsable.toFixed(0)}c)</span></td>` +
        `<td class="num">${gPill}</td>` +
        `<td>${bottleneck}</td></tr>`;
    }).join("");
}

function renderSensitivityTable(rows) {
  const el = $("#sensitivity-table");
  if (!el) return;
  const regimes = [
    { name: "Baseline (Round 1 weights)", w: { D: 0.50, A: 0.30, M: 0.20 }, r: 40 },
    { name: "Demand-heavy (+10% D)",      w: { D: 0.60, A: 0.25, M: 0.15 }, r: 40 },
    { name: "Access & Mix-heavy (-10% D)",w: { D: 0.40, A: 0.35, M: 0.25 }, r: 40 },
    { name: "Tighter planning ratio (r=30)", w: { D: 0.50, A: 0.30, M: 0.20 }, r: 30 },
    { name: "Relaxed planning ratio (r=50)", w: { D: 0.50, A: 0.30, M: 0.20 }, r: 50 }
  ];
  el.innerHTML =
    `<tr><th>Sensitivity Scenario</th><th>Weights (D / A / M)</th><th class="num">Ratio r</th><th>#1 Priority Zone</th><th>#2 Priority Zone</th><th class="num">3-yr Base Extra Conn.</th></tr>` +
    regimes.map(rg => {
      const scored = rows.map(z => ({ short: z.short, id: z.id, g: computeGapScore(z.D, z.A, z.M, rg.w) }))
        .sort((a, b) => b.g - a.g);
      const extraSum = rows.reduce((acc, z) => acc + requirement(z.ev, GROWTH.base, 3, rg.r, z.realUsable, 6).extra, 0);
      return `<tr><td><b>${esc(rg.name)}</b></td><td>${rg.w.D.toFixed(2)} / ${rg.w.A.toFixed(2)} / ${rg.w.M.toFixed(2)}</td>` +
        `<td class="num">${rg.r}:1</td>` +
        `<td><span class="pill bad">${esc(scored[0].short)} (${scored[0].g.toFixed(2)})</span></td>` +
        `<td><span class="pill warn">${esc(scored[1].short)} (${scored[1].g.toFixed(2)})</span></td>` +
        `<td class="num"><b>${fmt(extraSum)}</b></td></tr>`;
    }).join("");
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
  const grp = rows.map(z => {
    const existing = z.st.reduce((sum, s) => sum + usableConnectors(s, a), 0);
    return { label: z.short, bars: [["low", PAL.light], ["base", PAL.bright], ["high", PAL.deep]].map(([n, c]) => ({ v: requirement(z.ev, GROWTH[n], t, r, existing, k).extra, color: c })) };
  });
  $("#ch-req-real").innerHTML = groupedCols(grp, [{ label: "Low 15%", color: PAL.light }, { label: "Base 25%", color: PAL.bright }, { label: "High 35%", color: PAL.deep }]);
  $("#req-cap").textContent = `${t}-year horizon · ratio ${r} EVs per connector · upper bound, connector data is sparse`;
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
    [fmt(SYNTHETIC_DATA.length), "real station locations (Hyderabad)", false],
    [fmt(zoneEv0), "EVs registered 2025–26 (5 RTA zones)", false],
    [fmt(totalConnAll), "total simulated connectors", false],
    [fmt(opConnAll), "operational connectors (×1.0)", false],
    [fmt(unkConnAll), "unknown-status connectors (×0.5)", false],
    [fmt(faultConnAll), "faulted connectors (×0.0)", false],
    [fmt(Math.round(usableAll)), "usable simulated connector capacity", true]
  ].map(([b, t, accent]) => `<div class="kpi${accent ? " kpi-accent" : ""}"><b>${b}</b><span>${t}</span></div>`).join("");

  // Connector status donut
  const pOp = opConnAll / totalConnAll;
  $("#sim-status-chart").innerHTML = donut([
    { label: `Operational (${fmt(opConnAll)})`, value: opConnAll, color: PAL.ok },
    { label: `Unknown (${fmt(unkConnAll)})`, value: unkConnAll, color: PAL.unk },
    { label: `Faulted (${fmt(faultConnAll)})`, value: faultConnAll, color: PAL.bad }
  ], fmt(Math.round(usableAll)), "usable");

  // Connector type mix donut
  const mixCounts = {};
  SYNTHETIC_DATA.forEach(s => s.conn.forEach(c => { mixCounts[c.type] = (mixCounts[c.type] || 0) + c.qty; }));
  const mixColors = [PAL.deep, PAL.bright, PAL.light, PAL.warn, PAL.ok, PAL.unk];
  $("#sim-mix-chart").innerHTML = donut(Object.entries(mixCounts).sort((a, b) => b[1] - a[1]).map(([type, count], i) => ({ label: ChargerLabels.format(type), value: count, color: mixColors[i % mixColors.length] })),
    fmt(totalConnAll), "connectors");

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

  // Stacked columns: existing usable + extra needed = target, per growth scenario
  {
    const W = 470, H = 250, L = 46, T = 26, B = 52, Rr = 8;
    const vmax = Math.max(...scenarioResults.map(s => s.target), 1) * 1.1;
    const Y = v => H - B - v / vmax * (H - T - B), gw = (W - L - Rr) / 3, bw = 62;
    let out = "";
    [0, 0.5, 1].forEach(f => { const v = vmax / 1.1 * f; out += `<line x1="${L}" x2="${W - Rr}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${L - 5}" y="${Y(v) + 4}" class="gt" text-anchor="end">${fmt(Math.round(v))}</text>`; });
    scenarioResults.forEach((s, i) => {
      const x = L + i * gw + (gw - bw) / 2, ex = Math.min(zoneUsable, s.target);
      out += `<rect x="${x}" y="${Y(ex)}" width="${bw}" height="${H - B - Y(ex)}" fill="${PAL.ok}" rx="2"/>` +
        `<rect x="${x}" y="${Y(ex + s.extra)}" width="${bw}" height="${Y(ex) - Y(ex + s.extra)}" fill="${PAL.bright}" rx="2"/>` +
        `<text x="${x + bw / 2}" y="${Y(ex + s.extra) - 6}" class="gv" text-anchor="middle">${fmt(s.target)}</text>` +
        `<text x="${x + bw / 2}" y="${H - 33}" class="gx" text-anchor="middle">${s.label.replace(" growth", "")} (${s.rate.replace(" / yr", "")})</text>` +
        `<text x="${x + bw / 2}" y="${H - 18}" class="gx2" text-anchor="middle">+${fmt(s.extra)} · ${fmt(s.sites)} sites</text>`;
    });
    $("#sim-scenario-chart").innerHTML = `<div class="col-legend"><span><i style="background:${PAL.ok}"></i>Existing usable (${fmt(Math.round(zoneUsable))})</span><span><i style="background:${PAL.bright}"></i>Additional needed</span></div>` +
      `<svg viewBox="0 0 ${W} ${H}" class="col-svg" role="img" aria-label="Target connectors by growth scenario">${out}</svg>`;
  }

  // Zone EV registrations & simulated coverage table (with EVs/station & EVs/usable charger benchmark check)
  const outsideCount = SYNTHETIC_DATA.filter(s => s.zone === "outside").length;
  $("#sim-coverage-table").innerHTML =
    `<tr><th>Zone</th><th class="num">Stations</th><th class="num">EVs 2025–26</th><th class="num">YoY</th>` +
    `<th class="num">EVs / station</th><th class="num">Usable sim chargers</th><th class="num">EVs / usable charger</th><th>Load vs target (${rVal}:1)</th><th>Operational share</th></tr>` +
    simRows.map(z => {
      const opShare = z.totalConn ? z.opConn / z.totalConn : 0;
      const evPerSite = z.n ? Math.round(z.ev / z.n) : 0;
      const evPerConn = z.usable > 0 ? z.ev / z.usable : Infinity;
      const mult = evPerConn / rVal;
      const statusBadge = mult > 2.5
        ? `<span class="ratio-pill crit">Critical (${mult.toFixed(1)}× target)</span>`
        : mult > 1.0
        ? `<span class="ratio-pill high">Strained (${mult.toFixed(1)}× target)</span>`
        : `<span class="ratio-pill ok">Within target</span>`;
      return `<tr><td><b>${z.short}</b> <span class="mut">${z.id}</span></td><td class="num">${z.n}</td>` +
        `<td class="num">${fmt(z.ev)}</td><td class="num">+${Math.round(z.growth * 100)}%</td>` +
        `<td class="num">${fmt(evPerSite)}</td><td class="num">${fmt(Math.round(z.usable))}</td>` +
        `<td class="num"><b>${Number.isFinite(evPerConn) ? evPerConn.toFixed(1) : "—"}</b></td>` +
        `<td>${statusBadge}</td><td>${meter(opShare, opShare < 0.5)}</td></tr>`;
    }).join("") +
    `<tr><td class="mut">Outside the five zones</td><td class="num">${outsideCount}</td><td colspan="7" class="mut">More than ${MAX_ANCHOR_KM} km from every zone anchor; included in citywide totals above.</td></tr>`;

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

  // Planner Recommendation Module (Simulation Mode — Illustrative)
  const recKey = ($("#rec-growth") && $("#rec-growth").value) || "base";
  const recG = GROWTH[recKey] || GROWTH.base;
  const recLabel = recKey === "low" ? "Low (15%/yr)" : recKey === "high" ? "High (35%/yr)" : "Base (25%/yr)";

  const scoredZones = simRows.map(z => {
    const q = requirement(z.ev, recG, tVal, rVal, z.usable, kVal);
    const evPerConn = z.usable > 0 ? z.ev / z.usable : 9999;
    const mult = evPerConn / rVal;
    // Composite urgency score for illustrative ranking (load ratio + growth + shortfall scale)
    const urgency = mult * 0.5 + (z.growth * 10) * 0.25 + (q.sites / 100) * 0.25;
    // Fleet-driven charger mix computed from each zone's real VAHAN 2W/3W/4W/HDV registrations
    const fm = fleetChargerMix(z);
    const dcFast = Math.max(1, Math.round(q.extra * fm.dcShare));
    const acDest = Math.max(1, Math.round(q.extra * fm.ac2Share));
    const acLight = Math.max(0, q.extra - dcFast - acDest);
    return { ...z, q, evPerConn, mult, urgency, dcFast, acDest, acLight, fm };
  }).sort((a, b) => b.urgency - a.urgency);


  const totalRecExtra = scoredZones.reduce((s, z) => s + z.q.extra, 0);
  const totalRecSites = scoredZones.reduce((s, z) => s + z.q.sites, 0);
  const topZone = scoredZones[0];
  const avgEvPerConn = zoneUsable > 0 ? (zoneEv0 / zoneUsable).toFixed(1) : "—";

  $("#sim-rec-summary").innerHTML =
    `<div><b>${topZone.short} (${topZone.id})</b><span>Top rollout priority (heaviest load: ${topZone.evPerConn.toFixed(1)} EVs/charger)</span></div>` +
    `<div><b>${avgEvPerConn} : 1</b><span>5-zone avg EVs per usable charger (target ${rVal}:1)</span></div>` +
    `<div><b>+${fmt(totalRecSites)} sites</b><span>+${fmt(totalRecExtra)} connectors (${recLabel}, ${tVal} yrs)</span></div>` ;

  if ($("#zone-select")) $("#zone-select").value = selectedZoneFilter;
  const simVisible = selectedZoneFilter === "ALL" ? scoredZones : scoredZones.filter(z => z.id === selectedZoneFilter);
  $("#sim-rec-grid").innerHTML = simVisible.map(z => {
    const idx = scoredZones.findIndex(r => r.id === z.id);
    const tier = idx === 0 ? ["p1", "bad", "Priority 1 · Urgent"] : idx <= 2 ? ["p2", "sim", "Priority 2 · High"] : ["p3", "mode-real", "Priority 3 · Planned"];
    const gridNote = z.substations
      ? `<b>Grid fast-track:</b> ${z.substations} substation-hosted charging site${z.substations === 1 ? "" : "s"} already in zone (proxy for grid access, not feeder-capacity data) — candidates for DC fast-charger expansion.`
      : `<b>Grid readiness:</b> Coordinate with TSSPDCL for upstream LT/HT feeder upgrades on priority corridors.`;
    return `<div class="rec-card ${tier[0]}">` +
      `<div class="rec-head"><b>#${idx + 1} ${z.short} (${z.id})</b><span class="badge ${tier[1]}">${tier[2]}</span></div>` +
      `<div class="rec-metrics">` +
      `<div><b>${z.evPerConn.toFixed(1)} : 1</b><span>EVs / usable charger (${z.mult.toFixed(1)}× target)</span></div>` +
      `<div><b>+${fmt(z.q.sites)} sites</b><span>+${fmt(z.q.extra)} connectors · G = ${z.G.toFixed(2)}</span></div>` +
      `</div>` +
      `<ul class="rec-actions">` +
      `<li><b>VAHAN fleet-matched mix (${Math.round(z.fm.lightShare * 100)}% 2W/3W · ${Math.round(z.fm.s4w * 100)}% 4W):</b> ~${fmt(z.dcFast)} ${ChargerLabels.isSimple() ? "Fast Car Chargers" : "DC Fast (CCS2)"}, ~${fmt(z.acDest)} ${ChargerLabels.isSimple() ? "Standard Car Chargers" : "AC Type 2"}, ~${fmt(z.acLight)} 2W/3W (light-EV chargers).</li>` +
      `<li>${gridNote}</li>` +
      `<li><b>Immediate win:</b> Repair ${fmt(z.faultConn)} faulted simulated connectors &amp; verify ${fmt(z.unkConn)} unknown units before greenfield build.</li>` +
      `</ul>` +
      `<div class="rec-foot">Illustrative scenario rollout · real confidence C = ${mean(realRows.map(r => r.C)).toFixed(2)}.</div>` +
      `</div>`;
  }).join("");

  // Illustrative Gap Score G = 0.5D + 0.3A + 0.2M table (Simulation Mode only)
  const gapSorted = simRows.slice().sort((a, b) => b.G - a.G);
  $("#sim-gap-score-table").innerHTML =
    `<tr><th>Zone</th><th class="num">Demand D (0.5)</th><th class="num">Access A (0.3)</th><th class="num">Mean anchor dist</th><th class="num">Underserved M (0.2)</th><th>Illustrative G</th><th>Scenario tier</th></tr>` +
    gapSorted.map(z => {
      const tierBadge = z.G >= 0.65
        ? `<span class="ratio-pill crit">High gap (sim)</span>`
        : z.G >= 0.40
        ? `<span class="ratio-pill high">Moderate gap (sim)</span>`
        : `<span class="ratio-pill ok">Lower gap (sim)</span>`;
      return `<tr><td><b>${z.short}</b> <span class="mut">${z.id}</span></td>` +
        `<td class="num">${z.D.toFixed(2)}</td><td class="num">${z.A.toFixed(2)}</td>` +
        `<td class="num">${z.meanAccessKm.toFixed(2)} km</td><td class="num">${z.M.toFixed(2)}</td>` +
        `<td>${meter(z.G, z.G >= 0.65)}</td><td>${tierBadge}</td></tr>`;
    }).join("");

  $("#ch-sim-gap").innerHTML = hbars(gapSorted.map(z => ({
    label: z.short, value: z.G, text: z.G.toFixed(2),
    color: z.G >= 0.65 ? PAL.bad : z.G >= 0.40 ? PAL.warn : PAL.bright
  }))) + `<p class="hb-note"><span class="dot" style="background:${PAL.bad}"></span>high ≥ 0.65 <span class="dot" style="background:${PAL.warn}"></span>moderate ≥ 0.40 <span class="dot" style="background:${PAL.bright}"></span>lower</p>`;
  const baseS = scenarioResults[1];
  $("#sim-takeaway").innerHTML = `${esc(gapSorted[0].short)} has the highest gap score here (G ${gapSorted[0].G.toFixed(2)}), while ${esc(topZone.short)} carries the heaviest charger load and tops the rollout list. ` +
    `Under base growth the five zones need about ${fmt(baseS.extra)} more connectors (${fmt(baseS.sites)} sites) in ${tVal} years. ` +
    `All connector data here is simulated; real confidence stays at ${mean(realRows.map(r => r.C)).toFixed(2)}.`;
  if ($("#sim-c-inline")) $("#sim-c-inline").textContent = mean(realRows.map(r => r.C)).toFixed(2);

  // Explicit calculation assumptions
  $("#sim-assumptions").innerHTML =
    `<div class="assump-grid">` +
    `<div class="assump-item"><b>EV growth rates (g)</b>Low 15% · Base 25% · High 35% / year</div>` +
    `<div class="assump-item"><b>Planning ratio (r)</b>${rVal} EVs per connector</div>` +
    `<div class="assump-item"><b>Site sizing (k)</b>${kVal} connectors per new site</div>` +
    `<div class="assump-item"><b>Forecast horizon (t)</b>${tVal} years (E<sub>t</sub> = E<sub>0</sub>(1+g)<sup>t</sup>)</div>` +
    `<div class="assump-item"><b>Connector weighting</b>Operational 1.0 · Unknown 0.5 · Faulted 0.0</div>` +
    `<div class="assump-item"><b>Gap Score (Simulation only)</b>G = 0.5D + 0.3A + 0.2M (percentile ranks capped at P95)</div>` +
    `<div class="assump-item"><b>Fleet-matched charger rule</b>VAHAN RTO split: 2W+3W → light-EV chargers (up to 12 kW) · 4W → ${ChargerLabels.isSimple() ? "45% Fast Car + 55% Standard Car · HDV → Fast Car" : "45% CCS2 + 55% Type 2 · HDV → CCS2"}</div>` +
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
  if ($("#real-dashboard")) $("#real-dashboard").hidden = syntheticMode;
  if ($("#synthetic-dashboard-view")) $("#synthetic-dashboard-view").hidden = !syntheticMode;
  const badge = $("#mode-badge");
  badge.textContent = syntheticMode ? "SIMULATION MODE" : "HYDERABAD PILOT · 1,062 REAL SITES";
  badge.className = "badge " + (syntheticMode ? "mode-sim" : "mode-real");
  $("#gap-lede").textContent = syntheticMode
    ? `Alternative scenario view using ${REAL_DATA.length} real Hyderabad locations with illustrative connector and status parameters.`
    : "Zone-wise charging gaps, 2W/3W vs 4W demand split, growth forecasts, and suggested new hub locations.";

  if (syntheticMode) renderSyntheticDashboard(realRows);
  else { renderRealDashboard(realRows); renderDataVintage(realRows); }
}

if ($("#synthetic-dashboard")) {
  $("#synthetic-dashboard").addEventListener("change", e => {
    syntheticMode = e.target.checked;
    renderDashboard();
    say(syntheticMode ? "Simulation mode enabled." : "Simulation mode disabled.");
  });
}

["in-r", "in-t", "in-k", "in-a"].forEach(i => {
  if ($("#" + i)) $("#" + i).addEventListener("input", () => renderRealRequirement(buildRealRows()));
});
if ($("#zone-select")) {
  $("#zone-select").addEventListener("change", e => {
    selectedZoneFilter = e.target.value || "ALL";
    renderDashboard();
  });
}

renderDashboard();


/* ---- data vintage summary (map lives on index.html for zero-glitch dashboard rendering) ---- */
function renderDataVintage(rows) {
  const host = $("#map-vintage");
  if (!host) return;
  const g = rows.map(r => `${r.short} +${Math.round(r.growth * 100)}%`).join(" · ");
  host.innerHTML = `<b>Data vintage.</b> Stations: ${fmt(REAL_DATA.length)} real Hyderabad sites merged from Telangana govt list (Apr 2024), Nov 2026 live CPO API snapshot (reclaimchennai), Open Charge Map &amp; OSM. EVs: VAHAN registrations, 2025 vs 2026 to early December. Observed growth ${g}: all five zones exceed the 35% High scenario even with 2026 incomplete, so the preset scenarios are conservative. Zone edges are nearest-anchor approximations.`;
}

$("#btn-audit").addEventListener("click", () => {
  const pri = {}; buildRealRows().forEach(r => pri[r.id] = r.evPerStation || 0);
  const cols = ["id", "name", "latitude", "longitude", "operator", "address", "status", "charger_types", "max_power_kw", "connectors_reported", "last_verified", "coord_method"];
  const q = REAL_DATA.slice().sort((a, b) => (pri[b.zone] || 0) - (pri[a.zone] || 0));
  const row = s => {
    const cs = (s.conn || []).filter(c => c.type && c.type !== "Unknown");
    return [s.id, s.name, s.lat, s.lon, s.operator, s.address, s.status === "Unknown" ? "" : s.status,
      [...new Set(cs.map(c => c.type))].join("|"), Math.max(0, ...cs.map(c => c.kw || 0)) || "",
      cs.reduce((a, c) => a + (c.qty || 0), 0) || "", s.verified || "", ""].map(v => JSON.stringify(v == null ? "" : v)).join(",");
  };
  const blob = new Blob([[cols.join(","), ...q.map(row)].join("\n")], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "shakthinav_audit_queue.csv"; a.click();
});


/* ---- Real VAHAN Fleet Composition by Zone (2W / 3W / 4W / Fleet) ---- */
function renderFleetMix(rows) {
  const host = $("#ch-fleet-mix");
  if (!host) return;
  const cols = { w2: "#57B9FF", w3: "#d98b1c", w4: "#17384c", hdv: "#14794f" };
  const sorted = rows.slice().sort((a, b) => ((b.w2 + b.w3) / b.ev) - ((a.w2 + a.w3) / a.ev));
  const bars = sorted.map(z => {
    const fm = fleetChargerMix(z);
    const p2 = (fm.s2w * 100).toFixed(1), p3 = (fm.s3w * 100).toFixed(1), p4 = (fm.s4w * 100).toFixed(1), ph = (fm.shdv * 100).toFixed(1);
    const lightPct = Math.round(fm.lightShare * 100);
    return `<div style="margin-bottom:9px">` +
      `<div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:3px">` +
      `<b>${esc(z.short)} <span class="mut">${esc(z.id)}</span></b>` +
      `<span><b>${lightPct}%</b> 2W/3W · ${p4}% 4W</span></div>` +
      `<div class="stacked-bar" style="margin:0;height:14px" title="${esc(z.short)}: 2W ${p2}%, 3W ${p3}%, 4W ${p4}%, Fleet/HDV ${ph}%">` +
      `<span style="width:${p2}%;background:${cols.w2}"></span>` +
      `<span style="width:${p3}%;background:${cols.w3}"></span>` +
      `<span style="width:${p4}%;background:${cols.w4}"></span>` +
      `<span style="width:${ph}%;background:${cols.hdv}"></span>` +
      `</div></div>`;
  }).join("");
  host.innerHTML =
    `<div class="col-legend">` +
    `<span><i style="background:${cols.w2}"></i>2W (66.5%)</span>` +
    `<span><i style="background:${cols.w3}"></i>3W (9.5%)</span>` +
    `<span><i style="background:${cols.w4}"></i>4W Car (22.8%)</span>` +
    `<span><i style="background:${cols.hdv}"></i>Fleet/HDV (1.2%)</span>` +
    `</div>${bars}` +
    `<p class="note" style="margin:6px 0 0;font-size:11.5px">Source: VAHAN RTO-category export (53,636 EVs, 2025–26). Directly drives MCLP &amp; scenario hardware sizing.</p>`;
}

/* ---- Empirical 23-Month VAHAN OLS Log-Linear Forecast Chart ---- */
function renderVahanForecast() {
  const host = $("#ch-vahan-ts");
  if (!host || typeof VAHAN_MONTHLY === "undefined" || typeof fitMonthlyLogLinear !== "function") return;
  const reg = fitMonthlyLogLinear(VAHAN_MONTHLY, 12);
  const dmp = typeof fitDampedTrend === "function" ? fitDampedTrend(VAHAN_MONTHLY, 12) : null;
  if (!reg) return;

  const W = 470, H = 225, L = 44, R = 12, T = 16, B = 32;
  const totalPts = reg.n + reg.forecast.length; // 35 months
  const yMax = Math.max(...reg.forecast.map(f => f.hi), ...(dmp ? dmp.forecast.map(f => f.y) : [0]), ...VAHAN_MONTHLY.map(d => d.y)) * 1.06;
  const X = i => L + (i / (totalPts - 1)) * (W - L - R);
  const Y = v => H - B - (v / yMax) * (H - T - B);

  let svg = "";
  [0, 0.5, 1].forEach(f => {
    const v = Math.round((yMax / 1.06) * f);
    const y = Y(v);
    svg += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="gl"/>` +
           `<text x="${L - 5}" y="${y + 4}" class="gt" text-anchor="end">${fmt(v)}</text>`;
  });

  // Forecast region divider at Nov 2026 (index 22)
  const splitX = X(reg.n - 1);
  svg += `<line x1="${splitX}" x2="${splitX}" y1="${T}" y2="${H - B}" stroke="#9ab2c2" stroke-dasharray="4 3" stroke-width="1"/>`;

  // Shaded 95% prediction band for 12-month OLS forecast
  const upperPts = reg.forecast.map(f => `${X(f.t).toFixed(1)},${Y(f.hi).toFixed(1)}`);
  const lowerPts = reg.forecast.slice().reverse().map(f => `${X(f.t).toFixed(1)},${Y(f.lo).toFixed(1)}`);
  const startPt = `${X(reg.n - 1).toFixed(1)},${Y(reg.fitted[reg.n - 1]).toFixed(1)}`;
  svg += `<polygon points="${[startPt, ...upperPts, ...lowerPts, startPt].join(" ")}" fill="#90D5FF" fill-opacity="0.28"/>`;

  // OLS fitted curve + OLS upper-bound forecast
  const fitPath = reg.fitted.map((v, i) => `${i === 0 ? "M" : "L"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const fcPath = [`M${X(reg.n - 1).toFixed(1)},${Y(reg.fitted[reg.n - 1]).toFixed(1)}`,
    ...reg.forecast.map(f => `L${X(f.t).toFixed(1)},${Y(f.y).toFixed(1)}`)].join(" ");
  svg += `<path d="${fitPath}" fill="none" stroke="${PAL.deep}" stroke-width="1.8"/>`;
  svg += `<path d="${fcPath}" fill="none" stroke="${PAL.bright}" stroke-width="2" stroke-dasharray="5 3"/>`;

  // Holt's Damped Linear Trend forecast (stabilized plateau trajectory)
  if (dmp) {
    const dmpPath = [`M${X(reg.n - 1).toFixed(1)},${Y(VAHAN_MONTHLY[reg.n - 1].y).toFixed(1)}`,
      ...dmp.forecast.map(f => `L${X(f.t).toFixed(1)},${Y(f.y).toFixed(1)}`)].join(" ");
    svg += `<path d="${dmpPath}" fill="none" stroke="${PAL.ok}" stroke-width="2.6"/>`;
  }

  // Actual monthly observations
  VAHAN_MONTHLY.forEach((d, i) => {
    svg += `<circle cx="${X(i).toFixed(1)}" cy="${Y(d.y).toFixed(1)}" r="3.2" fill="#17384c"><title>${d.label}: ${fmt(d.y)} registrations</title></circle>`;
  });

  // X-axis key ticks
  [[0, "Jan 25"], [11, "Dec 25"], [22, "Nov 26"], [34, "Nov 27 (fc)"]].forEach(([idx, lbl]) => {
    svg += `<text x="${X(idx).toFixed(1)}" y="${H - 10}" class="gt" text-anchor="${idx === 0 ? "start" : idx === 34 ? "end" : "middle"}">${lbl}</text>`;
  });

  const cagrPct = (reg.annualCagr * 100).toFixed(1);
  const fc12Ols = Math.round(reg.forecast.reduce((a, f) => a + f.y, 0));
  const fc12Dmp = dmp ? Math.round(dmp.forecast.reduce((a, f) => a + f.y, 0)) : null;
  const btNote = (dmp && dmp.backtest)
    ? `4-mo holdout backtest (Aug–Nov 26): OLS MAPE ${dmp.backtest.olsMape.toFixed(1)}% (RMSE ${Math.round(dmp.backtest.olsRmse)}) vs Holt Damped MAPE ${dmp.backtest.dampedMape.toFixed(1)}% (RMSE ${Math.round(dmp.backtest.dampedRmse)}).`
    : "";
  if ($("#ts-cap")) {
    $("#ts-cap").textContent = `23 full VAHAN months (Jan 25–Nov 26) · OLS R² = ${reg.r2Orig.toFixed(3)} (${cagrPct}% CAGR) · Holt damped φ = ${dmp ? dmp.phi : "0.75"}`;
  }
  host.innerHTML =
    `<div class="col-legend">` +
    `<span><i style="background:#17384c"></i>Actual monthly</span>` +
    `<span><i style="background:${PAL.bright}"></i>OLS upper bound (~${fmt(fc12Ols)}/yr)</span>` +
    (dmp ? `<span><i style="background:${PAL.ok}"></i>Holt damped (~${fmt(fc12Dmp)}/yr)</span>` : "") +
    `</div>` +
    `<svg viewBox="0 0 ${W} ${H}" class="col-svg" role="img" aria-label="Monthly VAHAN EV registrations OLS and Holt damped forecast">${svg}</svg>` +
    `<p class="note" style="margin:6px 0 0;font-size:11.5px"><b>Forecast comparison:</b> Holt's damped trend (green, ~${fmt(fc12Dmp || 0)} EVs over the next 12 months) tracks the recent 6-month flattening (~${fmt(Math.round(VAHAN_MONTHLY.slice(-6).reduce((a, d) => a + d.y, 0) / 6))}/mo), while the log-linear fit (dashed blue, ~${fmt(fc12Ols)}) acts as an upper bound. ${btNote}</p>`;
}

/* ---- Demand-weighted Greedy MCLP Site-Placement Optimizer (Map-Free, Zero-Glitch) ---- */
var lastMclpChosen = [];

function renderMclpCurve(chosen, totalWeight) {
  const host = $("#mclp-curve");
  if (!host) return;
  if (!chosen.length) { host.innerHTML = ""; return; }
  const W = 560, H = 112, L = 40, R = 18, T = 16, B = 24;
  let cum = 0;
  const pts = [{ k: 0, pct: 0 }];
  chosen.forEach(x => { cum += x.weightGain; pts.push({ k: x.rank, pct: (cum / totalWeight) * 100 }); });
  const maxK = Math.max(1, chosen.length);
  const X = k => L + (k / maxK) * (W - L - R);
  const Y = p => H - B - (Math.min(100, p) / 100) * (H - T - B);

  let svg = "";
  [0, 50, 100].forEach(p => {
    const y = Y(p);
    svg += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="gl"/>` +
           `<text x="${L - 5}" y="${y + 3}" class="gt" text-anchor="end">${p}%</text>`;
  });
  const path = pts.map((pt, i) => `${i === 0 ? "M" : "L"}${X(pt.k).toFixed(1)},${Y(pt.pct).toFixed(1)}`).join(" ");
  const area = `${path} L${X(maxK).toFixed(1)},${Y(0).toFixed(1)} L${X(0).toFixed(1)},${Y(0).toFixed(1)} Z`;
  svg += `<path d="${area}" fill="#d98b1c" fill-opacity="0.14"/>`;
  svg += `<path d="${path}" fill="none" stroke="#d98b1c" stroke-width="2.2"/>`;
  pts.slice(1).forEach(pt => {
    svg += `<circle cx="${X(pt.k).toFixed(1)}" cy="${Y(pt.pct).toFixed(1)}" r="4" fill="#d98b1c" stroke="#fff" stroke-width="1.3"/>` +
           `<text x="${X(pt.k).toFixed(1)}" y="${H - 6}" class="gt" text-anchor="middle">#${pt.k}</text>`;
  });
  host.innerHTML =
    `<p class="note" style="margin:0 0 6px">Cumulative % of demand-weighted underserved area covered from site #1 → #${chosen.length} (monotone submodular curve).</p>` +
    `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:600px;height:auto;display:block" role="img" aria-label="MCLP marginal coverage curve">${svg}</svg>`;
}

function runMclpOptimizer() {
  const sumEl = $("#mclp-summary"), tblEl = $("#mclp-table");
  if (!sumEl || !tblEl) return;
  const N = Math.max(1, Math.min(15, +$("#mclp-n").value || 5));
  const R = Math.max(0.5, +$("#mclp-r").value || 2.5);
  const minHubSpacingKm = R * 0.8;
  const gridBoost = $("#mclp-grid") ? $("#mclp-grid").checked : false;
  const rows = buildRealRows();
  const zoneWeight = {};
  const zoneById = Object.fromEntries(rows.map(r => [r.id, r]));
  rows.forEach(r => { zoneWeight[r.id] = (r.evPerStation || 1) * (0.5 + (r.G || 0.5)); });
  const zoneShort = Object.fromEntries(ZONES.map(z => [z.id, z.short]));
  const substations = REAL_DATA.filter(s => s.isSubstation);

  // Precompute each existing station's effective capacity weight (usable connectors × power tier)
  const stCap = REAL_DATA.map(s => {
    const connEff = Math.max(0.5, usableConnectors(s, 1));
    const kwMult = s.kw >= 50 ? 2.5 : s.kw >= 22 ? 1.5 : 1.0;
    return connEff * kwMult;
  });

  const cands = [], step = 0.012;
  const minGapKm = Math.min(R * 0.30, 0.6);
  const maxUrbanKm = Math.min(R * 0.75, 1.6);
  const surroundKm = 2.5;
  for (let la = 17.29; la <= 17.52; la += step) {
    for (let lo = 78.31; lo <= 78.59; lo += step) {
      const z = zoneOf({ lat: la, lon: lo });
      if (z === "outside") continue;
      let near = Infinity, nearSub = Infinity, localSupply = 0, nbr = 0, qMask = 0;
      const rDeg = Math.max(R, surroundKm) / 110.574;
      for (let i = 0; i < REAL_DATA.length; i++) {
        const dLa = REAL_DATA[i].lat - la, dLo = REAL_DATA[i].lon - lo;
        const aLa = Math.abs(dLa), aLo = Math.abs(dLo);
        if (aLa > 0.10 && aLo > 0.10 && near < 10) continue;
        const d = haversineKm(la, lo, REAL_DATA[i].lat, REAL_DATA[i].lon);
        if (d < near) near = d;
        if (aLa <= rDeg && aLo <= rDeg * 1.15) {
          if (d <= R) localSupply += stCap[i] * (1 - d / R);
          if (d <= surroundKm) { nbr++; qMask |= (1 << ((dLa >= 0 ? 2 : 0) + (dLo >= 0 ? 1 : 0))); }
        }
      }
      for (let i = 0; i < substations.length; i++) {
        const ds = haversineKm(la, lo, substations[i].lat, substations[i].lon);
        if (ds < nearSub) nearSub = ds;
      }
      const qCount = ((qMask & 1) ? 1 : 0) + ((qMask & 2) ? 1 : 0) + ((qMask & 4) ? 1 : 0) + ((qMask & 8) ? 1 : 0);
      // Urban-footprint infill gate: stays inside active built-up corridors (<=1.6 km from real sites, >=3 neighbors in >=2 quadrants)
      const unmetFactor = 1 / (1 + 0.15 * localSupply);
      if (near >= minGapKm && near <= maxUrbanKm && qCount >= 2 && nbr >= 3 && unmetFactor >= 0.12) {
        cands.push({ lat: la, lon: lo, zone: z, w: (zoneWeight[z] || 1) * unmetFactor, nearest: near, nearSub, unmetFactor, covered: false });
      }
    }
  }

  const chosen = [], totalWeight = cands.reduce((a, c) => a + c.w, 0) || 1;
  for (let k = 0; k < N; k++) {
    let best = null, bestEffScore = 0, bestRawW = 0;
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      // Enforce minimum spacing between newly placed hubs so hubs don't stack
      if (chosen.some(h => haversineKm(c.lat, c.lon, h.lat, h.lon) < minHubSpacingKm)) continue;
      let rawW = 0;
      for (let j = 0; j < cands.length; j++) {
        if (!cands[j].covered && haversineKm(c.lat, c.lon, cands[j].lat, cands[j].lon) <= R) rawW += cands[j].w;
      }
      const effScore = rawW * (gridBoost && c.nearSub <= 2.0 ? 1.25 : 1.0);
      if (effScore > bestEffScore) { bestEffScore = effScore; bestRawW = rawW; best = c; }
    }
    if (!best || bestRawW <= 0) break;
    let newly = 0;
    for (let j = 0; j < cands.length; j++) {
      if (!cands[j].covered && haversineKm(best.lat, best.lon, cands[j].lat, cands[j].lon) <= R) {
        cands[j].covered = true; newly++;
      }
    }
    let nearestLocality = "";
    let bestAncKm = Infinity;
    ZONE_ANCHORS.forEach(([, aname, ala, alo]) => {
      const d = haversineKm(best.lat, best.lon, ala, alo);
      if (d < bestAncKm) { bestAncKm = d; nearestLocality = aname; }
    });
    const fm = fleetChargerMix(zoneById[best.zone] || {}, 6);
    chosen.push({
      rank: k + 1, lat: best.lat, lon: best.lon, zone: best.zone, locality: nearestLocality,
      nearest: best.nearest, nearSub: best.nearSub, gain: newly, weightGain: bestRawW,
      hardware: fm.archetype, baySplit: fm.baySplit, lightPct: Math.round(fm.lightShare * 100)
    });
  }

  lastMclpChosen = chosen;
  const coveredW = chosen.reduce((a, b) => a + b.weightGain, 0);
  const pctCov = cands.length ? ((coveredW / totalWeight) * 100).toFixed(1) : "0.0";
  sumEl.innerHTML = chosen.length
    ? `<b>Result:</b> ${chosen.length} capacity-aware priority hub(s) (min spacing ${minHubSpacingKm.toFixed(1)} km) cover <b>${pctCov}%</b> of capacity-adjusted unmet demand (${cands.length} candidate cells) at R = ${R} km. Sites are candidate grid cells requiring a site survey.`
    : `No underserved spatial cells remain beyond ${(R * 0.4).toFixed(1)} km from existing stations at R = ${R} km.`;

  renderMclpCurve(chosen, totalWeight);
  drawMclpMap(chosen, R);

  tblEl.innerHTML =
    `<tr><th>Rank</th><th>Zone &amp; Locality</th><th>Recommended 6-Bay Hardware Mix</th><th>Coordinates</th><th class="num">Gap / Sub-Stn</th></tr>` +
    (chosen.length
      ? chosen.map(x => {
          const osm = `https://www.openstreetmap.org/?mlat=${x.lat.toFixed(5)}&mlon=${x.lon.toFixed(5)}#map=15/${x.lat.toFixed(5)}/${x.lon.toFixed(5)}`;
          return `<tr><td><b>#${x.rank}</b></td>` +
            `<td><b>${esc(zoneShort[x.zone] || x.zone)}</b> (${esc(x.zone)})<br><span class="mut">near ${esc(x.locality)}</span></td>` +
            `<td><b>${esc(x.baySplit)}</b><br><span class="mut">${esc(x.hardware)} · ${x.lightPct}% 2W/3W · +${x.gain} cells</span></td>` +
            `<td><code>${x.lat.toFixed(4)}, ${x.lon.toFixed(4)}</code><br><a href="${osm}" target="_blank" rel="noopener" style="font-size:12px">Open pin ↗</a></td>` +
            `<td class="num"><b>${x.nearest.toFixed(1)} km</b> to charger<br><span class="mut">${Number.isFinite(x.nearSub) ? x.nearSub.toFixed(1) + " km to substation-hosted site" : "—"}</span></td></tr>`;
        }).join("")
      : `<tr><td colspan="5" class="mut">Try increasing coverage radius or adjusting N.</td></tr>`);
}

let mclpMap = null, mclpLayer = null;
function mclpFit() {
  if (!mclpMap) return;
  mclpMap.invalidateSize();
  const b = L.latLngBounds(REAL_DATA.map(s => [s.lat, s.lon]));
  if (b.isValid()) mclpMap.fitBounds(b, { padding: [24, 24], maxZoom: 13, animate: false });
}
function drawMclpMap(chosen, R) {
  const el = $("#mclp-map");
  if (!el || typeof L === "undefined") return;
  if (!mclpMap) {
    mclpMap = L.map("mclp-map").setView([17.41, 78.45], 11);
    L.tileLayer("https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&gl=IN&hl=en", { maxZoom: 19, attribution: "© Google Maps (India)" }).addTo(mclpMap);
    mclpLayer = L.layerGroup().addTo(mclpMap);
    window.__mclpRefit = mclpFit;
  }
  mclpLayer.clearLayers();
  REAL_DATA.forEach(s => L.circleMarker([s.lat, s.lon], { radius: 3.5, color: "#ffffff", weight: 1, fillColor: "#6b7f8f", fillOpacity: 0.9, interactive: false }).addTo(mclpLayer));
  chosen.forEach(x => {
    L.circle([x.lat, x.lon], { radius: R * 1000, color: "#d9822b", weight: 1.5, dashArray: "5 4", fillColor: "#f0a03c", fillOpacity: 0.13, interactive: false }).addTo(mclpLayer);
    L.circleMarker([x.lat, x.lon], { radius: 11, color: "#ffffff", weight: 2, fillColor: "#d9822b", fillOpacity: 1 })
      .bindTooltip("#" + x.rank, { permanent: true, direction: "center", opacity: 1 }).addTo(mclpLayer);
  });
  mclpFit();
}

function switchRealTab(tabName) {
  $$(".dash-tab").forEach(btn => {
    const on = btn.dataset.tab === tabName;
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  ["overview", "demand", "optimizer"].forEach(t => {
    const panel = $("#tab-" + t);
    if (panel) panel.hidden = (t !== tabName);
  });
  if (tabName === "optimizer") {
    if (!window.__mclpRan) { window.__mclpRan = true; runMclpOptimizer(); }
    else if (window.__mclpRefit) setTimeout(window.__mclpRefit, 30);
  }
}

$$(".dash-tab").forEach(btn => btn.addEventListener("click", () => switchRealTab(btn.dataset.tab)));
if ($("#mclp-run")) $("#mclp-run").addEventListener("click", runMclpOptimizer);
if ($("#mclp-grid")) $("#mclp-grid").addEventListener("change", runMclpOptimizer);
if ($("#mclp-export")) $("#mclp-export").addEventListener("click", () => {
  if (!lastMclpChosen.length) return;
  const cols = ["rank", "zone_id", "nearest_locality", "recommended_hardware", "recommended_6bay_split", "latitude", "longitude", "nearest_existing_km", "nearest_substation_km", "underserved_cells_covered"];
  const lines = lastMclpChosen.map(x => [
    x.rank, x.zone, x.locality, x.hardware, x.baySplit, x.lat.toFixed(5), x.lon.toFixed(5),
    x.nearest.toFixed(2), Number.isFinite(x.nearSub) ? x.nearSub.toFixed(2) : "", x.gain
  ].map(v => JSON.stringify(v)).join(","));
  const blob = new Blob([[cols.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "shakthinav_mclp_recommended_sites.csv";
  a.click();
  URL.revokeObjectURL(a.href);
});
// MCLP runs lazily when Tab 3 (Site Optimizer) is opened for instant initial page load.

window.addEventListener("shakthinav:labelmode", () => {
  renderDashboard();
  if (window.__mclpRan) runMclpOptimizer();
});
