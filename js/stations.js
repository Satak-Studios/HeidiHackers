"use strict";
/* stations.js - map, filters, station list and station detail (index.html). */

const PAGE_SIZE = 60;
let shown = PAGE_SIZE, selected = null;
let statusSimulation = false; // UI-only demo overlay; never mutates DATA or analytics inputs.
let connectorSimulation = false; // Synthetic connector examples are display-only; never added to DATA.

const STATUS_COLOUR = { "Operational": "#14794f", "Not Operational": "#b3261e", "Unknown": "#7a8b99" };
function speedPinColor(s) {
  if (s.kw >= 50) return "#1d4ed8";
  if (s.kw >= 22) return "#0d9488";
  if (s.kw > 0) return "#d97706";
  return "#7a8b99";
}
function stationRichness(s) {
  let sc = s.kw >= 50 ? 4 : s.kw >= 22 ? 3 : s.kw > 0 ? 2 : 0;
  if (s.conn.some(c => c.type && c.type !== "Unknown")) sc += 2;
  if (s.connKnown > 0) sc += 1;
  if (s.operator) sc += 1;
  if (s.status && s.status !== "Unknown") sc += 1;
  return sc;
}

/* ---------- filters ---------- */
const chargerTypes = [...new Set(DATA.flatMap(s => s.conn.map(c => c.type)).filter(t => t && t !== "Unknown"))].sort();
function populateChargerFilter() {
  const prev = $("#ft").value;
  $("#ft").innerHTML = `<option value="">Any</option>` +
    chargerTypes.map(t => `<option value="${esc(t)}">${esc(ChargerLabels.format(t))}</option>`).join("");
  $("#ft").value = prev;
}
populateChargerFilter();
if (ACTIVE_CUSTOM && $("#fz-wrap")) {
  const zCounts = {};
  DATA.forEach(s => { const z = (s.zone || "").trim(); if (z && z !== "Unknown") zCounts[z] = (zCounts[z] || 0) + 1; });
  const zNames = Object.keys(zCounts).sort((a, b) => a.localeCompare(b));
  if (zNames.length > 1) {
    const isIndia = ACTIVE_CUSTOM.id === "india";
    $("#fz-label").textContent = isIndia ? "State / UT" : "Zone / District";
    $("#fz").innerHTML = `<option value="">${isIndia ? "All states & UTs" : "All zones"} (${fmtInt(DATA.length)})</option>` +
      zNames.map(z => `<option value="${esc(z)}">${esc(z)} (${fmtInt(zCounts[z])})</option>`).join("");
    $("#fz-wrap").hidden = false;
  }
}
$("#banner").textContent = ACTIVE_CUSTOM && ACTIVE_CUSTOM.bundled
  ? `Built-in dataset: ${DATA.length} sites from "${ACTIVE_CUSTOM.name}" (CPO API snapshot, Nov 2026, merged with open sources). Source statuses are not live. ${ACTIVE_CUSTOM.note || ""}`
  : ACTIVE_CUSTOM
  ? `Custom CSV active: ${DATA.length} sites loaded from "${ACTIVE_CUSTOM.name}" in this browser. Use the dataset switcher in the menu or filters to switch back to the bundled ${BUNDLED_COUNT}-site dataset.`
  : `Data note: ${DATA.length} real Hyderabad sites from Telangana govt list (Apr 2024), Nov 2026 live CPO API snapshot, Open Charge Map & OpenStreetMap. Most sources do not report ` +
    `charger type, power or vehicle brands ("Not reported"). Source statuses are not live.`;

