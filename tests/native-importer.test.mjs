import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtemp,readFile,cp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,extname} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import WebSocket from 'ws';

const app=resolve(process.argv[2]||'.');
const temp=await mkdtemp(join(tmpdir(),'rose-native-'));
const profile=join(temp,'profile'),extension=join(temp,'extension');
await cp(join(app,'extension/product-importer'),extension,{recursive:true});
const manifest=JSON.parse(await readFile(join(extension,'manifest.json'),'utf8'));
// Bind the real toolbar action to a keyboard shortcut for test automation.
manifest.commands={...manifest.commands,_execute_action:{suggested_key:{default:'Ctrl+Shift+Y'}}};
await writeFile(join(extension,'manifest.json'),JSON.stringify(manifest));

const chrome=spawn(chromium.executablePath(),[
 '--no-sandbox','--no-first-run','--no-default-browser-check',
 '--disable-default-apps','--disable-background-networking','--window-size=1320,960',
 '--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',
 '--user-data-dir='+profile,'--disable-extensions-except='+extension,
 '--load-extension='+extension,'about:blank'
],{stdio:['ignore','ignore','pipe']});
let chromeLog='';
chrome.stderr.on('data',d=>{chromeLog=(chromeLog+d).slice(-4500);});

async function until(fn,label){
 for(let i=0;i<100;i++){
  try{const result=await fn();if(result)return result;}catch{}
  await delay(100);
 }
 throw Error('Timed out waiting for '+label);
}

