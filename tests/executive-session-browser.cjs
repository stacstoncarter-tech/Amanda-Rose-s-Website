// Session, privacy and recovery behaviour across real browser tabs, against a stateful fake backend.
// ROOT=<dir> runs the same checks against another checkout.
const {launch,isApi,fileList,assetRows,noPeople,variant}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.ROOT||path.join(__dirname,'..')),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),KEY='rose_admin_session_v1',C1='123e4567-e89b-12d3-a456-426614174001',C2='123e4567-e89b-12d3-a456-426614174002',REV='2026-12-20T12:00:00Z',NOTE='Synthetic provenance note for tests';
let browser,base,png,jpeg,failures=[],passed=0;

async function setup({locks=true,viewport,skew=0,life=3600}={}){
 const context=await browser.newContext({viewport:viewport||{width:1280,height:900}});if(!locks)await context.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
 const b={context,access:{},refresh:{},n:0,hold:{},gates:null,reviews:[],settings:{id:true,paused:false,mission:'PRIVATE charter',additional_budget_cents:0},agents:[{id:'executive',title:'Executive',active:true,mission:'PRIVATE coordination'},{id:'helper',title:'Helper',active:true,mission:'PRIVATE help'}],admins:new Set(['one','two']),fault:{},delay:{},log:[],objects:new Map(),assets:[],offers:[],
  campaigns:[C1,C2].map((id,i)=>({id,status:'blocked',product:{name:i?'Second Coat':'QA Dress',url:'https://example.com/'+i,source_updated_at:REV}})),tasks:[]};
 for(const c of [C1,C2])for(const kind of ['creative','copy','affiliate','image','quality','distribution'])b.tasks.push({campaign_id:c,kind,status:'blocked',reason:'Waiting on '+kind,output:{}});
 b.life=life;b.ends={};b.issue=uid=>{const n=++b.n;b.access['A'+n]=uid;b.refresh['R'+n]=uid;b.ends['A'+n]=Date.now()+b.life*1000;return {access_token:'A'+n,refresh_token:'R'+n,expires_in:b.life,expires_at:Math.floor(Date.now()/1000)+b.life}};
 b.expire=()=>{for(const k in b.ends)b.ends[k]=0};
 b.count=name=>b.log.filter(x=>x.name===name).length;
 await context.route(isApi,async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname,method=req.method(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*','content-range':'*/0'};
  const send=(v,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(v)}).catch(()=>{}).then(()=>held?.());let held;
  if(method==='OPTIONS')return send(null);
  const name=p.endsWith('/token')?u.searchParams.get('grant_type'):p.includes('/storage/')?p.includes('/object/list/')?'list':{POST:'put',DELETE:'delete',GET:'get'}[method]:p.split('/').pop(),token=(req.headers().authorization||'').replace('Bearer ',''),uid=b.ends[token]>Date.now()?b.access[token]:undefined;
  b.log.push({name,token,method,uid});if(b.hold[name]){const h=b.hold[name];h.caught();await h.until;held=h.replied}
  const queue=b.fault[name],fault=Array.isArray(queue)?queue.shift():queue;
  if(fault==='hang')return;if(fault==='offline')return route.abort('failed');if(typeof fault==='number')return send({message:'fault '+fault},fault);if(fault?.message)return send(fault,400);
  const ok=async(v,status)=>{if(b.delay[name])await sleep(b.delay[name]);if(fault==='lost')return route.abort('failed');return send(v,status)},body=()=>req.postDataJSON();
  if(name==='refresh_token'){const who=b.refresh[body().refresh_token];if(!who)return ok({msg:'Already used'},400);delete b.refresh[body().refresh_token];const slow=b.slowFirst;b.slowFirst=0;const issued=b.issue(who);if(slow)await sleep(slow);return ok(issued)}
  if(name==='password'){const who={'one@x.test':'one','two@x.test':'two','no@x.test':'nobody'}[body().email];return who&&body().password==='pw'?ok(b.issue(who)):ok({msg:'Invalid login credentials'},400)}
  if(name==='logout')return ok({});
  if(!uid)return ok({message:'JWT expired'},name==='user'?403:401);
  if(name==='user')return ok({id:uid,email:uid+'@x.test'});
  if(name==='shop_admins')return ok(b.admins.has(uid)?[{user_id:uid}]:[]);
  if(!b.admins.has(uid))return ok([]);
  if(p.includes('/rose-campaign-public/')){if(name==='delete')b.problems=[];return ok({})}
  if(name==='rose_exec_release_problems')return ok({files:b.problems||[],next:null});
  if(name==='rose_exec_release_prepare')return ok({release_id:'r1',state:'preparing',source_path:'campaigns/art.png',public_path:'d'.repeat(64)+'.png',size:png.length,mimetype:'image/png'});
  if(name==='rose_exec_release_publish')return ok({state:'live',replaced:[]});if(name==='rose_exec_release_takedown')return ok({state:'down',public_path:'e'.repeat(64)+'.png'});
  if(name==='list')return ok(fileList([...b.objects].map(([k,o])=>[k,o.body])));
  if(p.includes('/storage/')){const key=decodeURIComponent(p.split('rose-executive-assets/')[1]);
   if(name==='put'){if(b.objects.has(key))return ok({statusCode:'409',error:'Duplicate',message:'exists'},400);b.objects.set(key,{body:req.postDataBuffer(),type:req.headers()['content-type']});return ok({})}
   if(name==='delete'){if(b.assets.some(a=>a.object_path===key))return ok({message:'Object not found'},400);b.objects.delete(key);return ok({})}
   const o=b.objects.get(key);return route.fulfill({status:200,headers,contentType:o.type,body:o.body}).catch(()=>{})}
  const none=require('./executive-no-library.cjs')(new URL(req.url()));if(none)return ok(none,404);
  if(name==='rose_exec_register_asset'){const j=body(),known=b.assets.find(a=>a.object_path===j.p_path);if(known)return ok(known.id);b.asset(j.p_kind,j.p_campaign,j.p_note,j.p_path);return ok('id')}
  if(name==='rose_exec_set_image_type'){const j=body();(b.assets.find(a=>a.id===j.p_asset)||b.assets.at(-1)).image_type=j.p_type;return ok(j.p_type)}
  if(name==='rose_exec_attach_asset'){const j=body();Object.assign(b.tasks.find(t=>t.campaign_id===j.p_campaign&&t.kind==='image'),{status:'done',output:{asset_id:j.p_asset,evidence:j.p_evidence}});return ok(null)}
  if(name==='rose_exec_campaigns')return ok(b.campaigns);if(name==='rose_exec_assets'){const old=noPeople(new URL(req.url()));if(old)return ok(old,400)}if(name==='rose_exec_assets')return ok(assetRows(b.assets,u));if(name==='rose_exec_tasks')return ok(b.tasks);
  if(name==='rose_exec_publication_queue')return b.gates?ok(body().p_campaigns.map(id=>b.gates[id]||{campaign_id:id,ready:false,approved:false,state:'incomplete',missing:['image']})):ok({code:'PGRST202',message:'Could not find the function'},404);
  if(name==='rose_exec_settings'){if(method==='PATCH')Object.assign(b.settings,body());return ok([b.settings])}
  if(name==='rose_exec_agents'){if(method==='PATCH')Object.assign(b.agents[1],body());return ok(b.agents)}
  if(name==='rose_exec_events')return ok([{event:'note',detail:'PRIVATE activity',created_at:REV}]);
  if(name==='rose_exec_review_campaign'){b.reviews.push({uid,...body()});return ok({ready:true})}
  if(name==='rose_exec_tick')return ok({status:'ran'});if(name==='rose_exec_enqueue')return ok(C1);if(name==='rose_exec_register')return ok('x');
  if(name==='rose_offer_catalog')return ok([{id:'p1',name:'QA Dress catalog',status:'draft'}]);
  if(name==='rose_find_offer_url')return ok([]);
  if(name==='shopping_offers'){if(method==='POST'){const o={...body(),id:'o'+(b.offers.length+1)};b.offers.push(o);return ok([o])}const id=u.searchParams.get('id');return ok(id?b.offers.filter(o=>'eq.'+o.id===id):[])}
  if(name==='creator_content')return ok([]);
  return route.fallback();
 });
 await context.route('**/api/product-preview',async route=>{await sleep(b.delay.preview||0);await route.fulfill({json:{name:'typed late import',brand:'Brand'}}).catch(()=>{})});
 b.asset=(kind,campaign,note,object_path=(campaign?'campaigns/':'references/')+b.assets.length+'.png')=>{b.assets.push({id:'id'+(b.assets.length+1),object_path,kind,campaign_id:campaign,reference_id:campaign?'id1':null,source_note:note,image_type:campaign?'ai':null,source_revision:campaign?REV:null,created_at:REV});if(!b.objects.has(object_path))b.objects.set(object_path,{body:campaign?png:variant(png,'likeness'),type:'image/png'})};
 b.asset('likeness',null,'PRIVATE LIKENESS NOTE');
 b.page=async(name='executive-creative.html',signedIn=true,age=3600000)=>{const page=await context.newPage();if(skew)await page.clock.install({time:Date.now()+skew});page.errors=[];page.on('pageerror',e=>page.errors.push(e.message));page.on('dialog',d=>d.accept());if(signedIn){await page.goto(base+'rose-executive.css');await page.evaluate(([k,v])=>localStorage.setItem(k,v),[KEY,JSON.stringify({...b.issue('one'),expires_at:Date.now()+age,email:'one@x.test'})])}await page.goto(base+name);return page};
 return b;
}
const stored=page=>page.evaluate(k=>localStorage.getItem(k),KEY),open=page=>page.locator('#workspace').waitFor({timeout:6000}),shut=page=>page.locator('#workspace').waitFor({state:'hidden',timeout:6000});
const says=(page,text,timeout=6000)=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),text,{timeout}).catch(async()=>{throw Error('Expected "'+text+'", saw "'+await page.locator('#status').textContent()+'"')});
const signIn=async(page,email='one@x.test',password='pw')=>{const more=page.locator('#password-access:not([open]) summary');if(await more.count())await more.click();await page.fill('#email',email);await page.fill('#password',password);await page.click('#login button')};
const file=(name,buffer=png,mimeType='image/png')=>({name,mimeType,buffer});
const artwork=async(page,f=file('a.png'),note=NOTE)=>{await page.check('#people [value=amanda]');await page.check('#child [value=no]');await page.selectOption('#likeness','id1');await page.setInputFiles('#image-file',f);await page.fill('#image-note',note);await page.check('#image-type [value=ai]');await page.click('#image-form button')};
const signOutElsewhere=async b=>{const page=await b.context.newPage();await page.goto(base+'rose-executive.css');await page.addScriptTag({url:base+'rose-supabase.js'});await page.addScriptTag({url:base+'rose-admin-session.js'});await page.evaluate(()=>window.RoseAdminSession.signOut());await page.close()};
const noPrivateText=async page=>{const text=await page.evaluate(()=>document.body.textContent+[...document.querySelectorAll('#workspace input,#workspace textarea')].map(n=>n.type==='file'?'':n.value).join(' '));for(const secret of ['PRIVATE','QA Dress','Waiting on','typed'])assert(!text.includes(secret),'left in page: '+secret);assert.equal(await page.locator('#preview[src]').count(),0)};

