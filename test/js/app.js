"use strict";

/*
 * app.js
 * Map, directory, nearest-charger lookup, dashboard and report dialog.
 * Depends on: data/stations.js, js/analysis.js, js/reports.js, Leaflet.
 */

/* ------------------------------------------------------------------ */
/* State and constants                                                 */
/* ------------------------------------------------------------------ */

const $ = id => document.getElementById(id);

const DEFAULT_VIEW = { center: [17.41, 78.47], zoom: 10 };

const STATUS_RING = {
  working: "#2fd18f",
  unavailable: "#e5595a",
  conflict: "#a77be0",
  unknown: "#ffffff"
};
const STATUS_CHIP = {
  working: "#1fb67a",
  unavailable: "#d64f4f",
  conflict: "#8a5cc9",
  unknown: "#f0a03c"
};
const CLUSTER_COLORS = [
  "#2b7de0", "#ef7d22", "#2aa84a", "#9b59d0", "#e0447a",
  "#00a1b5", "#c9a227", "#5b6cff", "#c0392b", "#16a085"
];

const state = {
  stations: [],
  dbscan: null,
  epsKm: 0.5,
  selected: null,        // currently selected station
  user: null,            // { lat, lon, isGps, source }
  pickingLocation: false,
  reportOpenedAt: 0,
  captchaExpected: 0
};

/* ------------------------------------------------------------------ */
/* Map setup                                                           */
/* ------------------------------------------------------------------ */

const map = L.map("map-canvas").setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "© OpenStreetMap contributors"
}).addTo(map);

const layerClusters = L.layerGroup().addTo(map);
const layerStations = L.layerGroup().addTo(map);
const layerExamples = L.layerGroup().addTo(map);
const layerUser = L.layerGroup().addTo(map);

/* ------------------------------------------------------------------ */
/* Filters                                                             */
/* ------------------------------------------------------------------ */

function radiusKm() {
  return Number($("radius-select").value);
}

function distanceFromUser(station) {
  return state.user
    ? haversineKm(state.user.lat, state.user.lon, station.lat, station.lon)
    : null;
}