if ($("#btn-map-reset")) $("#btn-map-reset").hidden = !ACTIVE_CUSTOM;
if ($("#btn-map-sample")) $("#btn-map-sample").onclick = () => CustomDataset.downloadSample();
if ($("#btn-map-reset")) $("#btn-map-reset").onclick = () => { CustomDataset.setActive("hyd"); location.reload(); };
if ($("#btn-map-csv")) $("#btn-map-csv").onclick = () => {
  const file = $("#map-csv-file").files && $("#map-csv-file").files[0];
  if (!file) { $("#map-csv-msg").textContent = "Choose a .csv file first."; return; }
  const reader = new FileReader();
  reader.onload = () => {
    const parsed = CustomDataset.parseCsv(reader.result, file.name);
    if (!parsed.ok) { $("#map-csv-msg").textContent = parsed.error; return; }
    const saved = CustomDataset.save(parsed.payload);
    if (!saved.ok) { $("#map-csv-msg").textContent = saved.error; return; }
    location.reload();
  };
  reader.readAsText(file);
};

// Deterministic pseudo-random status for repeatable demos. The underlying source status is untouched.
function simulatedStatus(s) {
  const r = seeded(hashStr("shakthinav-status-demo:" + s.id))();
  return r < 0.62 ? "Operational" : r < 0.82 ? "Not Operational" : "Unknown";
}
function displayStatus(s) { return statusSimulation ? simulatedStatus(s) : (s.status || "Unknown"); }

// Stable illustrative connector examples for stations whose source has no usable connector metadata.
// These objects are never inserted into DATA and are never used by filters, exports or analytics.
function illustrativeConnectors(s) {
  const r = seeded(hashStr("shakthinav-connector-demo:" + s.id));
  const choices = [
    { type: "CCS2", kw: 60 }, { type: "CCS2", kw: 120 }, { type: "CCS2", kw: 30 },
    { type: "Type 2 (AC)", kw: 7.4 }, { type: "Type 2 (AC)", kw: 22 },
    { type: "Type 6 (LEVDC)", kw: 3.3 }, { type: "Type 7 (LECCS)", kw: 3.0 },
    { type: "Bharat AC-001", kw: 3.3 }
  ];
  const n = 1 + Math.floor(r() * 3), rows = [];
  for (let i = 0; i < n; i++) {
    const c = choices[Math.floor(r() * choices.length)];
    rows.push({ type: c.type, kw: c.kw, qty: 1 + Math.floor(r() * 2) });
  }
  return rows;
}
function hasSourceConnectorDetails(s) { return s.conn.some(c => (c.type && c.type !== "Unknown") || c.kw || c.qty); }
function statusModeNote(s) {
  return statusSimulation
    ? `<p class="sim-callout"><span class="badge sim">SIMULATED STATUS</span> Demo status only. Source-reported status: <b>${esc(s.status || "Unknown")}</b>. Excluded from planning calculations.</p>`
    : `<p class="note">Source-reported status · not a live availability feed.</p>`;
}

$("#status-sim").addEventListener("change", e => {
  statusSimulation = e.target.checked;
  $("#status-sim-note").hidden = !statusSimulation;
  if ($("#legend-speed")) $("#legend-speed").hidden = statusSimulation;
  if ($("#legend-status")) $("#legend-status").hidden = !statusSimulation;
  if (selected) pick(selected); else render();
  say(statusSimulation ? "Simulation mode enabled. Pins show simulated statuses." : "Simulation mode disabled. Pins show real reported charger speeds.");
});

// Illustrative connectors toggle removed; only Simulate status remains on the map page.

function stationDisplayVehicles(s) {
  if (hasSourceConnectorDetails(s)) return s.veh;
  return connectorSimulation ? inferStationVehicles(illustrativeConnectors(s)) : [];
}
function filtered() {
  const q = $("#q").value.toLowerCase(), z = $("#fz") ? $("#fz").value : "", t = $("#ft").value, k = +$("#fk").value, v = $("#fv").value, d = $("#fd").value;
  const nearOnly = $("#only-near").checked && user, rKm = nearOnly ? radiusKm() : 0;
  return DATA.filter(s =>
    (!q || (s.name + " " + s.operator + " " + s.address + " " + (s.zone || "")).toLowerCase().includes(q)) &&
    (!z || (s.zone || "").trim() === z) &&
    (!t || s.conn.some(c => c.type === t)) &&
    (!k || s.kw >= k) &&
    (!v || stationDisplayVehicles(s).includes(v)) &&
    (!d || (d === "substation" ? s.isSubstation : s.known)) &&
    (!nearOnly || distKm(s) <= rKm));
}