const checks=[],check=(name,options,run)=>checks.push({name,options:run?options:{},run:run||options});
// Stalled tabs (M1)
check('a stalled tab does not block other tabs or password sign-in',async b=>{b.fault.user=['hang'];await b.page();const other=await b.page('executive-creative.html',false);await open(other);const shop=await b.page('offer-editor.html',false);await open(shop)});
check('a suspended tab holding the lock: bounded wait, no access, password works',async b=>{
 const holder=await b.context.newPage();await holder.goto(base+'rose-executive.css');await holder.evaluate(k=>{navigator.locks.request(k,()=>new Promise(()=>{}))},KEY);
 const page=await b.page('executive-creative.html',true,-1),second=await b.page('executive-creative.html',false);
 await says(page,'session was kept',11000);assert(!await page.locator('#workspace').isVisible());assert(await stored(page));assert.equal(b.count('refresh_token'),0);
 await signIn(second);await open(second);
});
check('password sign-in is not held up by a stalled check of the old session',async b=>{b.fault.user=['hang'];const page=await b.page();await signIn(page);await open(page)});
check('a stalled request times out as a temporary failure',async b=>{b.fault.user='hang';const page=await b.page();await says(page,'session was kept',15000);assert(await stored(page));assert(!await page.locator('#workspace').isVisible())});
// Messages beside the control used (M2)
for(const width of [320,390,810,1440])check('save results are on screen at '+width+'px',{viewport:{width,height:844}},async(b)=>{
 const page=await b.page();await open(page);await page.locator('#references article').waitFor();
 const seen=async(text,button)=>{await says(page,text);await sleep(150);const r=await page.evaluate(([text,button])=>{const visible=[...document.querySelectorAll('main p')].filter(n=>n.textContent.includes(text)&&n.offsetParent&&n.getBoundingClientRect().width>40).map(n=>n.getBoundingClientRect()).filter(r=>r.top>=0&&r.bottom<=innerHeight),at=document.querySelector(button).getBoundingClientRect();return {visible:visible.length,near:visible.some(r=>Math.abs(r.top-at.bottom)<80),announced:[...document.querySelectorAll('[aria-live],[role=status],[role=alert]')].filter(n=>n.textContent.includes(text)).length,exposed:[...document.querySelectorAll('main p')].filter(n=>n.textContent.includes(text)&&!n.closest('[aria-hidden=true]')).length}},[text,button]);assert.deepEqual(r,{visible:1,near:true,announced:1,exposed:1})};
 await page.setInputFiles('#reference-file',file('bad.png',Buffer.from('no')));await page.fill('#reference-note',NOTE);await page.check('#reference-confirm');await page.click('#reference-form button');await seen('“bad.png” was not saved','#reference-form button');if(process.env.SHOT_DIR)await page.screenshot({path:path.join(process.env.SHOT_DIR,'message-'+width+'.png')});
 // The saved picture opens by itself, and the message is with it.
 await artwork(page);await page.locator('#attach-form').waitFor();await sleep(900);await seen('Image stored privately','#viewer-title');
});
// Sign-out elsewhere (M3)
check('sign-out in another tab removes the open private image and typed text',async b=>{b.asset('campaign_image',C1,'PRIVATE ARTWORK NOTE');const page=await b.page();await page.locator('#artwork button').click();await page.locator('#viewer').waitFor();await page.fill('#image-evidence','typed evidence');await page.fill('#affiliate-note','typed note');await signOutElsewhere(b);await shut(page);assert(!await page.locator('#viewer').isVisible());await noPrivateText(page)});
check('returning from the background or back/forward cache rechecks access',async b=>{for(const event of ['pageshow','visibilitychange']){const page=await b.page();await page.locator('#references button').click();await page.locator('#viewer').waitFor();b.admins.delete('one');await page.evaluate(e=>e==='pageshow'?window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})):document.dispatchEvent(new Event(e)),event);await shut(page);await noPrivateText(page);b.admins.add('one');await page.close()}});
check('download checks access first',async b=>{const page=await b.page();let downloads=0;page.on('download',()=>downloads++);await page.locator('#references button').click();await page.locator('#viewer').waitFor();await page.click('#download');await sleep(500);assert.equal(downloads,1);b.admins.delete('one');await page.click('#download');await shut(page);await sleep(300);assert.equal(downloads,1)});
for(const [name,field] of [['offer-editor.html','#offer-form [name=name]'],['content-editor.html','#content-form [name=title]']]){
 check(name+' stops and clears after a sign-out elsewhere',async b=>{const page=await b.page(name);await open(page);await page.fill(field,'typed product');await sleep(300);await signOutElsewhere(b);await shut(page);assert.equal(await page.inputValue(field),'');const before=b.log.length;await page.evaluate(()=>document.querySelector('#refresh').click());await sleep(300);assert.equal(b.log.length,before)});
 // Expiry (M5)
 check(name+' keeps typed input through expiry for the same administrator only',async b=>{
  for(const [email,expected] of [['one@x.test','typed product'],['two@x.test','']]){const page=await b.page(name);await open(page);await sleep(200);await page.fill(field,'typed product');await page.evaluate(k=>{const s=JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify({...s,access_token:'gone',refresh_token:'gone',expires_at:1}))},KEY);await page.click('#save');await shut(page);assert.equal(await stored(page),null);await signIn(page,email);await open(page);assert.equal(await page.inputValue(field),expected);await page.click('#logout');await shut(page);assert.equal(await page.inputValue(field),'');await page.close()}
 });
 check(name+' never stores an unapproved account or drops a kept session on a failed sign-in',async b=>{const page=await b.page(name,false);await signIn(page,'no@x.test');await says(page,'dministrator access');assert.equal(await stored(page),null);b.fault.user=[503];const kept=await b.page(name);await sleep(400);assert(!await kept.locator('#workspace').isVisible());b.fault.password=['offline'];await signIn(kept);await sleep(400);assert(await stored(kept))});
}
check('Shop Manager saves the kept product after signing back in',async b=>{const page=await b.page('offer-editor.html');await open(page);await sleep(200);await page.fill('#offer-form [name=name]','typed product');await page.evaluate(k=>{localStorage.setItem(k,JSON.stringify({access_token:'gone',refresh_token:'gone',expires_at:1}))},KEY);await page.click('#save');await shut(page);assert.equal(b.offers.length,0);await signIn(page);await open(page);await says(page,'Securely connected');await page.click('#save');await says(page,'Draft saved and verified');assert.equal(b.offers[0].name,'typed product')});
// Sign out always works (M4)
check('sign out works during a stalled request',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.fault.rose_exec_campaigns='hang';await page.click('#refresh');await sleep(300);await page.click('#logout');await shut(page);assert.equal(await stored(page),null);await noPrivateText(page);b.fault={};await signIn(page);await open(page);await page.locator('#references article').waitFor()});
check('late replies after sign out do not repaint private data',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.delay={rose_exec_campaigns:700,rose_exec_assets:700,user:0};await page.click('#refresh');await sleep(300);await page.click('#logout');await sleep(1300);await noPrivateText(page);assert.equal(await page.locator('#status').textContent(),'Signed out.')});
// Session races and recovery
for(const slow of [0,500,1500])check('two tabs without locks, first reply '+slow+'ms late: both stay signed in',{locks:false},async b=>{b.slowFirst=slow;const page=await b.page('executive-creative.html',true,-1);const other=await b.page('executive-creative.html',false);for(const p of [page,other])await p.locator('#references article').waitFor({timeout:8000});assert(await stored(page))});
check('sign-out during a renewal without locks wins',{locks:false},async b=>{b.slowFirst=700;const page=await b.page('executive-creative.html',true,-1);await sleep(100);await signOutElsewhere(b);await sleep(1200);assert.equal(await stored(page),null);assert(!await page.locator('#workspace').isVisible())});
check('Try again restores access with notes and selections',async b=>{b.asset('campaign_image',C2,'PRIVATE ARTWORK NOTE');const page=await b.page();await page.locator('#references article').waitFor();await page.selectOption('#campaign',C2);await page.locator('#artwork button').click();await page.locator('#attach-form').waitFor();await page.fill('#image-evidence','typed evidence');await page.check('#people [value=amanda]');await page.check('#child [value=no]');await page.selectOption('#likeness','id1');await page.fill('#image-note',NOTE);b.fault.user=[503];await page.click('#refresh');await shut(page);assert(await page.evaluate(()=>!document.body.textContent.includes('PRIVATE')));await page.click('#retry');await open(page);await page.locator('#artwork article').waitFor();assert.equal(await page.inputValue('#image-note'),NOTE);assert.equal(await page.inputValue('#campaign'),C2);assert.equal(await page.inputValue('#likeness'),'id1');await page.locator('#artwork button').click();await page.locator('#attach-form').waitFor();assert.equal(await page.inputValue('#image-evidence'),'typed evidence')});
check('revoked administrator: nothing private stays in the page',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.admins.delete('one');await page.click('#refresh');await shut(page);await noPrivateText(page)});
// Intake
check('a wrong file ending is corrected, and a file that is no picture is refused',async b=>{const page=await b.page();await page.locator('#references article').waitFor();await artwork(page,file('x.png',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')));await says(page,'not a JPEG, PNG or WebP');assert.equal(b.count('put'),0);await artwork(page,file('x.png',jpeg));await says(page,'Image stored privately');assert.match(b.assets.at(-1).object_path,/\.jpeg$/);assert.equal(b.objects.get(b.assets.at(-1).object_path).type,'image/jpeg')});
check('a refused token mid-upload resumes without a second copy',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.fault.rose_exec_register_asset=[401];b.fault.delete=[401];await artwork(page);await says(page,'no longer accepted');assert.equal(await page.inputValue('#image-note'),NOTE);await page.click('#image-form button');await says(page,'Image stored privately');assert.equal(b.objects.size,2);assert.equal(b.assets.length,2)});
check('switching files after an unconfirmed upload leaves no orphan',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.fault.rose_exec_register_asset=[500,500];await artwork(page);await says(page,'press save again');await artwork(page,file('b.jpg',jpeg,'image/jpeg'));await says(page,'Image stored privately');assert.equal(b.objects.size,2);assert.equal(b.assets.length,2)});
check('a lost registration reply is not reported as a failure',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.fault.rose_exec_register_asset=['lost',{message:'Catalog revision changed'}];await artwork(page);await says(page,'Saved. An earlier attempt');assert.equal(b.count('delete'),0);assert.equal(b.assets.length,2)});
check('a note typed for the next campaign survives the previous save',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.delay.put=700;await artwork(page);await sleep(250);await page.selectOption('#campaign',C2);await page.fill('#image-note','For the second campaign');await page.fill('#affiliate-note','Also for the second');await says(page,'Image stored privately');await sleep(200);assert.equal(b.assets[1].campaign_id,C1);assert.equal(await page.inputValue('#campaign'),C2);assert.equal(await page.inputValue('#image-note'),'For the second campaign');assert.equal(await page.inputValue('#affiliate-note'),'Also for the second')});
check('blank notes are refused before uploading',async b=>{const page=await b.page();await page.locator('#references article').waitFor();await artwork(page,file('a.png'),' '.repeat(25));await says(page,'at least 20 characters');assert.equal(b.count('put'),0)});
check('the attach form closes when the product changes',async b=>{b.asset('campaign_image',C1,NOTE);const page=await b.page();await page.locator('#artwork button').click();await page.locator('#attach-form').waitFor();b.campaigns[0].product.source_updated_at='2026-12-21T00:00:00Z';await page.fill('#image-evidence',NOTE);await page.check('#image-confirm');b.fault.rose_exec_attach_asset=[{message:'Current campaign image not found'}];await page.click('#attach-form button');await says(page,'product changed');assert(!await page.locator('#attach-form').isVisible())});
for(const width of [320,390,810])check('long names fit and odd task output is tolerated at '+width+'px',{viewport:{width,height:844}},async b=>{b.campaigns[0].product.name='Supercalifragilistic'.repeat(6);b.campaigns[0].product.url=7;b.asset('campaign_image',C1,'https://example.com/'+'longtoken'.repeat(12));b.tasks[0].output={shots:'oops'};const page=await b.page();await page.locator('#artwork button').click();await page.locator('#viewer').waitFor();assert.equal(await page.locator('#handoff li').count(),6);assert(await page.evaluate(()=>document.documentElement.scrollWidth)<=width)});

