# ShakthiNav Changelog

## Final UI & Synthetic Dashboard Redesign — 3 Dec 2026

### Stations Page (`index.html`, `js/stations.js`, `css/layout.css`)
- **Fixed stretched station badges:** Resolved the CSS specificity collision where `.item span { display: block }` forced `.pill` badges to expand to 100% width and stack vertically.
- **Redesigned compact station cards:** Clear visual hierarchy — bold station name, truncated 2-line address, compact inline `[Operational]` badge separated from `[SIMULATED STATUS]` / `[SIMULATED DETAILS]` tags, and a structured bottom row (`Max power | Connector info | Distance`).
- **Relocated obstructive yellow notice:** Moved the top data-disclosure banner to a subtle Calm Blue footnote strip below the map/list split so the interactive workspace sits cleanly above the fold.
- **Collapsible map legend & non-obstructive tooltips:** Converted the floating map legend to a collapsible bottom-right control and ensured Leaflet tooltips (`pointer-events: none`) sit unobtrusively below markers.

### Gap Dashboard (`gap.html`, `js/gap.js`, `css/layout.css`)
- **Resolved "stuck at 21%" UX issue:** Verified that `21%` is the legitimate real-source confidence score (`C ≈ 0.2075` across TG9–TG13 due to unverified TGOV records) rather than a frozen loader.
- **Built complete alternative synthetic dashboard view:** When **Show synthetic scenario** is ON, real-data diagnostic tables are hidden and replaced by a dedicated Simulation Mode workspace featuring:
  - Prominent `SIMULATION MODE` header badge and Hyderabad pilot banner.
  - 6 KPI cards (simulated stations, total connectors, operational, unknown, faulted, and usable simulated connector capacity).
  - Visual connector status breakdown bar and connector-type mix chart.
  - Low (15%) / Base (25%) / High (35%) demand forecast table and visual capacity-gap bar chart with interactive `r`, `t`, `k` controls.
  - Zone-by-zone (TG9–TG13) simulated capacity and additional site requirements table.
  - Explicit calculation assumptions card and a separate real-source confidence note confirming `C ≈ 0.21` remains untouched.

### Additional Fixes
- Fixed raw HTML `<span>` inside `<title>` in `booking.html`.
- Verified Calm Blue light palette (`#90D5FF`, `#57B9FF`, `#77B1D4`, `#517891`) across all pages.

## Scope & Limitations
- Static frontend website only (no FastAPI backend deployed).
- Not yet deployed to GitHub Pages.
- Automated Python structural, static-syntax, and mathematical verification completed; full headless Chromium browser rendering was not available in this environment.
