const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/executive-creative.html';const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});try{
for(const width of [390,1440]){
 const ctx=await browser.newContext({viewport:{width,height:900},acceptDownloads:true});const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const id='123e4567-e89b-12d3-a456-426614174000',cid='123e4567-e89b-12d3-a456-426614174001',rev='2026-12-20T12:00:00Z',assets=[],objects=new Map(),calls=[];
 const campaigns=[{id:cid,product:{name:'QA Blazer Dress',url:'https://example.com/test',source_updated_at:rev},status:'blocked'}],tasks=[{campaign_id:cid,kind:'creative',status:'done',output:{shots:['Full look','Detail','Lifestyle']}},{campaign_id:cid,kind:'affiliate',status:'blocked'},{campaign_id:cid,kind:'image',status:'blocked'}];
 await page.route('https://ufymqixqdtoaoljfnrca.supabase.co/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,method=req.method();
  const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  const ok=(value,status=200)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(value)});
  if(method==='OPTIONS')return ok(null);
  if(p==='/auth/v1/token')return ok({access_token:'test-token',refresh_token:'test-refresh',expires_in:3600});
  assert.equal(req.headers().authorization,'Bearer test-token');
  if(p==='/auth/v1/user')return ok({id});
  if(p==='/auth/v1/logout')return ok({});
  if(p.endsWith('/shop_admins'))return ok([{user_id:id}]);
  if(p.endsWith('/rose_exec_campaigns'))return ok(campaigns);
  if(p.endsWith('/rose_exec_tasks'))return ok(tasks);
  if(p.endsWith('/rose_exec_assets'))return ok(assets);
  if(p.startsWith('/storage/v1/object/rose-executive-assets/')&&method==='POST'){
   assert.equal(req.headers()['content-type'],'image/png');assert.equal(req.headers()['x-upsert'],'false');
   const name=decodeURIComponent(p.split('/rose-executive-assets/')[1]);objects.set(name,req.postDataBuffer());calls.push('binary-upload');return ok({Key:name});
  }
  if(p.startsWith('/storage/v1/object/authenticated/rose-executive-assets/')){
   const name=decodeURIComponent(p.split('/rose-executive-assets/')[1]);assert(objects.has(name));return route.fulfill({status:200,contentType:'image/png',headers:cors,body:objects.get(name)});
  }
  if(p.endsWith('/rose_exec_register_asset')){
   const b=req.postDataJSON();assert(objects.has(b.p_path));const a={id:String(assets.length+1),object_path:b.p_path,kind:b.p_kind,campaign_id:b.p_campaign,reference_id:b.p_reference,source_revision:b.p_campaign?rev:null,source_note:b.p_note,created_at:rev};assets.push(a);return ok(a.id);
  }
  if(p.endsWith('/rose_exec_attach_asset')){const b=req.postDataJSON();assert.equal(b.p_campaign,cid);assert.equal(b.p_asset,'2');assert(b.p_evidence.length>=20);tasks[2].status='done';calls.push('attach-image');return ok(null)}
  if(p.endsWith('/rose_exec_attach_affiliate')){const b=req.postDataJSON();assert.equal(b.p_campaign,cid);assert.equal(b.p_url,'https://go.shopmy.us/p/TEST-FIXTURE');tasks[1].status='done';calls.push('attach-affiliate');return ok(null)}
  return ok({message:'Unexpected mocked request '+p},404);
 });
 await page.goto(url);assert.equal(await page.locator('#workspace').isVisible(),false);
 await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('test-only');await page.locator('#login button').click();await page.getByText('QA Blazer Dress',{exact:true}).last().waitFor();
 assert(await page.locator('#image-form button').isDisabled());
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=20;c.height=20;const x=c.getContext('2d');x.fillStyle='red';x.fillRect(0,0,20,20);return c.toDataURL('image/png').split(',')[1]});
 const file={name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
 await page.locator('#reference-file').setInputFiles(file);await page.locator('#reference-note').fill('Synthetic image authorization for test only');await page.locator('#reference-confirm').check();await page.locator('#reference-form button').click();
 await page.locator('#references article').waitFor();assert.equal(calls.length,1);
 await page.selectOption('#likeness','1');await page.locator('#image-file').setInputFiles(file);await page.locator('#image-note').fill('Synthetic image exported for test only');await page.locator('#image-form button').click();
 await page.locator('#artwork article').waitFor();assert.equal(calls.length,2);assert.equal(tasks[2].status,'blocked');
 await page.locator('#artwork button').click();await page.locator('#viewer').waitFor();await page.waitForFunction(()=>document.querySelector('#preview').naturalWidth===20);
 await page.locator('#image-evidence').fill('Synthetic checked image fidelity and likeness');await page.locator('#image-confirm').check();await page.locator('#attach-form button').click();await page.waitForFunction(()=>document.querySelector('#brief').textContent.includes('Image: done'));
 await page.locator('#affiliate-url').fill('https://go.shopmy.us/p/TEST-FIXTURE');await page.locator('#affiliate-note').fill('Synthetic account attribution review only');await page.locator('#affiliate-confirm').check();await page.locator('#affiliate-form button').click();await page.waitForFunction(()=>document.querySelector('#brief').textContent.includes('ShopMy: done'));
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#packet').click()]);assert.equal(download.suggestedFilename(),'campaign-'+cid+'.json');
 assert.deepEqual(calls,['binary-upload','binary-upload','attach-image','attach-affiliate']);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);assert.deepEqual(errors,[]);
 await page.locator('#logout').click();await page.locator('#auth').waitFor({state:'visible'});assert.equal(await page.locator('#workspace').isVisible(),false);assert.equal(await page.locator('#preview').getAttribute('src'),null);
 console.log('PASS '+width+'px private intake, binary upload, preview, segregated review, affiliate evidence, production packet, logout and overflow');await ctx.close();
}
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
