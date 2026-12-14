"use strict";
/* data-page.js - dataset transparency, CSV upload/reset, and CSV export (data.html). */

const n = DATA.length, share = f => (n ? Math.round(100 * DATA.filter(f).length / n) : 0), src = {};
DATA.forEach(s => src[s.sources] = (src[s.sources] || 0) + 1);

if (ACTIVE_CUSTOM) {
  $("#btn-reset-csv").hidden = false;
  $("#csv-status").innerHTML =
    `<span class="badge ok">${ACTIVE_CUSTOM.bundled ? "BUILT-IN DATASET" : "CUSTOM CSV ACTIVE"}</span> Loaded <b>${DATA.length}</b> stations from <b>${esc(ACTIVE_CUSTOM.name)}</b>` +
    (ACTIVE_CUSTOM.skipped ? ` (${ACTIVE_CUSTOM.skipped} row(s) skipped due to missing/invalid coordinates)` : "") +
    `. <a href="index.html">Open Stations &amp; map →</a> · <a href="gap.html">Open Gap view →</a>`;
} else {
  $("#csv-status").textContent = `Currently using the bundled Hyderabad dataset (${BUNDLED_COUNT} sites).`;
}


function renderSavedDatasets() {
  const host = $("#saved-csv-list");
  if (!host) return;
  const list = CustomDataset.list();
  const activeId = CustomDataset.getActiveId();
  host.innerHTML =
    `<div class="saved-ds-wrap"><div class="saved-ds-head"><b>Datasets</b><span>Built-in and saved. Switch anytime without re-uploading</span></div>` +
    `<div class="saved-ds-row${activeId === "hyd" ? " is-active" : ""}">` +
    `<div><b>Hyderabad (bundled)</b> <span class="mut">· ${BUNDLED_COUNT} sites</span></div>` +
    `<div class="saved-ds-actions">${activeId === "hyd" ? `<span class="badge ok">ACTIVE</span>` : `<button class="btn alt btn-sm" type="button" data-switch="hyd">Use</button>`}</div>` +
    `</div>` +
    BUNDLED_DATASETS.map(d => `<div class="saved-ds-row${activeId === d.id ? " is-active" : ""}">` +
      `<div><b>${esc(d.name)}</b> <span class="mut">· ${fmtInt(d.count)} sites · built in</span></div>` +
      `<div class="saved-ds-actions">${activeId === d.id ? `<span class="badge ok">ACTIVE</span>` : `<button class="btn alt btn-sm" type="button" data-switch="${esc(d.id)}">Use</button>`}</div></div>`).join("") +
    list.map(d => {
      const isAct = activeId === d.id;
      return `<div class="saved-ds-row${isAct ? " is-active" : ""}">` +
        `<div><b>${esc(d.name)}</b> <span class="mut">· ${d.rows.length} sites</span></div>` +
        `<div class="saved-ds-actions">` +
        (isAct ? `<span class="badge ok">ACTIVE</span>` : `<button class="btn alt btn-sm" type="button" data-switch="${esc(d.id)}">Use</button>`) +
        `<button class="btn alt btn-sm btn-del-csv" type="button" data-del="${esc(d.id)}" title="Delete saved CSV">Delete</button>` +
        `</div></div>`;
    }).join("") + `</div>`;
  $$("[data-switch]", host).forEach(b => b.onclick = () => { CustomDataset.setActive(b.dataset.switch); location.reload(); });
  $$("[data-del]", host).forEach(b => b.onclick = () => { CustomDataset.remove(b.dataset.del); location.reload(); });
}
renderSavedDatasets();

$("#btn-sample-csv").onclick = () => CustomDataset.downloadSample();
$("#btn-reset-csv").onclick = () => { CustomDataset.setActive("hyd"); location.reload(); };
$("#btn-load-csv").onclick = () => {
  const file = $("#csv-file").files && $("#csv-file").files[0];
  if (!file) { $("#csv-status").textContent = "Please choose a .csv file first."; return; }
  const reader = new FileReader();
  reader.onload = () => {
    const parsed = CustomDataset.parseCsv(reader.result, file.name);
    if (!parsed.ok) {
      $("#csv-status").innerHTML = `<span class="badge bad">IMPORT ERROR</span> ${esc(parsed.error)}`;
      return;
    }
    const saved = CustomDataset.save(parsed.payload);
    if (!saved.ok) {
      $("#csv-status").innerHTML = `<span class="badge bad">STORAGE ERROR</span> ${esc(saved.error)}`;
      return;
    }
    say(`Loaded ${parsed.payload.rows.length} stations from ${file.name}`);
    location.reload();
  };
  reader.onerror = () => { $("#csv-status").textContent = "Could not read the selected file."; };
  reader.readAsText(file);
};