const origin='https://amanda-rose-website.vercel.app';
const liveVendor=process.env.LIVE_VENDOR_URL;
const batch=process.env.NATIVE_IMPORT_BATCH==='1';
const vendor=liveVendor||'https://vendor-fixture.example/item/test-dress?variant=cream&affiliate=fixture';
const secondVendor='https://vendor-fixture.example/item/test-coat?variant=black&affiliate=fixture';
const fixtureName='Amanda QA Vendor';
const product={
 '@context':'https://schema.org','@type':'Product',name:'Native QA Dress',brand:{name:'QA Vendor'},
 description:'Disposable extension test',image:'https://vendor-fixture.example/dress.png',
 offers:{'@type':'Offer',price:'47.25',priceCurrency:'USD',url:vendor}
};
const media={'js':'text/javascript','html':'text/html','css':'text/css','json':'application/json','svg':'image/svg+xml','png':'image/png','woff2':'font/woff2'};
let browser, socket, context, stored=null, signedIn=false;
const drafts=[];
try {
 const portFile=await until(()=>readFile(join(profile,'DevToolsActivePort'),'utf8'),'Chrome debugger');
 const [port,endpoint]=portFile.trim().split('\n');
 browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);
 socket=new WebSocket('ws://127.0.0.1:'+port+endpoint);
 const pending=new Map();
 let nextId=0;
 socket.on('message',data=>{
  const response=JSON.parse(data);
  const cb=pending.get(response.id);
  if(!cb)return;
  pending.delete(response.id);
  if(response.error)cb.reject(Error(response.error.message));
  else cb.resolve(response.result);
 });
 await new Promise((done,reject)=>{socket.once('open',done);socket.once('error',reject);});
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
  const id=++nextId;
  pending.set(id,{resolve,reject});
  socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
 });
 async function popupResult(sessionId,expression){
  const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,returnByValue:true},sessionId);
  if(exceptionDetails)throw Error(exceptionDetails.text);
  return result.value;
 }
 async function popupClick(sessionId,selector){
  const {x,y}=await popupResult(sessionId,`(()=>{const node=document.querySelector(${JSON.stringify(selector)});
   if(!node||node.disabled)throw Error('Control unavailable');
   node.scrollIntoView({block:'center'});const box=node.getBoundingClientRect();return {x:box.x+box.width/2,y:box.y+box.height/2};})()`);
  for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1},sessionId);
 }
 context=browser.contexts()[0];
 await context.route('https://vendor-fixture.example/**',route=>{
  const request=route.request().url();
  if(request===vendor||request===secondVendor){
   const item=request===vendor?product:{...product,name:'Native QA Coat',offers:{...product.offers,price:'82.00',url:secondVendor}};
   return route.fulfill({contentType:'text/html',body:'<title>'+fixtureName+' '+item.name+'</title><h1>'+item.name+'</h1><script type="application/ld+json">'+JSON.stringify(item)+'</script>'});
  }
  return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIAAAUAASOKph4AAAAASUVORK5CYII=','base64')});
 });
 if(!liveVendor)await context.route(origin+'/**',async route=>{
  const target=new URL(route.request().url());
  const file=join(app,target.pathname);
  try{await route.fulfill({body:await readFile(file),contentType:media[extname(file).slice(1)]||'application/octet-stream'});}
  catch{await route.fulfill({status:404,body:'Fixture resource missing'});}
 });
 if(!liveVendor)await context.route('**/*.supabase.co/**',async route=>{
  const req=route.request();
  const url=new URL(req.url());
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,apikey,content-type,prefer','access-control-allow-methods':'GET,OPTIONS,POST,PATCH','access-control-expose-headers':'content-range','content-range':'*/0'};
  const reply=(json,status=200)=>route.fulfill({status,headers,json});
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(url.pathname==='/auth/v1/token'){signedIn=true;return reply({access_token:'isolated-token',refresh_token:'isolated-refresh',expires_in:3600});}
  if(url.pathname==='/auth/v1/user')return reply({id:'fixture-admin'});
  if(url.pathname.endsWith('/shop_admins'))return reply([{user_id:'fixture-admin'}]);
  if(url.pathname.endsWith('/rpc/rose_find_offer_url')){assert.ok(signedIn);return reply(drafts.filter(row=>row.url===req.postDataJSON().p_url));}
  if(url.pathname.endsWith('/shopping_offers')){
   assert.ok(signedIn);
   if(req.method()==='POST'){stored={id:'qa-offer-'+(drafts.length+1),...req.postDataJSON()};drafts.push(stored);return reply([stored]);}
   return reply(drafts.filter(row=>'eq.'+row.id===url.searchParams.get('id')));
  }
  if(url.pathname.endsWith('/rose_offer_catalog'))return reply(drafts);
  return reply([]);
 });
 const page=context.pages()[0]||await context.newPage();
 const response=await page.goto(vendor,{waitUntil:'domcontentloaded',timeout:20000});
 if(liveVendor){
  assert.ok(response?.ok(),'Retailer unavailable to test browser: HTTP '+response?.status());
  assert.ok(new URL(page.url()).hostname.endsWith('fashionnova.com'),'Unexpected retailer redirect');
  await page.getByRole('heading',{name:/Akaira Blazer Dress/i}).first().waitFor({timeout:10000});
 }
 async function openNativePopup(){
   const windowTitle=await page.title();
  await page.bringToFront();
  const win=await until(()=>{
   const ids=execFileSync('xdotool',['search','--onlyvisible','--name',windowTitle],{encoding:'utf8'}).trim().split('\n');
   return ids.at(-1);
  },'visible browser window');
  execFileSync('xdotool',['windowfocus','--sync',win,'key','--clearmodifiers','ctrl+shift+y'],{timeout:8000});
  const popup=await until(async ()=>{
   const {targetInfos}=await send('Target.getTargets');
   return targetInfos.find(t=>t.url.startsWith('chrome-extension://')&&t.url.endsWith('/popup.html'));
  },'native action popup');
  const {sessionId}=await send('Target.attachToTarget',{targetId:popup.targetId,flatten:true});
  await until(()=>popupResult(sessionId,"document.readyState==='complete' && !!document.querySelector('#capture')?.onclick"),'Capture button');
  await popupClick(sessionId,'#capture');
  return {sessionId,targetId:popup.targetId};
 }
 const {sessionId,targetId}=await openNativePopup();
 const capturedName=await until(()=>popupResult(sessionId,"document.querySelector('#name')?.textContent"),'captured name');
 if(liveVendor)assert.match(capturedName,/Akaira Blazer Dress/i);
 else {
  assert.equal(capturedName,'Native QA Dress');
  assert.match(await popupResult(sessionId,"document.querySelector('#price').textContent"),/USD 47\.25/);
 }
 if(batch){
  await popupClick(sessionId,'#queue-add');
  await until(()=>popupResult(sessionId,"document.querySelector('#queue-count')?.textContent==='1'"),'first queued product');
  execFileSync('xdotool',['key','Escape'],{timeout:8000});
  await until(async()=>!(await send('Target.getTargets')).targetInfos.some(target=>target.targetId===targetId),'closed action popup');
  await page.goto(secondVendor);
  const second=await openNativePopup();
  try{
   const secondName=await until(()=>popupResult(second.sessionId,"document.querySelector('#name')?.textContent"),'second captured product');
   assert.equal(secondName,'Native QA Coat');
  }catch(error){
   console.error({vendorTab:page.url(),popupStatus:await popupResult(second.sessionId,"document.querySelector('#status')?.textContent").catch(()=>null)});
   throw error;
  }
  assert.equal(await popupResult(second.sessionId,"document.querySelector('#queue-count').textContent"),'1');
  await popupClick(second.sessionId,'#queue-add');
  await until(()=>popupResult(second.sessionId,"document.querySelector('#queue-count')?.textContent==='2'"),'both queued products');
  await popupClick(second.sessionId,'#queue-add');
  await until(()=>popupResult(second.sessionId,"document.querySelector('#queue-status')?.textContent.includes('Already queued')"),'queue duplicate rejection');
  assert.equal(await popupResult(second.sessionId,"document.querySelectorAll('#queue-list input:checked').length"),2);
  const batchErrors=[];
  context.on('weberror',error=>batchErrors.push(error.error().message));
  const tabOpened=context.waitForEvent('page');
  // Invoke the batch button in the real popup without relying on toolbar popup
  // viewport clipping after the selected-capture list expands.
  await popupResult(second.sessionId,"document.querySelector('#queue-open').click()").catch(error=>{if(!/session|target/i.test(error.message))throw error;});
  const editor=await tabOpened;
  await editor.waitForURL(url=>url.origin===origin&&url.pathname==='/offer-editor.html');
  await editor.waitForLoadState('load');
  // Chromium may start an extension-created tab before routing is installed
  // on its CDP target. Verify the intact handoff and reload through our fixture.
  if(!await editor.evaluate(()=>!!window.RoseBatchImport)){
   assert.ok(new URL(editor.url()).hash.startsWith('#rose-batch='),'Native batch handoff lost its fragment');
   await editor.reload({waitUntil:'domcontentloaded'});
  }
  const panel=editor.locator('#capture-batch');
  try{
   await panel.getByText('Native QA Dress',{exact:true}).waitFor({timeout:12000});
   await panel.getByText('Native QA Coat',{exact:true}).waitFor({timeout:8000});
  }catch(error){
   console.error({batchErrors,editorPath:new URL(editor.url()).pathname,heading:await editor.title(),runtime:await editor.evaluate(()=>({fragment:location.hash.slice(0,12),queue:!!window.RoseCaptureQueue,batch:!!window.RoseBatchImport,stored:!!sessionStorage.getItem('rose-pending-batch-v1'),scripts:[...document.scripts].map(s=>s.getAttribute('src')).filter(Boolean).slice(-5)})),batchText:await panel.innerText({timeout:1500}).catch(()=>''),main:await editor.locator('main').innerText({timeout:1500}).then(s=>s.slice(0,700)).catch(()=>'' )});
   throw error;
  }
  const save=panel.getByRole('button',{name:'Save selected as drafts'});
  await save.click();
  await panel.getByText('Sign in to Shop Manager before saving drafts.').waitFor();
  assert.equal(drafts.length,0);
  await editor.reload();
  await panel.getByRole('heading',{name:'Resume capture batch'}).waitFor({timeout:8000});
  await editor.locator('#email').fill('fixture@example.test');
  await editor.locator('#password').fill('test-only-password');
  await editor.locator('#login button').click();
  await editor.locator('#workspace').waitFor();
  await panel.getByLabel('Set department for selected products').selectOption('fashion');
  await save.click();
  await panel.getByText('2 verified draft(s) · 0 existing product(s) · 0 failed.',{exact:false}).waitFor({timeout:12000});
  assert.equal(drafts.length,2);
  assert.ok(drafts.every(row=>row.status==='draft'&&row.featured===false&&row.category==='fashion'));
  assert.deepEqual(new Map(drafts.map(row=>[row.url,Number(row.catalog.imported_price)])),new Map([[vendor,47.25],[secondVendor,82]]));
  console.log('PASS 1.2.0 native two-product queue, persistent popup, duplicate protection, authenticated batch recovery and isolated draft saves');
 } else {
 const editorPromise=context.waitForEvent('page');
 await popupClick(sessionId,'#open').catch(error=>{if(!/session|target/i.test(error.message))throw error;});
 const editor=await editorPromise;
 await editor.getByRole('heading',{name:'Product captured from vendor'}).waitFor({timeout:12000});
 await editor.getByRole('button',{name:'Use captured product',exact:true}).click();
 await editor.getByText('Sign in to Shop Manager first, then use the captured product.',{exact:true}).waitFor({timeout:8000});
 assert.equal(stored,null);
 if(liveVendor){
  assert.match(await editor.locator('main').innerText(),/Akaira Blazer Dress/i);
  console.log('PASS live vendor toolbar capture reaches protected production Shop Manager; no production save');
 } else {
 if(manifest.version!=='1.0.0'){
  await editor.reload();
  await editor.getByRole('heading',{name:'Resume captured product',exact:true}).waitFor();
 }
 await editor.locator('#email').fill('fixture@example.test');
 await editor.locator('#password').fill('test-only-password');
 await editor.locator('#login button').click();
 await editor.locator('#workspace').waitFor();
 await editor.getByRole('button',{name:'Use captured product',exact:true}).click();
 await editor.getByText(/Captured details filled in as a new draft/).waitFor({timeout:8000});
 assert.equal(await editor.locator('#offer-form [name="url"]').inputValue(),vendor);
 assert.equal(await editor.locator('#offer-form [name="price"]').inputValue(),'47.25');
 await editor.getByRole('button',{name:'Save offer',exact:true}).click();
 await editor.getByText(/Product saved successfully/).waitFor({timeout:12000});
 assert.equal(stored.status,'draft');
 assert.equal(stored.featured,false);
 assert.equal(stored.url,vendor);
 console.log('PASS '+manifest.version+' native action popup, activeTab and script capture, Shop Manager handoff, sign-in boundary, isolated draft save');
 }
 }
}catch(error){
 console.error(chromeLog);
 if(socket?.readyState===1)socket.close();
 throw error;
}finally{
 socket?.close();
 await browser?.close();
 chrome.kill('SIGTERM');
 await Promise.race([new Promise(r=>chrome.once('exit',r)),delay(3000)]);
 await rm(temp,{recursive:true,force:true,maxRetries:2}).catch(()=>{});
}
