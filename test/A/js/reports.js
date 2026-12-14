"use strict";

/*
 * reports.js
 * Community status reports with abuse protection.
 *
 * Modes
 *   Local mode (apiBase is empty): reports are stored in this browser only.
 *     A single device cannot corroborate itself, so the quorum is 1 and the
 *     result is visible to this device only.
 *   Server mode (apiBase set): reports are sent to your backend, which must
 *     repeat these checks (see README.md). Quorum is 3 distinct accounts.
 */

const REPORT_CONFIG = {
  apiBase: "",                                // e.g. "https://api.example.org"
  geofenceMeters: 75,
  quorumWindowMs: 60 * 60 * 1000,             // reports must agree within 60 minutes
  fadeAfterMs: 6 * 60 * 60 * 1000,            // older reports fall back to "unknown"
  maxPerAccountPerHour: 3,
  maxPerDevicePerHour: 5,
  stationCooldownMs: 30 * 60 * 1000,          // one report per station per 30 minutes
  minFillMs: 4000                             // faster than this is treated as a bot
};

const REPORT_STATUSES = [
  "Working", "Offline", "Connector problem",
  "Bay blocked", "Access problem", "Wrong location"
];

const REPORT_QUORUM = REPORT_CONFIG.apiBase ? 3 : 1;
const TEST_MODE = new URLSearchParams(location.search).get("testMode") === "1";

/* ------------------------------------------------------------------ */
/* Storage (falls back to memory if localStorage is blocked)           */
/* ------------------------------------------------------------------ */

const memoryStore = {};

function loadStored(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (value !== null) return value;
  } catch (error) { /* ignore */ }
  return memoryStore[key] !== undefined ? memoryStore[key] : fallback;
}

function saveStored(key, value) {
  memoryStore[key] = value;
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* ignore */ }
}

let reports = loadStored("shakthinav.reports", []);
let auditLog = loadStored("shakthinav.audit", []);
let deviceId = loadStored("shakthinav.device", null);
if (!deviceId) {
  deviceId = "device-" + Math.random().toString(36).slice(2, 10);
  saveStored("shakthinav.device", deviceId);
}

// Account that submits reports. In server mode this is set after the
// phone number has been verified; in local mode it is the device id.
let reporterAccount = REPORT_CONFIG.apiBase ? null : deviceId;

/* ------------------------------------------------------------------ */
/* Optional backend calls                                              */
/* ------------------------------------------------------------------ */

async function apiRequest(path, body) {
  const response = await fetch(REPORT_CONFIG.apiBase + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) throw new Error("Request failed (" + response.status + ")");
  return response.json();
}

async function sendOtp(phone) {
  return apiRequest("/otp/send", { phone });
}

async function verifyOtp(phone, code) {
  const result = await apiRequest("/otp/verify", { phone, code });
  reporterAccount = result.account;
  return result;
}

async function syncRemoteReports() {
  if (!REPORT_CONFIG.apiBase) return;
  try {
    reports = await apiRequest("/reports");
    saveStored("shakthinav.reports", reports);
  } catch (error) { /* keep local copy */ }
}

/* ------------------------------------------------------------------ */
/* Station status from reports                                         */
/* ------------------------------------------------------------------ */

// Returns { key, label } where key is one of
// "unknown" | "working" | "unavailable" | "conflict".
function getCommunityStatus(stationId) {
  const now = Date.now();
  const recent = reports.filter(r => r.stationId === stationId && now - r.time < REPORT_CONFIG.fadeAfterMs);

  if (!recent.length) {
    return { key: "unknown", label: "Unknown · no recent community reports" };
  }

  // Latest verified report per account inside the quorum window
  const latestByAccount = new Map();
  recent
    .filter(r => r.verified && now - r.time < REPORT_CONFIG.quorumWindowMs)
    .forEach(r => {
      const previous = latestByAccount.get(r.account);
      if (!previous || r.time > previous.time) latestByAccount.set(r.account, r);
    });

  const counts = {};
  latestByAccount.forEach(r => { counts[r.status] = (counts[r.status] || 0) + 1; });
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);

  if (ranked.length > 1 && ranked[0][1] >= 2 && ranked[1][1] >= 2) {
    return {
      key: "conflict",
      label: "Conflicting reports · " + ranked.map(([status, n]) => status + " ×" + n).join(", ")
    };
  }
  if (ranked.length && ranked[0][1] >= REPORT_QUORUM) {
    const [status, n] = ranked[0];
    return {
      key: status === "Working" ? "working" : "unavailable",
      label: status + " · community-reported by " + n + " verified " + (n === 1 ? "driver" : "drivers")
    };
  }
  return {
    key: "unknown",
    label: "Unknown · " + recent.length + " report(s) awaiting " + REPORT_QUORUM +
           " verified " + (REPORT_QUORUM === 1 ? "driver" : "drivers")
  };
}

