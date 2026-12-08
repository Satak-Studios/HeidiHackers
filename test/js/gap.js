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
    const ev = z.ev2025 + z.ev2026;
    const realUsable = st.reduce((sum, s) => sum + usableConnectors(s, 0), 0);
    return { ...z, st, n, c, C, ok: C >= CONF_THRESHOLD,
      cover: FIELDS.map(([, f]) => n ? st.filter(f).length / n : 0),
      ev, growth: z.ev2026 / z.ev2025 - 1,
      evPerStation: n ? ev / n : null,
      realUsable,
      evPerRealConn: realUsable > 0 ? ev / realUsable : null,
      per10k: n ? n / (ev / 1e4) : 0 };
  });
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
    `<p class="verdict bad">Below the 0.60 line (tick on ring): gap verdicts suppressed, zones shown as <b>Insufficient data</b>.</p>`;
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
  $("#real-takeaway").innerHTML = `<b>Takeaway:</b> ${esc(top.short)} carries the most EVs per mapped station (${fmt(Math.round(top.evPerStation))}). ` +
    `Overall confidence is only ${mean(rows.map(r => r.C)).toFixed(2)}, below 0.60, so we rank zones for <b>audit priority</b> and do not declare a gap. ` +
    `Next: operator feeds and official RTA boundaries.`;
}

function renderRealDashboard(rows) {
  const outside = REAL_DATA.filter(s => s.zone === "outside").length;
  const withDetail = REAL_DATA.filter(s => s.known).length;
  const totalEv = rows.reduce((a, r) => a + r.ev, 0);

  const overallC = Object.keys(CONF_WEIGHTS).reduce((a, k) => a + CONF_WEIGHTS[k] * mean(REAL_DATA.map(s => s.comp[k])), 0);
  $("#kpis").innerHTML = [
    [fmt(REAL_DATA.length), "real station locations", ""],
    [fmt(totalEv), "EVs registered 2025–26 (5 zones)", ""],
    [overallC.toFixed(2), "data confidence C (needs ≥ 0.60)", overallC >= CONF_THRESHOLD ? "" : " kpi-bad"],
    [`${rows.filter(r => r.ok).length} of ${rows.length}`, "zones cleared for gap verdicts", ""]
  ].map(([b, t, c]) => `<div class="kpi${c}"><b>${b}</b><span>${t}</span></div>`).join("");
  renderConfPanel(rows);
  renderQuadrant(rows);
  renderEvPerStation(rows);

  $("#zone-table").innerHTML =
    `<tr><th>Zone</th><th class="num">Stations</th><th class="num">EVs 2025</th><th class="num">EVs 2026</th><th class="num">YoY</th><th class="num">EVs / station</th><th>REAL confidence C</th><th>Gap result</th></tr>` +
    rows.map(r => `<tr><td><b>${r.short}</b> <span class="mut">${r.id}</span></td><td class="num">${r.n}</td><td class="num">${fmt(r.ev2025)}</td><td class="num">${fmt(r.ev2026)}</td>` +
      `<td class="num">+${Math.round(r.growth * 100)}%</td><td class="num"><b>${r.evPerStation ? fmt(r.evPerStation ? Math.round(r.evPerStation) : 0) : "—"}</b></td><td>${meter(r.C, !r.ok)}</td>` +
      `<td>${r.ok ? '<span class="pill ok">Can be classified</span>' : '<span class="pill bad">Insufficient data</span>'}</td></tr>`).join("") +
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
    `<b>Coordinate quality.</b> No source says how a coordinate was obtained, so every station scores ${COORD_UNKNOWN} until the team confirms a rule.`,
    `<b>Zone boundaries.</b> Zones are nearest-anchor approximations. Real RTA polygons would lift the boundary score.`,
    `<b>Operator feeds.</b> Station counts are far below the roughly 600 Hyderabad stations reported by state officials, so EVs per charger would be overstated.`
  ].map(t => `<li>${t}</li>`).join("");

  $("#dbscan-table").innerHTML = `<tr><th>Setting</th><th class="num">Clusters</th><th class="num">Isolated chargers</th><th class="num">Stations in a cluster</th></tr>` +
    [0.5, 1, 2.5, 5].map(e => { const r = runDbscan(REAL_DATA, e); return `<tr><td>ε = ${e} km, MinPts = 4</td><td class="num">${r.clusters}</td><td class="num">${r.noise}</td><td class="num">${REAL_DATA.length - r.noise} (${pct((REAL_DATA.length - r.noise) / REAL_DATA.length)})</td></tr>`; }).join("");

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
      (z.st.filter(s => s.isSubstation).length ? `<li><b>Grid-ready anchor:</b> ${z.st.filter(s => s.isSubstation).length} TSSPDCL substation site(s) already mapped in this zone.</li>` : "") +
      `<li><b>Lift confidence C (${z.C.toFixed(2)} → ≥0.60):</b> Ingest official RTA boundary polygon &amp; operator status feed before locking site capex.</li>` +
      `</ul>` +
      `<div class="rec-foot">Real-data audit priority · final gap score G remains suppressed until C ≥ 0.60.</div>` +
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
      `<div class="zt-areas">Capex est.: ₹${(z.q.sites * 19 / 100).toFixed(1)} Cr upstream</div>` +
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
        `<div><b>₹${(z.q.sites * 19 / 100).toFixed(1)} Cr</b><span>Indicative upstream infra (up to ₹${(z.q.sites * 19 * 0.8 / 100).toFixed(1)} Cr PM E-DRIVE)</span></div>` +
        `</div>` +
        `<p class="note" style="margin:8px 0 0"><b>Localities:</b> ${esc(anchors.join(", "))} · <b>Mix:</b> ~${fmt(z.dcFast)} DC Fast, ~${fmt(z.acDest)} AC Type 2, ~${fmt(z.acLight)} 2W/3W bays.</p>`;
      const clr = $("#btn-clear-sim-zone");
      if (clr) clr.onclick = () => { selectedZoneFilter = "ALL"; renderDashboard(); };
    }
  }
}

