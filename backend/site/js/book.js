/* Book a slot page (placeholder feature, simulated availability) */
renderNav('book.html');
const sorted=[...DATA].sort((a,b)=>a.name.localeCompare(b.name));
$('#bs').innerHTML=sorted.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
const want=new URLSearchParams(location.search).get('station');if(want&&byId[want])$('#bs').value=want;
$('#bd').innerHTML=days.map((d,i)=>`<option value="${i}">${i?d.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'}):'Today'}</option>`).join('');
let slot=null;
const taken=(id,day,h)=>getBookings().filter(b=>b.id===id&&b.day===day&&b.h===h).length;
function fill(){const s=byId[$('#bs').value],day=+$('#bd').value;slot=null;$('#confirm').disabled=true;$('#done').textContent='';
$('#bb').innerHTML=BRANDS[$('#bv').value].map(b=>`<option>${esc(b)}</option>`).join('');
$('#bnote').textContent=s.assumed?'No charger data for this station, so 2 bays are assumed.':'Brand compatibility is not reported by sources; confirm with the operator.';
$('#qbox').innerHTML=`Queue now <span class="pill warn">Simulated</span> ${s.atNow} at the station, ${s.wait} waiting.`;
const now=new Date().getHours();
$('#slots').innerHTML=Array.from({length:NS},(_,i)=>{const h=H0+i,free=s.bays-s.busy[day*NS+i]-taken(s.id,day,h),past=day===0&&h<=now;
return `<button aria-pressed="false" data-h="${h}" ${free<1||past?'disabled':''}>${fmtSlot(h)}<br><small>${past?'passed':free<1?'full':free+' free'}</small></button>`}).join('');
$$('#slots button').forEach(b=>b.onclick=()=>{slot=+b.dataset.h;$$('#slots button').forEach(x=>x.setAttribute('aria-pressed',x===b));$('#confirm').disabled=false})}
['bs','bd'].forEach(i=>$('#'+i).addEventListener('change',fill));$('#bv').addEventListener('change',()=>{$('#bb').innerHTML=BRANDS[$('#bv').value].map(b=>`<option>${esc(b)}</option>`).join('')});
$('#confirm').onclick=()=>{const s=byId[$('#bs').value],day=+$('#bd').value,b=getBookings();b.push({id:s.id,day,h:slot,date:days[day].toISOString().slice(0,10),v:$('#bv').value,brand:$('#bb').value});setBookings(b);
fill();$('#done').textContent='Placeholder booking recorded. Nothing is reserved. See My bookings.';say('Placeholder booking recorded')};
fill();