function passesFilters(station) {
  const text = $("filter-search").value.trim().toLowerCase();
  const region = $("filter-region").value;
  const power = $("filter-power").value;

  if (text && !(station.name + " " + station.region + " " + station.powerClass).toLowerCase().includes(text)) return false;
  if (region && station.region !== region) return false;
  if (power && station.powerClass !== power) return false;
  if ($("only-nearby").checked && state.user && distanceFromUser(station) > radiusKm()) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* Nearest charger                                                     */
/* ------------------------------------------------------------------ */

// Nearest station to the user among ALL stations (filters do not apply).
function findNearestStation() {
  if (!state.user) return null;
  let best = null;
  for (const station of state.stations) {
    const km = distanceFromUser(station);
    if (!best || km < best.km) best = { station, km };
  }
  return best;
}

function formatDistance(km) {
  return km < 1 ? Math.round(km * 1000) + " m" : km.toFixed(2) + " km";
}

function renderNearest() {
  const box = $("nearest-charger");
  const nearest = findNearestStation();

  if (!nearest) {
    box.hidden = true;
    return;
  }

  const status = getCommunityStatus(nearest.station.id);
  box.hidden = false;
  box.innerHTML =
    "<div class='muted'>Nearest EV charger</div>" +
    "<div class='distance'>" + formatDistance(nearest.km) + "</div>" +
    "<div><strong>" + nearest.station.name + "</strong> · " + nearest.station.region + "</div>" +
    "<div class='muted'>" + nearest.station.powerClass +
      (nearest.station.powerKw ? " (" + nearest.station.powerKw + " kW)" : "") +
      " · " + status.label + "</div>" +
    "<div style='margin-top:8px'><button id='btn-nearest'>Show on map</button></div>";

  $("btn-nearest").onclick = () => {
    selectStation(nearest.station);
    map.fitBounds([[state.user.lat, state.user.lon], [nearest.station.lat, nearest.station.lon]], { padding: [60, 60] });
  };
}

/* ------------------------------------------------------------------ */
/* Drawing the map                                                     */
/* ------------------------------------------------------------------ */

function drawClusters() {
  if (!$("layer-clusters").checked) return;

  for (let c = 0; c < state.dbscan.clusterCount; c++) {
    const members = state.stations.filter((s, i) => state.dbscan.labels[i] === c);
    const lat = members.reduce((sum, s) => sum + s.lat, 0) / members.length;
    const lon = members.reduce((sum, s) => sum + s.lon, 0) / members.length;
    const radiusKmValue = Math.max(...members.map(s => haversineKm(lat, lon, s.lat, s.lon))) + 0.2;

    L.circle([lat, lon], {
      radius: radiusKmValue * 1000,
      color: CLUSTER_COLORS[c % CLUSTER_COLORS.length],
      weight: 1.5,
      dashArray: "6 4",
      fillOpacity: 0.12,
      interactive: false
    }).addTo(layerClusters);
  }

  state.stations.forEach((station, i) => {
    if (state.dbscan.labels[i] !== -1 || !passesFilters(station)) return;
    L.circleMarker([station.lat, station.lon], {
      radius: 12, color: "#8a97a8", weight: 1.5, dashArray: "2 3", fill: false, interactive: false
    }).addTo(layerClusters);
  });
}

function drawStations() {
  if (!$("layer-stations").checked) return;

  state.stations.forEach(station => {
    if (!passesFilters(station)) return;

    const status = getCommunityStatus(station.id).key;
    const marker = L.circleMarker([station.lat, station.lon], {
      radius: 7,
      fillColor: "#2fd18f",
      fillOpacity: 1,
      color: STATUS_RING[status],
      weight: status === "unknown" ? 1.5 : 4,
      bubblingMouseEvents: false
    }).addTo(layerStations);

    marker.bindTooltip(station.name);
    marker.on("click", () => selectStation(station));

    if (state.selected === station) {
      L.circleMarker([station.lat, station.lon], {
        radius: 13, color: "#ffffff", weight: 2, fill: false, interactive: false
      }).addTo(layerStations);
    }
  });
}

function drawExamples() {
  const addExamples = (rows, color, label) => {
    rows.forEach(([name, lat, lon]) => {
      L.circleMarker([lat, lon], { radius: 7, fillColor: color, fillOpacity: 1, color: "#ffffff", weight: 1.5 })
        .bindPopup("<strong>" + name + "</strong><br>" + label)
        .addTo(layerExamples);
    });
  };
  if ($("layer-mechanics").checked) addExamples(MECHANIC_EXAMPLES, "#f0a03c", "Illustrative marker, not a listed business");
  if ($("layer-p2p").checked) addExamples(P2P_EXAMPLES, "#4aa8ff", "Illustrative marker, not a listed host");
}

function drawUser() {
  if (!state.user) return;

  L.circle([state.user.lat, state.user.lon], {
    radius: radiusKm() * 1000, color: "#4aa8ff", weight: 1.5, fillOpacity: 0.07, interactive: false
  }).addTo(layerUser);

  L.circleMarker([state.user.lat, state.user.lon], {
    radius: 8, fillColor: "#2b7de0", fillOpacity: 1, color: "#ffffff", weight: 3
  }).bindTooltip("You are here").addTo(layerUser);

  const nearest = findNearestStation();
  if (nearest) {
    L.polyline([[state.user.lat, state.user.lon], [nearest.station.lat, nearest.station.lon]], {
      color: "#2fd18f", weight: 2, dashArray: "5 6", interactive: false
    }).addTo(layerUser);
  }
}

function redraw() {
  [layerClusters, layerStations, layerExamples, layerUser].forEach(layer => layer.clearLayers());
  drawClusters();
  drawStations();
  drawExamples();
  drawUser();
  renderDirectory();
  renderNearest();
  updateLocationMessage();
}

/* ------------------------------------------------------------------ */
/* Directory and station detail                                        */
/* ------------------------------------------------------------------ */

function renderDirectory() {
  const rows = state.stations
    .filter(passesFilters)
    .map(station => ({ station, km: distanceFromUser(station) }));

  if (state.user) rows.sort((a, b) => a.km - b.km);

  $("directory").innerHTML = rows.length
    ? rows.map(({ station, km }) =>
        "<div class='directory-item" + (km !== null && km <= radiusKm() ? " nearby" : "") + "' data-id='" + station.id + "'>" +
          "<div class='title'>• " + station.name + " · " + station.region + "</div>" +
          "<div>" + station.id + " · " + station.connectors + " connectors</div>" +
          "<div>" + station.powerClass + (station.powerKw ? " (" + station.powerKw + " kW)" : "") +
            (km !== null ? " · " + formatDistance(km) + " away" : "") + "</div>" +
        "</div>").join("")
    : "<div class='directory-item'>No stations match the current filters.</div>";

  document.querySelectorAll("#directory .directory-item[data-id]").forEach(item => {
    item.onclick = () => {
      const station = state.stations.find(s => s.id === item.dataset.id);
      selectStation(station);
      map.setView([station.lat, station.lon], 15);
    };
  });
}

function selectStation(station) {
  state.selected = station;
  const status = getCommunityStatus(station.id);
  const km = distanceFromUser(station);

  $("station-detail").innerHTML =
    "<h3>" + station.name + " <span class='muted'>" + station.id + "</span></h3>" +
    "<span class='chip' style='background:" + STATUS_CHIP[status.key] + "'>" + status.label + "</span>" +
    "<table style='margin-top:8px'>" +
      "<tr><td>Region</td><td>" + station.region + (km !== null ? " · " + formatDistance(km) + " from you" : "") + "</td></tr>" +
      "<tr><td>Connectors / power</td><td>" + station.connectors + " connectors · " +
        (station.powerKw ? station.powerKw + " kW" : "power not specified") + " (" + station.powerClass + ")</td></tr>" +
      "<tr><td>Last verified</td><td>" + station.daysSinceVerified + " days ago" +
        (station.daysSinceVerified > 90 ? " <strong>(stale)</strong>" : "") + "</td></tr>" +
      "<tr><td>Data confidence</td><td>C = " + station.confidence.toFixed(2) + "</td></tr>" +
      "<tr><td>Position</td><td>" + station.lat + ", " + station.lon + " (area-level marker)</td></tr>" +
    "</table>" +
    "<p class='muted'>Power, connector count and verification date are placeholder values.</p>" +
    "<button class='primary' id='btn-report'>Report current status</button>";

  $("btn-report").onclick = openReportDialog;
  redraw();
}

/* ------------------------------------------------------------------ */
/* User location                                                       */
/* ------------------------------------------------------------------ */

function updateLocationMessage() {
  if (!state.user) return;
  const inRadius = state.stations.filter(s => distanceFromUser(s) <= radiusKm()).length;
  $("location-message").textContent =
    state.user.source + " · " + inRadius + " charger(s) within " + radiusKm() + " km";
}

function setUserLocation(lat, lon, isGps, source) {
  state.user = { lat, lon, isGps, source };
  map.fitBounds(L.circle([lat, lon], { radius: radiusKm() * 1000 }).getBounds());
  redraw();
}

function useDeviceLocation() {
  $("location-message").textContent = "Locating…";

  if (!navigator.geolocation) {
    $("location-message").textContent = "Location is not available in this browser. Use “Pick on map”.";
    return;
  }
  navigator.geolocation.getCurrentPosition(
    position => setUserLocation(
      position.coords.latitude, position.coords.longitude, true,
      "GPS location (±" + Math.round(position.coords.accuracy) + " m)"),
    () => { $("location-message").textContent = "Location permission was denied. Use “Pick on map” instead."; },
    { enableHighAccuracy: true, timeout: 9000 }
  );
}

function startPickingLocation() {
  state.pickingLocation = true;
  map.getContainer().style.cursor = "crosshair";
  $("location-message").textContent = "Click the map to set your location.";
}

map.on("click", event => {
  if (!state.pickingLocation) return;
  state.pickingLocation = false;
  map.getContainer().style.cursor = "";
  setUserLocation(event.latlng.lat, event.latlng.lng, false, "Location picked on map (not GPS)");
});

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

function currentScenarioGrowth() {
  return GROWTH_RATES[$("scenario-select").value];
}

function planningInputs() {
  return {
    ratio: Number($("input-ratio").value) || DEFAULT_PLANNING_RATIO,
    years: Number($("input-years").value) || DEFAULT_YEARS,
    siteSize: Number($("input-site").value) || DEFAULT_SITE_SIZE
  };
}

function updateScenarioStats() {
  const { ratio, years } = planningInputs();
  const zones = computeZones(state.stations, state.dbscan);
  const total = zones.reduce((sum, zone) => sum + additionalConnectors(zone, currentScenarioGrowth(), years, ratio), 0);

  $("stat-stations").textContent = state.stations.length;
  $("stat-scenario").textContent = $("scenario-select").selectedOptions[0].text.replace(" demand", "");
  $("stat-estimate").textContent = "Illustrative connector estimate: " + total.toLocaleString();
}

function renderDashboard() {
  const zones = computeZones(state.stations, state.dbscan);
  const { ratio, years, siteSize } = planningInputs();
  const noise = countNoise(state.dbscan);

  // Summary tiles
  $("kpis").innerHTML =
    "<div><strong>" + zones.length + "</strong>regions</div>" +
    "<div><strong>" + zones.filter(z => z.classIndex === 3).length + "</strong>priority review</div>" +
    "<div><strong>" + zones.filter(z => z.classIndex === 4).length + "</strong>insufficient data</div>" +
    "<div><strong>" + state.dbscan.clusterCount + " / " + noise + "</strong>clusters / isolated chargers at ε = " + state.epsKm + " km</div>";

  // Hexagon gap map
  $("hexes").innerHTML = zones.map(z =>
    "<div class='hex class-" + z.classIndex + "'><strong>" + z.region + "</strong>" +
      GAP_CLASSES[z.classIndex] + "<br>" +
      "G = " + (z.classIndex === 4 ? "not classified" : z.gap.toFixed(2)) + " · C = " + z.confidence.toFixed(2) + "<br>" +
      z.stationCount + " stations</div>").join("");

  // Zone table
  const maxPressure = Math.max(...zones.map(z => z.pressure));
  $("zone-table").innerHTML =
    "<tr><th>Region</th><th>Stations</th><th>Usable connectors</th><th>EVs (placeholder)</th><th>EVs per connector</th>" +
    "<th>D</th><th>A (km)</th><th>M</th><th>G</th><th>C</th><th>Clusters / isolated</th><th>Label</th></tr>" +
    zones.map(z =>
      "<tr><td><strong>" + z.region + "</strong></td><td>" + z.stationCount + "</td>" +
      "<td>" + z.usableConnectors.toFixed(1) + "</td><td>" + z.evCount.toLocaleString() + "</td>" +
      "<td>" + Math.round(z.pressure) + "<div class='bar' style='width:" + (z.pressure / maxPressure * 100) + "%'></div></td>" +
      "<td>" + z.demand.toFixed(2) + "</td><td>" + z.accessKm.toFixed(1) + "</td><td>" + z.mix.toFixed(2) + "</td>" +
      "<td>" + (z.classIndex === 4 ? "–" : z.gap.toFixed(2)) + "</td><td>" + z.confidence.toFixed(2) + "</td>" +
      "<td>" + z.clusterCount + " / " + z.noiseCount + "</td>" +
      "<td><span class='chip class-" + z.classIndex + "' style='" + (z.classIndex === 3 ? "" : "color:#1b2433") + "'>" +
        GAP_CLASSES[z.classIndex] + "</span></td></tr>").join("");

  // DBSCAN sensitivity
  const settings = [
    { eps: 0.5, reading: "Very tight: few stations are close enough to form a dense group" },
    { eps: 1.0, reading: "Tight: only the busiest corridors form clusters" },
    { eps: 2.5, reading: "City-scale hotspots; default radius for this dataset" }
  ];
  $("dbscan-table").innerHTML =
    "<tr><th>Setting</th><th>Clusters</th><th>Isolated chargers</th><th>Reading</th></tr>" +
    settings.map(s => {
      const result = runDbscan(state.stations, s.eps);
      return "<tr><td>ε = " + s.eps + " km, MinPts = 4</td><td>" + result.clusterCount + "</td><td>" +
             countNoise(result) + "</td><td>" + s.reading + "</td></tr>";
    }).join("");

  // Scenario table
  $("scenario-table").innerHTML =
    "<tr><th>Region</th><th>Existing usable connectors</th><th>Extra · Low</th><th>Extra · Base</th><th>Extra · High</th>" +
    "<th>New sites (base, k = " + siteSize + ")</th></tr>" +
    zones.map(z => {
      const base = additionalConnectors(z, GROWTH_RATES.base, years, ratio);
      return "<tr><td>" + z.region + "</td><td>" + Math.round(z.usableConnectors) + "</td>" +
        "<td>" + additionalConnectors(z, GROWTH_RATES.low, years, ratio) + "</td>" +
        "<td><strong>" + base + "</strong></td>" +
        "<td>" + additionalConnectors(z, GROWTH_RATES.high, years, ratio) + "</td>" +
        "<td>" + Math.ceil(base / siteSize) + "</td></tr>";
    }).join("");

  updateScenarioStats();
}

/* ------------------------------------------------------------------ */
/* Reports tab                                                         */
/* ------------------------------------------------------------------ */

function renderSafeguards() {
  const rows = [
    ["Remote or fake reports", "Full weight only within " + REPORT_CONFIG.geofenceMeters + " m of the charger (GPS). Other reports are stored as unverified."],
    ["Bots and scripts", "CAPTCHA, hidden honeypot field, minimum fill time" + (REPORT_CONFIG.apiBase ? ", phone OTP" : "") + "."],
    ["Spam", REPORT_CONFIG.maxPerAccountPerHour + " reports per hour per account, " + REPORT_CONFIG.maxPerDevicePerHour +
             " per device, one per station every 30 minutes."],
    ["Coordinated pranks", "A status changes only when " + REPORT_QUORUM + " distinct verified " + (REPORT_QUORUM === 1 ? "driver" : "drivers") +
             " agree within 60 minutes. Conflicting reports stay visible."],
    ["Stale reports", "Reports fade back to “unknown” after 6 hours."],
    ["Tampering", "Every attempt, accepted or rejected, is written to an append-only audit log."]
  ];
  $("safeguard-table").innerHTML =
    "<tr><th>Threat</th><th>Safeguard</th></tr>" +
    rows.map(r => "<tr><td>" + r[0] + "</td><td>" + r[1] + "</td></tr>").join("");
}

function renderAuditLog() {
  $("audit-table").innerHTML =
    "<tr><th>Time</th><th>Account</th><th>Station</th><th>Status</th><th>Result</th></tr>" +
    (auditLog.length
      ? auditLog.map(entry =>
          "<tr><td>" + new Date(entry.time).toLocaleTimeString() + "</td><td>" + entry.account + "</td><td>" +
          entry.stationId + "</td><td>" + entry.status + "</td><td style='color:" +
          (entry.accepted ? "var(--green)" : "var(--red)") + "'>" + (entry.accepted ? "✔ " : "✖ ") + entry.note + "</td></tr>").join("")
      : "<tr><td colspan='5' class='muted'>No activity yet.</td></tr>");
}

/* ------------------------------------------------------------------ */
/* Report dialog                                                       */
/* ------------------------------------------------------------------ */

function openReportDialog() {
  if (!state.selected) return;

  state.reportOpenedAt = Date.now();
  const a = 2 + Math.floor(Math.random() * 7);
  const b = 2 + Math.floor(Math.random() * 7);
  state.captchaExpected = a + b;

  $("report-title").textContent = "Report status · " + state.selected.name;
  $("captcha-question").textContent = a + " + " + b + " =";
  $("report-captcha").value = "";
  $("report-website").value = "";
  $("report-message").textContent = "";
  $("otp-block").hidden = !REPORT_CONFIG.apiBase;
  $("test-mode-row").hidden = !TEST_MODE;

  $("report-location-note").textContent =
    state.user && state.user.isGps
      ? "GPS location available. Reports count when you are within " + REPORT_CONFIG.geofenceMeters + " m of the charger."
      : "Your location is not confirmed by GPS, so this report will be recorded as unverified (no weight).";

  $("report-dialog").showModal();
}

async function handleSubmitReport() {
  const result = await submitReport({
    station: state.selected,
    status: $("report-status").value,
    honeypot: $("report-website").value,
    captchaAnswer: $("report-captcha").value,
    captchaExpected: state.captchaExpected,
    openedAt: state.reportOpenedAt,
    userLocation: state.user,
    assumeAtStation: $("report-test-checkbox").checked
  });

  $("report-message").textContent = result.message;
  $("report-message").style.color = result.ok ? "var(--green)" : "var(--red)";
  renderAuditLog();
  if (result.ok) selectStation(state.selected);
}

async function handleSendOtp() {
  const phone = $("report-phone").value.trim();
  if (!/^[6-9]\d{9}$/.test(phone)) {
    $("otp-message").textContent = "Enter a valid 10-digit mobile number.";
    return;
  }
  try {
    await sendOtp(phone);
    $("otp-message").textContent = "A verification code has been sent.";
  } catch (error) {
    $("otp-message").textContent = "The code could not be sent. Please try again.";
  }
}

async function handleVerifyOtp() {
  try {
    await verifyOtp($("report-phone").value.trim(), $("report-otp").value.trim());
    $("otp-message").textContent = "Phone number verified.";
  } catch (error) {
    $("otp-message").textContent = "The code is incorrect or has expired.";
  }
}

/* ------------------------------------------------------------------ */
/* Data loading                                                        */
/* ------------------------------------------------------------------ */

function loadStations(rows) {
  state.stations = buildStations(rows);
  state.dbscan = runDbscan(state.stations, state.epsKm);
  state.selected = null;
}

// CSV format: name,latitude,longitude[,powerKw]
function importCsv(text) {
  const rows = text.trim().split(/\r?\n/)
    .map(line => line.split(","))
    .filter(parts => parts.length >= 3 && !isNaN(parseFloat(parts[1])) && !isNaN(parseFloat(parts[2])))
    .map(parts => [parts[0].trim(), parseFloat(parts[1]), parseFloat(parts[2]), parts[3] ? parseFloat(parts[3]) : undefined]);

  if (!rows.length) {
    alert("No valid rows found. Expected: name,latitude,longitude[,powerKw]");
    return;
  }
  loadStations(rows);
  redraw();
  renderDashboard();
}

/* ------------------------------------------------------------------ */
/* Event wiring                                                        */
/* ------------------------------------------------------------------ */

function resetMap() {
  ["filter-search", "filter-region", "filter-power"].forEach(id => { $(id).value = ""; });
  ["layer-stations", "layer-mechanics", "layer-p2p", "layer-clusters"].forEach(id => { $(id).checked = true; });
  $("only-nearby").checked = false;
  state.user = null;
  state.selected = null;
  state.pickingLocation = false;
  $("location-message").textContent = "Location not set.";
  $("station-detail").innerHTML = "<h3>Station detail</h3><div class='muted'>Select a station on the map or in the directory.</div>";
  map.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
  redraw();
}

function switchTab(tabId) {
  document.querySelectorAll("#tabs button").forEach(button => {
    button.classList.toggle("active", button.dataset.tab === tabId);
  });
  ["tab-map", "tab-dashboard", "tab-reports", "tab-about"].forEach(id => { $(id).hidden = id !== tabId; });

  if (tabId === "tab-map") map.invalidateSize();
  if (tabId === "tab-dashboard") renderDashboard();
  if (tabId === "tab-reports") renderAuditLog();
}

function init() {
  $("filter-region").innerHTML =
    "<option value=''>All regions</option>" + REGIONS.map(r => "<option>" + r + "</option>").join("");
  $("report-status").innerHTML = REPORT_STATUSES.map(s => "<option>" + s + "</option>").join("");

  // Filters and layer toggles redraw the map
  ["filter-search", "filter-region", "filter-power", "layer-stations", "layer-mechanics",
   "layer-p2p", "layer-clusters", "only-nearby", "radius-select"].forEach(id => {
    $(id).addEventListener("input", redraw);
    $(id).addEventListener("change", redraw);
  });
  $("radius-select").addEventListener("change", () => {
    if (state.user) map.fitBounds(L.circle([state.user.lat, state.user.lon], { radius: radiusKm() * 1000 }).getBounds());
  });

  $("eps-slider").addEventListener("input", async () => {
    state.epsKm = Number($("eps-slider").value);
    $("eps-value").textContent = state.epsKm;
    state.dbscan = await dbscanViaApi(state.stations, state.epsKm);
    redraw();
    renderDashboard();
  });

  $("scenario-select").addEventListener("change", updateScenarioStats);
  ["input-ratio", "input-years", "input-site"].forEach(id => $(id).addEventListener("input", renderDashboard));

  $("btn-locate").onclick = useDeviceLocation;
  $("btn-pick").onclick = startPickingLocation;
  $("btn-reset").onclick = resetMap;

  $("btn-submit-report").onclick = handleSubmitReport;
  $("btn-close-report").onclick = () => $("report-dialog").close();
  $("btn-send-otp").onclick = handleSendOtp;
  $("btn-verify-otp").onclick = handleVerifyOtp;

  document.querySelectorAll("#tabs button").forEach(button => {
    button.onclick = () => switchTab(button.dataset.tab);
  });

  $("csv-input").addEventListener("change", event => {
    const file = event.target.files[0];
    if (file) file.text().then(importCsv);
  });

  loadStations(STATION_ROWS);
  renderSafeguards();
  renderAuditLog();
  renderDashboard();
  redraw();
  syncRemoteReports().then(redraw);
  // Use the Python backend for the first DBSCAN run too (falls back to local JS).
  dbscanViaApi(state.stations, state.epsKm).then(result => {
    state.dbscan = result;
    redraw();
    renderDashboard();
  });
}

init();
