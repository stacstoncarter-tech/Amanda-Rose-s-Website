(function(){
'use strict';
const $=id=>document.getElementById(id), session=window.RoseAdminSession, config=window.ROSE_SUPABASE;
let token='', data={campaigns:[],tasks:[],agents:[],events:[],settings:{},gates:new Map(),gateError:''}, loading=false, searchRevision=0, searchTimer, artworkUrls=[];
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
// Readiness is always the live database answer; a missing or failed gate is never shown as ready.
async function gateStatus(ids){if(!ids.length)return {gates:new Map(),gateError:''};try{const rows=await rpc('publication_queue',{p_campaigns:ids});return {gates:new Map((rows||[]).map(g=>[g.campaign_id,g])),gateError:''}}catch(e){return {gates:new Map(),gateError:'Publication gate unavailable: '+e.message}}}
const releaseArtwork=()=>{artworkUrls.forEach(u=>URL.revokeObjectURL(u));artworkUrls=[]};
async function artwork(path){const s=await session.ensure();if(!s)throw Error('Sign in to continue');const r=await fetch(config.url+'/storage/v1/object/authenticated/rose-executive-assets/'+path.split('/').map(encodeURIComponent).join('/'),{cache:'no-store',headers:{apikey:config.key,Authorization:'Bearer '+s.access_token}});if(!r.ok)throw Error('Private artwork could not be loaded ('+r.status+')');const url=URL.createObjectURL(await r.blob());artworkUrls.push(url);return url}
const states={ready:'Evidence approved',on_hold:'Approved · held by an administrator',review_required:'Combined review required',review_outdated:'Evidence changed · review again',rejected:'Review rejected',incomplete:'Evidence incomplete',unknown:'Unknown campaign'};
const needs={campaign:'Active campaign',product:'Current product details',creative:'Creative brief',copy:'Campaign copy',product_unavailable:'An available product (this one expired, ended or was withdrawn)',affiliate:'Verified ShopMy link',image:'Reviewed private artwork',evidence:'Evidence records no longer match; attach them again'};
const checks={product_accuracy:'The artwork matches the exact product, color and details',authorized_likeness:'The likeness reference is authorized for this use',claims_and_disclosure:'The caption makes no false claims and discloses affiliate and AI use',affiliate_attribution:'The ShopMy link opens this product and credits Amanda'};
const holds={not_published:'still a draft in Shop Manager',scheduled:'scheduled for later',unavailable:'expired or ended',not_ready:'not approved'};
function field(label,value,link){const p=text('p','');p.append(text('strong',label+': '));if(link&&/^https:\/\//i.test(value||'')){const a=text('a',value);a.href=value;a.target='_blank';a.rel='noopener noreferrer';p.append(a)}else p.append(document.createTextNode(value||'None'));return p}
function gatePanel(c){
 const g=data.gates.get(c.id),box=text('section','','gate');box.append(text('h4','Publication readiness'));
 if(!g){box.append(text('p',data.gateError||'Readiness has not been verified.','muted'));return box}
 box.append(pill(states[g.state]||g.state,g.ready===true,g.ready!==true));
 // Approval and release are different: only the live releasable flag means the product is public now.
 if(g.ready===true)box.append(document.createTextNode(' '),g.releasable===true?pill('Releasable now',true):pill('Not releasable: '+((g.release_blockers||[]).map(b=>holds[b]||b).join(', ')||'not confirmed'),false,true));
 if(g.missing?.length){const ul=document.createElement('ul');g.missing.forEach(m=>ul.append(text('li',needs[m]||m)));box.append(text('p','Still needed:','muted'),ul)}
 if(g.missing?.some(m=>m==='product'||m==='campaign')){
  const again=text('div','','reassign'),b=text('button','Assign to executive again'),p=text('p',(g.missing.includes('campaign')?'This campaign was closed.':'The product changed after this campaign was prepared.')+' Assign it again to use the current product details. The previous artwork and ShopMy evidence will not carry over: add both again in ');
  const link=text('a','Creative Production');link.href='executive-creative.html';p.append(link,document.createTextNode(', then complete a new review.'));b.type='button';
  b.onclick=()=>perform(async()=>{await rpc('enqueue',{p_product:c.product_id});await rpc('tick');say('Assigned again. Now add the artwork and ShopMy evidence in Creative Production.')});
  again.append(p,b);box.append(again)}
 if(g.review)box.append(text('p','Last review: '+g.review.decision+' · '+date(g.review.created_at)+(g.review.matches?'':' · no longer matches')+' · '+g.review.evidence,'muted'));
 if(g.ready)box.append(text('p','Not published. Website handoff needs owner decisions on public artwork hosting and where the affiliate link appears.','muted'));
 const v=g.preview;if(!v||!g.fingerprint)return box;
 const d=document.createElement('details');d.append(text('summary','Review exact campaign evidence'),field('Product',v.name),field('Retailer link (unchanged)',v.retailer_url,true),field('ShopMy link',v.affiliate_url,true),field('Caption',v.caption));
 const form=text('form','','review'),load=text('button','Load private artwork','secondary'),img=document.createElement('img');load.type='button';img.alt='Private campaign artwork under review';img.hidden=true;
 const approve=text('button','Approve campaign'),reject=text('button','Reject','secondary');approve.type=reject.type='button';approve.disabled=true;
 load.onclick=async()=>{load.disabled=true;try{img.src=await artwork(v.artwork_path);await img.decode();img.hidden=false;approve.disabled=false}catch(e){say(e.message);load.disabled=false}};
 form.append(load,img);const boxes={};
 for(const [k,label] of Object.entries(checks)){const l=text('label','','exec-check'),i=document.createElement('input');i.type='checkbox';i.name=k;boxes[k]=i;l.append(i,document.createTextNode(label));form.append(l)}
 const l=text('label','What did you check?'),note=document.createElement('textarea');note.name='evidence';note.minLength=20;note.maxLength=1500;l.append(note);
 const send=decision=>perform(async()=>{if(note.value.trim().length<20)throw Error('Describe the review in at least 20 characters');if(decision==='approved'&&!Object.values(boxes).every(b=>b.checked))throw Error('Confirm every check before approving');
  const result=await rpc('review_campaign',{p_campaign:c.id,p_fingerprint:g.fingerprint,p_decision:decision,p_checks:Object.fromEntries(Object.entries(boxes).map(([k,b])=>[k,b.checked])),p_evidence:note.value.trim()});
  if(decision==='approved'&&result?.ready!==true)throw Error('Approval was not confirmed. Refresh and check the campaign.');say(decision==='approved'?'Campaign approved. Nothing was published.':'Campaign rejected.')});
 form.onsubmit=e=>e.preventDefault();approve.onclick=()=>send('approved');reject.onclick=()=>send('rejected');
 const actions=text('div','','actions');actions.append(approve,reject);form.append(l,actions);d.append(form);box.append(d);return box
}
async function authorize(){const s=await session.ensure();token=s?.access_token||'';$('auth').hidden=!!s;$('workspace').hidden=!s;$('mode').textContent=s?'Standing authorization':'Sign in required';return !!s}
async function productSearch(){const seq=++searchRevision;const query=$('search').value.trim();const s=await session.ensure();if(!s)return;token=s.access_token;
 const {rows}=await window.RoseShopApi.page({products:true,search:query,limit:50},{token});if(seq!==searchRevision)return;
 $('product').replaceChildren(new Option(rows.length?'Choose a product':'No matching products',''),...rows.map(p=>new Option(p.name+' · '+p.status,p.id)));
}
function render(){
 releaseArtwork();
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
 const ready=data.gates.get(c.id)?.ready===true,label=c.status==='ready'&&!ready?'unverified':ready&&c.status!=='archived'?'ready':c.status;head.append(title,pill(label,label==='ready',['blocked','archived','unverified'].includes(label)));item.append(head,text('p','Product '+c.product_id+' · '+date(c.created_at),'muted'),gatePanel(c));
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
 data={settings:settings[0],campaigns,agents,events,tasks,...await gateStatus(ids)};render()
}
async function perform(fn){if(loading)return;loading=true;say('Working…');try{if(!await authorize())throw Error('Sign in to continue');await fn();await refresh();if($('status').textContent==='Working…')say('Updated and verified.')}catch(e){say(e.message)}finally{loading=false}}
$('login').onsubmit=async e=>{e.preventDefault();try{await session.signIn($('email').value,$('password').value);$('password').value='';await refresh();await productSearch();say('Signed in.')}catch(err){say(err.message)}};
$('logout').onclick=async()=>{await session.signOut();token='';releaseArtwork();$('campaigns').replaceChildren();data={campaigns:[],tasks:[],agents:[],events:[],settings:{},gates:new Map(),gateError:''};await authorize();say('Signed out.')};
$('run').onclick=()=>perform(async()=>{const result=await rpc('tick');say('Executive: '+result.status+' · '+(result.enqueued||0)+' enqueued · '+(result.processed||0)+' processed'+(result.failed?' · '+result.failed+' failed; see recent activity':''))});
$('pause').onclick=()=>perform(async()=>{const paused=!data.settings.paused;await request('rose_exec_settings?id=eq.true','PATCH',{paused},'return=representation');say(paused?'Automatic processing paused.':'Automatic processing resumed.')});
$('refresh').onclick=()=>perform(async()=>{await productSearch()});
$('enqueue').onsubmit=e=>{e.preventDefault();perform(async()=>{const product=$('product').value;if(!product)throw Error('Select a product');const campaign=await rpc('enqueue',{p_product:product});const result=await rpc('tick');say('Campaign '+campaign+' assigned · '+result.status)})};
$('register').onsubmit=e=>{e.preventDefault();perform(async()=>{await rpc('register',{p_id:$('agent-id').value,p_capability:$('capability').value,p_title:$('agent-title').value,p_mission:$('agent-mission').value});$('register').reset();say('Specialist registered.')})};
$('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>productSearch().catch(e=>say(e.message)),250)};
(async()=>{try{if(await authorize()){await refresh();await productSearch()}}catch(e){say(e.message)}})();
})();
