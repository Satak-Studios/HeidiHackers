/*
  bundled.js - built-in datasets (no upload needed). Loaded before common.js.
  The big CSV payload is fetched ONLY when that dataset is the active one, so the default Hyderabad pages stay light.
  EV figures (never invented): where a source is not given for a zone, the zone is left blank ("not entered") and can be
  typed into the dashboard's EV box.
*/
const BUNDLED_DATASETS = [
  { id: "mumbai", name: "Mumbai region", count: 920, file: "data/bundled/mumbai.js", csvVar: "BUNDLED_CSV_mumbai",
    ev: {},   // Mumbai and Mumbai Suburban counts are already in the CSV (ev_count column)
    note: "Mumbai EVs: 23,186 registered in FY2025-26 (Tardeo RTO 6,597 for Mumbai + 16,589 across Andheri, Wadala and Borivali RTOs for Mumbai Suburban; Free Press Journal, citing Times of India transport data). Thane and Raigad counts are not in a source we hold, so they are left blank. Enter them on the dashboard." },
  { id: "india", name: "India", count: 10000, file: "data/bundled/india.js", csvVar: "BUNDLED_CSV_ind",
    ev: { "Uttar Pradesh": 1770000, "Maharashtra": 1130000 },   // approximate registered EVs: UP ~1.77 M (VAHAN, 15 Aug 2026), Maharashtra ~1.13 M (state figures), both per Down To Earth, 2026
    note: "India EVs: about 10.0 million registered nationwide (VAHAN, mid-2026). State counts entered so far: Uttar Pradesh about 1.77 million (VAHAN, 15 Aug 2026) and Maharashtra about 1.13 million (state figures), both from Down To Earth, 2026. Other states are left blank, not guessed. Enter them on the dashboard to unlock their gap scores." }
];
(function () {
  var id = "";
  try { var st = JSON.parse(localStorage.getItem("shakthinav.customDatasets") || "null"); id = st && st.activeId; } catch (e) {}
  for (var i = 0; i < BUNDLED_DATASETS.length; i++) {
    if (BUNDLED_DATASETS[i].id === id) document.write('<script src="' + BUNDLED_DATASETS[i].file + '"><\/script>');
  }
})();
