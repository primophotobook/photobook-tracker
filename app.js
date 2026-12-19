// Photobook Tracker — static site for GitHub Pages.
// Order data lives in data.json in this repository. Each client's order is encrypted with a key made
// from its tracking number, and the owner's full order list (plus the GitHub token used to save) is
// encrypted with the owner's passcode. Saving commits a new data.json through the GitHub API.
{
const $=i=>document.getElementById(i);
const root=$('root');
const STAGES=[
 ['Order received','We have your order and details.'],
 ['Photo selection','Choosing and preparing your photos.'],
 ['Layout design','Designing the pages of your photobook.'],
 ['For your approval','Layout sent to you. Waiting for your OK.'],
 ['Printing','Your pages are being printed.'],
 ['Binding & checking','Binding, trimming and a final quality check.'],
 ['Ready / shipped','Ready for pickup or on its way to you.'],
 ['Delivered','Received. Enjoy your photobook!']
];
const LAST=STAGES.length-1;
const ITER_REC=120000,ITER_ADM=250000;
const te=new TextEncoder(),td=new TextDecoder();
const GUESS_REPO=location.hostname.endsWith('.github.io')?location.hostname.split('.')[0]+'/'+(location.pathname.split('/').filter(Boolean)[0]||location.hostname):'';
const PAGE_URL=location.origin+location.pathname.replace(/index\.html$/,'');

let S={v:1,salt:'',brand:'Photobook Tracker',link:'',admin:null,recs:{}},sha=null;
let stageFilter=null,A=null,view='client',editing=null,flash='',busy=false,delArm=false;

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const b64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0));
const hex=u=>[...u].map(b=>b.toString(16).padStart(2,'0')).join('');
function fix(d){d=d&&typeof d==='object'?d:{};return {v:1,salt:String(d.salt||''),brand:String(d.brand||'Photobook Tracker'),link:String(d.link||''),admin:d.admin||null,recs:d.recs&&typeof d.recs==='object'?d.recs:{},updated:d.updated||''}}

async function derive(secret,tag,iters){
 const base=await crypto.subtle.importKey('raw',te.encode(secret),'PBKDF2',false,['deriveBits']);
 const u=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:te.encode(tag+':'+S.salt),iterations:iters},base,384));
 return {raw:u.slice(0,32),id:hex(u.slice(32,48))};
}
const aes=raw=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
async function seal(raw,obj){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},await aes(raw),te.encode(JSON.stringify(obj)));
 return {iv:b64(iv),ct:b64(new Uint8Array(ct))};
}
async function unseal(raw,box){
 const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(box.iv)},await aes(raw),unb64(box.ct));
 return JSON.parse(td.decode(pt));
}

