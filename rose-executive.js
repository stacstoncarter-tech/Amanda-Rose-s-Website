(function(){
'use strict';
const $=id=>document.getElementById(id), session=window.RoseAdminSession, config=window.ROSE_SUPABASE;
let token='', data={campaigns:[],tasks:[],agents:[],events:[],settings:{}}, loading=false, searchRevision=0, searchTimer;
const text=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value==null?'':String(value);if(cls)n.className=cls;return n};
const pill=(value,good=false,warn=false)=>text('span',value,'pill'+(good?' good':warn?' warning':''));
const date=value=>value?new Date(value).toLocaleString():'Not run yet';
const say=(message)=>{$('status').textContent=message||''};
const names={creative:'Creative direction',copy:'Campaign copy',affiliate:'Affiliate link',image:'Image production',quality:'Quality review',distribution:'Distribution'};
async function request(path,method='GET',body,prefer){
 if(!token)throw Error('Administrator session required');
 const r=await fetch(config.url+'/rest/v1/'+path,{method,cache:'no-store',headers:{apikey:config.key,Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{}),...(prefer?{Prefer:prefer}:{})},body:body?JSON.stringify(body):undefined});
 const payload=await r.json().catch(()=>null);if(!r.ok)throw Error(payload?.message||'Executive request failed ('+r.status+')');return payload;
}
async function rpc(name,body={}){return request('rpc/rose_exec_'+name,'POST',body)}
async function authorize(){const s=await session.ensure();token=s?.access_token||'';$('auth').hidden=!!s;$('workspace').hidden=!s;$('mode').textContent=s?'Standing authorization':'Sign in required';return !!s}
async function productSearch(){const seq=++searchRevision;const query=$('search').value.trim();const s=await session.ensure();if(!s)return;token=s.access_token;
 const {rows}=await window.RoseShopApi.page({products:true,search:query,limit:50},{token});if(seq!==searchRevision)return;
 $('product').replaceChildren(new Option(rows.length?'Choose a product':'No matching products',''),...rows.map(p=>new Option(p.name+' · '+p.status,p.id)));
}
function render(){
 const {campaigns,tasks,agents,events,settings}=data;
 $('mode').textContent=settings.paused?'Paused':'Autopilot active';$('mode').className='pill '+(settings.paused?'warning':'good');
 $('last-tick').textContent='Last executive run: '+date(settings.last_tick);
 $('pause').textContent=settings.paused?'Resume':'Pause';$('run').disabled=!!settings.paused;
 $('mission').textContent=settings.mission||'Executive charter unavailable';
 $('limits').textContent='Additional paid-service budget: $'+(Number(settings.additional_budget_cents||0)/100).toFixed(2)+' · No routine approvals required.';
 $('count-campaigns').textContent=campaigns.length+ (campaigns.length===50?'+':'');
 $('count-agents').textContent=agents.filter(a=>a.active).length;
 $('count-done').textContent=tasks.filter(t=>t.status==='done').length;
 $('count-blocked').textContent=tasks.filter(t=>t.status==='blocked').length;
 const queue=$('campaigns');queue.replaceChildren();
 if(!campaigns.length)queue.append(text('p','No campaigns yet. Save a new product or select an existing catalog product.','muted'));
 for(const c of campaigns){const item=text('article','','item'),head=text('div','','itemhead'),title=text('h3',c.product?.name||c.product_id);
 head.append(title,pill(c.status,c.status==='ready',c.status==='blocked'||c.status==='archived'));item.append(head,text('p','Product '+c.product_id+' · '+date(c.created_at),'muted'));
 const detail=document.createElement('details');detail.append(text('summary','Campaign tasks & evidence'));
 for(const t of tasks.filter(t=>t.campaign_id===c.id)){const task=text('div','','task'),h=text('div','','itemhead');h.append(text('strong',names[t.kind]||t.kind),pill(t.status,t.status==='done',t.status==='blocked'));task.append(h,text('p',t.reason||'Queued','muted'));if(t.output?.shots){const list=document.createElement('ul');t.output.shots.forEach(s=>list.append(text('li',s)));task.append(list,text('p',t.output.requirements,'muted'))}if(t.output?.caption)task.append(text('p',t.output.caption));if(t.output?.url)task.append(text('p',t.output.url));if(t.output?.evidence)task.append(text('p','Evidence: '+t.output.evidence,'muted'));detail.append(task)}
 item.append(detail);queue.append(item)}
 const registry=$('agents');registry.replaceChildren();for(const a of agents){const r=text('article','','item'),h=text('div','','itemhead');h.append(text('h3',a.title),pill(a.active?'Active':'Inactive',a.active));r.append(h,text('p',a.mission,'muted'));if(a.id!=='executive'){const b=text('button',a.active?'Retire':'Reactivate','secondary');b.type='button';b.onclick=()=>perform(async()=>{await request('rose_exec_agents?id=eq.'+encodeURIComponent(a.id),'PATCH',{active:!a.active},'return=representation');say('Agent updated. Executive will fill required roles automatically.')});r.append(b)}registry.append(r)}
 const logs=$('events');logs.replaceChildren();if(!events.length)logs.append(text('p','No activity yet.','muted'));for(const e of events){const r=text('article','','item'),h=text('div','','itemhead');h.append(text('strong',e.event.replaceAll('_',' ')),text('span',date(e.created_at),'muted'));r.append(h,text('p',e.detail));logs.append(r)}
}
async function refresh(){if(!await authorize())return;const [settings,campaigns,agents,events]=await Promise.all([
 request('rose_exec_settings?id=eq.true&select=*'),request('rose_exec_campaigns?select=*&order=created_at.desc&limit=50'),
 request('rose_exec_agents?select=*&order=created_at.asc&limit=100'),request('rose_exec_events?select=*&order=created_at.desc&limit=30')]);
 if(!settings.length)throw Error('Executive database is not installed or this account is not authorized');
 const ids=campaigns.map(c=>c.id);const tasks=ids.length?await request('rose_exec_tasks?select=*&campaign_id=in.('+ids.join(',')+')&order=updated_at.asc&limit=300'):[];
 data={settings:settings[0],campaigns,agents,events,tasks};render()
}
async function perform(fn){if(loading)return;loading=true;say('Working…');try{if(!await authorize())throw Error('Sign in to continue');await fn();await refresh();if($('status').textContent==='Working…')say('Updated and verified.')}catch(e){say(e.message)}finally{loading=false}}
$('login').onsubmit=async e=>{e.preventDefault();try{await session.signIn($('email').value,$('password').value);$('password').value='';await refresh();await productSearch();say('Signed in.')}catch(err){say(err.message)}};
$('logout').onclick=async()=>{await session.signOut();token='';data={campaigns:[],tasks:[],agents:[],events:[],settings:{}};await authorize();say('Signed out.')};
$('run').onclick=()=>perform(async()=>{const result=await rpc('tick');say('Executive: '+result.status+' · '+(result.enqueued||0)+' enqueued · '+(result.processed||0)+' processed')});
$('pause').onclick=()=>perform(async()=>{const paused=!data.settings.paused;await request('rose_exec_settings?id=eq.true','PATCH',{paused},'return=representation');say(paused?'Automatic processing paused.':'Automatic processing resumed.')});
$('refresh').onclick=()=>perform(async()=>{await productSearch()});
$('enqueue').onsubmit=e=>{e.preventDefault();perform(async()=>{const product=$('product').value;if(!product)throw Error('Select a product');const campaign=await rpc('enqueue',{p_product:product});const result=await rpc('tick');say('Campaign '+campaign+' assigned · '+result.status)})};
$('register').onsubmit=e=>{e.preventDefault();perform(async()=>{await rpc('register',{p_id:$('agent-id').value,p_capability:$('capability').value,p_title:$('agent-title').value,p_mission:$('agent-mission').value});$('register').reset();say('Specialist registered.')})};
$('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>productSearch().catch(e=>say(e.message)),250)};
(async()=>{try{if(await authorize()){await refresh();await productSearch()}}catch(e){say(e.message)}})();
})();