// Device clocks (N1)
const H=3600000,storm=async(b,max,ms=4000)=>{const n=b.count('refresh_token');await sleep(ms);assert(b.count('refresh_token')-n<=max,(b.count('refresh_token')-n)+' refreshes')};
for(const [label,skew] of [['2 h slow',-2*H],['61 min slow',-61*60000],['59 min fast',59*60000],['61 min fast',61*60000],['2 h fast',2*H]]){
 check('clock '+label+': sign-in opens every tab without repeated renewals',{skew},async b=>{const page=await b.page('executive-creative.html',false);await signIn(page);await open(page);await open(await b.page('offer-editor.html',false));await open(await b.page('executive-creative.html',false));await storm(b,0);assert(b.count('refresh_token')<=1)});
 check('clock '+label+': an expired token is renewed once and then used',{skew},async b=>{const page=await b.page('executive-creative.html',false);await signIn(page);await open(page);const shop=await b.page('offer-editor.html',false);await open(shop);await sleep(300);b.expire();await page.click('#refresh');await says(page,'Done.');await shop.fill('#offer-form [name=name]','typed product');await shop.fill('#offer-form [name=url]','https://example.com/p');await shop.click('#save');await says(shop,'Draft saved');await storm(b,0,1500);assert.equal(b.count('refresh_token'),1)});
 check('clock '+label+': a session stored by the previous version still opens',{skew},async b=>{const page=await b.page();await open(page);await open(await b.page('offer-editor.html',false));await storm(b,0,2500);assert(b.count('refresh_token')<=1)});
}
for(const locks of [true,false])check('two tabs with a fast clock settle after one renewal'+(locks?'':' without locks'),{skew:2*H,locks},async b=>{await b.page('executive-creative.html',true);const second=await b.page('executive-creative.html',false);await open(second);await storm(b,0);assert(b.count('refresh_token')<=2)});
for(const life of [5,30,90])check('tokens lasting '+life+' s do not cause repeated renewals',{life},async b=>{const page=await b.page('executive-creative.html',false);await signIn(page);await open(page);await open(await b.page('executive-creative.html',false));await storm(b,life===5?3:0,6000);await page.click('#refresh');await says(page,'Done.')});
for(const jump of [-2*H,2*H])check('clock moving '+jump/H+' h mid-session',{skew:1000},async b=>{const page=await b.page('executive-creative.html',false);await signIn(page);await open(page);const second=await b.page('executive-creative.html',false);await open(second);for(const p of [page,second])await p.clock.setSystemTime(Date.now()+jump);b.expire();await page.click('#refresh');await says(page,'Done.');await second.click('#refresh');await says(second,'Done.');await storm(b,0,2000);assert(b.count('refresh_token')<=2)});
check('a token refused again after renewal ends the session',async b=>{const page=await b.page();await open(page);b.life=-1;b.expire();await page.click('#refresh');await shut(page);assert.equal(await stored(page),null);await storm(b,0,1500);assert.equal(b.count('refresh_token'),1)});
// Actions submitted before a sign-out (N2)
const again=async(b,page)=>{await page.click('#logout');await shut(page);b.delay={};await signIn(page);await open(page);await sleep(2200)};
check('an affiliate save submitted before sign-out never runs',async b=>{const page=await b.page();await open(page);await page.fill('#affiliate-url','https://shopmy.us/p/1');await page.fill('#affiliate-note',NOTE);await page.check('#affiliate-confirm');b.delay.user=1500;await page.click('#affiliate-form button');await sleep(200);await again(b,page);assert(!b.log.some(x=>x.name==='rose_exec_attach_affiliate'),'the save ran');assert(await page.locator('#refresh').isEnabled());await page.click('#refresh');await says(page,'Done.')});
check('an artwork upload submitted before sign-out never runs',async b=>{const page=await b.page();await open(page);await page.locator('#references article').waitFor();b.delay.user=1500;await artwork(page);await sleep(200);await again(b,page);assert.equal(b.count('put'),0)});
for(const [name,fields,table] of [['offer-editor.html',{'#offer-form [name=name]':'typed product','#offer-form [name=url]':'https://example.com/p'},'shopping_offers'],['content-editor.html',{'#content-form [name=title]':'typed post','#content-form [name=media_url]':'https://example.com/p'},'creator_content']])for(const stage of ['user','rose_find_offer_url'])if(stage==='user'||table==='shopping_offers')check(name+': a save waiting on '+stage+' at sign-out never runs',async b=>{const page=await b.page(name);await open(page);await sleep(300);for(const [f,v] of Object.entries(fields))await page.fill(f,v);if(stage==='user')await page.evaluate(k=>{const s=JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify({...s,access_token:'A0'}))},KEY);b.access.A0='one';b.ends.A0=Date.now()+H;b.delay[stage]=1500;await page.click('#save');await sleep(200);await again(b,page);assert(!b.log.some(x=>x.name===table&&x.method==='POST'),'the save ran')});
check('a batch import stops at sign-out instead of continuing under the next sign-in',async b=>{const page=await b.page('offer-editor.html');await open(page);await page.evaluate(()=>sessionStorage.setItem('rose-pending-batch-v1',JSON.stringify({received:Date.now(),items:['one','two','three'].map(n=>({capture:{version:1,name:'typed '+n,url:'https://example.com/'+n},category:'fashion',selected:true}))})));await page.reload();await open(page);await page.locator('#capture-batch').waitFor();b.delay.rose_find_offer_url=1500;await page.getByRole('button',{name:'Save selected as drafts'}).click();await sleep(300);assert.equal(b.count('rose_find_offer_url'),1);await again(b,page);await page.getByText('1 failed').waitFor({timeout:4000});assert(!b.log.some(x=>x.name==='shopping_offers'&&x.method==='POST'),'a save ran')});
// Entries for a campaign that disappears (N3)
check('entries for a vanished campaign are announced and never carried over',async b=>{const page=await b.page();await open(page);await page.fill('#image-note','typed for first');await page.setInputFiles('#image-file',file('a.png'));await page.fill('#affiliate-note','typed affiliate');const [first]=b.campaigns.splice(0,1);await page.click('#refresh');await says(page,'“QA Dress” is no longer available');assert.equal(await page.inputValue('#image-note'),'typed for first');await page.selectOption('#campaign',C2);await says(page,'were cleared');assert.deepEqual([await page.inputValue('#image-note'),await page.inputValue('#affiliate-note'),await page.evaluate(()=>document.querySelector('#image-file').files.length)],['','',0]);assert(first)});
check('entries return with a campaign that reappears',async b=>{const page=await b.page();await open(page);await page.fill('#image-note','typed for first');const [first]=b.campaigns.splice(0,1);await page.click('#refresh');await says(page,'no longer available');b.campaigns.unshift(first);await page.click('#refresh');await page.waitForFunction(id=>document.querySelector('#campaign').value===id,C1);assert.equal(await page.inputValue('#image-note'),'typed for first')});
// Late product import (N4)
for(const [label,email] of [['the same administrator','one@x.test'],['a different administrator','two@x.test'],['nobody','']])check('a late product import never fills the form: '+label+' next',async b=>{const page=await b.page('offer-editor.html');await open(page);await sleep(300);b.delay.preview=1500;await page.fill('#import-url','https://example.com/p');await page.click('#import-product');await sleep(150);await signOutElsewhere(b);await shut(page);if(email){await signIn(page,email);await open(page)}await sleep(2000);assert.equal(await page.inputValue('#offer-form [name=name]'),'');assert(!await page.locator('#import-preview').isVisible());assert(await page.locator('#import-product').isEnabled())});
check('a product import still fills the form when signed in',async b=>{const page=await b.page('offer-editor.html');await open(page);await page.fill('#import-url','https://example.com/p');await page.click('#import-product');await page.locator('#import-preview').waitFor();assert.equal(await page.inputValue('#offer-form [name=name]'),'typed late import')});

