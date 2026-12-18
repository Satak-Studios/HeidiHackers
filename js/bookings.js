"use strict";
/* bookings.js - list of placeholder bookings kept in this browser (bookings.html). */

function renderMine() {
  const list = Bookings.load();
  $("#mine").innerHTML = list.length
    ? list.map((b, i) => `<div class="card narrow"><b>${esc(BY_ID[b.id] ? BY_ID[b.id].name : b.id)}</b><br>` +
        `${esc(b.date)} · ${slotLabel(b.h)}<br>${esc(b.v)} · ${esc(b.brand)} <span class="pill warn">Placeholder</span><br>` +
        `<button class="btn alt" data-i="${i}">Cancel</button></div>`).join("")
    : `<p>No bookings yet. <a href="booking.html">Preview the booking page</a>.</p>`;
  $$("#mine button").forEach(b => b.onclick = () => {
    const l = Bookings.load(); l.splice(+b.dataset.i, 1); Bookings.save(l);
    renderMine(); buildNav(); say("Booking cancelled");
  });
}
renderMine();
