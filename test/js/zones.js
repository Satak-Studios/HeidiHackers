/*
  zones.js  -  the five Hyderabad RTA zones used by the Gap view.
  Registrations: VAHAN, from the team's data pack (Pure EV + Electric(BOV) + Plug-in hybrid EV).
  These are REGISTRATIONS in 2025 and 2026 (to early Dec), not the whole fleet on the road.
  Anchors: approximate points from zones_draft.csv. Zones have no polygons yet, so each station is
  assigned to the zone of its NEAREST anchor (labelled approximate everywhere it is shown).
*/
const ZONES = [
  { id: "TG9",  short: "Central", name: "Hyderabad Central",  ev2025: 7338, ev2026: 11369 },
  { id: "TG10", short: "North",   name: "Hyderabad North",    ev2025: 4162, ev2026: 5884 },
  { id: "TG11", short: "East",    name: "Hyderabad East",     ev2025: 2560, ev2026: 4603 },
  { id: "TG12", short: "South",   name: "Hyderabad South",    ev2025: 3109, ev2026: 6354 },
  { id: "TG13", short: "West",    name: "Hyderabad West",     ev2025: 3502, ev2026: 4755 }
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
