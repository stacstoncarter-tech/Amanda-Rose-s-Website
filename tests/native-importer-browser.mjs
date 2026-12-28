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

const origin='https://amanda-rose-website.vercel.app';
const liveVendor=process.env.LIVE_VENDOR_URL;
const chrome=spawn(chromium.executablePath(),[
 '--no-sandbox','--no-first-run','--no-default-browser-check',
 '--disable-default-apps','--disable-background-networking','--window-size=1320,960',
 '--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',
 '--user-data-dir='+profile,'--disable-extensions-except='+extension,
 '--load-extension='+extension,
 // Backstop: if the fixture ever misses a request, it fails instead of reaching production. Chrome lets a
 // proxy resolve hosts, so the DNS rule only counts without one.
 ...(liveVendor?[]:['--no-proxy-server','--host-resolver-rules=MAP '+new URL(origin).hostname+' ~NOTFOUND, MAP *.supabase.co ~NOTFOUND']),
 'about:blank'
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
  if(response.method==='Fetch.requestPaused')return void serveFixture(response.params);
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
 // The extension opens Shop Manager in a new tab whose first navigation can start before Playwright
 // attaches, so Playwright routes may miss it. Interception on the browser itself covers every tab from
 // its first request, and sees the exact handoff URL before any page script can clear the fragment.
 const handoffs=new Map();
 async function serveFixture({requestId,request,resourceType,frameId}){
  const url=new URL(request.url);
  const reply=({status=200,headers={},type='application/json',body=''})=>send('Fetch.fulfillRequest',{requestId,responseCode:status,responseHeaders:Object.entries({'content-type':type,...headers}).map(([name,value])=>({name,value})),body:Buffer.from(body).toString('base64')}).catch(error=>{if(!/InterceptionId/i.test(error.message))throw error;});
  if(url.origin!==origin)return supabase(request,url,reply);
  if(resourceType==='Document'){
   handoffs.set(frameId,[...(handoffs.get(frameId)||[]),request.url+(request.urlFragment||'')]);
   console.log('Fixture document '+url.pathname);
  }
  const body=await readFile(join(app,url.pathname)).catch(()=>null);
  return body?reply({body,type:media[extname(url.pathname).slice(1)]||'application/octet-stream'}):reply({status:404,type:'text/plain',body:'Fixture resource missing'});
 }
 function supabase(req,url,respond){
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,apikey,content-type,prefer','access-control-allow-methods':'GET,OPTIONS,POST,PATCH','access-control-expose-headers':'content-range','content-range':'*/0'};
  const reply=(json,status=200)=>respond({status,headers,body:JSON.stringify(json)});
  if(req.method==='OPTIONS')return respond({status:204,headers});
  if(url.pathname==='/auth/v1/token'){signedIn=true;return reply({access_token:'isolated-token',refresh_token:'isolated-refresh',expires_in:3600});}
  if(url.pathname==='/auth/v1/user')return reply({id:'fixture-admin'});
  if(url.pathname.endsWith('/shop_admins'))return reply([{user_id:'fixture-admin'}]);
  if(url.pathname.endsWith('/rpc/rose_find_offer_url')){assert.ok(signedIn);const identity=v=>new URL(v).pathname.replace(/\/$/,'');return reply(rows.filter(x=>identity(x.url)===identity(JSON.parse(req.postData).p_url)));}
  if(url.pathname.endsWith('/shopping_offers')){
   assert.ok(signedIn);
   if(req.method==='POST'){stored={id:'qa-offer-'+(rows.length+1),...JSON.parse(req.postData)};rows.push(stored);return reply([stored]);}
   return reply(url.searchParams.has('id')?rows.filter(x=>'eq.'+x.id===url.searchParams.get('id')):rows);
  }
  if(url.pathname.endsWith('/rose_offer_catalog'))return reply(rows);
  return reply([]);
 }
 if(!liveVendor)await send('Fetch.enable',{patterns:[{urlPattern:origin+'/*'},{urlPattern:'https://*.supabase.co/*'}]});
 // The URL the extension really opened in this tab, proven to have been answered by the fixture.
 async function nativeHandoff(editor,prefix){
  const cdp=await context.newCDPSession(editor);
  const {targetInfo}=await cdp.send('Target.getTargetInfo');await cdp.detach();
  const first=handoffs.get(targetInfo.targetId)?.[0];
  assert.ok(first,'Candidate fixture not intercepted; refusing authentication or save');
  const url=new URL(first);
  assert.equal(url.origin+url.pathname,origin+'/offer-editor.html');
  assert.ok(url.hash.startsWith(prefix),'Native handoff has no '+prefix+' fragment');
  return JSON.parse(decodeURIComponent(url.hash.slice(prefix.length)));
 }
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
 async function verifyBatchHandoff(editor) {
  editor.on('pageerror',error=>console.error('Editor script error: '+error.message));
  await editor.waitForURL(u=>u.origin===origin&&u.pathname==='/offer-editor.html',{timeout:12000});
  await editor.waitForLoadState('domcontentloaded');
  const payload=await nativeHandoff(editor,'#rose-batch=');
  assert.equal(payload.version,1);
  assert.deepEqual(payload.items.map(x=>x.url),[vendor,vendorTwo]);
  const panel=editor.locator('#capture-batch');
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
  const editorPromise=context.waitForEvent('page');
  await popupClick(sessionId,'#queue-open').catch(error=>{if(!/session|target/i.test(error.message))throw error;});
  const editor=await editorPromise;
  const panel=await verifyBatchHandoff(editor);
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
  await panel.getByRole('button',{name:'Use USD 47.25',exact:true}).click();
  await save.click();
  await panel.getByText('2 verified draft(s) · 0 existing product(s) · 0 failed.',{exact:false}).waitFor();
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(x=>x.url),[vendor,vendorTwo]);
  // Only the price that was accepted with its button is saved.
  assert.deepEqual(rows.map(x=>x.catalog.imported_price),['47.25',null]);
  assert.ok(rows.every(x=>x.status==='draft'&&x.featured===false));
  // Transfer again from the real extension; queue is retained after draft save.
  if((await send('Target.getTargets')).targetInfos.some(t=>t.url.startsWith('chrome-extension://')&&t.url.endsWith('/popup.html')))await closePopup();
  await page.bringToFront();
  sessionId=await openPopup(page);
  assert.equal(await popupResult(sessionId,"document.querySelector('#queue-count').textContent"),'2');
  const repeatPromise=context.waitForEvent('page');
  await popupClick(sessionId,'#queue-open').catch(error=>{if(!/session|target/i.test(error.message))throw error;});
  const repeat=await repeatPromise;
  const again=await verifyBatchHandoff(repeat);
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
 if(!liveVendor)assert.equal((await nativeHandoff(editor,'#rose-import=')).url,vendor);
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
 assert.equal(await editor.locator('#offer-form [name="price"]').inputValue(),'');
 await editor.getByRole('button',{name:'Use USD 47.25',exact:true}).click();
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

