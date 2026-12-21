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
// Exercise the actual downloadable package, not an unbundled source copy.
execFileSync('unzip',['-q',join(app,'downloads/amanda-rose-product-importer.zip'),'-d',extension]);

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
const batchMode=process.env.IMPORTER_BATCH==='1' && !liveVendor;
const vendorTwo='https://vendor-fixture.example/item/second?variant=red&affiliate=fixture';
const vendor=liveVendor||'https://vendor-fixture.example/item/test-dress?variant=cream&affiliate=fixture';
const fixtureName='Amanda QA Vendor';
const product={
 '@context':'https://schema.org','@type':'Product',name:'Native QA Dress',brand:{name:'QA Vendor'},
 description:'Disposable extension test',image:'https://vendor-fixture.example/dress.png',
 offers:{'@type':'Offer',price:'47.25',priceCurrency:'USD',url:vendor}
};
const media={'js':'text/javascript','html':'text/html','css':'text/css','json':'application/json','svg':'image/svg+xml','png':'image/png','woff2':'font/woff2'};
let browser, socket, context, stored=null, signedIn=false;
const rows=[];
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
   node.scrollIntoView({block:'center',behavior:'instant'});const box=node.getBoundingClientRect();const x=box.x+box.width/2,y=box.y+box.height/2;const hit=document.elementFromPoint(x,y);if(!node.contains(hit))throw Error('Incorrect popup hit target: '+hit?.id);return {x,y};})()`);
  for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1},sessionId);
 }
 context=browser.contexts()[0];
 await context.route('https://vendor-fixture.example/**',route=>{
  if(route.request().url()===vendorTwo)return route.fulfill({contentType:'text/html',body:'<title>'+fixtureName+'</title><h1>Native QA Second</h1><script type="application/ld+json">'+JSON.stringify({...product,name:'Native QA Second',offers:{...product.offers,url:vendorTwo,price:'18.50'}})+'</script>'});
  if(route.request().url()===vendor)return route.fulfill({contentType:'text/html',body:'<title>'+fixtureName+'</title><h1>Native QA Dress</h1><script type="application/ld+json">'+JSON.stringify(product)+'</script>'});
  return route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIAAAUAASOKph4AAAAASUVORK5CYII=','base64')});
 });
 const fixturePages=new WeakSet();let fixtureNavigationCount=0;
 const serveCandidate=async route=>{
  const target=new URL(route.request().url());
  if(target.pathname==='/offer-editor.html'&&route.request().isNavigationRequest()){fixtureNavigationCount++;try{fixturePages.add(route.request().frame().page())}catch{}}
  if(target.pathname==='/offer-editor.html'||target.pathname.includes('queue.js')||target.pathname.includes('batch-import'))console.log('Fixture resource '+target.pathname);
  const file=join(app,target.pathname);
  try{await route.fulfill({body:await readFile(file),contentType:media[extname(file).slice(1)]||'application/octet-stream'});}
  catch{await route.fulfill({status:404,body:'Fixture resource missing'});}
 };
 if(!liveVendor)await context.route(origin+'/**',serveCandidate);
 if(!liveVendor)await context.route('**/*.supabase.co/**',async route=>{
  const req=route.request();
  const url=new URL(req.url());
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,apikey,content-type,prefer','access-control-allow-methods':'GET,OPTIONS,POST,PATCH','access-control-expose-headers':'content-range','content-range':'*/0'};
  const reply=(json,status=200)=>route.fulfill({status,headers,json});
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(url.pathname==='/auth/v1/token'){signedIn=true;return reply({access_token:'isolated-token',refresh_token:'isolated-refresh',expires_in:3600});}
  if(url.pathname==='/auth/v1/user')return reply({id:'fixture-admin'});
  if(url.pathname.endsWith('/shop_admins'))return reply([{user_id:'fixture-admin'}]);
  if(url.pathname.endsWith('/rpc/rose_find_offer_url')){assert.ok(signedIn);const identity=v=>new URL(v).pathname.replace(/\/$/,'');return reply(rows.filter(x=>identity(x.url)===identity(req.postDataJSON().p_url)));}
  if(url.pathname.endsWith('/shopping_offers')){
   assert.ok(signedIn);
   if(req.method()==='POST'){stored={id:'qa-offer-'+(rows.length+1),...req.postDataJSON()};rows.push(stored);return reply([stored]);}
   return reply(url.searchParams.has('id')?rows.filter(x=>'eq.'+x.id===url.searchParams.get('id')):rows);
  }
  if(url.pathname.endsWith('/rose_offer_catalog'))return reply(rows);
  return reply([]);
 });
 const page=context.pages()[0]||await context.newPage();
 const response=await page.goto(vendor,{waitUntil:'domcontentloaded',timeout:20000});
 if(liveVendor){
  assert.ok(response?.ok(),'Retailer unavailable to test browser: HTTP '+response?.status());
  assert.ok(new URL(page.url()).hostname.endsWith('fashionnova.com'),'Unexpected retailer redirect');
  await page.getByRole('heading',{name:/Akaira Blazer Dress/i}).first().waitFor({timeout:10000});
 }
 async function openPopup(page) {
  const windowTitle=liveVendor?await page.title():fixtureName;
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
  await until(()=>popupResult(sessionId,"document.readyState === 'complete' && typeof document.querySelector('#capture')?.onclick === 'function' && (!document.querySelector('#queue-count') || typeof document.querySelector('#queue-add')?.onclick === 'function')"),'native popup scripts initialized and persisted queue restored');
  return sessionId;
 }
 async function closePopup(){
  execFileSync('xdotool',['key','Escape']);
  await until(async()=>!(await send('Target.getTargets')).targetInfos.some(t=>t.url.startsWith('chrome-extension://')&&t.url.endsWith('/popup.html')),'popup closed');
 }
 async function verifyBatchHandoff(editor,beforeNavigationCount) {
  editor.on('pageerror',error=>console.error('Editor script error: '+error.message));
  await editor.waitForURL(u=>u.origin===origin&&u.pathname==='/offer-editor.html',{timeout:12000});
  await editor.waitForLoadState('domcontentloaded');
  const panel=editor.locator('#capture-batch');
  // Extension-created tabs may navigate before Playwright attaches context routing.
  // Never substitute a generated payload: retry only the exact real native URL if
  // it reached the live read-only page instead of the checked-out fixture.
  const routed=()=>fixturePages.has(editor)||fixtureNavigationCount>beforeNavigationCount;
  if(!routed()){
   const nativeURL=new URL(editor.url());
   assert.ok(nativeURL.hash.startsWith('#rose-batch='),'Native handoff lost its batch fragment; not a fixture-routing retry');
   const payload=JSON.parse(decodeURIComponent(nativeURL.hash.slice('#rose-batch='.length)));
   assert.equal(payload.version,1);
   assert.deepEqual(payload.items.map(x=>x.url),[vendor,vendorTwo]);
   console.log('Native batch URL independently verified; first navigation missed fixture interception. Reloading exact handoff against isolated candidate.');
   await editor.route(origin+'/**',serveCandidate);
   await editor.reload({waitUntil:'domcontentloaded'});
  }
  assert.ok(routed(),'Candidate fixture not intercepted; refusing authentication or save');
  await panel.getByRole('heading',{name:'Review capture batch'}).waitFor({timeout:12000});
  return panel;
 }
 let sessionId=await openPopup(page);
 await popupClick(sessionId,'#capture');
 const capturedName=await until(()=>popupResult(sessionId,"document.querySelector('#name')?.textContent"),'captured name');
 if(liveVendor)assert.match(capturedName,/Akaira Blazer Dress/i);
 else {
  assert.equal(capturedName,'Native QA Dress');
  assert.match(await popupResult(sessionId,"document.querySelector('#price').textContent"),/USD 47\.25/);
 }
 if(batchMode){
  assert.equal(manifest.version,'1.2.0');
  await popupClick(sessionId,'#queue-add');
  await until(async()=>await popupResult(sessionId,"document.querySelector('#queue-count').textContent")==='1','first queued capture');
  await closePopup();
  sessionId=await openPopup(page);
  assert.equal(await popupResult(sessionId,"document.querySelector('#queue-count').textContent"),'1');
  await popupClick(sessionId,'#capture');
  await until(()=>popupResult(sessionId,"document.querySelector('#name')?.textContent"),'repeat capture');
  await popupClick(sessionId,'#queue-add');
  await until(async()=> (await popupResult(sessionId,"document.querySelector('#queue-status').textContent")).includes('Already queued'),'duplicate protection');
  await closePopup();
  await page.goto(vendorTwo,{waitUntil:'domcontentloaded'});
  sessionId=await openPopup(page);
  assert.equal(await popupResult(sessionId,"document.querySelector('#queue-count').textContent"),'1');
  await popupClick(sessionId,'#capture');
  assert.equal(await until(()=>popupResult(sessionId,"document.querySelector('#name')?.textContent"),'second capture'),'Native QA Second');
  await popupClick(sessionId,'#queue-add');
  await until(async()=>await popupResult(sessionId,"document.querySelector('#queue-count').textContent")==='2','second queued capture');
  const beforeBatch=fixtureNavigationCount,editorPromise=context.waitForEvent('page');
  await popupClick(sessionId,'#queue-open').catch(error=>{if(!/session|target/i.test(error.message))throw error;});
  const editor=await editorPromise;
  const panel=await verifyBatchHandoff(editor,beforeBatch);
  assert.equal(await panel.locator('article').count(),2);
  assert.equal(await panel.getByRole('link',{name:'View retailer'}).first().getAttribute('href'),vendor);
  assert.equal(await panel.getByRole('link',{name:'View retailer'}).last().getAttribute('href'),vendorTwo);
  await panel.locator('select').first().selectOption('fashion');
  const save=panel.getByRole('button',{name:'Save selected as drafts'});
  await save.click();
  await panel.getByText('Sign in to Shop Manager before saving drafts.').waitFor();
  assert.equal(rows.length,0);
  await editor.reload();
  await panel.getByRole('heading',{name:'Resume capture batch'}).waitFor();
  assert.equal(await editor.locator('#batch-category-0').inputValue(),'fashion');
  await editor.locator('#email').fill('fixture@example.test');
  await editor.locator('#password').fill('test-only-password');
  await editor.locator('#login button').click();
  await editor.locator('#workspace').waitFor();
  await save.click();
  await panel.getByText('2 verified draft(s) · 0 existing product(s) · 0 failed.',{exact:false}).waitFor();
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(x=>x.url),[vendor,vendorTwo]);
  assert.deepEqual(rows.map(x=>x.catalog.imported_price),['47.25','18.50']);
  assert.ok(rows.every(x=>x.status==='draft'&&x.featured===false));
  // Transfer again from the real extension; queue is retained after draft save.
  if((await send('Target.getTargets')).targetInfos.some(t=>t.url.startsWith('chrome-extension://')&&t.url.endsWith('/popup.html')))await closePopup();
  await page.bringToFront();
  sessionId=await openPopup(page);
  assert.equal(await popupResult(sessionId,"document.querySelector('#queue-count').textContent"),'2');
  const beforeRepeat=fixtureNavigationCount,repeatPromise=context.waitForEvent('page');
  await popupClick(sessionId,'#queue-open').catch(error=>{if(!/session|target/i.test(error.message))throw error;});
  const repeat=await repeatPromise;
  const again=await verifyBatchHandoff(repeat,beforeRepeat);
  await repeat.locator('#workspace').waitFor();
  await again.locator('select').first().selectOption('fashion');
  await again.getByRole('button',{name:'Save selected as drafts'}).click();
  await again.getByText('0 verified draft(s) · 2 existing product(s) · 0 failed.',{exact:false}).waitFor();
  assert.equal(rows.length,2);
  // Removal changes the extension queue only.
  if((await send('Target.getTargets')).targetInfos.some(t=>t.url.startsWith('chrome-extension://')&&t.url.endsWith('/popup.html')))await closePopup();
  await page.bringToFront();
  sessionId=await openPopup(page);
  await popupClick(sessionId,'#queue-remove');
  await until(async()=>await popupResult(sessionId,"document.querySelector('#queue-count').textContent")==='0','queue removal');
  assert.equal(rows.length,2);
  console.log('PASS '+manifest.version+' downloaded ZIP native toolbar action, two vendor pages, queue reopen and dedupe, authorized batch save/readback, repeat skip, local removal');
 }else{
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

