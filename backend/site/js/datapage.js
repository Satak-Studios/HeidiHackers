/* Data & sources page: everything is computed from data/stations.js */
renderNav('data.html');
const n=DATA.length,pct=f=>Math.round(100*DATA.filter(f).length/n),src={};DATA.forEach(s=>src[s.sources]=(src[s.sources]||0)+1);
$('#datav').innerHTML=`<div class="card narrow"><h2>Where the stations come from</h2><table><tr><th>Source</th><th>Sites</th></tr>${Object.entries(src).map(([k,v])=>`<tr><td>${esc(k)}</td><td>${v}</td></tr>`).join('')}</table>
<p class="note" style="margin-top:12px">OCM = Open Charge Map, OSM = OpenStreetMap, TGOV = Telangana Government list (April 2024 snapshot).</p></div>
<div class="card narrow"><h2>What is real and what is simulated</h2><ul><li><b>Real:</b> names, coordinates and any charger fields, as published by each source.</li>
<li><b>Simulated placeholders:</b> queues, slot availability and booking (future feature).</li><li><b>Never shown as fact:</b> brand compatibility, because no source reports it.</li>
<li><b>Approximate:</b> zones are nearest-anchor areas, not official polygons.</li></ul><p><a href="dashboard.html">Open the gap dashboard</a></p></div>`;
