const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(p==='/api/product-preview'){res.writeHead(422,{'content-type':'application/json'});return res.end(JSON.stringify({error:'QA unsupported retailer'}))}const file=path.join(root,p);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/mobile-capture.html';const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
try{for(const width of [390,1440]){
 const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width===390,isMobile:width===390});const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const user='123e4567-e89b-12d3-a456-426614174000',pid='123e4567-e89b-12d3-a456-426614174001',cid='123e4567-e89b-12d3-a456-426614174002';
 const url='https://www.fashionnova.com/products/qa?variant=123&affiliate=sample';let product=null,campaign=null,saveCalls=0,failReadback=true;
 await page.route('https://ufymqixqdtoaoljfnrca.supabase.co/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,method=req.method();
  const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  const ok=(value,status=200)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(value)});
  if(method==='OPTIONS')return ok(null);
  if(p==='/auth/v1/token')return ok({access_token:'test-token',refresh_token:'test-refresh',expires_in:3600});
  assert.equal(req.headers().authorization,'Bearer test-token');
  if(p==='/auth/v1/user')return ok({id:user});
  if(p==='/auth/v1/logout')return ok({});
  if(p.endsWith('/shop_admins'))return ok([{user_id:user}]);
  if(p.endsWith('/rose_find_offer_url'))return ok(product?[product]:[]);
  if(p.endsWith('/rose_exec_capture_mobile')){
   const b=req.postDataJSON();saveCalls++;assert.equal(b.p_capture.url,url);assert(!('status' in b.p_capture));assert.equal(b.p_category,'fashion');assert.equal(b.p_capture.source,'safari_share');
   if(!product){product={id:pid,name:b.p_capture.name,url:b.p_capture.url,status:'draft',category:b.p_category};campaign={id:cid,product_id:pid,status:'queued'};return ok({product_id:pid,campaign_id:cid,reused:false})}
   return ok({product_id:pid,campaign_id:cid,reused:true});
  }
  if(p.endsWith('/shopping_offers'))return ok(product?[product]:[]);
  if(p.endsWith('/rose_exec_campaigns')){if(failReadback){failReadback=false;return ok([])}return ok(campaign?[campaign]:[])}
  return ok({message:'Unexpected request '+p},404);
 });
 await page.goto(base);
 await page.locator('#setup').waitFor();await page.waitForFunction(()=>!document.querySelector('#copy-script').disabled);
 assert.equal(await page.locator('#workspace').isVisible(),false);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 const data={version:1,name:'QA dress',url,brand:'QA Brand',price:'29.99',currency:'USD',description:'QA sample'};
 await page.goto(base+'#rose-import='+encodeURIComponent(JSON.stringify(data)));
 await page.locator('#auth').waitFor({state:'visible'});assert.equal(saveCalls,0);assert.equal(new URL(page.url()).hash,'');
 await page.reload();await page.locator('#auth').waitFor({state:'visible'});assert.match(await page.locator('#status').innerText(),/captured product/);
 await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('test-only');await page.locator('#login button').click();await page.locator('#workspace').waitFor();
 assert.equal(await page.locator('[name=name]').inputValue(),'QA dress');assert.equal(await page.locator('[name=url]').inputValue(),url);assert.equal(await page.locator('[name=category]').inputValue(),'fashion');
 await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('read-back could not be verified'));assert.equal(saveCalls,1);assert.equal(await page.locator('#success').isVisible(),false);
 await page.locator('#save').click();await page.locator('#success').waitFor();assert.equal(saveCalls,2);assert.match(await page.locator('#receipt').innerText(),/Existing product reused: QA dress/);assert.equal(product.status,'draft');
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('rose_mobile_capture_v1')),null);
 // Same-origin sign in persists across a second capture.
 await page.goto(base+'#rose-url='+encodeURIComponent('https://example.com/another-product?color=blue'));
 await page.locator('#workspace').waitFor();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Automatic preview unavailable'));
 assert.equal(await page.locator('[name=url]').inputValue(),'https://example.com/another-product?color=blue');
 await page.locator('#discard').click();await page.locator('#setup').waitFor();assert.equal(saveCalls,2);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);assert.deepEqual(errors,[]);
 await ctx.close();console.log('PASS '+width+'px: Safari fragment, login/reload, exact URL, private save/queue receipt, retry, URL fallback, discard, no overflow');
}}
finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
