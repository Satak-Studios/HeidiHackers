/* Shared helpers, menu, simulated queue data and booking storage. Used by every page. */
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const say=m=>{const l=$('#live');if(l)l.textContent=m};
const date=s=>s?String(s).slice(0,10):'Not reported';
const stCls=s=>s==='Operational'?'ok':s==='Not Operational'?'bad':'mut';

/* ---- Menu: edit labels or add pages here ---- */
const NAV=[['index.html','Stations & map'],['book.html','Book a slot (preview)'],['bookings.html','My bookings'],['dashboard.html','Dashboard: gap view'],['data.html','Data & sources']];
function renderNav(active){$('#nav').innerHTML='<div class="brand">⚡ ShakthiNav<small>EV charging planner</small></div>'+
NAV.map(([h,l])=>`<a href="${h}"${h===active?' aria-current="page"':''}>${l}</a>`).join('')+'<div class="foot">HeidiHackers · Techfest IIT Bombay</div>'}

/* ---- Station preparation ---- */
const CAR=['CCS2','Type 2 (AC)','CHAdeMO','CCS1','Type 1 (AC)'];   /* connectors typical for cars */
const BRANDS={Car:['Tata','MG','Mahindra','Hyundai','Kia','BYD','Maruti Suzuki','BMW','Mercedes-Benz','Other'],'Two-wheeler':['Ather','TVS','Bajaj','Ola','Hero','Other'],'Three-wheeler':['Bajaj','Mahindra Last Mile','Piaggio','Other']};
const NS=16,H0=6;                                                    /* 16 one-hour slots, first at 06:00 */
const rng=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const hash=s=>{let h=2166136261;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0};
DATA.forEach(s=>{s.kw=Math.max(0,...s.conn.map(c=>c.kw||0));s.known=s.conn.some(c=>c.type!=='Unknown'||c.kw||c.qty);
s.bays=s.conn.reduce((a,c)=>a+(c.qty||0),0);s.assumed=!s.bays;if(!s.bays)s.bays=2;
/* SIMULATED placeholders for the future booking feature (no live source exists) */
const r=rng(hash(s.id));s.atNow=Math.floor(r()*(s.bays+1));s.wait=Math.floor(r()*4);s.busy=Array.from({length:3*NS},()=>Math.floor(r()*(s.bays+1)));
s.veh=CAR.some(t=>s.conn.some(c=>c.type===t))?['Car']:[]});
const byId=Object.fromEntries(DATA.map(s=>[s.id,s]));

/* ---- Bookings (placeholder feature, stored in this browser only) ---- */
const KEY='shakthinav.bookings';let mem=[];
const getBookings=()=>{try{return JSON.parse(localStorage.getItem(KEY))||[]}catch(e){return mem}};
const setBookings=b=>{mem=b;try{localStorage.setItem(KEY,JSON.stringify(b))}catch(e){}};
const days=[0,1,2].map(i=>{const d=new Date();d.setDate(d.getDate()+i);return d});
const fmtSlot=h=>String(h).padStart(2,'0')+':00–'+String(h+1).padStart(2,'0')+':00';
