/* Dashboard: gap view. Edit CONFIG to change assumptions. Confidence follows the Round 1 formula. */
renderNav('dashboard.html');
const CONFIG={coordUnknown:0.2,      /* C_coord when the source does not say how coordinates were obtained (team decision pending) */
              boundary:0.5,          /* C_boundary: zones are nearest-anchor approximations, not official polygons */
              threshold:0.60,        /* below this a zone is "Insufficient data" and its gap is suppressed */
              freshDays:180,         /* C_fresh decays to 0 over this many days */
              w:{coord:.35,meta:.25,fresh:.25,boundary:.15}};
const today=new Date(),mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0,P=v=>Math.round(v*100);
function parts(s){const op=s.operator&&!/unknown/i.test(s.operator),has=[s.conn.some(c=>c.type!=='Unknown'),s.kw>0,op,!!s.access];
const age=s.verified?(today-new Date(s.verified))/864e5:null;
return{coord:CONFIG.coordUnknown,meta:has.filter(Boolean).length/4,fresh:age===null?0:Math.max(0,1-age/CONFIG.freshDays),boundary:CONFIG.boundary}}
const C=p=>CONFIG.w.coord*p.coord+CONFIG.w.meta*p.meta+CONFIG.w.fresh*p.fresh+CONFIG.w.boundary*p.boundary;
DATA.forEach(s=>{s.p=parts(s);s.C=C(s.p)});
const rows=ZONES.map(z=>{const ss=DATA.filter(s=>s.zone===z.id),p={};['coord','meta','fresh','boundary'].forEach(k=>p[k]=mean(ss.map(s=>s.p[k])));
return{...z,sites:ss.length,total:z.ev2025+z.ev2026,per:ss.length?Math.round((z.ev2025+z.ev2026)/ss.length):null,p,C:mean(ss.map(s=>s.C)),flag:mean(ss.map(s=>s.C))<CONFIG.threshold}});
const field=(l,f)=>[l,DATA.filter(f).length/DATA.length];
const cov=[field('Charger type',s=>s.conn.some(c=>c.type!=='Unknown')),field('Power',s=>s.kw>0),field('Charger count',s=>!s.assumed),field('Status',s=>s.status!=='Unknown'),field('Last verified date',s=>!!s.verified),field('Vehicle brands',()=>false)];
const bar=(v,low)=>`<div class="bar${low?' low':''}" role="img" aria-label="${P(v)} percent"><span style="width:${P(v)}%"></span></div>`;
const flagged=rows.filter(r=>r.flag).length;
$('#kpis').innerHTML=[[DATA.length,'charging sites'],[`${flagged} of ${rows.length}`,'zones with insufficient data'],[P(mean(rows.map(r=>r.C)))/100,'average confidence (needs 0.60)'],[P(cov[0][1])+'%','sites with charger data']].map(([v,l])=>`<div class="card"><b>${v}</b>${l}</div>`).join('');
$('#zt').innerHTML=`<tr><th>Zone</th><th>Sites</th><th>EVs registered 2025–26</th><th>EVs per site</th><th>Confidence</th><th>Result</th></tr>`+rows.map(r=>`<tr><td>${esc(r.name)}<br><span class="mut">${esc(r.area)}</span></td><td>${r.sites}</td><td>${r.total.toLocaleString()}</td><td>${r.per??'–'}</td><td>${r.C.toFixed(2)}${bar(r.C,r.flag)}</td><td>${r.flag?'<span class="pill bad">Insufficient data</span> gap suppressed':'<span class="pill ok">Gap can be scored</span>'}</td></tr>`).join('');
$('#zn').textContent='EVs per site is context only, not a gap score. A zone below 0.60 confidence is not called a charging desert. EV counts are VAHAN registrations (BEV and plug-in hybrid) for 2025–26, not the full fleet.';
$('#cov').innerHTML=`<table>${cov.map(([l,v])=>`<tr><td>${l}</td><td style="width:60%">${bar(v,v<.5)}</td><td>${P(v)}%</td></tr>`).join('')}</table>`;
$('#ct').innerHTML=`<tr><th>Zone</th><th>Coordinates (0.35)</th><th>Metadata (0.25)</th><th>Freshness (0.25)</th><th>Boundary (0.15)</th></tr>`+rows.map(r=>`<tr><td>${esc(r.name)}</td>${['coord','meta','fresh','boundary'].map(k=>`<td>${r.p[k].toFixed(2)}${bar(r.p[k],r.p[k]<.4)}</td>`).join('')}</tr>`).join('');
$('#assume').textContent=`Provisional: coordinate quality is assumed ${CONFIG.coordUnknown} (source does not say), boundary is assumed ${CONFIG.boundary} (approximate zones), and a missing verification date scores 0 for freshness. These assumptions are open team decisions.`;
