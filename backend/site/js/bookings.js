/* My bookings page */
renderNav('bookings.html');
function render(){const b=getBookings();$('#mine').innerHTML=b.length?b.map((x,i)=>`<div class="card narrow"><strong>${esc(byId[x.id]?.name||x.id)}</strong><br>${esc(x.date)} · ${fmtSlot(x.h)}<br>${esc(x.v)} · ${esc(x.brand)} <span class="pill warn">Placeholder</span><br><button class="btn alt" data-i="${i}">Cancel</button></div>`).join(''):'<p>No bookings yet. <a href="book.html">Preview a booking</a>.</p>';
$$('#mine button').forEach(k=>k.onclick=()=>{const a=getBookings();a.splice(+k.dataset.i,1);setBookings(a);render();say('Booking cancelled')})}
render();
