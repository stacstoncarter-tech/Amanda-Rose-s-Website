// Private photo links typed into any saved field are never sent, stored, logged or shown again, and what
// Creative Production needs, stores and sends about references. Every link and record here is synthetic.
// SITE_ROOT can point at another copy of the site, to show what an earlier version did.
const {launch,fileList,variant,noPeople}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.SITE_ROOT||path.join(__dirname,'..')),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const served=[],server=http.createServer((req,res)=>{served.push(req.url);const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const SECRET='BEARERFAKE',album='https://www.icloud.com/sharedalbum/#'+SECRET;
const links={album,file:'https://cvws.icloud-content.com/B/'+SECRET+'/IMG.HEIC',encoded:encodeURIComponent(encodeURIComponent('https://share.icloud.com/photos/'+SECRET)),spaced:'https://www . icloud . com / sharedalbum / #'+SECRET,google:'https://photos.app.goo.gl/'+SECRET,dropbox:'https://www.dropbox.com/scl/fo/'+SECRET+'/h?rlkey='+SECRET};
const user='123e4567-e89b-12d3-a456-426614174000',cid='123e4567-e89b-12d3-a456-426614174001',rev='2026-12-20T12:00:00Z',fp='a'.repeat(64);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const asset=(id,kind,note)=>({id,kind,object_path:(kind==='campaign_image'?'campaigns/'+cid:'references')+'/'+id+'.png',campaign_id:kind==='campaign_image'?cid:null,reference_id:kind==='campaign_image'?'likeness-1':null,source_revision:kind==='campaign_image'?rev:null,source_note:note,created_at:rev});
const failures=[],problem=(ok,text)=>{if(!ok)failures.push(text)};
async function open(browser,name,width,state={}){
 const ctx=await browser.newContext({viewport:{width,height:900},acceptDownloads:true}),page=await ctx.newPage(),s={assets:[],agents:[],events:[],output:{},product:{name:'QA Blazer Dress',url:'https://example.com/test',source_updated_at:rev},...state},sent=[],logs=[],writes=[];
 page.on('console',m=>logs.push(m.text()));page.on('pageerror',e=>logs.push('PAGE ERROR '+e.message));
 page.on('request',r=>sent.push(r.url()+' '+JSON.stringify(r.headers())+' '+(r.postDataBuffer()?.toString('latin1')||'')));
 await page.addInitScript(()=>{
  localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:'test-token',refresh_token:'r',expires_at:Date.now()+3600000,email:'qa@example.com'}));
  // Every status message, however briefly it was shown.
  window.said=[];addEventListener('DOMContentLoaded',()=>new MutationObserver(()=>{for(const id of ['status','note'])said.push(document.getElementById(id)?.textContent||'')}).observe(document.body,{subtree:true,childList:true,characterData:true}));
 });
 await page.route('https://project.supabase.invalid/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,method=req.method(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  const ok=(v,status=200)=>route.fulfill({status,contentType:'application/json',headers,body:JSON.stringify(v)}),task=(kind,status,output)=>({campaign_id:cid,kind,status,output,reason:''});
  if(method==='OPTIONS')return ok(null);
  if(p==='/auth/v1/user')return ok({id:user,email:'qa@example.com'});
  const none=require('./executive-no-library.cjs')(new URL(req.url()));if(none)return ok(none,404);
  if(p.endsWith('/shop_admins'))return ok([{user_id:user}]);
  if(p.startsWith('/storage/v1/object/authenticated/'))return route.fulfill({status:200,contentType:'image/png',headers,body:png});
  if(p.includes('/object/list/'))return ok(fileList([...s.assets.map(a=>[a.object_path,png])]));
  if(method==='POST'&&!p.endsWith('/rose_exec_publication_queue')&&!p.endsWith('/rose_exec_release_problems')){
   const storage=p.startsWith('/storage/');writes.push({path:p,body:storage?req.postDataBuffer():req.postDataJSON()});
   if(p.endsWith('/rose_exec_register_asset')){const b=req.postDataJSON();s.assets.push({...asset('saved-'+s.assets.length,b.p_kind,b.p_note),object_path:b.p_path});return ok('saved-'+(s.assets.length-1))}
   if(p.endsWith('/rose_exec_set_image_type')){const b=req.postDataJSON();s.assets.find(a=>a.id===b.p_asset).image_type=b.p_type;return ok(b.p_type)}
   return ok(p.endsWith('/rose_exec_review_campaign')?{ready:true}:storage?{Key:p}:null);
  }
  if(p.endsWith('/rose_exec_settings'))return ok([{id:true,paused:false,mission:'QA',additional_budget_cents:0}]);
  if(p.endsWith('/rose_exec_agents'))return ok(s.agents);
  if(p.endsWith('/rose_exec_events'))return ok(s.events);
  if(p.endsWith('/rose_offer_catalog'))return ok([]);
  if(p.endsWith('/rose_exec_campaigns'))return ok([{id:cid,product_id:user,product:s.product,status:'blocked',created_at:rev}]);
  if(p.endsWith('/rose_exec_tasks'))return ok([task('creative','done',{shots:['Full look']}),task('copy','done',{caption:'QA caption'}),task('affiliate','done',{url:'https://go.shopmy.us/p/TEST-FIXTURE',...s.output}),task('image','blocked')]);
  if(p.endsWith('/rose_exec_assets')){const old=noPeople(new URL(req.url()));if(old)return ok(old,400)}if(p.endsWith('/rose_exec_assets')){const path=new URL(req.url()).searchParams.get('object_path');return ok(path?[{id:'art',kind:'campaign_image',source_note:'Synthetic imported artwork',object_path:path.slice(3)}]:s.assets)}
  if(p.endsWith('/rose_exec_release_problems'))return ok({files:[],next:null});
  if(p.endsWith('/rose_exec_publication_queue'))return ok([{campaign_id:cid,ready:false,approved:false,state:'review_required',missing:[],fingerprint:fp,review:s.review||null,preview:{product_id:user,name:'QA Blazer Dress',retailer_url:'https://example.com/test',affiliate_url:'https://go.shopmy.us/p/TEST-FIXTURE',caption:'QA caption',image_type:'ai',artwork_path:'campaigns/'+cid+'/art.png'}}]);
  return ok({message:'Unexpected mocked request '+p},404);
 });
 const where=name+' '+width+'px';await page.goto('http://127.0.0.1:'+server.address().port+'/'+name);await page.locator('#workspace').waitFor();await page.waitForFunction(()=>document.querySelector('#campaign option,#campaigns article'));
 const settle=()=>page.waitForFunction(()=>{const t=document.querySelector('#status').textContent;return t&&t!=='Working…'},null,{timeout:8000});
 return {ctx,page,s,sent,logs,writes,where,
  // Press a save control and wait for its answer. Reports a leak when anything was written.
  async refused(field,kind,press){const before=writes.length;await page.evaluate(()=>{document.querySelector('#status').textContent='';said.length=0});await press();await settle();await page.waitForTimeout(30);
   const said=await page.evaluate(()=>window.said.join(' ')+document.querySelector('#status').textContent);
   problem(writes.length===before,where+': '+field+' was sent with a link ('+kind+')');problem(!said.includes(SECRET),where+': a status message repeated the link from '+field+' ('+kind+')');problem(/Remove the private photo link/.test(said),where+': '+field+' was not refused with an explanation ('+kind+')')},
  async saves(press,part){const before=writes.length;await page.evaluate(()=>{document.querySelector('#status').textContent=''});await press();await settle();const w=writes.slice(before).find(x=>x.path.endsWith(part));assert(w,where+': '+part+' did not save: '+await page.locator('#status').textContent());return w.body},
  async clean(){
   problem(!sent.join('\n').includes(SECRET),where+': the link left the page in a request');problem(!logs.join('\n').includes(SECRET),where+': the link was written to the console');
   const kept=await page.evaluate(async()=>[location.href,document.title,document.cookie,JSON.stringify(history.state),JSON.stringify({...localStorage}),JSON.stringify({...sessionStorage}),JSON.stringify(await indexedDB.databases()),JSON.stringify(await caches.keys())].join('\n'));
   problem(!kept.includes(SECRET),where+': the link is in the address, title, cookies or browser storage');problem(!served.join('\n').includes(SECRET),where+': the link reached the web server');
   problem(!logs.some(l=>l.startsWith('PAGE ERROR')),where+': '+logs.join('; '));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);await ctx.close()}};
}
const file=name=>({name,mimeType:'image/png',buffer:png}),note='Synthetic note confirmed with owner@icloud.com about the iCloud album';
async function requirements(browser,width){
 const t=await open(browser,'executive-creative.html',width),{page}=t,button=page.locator('#image-form button');
 const reference=async kind=>{await page.selectOption('#reference-type',kind);await page.locator('#reference-file').setInputFiles(file('private-file-name.png'));await page.locator('#reference-note').fill(note);await page.locator('#reference-confirm').check();return t.saves(()=>page.locator('#reference-form button').click(),'/rose_exec_register_asset')};
 assert(await button.isDisabled(),'import must need a saved likeness');
 await reference('pose');await page.locator('#references article').waitFor();assert(await button.isDisabled(),'a pose reference must not stand in for a likeness');
 t.s.assets=[];const saved=await reference('likeness');await page.waitForFunction(()=>!document.querySelector('#image-form button').disabled);
 assert.deepEqual(Object.keys(saved).sort(),['p_campaign','p_kind','p_note','p_path','p_reference']);assert.equal(saved.p_note,note);assert.match(saved.p_path,/^references\/[0-9a-f-]{36}\.png$/);
 const upload=t.writes.filter(w=>w.path.startsWith('/storage/'));assert.equal(upload.length,2);assert(upload[1].body.equals(png),'the chosen file is stored unchanged');assert(!t.sent.join('\n').includes('private-file-name'),'the file name must not be sent');
 await page.check('#people [value=amanda]');await page.check('#child [value=no]');await page.selectOption('#likeness',{index:1});await page.locator('#image-file').setInputFiles({...file('art.png'),buffer:variant(png,'artwork')});await page.locator('#image-note').fill(note);await page.check('#image-type [value=photo]');
 const imported=await t.saves(()=>button.click(),'/rose_exec_register_asset');assert.equal(imported.p_reference,t.s.assets[0].id);assert.equal(imported.p_kind,'campaign_image');
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#packet').click()]),brief=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
 assert.deepEqual(Object.keys(brief),['campaign_id','product','creative_brief','caption','authorized_reference_ids','instructions']);assert.deepEqual(brief.authorized_reference_ids,[t.s.assets[0].id]);assert(!JSON.stringify(brief).includes('references/'));assert(!JSON.stringify(brief).includes(note));
 await t.clean();console.log('PASS '+width+'px one likeness is required, a pose is optional; stored: the file unchanged, a random path and the note; brief: reference ids only');
}
async function creative(browser,width){
 const t=await open(browser,'executive-creative.html',width,{assets:[asset('likeness-1','likeness','Synthetic authorized likeness'),{...asset('art-1','campaign_image','Synthetic imported artwork'),image_type:'ai'}]}),{page}=t;
 await page.locator('#artwork button').click();await page.locator('#attach-form').waitFor();
 for(const [kind,link] of Object.entries(links)){
  const text='Synthetic note with '+link+' in it';
  await page.check('#people [value=amanda]');await page.check('#child [value=no]');
  await page.locator('#reference-file').setInputFiles(file('a.png'));await page.locator('#reference-note').fill(text);await page.locator('#reference-confirm').check();await t.refused('reference source note',kind,()=>page.locator('#reference-form button').click());
  if(!await page.locator('#attach-form').isVisible()){await page.locator('#artwork button').first().click();await page.locator('#attach-form').waitFor()}
  await page.locator('#image-evidence').fill(text);await page.locator('#image-confirm').check();await t.refused('image review evidence',kind,()=>page.locator('#attach-form button').click());
  await page.check('#people [value=amanda]');await page.selectOption('#likeness','likeness-1');await page.locator('#image-file').setInputFiles(file('a.png'));await page.locator('#image-note').fill(text);await page.check('#image-type [value=ai]');await t.refused('artwork provenance',kind,()=>page.locator('#image-form button').click());
  await page.locator('#affiliate-url').fill('https://go.shopmy.us/p/TEST-FIXTURE');await page.locator('#affiliate-note').fill(text);await page.locator('#affiliate-confirm').check();await t.refused('ShopMy evidence',kind,()=>page.locator('#affiliate-form button').click());
  await page.locator('#affiliate-url').fill('https://go.shopmy.us/p/x?u='+encodeURIComponent(link));await page.locator('#affiliate-note').fill(note);await page.locator('#affiliate-confirm').check();await t.refused('ShopMy address',kind,()=>page.locator('#affiliate-form button').click());
 }
 // A file can be named after a link; the message about a bad file must not repeat it.
 await page.locator('#reference-file').setInputFiles({name:encodeURIComponent(album)+'.png',mimeType:'image/png',buffer:Buffer.from('not an image')});await page.locator('#reference-note').fill(note);await page.locator('#reference-confirm').check();
 await page.evaluate(()=>{said.length=0;document.querySelector('#status').textContent=''});await page.locator('#reference-form button').click();await page.waitForFunction(()=>/was not saved/.test(document.querySelector('#status').textContent));problem(!(await page.evaluate(()=>said.join(' '))).includes(SECRET),t.where+': a status message repeated a file name holding a link');
 if(process.env.SHOT_DIR){await page.locator('#reference-note').fill('See '+album);await page.locator('#reference-file').setInputFiles(file('a.png'));await page.locator('#reference-form button').click();await page.waitForFunction(()=>/Remove the/.test(document.querySelector('#status').textContent));await page.screenshot({path:path.join(process.env.SHOT_DIR,'links-creative-'+width+'.png')})}
 await page.locator('#affiliate-url').fill('https://go.shopmy.us/p/TEST-FIXTURE');await page.locator('#affiliate-note').fill(note);await page.locator('#affiliate-confirm').check();
 await t.saves(()=>page.locator('#affiliate-form button').click(),'/rose_exec_attach_affiliate').then(b=>assert.deepEqual(b,{p_campaign:cid,p_url:'https://go.shopmy.us/p/TEST-FIXTURE',p_evidence:note}),e=>problem(false,t.where+': an ordinary email address was refused'));
 await t.clean();console.log('DONE '+width+'px Creative Production: 5 fields, 6 kinds of link, file name');
}
async function command(browser,width){
 const t=await open(browser,'executive.html',width),{page}=t;await page.locator('summary',{hasText:'Register specialist'}).click();
 const form=page.locator('form.review'),review=async()=>{if(!await form.isVisible())await page.locator('summary',{hasText:'Review exact'}).click()},fill=async text=>{await review();if(!await form.locator('img').isVisible()){const load=form.getByRole('button',{name:'Load the picture'});if(await load.isVisible())await load.click();await form.locator('img').waitFor()}for(const c of await form.locator('input[type=checkbox]').all())await c.check();await form.locator('textarea').fill(text)};
 for(const [kind,link] of Object.entries(links)){
  const text='Synthetic note with '+link+' in it';
  for(const [field,title,mission] of [['specialist title',link.slice(0,100),'Synthetic mission'],['specialist mission','Synthetic title',text]]){await page.locator('#agent-id').fill('qa-agent');await page.locator('#agent-title').fill(title);await page.locator('#agent-mission').fill(mission);await t.refused(field,kind,()=>page.locator('#register button').click())}
  for(const decision of ['Approve campaign','Reject']){await fill(text);await t.refused('“What did you check?” ('+decision+')',kind,()=>form.getByRole('button',{name:decision,exact:true}).click())}
  const before=t.sent.length;await page.locator('#search').fill(link);await page.waitForTimeout(400);problem(!t.sent.slice(before).join('\n').includes(SECRET),t.where+': product search sent the link ('+kind+')');
  await page.locator('#search').fill('');await page.waitForTimeout(300);
 }
 if(process.env.SHOT_DIR){await fill('See '+album);await form.getByRole('button',{name:'Reject'}).click();await page.waitForFunction(()=>/Remove the/.test(document.querySelector('#status').textContent));await page.screenshot({path:path.join(process.env.SHOT_DIR,'links-executive-'+width+'.png')})}
 await fill(note);await t.saves(()=>form.getByRole('button',{name:'Approve campaign'}).click(),'/rose_exec_review_campaign').then(b=>assert.deepEqual(b,{p_campaign:cid,p_fingerprint:fp,p_decision:'approved',p_checks:{product_accuracy:true,authorized_likeness:true,image_type:true,claims_and_disclosure:true,affiliate_attribution:true},p_evidence:note}));
 await t.clean();console.log('DONE '+width+'px Command Center: specialist title and mission, both review decisions, product search');
}
// Links that were saved before this check, or directly in the database.
async function saved(browser,width){
 const text='Old note '+album;
 let t=await open(browser,'executive-creative.html',width,{assets:[asset('likeness-1','likeness',text),asset('art-1','campaign_image',text)],product:{name:'QA Blazer Dress',url:album,description:text,source_updated_at:rev}});
 await t.page.locator('#artwork button').click();await t.page.locator('#viewer').waitFor();problem(!(await t.page.content()).includes(SECRET),t.where+': a saved link was shown');
 const [download]=await Promise.all([t.page.waitForEvent('download'),t.page.locator('#packet').click()]);const brief=fs.readFileSync(await download.path(),'utf8');problem(!brief.includes(SECRET),t.where+': the production brief contained the link');assert(brief.includes('QA Blazer Dress'));await t.clean();
 t=await open(browser,'executive.html',width,{agents:[{id:'a',title:'QA',mission:text,active:true}],events:[{event:'note',detail:text,created_at:rev}],output:{evidence:text},review:{decision:'rejected',evidence:text,created_at:rev,matches:true}});
 problem(!(await t.page.content()).includes(SECRET),t.where+': a saved link was shown');await t.clean();console.log('DONE '+width+'px links saved earlier: both pages and the production brief');
}
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await launch();
 try{for(const width of [390,1440])for(const run of [requirements,creative,command,saved])await run(browser,width)}
 finally{await browser.close();server.close()}
 if(failures.length)throw Error(failures.length+' problems:\n'+failures.join('\n'));
 console.log('PASS private photo links are never sent, stored, logged, shown or exported by either page');
})().catch(e=>{console.error(e.message);server.close();process.exitCode=1});