// A sign-out this page did not see happen. The page's own storage writes raise no event, so the only
// signal is the one dispatched here, and the result is read in the same task: no timing involved.
const unseen=(page,session,event,signedOut,field)=>page.evaluate(([k,session,event,signedOut,field])=>{
 if(signedOut)localStorage.setItem('rose_admin_signout_v1','elsewhere-'+Math.random());
 if(session)localStorage.setItem(k,session);else localStorage.removeItem(k);
 if(event==='woken')document.dispatchEvent(new Event('visibilitychange'));else window.dispatchEvent(new StorageEvent('storage',{key:k}));
 return {open:!document.querySelector('#workspace').hidden,typed:document.querySelector(field).value,status:document.querySelector('#status').textContent};
},[KEY,session,event,signedOut,field]);
const session=(b,uid)=>JSON.stringify({...b.issue(uid),expires_at:Date.now()+H,email:uid+'@x.test'});
for(const [name,field] of [['executive-creative.html','#reference-note'],['offer-editor.html','#offer-form [name=name]'],['content-editor.html','#content-form [name=title]']]){
 const ready=async b=>{const page=await b.page(name);await open(page);await sleep(300);await page.fill(field,'typed entry');return page};
 for(const event of ['woken','notified'])for(const uid of ['one','two'])check(name+' '+event+' after an unseen sign-out and sign-in by '+uid+': hidden and cleared at once',async b=>{
  const page=await ready(b);b.fault.user='hang';const r=await unseen(page,session(b,uid),event,true,field);
  assert.deepEqual([r.open,r.typed],[false,'']);assert.match(r.status,/^Signed out/);await noPrivateText(page);
 });
 check(name+': entries survive a renewal in another tab',async b=>{const page=await ready(b);for(const event of ['woken','notified']){const r=await unseen(page,session(b,'one'),event,false,field);assert.deepEqual([r.open,r.typed],[true,'typed entry'])}await sleep(500);assert(await page.locator('#workspace').isVisible());assert.equal(await page.inputValue(field),'typed entry')});
 check(name+': entries survive an expiry when the same administrator returns',async b=>{const page=await ready(b);const r=await unseen(page,null,'woken',false,field);assert.deepEqual([r.open,r.typed],[false,'typed entry']);await signIn(page);await open(page);assert.equal(await page.inputValue(field),'typed entry')});
}
check('Creative Production opens for the new administrator after an unseen sign-out',async b=>{const page=await b.page();await open(page);await page.fill('#reference-note','typed entry');await unseen(page,session(b,'two'),'woken',true,'#reference-note');await open(page);await says(page,'Signed in.');assert.equal(await page.inputValue('#reference-note'),'')});
check('Creative Production still says signed out after an ordinary sign-out elsewhere',async b=>{const page=await b.page();await open(page);const r=await unseen(page,null,'notified',true,'#reference-note');assert.equal(r.status,'Signed out.')});