/* ---------- your location, nearest charger ---------- */
let user = null, picking = false;                    // user = { lat, lon, isGps }
const radiusKm = () => +$("#radius").value;
const distKm = s => haversineKm(user.lat, user.lon, s.lat, s.lon);
const fmtKm = km => km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(2) + " km";
function nearestStation() { let b = null; if (user) DATA.forEach(s => { const km = distKm(s); if (!b || km < b.km) b = { s, km }; }); return b; }
function setUser(lat, lon, isGps) {
  user = { lat, lon, isGps };
  $("#loc-msg").textContent = isGps ? "Using your GPS location." : "Using the point you picked on the map.";
  const n = nearestStation(), box = $("#nearest"); box.hidden = false;
  box.innerHTML = `<div class="card" style="margin:8px 0"><div class="muted">Nearest EV charger</div><b style="font-size:20px">${fmtKm(n.km)}</b><br>${esc(n.s.name)}<br>` +
    `<button class="btn alt" id="goto-nearest">Show details</button></div>`;
  $("#goto-nearest").onclick = () => pick(n.s.id);
  shown = PAGE_SIZE; render(); map.setView([lat, lon], 13); say("Nearest charger " + fmtKm(n.km) + " away: " + n.s.name);
}
$("#btn-locate").onclick = () => {
  if (!navigator.geolocation) { $("#loc-msg").textContent = "Your browser cannot share its location."; return; }
  $("#loc-msg").textContent = "Finding your location…";
  navigator.geolocation.getCurrentPosition(p => setUser(p.coords.latitude, p.coords.longitude, true),
    () => { $("#loc-msg").textContent = "Location not available. Use Pick on map instead."; });
};
$("#btn-pick").onclick = () => { picking = true; $("#loc-msg").textContent = "Click the map to set your location."; };
["#radius", "#only-near"].forEach(i => $(i).addEventListener("input", () => { shown = PAGE_SIZE; render(); }));

/* ---------- demand scenario (indicative, same formula as the Gap view) ---------- */
function renderScenario() {
  const g = GROWTH[$("#scenario").value];
  let extra = 0, sites = 0;                                  // summed zone by zone, so it matches the Gap view table
  ZONES.forEach(z => {
    const existing = DATA.filter(s => zoneOf(s) === z.id).reduce((a, s) => a + usableConnectors(s), 0);
    const q = requirement(z.ev2025 + z.ev2026, g, 3, 40, existing, 6);
    extra += q.extra; sites += q.sites;
  });
  $("#scenario-note").textContent = `Across the five zones in 3 years: about ${extra.toLocaleString("en-IN")} extra connectors (${sites.toLocaleString("en-IN")} new sites of 6). ` +
    `Indicative upper bound: EVs are 2025-26 registrations and most stations report no connector count. Details on the Gap view.`;
}
$("#scenario").addEventListener("input", renderScenario);

/* ---------- map ---------- */
const map = L.map("map").setView([17.41, 78.45], 11);
if (ACTIVE_CUSTOM && DATA.length) {
  const bounds = L.latLngBounds(DATA.map(s => [s.lat, s.lon]));
  const fit = () => { map.invalidateSize(); if (bounds.isValid()) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14, animate: false }); };
  fit(); window.addEventListener("load", fit);
}
L.tileLayer("https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&gl=IN&hl=en", { maxZoom: 19, attribution: "© Google Maps (India)" }).addTo(map);
map.whenReady(() => setTimeout(() => map.invalidateSize(), 150));
window.addEventListener("resize", () => map.invalidateSize());
const layer = L.layerGroup().addTo(map);
map.on("click", e => { if (picking) { picking = false; setUser(e.latlng.lat, e.latlng.lng, false); } });

