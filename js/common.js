"use strict";
/*
  common.js  -  shared by every page: side menu, helpers, station fields, booking store.
  To add or rename a menu item, edit NAV below (one place for all pages).
*/
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const say = m => { const l = $("#live"); if (l) l.textContent = m; };          // screen-reader announcements
const fmtDate = s => (s ? String(s).slice(0, 10) : "Not reported");

/* ---------------- side menu ---------------- */
const NAV = [
  { id: "stations", href: "index.html",    label: "Stations & map" },
  { id: "gap",      href: "gap.html",      label: "Dashboard · Gap view" },
  { id: "book",     href: "booking.html",  label: "Book a slot", tag: "Preview" },
  { id: "mine",     href: "bookings.html", label: "My bookings", badge: true },
  { id: "reports",  href: "reports.html",  label: "Community reports" },
  { id: "data",     href: "data.html",     label: "Data & sources" },
  { id: "region",   href: "region.html",   label: "Try your own data" }
];


/* ---------------- custom CSV dataset (client-side, stored in this browser only) ---------------- */
const BUNDLED_COUNT = DATA.length;
const fmtInt = n => Number(n).toLocaleString("en-IN");

function parseCsvRows(text) {
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  const s = String(text || "").replace(/^\ufeff/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], next = s[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ',') { row.push(cell.trim()); cell = ""; }
      else if (ch === '\r' && next === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ""; i++; }
      else if (ch === '\n' || ch === '\r') { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
  }
  if (cell.length || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter(r => r.some(c => c !== ""));
}

function normalizeStatus(raw) {
  const v = String(raw || "").trim().toLowerCase();
  if (!v) return "Unknown";
  if (/^(not\s*operational|offline|fault|faulted|inactive|demolished|closed|out\s*of\s*service)$/.test(v)) return "Not Operational";
  if (/^(operational|working|active|available|online|open)$/.test(v)) return "Operational";
  return "Unknown";
}

const CustomDataset = {
  key: "shakthinav.customDatasets",
  legacyKey: "shakthinav.customDataset",
  loadState() {
    try {
      const raw = localStorage.getItem(this.key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.list)) {
          return { activeId: parsed.activeId || "hyd", list: parsed.list };
        }
      }
      // Migrate legacy single-CSV storage if present
      const leg = localStorage.getItem(this.legacyKey);
      if (leg) {
        const d = JSON.parse(leg);
        if (d && Array.isArray(d.rows) && d.rows.length) {
          const item = { id: "csv-1", ...d };
          const state = { activeId: item.id, list: [item] };
          localStorage.setItem(this.key, JSON.stringify(state));
          localStorage.removeItem(this.legacyKey);
          return state;
        }
      }
    } catch (e) { /* ignore */ }
    return { activeId: "hyd", list: [] };
  },
  saveState(state) {
    try {
      localStorage.setItem(this.key, JSON.stringify(state));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: "Could not save CSV to browser storage (storage quota exceeded)." };
    }
  },
  list() {
    return this.loadState().list;
  },
  getActiveId() {
    return this.loadState().activeId || "hyd";
  },
  load() {
    const st = this.loadState();
    if (!st.activeId || st.activeId === "hyd") return null;
    const b = BUNDLED_DATASETS.find(d => d.id === st.activeId);
    if (b) return this.loadBundled(b);
    return st.list.find(item => item.id === st.activeId) || null;
  },
  // Built-in datasets (Mumbai, India): parsed from the bundled CSV text; nothing is written to browser storage.
  loadBundled(b) {
    if (b._cache) return b._cache;
    const csv = window[b.csvVar];
    if (!csv) return null;
    const r = this.parseCsv(csv, b.name);
    if (!r.ok) return null;
    r.payload.rows.forEach(row => { if (!row.evCount && b.ev && b.ev[row.zone]) row.evCount = b.ev[row.zone]; });
    return (b._cache = { id: b.id, bundled: true, note: b.note, ...r.payload });
  },
  save(payload) {
    const st = this.loadState();
    const existingIdx = st.list.findIndex(item => item.name.toLowerCase() === (payload.name || "").toLowerCase());
    const id = existingIdx >= 0 ? st.list[existingIdx].id : ("csv-" + Date.now().toString(36));
    const entry = { id, ...payload };
    if (existingIdx >= 0) st.list[existingIdx] = entry;
    else st.list.push(entry);
    st.activeId = id;
    return this.saveState(st);
  },
  setActive(id) {
    const st = this.loadState();
    st.activeId = (id && (st.list.some(item => item.id === id) || BUNDLED_DATASETS.some(d => d.id === id))) ? id : "hyd";
    this.saveState(st);
  },
  remove(id) {
    const st = this.loadState();
    st.list = st.list.filter(item => item.id !== id);
    if (st.activeId === id) st.activeId = "hyd";
    this.saveState(st);
  },
  clear() {
    // Non-destructive switch back to Hyderabad while retaining saved CSVs
    this.setActive("hyd");
  },
  parseCsv(text, fileName) {
    const table = parseCsvRows(text);
    if (table.length < 2) return { ok: false, error: "CSV must include a header row and at least one station row." };
    const headers = table[0].map(h => h.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
    const col = (...names) => {
      for (const n of names) {
        const idx = headers.indexOf(n);
        if (idx !== -1) return idx;
      }
      return -1;
    };
    const iLat = col("latitude", "lat", "y");
    const iLon = col("longitude", "lon", "lng", "long", "x");
    if (iLat === -1 || iLon === -1) {
      return { ok: false, error: "CSV must have latitude/lat and longitude/lon columns." };
    }
    const iId = col("id", "site_id", "station_id");
    const iName = col("name", "station_name", "site_name", "title");
    const iOp = col("operator", "network", "cpo", "owner");
    const iAddr = col("address", "location", "locality");
    const iAcc = col("access", "access_type");
    const iSrc = col("source", "sources", "data_source");
    const iStat = col("status", "operational_status");
    const iVer = col("last_verified", "verified", "updated_at", "date");
    const iUrl = col("record_url", "url", "link");
    const iZone = col("zone", "district", "rto");
    const iCoord = col("coord_method", "coordinate_method", "gps_method");
    const iTypes = col("charger_types", "connector_type", "connector_types", "type", "connectors");
    const iKw = col("max_power_kw", "power_kw", "kw", "power");
    const iQty = col("connectors_reported", "connector_count", "qty", "quantity", "count");
    const iEv = col("ev_count", "evs", "zone_ev_count", "zone_evs", "ev_registrations", "registered_evs");

    const rows = [];
    let skipped = 0;
    const seenIds = new Set();
    for (let r = 1; r < table.length; r++) {
      const line = table[r];
      const get = idx => (idx >= 0 && idx < line.length ? line[idx] : "");
      const lat = parseFloat(get(iLat)), lon = parseFloat(get(iLon));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        skipped++;
        continue;
      }
      let id = get(iId) || ("CSV-" + String(rows.length + 1).padStart(4, "0"));
      if (seenIds.has(id)) id = id + "-" + r;
      seenIds.add(id);

      const kwNum = parseFloat(get(iKw));
      const kw = Number.isFinite(kwNum) && kwNum > 0 ? kwNum : null;
      const qtyNum = parseInt(get(iQty), 10);
      const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : null;
      const rawTypes = get(iTypes).split(/[;|]+/).map(t => t.trim()).filter(Boolean);
      const conn = rawTypes.length
        ? rawTypes.map((t, idx) => ({ type: t, kw, qty: idx === 0 ? qty : null }))
        : [{ type: "Unknown", kw, qty }];

      const evNum = parseInt(String(get(iEv) || "").replace(/,/g, ""), 10);
      const evCount = Number.isFinite(evNum) && evNum > 0 ? evNum : null;
      rows.push({
        id,
        name: get(iName) || "(unnamed station)",
        lat,
        lon,
        operator: get(iOp),
        address: get(iAddr),
        access: get(iAcc),
        sources: get(iSrc) || "Custom CSV",
        status: normalizeStatus(get(iStat)),
        verified: get(iVer),
        url: get(iUrl),
        zone: get(iZone),
        coordMethod: get(iCoord),
        evCount,
        conn
      });
    }
    if (!rows.length) {
      return { ok: false, error: "No valid stations found. Check that latitude and longitude contain valid numbers." };
    }
    return {
      ok: true,
      payload: { name: fileName || "custom.csv", uploadedAt: new Date().toISOString(), rows, skipped }
    };
  },
  downloadSample() {
    const sample = [
      "id,name,latitude,longitude,zone,ev_count,operator,address,access,source,status,last_verified,coord_method,charger_types,max_power_kw,connectors_reported",
      "DEMO-01,Hitech City Fast Hub,17.4483,78.3915,West,8257,Tata Power,Madhapur Main Rd Hyderabad,Public,Custom CSV,Operational,2026-11-15,Official / CPO API,CCS2; Type 2 (AC),60,4",
      "DEMO-02,Gachibowli Substation Hub,17.4401,78.3489,TSSPDCL,Near 132 kV Substation Gachibowli,Public,Custom CSV,Operational,2026-11-20,CCS2,120,2",
      "DEMO-03,Secunderabad 2W Plaza,17.4399,78.4983,Ather Grid,SD Road Secunderabad,Public,Custom CSV,Operational,2026-11-10,Type 7 (LECCS),3.0,3",
      "DEMO-04,LB Nagar Metro Parking,17.3457,78.5522,TGREDCO,LB Nagar Metro Station,Public,Custom CSV,Unknown,,Bharat AC-001,3.3,2",
      "DEMO-05,Charminar Market Point,17.3616,78.4747,Municipal EV,Charminar Bus Stand,Public,Custom CSV,Not Operational,2026-10-05,Type 6 (LEVDC),3.3,1"
    ].join("\n");
    const blob = new Blob(["\ufeff" + sample], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "shakthinav_sample_template.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  },
  loadAuditedDemo() {
    // Illustrative post-audit CSV showing how completing the audit-queue fields lifts C >= 0.60 and unlocks Gap Verdicts.
    const rows = [
      { id: "AUD-01", name: "Charminar Bus Depot Fast Hub", lat: 17.3616, lon: 78.4747, operator: "TGREDCO", address: "Charminar Zone", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-06", url: "", zone: "South (TG12)", coordMethod: "GPS field audit", conn: [{ type: "Type 7 (LECCS)", kw: 3.3, qty: 6 }, { type: "CCS2", kw: 60, qty: 2 }] },
      { id: "AUD-02", name: "Falaknuma 2W/3W Plaza", lat: 17.3315, lon: 78.4712, operator: "SUN Mobility", address: "Falaknuma Station Rd", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-06", url: "", zone: "South (TG12)", coordMethod: "GPS field audit", conn: [{ type: "Type 6 (LEVDC)", kw: 3.3, qty: 4 }] },
      { id: "AUD-03", name: "Santoshnagar Substation EV Point", lat: 17.3472, lon: 78.5005, operator: "TSSPDCL", address: "Santoshnagar 132kV SS", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "South (TG12)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 60, qty: 2 }, { type: "Bharat AC-001", kw: 3.3, qty: 4 }] },
      { id: "AUD-04", name: "Chandrayangutta E-Auto Bay", lat: 17.3185, lon: 78.4968, operator: "ETO Motors", address: "Chandrayangutta X Rd", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "South (TG12)", coordMethod: "GPS field audit", conn: [{ type: "Bharat AC-001", kw: 3.3, qty: 6 }] },
      { id: "AUD-05", name: "Somajiguda Metro Fast Hub", lat: 17.4239, lon: 78.4580, operator: "Tata Power", address: "Raj Bhavan Rd", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-05", url: "", zone: "Central (TG9)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 120, qty: 4 }, { type: "Type 2 (AC)", kw: 22, qty: 4 }] },
      { id: "AUD-06", name: "Banjara Hills Rd 12 Plaza", lat: 17.4140, lon: 78.4350, operator: "Fortum", address: "Road No 12 Banjara Hills", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-05", url: "", zone: "Central (TG9)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 60, qty: 4 }, { type: "Type 2 (AC)", kw: 7.4, qty: 4 }] },
      { id: "AUD-07", name: "Jubilee Hills Checkpost Hub", lat: 17.4285, lon: 78.4125, operator: "Ather + Statiq", address: "Rd 36 Jubilee Hills", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-06", url: "", zone: "Central (TG9)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 60, qty: 2 }, { type: "Type 7 (LECCS)", kw: 3.0, qty: 6 }] },
      { id: "AUD-08", name: "Punjagutta Central Mall", lat: 17.4268, lon: 78.4531, operator: "Joule Point", address: "Punjagutta X Rd", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-06", url: "", zone: "Central (TG9)", coordMethod: "GPS field audit", conn: [{ type: "Type 2 (AC)", kw: 22, qty: 6 }] },
      { id: "AUD-09", name: "Khairatabad RTA Hub", lat: 17.4167, lon: 78.4580, operator: "TGREDCO", address: "Khairatabad RTA", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "Central (TG9)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 60, qty: 2 }, { type: "Type 2 (AC)", kw: 7.4, qty: 2 }] },
      { id: "AUD-10", name: "Gachibowli Substation Fast Hub", lat: 17.4401, lon: 78.3489, operator: "Tata Power", address: "Near 132kV SS Gachibowli", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "West (TG13)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 120, qty: 4 }, { type: "Type 2 (AC)", kw: 22, qty: 4 }] },
      { id: "AUD-11", name: "HITEC City Cyber Towers", lat: 17.4527, lon: 78.3803, operator: "Ather Grid", address: "Madhapur Main Rd", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "West (TG13)", coordMethod: "GPS field audit", conn: [{ type: "Type 7 (LECCS)", kw: 3.0, qty: 8 }, { type: "Type 2 (AC)", kw: 7.4, qty: 4 }] },
      { id: "AUD-12", name: "Kondapur Sarath City Hub", lat: 17.4578, lon: 78.3640, operator: "Tata Power", address: "Whitefields Kondapur", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "West (TG13)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 60, qty: 4 }, { type: "Type 2 (AC)", kw: 22, qty: 4 }] },
      { id: "AUD-13", name: "Tolichowki 7 Tombs Hub", lat: 17.3936, lon: 78.4001, operator: "TGREDCO", address: "Tolichowki Circle", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "West (TG13)", coordMethod: "GPS field audit", conn: [{ type: "Bharat AC-001", kw: 3.3, qty: 6 }] },
      { id: "AUD-14", name: "Nanakramguda Financial Dist", lat: 17.4216, lon: 78.3389, operator: "Joule Point", address: "Financial District Rd 2", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "West (TG13)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 60, qty: 4 }] },
      { id: "AUD-15", name: "Mehdipatnam Depot Charger", lat: 17.3922, lon: 78.4410, operator: "TSRTC", address: "Mehdipatnam Bus Depot", access: "Public", sources: "Field Audit Demo", status: "Operational", verified: "2026-12-07", url: "", zone: "West (TG13)", coordMethod: "GPS field audit", conn: [{ type: "CCS2", kw: 120, qty: 2 }, { type: "Type 6 (LEVDC)", kw: 3.3, qty: 4 }] }
    ];
    const saved = this.save({ name: "Audited Pilot Demo (Sample)", uploadedAt: new Date().toISOString(), rows, skipped: 0 });
    if (saved.ok) {
      const id = this.getActiveId();
      try {
        localStorage.setItem("shakthinav.customEv." + id, JSON.stringify({
          "South (TG12)": 9463,
          "Central (TG9)": 18707,
          "West (TG13)": 8257
        }));
      } catch (e) {}
    }
    return saved;
  }
};

const ACTIVE_CUSTOM = CustomDataset.load();
if (ACTIVE_CUSTOM) {
  DATA.splice(0, DATA.length, ...ACTIVE_CUSTOM.rows);
}

/* ---------------- Simple vs Technical charger labels ---------------- */
const ChargerLabels = {
  key: "shakthinav.labelMode",
  getMode() {
    try {
      const v = localStorage.getItem(this.key);
      return (v === "technical" || v === "jargon") ? "technical" : "simple";
    } catch (e) { return "simple"; }
  },
  isSimple() {
    const page = document.body && document.body.dataset && document.body.dataset.page;
    if (page && page !== "stations" && page !== "book") return false;
    return this.getMode() === "simple";
  },
  setMode(mode) {
    const next = mode === "technical" ? "technical" : "simple";
    try { localStorage.setItem(this.key, next); } catch (e) {}
    document.querySelectorAll(".mode-switch-btn").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === next));
    });
    window.dispatchEvent(new CustomEvent("shakthinav:labelmode", { detail: { mode: next } }));
    say(next === "simple" ? "Switched to Simple charger labels." : "Switched to Technical charger labels.");
  },
  simplify(rawType, kw) {
    if (!rawType || rawType === "Unknown") return "Not reported";
    const norm = String(rawType).toUpperCase().replace(/[\s\-_()\/]/g, "");
    if (norm.includes("CCS2") || norm.includes("CCS")) return "Fast Car Charger";
    if (norm.includes("TYPE2")) return (kw && kw <= 3.3) ? "Slow Car / 2W Plug" : "Standard Car Charger";
    if (norm.includes("TYPE1")) return "Standard Car Charger (Type 1)";
    if (norm.includes("DC001") || norm.includes("BHARATDC")) return "Compact Fast Charger";
    if (norm.includes("AC001") || norm.includes("BHARATAC") || norm.includes("IEC60309") || norm.includes("BLUECOMMANDO") || norm.includes("IECAC") || norm.includes("TYPEM") || norm.includes("THREEPHASE")) {
      return "Slow / 2W & 3W Plug";
    }
    if (norm.includes("TYPE6") || norm.includes("LEVDC") || norm.includes("TYPE7") || norm.includes("LECCS")) {
      return "2W / 3W Fast Charger";
    }
    if (norm.includes("CHADEMO")) return "Fast Car Charger (CHAdeMO)";
    if (norm.includes("GBT")) return "Bus / Commercial Fast Charger";
    return rawType;
  },
  format(rawType, kw) {
    if (!rawType || rawType === "Unknown") return "Unknown";
    return this.isSimple() ? this.simplify(rawType, kw) : rawType;
  },
  html(rawType, kw) {
    const text = this.format(rawType, kw);
    const title = this.isSimple() && rawType && rawType !== "Unknown" ? ` title="Technical standard: ${esc(rawType)}"` : "";
    return `<span${title}>${esc(text)}</span>`;
  }
};

