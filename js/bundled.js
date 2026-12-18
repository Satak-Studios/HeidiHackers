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
  { id: "india", name: "India", count: 10002, file: "data/bundled/india.js", csvVar: "BUNDLED_CSV_ind",
    ev: {"Uttar Pradesh": 454912, "Maharashtra": 371274, "Karnataka": 288262, "Tamil Nadu": 266025, "Madhya Pradesh": 194933, "Rajasthan": 176755, "Bihar": 157018, "Odisha": 150143, "West Bengal": 149206, "Kerala": 147851, "Telangana": 138768, "Gujarat": 122242, "NCT of Delhi": 113242, "Andhra Pradesh": 111487, "Assam": 104672, "Chhattisgarh": 63357, "Punjab": 58905, "Jharkhand": 46062, "Haryana": 43189, "Uttarakhand": 25336, "Jammu & Kashmir": 17005, "Goa": 12444, "Tripura": 9468, "Puducherry": 7135, "Chandigarh": 5974, "Himachal Pradesh": 2798, "Manipur": 1801, "Mizoram": 1433, "Meghalaya": 989, "Dadra and Nagar Haveli and Daman and Diu": 379, "Andaman & Nicobar Islands": 195, "Arunachal Pradesh": 159, "Lakshadweep": 93, "Nagaland": 29, "Sikkim": 21, "Ladakh": 13},
    note: "India EVs: 32,43,575 newly registered EVs across all 36 states & UTs (VAHAN, Jan–Nov 2026) paired with 10,002 mapped public charging sites." }
];
(function () {
  var id = "";
  try { var st = JSON.parse(localStorage.getItem("shakthinav.customDatasets") || "null"); id = st && st.activeId; } catch (e) {}
  for (var i = 0; i < BUNDLED_DATASETS.length; i++) {
    if (BUNDLED_DATASETS[i].id === id) document.write('<script src="' + BUNDLED_DATASETS[i].file + '"><\/script>');
  }
})();
