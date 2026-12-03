# ShakthiNav — EV Infrastructure Mapping & Gap Analysis (Hyderabad Pilot)

Multi-page static web prototype (no build step required) built by **Team HeidiHackers** for the **IIT Bombay Techfest EV Infra & Green Mobility AI Challenge 2026–27 (Challenge 1 — EV Infra Map India)**.

Open `index.html` in a browser, or run `python3 -m http.server 8000` in this folder. Map tiles and Leaflet load from external CDNs.

## Project Files

| File | Responsibility |
| --- | --- |
| `css/theme.css` | Calm Blue light palette (`#90D5FF`, `#57B9FF`, `#77B1D4`, `#517891`) |
| `css/layout.css` | Layout, compact station cards, dual-mode Gap dashboard, responsive rules |
| `js/common.js` | Side menu (`NAV`), shared helpers, PRNG/hash utilities, station field prep |
| `js/data.js` | 284 unique Hyderabad station/site records (`ST-0001`–`ST-0284`) |
| `js/zones.js` | 5 Hyderabad RTA zones (TG9–TG13), 17 approximate anchors, VAHAN 2025–26 registrations |
| `js/analysis.js` | Haversine distance, DBSCAN (`MinPts = 4`), usable connector weights, demand forecast |
| `index.html` + `js/stations.js` | Interactive map, filters, compact station cards, detail panel, demo overlays |
| `gap.html` + `js/gap.js` | Dual-mode Gap Dashboard (Real Source Data vs. Synthetic Scenario Dashboard) |
| `booking.html` + `js/booking.js` | Future-feature booking preview (simulated slots, browser-only) |
| `bookings.html` + `js/bookings.js` | Local placeholder bookings list |
| `reports.html` + `js/reports.js`, `js/reports-page.js` | Community status reporting with geofence/rate-limit safeguards (`?testMode=1` for local demo) |
| `data.html` + `js/data-page.js` | Source breakdown, field coverage, real vs. simulated disclosure, CSV export |
| `js/examples.js` | Illustrative EV mechanic and P2P host markers |

## Data Honesty & Synthetic Separation

- **Real source data:** 284 unique site locations merged from Open Charge Map (10), OpenStreetMap (2), Telangana Government April 2024 list (271), and TGOV+OSM (1).
- **Stations-page overlays:** Optional top-right toggles (`Simulate status` and `Illustrative connectors`) generate deterministic demo values strictly for display. They never mutate `DATA`, never leak into filters or CSV exports, and never affect analytics.
- **Dashboard synthetic scenario (`gap.html`):** Toggling **Show synthetic scenario** switches the dashboard into a complete alternative analytical view showing simulated infrastructure capacity, connector status breakdown, Low/Base/High demand forecasts, additional connector/site requirements, and explicit assumptions. Real-source confidence (`C ≈ 0.21`, below the `0.60` threshold) is kept strictly separate and is never inflated by synthetic data.
- **Backend status:** This package is a static frontend prototype. It does not include a deployed FastAPI backend or live operator API feed. Designed for live-data integration, subject to operator API access.
