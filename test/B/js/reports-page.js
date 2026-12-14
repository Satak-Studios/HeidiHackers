"use strict";
/* reports-page.js - safeguards table and audit log (reports.html). Rules themselves live in reports.js. */
const C = REPORT_CONFIG;
$("#safeguard-table").innerHTML = `<tr><th>Risk</th><th>Safeguard</th></tr>` + [
  ["Remote or fake reports", `Full weight only within ${C.geofenceMeters} m of the charger (GPS). Other reports are stored as unverified and change nothing.`],
  ["Spam", `${C.maxPerAccountPerHour} reports per hour per account, ${C.maxPerDevicePerHour} per device, one report per station every ${C.stationCooldownMs / 60000} minutes.`],
  ["Bots", `CAPTCHA, a hidden honeypot field and a ${C.minFillMs / 1000}-second minimum fill time.`],
  ["One person flipping a status", `A status needs ${REPORT_QUORUM} verified ${REPORT_QUORUM === 1 ? "driver" : "distinct accounts"} agreeing within ${C.quorumWindowMs / 60000} minutes (3 accounts in server mode). Conflicting reports stay visible.`],
  ["Stale information", `Reports fade back to "unknown" after ${C.fadeAfterMs / 3600000} hours.`]
].map(([a, b]) => `<tr><td><b>${a}</b></td><td>${b}</td></tr>`).join("");
$("#audit-table").innerHTML = `<tr><th>Time</th><th>Station</th><th>Status</th><th>Result</th></tr>` +
  (auditLog.length ? auditLog.map(a => `<tr><td>${new Date(a.time).toLocaleString()}</td><td>${esc(BY_ID[a.stationId] ? BY_ID[a.stationId].name : a.stationId)}</td><td>${esc(a.status)}</td><td>${a.accepted ? "" : "Rejected: "}${esc(a.note)}</td></tr>`).join("")
   : `<tr><td colspan="4" class="mut">No reports yet.</td></tr>`);