function mountLabelToggle() {
  const page = document.body && document.body.dataset && document.body.dataset.page;
  if (page !== "stations" && page !== "book") return;
  const main = $("main");
  if (!main || $("#label-mode-switch")) return;
  let head = $(".page-head", main);
  if (!head) {
    const h1 = $("h1", main);
    if (!h1) return;
    head = document.createElement("div");
    head.className = "page-head";
    const left = document.createElement("div");
    h1.parentNode.insertBefore(head, h1);
    left.appendChild(h1);
    const lede = head.nextElementSibling;
    if (lede && lede.classList.contains("lede")) left.appendChild(lede);
    head.appendChild(left);
  }
  let tools = $(".top-tools", head);
  if (!tools) {
    tools = document.createElement("div");
    tools.className = "top-tools";
    head.appendChild(tools);
  }
  const mode = ChargerLabels.getMode();
  const wrap = document.createElement("div");
  wrap.id = "label-mode-switch";
  wrap.className = "mode-switch";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", "Charger label mode");
  wrap.innerHTML =
    `<span class="mode-switch-label">Labels</span>` +
    `<div class="mode-switch-group">` +
      `<button type="button" class="mode-switch-btn" data-mode="simple" aria-pressed="${mode === "simple"}">Simple</button>` +
      `<button type="button" class="mode-switch-btn" data-mode="technical" aria-pressed="${mode === "technical"}">Technical</button>` +
    `</div>`;
  tools.appendChild(wrap);
  wrap.querySelectorAll(".mode-switch-btn").forEach(btn => {
    btn.onclick = () => ChargerLabels.setMode(btn.dataset.mode);
  });
}

