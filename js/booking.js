"use strict";
/* booking.js - slot booking PLACEHOLDER (booking.html). Future feature: nothing is reserved, slots are simulated. */

let chosenHour = null;
const sorted = [...DATA].sort((a, b) => a.name.localeCompare(b.name));
$("#bs").innerHTML = sorted.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
const wanted = new URLSearchParams(location.search).get("station");      // arrives from the station detail button
if (wanted && BY_ID[wanted]) $("#bs").value = wanted;

const days = [0, 1, 2].map(i => { const d = new Date(); d.setDate(d.getDate() + i); return d; });
$("#bd").innerHTML = days.map((d, i) => `<option value="${i}">${i ? d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "Today"}</option>`).join("");

const bookedAt = (id, day, h) => Bookings.load().filter(b => b.id === id && b.day === day && b.h === h).length;

function fill() {
  const s = BY_ID[$("#bs").value], day = +$("#bd").value, v = $("#bv").value;
  if (!s) return;
  $("#bb").innerHTML = BRANDS[v].map(b => `<option>${esc(b)}</option>`).join("");
  chosenHour = null; $("#confirm").disabled = true; $("#done").hidden = true;
  const realTypes = [...new Set((s.conn || []).map(c => c.type).filter(t => t && t !== "Unknown"))];
  if (s.known && realTypes.length) {
    $("#bnote").innerHTML = `Reported chargers: ${realTypes.map(t => ChargerLabels.html(t, s.kw)).join(", ")}${s.kw ? ` · up to ${s.kw} kW` : ""}`;
  } else {
    $("#bnote").textContent = s.known ? "" : "This station has no charger data, so 2 bays are assumed for the demo.";
  }
  $("#qbox").innerHTML =
    `<h3>Queue now <span class="pill warn">Simulated</span></h3>` +
    `<div class="q"><div><b>${s.atNow}</b>cars at the station</div><div><b>${s.wait}</b>in the waiting list</div><div><b>${s.bays}</b>bays</div></div>`;
  const now = new Date().getHours();
  $("#slots").innerHTML = Array.from({ length: SLOTS_PER_DAY }, (_, i) => {
    const h = FIRST_HOUR + i, free = s.bays - s.busy[day * SLOTS_PER_DAY + i] - bookedAt(s.id, day, h), past = day === 0 && h <= now;
    return `<button aria-pressed="false" data-h="${h}" ${free < 1 || past ? "disabled" : ""}>${slotLabel(h)}<br><small>${past ? "passed" : free < 1 ? "full" : free + " free"}</small></button>`;
  }).join("");
  $$("#slots button").forEach(b => b.onclick = () => {
    chosenHour = +b.dataset.h;
    $$("#slots button").forEach(x => x.setAttribute("aria-pressed", x === b));
    $("#confirm").disabled = false;
  });
}
["bs", "bd", "bv"].forEach(i => $("#" + i).addEventListener("change", fill));

$("#confirm").onclick = () => {
  const list = Bookings.load();
  list.push({ id: $("#bs").value, day: +$("#bd").value, date: days[+$("#bd").value].toDateString(), h: chosenHour, v: $("#bv").value, brand: $("#bb").value });
  Bookings.save(list);
  const s = BY_ID[$("#bs").value];
  say(`Placeholder booking recorded: ${s.name}, ${slotLabel(chosenHour)}`);
  fill();
  $("#done").hidden = false;
  buildNav();                                                    // refresh the count in the side menu
};
window.addEventListener("shakthinav:labelmode", fill);
fill();
