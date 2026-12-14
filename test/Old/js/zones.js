/*
  zones.js - the five Hyderabad RTA zones used by the Gap view.
  Registrations: VAHAN public dashboard export (Pure EV + Electric(BOV) + Plug-in hybrid EV),
  2025 and 2026 to early Dec, broken down by vehicle category from
  data/vahan/vahan_ev_registrations_by_rto_category_2025_2026.csv.
  Monthly series: 23 complete months (Jan 2025 – Nov 2026) from VAHAN Hyderabad Maker reports
  (includes all electrified fuel filters in the Maker export; partial Dec 2026 excluded from fit).
  Anchors: approximate points from zones.csv (nearest-anchor assignment, labelled approximate).
*/
const ZONES = [
  { id: "TG9",  short: "Central", name: "Hyderabad Central", ev2025: 7338, ev2026: 11369, w2: 11193, w3: 620,  w4: 6720, hdv: 174 },
  { id: "TG10", short: "North",   name: "Hyderabad North",   ev2025: 4162, ev2026: 5884,  w2: 6477,  w3: 413,  w4: 2770, hdv: 386 },
  { id: "TG11", short: "East",    name: "Hyderabad East",    ev2025: 2560, ev2026: 4603,  w2: 4795,  w3: 1211, w4: 1144, hdv: 13  },
  { id: "TG12", short: "South",   name: "Hyderabad South",   ev2025: 3109, ev2026: 6354,  w2: 6730,  w3: 2079, w4: 635,  hdv: 19  },
  { id: "TG13", short: "West",    name: "Hyderabad West",    ev2025: 3502, ev2026: 4755,  w2: 6454,  w3: 780,  w4: 969,  hdv: 54  }
];

// 23 complete monthly totals (Jan 2025 - Nov 2026) from VAHAN Hyderabad 5-RTO Maker exports.
// Partial Dec 2026 (199 to early Dec) is excluded from OLS regression to prevent truncation bias.
const VAHAN_MONTHLY = [
  { m: "2025-01", label: "Jan 25", y: 1353 }, { m: "2025-02", label: "Feb 25", y: 1276 },
  { m: "2025-03", label: "Mar 25", y: 1667 }, { m: "2025-04", label: "Apr 25", y: 1506 },
  { m: "2025-05", label: "May 25", y: 1354 }, { m: "2025-06", label: "Jun 25", y: 1359 },
  { m: "2025-07", label: "Jul 25", y: 1740 }, { m: "2025-08", label: "Aug 25", y: 1724 },
  { m: "2025-09", label: "Sep 25", y: 2102 }, { m: "2025-10", label: "Oct 25", y: 1974 },
  { m: "2025-11", label: "Nov 25", y: 2392 }, { m: "2025-12", label: "Dec 25", y: 2227 },
  { m: "2026-01", label: "Jan 26", y: 2135 }, { m: "2026-02", label: "Feb 26", y: 1619 },
  { m: "2026-03", label: "Mar 26", y: 2052 }, { m: "2026-04", label: "Apr 26", y: 2638 },
  { m: "2026-05", label: "May 26", y: 3655 }, { m: "2026-06", label: "Jun 26", y: 3452 },
  { m: "2026-07", label: "Jul 26", y: 3724 }, { m: "2026-08", label: "Aug 26", y: 3163 },
  { m: "2026-09", label: "Sep 26", y: 3765 }, { m: "2026-10", label: "Oct 26", y: 3915 },
  { m: "2026-11", label: "Nov 26", y: 3829 }
];

// [zone id, anchor name, latitude, longitude]
const ZONE_ANCHORS = [
  ["TG9", "Somajiguda", 17.424, 78.457], ["TG9", "Banjara Hills", 17.413, 78.448], ["TG9", "Jubilee Hills", 17.432, 78.407],
  ["TG10", "Secunderabad", 17.440, 78.498], ["TG10", "Trimulgherry", 17.472, 78.506], ["TG10", "Malkajgiri", 17.455, 78.528],
  ["TG11", "Malakpet", 17.375, 78.505], ["TG11", "Dilsukhnagar", 17.369, 78.525], ["TG11", "Nagole", 17.377, 78.560],
  ["TG12", "Charminar / Old City", 17.362, 78.475], ["TG12", "Falaknuma", 17.330, 78.470], ["TG12", "Chandrayangutta", 17.318, 78.497],
  ["TG13", "Tolichowki", 17.400, 78.412], ["TG13", "Mehdipatnam", 17.395, 78.439], ["TG13", "Gachibowli", 17.440, 78.349],
  ["TG13", "Hitech City", 17.444, 78.377], ["TG13", "Kondapur", 17.460, 78.364]
];