const RING = { working: "#2fd18f", unavailable: "#e5595a", conflict: "#a77be0" };   // community-reported status ring
const CLUSTER_COLOURS = ["#7c3aed", "#db2777", "#059669", "#ea580c", "#2563eb", "#9333ea", "#dc2626", "#0891b2"];

function drawClusters() {
  if (!$("#show-clusters").checked) { $("#cluster-note").textContent = ""; return; }
  const eps = +$("#eps").value, res = runDbscan(DATA, eps);
  $("#cluster-note").textContent = `${res.clusters} clusters and ${res.noise} isolated chargers at ε = ${eps} km. Dashed circles are clusters, grey dotted rings are isolated chargers.`;
  const groups = Array.from({ length: res.clusters }, () => []);
  DATA.forEach((s, i) => { if (res.labels[i] >= 0) groups[res.labels[i]].push(s); });
  for (let c = 0; c < res.clusters; c++) {
    const m = groups[c];
    const la = m.reduce((a, s) => a + s.lat, 0) / m.length, lo = m.reduce((a, s) => a + s.lon, 0) / m.length;
    L.circle([la, lo], { radius: (Math.max(...m.map(s => haversineKm(la, lo, s.lat, s.lon))) + 0.2) * 1000,
      color: CLUSTER_COLOURS[c % CLUSTER_COLOURS.length], weight: 2.5, dashArray: "7 5", fillOpacity: 0.18, interactive: false }).addTo(layer);
  }
  if (res.noise <= 800) DATA.forEach((s, i) => { if (res.labels[i] === -1) L.circleMarker([s.lat, s.lon], { radius: 11, color: "#1e293b", weight: 2.2, dashArray: "3 3", fill: false, interactive: false }).addTo(layer); });
}

function drawExamples() {
  [["#show-mech", MECHANIC_EXAMPLES, "#f0a03c", "mechanic"], ["#show-p2p", P2P_EXAMPLES, "#4aa8ff", "P2P host"]].forEach(([box, rows, colour, kind]) => {
    if (!$(box).checked) return;
    rows.forEach(([name, la, lo]) => L.circleMarker([la, lo], { radius: 7, fillColor: colour, fillOpacity: 1, color: "#ffffff", weight: 1.5 })
      .bindTooltip(name + " (illustrative " + kind + ", not a real listing)", { direction: "bottom", offset: [0, 14], opacity: 0.96, sticky: false }).addTo(layer));
  });
}
function drawUser() {
  if (!user) return;
  L.circle([user.lat, user.lon], { radius: radiusKm() * 1000, color: "#57B9FF", weight: 1.5, fillOpacity: 0.07, interactive: false }).addTo(layer);
  L.circleMarker([user.lat, user.lon], { radius: 8, fillColor: "#517891", fillOpacity: 1, color: "#ffffff", weight: 3 }).bindTooltip("You are here", { direction: "bottom", offset: [0, 14], opacity: 0.96, sticky: false }).addTo(layer);
  const n = nearestStation();
  if (n) L.polyline([[user.lat, user.lon], [n.s.lat, n.s.lon]], { color: "#2fd18f", weight: 2, dashArray: "5 6", interactive: false }).addTo(layer);
}