// Executive Command Center: every action belongs to the administrator the page was drawn for.
const WRITES=['put','delete','rose_exec_release_prepare','rose_exec_release_publish','rose_exec_release_takedown','rose_exec_review_campaign','rose_exec_enqueue','rose_exec_tick','rose_exec_register'],writes=b=>b.log.filter(x=>WRITES.includes(x.name)||x.method==='PATCH').map(x=>x.name+' by '+x.uid);
const TYPED='typed evidence checked by the first administrator',card='#campaigns article:first-child ',approve=page=>page.locator(card).getByRole('button',{name:'Approve campaign'}),settled=page=>page.waitForFunction(()=>document.querySelector('#product option[value=p1]')&&!/Working/.test(document.querySelector('#status').textContent));
const gate=(id,over={})=>({campaign_id:id,ready:false,approved:false,releasable:false,state:'review_required',fingerprint:'f'.repeat(64),missing:[],review:null,preview:{name:'QA Dress',retailer_url:'https://example.com/0',affiliate_url:'https://go.shopmy.us/p/PRIVATE',caption:'PRIVATE caption',image_type:'ai',artwork_path:'campaigns/art.png'},...over});
const executive=async(b,artworkLoaded=true)=>{
 b.gates={[C1]:gate(C1,{publication:{channel:'website',state:'none',available:true}}),[C2]:gate(C2,{missing:['product'],publication:{channel:'website',state:'live',release_id:'r2',public_path:'PRIVATE.png'}})};b.problems=[{path:'PRIVATE-old.png',release_id:'r0',product:'QA Dress',reason:'ended'}];for(const c of b.campaigns)c.product_id='p1';b.asset('campaign_image',C1,NOTE,'campaigns/art.png');
 const page=await b.page('executive.html');await open(page);await settled(page);
 await page.evaluate(()=>{window.revoked=[];const old=URL.revokeObjectURL;URL.revokeObjectURL=u=>{window.revoked.push(u);old.call(URL,u)}});
 if(!artworkLoaded)return page;
 await page.locator(card+'summary',{hasText:'Review exact'}).click();
 await page.waitForFunction(s=>!document.querySelector(s+'.review img').hidden,card);
 for(const box of await page.locator(card+'.exec-check input').all())await box.check();await page.fill(card+'textarea',TYPED);return page;
};
const execClean=page=>page.evaluate(()=>{const text=document.querySelector('#workspace').textContent+[...document.querySelectorAll('#workspace input,#workspace textarea')].map(n=>n.value).join(' ');return {open:!document.querySelector('#workspace').hidden,left:['PRIVATE','QA Dress','typed'].filter(x=>text.includes(x)),images:document.querySelectorAll('#workspace img').length,status:document.querySelector('#status').textContent}});
// The returned function lets the held request be answered and resolves once the reply has been delivered.
const hold=(b,name)=>{let free,replied,caught;const until=new Promise(r=>free=r),done=new Promise(r=>replied=r),reached=new Promise(r=>caught=r);b.hold[name]={until,replied,caught};return Object.assign(()=>{delete b.hold[name];free();return done},{reached})};
// Storage writes made by a page raise no event in it, so this is a change the page has not noticed.
const quietly=(page,value,marked)=>page.evaluate(([k,v,marked])=>{if(marked)localStorage.setItem('rose_admin_signout_v1','elsewhere-'+Math.random());if(v)localStorage.setItem(k,v);else localStorage.removeItem(k)},[KEY,value,marked]);
const actions={
 publish:page=>page.locator(card).getByRole('button',{name:'Publish to website'}).click(),
 'take down':page=>page.locator('#campaigns').getByRole('button',{name:'Take down'}).click(),
 'delete public file':page=>page.locator('#public-files').getByRole('button',{name:'Delete public file'}).click(),
 approve:page=>approve(page).click(),
 reject:page=>page.locator(card).getByRole('button',{name:'Reject',exact:true}).click(),
 reassign:page=>page.locator('#campaigns').getByRole('button',{name:'Assign to executive again'}).click(),
 assign:async page=>{await page.selectOption('#product','p1');await page.locator('#enqueue button').click()},
 register:async page=>{await page.locator('#register').evaluate(f=>f.parentElement.open=true);await page.fill('#agent-id','typed-agent');await page.fill('#agent-title','typed title');await page.fill('#agent-mission','typed mission');await page.locator('#register button').click()},
 pause:page=>page.click('#pause'),run:page=>page.click('#run'),retire:page=>page.locator('#agents').getByRole('button',{name:'Retire'}).click(),
};
for(const width of [390,1440]){
 const at={viewport:{width,height:844}};
 for(const [name,act] of Object.entries(actions)){
  check('Executive '+width+'px: '+name+' for one administrator is refused when another is signed in',at,async b=>{
   const page=await executive(b);await quietly(page,session(b,'two'),name!=='approve');await act(page);
   await says(page,'A different administrator is now signed in. Nothing was saved.');await page.locator('#campaigns h3').first().waitFor();
   assert.deepEqual(writes(b),[]);assert.deepEqual((await execClean(page)).left.filter(x=>x==='typed'),[]);
  });
  check('Executive '+width+'px: '+name+' submitted before sign-out never runs after signing back in',at,async b=>{
   const page=await executive(b),free=hold(b,'user');await act(page);await free.reached;
   // Only the old check stays stalled. It answers after the new sign-in, when its action could still run.
   delete b.hold.user;await page.click('#logout');await shut(page);await signIn(page);await open(page);await says(page,'Signed in.');
   await free();
   await page.click('#refresh');await says(page,'Updated and verified.');assert.deepEqual(writes(b),[]);
  });
 }
 for(const event of ['woken','notified'])for(const [who,marked] of [['one',true],['two',true],['two',false],[null,true]])check('Executive '+width+'px '+event+', signed out'+(marked?'':' by an older page')+(who?' then in as '+who:'')+': everything private leaves at once',at,async b=>{
  const page=await executive(b),url=await page.locator(card+'.review img').getAttribute('src');await page.locator('#register').evaluate(f=>f.parentElement.open=true);await page.fill('#agent-mission','typed mission');await page.fill('#search','typed search');
  await settled(page);b.fault.user='hang';await unseen(page,who&&session(b,who),event,marked,'#agent-mission');const r=await execClean(page);
  assert.deepEqual([r.open,r.left,r.images],[false,[],0]);assert((await page.evaluate(()=>window.revoked)).includes(url),'artwork URL not revoked');assert.match(r.status,/Signed out|Another administrator/);
 });
 check('Executive '+width+'px: a session with a readable token and no user id is recognised as another account',at,async b=>{
  const page=await executive(b),jwt=sub=>'x.'+Buffer.from(JSON.stringify({sub})).toString('base64url')+'.x',as=(uid,sub)=>{const s=JSON.parse(session(b,uid)),t=jwt(sub);b.access[t]=uid;b.ends[t]=b.ends[s.access_token];return JSON.stringify({access_token:t,refresh_token:s.refresh_token,expires_at:s.expires_at,email:''})};
  await unseen(page,as('one','one'),'notified',false,'#search');await says(page,'Signed in.');await settled(page);b.fault.user='hang';
  const r=await unseen(page,as('two','two'),'notified',false,'#search');assert.equal(r.open,false);assert.deepEqual((await execClean(page)).left,[]);
 });
 check('Executive '+width+'px: the typed review survives a renewal, and is recorded by that administrator',at,async b=>{
  const page=await executive(b);for(const event of ['woken','notified']){const seen=page.waitForResponse(r=>r.url().includes('/shop_admins'));const r=await unseen(page,session(b,'one'),event,false,card+'textarea');assert.deepEqual([r.open,r.typed],[true,TYPED]);await seen}
  assert.equal(await page.inputValue(card+'textarea'),TYPED);await approve(page).click();await says(page,'Campaign approved');assert.deepEqual(b.reviews.map(r=>[r.uid,r.p_decision,r.p_evidence]),[['one','approved',TYPED]]);
 });
 check('Executive '+width+'px: an outage hides the page but the same administrator keeps the typed review',at,async b=>{
  const page=await executive(b);b.fault.user=503;await approve(page).click();await says(page,'session was kept');assert(!await page.locator('#workspace').isVisible());b.fault={};
  await page.click('#retry');await says(page,'Access restored');assert.equal(await page.inputValue(card+'textarea'),TYPED);assert(await approve(page).isDisabled());assert.deepEqual(writes(b),[]);
 });
 check('Executive '+width+'px: sign out works while a request is stalled, and its late reply is ignored',at,async b=>{
  const page=await executive(b),free=hold(b,'rose_exec_enqueue');await actions.assign(page);await free.reached;
  await page.click('#logout');await shut(page);await says(page,'Signed out.');assert.deepEqual((await execClean(page)).left,[]);free();
  await signIn(page,'two@x.test');await open(page);await says(page,'Signed in.');await page.click('#refresh');await says(page,'Updated and verified.');
  assert.deepEqual(writes(b),['rose_exec_enqueue by one']);
 });
 for(const step of ['put','rose_exec_release_prepare','rose_exec_release_publish'])check('Executive '+width+'px: a sign-out while publishing waits for '+step+' stops the remaining steps',at,async b=>{
  const page=await executive(b),free=hold(b,step);await actions.publish(page);await free.reached;const before=writes(b);
  await page.click('#logout');await shut(page);await signIn(page,'two@x.test');await open(page);await says(page,'Signed in.');free();await page.click('#refresh');await says(page,'Updated and verified.');
  assert.deepEqual(writes(b),before);assert.equal(before.at(-1),step+' by one');
 });
 // The comparison with the private reference photos belongs to the administrator who started it.
 for(const step of ['list','get'])check('Executive '+width+'px: a sign-out while artwork is compared ('+step+') publishes nothing',at,async b=>{
  b.objects.set('references/0.png',{body:variant(png,'likeness'),type:'image/png'});const page=await executive(b);let free;
  if(step==='get'){const list=hold(b,'list');await actions.publish(page);await list.reached;free=hold(b,'get');list();await free.reached}else{free=hold(b,'list');await actions.publish(page);await free.reached}
  await page.click('#logout');await shut(page);await signIn(page,'two@x.test');await open(page);await says(page,'Signed in.');free();await page.click('#refresh');await says(page,'Updated and verified.');assert.deepEqual(writes(b),[]);
 });
 for(const step of ['list','get'])check('Creative '+width+'px: a sign-out while artwork is compared ('+step+') saves nothing',at,async b=>{
  b.objects.set('references/0.png',{body:variant(png,'likeness'),type:'image/png'});const page=await b.page();await open(page);const free=hold(b,step);await artwork(page);await free.reached;
  await page.click('#logout');await shut(page);await signIn(page,'two@x.test');await open(page);await says(page,'Signed in.');free();await sleep(200);assert.deepEqual(writes(b),[]);assert.equal(b.count('rose_exec_register_asset'),0);assert.equal(b.assets.length,1);
 });
 check('Executive '+width+'px: artwork still loading at sign-out is never shown',at,async b=>{
  const page=await executive(b,false),free=hold(b,'get');await page.locator(card+'summary',{hasText:'Review exact'}).click();await free.reached;
  await signOutElsewhere(b);await shut(page);free();await signIn(page);await open(page);await says(page,'Signed in.');assert.equal(await page.locator('#campaigns img[src]').count(),0);
 });
 // Stored results against the live database answer (D3)
 const done=b=>{b.asset('campaign_image',C1,NOTE);const art=b.assets.at(-1);for(const t of b.tasks){t.status='done';if(t.kind==='affiliate'||t.kind==='image')t.output={evidence:NOTE,asset_id:t.kind==='image'?art.id:undefined}}},step=(page,label)=>page.locator('#handoff li',{hasText:label}).locator('.pill').textContent();
 for(const [label,gates,quality,publication,next] of [
  ['after a product edit',{[C1]:gate(C1,{state:'incomplete',missing:['product']})},'Not current','Not current',/Assign to executive again/],
  ['with outdated evidence',{[C1]:gate(C1,{state:'review_outdated'})},'Not current','Not current',/new combined review/],
  ['on hold',{[C1]:gate(C1,{state:'on_hold',approved:true})},'Done','Not current',/holding this campaign/],
  ['unreadable',{[C1]:gate(C1,{state:'unknown',missing:['evidence']})},'Unverified','Unverified',/could not be verified/],
  ['on an older database',null,'Unverified','Unverified',/could not be verified/],
  ['when really ready',{[C1]:gate(C1,{state:'ready',approved:true,ready:true})},'Done','Not current',/not confirmed as showing/],
  ['when live on the website',{[C1]:gate(C1,{state:'ready',approved:true,ready:true,publication:{channel:'website',state:'live'}})},'Done','Live on website',/live on the website\. Social posting is not built/],
 ])check('Creative '+width+'px '+label+': review shows '+quality+', publication '+publication,at,async b=>{done(b);b.gates=gates;const page=await b.page();await open(page);await page.locator('#handoff li').nth(5).waitFor();assert.deepEqual([await step(page,'Combined quality review'),await step(page,'Website publication')],[quality,publication]);const text=await page.locator('#next-step').textContent();assert.match(text,next);if(process.env.SHOT_DIR&&label==='after a product edit')await page.locator('#handoff').screenshot({path:path.join(process.env.SHOT_DIR,'handoff-'+width+'.png')});assert(await page.evaluate(()=>document.documentElement.scrollWidth)<=width)});
}

(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();
 try{
  const maker=await browser.newPage(),image=type=>maker.evaluate(t=>{const c=document.createElement('canvas');c.width=c.height=20;c.getContext('2d').fillRect(0,0,9,9);return c.toDataURL(t).split(',')[1]},type).then(x=>Buffer.from(x,'base64'));png=await image('image/png');jpeg=await image('image/jpeg');
  const waiting=[...checks].filter(c=>!process.env.ONLY||c.name.includes(process.env.ONLY));
  await Promise.all(Array.from({length:6},async()=>{for(let c;c=waiting.shift();){const b=await setup(c.options);try{await c.run(b);for(const page of b.context.pages())assert.deepEqual(page.errors||[],[]);passed++;console.log('PASS '+c.name)}catch(e){failures.push(c.name);console.log('FAIL '+c.name+': '+e.message.split('\n')[0])}await b.context.close()}}));
  console.log(passed+' passed, '+failures.length+' failed');assert.deepEqual(failures,[]);
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
