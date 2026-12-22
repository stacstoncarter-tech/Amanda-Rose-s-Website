// Session, privacy and recovery behaviour across real browser tabs, against a stateful fake backend.
// ROOT=<dir> runs the same checks against another checkout.
const {launch,isApi}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.ROOT||path.join(__dirname,'..')),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),KEY='rose_admin_session_v1',C1='123e4567-e89b-12d3-a456-426614174001',C2='123e4567-e89b-12d3-a456-426614174002',REV='2026-12-20T12:00:00Z',NOTE='Synthetic provenance note for tests';
let browser,base,png,jpeg,failures=[],passed=0;

async function setup({locks=true,viewport}={}){
 const context=await browser.newContext({viewport:viewport||{width:1280,height:900}});if(!locks)await context.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
 const b={context,access:{},refresh:{},n:0,admins:new Set(['one','two']),fault:{},delay:{},log:[],objects:new Map(),assets:[],offers:[],
  campaigns:[C1,C2].map((id,i)=>({id,status:'blocked',product:{name:i?'Second Coat':'QA Dress',url:'https://example.com/'+i,source_updated_at:REV}})),tasks:[]};
 for(const c of [C1,C2])for(const kind of ['creative','copy','affiliate','image','quality','distribution'])b.tasks.push({campaign_id:c,kind,status:'blocked',reason:'Waiting on '+kind,output:{}});
 b.issue=uid=>{const n=++b.n;b.access['A'+n]=uid;b.refresh['R'+n]=uid;return {access_token:'A'+n,refresh_token:'R'+n,expires_in:3600}};
 b.count=name=>b.log.filter(x=>x.name===name).length;
 await context.route(isApi,async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname,method=req.method(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*','content-range':'*/0'};
  const send=(v,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(v)}).catch(()=>{});
  if(method==='OPTIONS')return send(null);
  const name=p.endsWith('/token')?u.searchParams.get('grant_type'):p.includes('/storage/')?{POST:'put',DELETE:'delete',GET:'get'}[method]:p.split('/').pop(),token=(req.headers().authorization||'').replace('Bearer ',''),uid=b.access[token];
  b.log.push({name,token,method});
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
  if(p.includes('/storage/')){const key=decodeURIComponent(p.split('rose-executive-assets/')[1]);
   if(name==='put'){if(b.objects.has(key))return ok({statusCode:'409',error:'Duplicate',message:'exists'},400);b.objects.set(key,{body:req.postDataBuffer(),type:req.headers()['content-type']});return ok({})}
   if(name==='delete'){if(b.assets.some(a=>a.object_path===key))return ok({message:'Object not found'},400);b.objects.delete(key);return ok({})}
   const o=b.objects.get(key);return route.fulfill({status:200,headers,contentType:o.type,body:o.body}).catch(()=>{})}
  if(name==='rose_exec_register_asset'){const j=body(),known=b.assets.find(a=>a.object_path===j.p_path);if(known)return ok(known.id);b.asset(j.p_kind,j.p_campaign,j.p_note,j.p_path);return ok('id')}
  if(name==='rose_exec_attach_asset'){const j=body();Object.assign(b.tasks.find(t=>t.campaign_id===j.p_campaign&&t.kind==='image'),{status:'done',output:{asset_id:j.p_asset}});return ok(null)}
  if(name==='rose_exec_campaigns')return ok(b.campaigns);if(name==='rose_exec_assets')return ok(b.assets);if(name==='rose_exec_tasks')return ok(b.tasks);
  if(name==='rose_find_offer_url')return ok([]);
  if(name==='shopping_offers'){if(method==='POST'){const o={...body(),id:'o'+(b.offers.length+1)};b.offers.push(o);return ok([o])}const id=u.searchParams.get('id');return ok(id?b.offers.filter(o=>'eq.'+o.id===id):[])}
  if(['rose_offer_catalog','creator_content'].includes(name))return ok([]);
  return route.fallback();
 });
 b.asset=(kind,campaign,note,object_path='x/'+b.assets.length+'.png')=>{b.assets.push({id:'id'+(b.assets.length+1),object_path,kind,campaign_id:campaign,source_note:note,source_revision:campaign?REV:null,created_at:REV});if(!b.objects.has(object_path))b.objects.set(object_path,{body:png,type:'image/png'})};
 b.asset('likeness',null,'PRIVATE LIKENESS NOTE');
 b.page=async(name='executive-creative.html',signedIn=true,age=3600000)=>{const page=await context.newPage();page.errors=[];page.on('pageerror',e=>page.errors.push(e.message));page.on('dialog',d=>d.accept());if(signedIn){await page.goto(base+'rose-executive.css');await page.evaluate(([k,v])=>localStorage.setItem(k,v),[KEY,JSON.stringify({...b.issue('one'),expires_at:Date.now()+age,email:'one@x.test'})])}await page.goto(base+name);return page};
 return b;
}
const stored=page=>page.evaluate(k=>localStorage.getItem(k),KEY),open=page=>page.locator('#workspace').waitFor({timeout:6000}),shut=page=>page.locator('#workspace').waitFor({state:'hidden',timeout:6000});
const says=(page,text,timeout=6000)=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),text,{timeout}).catch(async()=>{throw Error('Expected "'+text+'", saw "'+await page.locator('#status').textContent()+'"')});
const signIn=async(page,email='one@x.test',password='pw')=>{const more=page.locator('#password-access:not([open]) summary');if(await more.count())await more.click();await page.fill('#email',email);await page.fill('#password',password);await page.click('#login button')};
const file=(name,buffer=png,mimeType='image/png')=>({name,mimeType,buffer});
const artwork=async(page,f=file('a.png'),note=NOTE)=>{await page.selectOption('#likeness','id1');await page.setInputFiles('#image-file',f);await page.fill('#image-note',note);await page.click('#image-form button')};
const signOutElsewhere=async b=>{const page=await b.context.newPage();await page.goto(base+'rose-executive.css');await page.addScriptTag({url:base+'rose-supabase.js'});await page.addScriptTag({url:base+'rose-admin-session.js'});await page.evaluate(()=>window.RoseAdminSession.signOut());await page.close()};
const noPrivateText=async page=>{const text=await page.evaluate(()=>document.body.textContent+[...document.querySelectorAll('#workspace input,#workspace textarea')].map(n=>n.type==='file'?'':n.value).join(' '));for(const secret of ['PRIVATE','QA Dress','Waiting on','typed'])assert(!text.includes(secret),'left in page: '+secret);assert.equal(await page.getAttribute('#preview','src'),null)};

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
 await artwork(page);await seen('Image stored privately','#image-form button');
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
check('Try again restores access with notes and selections',async b=>{b.asset('campaign_image',C2,'PRIVATE ARTWORK NOTE');const page=await b.page();await page.locator('#references article').waitFor();await page.selectOption('#campaign',C2);await page.locator('#artwork button').click();await page.locator('#attach-form').waitFor();await page.fill('#image-evidence','typed evidence');await page.selectOption('#likeness','id1');await page.fill('#image-note',NOTE);b.fault.user=[503];await page.click('#refresh');await shut(page);assert(await page.evaluate(()=>!document.body.textContent.includes('PRIVATE')));await page.click('#retry');await open(page);await page.locator('#artwork article').waitFor();assert.equal(await page.inputValue('#image-note'),NOTE);assert.equal(await page.inputValue('#campaign'),C2);assert.equal(await page.inputValue('#likeness'),'id1');await page.locator('#artwork button').click();await page.locator('#attach-form').waitFor();assert.equal(await page.inputValue('#image-evidence'),'typed evidence')});
check('revoked administrator: nothing private stays in the page',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.admins.delete('one');await page.click('#refresh');await shut(page);await noPrivateText(page)});
// Intake
check('file contents must match the declared type',async b=>{const page=await b.page();await page.locator('#references article').waitFor();await artwork(page,file('x.png',jpeg));await says(page,'not really a PNG');await artwork(page,file('x.jpg',png,'image/jpeg'));await says(page,'not really a JPEG');assert.equal(b.count('put'),0);await artwork(page,file('y.jpg',jpeg,'image/jpeg'));await says(page,'Image stored privately')});
check('a refused token mid-upload resumes without a second copy',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.fault.rose_exec_register_asset=[401];b.fault.delete=[401];await artwork(page);await says(page,'no longer accepted');assert.equal(await page.inputValue('#image-note'),NOTE);await page.click('#image-form button');await says(page,'Image stored privately');assert.equal(b.objects.size,2);assert.equal(b.assets.length,2)});
check('switching files after an unconfirmed upload leaves no orphan',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.fault.rose_exec_register_asset=[500,500];await artwork(page);await says(page,'press save again');await artwork(page,file('b.jpg',jpeg,'image/jpeg'));await says(page,'Image stored privately');assert.equal(b.objects.size,2);assert.equal(b.assets.length,2)});
check('a lost registration reply is not reported as a failure',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.fault.rose_exec_register_asset=['lost',{message:'Catalog revision changed'}];await artwork(page);await says(page,'Saved. An earlier attempt');assert.equal(b.count('delete'),0);assert.equal(b.assets.length,2)});
check('a note typed for the next campaign survives the previous save',async b=>{const page=await b.page();await page.locator('#references article').waitFor();b.delay.put=700;await artwork(page);await sleep(250);await page.selectOption('#campaign',C2);await page.fill('#image-note','For the second campaign');await page.fill('#affiliate-note','Also for the second');await says(page,'Image stored privately');await sleep(200);assert.equal(b.assets[1].campaign_id,C1);assert.equal(await page.inputValue('#campaign'),C2);assert.equal(await page.inputValue('#image-note'),'For the second campaign');assert.equal(await page.inputValue('#affiliate-note'),'Also for the second')});
check('blank notes are refused before uploading',async b=>{const page=await b.page();await page.locator('#references article').waitFor();await artwork(page,file('a.png'),' '.repeat(25));await says(page,'at least 20 characters');assert.equal(b.count('put'),0)});
check('the attach form closes when the product changes',async b=>{b.asset('campaign_image',C1,NOTE);const page=await b.page();await page.locator('#artwork button').click();await page.locator('#attach-form').waitFor();b.campaigns[0].product.source_updated_at='2026-12-21T00:00:00Z';await page.fill('#image-evidence',NOTE);await page.check('#image-confirm');b.fault.rose_exec_attach_asset=[{message:'Current campaign image not found'}];await page.click('#attach-form button');await says(page,'product changed');assert(!await page.locator('#attach-form').isVisible())});
for(const width of [320,390,810])check('long names fit and odd task output is tolerated at '+width+'px',{viewport:{width,height:844}},async b=>{b.campaigns[0].product.name='Supercalifragilistic'.repeat(6);b.campaigns[0].product.url=7;b.asset('campaign_image',C1,'https://example.com/'+'longtoken'.repeat(12));b.tasks[0].output={shots:'oops'};const page=await b.page();await page.locator('#artwork button').click();await page.locator('#viewer').waitFor();assert.equal(await page.locator('#handoff li').count(),6);assert(await page.evaluate(()=>document.documentElement.scrollWidth)<=width)});

(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();
 try{
  const maker=await browser.newPage(),image=type=>maker.evaluate(t=>{const c=document.createElement('canvas');c.width=c.height=20;c.getContext('2d').fillRect(0,0,9,9);return c.toDataURL(t).split(',')[1]},type).then(x=>Buffer.from(x,'base64'));png=await image('image/png');jpeg=await image('image/jpeg');
  const waiting=[...checks].filter(c=>!process.env.ONLY||c.name.includes(process.env.ONLY));
  await Promise.all(Array.from({length:6},async()=>{for(let c;c=waiting.shift();){const b=await setup(c.options);try{await c.run(b);for(const page of b.context.pages())assert.deepEqual(page.errors||[],[]);passed++;console.log('PASS '+c.name)}catch(e){failures.push(c.name);console.log('FAIL '+c.name+': '+e.message.split('\n')[0])}await b.context.close()}}));
  console.log(passed+' passed, '+failures.length+' failed');assert.deepEqual(failures,[]);
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