function drawMap(list) {
  layer.clearLayers();
  drawClusters();
  drawExamples();
  drawUser();
  if (list.length > 1500) {
    // Large datasets (e.g. the 10,000-site India file): draw all pins on one canvas instead of one SVG node each.
    const reported = new Set(reports.map(r => r.stationId));
    layer.addLayer(L.pointLayer(list.map(s => {
      const on = selected === s.id, ring = reported.has(s.id) ? RING[getCommunityStatus(s.id).key] : null, status = displayStatus(s);
      return { id: s.id, lat: s.lat, lon: s.lon, r: on ? 10 : 5, w: on ? 3 : ring ? 3 : 1.2, stroke: on ? "#ffb000" : ring || "#ffffff",
        fill: statusSimulation ? (STATUS_COLOUR[status] || STATUS_COLOUR.Unknown) : speedPinColor(s),
        tip: statusSimulation ? `${esc(s.name)} · ${esc(status)} (simulated)` : `${esc(s.name)} · ${s.kw ? s.kw + " kW" : "Power not reported"}` };
    }), { onClick: it => pick(it.id) }));
    return;
  }
  list.forEach(s => {
    const on = selected === s.id, ring = RING[getCommunityStatus(s.id).key], status = displayStatus(s);
    const fill = statusSimulation ? (STATUS_COLOUR[status] || STATUS_COLOUR.Unknown) : speedPinColor(s);
    const tip = statusSimulation
      ? `${esc(s.name)} · ${esc(status)} (simulated)`
      : `${esc(s.name)} · ${s.kw ? s.kw + " kW" : "Power not reported"}`;
    L.circleMarker([s.lat, s.lon], {
      radius: on ? 10 : 6, weight: on ? 3 : ring ? 3.5 : 1.5, color: on ? "#ffb000" : ring || "#ffffff",
      fillColor: fill, fillOpacity: 1
    }).bindTooltip(tip, { direction: "bottom", offset: [0, 14], opacity: 0.96, sticky: false }).on("click", () => pick(s.id)).addTo(layer);
  });
}

/* ---------- compact station card helpers ---------- */
function connectorSummary(s) {
  const realTypes = [...new Set(s.conn.map(c => c.type).filter(t => t && t !== "Unknown"))];
  const hasReal = hasSourceConnectorDetails(s);
  if (hasReal) {
    const power = s.kw ? `<b>${s.kw} kW</b> max` : `<span class="spec-muted">Power not reported</span>`;
    const types = realTypes.length ? realTypes.map(t => ChargerLabels.html(t, s.kw)).join(", ") : (s.connKnown ? `${s.connKnown} connector${s.connKnown === 1 ? "" : "s"}` : `<span class="spec-muted">Connector type not reported</span>`);
    const vehs = inferStationVehicles(s.conn);
    const vehHtml = vehs.length ? `<span class="spec-sep">|</span><span class="veh-chip" title="Inferred from connector standard">${esc(vehs.join(", "))}</span>` : "";
    return { html: `${power}<span class="spec-sep">|</span><span>${types}</span>${vehHtml}`, isSimDetails: false };
  }
  if (connectorSimulation) {
    const demo = illustrativeConnectors(s);
    const maxKw = Math.max(...demo.map(c => c.kw));
    const types = [...new Set(demo.map(c => c.type))].map(t => ChargerLabels.html(t, maxKw)).join(", ");
    const vehs = inferStationVehicles(demo);
    const vehHtml = vehs.length ? `<span class="spec-sep">|</span><span class="spec-sim">${esc(vehs.join(", "))} (inferred)</span>` : "";
    return { html: `<span class="spec-sim">${maxKw} kW max (est.)</span><span class="spec-sep">|</span><span class="spec-sim">${types}</span>${vehHtml}`, isSimDetails: true };
  }
  return { html: `<span class="spec-muted">Power not reported</span><span class="spec-sep">|</span><span class="spec-muted">Connectors not reported</span>`, isSimDetails: false };
}