function buildNav() {
  const page = document.body.dataset.page;
  const count = Bookings.load().length;
  $("#side").innerHTML =
    `<div class="brand">⚡ ShakthiNav<small>EV charging planner</small></div>` +
    `<button class="menu-toggle" aria-expanded="false" aria-controls="side">Menu</button>` +
    NAV.filter(n => n.id !== "region").map(n0 => { const n = n0.id === "gap" && ACTIVE_CUSTOM ? { ...n0, href: "region.html" } : n0; return `<a href="${n.href}"${n.id === page || (n.id === "gap" && page === "region") ? ' aria-current="page"' : ""}>` +
      `<span>${esc(n.label)}${n.badge && count ? ` (${count})` : ""}</span>${n.tag ? `<span class="tag">${n.tag}</span>` : ""}</a>`; }).join("") +
    (() => {
      const savedList = CustomDataset.list();
      const activeId = CustomDataset.getActiveId();
      const opts = `<option value="hyd"${activeId === "hyd" ? " selected" : ""}>Hyderabad (${BUNDLED_COUNT} sites)</option>` +
        BUNDLED_DATASETS.map(d => `<option value="${esc(d.id)}"${activeId === d.id ? " selected" : ""}>${esc(d.name)} (${fmtInt(d.count)} sites)</option>`).join("") +
        savedList.map(d => `<option value="${esc(d.id)}"${activeId === d.id ? " selected" : ""}>${esc(d.name)} (${d.rows.length} sites)</option>`).join("");
      return `<div class="custom-nav-box">` +
        `<b>${ACTIVE_CUSTOM && !ACTIVE_CUSTOM.bundled ? "Custom CSV active" : "Dataset"}</b>` +
        `<select id="dataset-switcher" aria-label="Switch active dataset">${opts}</select>` +
        (ACTIVE_CUSTOM ? `<button class="btn alt" id="reset-custom-nav" type="button">Switch to Hyderabad</button>` : "") +
        `</div>`;
    })() +
    `<div class="foot">HeidiHackers · Techfest IIT Bombay</div>`;
  const side = $("#side"), toggle = $(".menu-toggle", side);
  toggle.onclick = () => { const open = side.classList.toggle("open"); toggle.setAttribute("aria-expanded", open); };
  const sw = $("#dataset-switcher", side);
  if (sw) sw.onchange = () => { CustomDataset.setActive(sw.value); location.reload(); };
  const resetNav = $("#reset-custom-nav", side);
  if (resetNav) resetNav.onclick = () => { CustomDataset.setActive("hyd"); location.reload(); };
  mountLabelToggle();
}

