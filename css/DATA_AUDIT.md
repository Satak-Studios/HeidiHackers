# ShakthiNav data integration and audit

## What is included

- `js/data.js`: 284 unique station/site records (`ST-0001` to `ST-0284`), each retained as one site with its connector records nested in `conn[]`.
- `js/zones.js`: five Hyderabad RTA zone definitions (TG9–TG13) and 17 approximate geographic anchors.
- `js/analysis.js`: Haversine distance, DBSCAN, nearest-anchor zone assignment and future connector requirement calculations.
- `js/gap.js`: zone-level data coverage and confidence analysis.

## Snapshot checks

| Check | Result |
|---|---:|
| Unique station/site records | 284 |
| Source tags | OCM: 10, OSM: 2, TGOV: 271, TGOV+OSM: 1 |
| Operational status | Not Operational: 2, Operational: 8, Unknown: 274 |
| Connector entries nested in station records | 344 |
| Sites with at least one reported connector type, power or quantity | 8 |
| Sites with a verification date | 10 |
| Approximate zone anchors | 17 |

## Important interpretation rules

1. **A station ID is a site, not a connector.** Repeated raw rows for the same `site_id` describe connector entries or repeated source rows. They are kept under one site record in `data.js`; do not count each connector row as another station.
2. **Unknown is not zero.** Missing connector type, power, quantity, operational status or verification date remains unknown. It must not be presented as confirmed unavailable or non-operational.
3. **Access restrictions matter.** Private or membership-restricted sites must not be described as unrestricted public charging.
4. **Coordinates and zone joins are approximate.** The five zones use nearest-anchor assignment, not official RTA polygons. The 17 anchors are approximate and require OSM/official-boundary verification.
5. **A listed site is not proof of current availability.** The data does not provide live charger status, occupancy, queue or booking confirmation.
6. **Source dates differ.** OCM records include their supplied verification dates; TGOV/OSM records often have no verification date. The site keeps those gaps visible.
7. **Gap severity is not inferred from station counts alone.** The gap view reports data confidence and station-count sensitivity. Connector-based planning is assumption-driven and must be read with the unknown-data caveats.

## Files to edit

- Add or correct station records in `js/data.js`. Preserve one site object per unique site ID; store its connector observations in `conn[]`.
- Correct zone anchors in `js/zones.js` only after checking the coordinate against a reliable map or official boundary source.
- Revisit the assumptions at the top of `js/gap.js` and `js/analysis.js` when the team validates coordinate provenance, freshness rules, zone boundaries, and connector usability.

This audit describes the bundled snapshot; it is not an independent field verification of any charging location.


## Operational-status simulation (prototype UI)
The Stations page includes an optional status simulation toggle for demonstrations. It generates repeatable pseudo-random statuses per station and labels them as simulated. It does not overwrite the underlying source-reported `status` field and is not used by the gap/confidence or usable-connector calculations. With the toggle off, the UI displays source-reported status, which must not be interpreted as live availability.


## Synthetic connector demonstration overlay

The Stations page includes an optional **Show illustrative connector details for incomplete records** toggle. When enabled, stations with no usable source connector metadata receive deterministic example connector rows in the detail panel only. Each display is prominently labelled **ILLUSTRATIVE SYNTHETIC DATA — NOT VERIFIED**. The generated rows are not inserted into `js/data.js`; they are not included in charger-type filters, CSV exports, field-coverage percentages, confidence calculations, usable-connector calculations, DBSCAN inputs or gap analysis. Turning the toggle off restores the source-only view. These examples demonstrate the interface only and must not be described to judges as real station specifications.


## Synthetic scenario UI safeguards (3 Dec 2026)

- The Dashboard switch creates deterministic synthetic connector types, rated power, quantities and operating statuses for the existing real station coordinates.
- These scenario parameters are not source records and are labelled as illustrative.
- Confidence components, confidence score C and the 0.60 threshold always use the original source dataset.
- Zone EV registrations and real station coordinates are unchanged.
- Scenario mode changes connector-coverage and future-requirement demonstrations only; DBSCAN and station-count sensitivity remain tied to real locations.
- The map legend distinguishes source/simulated status colours, community-report rings and illustrative example POIs.