/* ---------- list ---------- */
function render() {
  const f = filtered();
  if (user) f.sort((a, b) => distKm(a) - distKm(b));
  else f.sort((a, b) => (stationRichness(b) - stationRichness(a)) || (b.kw - a.kw) || (b.connKnown - a.connKnown));
  const dataFilter = $("#ft").value || +$("#fk").value || $("#fv").value || $("#fd").value === "1";
  $("#count").textContent = `${f.length} of ${DATA.length} stations · ${statusSimulation ? "SIMULATED statuses active" : "Pins colored by real reported power"}` +
    (dataFilter ? ` · this filter only searches the ${DATA.filter(x => x.known).length} stations that report charger data; the rest report none` : "");
  $("#list").innerHTML = f.slice(0, shown).map(s => {
    const status = displayStatus(s);
    const specs = connectorSummary(s);
    const simBadges =
      (statusSimulation ? `<span class="badge sim">SIMULATED STATUS</span>` : `<span class="meta-tag">Source-reported</span>`) +
      (specs.isSimDetails ? `<span class="badge sim">SIMULATED DETAILS</span>` : "") +
      (s.isSubstation ? `<span class="badge grid" title="Charging site hosted at an electricity substation (a proxy for grid access, not feeder-capacity data)">⚡ Substation-hosted</span>` : "");
    return `<button class="item" data-id="${esc(s.id)}">` +
      `<div class="item-name">${esc(s.name)}</div>` +
      `<div class="item-addr">${esc(s.address || "Address not reported")}</div>` +
      `<div class="item-badges"><span class="badge ${statusClass(status)}">${esc(status)}</span>${simBadges}</div>` +
      `<div class="item-specs">${specs.html}${user ? `<span class="spec-sep">|</span><span>${fmtKm(distKm(s))}</span>` : ""}</div>` +
      `</button>`;
  }).join("") +
    (f.length > shown ? `<button class="btn alt" id="more">Show ${Math.min(PAGE_SIZE, f.length - shown)} more</button>` : "");
  $$(".item").forEach(b => b.onclick = () => pick(b.dataset.id));
  const more = $("#more"); if (more) more.onclick = () => { shown += PAGE_SIZE; render(); };
  drawMap(f);
}
let _dbTimer = 0, _qTimer = 0;
["#show-clusters", "#show-mech", "#show-p2p"].forEach(i => $(i).addEventListener("change", () => drawMap(filtered())));
$("#eps").addEventListener("input", () => {
  $("#eps-val").textContent = $("#eps").value;
  clearTimeout(_dbTimer);
  _dbTimer = setTimeout(() => drawMap(filtered()), 120);
});
$("#q").addEventListener("input", () => {
  clearTimeout(_qTimer);
  _qTimer = setTimeout(() => { shown = PAGE_SIZE; render(); }, 120);
});
["#ft", "#fk", "#fv", "#fd"].forEach(i => $(i).addEventListener("change", () => { shown = PAGE_SIZE; render(); }));
if ($("#fz")) $("#fz").addEventListener("change", () => {
  shown = PAGE_SIZE;
  render();
  const pts = filtered();
  if (pts.length) {
    const b = L.latLngBounds(pts.map(s => [s.lat, s.lon]));
    if (b.isValid()) map.fitBounds(b, { padding: [30, 30], maxZoom: 12, animate: false });
  }
});