/* ------------------------------------------------------------------ */
/* Submitting a report                                                 */
/* ------------------------------------------------------------------ */

function logAudit(stationId, status, accepted, note) {
  auditLog.unshift({
    time: Date.now(),
    account: reporterAccount || "not verified",
    stationId, status, accepted, note
  });
  auditLog = auditLog.slice(0, 60);
  saveStored("shakthinav.audit", auditLog);
}

/*
 * input: { station, status, honeypot, captchaAnswer, captchaExpected,
 *          openedAt, userLocation, assumeAtStation }
 * returns { ok, verified, message }
 */
async function submitReport(input) {
  const { station, status } = input;
  const now = Date.now();

  const reject = message => {
    logAudit(station.id, status, false, message);
    return { ok: false, verified: false, message };
  };

  if (input.honeypot) return reject("Automated submission detected.");
  if (now - input.openedAt < REPORT_CONFIG.minFillMs) return reject("Submitted too quickly. Please try again.");
  if (!reporterAccount) return reject("Verify your phone number before reporting.");
  if (Number(input.captchaAnswer) !== input.captchaExpected) return reject("The CAPTCHA answer is incorrect.");

  const lastHour = reports.filter(r => now - r.time < 60 * 60 * 1000);
  if (lastHour.filter(r => r.account === reporterAccount).length >= REPORT_CONFIG.maxPerAccountPerHour) {
    return reject("Report limit reached: " + REPORT_CONFIG.maxPerAccountPerHour + " per hour per account.");
  }
  if (lastHour.filter(r => r.device === deviceId).length >= REPORT_CONFIG.maxPerDevicePerHour) {
    return reject("Report limit reached for this device. Please try again later.");
  }
  if (reports.some(r => r.account === reporterAccount && r.stationId === station.id &&
                        now - r.time < REPORT_CONFIG.stationCooldownMs)) {
    return reject("You have already reported this station in the last 30 minutes.");
  }

  // Geofence: a report counts only when the reporter is within range of
  // the charger according to GPS. Map-picked or missing locations are
  // stored as unverified and carry no weight.
  let verified = false;
  let distanceMeters = null;
  if (input.assumeAtStation && TEST_MODE) {
    verified = true;
    distanceMeters = 0;
  } else if (input.userLocation && input.userLocation.isGps) {
    distanceMeters = haversineKm(input.userLocation.lat, input.userLocation.lon, station.lat, station.lon) * 1000;
    verified = distanceMeters <= REPORT_CONFIG.geofenceMeters;
  }

  const record = {
    stationId: station.id, account: reporterAccount, device: deviceId,
    status, time: now, verified
  };

  if (REPORT_CONFIG.apiBase) {
    try {
      await apiRequest("/reports", record);
      await syncRemoteReports();
    } catch (error) {
      return reject("The report could not be sent. Please try again.");
    }
  } else {
    reports.push(record);
    saveStored("shakthinav.reports", reports);
  }

  logAudit(station.id, status, true, verified
    ? "Accepted · location verified" + (distanceMeters ? " (" + Math.round(distanceMeters) + " m)" : "")
    : "Accepted as unverified · outside " + REPORT_CONFIG.geofenceMeters + " m or no GPS (no weight)");

  return {
    ok: true,
    verified,
    message: verified
      ? "Thank you. Your report has been recorded."
      : "Recorded as unverified. It does not change the station status because your location is not confirmed within " +
        REPORT_CONFIG.geofenceMeters + " m of the charger."
  };
}
