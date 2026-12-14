# ShakthiNav — Final build (Team HeidiHackers, Techfest 2026-27, Challenge 1)

Fully static web app. **No backend, no build step, no internet required.**

Run: open `gap.html` or `index.html` directly, or `python3 -m http.server 8000` in this folder.

## Pages
- `gap.html` Dashboard: confidence gate, VAHAN fleet mix, OLS forecast, scenarios, MCLP optimizer with map
- `index.html` Stations & map: 284 Hyderabad sites, filters, DBSCAN clusters, radius search
- `about.html` Method & roadmap: formulas, live worked-example check, data lineage, limits, scalability
- `data.html` Data & sources, CSV upload (any city) · `reports.html` Community reports · `region.html` your-own-data dashboard

## Offline map
`vendor/mini-leaflet.js` is a small Leaflet-compatible renderer. Online: OpenStreetMap tiles draw underneath.
Offline: labelled coordinate grid, area names and scale bar; station positions stay exact.
To use real Leaflet instead, put leaflet.js / leaflet.css in `vendor/leaflet/`; it is picked up automatically.

## Honesty notes
Real data confidence C is ~0.21 by design (thin metadata, Apr 2024 vintage, no RTA polygons), so zones are ranked for audit, not declared gaps.
"Substation-hosted" sites are charging stations located at substations (grid-access proxy), not feeder-capacity data.
Synthetic overlays are labelled SIMULATION and never feed real results.
AI tools used: Anthropic Claude and OpenAI ChatGPT (disclosed in about.html).
