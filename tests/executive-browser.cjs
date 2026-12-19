const {chromium}=require('playwright');const http=require('node:http');const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'), mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/executive.html';const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});try{
for(const width of [390,1440]){
 const ctx=await browser.newContext({viewport:{width,height:900}});const page=await ctx.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));
 const id='123e4567-e89b-12d3-a456-426614174000', cid='123e4567-e89b-12d3-a456-426614174001';
 const backend={settings:{id:true,paused:false,mission:'Grow Amanda Rose affiliate commerce',last_tick:null,additional_budget_cents:0},campaigns:[],agents:[{id:'executive',title:'Executive Agent',active:true,mission:'Coordinate all workers.'}],tasks:[],events:[]};
 await page.route('https://ufymqixqdtoaoljfnrca.supabase.co/**',async route=>{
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
  if(p.endsWith('/rose_exec_tasks'))return ok(backend.tasks);
  if(p.endsWith('/rose_exec_events'))return ok(backend.events);
  if(p.endsWith('/rose_exec_enqueue')){if(!backend.campaigns.length)backend.campaigns.push({id:cid,product_id:id,product:{name:'QA Blazer Dress'},status:'queued',created_at:new Date().toISOString()});return ok(cid)}
  if(p.endsWith('/rose_exec_tick')){backend.settings.last_tick=new Date().toISOString();if(backend.campaigns.length){backend.campaigns[0].status='blocked';backend.tasks=[{campaign_id:cid,kind:'creative',status:'done',reason:'Creative brief prepared',output:{shots:['Full look','Detail','Lifestyle']}},{campaign_id:cid,kind:'affiliate',status:'blocked',reason:'Requires ShopMy'}];backend.agents.push({id:'creative-specialist',title:'Creative Director',active:true,mission:'Prepare briefs'});backend.events.push({event:'campaign_queued',detail:'QA Blazer Dress',created_at:new Date().toISOString()});}return ok({status:'ran',processed:1,enqueued:0})}
  if(p.endsWith('/rose_exec_register')){backend.agents.push({id:body.p_id,title:body.p_title,active:true,mission:body.p_mission});return ok(body.p_id)}
  return ok({message:'Unexpected mocked request '+p},404)
 });
 await page.goto(url);await page.locator('#auth').waitFor({state:'visible'});assert.equal(await page.locator('#workspace').isVisible(),false);
 await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('test-only');await page.locator('#login button').click();await page.locator('#workspace').waitFor({state:'visible'});await page.locator('#product option').filter({hasText:'QA Blazer Dress'}).waitFor({state:'attached'});
 await page.selectOption('#product',id);await page.locator('#enqueue button').click();await page.locator('#campaigns h3').filter({hasText:'QA Blazer Dress'}).waitFor();assert.equal(await page.locator('#count-campaigns').innerText(),'1');
 await page.locator('#campaigns summary').click();assert.match(await page.locator('#campaigns').innerText(),/Requires ShopMy/);assert.match(await page.locator('#campaigns').innerText(),/Full look/);
 await page.locator('#pause').click();await page.waitForFunction(()=>document.querySelector('#mode').textContent==='Paused');assert.equal(await page.locator('#run').isDisabled(),true);
 await page.locator('#pause').click();await page.waitForFunction(()=>document.querySelector('#mode').textContent==='Autopilot active');
 await page.locator('#register').evaluate(form=>form.parentElement.open=true);await page.locator('#agent-id').fill('qa-specialist');await page.locator('#agent-title').fill('QA Specialist');await page.locator('#agent-mission').fill('Evaluate approved drafts.');await page.locator('#register button').click();await page.getByText('QA Specialist',{exact:true}).waitFor();
 const overflow=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));assert.equal(overflow.scroll,overflow.client);assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(root,'exec-'+width+'.png'),fullPage:true});
 await page.locator('#logout').click();await page.locator('#auth').waitFor({state:'visible'});assert.equal(await page.locator('#workspace').isVisible(),false);
 console.log('PASS '+width+'px: login, queue/campaign, task evidence, pause/resume, register, logout, no overflow.');await ctx.close()
}
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
