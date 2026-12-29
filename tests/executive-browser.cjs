const {launch}=require('./executive-browser-support.cjs');const http=require('node:http');const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const shots=process.env.SHOT_DIR||fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rose-exec-'));
const root=path.resolve(__dirname,'..'), mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/executive.html';const browser=await launch();try{
for(const width of [390,1440]){
 const ctx=await browser.newContext({viewport:{width,height:900}});const page=await ctx.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));
 const id='123e4567-e89b-12d3-a456-426614174000', cid='123e4567-e89b-12d3-a456-426614174001';
 const backend={settings:{id:true,paused:false,mission:'Grow Amanda Rose affiliate commerce',last_tick:null,additional_budget_cents:0},campaigns:[],agents:[{id:'executive',title:'Executive Agent',active:true,mission:'Coordinate all workers.'}],tasks:[],events:[]};const reviews=[];let gate='missing',releasable,blockers=['not_published'],artworkLoads=0,reassign=null,enqueued=0;const fp='a'.repeat(64),fp2='b'.repeat(64);
 const status=()=>({campaign_id:cid,ready:gate==='ready',...(releasable===undefined?{}:{releasable,release_blockers:blockers}),state:gate,fingerprint:gate==='incomplete'?null:gate==='review_outdated'?fp2:fp,missing:reassign||(gate==='incomplete'?['image','affiliate']:[]),review:reviews.length?{decision:reviews.at(-1).p_decision,evidence:reviews.at(-1).p_evidence,created_at:new Date().toISOString(),matches:gate!=='review_outdated'}:null,preview:gate==='incomplete'?null:{product_id:id,name:'QA Blazer Dress',retailer_url:'https://example.com/'+'long-path-'.repeat(20)+'?variant=1',affiliate_url:'https://go.shopmy.us/p/TEST-FIXTURE',caption:'Synthetic caption with disclosure',image_type:'ai',artwork_path:'campaigns/'+cid+'/art.png'},publication:{available:false}});
 await page.route('https://project.supabase.invalid/**',async route=>{
  const req=route.request(), u=new URL(req.url()),p=u.pathname,method=req.method(),body=req.postDataJSON?.()||{};
  const ok=(json,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','content-range':'0-0/1'},body:JSON.stringify(json)});
  if(method==='OPTIONS')return ok(null);
  if(p==='/auth/v1/user')return ok({id});
  if(p==='/auth/v1/token')return ok({access_token:'test-token',refresh_token:'test-refresh',expires_in:3600,email:'qa@example.com'});
  if(p==='/auth/v1/logout')return ok({});
  if(p.endsWith('/shop_admins'))return ok([{user_id:id}]);
  if(p.endsWith('/rose_offer_catalog'))return ok([{id,name:'QA Blazer Dress',status:'draft'}]);
  if(p.endsWith('/rose_exec_settings')){if(method==='PATCH')Object.assign(backend.settings,body);return ok([backend.settings])}
  if(p.endsWith('/rose_exec_agents'))return ok(backend.agents);
  if(p.endsWith('/rose_exec_campaigns'))return ok(backend.campaigns);
  // The list is not needed for a review; the one record under review is.
  if(p.endsWith('/rose_exec_assets'))return ok(u.searchParams.has('object_path')?[{id:'art',kind:'campaign_image',source_note:'Synthetic artwork note, agreed [Compared. A person compared it with saved AI picture 1a2b3c4d: different pictures.]',object_path:u.searchParams.get('object_path').slice(3)}]:[]);
  if(p.endsWith('/rose_exec_tasks'))return ok(backend.tasks);
  if(p.endsWith('/rose_exec_events'))return ok(backend.events);
  if(p.endsWith('/rose_exec_enqueue')){assert.deepEqual(body,{p_product:id});if(reassign){enqueued++;gate='incomplete';reassign=null}if(!backend.campaigns.length)backend.campaigns.push({id:cid,product_id:id,product:{name:'QA Blazer Dress'},status:'queued',created_at:new Date().toISOString()});return ok(cid)}
  if(p.endsWith('/rose_exec_tick')){backend.settings.last_tick=new Date().toISOString();if(backend.campaigns.length){backend.campaigns[0].status='blocked';backend.tasks=[{campaign_id:cid,kind:'creative',status:'done',reason:'Creative brief prepared',output:{shots:['Full look','Detail','Lifestyle']}},{campaign_id:cid,kind:'affiliate',status:'blocked',reason:'Requires ShopMy'}];backend.agents.push({id:'creative-specialist',title:'Creative Director',active:true,mission:'Prepare briefs'});backend.events.push({event:'campaign_queued',detail:'QA Blazer Dress',created_at:new Date().toISOString()});}return ok({status:'ran',processed:1,enqueued:0})}
  if(p.endsWith('/rose_exec_publication_queue')){assert.deepEqual(body,{p_campaigns:[cid]});return gate==='missing'?ok({message:'Could not find the function'},404):ok([status()])}
  const none=require('./executive-no-library.cjs')(u);if(none)return ok(none,404);
  if(p.endsWith('/rose_exec_review_campaign')){if(body.p_fingerprint!==status().fingerprint)return ok({message:'Campaign changed since it was displayed; refresh and review again'},400);reviews.push(body);gate=body.p_decision==='approved'?'ready':'rejected';backend.campaigns[0].status=gate==='ready'?'ready':'blocked';return ok(status())}
  if(p==='/storage/v1/object/authenticated/rose-executive-assets/campaigns/'+cid+'/art.png'){assert.equal(req.headers().authorization,'Bearer test-token');if(++artworkLoads===1)return ok({message:'Synthetic outage'},503);return route.fulfill({status:200,contentType:'image/png',headers:{'access-control-allow-origin':'*'},body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')})}
  if(p.endsWith('/rose_exec_register')){backend.agents.push({id:body.p_id,title:body.p_title,active:true,mission:body.p_mission});return ok(body.p_id)}
  return ok({message:'Unexpected mocked request '+p},404)
 });
 await page.goto(url);await page.locator('#auth').waitFor({state:'visible'});assert.equal(await page.locator('#workspace').isVisible(),false);
 await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('test-only');await page.locator('#login button').click();await page.locator('#workspace').waitFor({state:'visible'});await page.locator('#product option').filter({hasText:'QA Blazer Dress'}).waitFor({state:'attached'});
 await page.selectOption('#product',id);await page.locator('#enqueue button').click();await page.locator('#campaigns h3').filter({hasText:'QA Blazer Dress'}).waitFor();assert.equal(await page.locator('#count-campaigns').innerText(),'1');

 // A database without the gate, even one labelled ready, must not look ready.
 const campaign=page.locator('#campaigns article'),badge=campaign.locator('.itemhead .pill').first(),panel=campaign.locator('.gate'),badgeIs=text=>page.waitForFunction(x=>document.querySelector('#campaigns article .itemhead .pill')?.textContent===x,text),reload=async()=>{await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='Updated and verified.')};
 assert.match(await panel.innerText(),/gate unavailable/);backend.campaigns[0].status='ready';await reload();assert.equal(await badge.innerText(),'unverified');assert.equal(await panel.locator('form').count(),0);
 gate='incomplete';backend.campaigns[0].status='blocked';await reload();assert.match(await panel.innerText(),/Reviewed private artwork/);assert.equal(await panel.locator('form').count(),0);
 // Recovery after a product edit is on the campaign itself and says what must be added again.
 const again=panel.getByRole('button',{name:'Assign to executive again'});assert.equal(await again.count(),0);
 for(const [missing,why] of [[['campaign','product'],/campaign was closed/],[['product'],/product changed after/]]){reassign=missing;await reload();assert.match(await panel.innerText(),why);assert.match(await panel.innerText(),/artwork and ShopMy evidence will not carry over/)}
 assert.match(await panel.locator('.reassign a').getAttribute('href'),/#campaign=[0-9a-f-]{36}$/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 await again.click();await page.waitForFunction(()=>/Assigned again\. Now add the artwork/.test(document.querySelector('#status').textContent));await again.waitFor({state:'detached'});assert.equal(enqueued,1);
 gate='on_hold';backend.campaigns[0].status='ready';await reload();assert.equal(await badge.innerText(),'unverified');assert.match(await panel.innerText(),/held by an administrator/);backend.campaigns[0].status='blocked';
 gate='review_required';await reload();await panel.locator('summary').click();const approve=panel.getByRole('button',{name:'Approve campaign'}),note='Synthetic combined review for test only';
 assert(await approve.isDisabled());await page.waitForFunction(()=>/could not be loaded/.test(document.querySelector('#status').textContent));assert(await approve.isDisabled());
 await panel.getByRole('button',{name:'Load the picture'}).click();await panel.locator('img').waitFor();
 await panel.locator('textarea').fill(note);await approve.click();await page.waitForFunction(()=>/Confirm every check/.test(document.querySelector('#status').textContent));assert.equal(reviews.length,0);
 assert.match(await panel.innerText(),/A person looked at both pictures and answered “Different pictures” for record 1a2b3c4d\. Check that this is right/);
 for(const c of await panel.locator('input[type=checkbox]').all())await c.check();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 gate='review_outdated';await approve.click();await page.waitForFunction(()=>/changed since/.test(document.querySelector('#status').textContent));assert.equal(reviews.length,0);
 gate='review_required';await approve.click();await page.waitForFunction(()=>/Campaign approved\. Nothing was published/.test(document.querySelector('#status').textContent));
 await badgeIs('ready');assert.match(await panel.innerText(),/Not published/);
 // Ready and releasable are shown separately; a missing flag is never releasable.
 assert.match(await panel.innerText(),/Not releasable: not confirmed/);releasable=false;await reload();assert.match(await panel.innerText(),/Not releasable: still a draft in Shop Manager/);assert.equal(await badge.innerText(),'ready');
 blockers=['scheduled'];await reload();assert.match(await panel.innerText(),/scheduled for later/);releasable=true;blockers=[];await reload();assert.match(await panel.innerText(),/Releasable now/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 assert.deepEqual(reviews[0],{p_campaign:cid,p_fingerprint:fp,p_decision:'approved',p_checks:{product_accuracy:true,authorized_likeness:true,image_type:true,claims_and_disclosure:true,affiliate_attribution:true},p_evidence:note+' [No child is shown.]'});
 gate='review_outdated';await reload();assert.equal(await badge.innerText(),'unverified');assert.match(await panel.innerText(),/review again/);
 await panel.locator('summary').click();await panel.locator('textarea').fill(note);await panel.getByRole('button',{name:'Reject',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='Campaign rejected.');await badgeIs('in progress');
 await campaign.locator('summary',{hasText:'Campaign tasks'}).click();assert.match(await page.locator('#campaigns').innerText(),/Save the ShopMy link/);assert.match(await page.locator('#campaigns').innerText(),/Full look/);
 await page.locator('#pause').click();await page.waitForFunction(()=>document.querySelector('#mode').textContent==='Paused');assert.equal(await page.locator('#run').isDisabled(),true);
 await page.locator('#pause').click();await page.waitForFunction(()=>document.querySelector('#mode').textContent==='Autopilot active');
 await page.locator('#register').evaluate(form=>form.parentElement.open=true);await page.locator('#agent-id').fill('qa-specialist');await page.locator('#agent-title').fill('QA Specialist');await page.locator('#agent-mission').fill('Evaluate approved drafts.');await page.locator('#register button').click();await page.getByText('QA Specialist',{exact:true}).waitFor();
 const overflow=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));assert.equal(overflow.scroll,overflow.client);assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(shots,'exec-'+width+'.png'),fullPage:true});
 await page.locator('#logout').click();await page.locator('#auth').waitFor({state:'visible'});assert.equal(await page.locator('#workspace').isVisible(),false);
 console.log('PASS '+width+'px: login, queue/campaign, task evidence, fail-closed readiness, separate releasable flag, reassign after product edit, artwork-gated review, approve/outdated/reject, pause/resume, register, logout, no overflow.');await ctx.close()
}
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