$("#datav").innerHTML =
  `<div class="card narrow"><h2 style="margin-top:0">Where the stations come from</h2><table><tr><th>Source</th><th class="num">Sites</th></tr>` +
  Object.entries(src).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join("") + `</table></div>` +
  `<div class="card narrow"><h2 style="margin-top:0">Field coverage across ${n} sites</h2><table><tr><th>Field</th><th class="num">Reported</th></tr>` +
  [["Charger type", s => s.conn.some(c => c.type !== "Unknown")], ["Power", s => s.kw], ["Charger count", s => !s.assumed],
   ["Status", s => s.status !== "Unknown"], ["Last verified date", s => s.verified], ["Vehicle brands", s => s.brands && s.brands.length]]
    .map(([k, f]) => `<tr><td>${k}</td><td class="num">${share(f)}%</td></tr>`).join("") + `</table></div>` +
  `<div class="card narrow"><h2 style="margin-top:0">What is real and what is simulated</h2><ul>` +
  `<li><b>Real:</b> names, coordinates and any charger fields shown, as published by each source (or uploaded in your custom CSV).</li>` +
  `<li><b>Snapshot:</b> the bundled Telangana list is from April 2024.</li>` +
  `<li><b>Registrations:</b> EV counts on the Gap view are VAHAN registrations for 2025-26, not the whole fleet.</li>` +
  `<li><b>Inferred:</b> vehicle type and car brands are typical for the connector standard, not reported by a source.</li>` +
  `<li><b>Optimization (Real-Data Driven):</b> the Greedy MCLP Site-Placement Optimizer on the Gap view uses real station coordinates, proximity to the government-listed substation-hosted charging sites (a grid-access proxy; no feeder-capacity data is used), and real VAHAN 2025–26 zone demand pressure.</li>` +
  `<li><b>Simulated status:</b> operational status can be toggled in a clearly labelled simulation mode for demonstration only; it is never stored in source data or counted toward confidence C.</li>` +
  `<li><b>Synthetic connector examples:</b> an optional Stations-page display overlay can show illustrative connector types, power ratings and counts for records with missing connector metadata. These examples are not stored in the source dataset and are excluded from filters, exports, confidence and gap calculations.</li></ul></div>`;

/* ---- CSV export of every station currently active on this site ---- */
const csvCell = v => { v = String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
$("#dl-csv").onclick = () => {
  const head = ["id", "name", "latitude", "longitude", "zone_approx", "operator", "address", "access", "source", "status", "last_verified", "record_url", "charger_types", "max_power_kw", "connectors_reported"];
  const lines = DATA.map(s => [s.id, s.name, s.lat, s.lon, zoneOf(s), s.operator, s.address, s.access, s.sources, s.status, s.verified || "", s.url || "",
    [...new Set(s.conn.map(c => c.type).filter(t => t && t !== "Unknown"))].join("; "), s.kw || "", s.connKnown || ""].map(csvCell).join(","));
  const blob = new Blob(["\ufeff" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "shakthinav_stations.csv"; a.click();
  URL.revokeObjectURL(a.href);
};

$("#btn-tg").onclick = () => {
  const rows = TG_STATIONS.map((a, i) => ({ id: "TG-" + String(i + 1).padStart(4, "0"), name: "Station in " + a[0], lat: a[1], lon: a[2], operator: "", address: "", access: "",
    sources: "Telangana govt list (Apr 2024)", status: "Unknown", verified: "", url: "", zone: a[0], conn: [{ type: "Unknown", kw: null, qty: null }] }));
  const saved = CustomDataset.save({ name: "Telangana statewide (govt list, real locations)", uploadedAt: new Date().toISOString(), rows, skipped: 0 });
  if (!saved.ok) { $("#csv-status").innerHTML = `<span class="badge bad">STORAGE ERROR</span> ${esc(saved.error)}`; return; }
  location.reload();
};


$("#datav").innerHTML +=
  `<div class="card narrow"><h2 style="margin-top:0">Production Architecture &amp; National Scale Path</h2>` +
  `<p class="note">This live web app runs 100% client-side in the browser for zero-latency offline-safe demos. A production version would move to a server:</p><ul>` +
  `<li><b>Spatial Indexing (20,000+ sites):</b> Move browser grid MCLP &amp; DBSCAN to PostGIS + Uber H3 hex tiles (resolution 7/8) for sub-second national queries.</li>` +
  `<li><b>Live Telemetry Ingestion:</b> Consume CPO charger uptime via OCPI 2.2.1 / BEE National EV Portal feeds while keeping citizen OTP-verified reports as a 6-hour-decaying fallback signal.</li>` +
  `<li><b>Confidence-gated verdicts:</b> Gap verdicts stay suppressed until data confidence reaches <code>C ≥ 0.60</code>, so planners never act on thin data.</li>` +
  `</ul></div>`;
