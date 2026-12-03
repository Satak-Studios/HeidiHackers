/* Stations & map page */
renderNav('index.html');
$('#intro').innerHTML=`${DATA.length} sites. Most sources do not report charger type, power or brands, so those show "Not reported". <a href="dashboard.html">See the data gaps</a>.`;
const types=[...new Set(DATA.flatMap(s=>s.conn.map(c=>c.type)).filter(t=>t&&t!=='Unknown'))].sort();
$('#ft').innerHTML+=types.map(t=>`<option>${esc(t)}</option>`).join('');
const map=L.map('map').setView([17.41,78.45],11);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
const layer=L.layerGroup().addTo(map);
function filtered(){const q=$('#q').value.toLowerCase(),t=$('#ft').value,k=+$('#fk').value,v=$('#fv').value,d=$('#fd').value;
return DATA.filter(s=>(!q||(s.name+' '+s.operator+' '+s.address).toLowerCase().includes(q))&&(!t||s.conn.some(c=>c.type===t))&&(!k||s.kw>=k)&&(!v||s.veh.includes(v))&&(!d||s.known))}
function renderList(){const f=filtered();$('#count').textContent=`${f.length} of ${DATA.length} stations · green: operational, red: not operational, grey: unknown`;
$('#list').innerHTML=f.slice(0,100).map(s=>`<button class="item" data-id="${esc(s.id)}"><strong>${esc(s.name)}</strong><span><span class="pill ${stCls(s.status)}">${esc(s.status)}</span>${s.kw?s.kw+' kW':'Power not reported'}</span></button>`).join('')+(f.length>100?'<p class="note">Showing 100. Narrow the search.</p>':'');
$$('.item').forEach(b=>b.onclick=()=>pick(b.dataset.id));
layer.clearLayers();f.forEach(s=>{const c=s.status==='Operational'?'#14794f':s.status==='Not Operational'?'#b3261e':'#6b7b88';
L.circleMarker([s.lat,s.lon],{radius:s.known?8:6,weight:s.known?3:1,color:'#fff',fillColor:c,fillOpacity:.9}).bindTooltip(s.name).on('click',()=>pick(s.id)).addTo(layer)})}
['q','ft','fk','fv','fd'].forEach(i=>$('#'+i).addEventListener('input',()=>{back();renderList()}));
function back(){$('#detail').hidden=true;$('#list').hidden=false;$('#filters').hidden=false}
function pick(id){const s=byId[id];map.setView([s.lat,s.lon],15);$('#list').hidden=true;$('#filters').hidden=true;const d=$('#detail');d.hidden=false;
d.innerHTML=`<button class="btn alt" id="back" style="margin:0 0 12px">← All stations</button><h2>${esc(s.name)}</h2>
<p class="mut">${esc(s.address||'Address not reported')}</p><p><span class="pill ${stCls(s.status)}">${esc(s.status)}</span>${esc(s.access||'Access not reported')}</p>
<div class="sec"><h2>Chargers</h2>${s.known?`<table><tr><th>Type</th><th>Power</th><th>Count</th></tr>${s.conn.map(c=>`<tr><td>${esc(c.type)}</td><td>${c.kw?c.kw+' kW':'Not reported'}</td><td>${c.qty||'Not reported'}</td></tr>`).join('')}</table>`:'<p class="mut">Not reported by the source.</p>'}</div>
<div class="sec"><h2>Vehicles</h2><p>${s.veh.length?s.veh.join(', ')+' <span class="mut">(typical for these connectors)</span>':'Not reported'}</p>
<p class="mut">Brand compatibility is not reported by any source. Confirm with the operator.</p></div>
<div class="sec"><h2>Queue <span class="pill warn">Simulated</span></h2><div class="q"><div><b>${s.atNow}</b>at the station</div><div><b>${s.wait}</b>waiting</div><div><b>${s.bays}</b>bays${s.assumed?' (assumed)':''}</div></div>
<a class="btn" href="book.html?station=${encodeURIComponent(s.id)}">Preview booking (future feature)</a></div>
<div class="sec"><h2>Source</h2><p class="mut">${esc(s.sources)} · last verified: ${date(s.verified)}${s.url?` · <a href="${esc(s.url)}" target="_blank" rel="noopener">record</a>`:''}</p></div>`;
$('#back').onclick=back;say(s.name+' selected')}
renderList();