const AL='23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function norm(c){let n=String(c||'').toUpperCase().replace(/[^0-9A-Z]/g,'');if(n.length===10&&n.startsWith('PB'))n=n.slice(2);return n}
const fmt=n=>'PB-'+n.slice(0,4)+'-'+n.slice(4);
function newCode(){let c;do{c=[...crypto.getRandomValues(new Uint8Array(8))].map(b=>AL[b%31]).join('')}while(A&&A.orders.some(o=>o.code===c));return c}
const sg=n=>Math.min(LAST,Math.max(0,n|0));
function today(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function fdate(s){if(!s)return '';let d;if(/^\d{4}-\d\d-\d\d$/.test(s)){const[y,m,dd]=s.split('-').map(Number);d=new Date(y,m-1,dd)}else d=new Date(s);return isNaN(d)?'':d.toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'})}

// ---- data loading and saving ----
const loaded=fetch('data.json?t='+Date.now(),{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json()}).then(d=>{S=fix(d);if(view==='client')document.querySelectorAll('.brand,.foot span').forEach(el=>el.textContent=S.brand)});
async function gh(repo,token,opts={}){
 const r=await fetch('https://api.github.com/repos/'+repo+'/contents/data.json',{...opts,cache:'no-store',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',...(opts.body?{'Content-Type':'application/json'}:{})}});
 const j=await r.json().catch(()=>({}));
 if(!r.ok){const e=new Error(j.message||('HTTP '+r.status));e.status=r.status;throw e}
 return j;
}
async function fetchFresh(repo,token){const j=await gh(repo,token);return {data:fix(JSON.parse(td.decode(unb64(j.content)))),sha:j.sha}}
function errText(e){
 const st=e&&e.status;
 if(st===401)return 'GitHub did not accept the token. It may be expired: make a new one and enter it in Settings.';
 if(st===403||st===404)return 'The token cannot write to this repository. Check that it has Contents: Read and write for this repository.';
 if(st===409||st===422)return 'The data changed on another device. Click Lock, unlock again, and redo your last change.';
 return 'Could not save: '+((e&&e.message)||e);
}
// Saves everything by committing a new data.json to the repository.
async function persist(orders,{changed=[],removed=[],rebuild=false,raw=A.raw,token=A.token,repo=A.repo,brand=S.brand,link=S.link,note=''}={}){
 const st={v:1,salt:S.salt,brand,link,admin:await seal(raw,{orders,token,repo}),recs:rebuild?{}:{...S.recs},updated:new Date().toISOString()};
 for(const o of removed){const k=await derive(o.code,'rec',ITER_REC);delete st.recs[k.id]}
 for(const o of rebuild?orders:changed){const k=await derive(o.code,'rec',ITER_REC);st.recs[k.id]=await seal(k.raw,clientRec(o))}
 const body={message:note||'Update orders',content:b64(te.encode(JSON.stringify(st,null,1)))};
 if(sha)body.sha=sha;
 const j=await gh(repo,token,{method:'PUT',body:JSON.stringify(body)});
 sha=j.content&&j.content.sha;S=st;A={...A,raw,token,repo,orders};flash=note?note+' Clients will see it in about a minute.':'';remember();
}
function remember(){try{sessionStorage.setItem('pbt',JSON.stringify({k:b64(A.raw)}))}catch(e){}}
// Tracking pages of common couriers in the Philippines. A link typed on the order wins over these.
const COURIERS=[['LBC','https://www.lbcexpress.com/track/'],['J&T Express','https://www.jtexpress.ph/'],['Flash Express','https://www.flashexpress.ph/'],['Ninja Van','https://www.ninjavan.co/en-ph/tracking'],['GoGo Xpress','https://www.gogoxpress.com/'],['2GO','https://www.2go.com.ph/']];
function courierMatch(o){const c=String(o.courier||'').toLowerCase().replace(/[^a-z0-9]/g,'');if(!c)return null;return COURIERS.find(([n])=>{const k=n.toLowerCase().replace(/[^a-z0-9]/g,'');return c===k||c.startsWith(k)||k.startsWith(c)})||null}
function courierUrl(o){
 if(/^https:\/\//.test(o.courierLink||''))return o.courierLink;
 const c=String(o.courier||'').toLowerCase().replace(/[^a-z0-9]/g,'');if(!c)return '';
 const m=COURIERS.find(([n])=>{const k=n.toLowerCase().replace(/[^a-z0-9]/g,'');return c===k||c.startsWith(k)||k.startsWith(c)});
 return m?m[1]:'';
}
const clientRec=o=>({name:o.name||'',item:o.item||'',stage:sg(o.stage),dates:o.dates||{},note:o.note||'',eta:o.eta||'',courier:(courierMatch(o)||[o.courier||''])[0],courierNo:o.courierNo||'',courierLink:courierUrl(o),updated:o.updated||''});

// ---- views ----
const BOOK=`<svg viewBox="0 0 420 300" role="img" aria-label="An open photobook">
<ellipse cx="210" cy="272" rx="190" ry="14" fill="#0b1c55" opacity=".45"/>
<path d="M20 60 Q115 36 208 58 L208 262 Q115 240 20 262Z" fill="#fff"/>
<path d="M400 60 Q305 36 212 58 L212 262 Q305 240 400 262Z" fill="#f4f6ff"/>
<path d="M208 58 L212 58 L212 262 L208 262Z" fill="#c9d2f5"/>
<rect x="40" y="74" width="150" height="108" rx="4" fill="#ff6b4a"/>
<circle cx="150" cy="104" r="14" fill="#ffd1c6"/>
<path d="M40 182 L92 126 L130 162 L150 146 L190 182Z" fill="#b3341c"/>
<rect x="40" y="194" width="70" height="52" rx="4" fill="#9fb3ff"/>
<rect x="120" y="194" width="70" height="52" rx="4" fill="#1f3a93" opacity=".8"/>
<rect x="230" y="74" width="72" height="80" rx="4" fill="#1f3a93"/>
<rect x="312" y="74" width="70" height="80" rx="4" fill="#ffb4a3"/>
<rect x="230" y="166" width="152" height="80" rx="4" fill="#9fb3ff"/>
<path d="M230 246 L280 196 L318 230 L340 212 L382 246Z" fill="#1f3a93"/>
</svg>`;
function steps(r){
 const d=(r&&r.dates)||{},cur=r?sg(r.stage):-1;
 return `<h3>${r?'Progress':'How your photobook is made'}</h3><ol class="steps">${STAGES.map((s,i)=>{
  const st=!r?'':i<cur?'done':i===cur?'cur':'';
  const sub=r&&i<=cur&&d[i]?fdate(d[i]):s[1];
  return `<li class="${st}"><span class="dot">${i<cur?'✓':i+1}</span><div><b>${esc(s[0])}</b><small>${esc(sub)}</small></div></li>`}).join('')}</ol>`;
}
const fact=(k,v)=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`;
function courierBox(r){
 if(!r.courier&&!r.courierNo&&!r.courierLink)return '';
 const link=/^https:\/\//.test(r.courierLink||'')?r.courierLink:'';
 return `<div class="ship"><div><small>Shipped with</small><b>${esc(r.courier||'Courier')}</b>${r.courierNo?`<small>Tracking no.</small><code>${esc(r.courierNo)}</code>`:''}</div>
<div class="row">${r.courierNo?`<button type="button" class="ghost" id="ccopy" data-no="${esc(r.courierNo)}">Copy tracking no.</button>`:''}${link?`<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Track with ${esc(r.courier||'courier')}</a>`:''}</div></div>`;
}
function resultView(r,code){
 const c=sg(r.stage);
 return `<section class="card" aria-live="polite"><p class="muted">Tracking no. ${esc(fmt(code))}</p>
<h2>Hi ${esc(r.name||'there')}!</h2>
<p class="now">Your photobook is at <b>${esc(STAGES[c][0])}</b>.</p><p>${esc(STAGES[c][1])}</p>
${r.note?`<p class="note">${esc(r.note)}</p>`:''}
${courierBox(r)}
<dl class="facts">${r.item?fact('Order',r.item):''}${r.eta?fact('Expected',fdate(r.eta)):''}${fact('Last update',fdate(r.updated))}</dl></section>${steps(r)}`;
}
function clientView(){
 return `<header class="band"><div class="wrap hero"><div>
<p class="brand">${esc(S.brand)}</p><h1>Where's my photobook?</h1>
<p class="lead">Enter the tracking number we sent you to see what stage your photobook is in.</p>
<form id="look" class="look"><label for="code" class="sr">Tracking number</label><input id="code" autocomplete="off" spellcheck="false" placeholder="PB-XXXX-XXXX"><button type="submit">Track</button></form>
<p id="lookmsg" class="msg" role="status"></p></div>${BOOK}</div></header>
<main class="wrap" id="result">${steps(null)}</main>
<footer class="wrap foot"><span>${esc(S.brand)}</span>${isOwnerDevice()?'<button class="link" id="toAdmin" type="button">Owner login</button>':''}</footer>`;
}
function loginView(){
 const first=!S.admin;
 return `<header class="band slim"><div class="wrap"><p class="brand">${esc(S.brand)}</p><h1>${first?'Set up your tracker':'Owner login'}</h1></div></header>
<main class="wrap"><form id="login" class="card narrow grid">
${first?`<p class="full">Choose a passcode that locks your order list. Clients never need it. Use at least 8 characters and keep it safe: if you forget it, your order list cannot be opened, though client tracking keeps working.</p>`:'<p class="full">Enter your passcode to manage orders.</p>'}
<label class="full">Passcode<input id="pw" type="password" autocomplete="${first?'new-password':'current-password'}" required minlength="${first?8:1}"></label>
${first?`<label class="full">Type it again<input id="pw2" type="password" autocomplete="new-password" required></label>
<label class="full">GitHub repository<input id="repo" value="${esc(GUESS_REPO)}" placeholder="username/repository" required autocomplete="off"></label>
<label class="full">GitHub token<input id="tok" type="password" autocomplete="off" required placeholder="github_pat_..."></label>
<p class="full muted">The token lets this page save your orders to GitHub. It is stored locked with your passcode.</p>`:''}
<p id="loginmsg" class="msg full" role="status"></p>
<div class="row full"><button type="submit">${first?'Set up':'Unlock'}</button><button type="button" class="ghost" id="back">Back to tracking</button></div></form></main>`;
}
function daysLeft(eta){if(!/^\d{4}-\d\d-\d\d$/.test(eta||''))return null;const[y,m,d]=eta.split('-').map(Number);const t=new Date();return Math.round((new Date(y,m-1,d)-new Date(t.getFullYear(),t.getMonth(),t.getDate()))/864e5)}
function dueLabel(n){return n===null?'':n<0?`${-n} day${n===-1?'':'s'} late`:n===0?'Due today':`${n} day${n===1?'':'s'} left`}
function adminView(){
 const list=[...A.orders].sort((a,b)=>String(b.updated||'').localeCompare(String(a.updated||'')));
 const active=A.orders.filter(o=>sg(o.stage)<LAST);
 const withDue=active.map(o=>({o,n:daysLeft(o.eta)})).filter(x=>x.n!==null).sort((a,b)=>a.n-b.n);
 const late=withDue.filter(x=>x.n<0),soon=withDue.filter(x=>x.n>=0&&x.n<=7);
 const ym=today().slice(0,7),doneMonth=A.orders.filter(o=>sg(o.stage)===LAST&&String((o.dates||{})[LAST]||'').startsWith(ym)).length;
 const waiting=A.orders.filter(o=>sg(o.stage)===3).length;
 const kpi=(n,l,cls='')=>`<div class="${cls}"><b>${n}</b><span>${esc(l)}</span></div>`;
 const dueRows=withDue.filter(x=>x.n<=14).slice(0,10);
 return `<header class="band slim"><div class="wrap bar"><div><p class="brand">${esc(S.brand)} · owner</p><h1>Orders</h1></div>
<div class="row"><button id="new" type="button">New order</button><button class="ghost" id="settings" type="button">Settings</button><button class="ghost" id="lock" type="button">Lock</button></div></div>
<div class="wrap kpis">${kpi(active.length,'Active orders')}${kpi(late.length,'Late',late.length?'bad':'')}${kpi(soon.length,'Due in 7 days',soon.length?'warn':'')}${kpi(waiting,'Waiting for client approval')}${kpi(doneMonth,'Delivered this month')}</div></header>
<main class="wrap"><p id="amsg" class="msg" role="status">${esc(flash)}</p>
${dueRows.length?`<h3>Due soon</h3><ul class="due">${dueRows.map(({o,n})=>`<li class="${n<0?'bad':n<=3?'warn':''}"><span class="tag">${esc(dueLabel(n))}</span><span><b>${esc(o.name)}</b><small>${esc(STAGES[sg(o.stage)][0])} · due ${esc(fdate(o.eta))}${o.item?' · '+esc(o.item):''}</small></span><button class="sm ghost" data-edit="${esc(o.code)}" type="button">Open</button></li>`).join('')}</ul>`:''}
<h3>Orders by stage</h3>
<div class="pipe">${STAGES.map((s,i)=>{const c=A.orders.filter(o=>sg(o.stage)===i).length;return `<button type="button" data-stage="${i}" class="${stageFilter===i?'on':''}" aria-label="Show ${esc(s[0])} orders"><b>${c}</b><span>${esc(s[0])}</span><i style="width:${A.orders.length?Math.round(c/A.orders.length*100):0}%"></i></button>`}).join('')}</div>
${list.length?`<input id="q" type="search" placeholder="Search name, order or tracking no." aria-label="Search orders">
<table class="stack"><thead><tr><th>Tracking no.</th><th>Client</th><th>Stage</th><th>Due</th><th><span class="sr">Actions</span></th></tr></thead><tbody>${list.map(o=>{const n=sg(o.stage)<LAST?daysLeft(o.eta):null;return `<tr data-st="${sg(o.stage)}" data-s="${esc([o.name,o.item,o.contact,fmt(o.code),o.code,o.courier,o.courierNo].join(' ').toLowerCase())}">
<td data-l="Tracking no."><code>${esc(fmt(o.code))}</code></td><td data-l="Client">${esc(o.name)}<small>${esc(o.item||'')}</small></td>
<td data-l="Stage">${sg(o.stage)+1}. ${esc(STAGES[sg(o.stage)][0])}<small>Updated ${esc(fdate(o.updated))}</small></td><td data-l="Due">${o.eta?esc(fdate(o.eta)):'—'}${n!==null?`<small class="${n<0?'t-bad':n<=3?'t-warn':''}">${esc(dueLabel(n))}</small>`:''}</td>
<td><div class="acts"><button class="sm" data-next="${esc(o.code)}" type="button" ${sg(o.stage)>=LAST?'disabled':''}>Next stage</button><button class="sm ghost" data-edit="${esc(o.code)}" type="button">Edit</button><button class="sm ghost" data-copy="${esc(o.code)}" type="button">Copy message</button></div></td></tr>`}).join('')}</tbody></table><p id="nomatch" class="muted" hidden>No orders match.</p>`
:`<div class="empty">No orders yet. Click New order to add your first one and get its tracking number.</div>`}
<div id="copyout"></div></main>`;
}
function applyFilter(){
 const q=($('q')?.value||'').trim().toLowerCase(),qn=norm(q).toLowerCase();let shown=0;
 root.querySelectorAll('tbody tr').forEach(tr=>{const s=tr.dataset.s;const ok=(!q||s.includes(q)||(qn&&s.includes(qn)))&&(stageFilter===null||+tr.dataset.st===stageFilter);tr.hidden=!ok;if(ok)shown++});
 const nm=$('nomatch');if(nm)nm.hidden=shown>0;
}
const inp=(id,label,val,extra='')=>`<label>${label}<input id="${id}" value="${esc(val||'')}" ${extra}></label>`;
function editView(){
 const o=editing,isNew=!o.code;
 return `<header class="band slim"><div class="wrap"><p class="brand">${esc(S.brand)} · owner</p><h1>${isNew?'New order':'Edit order'}</h1>${isNew?'<p class="lead">A tracking number is made for you when you create the order.</p>':`<p class="lead">Tracking no. <code>${esc(fmt(o.code))}</code></p>`}</div></header>
<main class="wrap"><form id="ord" class="card grid">
${inp('f_name','Client name',o.name,'required autocomplete="off"')}
${inp('f_contact','Contact (only you see this)',o.contact,'autocomplete="off"')}
${inp('f_item','Order or package',o.item,'placeholder="e.g. 12x12 hardbound, 40 pages"')}
<label>Stage<select id="f_stage">${STAGES.map((s,i)=>`<option value="${i}" ${i===sg(o.stage)?'selected':''}>${i+1}. ${esc(s[0])}</option>`).join('')}</select></label>
${inp('f_eta','Expected date',o.eta,'type="date"')}
${inp('f_courier','Courier',o.courier,'list="couriers" placeholder="e.g. LBC, J&amp;T Express"')}<datalist id="couriers">${COURIERS.map(c=>`<option value="${esc(c[0])}">`).join('')}</datalist>
${inp('f_cno','Courier tracking no.',o.courierNo)}
${inp('f_clink','Courier tracking link (optional)',o.courierLink,'type="url" placeholder="Leave blank to use the courier\'s own tracking page"')}
<label class="full">Note to client<textarea id="f_note" rows="3" placeholder="Shown to the client, e.g. Layout sent to your email for approval.">${esc(o.note||'')}</textarea></label>
<label class="full">Private notes (only you see this)<textarea id="f_priv" rows="2">${esc(o.priv||'')}</textarea></label>
<p id="omsg" class="msg full" role="status"></p>
<div class="row full"><button type="submit">${isNew?'Create order':'Save changes'}</button><button type="button" class="ghost" id="cancel">Cancel</button>${isNew?'':'<button type="button" class="danger" id="del">Delete order</button>'}</div>
</form></main>`;
}
function settingsView(){
 return `<header class="band slim"><div class="wrap"><p class="brand">${esc(S.brand)} · owner</p><h1>Settings</h1></div></header>
<main class="wrap"><p id="smsg" class="msg" role="status"></p>
<form id="sform" class="card grid">
<h3 class="full">Your page</h3>
${inp('s_brand','Business name',S.brand,'required')}
${inp('s_link','Link you send to clients',S.link||PAGE_URL,'type="url"')}
${inp('s_repo','GitHub repository',A.repo,'required autocomplete="off"')}
<label>New GitHub token (leave blank to keep)<input id="s_tok" type="password" autocomplete="off" placeholder="github_pat_..."></label>
<div class="row full"><button type="submit">Save</button><button type="button" class="ghost" id="sback">Back to orders</button></div></form>
<form id="pform" class="card grid sect">
<h3 class="full">Change passcode</h3>
<label>New passcode<input id="np1" type="password" autocomplete="new-password" minlength="8" required></label>
<label>Type it again<input id="np2" type="password" autocomplete="new-password" required></label>
<div class="row full"><button type="submit">Change passcode</button></div></form>
<div class="card grid sect">
<h3 class="full">Backup</h3>
<p class="full muted">Copy a backup of all orders now and then and keep it somewhere safe, such as a note or an email to yourself. You can restore it here if you ever need to.</p>
<div class="row full"><button type="button" class="ghost" id="bcopy">Copy backup</button></div>
<label class="full">Restore from backup<textarea id="rtext" rows="3" placeholder="Paste a backup here"></textarea></label>
<div class="row full"><button type="button" class="danger" id="rbtn">Replace all orders with this backup</button></div>
<div id="bout" class="full"></div></div></main>`;
}
// The Owner login button only shows on devices that opened the page once with #owner at the end of the link.
function isOwnerDevice(){try{return localStorage.getItem('pbt-owner')==='1'}catch(e){return false}}
function checkOwnerHash(){
 if(location.hash!=='#owner')return false;
 try{localStorage.setItem('pbt-owner','1')}catch(e){}
 history.replaceState(null,'',location.pathname+location.search);
 if(!A){view='login';render()}
 return true;
}
addEventListener('hashchange',checkOwnerHash);
function render(){
 if(view!=='admin')stageFilter=null;
 root.innerHTML=view==='admin'?adminView():view==='edit'?editView():view==='settings'?settingsView():view==='login'?loginView():clientView();
 if(view==='login')$('pw')?.focus();
 if(view==='edit')$('f_name')?.focus();
 if(view==='admin'&&stageFilter!==null)applyFilter();
 if(view!=='client')scrollTo(0,0);
}
function say(id,t){const el=$(id);if(el)el.textContent=t}
async function guarded(msgId,fn,next='admin'){
 if(busy)return;busy=true;
 root.querySelectorAll('button').forEach(b=>b.disabled=true);
 say(msgId,'Saving…');
 try{await fn()}catch(e){say(msgId,errText(e));root.querySelectorAll('button').forEach(b=>b.disabled=false);busy=false;return false}
 busy=false;view=next;render();return true;
}
function stamp(o,stage){
 const d={...(o.dates||{})};for(const k of Object.keys(d))if(+k>stage)delete d[k];
 if(!d[stage])d[stage]=today();
 return {...o,stage,dates:d,updated:new Date().toISOString()};
}

// ---- actions ----
async function lookup(){
 const n=norm($('code').value);
 if(n.length!==8){say('lookmsg','Tracking numbers look like PB-XXXX-XXXX.');return}
 say('lookmsg','Checking…');
 try{
  await loaded;
  const k=await derive(n,'rec',ITER_REC),box=S.recs[k.id];
  if(!box){say('lookmsg',"We couldn't find that tracking number. Please check it and try again.");return}
  const r=await unseal(k.raw,box);
  say('lookmsg','');$('result').innerHTML=resultView(r,n);
 }catch(e){say('lookmsg','Something went wrong. Please check your connection and try again.')}
}
async function unlockWith(raw){
 const d=await unseal(raw,S.admin);
 A={raw,orders:d.orders||[],token:d.token||'',repo:d.repo||GUESS_REPO};
 // Read the newest data straight from GitHub, since the public copy can be a minute behind.
 try{const f=await fetchFresh(A.repo,A.token);if(f.data.admin){const d2=await unseal(raw,f.data.admin);S=f.data;sha=f.sha;A={raw,orders:d2.orders||[],token:d2.token||A.token,repo:d2.repo||A.repo}}else sha=f.sha}
 catch(e){flash='Could not reach GitHub to load the newest data ('+((e&&e.message)||e)+'). Saving may fail until this is fixed in Settings.'}
}
async function login(){
 try{await loaded}catch(e){say('loginmsg','Could not load data.json. Check that it is in the repository.');return}
 const pw=$('pw').value;
 if(!S.admin){
  if(pw.length<8){say('loginmsg','Use at least 8 characters.');return}
  if(pw!==$('pw2').value){say('loginmsg',"The two passcodes don't match.");return}
  const repo=$('repo').value.trim().replace(/^https:\/\/github\.com\//,'').replace(/\/$/,''),token=$('tok').value.trim();
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo)){say('loginmsg','Write the repository as username/repository.');return}
  say('loginmsg','Checking the token…');
  try{const f=await fetchFresh(repo,token);if(f.data.admin){say('loginmsg','This tracker is already set up. Reload the page and log in with your passcode.');return}sha=f.sha;if(f.data.salt)S.salt=f.data.salt}
  catch(e){say('loginmsg',e.status===401?'GitHub did not accept the token.':'The token cannot read data.json in '+repo+'. Check the repository name and the token permissions.');return}
  if(!S.salt)S.salt=hex(crypto.getRandomValues(new Uint8Array(12)));
  const k=await derive(pw,'adm',ITER_ADM);
  A={raw:k.raw,orders:[],token,repo};
  const ok=await guarded('loginmsg',()=>persist([],{link:S.link||PAGE_URL,note:'Tracker set up.'}));
  if(!ok)A=null;
  return;
 }
 say('loginmsg','Unlocking…');
 let k;try{k=await derive(pw,'adm',ITER_ADM);await unseal(k.raw,S.admin)}catch(e){say('loginmsg','Wrong passcode.');return}
 await unlockWith(k.raw);remember();view='admin';render();
}
function readForm(){
 const v=id=>$(id).value.trim();
 return {name:v('f_name'),contact:v('f_contact'),item:v('f_item'),stage:sg(+$('f_stage').value),eta:$('f_eta').value,courier:v('f_courier'),courierNo:v('f_cno'),courierLink:v('f_clink'),note:v('f_note'),priv:v('f_priv')};
}
async function saveOrder(){
 const f=readForm();if(!f.name){say('omsg','Add the client name.');return}
 if(f.courierLink&&!/^https:\/\//.test(f.courierLink)){say('omsg','The courier link should start with https://');return}
 const isNew=!editing.code;
 let o=isNew?{code:newCode(),created:today(),dates:{},stage:-1}:A.orders.find(x=>x.code===editing.code);
 if(!o){say('omsg','This order no longer exists.');return}
 const oldStage=o.stage;
 o={...o,...f,stage:oldStage,updated:new Date().toISOString()};
 o=f.stage!==oldStage?stamp(o,f.stage):o;
 const orders=isNew?[...A.orders,o]:A.orders.map(x=>x.code===o.code?o:x);
 const note=isNew?`Order created for ${o.name}. Tracking no. ${fmt(o.code)}. Use Copy message to send it.`:`Saved ${o.name}'s order.`;
 await guarded('omsg',()=>persist(orders,{changed:[o],note}));
}
async function delOrder(){
 const b=$('del');
 if(!delArm){delArm=true;b.textContent='Click again to delete for good';return}
 const o=A.orders.find(x=>x.code===editing.code);if(!o)return;
 await guarded('omsg',()=>persist(A.orders.filter(x=>x!==o),{removed:[o],note:`Deleted ${o.name}'s order.`}));
}
async function nextStage(code){
 const o=A.orders.find(x=>x.code===code);if(!o||sg(o.stage)>=LAST)return;
 const n=stamp(o,sg(o.stage)+1);
 await guarded('amsg',()=>persist(A.orders.map(x=>x===o?n:x),{changed:[n],note:`${n.name}'s order moved to ${STAGES[n.stage][0]}.`}));
}
function showText(boxId,title,t){const el=$(boxId);if(!el)return;el.innerHTML=(title?`<h3>${esc(title)}</h3>`:'')+'<div class="out"></div>';el.querySelector('.out').textContent=t}
function copyMsg(code){
 const o=A.orders.find(x=>x.code===code);if(!o)return;
 const t=`Hi ${o.name}! Here is the tracking number for your photobook: ${fmt(o.code)}\nCheck its status anytime here: ${S.link||PAGE_URL}\nJust type the tracking number on the page.`;
 const fail=()=>{say('amsg','Copy the message below.');showText('copyout','Message to send',t)};
 if(!navigator.clipboard){fail();return}
 navigator.clipboard.writeText(t).then(()=>{say('amsg',`Message for ${o.name} copied. Paste it in Messenger, Viber or SMS.`);showText('copyout','Message to send',t)},fail);
}
async function saveSettings(){
 const brand=$('s_brand').value.trim()||'Photobook Tracker',link=$('s_link').value.trim(),repo=$('s_repo').value.trim(),tok=$('s_tok').value.trim();
 if(link&&!/^https:\/\//.test(link)){say('smsg','The link should start with https://');return}
 if(!/^[\w.-]+\/[\w.-]+$/.test(repo)){say('smsg','Write the repository as username/repository.');return}
 const token=tok||A.token;
 if(tok||repo!==A.repo){say('smsg','Checking the token…');try{sha=(await fetchFresh(repo,token)).sha}catch(e){say('smsg',errText(e));return}}
 await guarded('smsg',()=>persist(A.orders,{brand,link,repo,token,note:'Settings saved.'}));
}
async function changePass(){
 const a=$('np1').value;if(a.length<8){say('smsg','Use at least 8 characters.');return}
 if(a!==$('np2').value){say('smsg',"The two passcodes don't match.");return}
 const k=await derive(a,'adm',ITER_ADM);
 await guarded('smsg',()=>persist(A.orders,{raw:k.raw,note:'Passcode changed.'}));
}
function copyBackup(){
 const t=JSON.stringify({photobookBackup:1,saved:new Date().toISOString(),orders:A.orders});
 const fail=()=>{say('smsg','Copy the backup text below.');showText('bout','',t)};
 if(!navigator.clipboard){fail();return}
 navigator.clipboard.writeText(t).then(()=>say('smsg','Backup copied. Paste it somewhere safe.'),fail);
}
async function restore(){
 let d;try{d=JSON.parse($('rtext').value)}catch(e){say('smsg',"That doesn't look like a backup.");return}
 const orders=Array.isArray(d&&d.orders)?d.orders.filter(o=>o&&typeof o.code==='string'&&norm(o.code).length===8).map(o=>({...o,code:norm(o.code),stage:sg(o.stage)})):null;
 if(!orders){say('smsg',"That doesn't look like a backup.");return}
 await guarded('smsg',()=>persist(orders,{rebuild:true,note:`Restored ${orders.length} orders from backup.`}));
}

root.addEventListener('submit',e=>{
 e.preventDefault();const id=e.target.id;
 if(id==='look')lookup();else if(id==='login')login();else if(id==='ord')saveOrder();else if(id==='sform')saveSettings();else if(id==='pform')changePass();
});
root.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return;
 const id=b.id;
 if(id==='toAdmin'){view=A?'admin':'login';render()}
 else if(id==='back'){view='client';render()}
 else if(id==='lock'){A=null;sha=null;try{sessionStorage.removeItem('pbt')}catch(x){}view='client';render()}
 else if(id==='new'){editing={};delArm=false;view='edit';render()}
 else if(id==='settings'){view='settings';render()}
 else if(id==='cancel'||id==='sback'){view='admin';flash='';render()}
 else if(id==='del')delOrder();
 else if(id==='bcopy')copyBackup();
 else if(id==='rbtn')restore();
 else if(id==='ccopy'){const t=b.dataset.no;navigator.clipboard?.writeText(t).then(()=>{b.textContent='Copied!'},()=>{})}
 else if(b.dataset.stage!==undefined){stageFilter=stageFilter===+b.dataset.stage?null:+b.dataset.stage;applyFilter();root.querySelectorAll('[data-stage]').forEach(x=>x.classList.toggle('on',+x.dataset.stage===stageFilter))}
 else if(b.dataset.next)nextStage(b.dataset.next);
 else if(b.dataset.edit){editing=A.orders.find(o=>o.code===b.dataset.edit)||{};delArm=false;view='edit';render()}
 else if(b.dataset.copy)copyMsg(b.dataset.copy);
});
root.addEventListener('input',e=>{if(e.target.id==='q')applyFilter()});

render();
loaded.then(()=>checkOwnerHash()).catch(()=>{});
loaded.then(async()=>{
 try{const s=JSON.parse(sessionStorage.getItem('pbt')||'null');
  if(s&&s.k&&S.admin){await unlockWith(unb64(s.k));view='admin';render()}
 }catch(e){}
}).catch(()=>say('lookmsg','Tracking is temporarily unavailable. Please try again later.'));
}
