# ShakthiNav — Round 2 Final Build (Team HeidiHackers, Techfest 2026-27)

Fully static, zero-backend, 100% offline-safe EV charging infrastructure planning platform.

Run: open `gap.html` or `index.html` directly in any browser, or run `python3 -m http.server 8000` in this folder.

## Pages
- `gap.html` — Executive Dashboard: Real-data Confidence Gate (C ≈ 0.65 ≥ 0.60), Fleet-Matched 2W/3W vs 4W Gap Verdicts, Sensitivity Check, VAHAN Fleet Mix, OLS + Holt Damped Forecast with 4-month backtest, and Capacity-Aware Greedy MCLP Optimizer with map.
- `index.html` — Stations & Map: 1,062 unique real Hyderabad sites, connector/speed/vehicle filters, DBSCAN clusters, radius search, and community reports.
- `about.html` — Method & Roadmap: Core formulas, live Round 1 worked-example check, data lineage, limits, and national scalability roadmap.
- `data.html` — Data & Sources: Field coverage audit, CSV export, and custom city CSV upload (e.g., Mumbai or Telangana).
- `region.html` — Any-Region Dashboard: Recomputes zone confidence, gap verdicts, interactive offline map, and MCLP hubs for any uploaded city CSV.
- `reports.html` — Community Reports: Geofenced (75 m), rate-limited, 6-hour-decaying driver reports.

## Built-in datasets
- The menu's **Dataset** box switches between Hyderabad (default), Mumbai region (920 sites) and India (10,000 sites). No upload needed; the CSVs live in `data/bundled/` and load only when selected.
- Large datasets draw their pins on one canvas layer and cluster with a grid index, so 10,000 sites stay smooth.
- EV numbers: Mumbai 23,186 (FY2025-26 registrations, in the CSV); India about 10.0 million nationwide with Uttar Pradesh and Maharashtra entered. Other zones are left blank, not guessed.

## Data Honesty
- 100% real station coordinates, connectors, power ratings, and VAHAN 2025–26 registrations.
- Unreported live operational status is kept honestly as `Unknown` (weighted 0.5 in usable capacity).
- Simulation overlays are strictly isolated, clearly badged `SIMULATION`, and never alter real confidence `C` or real gap scores `G`.