/* ---------------- bookings (placeholder, stored in this browser only) ---------------- */
const Bookings = {
  key: "shakthinav.bookings",
  load() { try { return JSON.parse(localStorage.getItem(this.key)) || []; } catch (e) { return []; } },
  save(list) { try { localStorage.setItem(this.key, JSON.stringify(list)); } catch (e) { /* storage blocked: bookings last until reload */ } }
};

/* ---------------- station fields ---------------- */
const CAR_CONNECTORS = ["CCS2", "Type 2 (AC)", "CHAdeMO", "CCS1", "Type 1 (AC)"];
const FIRST_HOUR = 6, SLOTS_PER_DAY = 16;           // booking day runs 06:00 - 22:00
const BRANDS = {
  "Car": ["Tata", "MG", "Mahindra", "Hyundai", "Kia", "BYD", "Maruti Suzuki", "BMW", "Mercedes-Benz", "Other"],
  "Two-wheeler": ["Ather", "TVS", "Bajaj", "Ola", "Hero", "Other"],
  "Three-wheeler": ["Bajaj", "Mahindra Last Mile", "Piaggio", "Other"]
};
// Brands that usually work with CCS2 / Type 2 in India. An INFERENCE from the connector standard, never a source fact.
const COMMON_CAR_BRANDS = ["Tata", "MG", "Mahindra", "Hyundai", "Kia", "BYD"];