/* ---------- station detail ---------- */
function pick(id) {
  const s = BY_ID[id]; selected = id;
  map.setView([s.lat, s.lon], 15);
  $("#list").hidden = true; $("#filters").hidden = true;
  const d = $("#detail"); d.hidden = false;

  const shownStatus = displayStatus(s);
  const sourceHasDetails = hasSourceConnectorDetails(s);
  const sourceChargers = sourceHasDetails
    ? `<div class="scroll"><table><tr><th>Type</th><th>Power</th><th>Speed</th><th>Vehicle type (inferred)</th><th class="num">Count</th></tr>` +
      s.conn.map(c => {
        const cv = inferConnectorVehicles(c.type, c.kw);
        return `<tr><td>${ChargerLabels.html(c.type || "Unknown", c.kw)}</td><td>${c.kw ? c.kw + " kW" : "Not reported"}</td><td>${speedClass(c.kw)}</td><td>${cv.length ? esc(cv.join(", ")) : '<span class="mut">Not reported</span>'}</td><td class="num">${c.qty || "Not reported"}</td></tr>`;
      }).join("") + `</table></div>`
    : `<p class="mut">Charger type, power and count are not reported by the source.</p>`;
  const demoRows = connectorSimulation && !sourceHasDetails ? illustrativeConnectors(s) : [];
  const demoChargers = demoRows.length
    ? `<div class="sim-callout"><b>DEMO DATA (NOT VERIFIED)</b><br>These sample charger specs are generated only to preview the layout. They are not claims about this station and are excluded from all calculations.</div>` +
      `<div class="scroll"><table><tr><th>Example type</th><th>Example power</th><th>Example speed</th><th>Vehicle type (inferred)</th><th class="num">Example count</th></tr>` +
      demoRows.map(c => {
        const cv = inferConnectorVehicles(c.type, c.kw);
        return `<tr><td>${ChargerLabels.html(c.type, c.kw)}</td><td>${c.kw} kW</td><td>${speedClass(c.kw)}</td><td>${cv.length ? esc(cv.join(", ")) : "Not reported"}</td><td class="num">${c.qty}</td></tr>`;
      }).join("") + `</table></div>`
    : "";
  const chargers = sourceChargers + demoChargers;

  const brands = s.brandInfo.list.length
    ? `${esc(s.brandInfo.list.join(", "))} <span class="pill warn">${s.brandInfo.inferred ? "Inferred" : "Reported"}</span>` +
      (s.brandInfo.inferred ? `<br><span class="mut">Typical for ${s.veh.length ? "these connectors" : "this connector standard"}; not reported by any source. Confirm with the operator before travelling.</span>` : "")
    : `<span class="mut">Not reported. Confirm compatibility with the operator.</span>`;

  d.innerHTML =
    `<button class="btn alt" id="back">← All stations</button>` +
    `<h2 tabindex="-1" id="dt" style="margin-top:14px">${esc(s.name)}</h2>` +
    `<div class="item-badges" style="margin:6px 0 8px"><span class="badge ${statusClass(shownStatus)}">${esc(shownStatus)}</span>` +
    (statusSimulation ? `<span class="badge sim">SIMULATED STATUS</span>` : `<span class="meta-tag">Source-reported</span>`) +
    (s.isSubstation ? `<span class="badge grid">⚡ Grid-ready · Substation</span>` : "") +
    `<span class="meta-tag">· ${esc(s.access || "Access not reported")}</span></div>` +
    statusModeNote(s) +
    `<h3>Location</h3><dl class="facts"><dt>Address</dt><dd>${esc(s.address || "Not reported")}</dd>` +
    `<dt>Zone (approx.)</dt><dd>${(() => { const zid = zoneOf(s); const zobj = ZONES.find(z => z.id === zid); return zobj ? esc(zobj.short + " (" + zobj.id + ")") : "Outside the 5 RTA zones (>10 km from anchors)"; })()}</dd>` +
    `<dt>Coordinates</dt><dd>${s.lat.toFixed(5)}, ${s.lon.toFixed(5)} · <a href="https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lon}#map=17/${s.lat}/${s.lon}" target="_blank" rel="noopener">open in OpenStreetMap</a></dd></dl>` +
    `<h3 style="margin-top:16px">${demoRows.length ? "Source-reported chargers" : "Chargers"}</h3>${chargers}` +
    `<h3 style="margin-top:16px">Vehicles</h3><dl class="facts"><dt>Vehicle type</dt><dd>${s.veh.length ? s.veh.join(", ") + ' <span class="mut">(typical for these connectors)</span>' : "Not reported"}</dd>` +
    `<dt>Car brands</dt><dd>${brands}</dd></dl>` +
    `<h3 style="margin-top:16px">Community status</h3><p>${esc(getCommunityStatus(s.id).label)}</p>` +
    `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px"><a class="btn" style="display:inline-block;text-decoration:none;margin-top:0" href="booking.html?station=${encodeURIComponent(s.id)}">Preview booking (future feature)</a><button class="btn alt" id="btn-report" style="margin-top:0">Report current status</button></div>` +
    `<h3>Data source</h3><p class="mut">${esc(s.sources)} · last verified: ${fmtDate(s.verified)}${s.url ? ` · <a href="${esc(s.url)}" target="_blank" rel="noopener">record</a>` : ""}</p>` +
    `<p class="note">Operational status is not a real-time feed. Live status requires operator integration or sufficiently verified community reports.</p>`;

  $("#btn-report").onclick = () => openReport(s);
  $("#back").onclick = () => { d.hidden = true; $("#list").hidden = false; $("#filters").hidden = false; selected = null; render(); };
  $("#dt").focus(); say(s.name + " selected"); drawMap(filtered());
}