function renderRealRecommendations(rows) {
  renderRealZoneTilesAndDropdown(rows);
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
  $("#sim-mix-chart").innerHTML = donut(Object.entries(mixCounts).sort((a, b) => b[1] - a[1]).map(([type, count], i) => ({ label: type, value: count, color: mixColors[i % mixColors.length] })),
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
    // Suggested MoP-aligned charger mix (40% DC fast CCS2, 40% AC Type 2 destination, 20% 2W/3W AC-001)
    const dcFast = Math.max(1, Math.round(q.extra * 0.40));
    const acDest = Math.max(1, Math.round(q.extra * 0.40));
    const acLight = Math.max(0, q.extra - dcFast - acDest);
    return { ...z, q, evPerConn, mult, urgency, dcFast, acDest, acLight };
  }).sort((a, b) => b.urgency - a.urgency);

  // PM E-DRIVE indicative upstream benchmark: ₹19L per ~150 kW 6-bay hub (BEE benchmark), up to 80% public/transit upstream subsidy
  const UPSTREAM_LAKH_PER_SITE = 19;
  const PM_EDRIVE_SUBSIDY_RATE = 0.80;
  const fmtCrore = lakhs => "₹" + (lakhs / 100).toFixed(1) + " Cr";

  const totalRecExtra = scoredZones.reduce((s, z) => s + z.q.extra, 0);
  const totalRecSites = scoredZones.reduce((s, z) => s + z.q.sites, 0);
  const totalUpstreamLakhs = totalRecSites * UPSTREAM_LAKH_PER_SITE;
  const totalSubsidyLakhs = totalUpstreamLakhs * PM_EDRIVE_SUBSIDY_RATE;
  const topZone = scoredZones[0];
  const avgEvPerConn = zoneUsable > 0 ? (zoneEv0 / zoneUsable).toFixed(1) : "—";

  $("#sim-rec-summary").innerHTML =
    `<div><b>${topZone.short} (${topZone.id})</b><span>Top rollout priority (heaviest load: ${topZone.evPerConn.toFixed(1)} EVs/charger)</span></div>` +
    `<div><b>${avgEvPerConn} : 1</b><span>5-zone avg EVs per usable charger (target ${rVal}:1)</span></div>` +
    `<div><b>+${fmt(totalRecSites)} sites</b><span>+${fmt(totalRecExtra)} connectors (${recLabel}, ${tVal} yrs)</span></div>` +
    `<div><b>${fmtCrore(totalUpstreamLakhs)}</b><span>Est. upstream infra (up to ${fmtCrore(totalSubsidyLakhs)} PM E-DRIVE 80% support)</span></div>`;

  if ($("#zone-select")) $("#zone-select").value = selectedZoneFilter;
  const simVisible = selectedZoneFilter === "ALL" ? scoredZones : scoredZones.filter(z => z.id === selectedZoneFilter);
  $("#sim-rec-grid").innerHTML = simVisible.map(z => {
    const idx = scoredZones.findIndex(r => r.id === z.id);
    const tier = idx === 0 ? ["p1", "bad", "Priority 1 · Urgent"] : idx <= 2 ? ["p2", "sim", "Priority 2 · High"] : ["p3", "mode-real", "Priority 3 · Planned"];
    const zUpstreamL = z.q.sites * UPSTREAM_LAKH_PER_SITE;
    const zSubL = zUpstreamL * PM_EDRIVE_SUBSIDY_RATE;
    const gridNote = z.substations
      ? `<b>Grid fast-track:</b> ${z.substations} mapped TSSPDCL substation site${z.substations === 1 ? "" : "s"} already in zone — prioritize for rapid DC fast-charger expansion.`
      : `<b>Grid readiness:</b> Coordinate with TSSPDCL for upstream LT/HT feeder upgrades on priority corridors.`;
    return `<div class="rec-card ${tier[0]}">` +
      `<div class="rec-head"><b>#${idx + 1} ${z.short} (${z.id})</b><span class="badge ${tier[1]}">${tier[2]}</span></div>` +
      `<div class="rec-metrics">` +
      `<div><b>${z.evPerConn.toFixed(1)} : 1</b><span>EVs / usable charger (${z.mult.toFixed(1)}× target)</span></div>` +
      `<div><b>+${fmt(z.q.sites)} sites</b><span>+${fmt(z.q.extra)} connectors · G = ${z.G.toFixed(2)}</span></div>` +
      `</div>` +
      `<ul class="rec-actions">` +
      `<li><b>Suggested charger mix:</b> ~${fmt(z.dcFast)} DC Fast (CCS2 60–120 kW), ~${fmt(z.acDest)} AC Destination (Type 2 7.4–22 kW), ~${fmt(z.acLight)} 2W/3W (3.3 kW).</li>` +
      `<li><b>PM E-DRIVE upstream est.:</b> ~${fmtCrore(zUpstreamL)} total (up to ${fmtCrore(zSubL)} at 80% public-hub benchmark).</li>` +
      `<li>${gridNote}</li>` +
      `<li><b>Immediate win:</b> Repair ${fmt(z.faultConn)} faulted simulated connectors &amp; verify ${fmt(z.unkConn)} unknown units before greenfield build.</li>` +
      `</ul>` +
      `<div class="rec-foot">Illustrative scenario rollout · real confidence C remains ~0.21 (requires field verification).</div>` +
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
  $("#sim-takeaway").innerHTML = `<b>Takeaway:</b> ${esc(gapSorted[0].short)} scores highest on the illustrative gap score (G ${gapSorted[0].G.toFixed(2)}); ${esc(topZone.short)} has the heaviest charger load and tops the rollout ranking. ` +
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
    `<div class="assump-item"><b>PM E-DRIVE benchmark</b>₹19L/hub upstream (150 kW) · up to 80% public/transit support</div>` +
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
  else { renderRealDashboard(realRows); renderGapMap(realRows); }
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
$("#rec-growth").addEventListener("change", () => {
  if (syntheticMode) renderSyntheticDashboard(buildRealRows());
});
if ($("#zone-select")) {
  $("#zone-select").addEventListener("change", e => {
    selectedZoneFilter = e.target.value || "ALL";
    renderDashboard();
  });
}

renderDashboard();


/* ---- zone map (real view): zones are nearest-anchor approximations, no official RTA polygons yet ---- */
var gapMapObj, gapMapLayer;
function renderGapMap(rows) {
  const box = $("#gap-map");
  const g = rows.map(r => `${r.short} +${Math.round(r.growth * 100)}%`).join(" · ");
  $("#map-vintage").innerHTML = `<b>Data vintage.</b> Stations: April-2024 government list plus Open Charge Map / OSM records. EVs: VAHAN registrations, 2025 vs 2026 to early December. Observed growth ${g}: all five zones are above the 35% High scenario even with 2026 incomplete, so the preset scenarios are conservative. Zone edges are approximate.`;
  if (typeof L === "undefined") { box.innerHTML = '<p class="note" style="padding:12px">The map library needs an internet connection and did not load. The tables below still work.</p>'; return; }
  if (!gapMapObj) {
    gapMapObj = L.map(box).setView([17.40, 78.45], 11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap contributors" }).addTo(gapMapObj);
    gapMapLayer = L.layerGroup().addTo(gapMapObj);
  }
  setTimeout(() => gapMapObj.invalidateSize(), 50);          // map may have been created or revealed while hidden
  gapMapLayer.clearLayers();
  const by = {}; rows.forEach(r => by[r.id] = r);
  const vs = rows.map(r => r.evPerStation).filter(v => v != null), lo = Math.min(...vs), hi = Math.max(...vs);
  const col = r => `hsl(205,70%,${82 - 45 * (hi > lo ? (r.evPerStation - lo) / (hi - lo) : 0.5)}%)`, step = 0.01;
  for (let la = 17.29; la < 17.50; la += step) for (let lo2 = 78.30; lo2 < 78.60; lo2 += step) {
    const z = zoneOf({ lat: la + step / 2, lon: lo2 + step / 2 });
    if (z === "outside" || !by[z] || by[z].evPerStation == null) continue;
    L.rectangle([[la, lo2], [la + step, lo2 + step]], { stroke: false, fillColor: col(by[z]), fillOpacity: 0.5, interactive: false }).addTo(gapMapLayer);
  }
  ZONES.forEach(z => {
    const an = ZONE_ANCHORS.filter(a => a[0] === z.id), r = by[z.id];
    L.circleMarker([mean(an.map(a => a[2])), mean(an.map(a => a[3]))], { radius: 0, opacity: 0, fillOpacity: 0 })
      .bindTooltip(`${z.short} · ${fmt(Math.round(r.evPerStation))} EVs/station · C ${r.C.toFixed(2)}`, { permanent: true, direction: "center" }).addTo(gapMapLayer);
  });
  REAL_DATA.forEach(s => L.circleMarker([s.lat, s.lon], { radius: 2.5, color: "#1d3342", weight: 1, fillOpacity: 0.8 }).addTo(gapMapLayer));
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