const seeded = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hashStr = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

const LIGHT_EV_CONNECTORS = ["Type 6 (LEVDC)", "Type 7 (LECCS)", "Bharat AC-001"];
function inferConnectorVehicles(type, kw) {
  if (!type || type === "Unknown") return [];
  if (type === "Type 6 (LEVDC)" || type === "Type 7 (LECCS)") return ["2W / 3W"];
  if (type === "Bharat AC-001") return ["2W / 3W", "Car"];
  if (type === "Type 2 (AC)" && kw && kw <= 3.3) return ["2W / 3W", "Car"];
  if (CAR_CONNECTORS.includes(type)) return ["Car"];
  return [];
}
function inferStationVehicles(connList) {
  const out = new Set();
  connList.forEach(c => inferConnectorVehicles(c.type, c.kw).forEach(v => out.add(v)));
  return [...out];
}

function speedClass(kw) {                              // charging speed from rated power
  if (!kw) return "Not reported";
  if (kw < 22) return "Slow (under 22 kW)";
  if (kw <= 60) return "Fast (22-60 kW)";
  return "Rapid (over 60 kW)";
}

function prepareStations() {
  DATA.forEach(s => {
    s.kw = Math.max(0, ...s.conn.map(c => c.kw || 0));             // highest rated power at the site
    s.known = s.conn.some(c => c.type !== "Unknown" || c.kw || c.qty);
    s.connKnown = s.conn.reduce((a, c) => a + (c.qty || 0), 0);       // connectors the source actually reports
    s.bays = s.connKnown;
    s.assumed = !s.bays; if (s.assumed) s.bays = 2;                   // 2 bays assumed for the demo when unknown
    s.veh = inferStationVehicles(s.conn);
    s.isSubstation = /sub\s*station|220\/132\s*kv|132\s*kv/i.test((s.name || "") + " " + (s.address || ""));
    if (s.brands && s.brands.length) s.brandInfo = { list: s.brands, inferred: false };
    else if (s.veh.includes("Car")) s.brandInfo = { list: COMMON_CAR_BRANDS, inferred: true };
    else s.brandInfo = { list: [], inferred: false };
    // SIMULATED queue and slot occupancy (placeholder for the future live feature), stable per station
    const r = seeded(hashStr(s.id));
    s.atNow = Math.floor(r() * (s.bays + 1));
    s.wait = Math.floor(r() * 4);
    s.busy = Array.from({ length: 3 * SLOTS_PER_DAY }, () => Math.floor(r() * (s.bays + 1)));
  });
  return Object.fromEntries(DATA.map(s => [s.id, s]));
}
const statusClass = s => (s === "Operational" ? "ok" : s === "Not Operational" ? "bad" : "mut");
const slotLabel = h => String(h).padStart(2, "0") + ":00–" + String(h + 1).padStart(2, "0") + ":00";

const BY_ID = prepareStations();
document.addEventListener("DOMContentLoaded", buildNav);
