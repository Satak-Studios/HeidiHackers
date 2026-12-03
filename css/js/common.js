"use strict";
/*
  common.js  -  shared by every page: side menu, helpers, station fields, booking store.
  To add or rename a menu item, edit NAV below (one place for all pages).
*/
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const say = m => { const l = $("#live"); if (l) l.textContent = m; };          // screen-reader announcements
const fmtDate = s => (s ? String(s).slice(0, 10) : "Not reported");

/* ---------------- side menu ---------------- */
const NAV = [
  { id: "stations", href: "index.html",    label: "Stations & map" },
  { id: "gap",      href: "gap.html",      label: "Dashboard · Gap view" },
  { id: "book",     href: "booking.html",  label: "Book a slot", tag: "Preview" },
  { id: "mine",     href: "bookings.html", label: "My bookings", badge: true },
  { id: "reports",   href: "reports.html",  label: "Community reports" },
  { id: "data",     href: "data.html",     label: "Data & sources" }
];

function buildNav() {
  const page = document.body.dataset.page;
  const count = Bookings.load().length;
  $("#side").innerHTML =
    `<div class="brand">⚡ ShakthiNav<small>EV charging planner</small></div>` +
    `<button class="menu-toggle" aria-expanded="false" aria-controls="side">Menu</button>` +
    NAV.map(n => `<a href="${n.href}"${n.id === page ? ' aria-current="page"' : ""}>` +
      `<span>${esc(n.label)}${n.badge && count ? ` (${count})` : ""}</span>${n.tag ? `<span class="tag">${n.tag}</span>` : ""}</a>`).join("") +
    `<div class="foot">HeidiHackers · Techfest IIT Bombay</div>`;
  const side = $("#side"), toggle = $(".menu-toggle", side);
  toggle.onclick = () => { const open = side.classList.toggle("open"); toggle.setAttribute("aria-expanded", open); };
}

/* ---------------- bookings (placeholder, stored in this browser only) ---------------- */
const Bookings = {
  key: "shakthinav.bookings",
  load() { try { return JSON.parse(localStorage.getItem(this.key)) || []; } catch (e) { return []; } },
  save(list) { try { localStorage.setItem(this.key, JSON.stringify(list)); } catch (e) { /* storage blocked: bookings last until reload */ } }
};

/* ---------------- station fields ---------------- */
const CAR_CONNECTORS = ["CCS2", "Type 2 (AC)", "CHAdeMO", "CCS1", "Type 1 (AC)"];
const FIRST_HOUR = 6, SLOTS_PER_DAY = 16;           // booking day runs 06:00 - 22:00
const BRANDS = {
  "Car": ["Tata", "MG", "Mahindra", "Hyundai", "Kia", "BYD", "Maruti Suzuki", "BMW", "Mercedes-Benz", "Other"],
  "Two-wheeler": ["Ather", "TVS", "Bajaj", "Ola", "Hero", "Other"],
  "Three-wheeler": ["Bajaj", "Mahindra Last Mile", "Piaggio", "Other"]
};
// Brands that usually work with CCS2 / Type 2 in India. An INFERENCE from the connector standard, never a source fact.
const COMMON_CAR_BRANDS = ["Tata", "MG", "Mahindra", "Hyundai", "Kia", "BYD"];

const seeded = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hashStr = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

function speedClass(kw) {                              // charging speed from rated power
  if (!kw) return "Not reported";
  if (kw < 22) return "Slow (under 22 kW)";
  if (kw <= 60) return "Fast (22-60 kW)";
  return "Rapid (over 60 kW)";
}

function prepareStations() {
  DATA.forEach(s => {
    s.kw = Math.max(0, ...s.conn.map(c => c.kw || 0));             // highest rated power at the site
    s.known = s.conn.some(c => c.type !== "Unknown" || c.kw || c.qty);
    s.connKnown = s.conn.reduce((a, c) => a + (c.qty || 0), 0);       // connectors the source actually reports
    s.bays = s.connKnown;
    s.assumed = !s.bays; if (s.assumed) s.bays = 2;                   // 2 bays assumed for the demo when unknown
    s.veh = CAR_CONNECTORS.some(t => s.conn.some(c => c.type === t)) ? ["Car"] : [];
    if (s.brands && s.brands.length) s.brandInfo = { list: s.brands, inferred: false };
    else if (s.veh.includes("Car")) s.brandInfo = { list: COMMON_CAR_BRANDS, inferred: true };
    else s.brandInfo = { list: [], inferred: false };
    // SIMULATED queue and slot occupancy (placeholder for the future live feature), stable per station
    const r = seeded(hashStr(s.id));
    s.atNow = Math.floor(r() * (s.bays + 1));
    s.wait = Math.floor(r() * 4);
    s.busy = Array.from({ length: 3 * SLOTS_PER_DAY }, () => Math.floor(r() * (s.bays + 1)));
  });
  return Object.fromEntries(DATA.map(s => [s.id, s]));
}
const statusClass = s => (s === "Operational" ? "ok" : s === "Not Operational" ? "bad" : "mut");
const slotLabel = h => String(h).padStart(2, "0") + ":00–" + String(h + 1).padStart(2, "0") + ":00";

const BY_ID = prepareStations();
document.addEventListener("DOMContentLoaded", buildNav);