/* ---------- report dialog (rules live in reports.js) ---------- */
let repStation = null, repOpened = 0, repCaptcha = 0, repGps = null;
$("#report-status").innerHTML = REPORT_STATUSES.map(x => `<option>${x}</option>`).join("");
$("#test-mode-row").hidden = !TEST_MODE;
$("#otp-block").hidden = !REPORT_CONFIG.apiBase;

function openReport(s) {
  repStation = s; repOpened = Date.now(); repGps = null;
  const a = 2 + Math.floor(Math.random() * 8), b = 2 + Math.floor(Math.random() * 8);
  repCaptcha = a + b;
  $("#report-title").textContent = "Report status · " + s.name;
  $("#captcha-question").textContent = `What is ${a} + ${b}?`;
  $("#report-captcha").value = ""; $("#report-website").value = ""; $("#report-message").textContent = "";
  $("#report-location-note").textContent = "Checking your location. Reports count only within " + REPORT_CONFIG.geofenceMeters + " m of the charger.";
  if (navigator.geolocation) navigator.geolocation.getCurrentPosition(
    p => { repGps = { lat: p.coords.latitude, lon: p.coords.longitude, isGps: true }; $("#report-location-note").textContent = "GPS location found."; },
    () => { $("#report-location-note").textContent = "No GPS location, so this report will be recorded as unverified (no weight)."; });
  $("#report-dialog").showModal();
}
$("#btn-close-report").onclick = () => $("#report-dialog").close();
$("#btn-submit-report").onclick = async () => {
  const res = await submitReport({ station: repStation, status: $("#report-status").value, honeypot: $("#report-website").value,
    captchaAnswer: $("#report-captcha").value, captchaExpected: repCaptcha, openedAt: repOpened, userLocation: repGps,
    assumeAtStation: $("#report-test-checkbox").checked });
  $("#report-message").textContent = res.message;
  $("#report-message").style.color = res.ok ? "var(--ok)" : "var(--bad)";
  if (res.ok) { say(res.message); pick(repStation.id); }
};
$("#btn-send-otp").onclick = async () => { try { await sendOtp($("#report-phone").value.trim()); $("#otp-message").textContent = "A verification code has been sent."; } catch (e) { $("#otp-message").textContent = "The code could not be sent."; } };
$("#btn-verify-otp").onclick = async () => { try { await verifyOtp($("#report-phone").value.trim(), $("#report-otp").value.trim()); $("#otp-message").textContent = "Phone number verified."; } catch (e) { $("#otp-message").textContent = "The code is incorrect or has expired."; } };

renderScenario();
render();
syncRemoteReports().then(() => render());
if (location.hash.length > 1 && BY_ID[decodeURIComponent(location.hash.slice(1))]) pick(decodeURIComponent(location.hash.slice(1)));

// Mobile-only ergonomics: collapse legend and filters on small screens so the map & list aren't buried (PC untouched)
if (window.matchMedia && window.matchMedia("(max-width: 900px)").matches) {
  const leg = $(".map-legend"); if (leg) leg.open = false;
  const flt = $("#filters"); if (flt) flt.open = false;
}

window.addEventListener("shakthinav:labelmode", () => {
  populateChargerFilter();
  if (selected) pick(selected);
  else render();
});
