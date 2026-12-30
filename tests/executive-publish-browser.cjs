// Website publication end to end in the browser: what visitors see, and what an administrator can do.
// WRITE_BASELINE=<rose-shopping.js from 47d59a8> regenerates the fixture that ordinary pages must equal.
const {intoPng}=require('./image-fixtures.cjs');
const {launch,isApi,fileList,assetRows,variant}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png'},fixture=path.join(__dirname,'fixtures','product-page-47d59a8.html');
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const PID='123e4567-e89b-12d3-a456-426614174000',CID='123e4567-e89b-12d3-a456-426614174001',FP='f'.repeat(64),LINK='https://go.shopmy.us/p/TEST-FIXTURE',RETAILER='https://retailer.example/dress?variant=1';
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*','content-range':'0-0/1'};
const chunk=(type,data)=>{const n=Buffer.alloc(4);n.writeUInt32BE(data.length);return Buffer.concat([n,Buffer.from(type),Buffer.from(data),Buffer.alloc(4)])};
let browser,base,png,passed=0;
const pass=name=>{passed++;console.log('PASS '+name)};
const wide=page=>page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]).then(([a,b])=>assert(a<=b,'horizontal overflow '+a+' > '+b));
const shot=(page,name)=>process.env.SHOT_DIR?page.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png'),fullPage:true}):null;
const product={id:PID,name:'QA Blazer Dress',category:'fashion',url:RETAILER,image:'https://retailer.example/photo.png',description:'A synthetic product.',featured:false,status:'published',catalog:{},effective_catalog:{brand:'QA Brand',department:'fashion'}};

// ---------- Visitors ----------
async function visitor(width,answer,{artwork='ok',script}={}){
 const context=await browser.newContext({viewport:{width,height:900}}),calls=[],events=[];const state={answer};
 if(script)await context.route('**/rose-shopping.js',r=>r.fulfill({contentType:'text/javascript',body:script}));
 await context.route('https://retailer.example/**',r=>r.fulfill({contentType:'image/png',body:png}));
 await context.route('https://go.shopmy.us/**',r=>r.fulfill({contentType:'text/html',body:'ShopMy stand-in'}));
 await context.route(isApi,async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,send=(v,status=200)=>route.fulfill({status,headers:cors,contentType:'application/json',body:JSON.stringify(v)});
  if(req.method()==='OPTIONS')return send(null);calls.push(p.split('/').pop());
  if(p.endsWith('/rose_public_catalog'))return send([product]);
  if(p.endsWith('/rose_catalog_brands'))return send([]);
  if(p.endsWith('/rose_analytics_events')){events.push(req.postDataJSON());return send(null,201)}
  if(p.endsWith('/rose_public_campaign')){
   assert.deepEqual(req.postDataJSON(),{p_product:PID});assert.equal(req.headers().authorization,undefined);
   const a=state.answer;if(a==='hang')return;if(a==='offline')return route.abort('failed');if(a==='missing')return send({code:'PGRST202',message:'Could not find the function'},404);if(a==='error')return send({message:'boom'},500);if(a==='html')return route.fulfill({status:200,headers:cors,contentType:'text/html',body:'<p>proxy</p>'});return send(a)}
  if(p.includes('/object/public/rose-campaign-public/'))return artwork==='ok'?route.fulfill({contentType:'image/png',headers:cors,body:png}):send({message:'not found'},400);
  return route.fallback();
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'product.html?id='+PID);await page.locator('.map-grid[aria-busy]').waitFor({state:'detached'}).catch(()=>{});await page.locator('.map-product h1').waitFor({timeout:8000});await page.locator('#shopping-app .map-tile').first().waitFor();
 return {context,page,calls,events,errors,state};
}
const dom=page=>page.evaluate(()=>document.querySelector('#shopping-app').outerHTML.replace(/brands-[a-z0-9]+/g,'brands-X')+'\n'+document.title+'\n');
const good={artwork:'a'.repeat(64)+'.png',shop_url:LINK,image_type:'ai'},untyped=({image_type,...rest})=>rest;
async function visitors(width){
 const baseline=fs.readFileSync(fixture,'utf8');
 const ordinary=[['no published campaign',null],['migration not installed','missing'],['lookup error','error'],['lookup offline','offline'],['lookup never answering','hang'],['lookup answering with a web page','html'],
  ...[['javascript link','javascript:alert(1)'],['other site','https://evil.example/shopmy.us/p'],['look-alike site','https://go.shopmy.us.evil.example/p'],['plain http','http://go.shopmy.us/p'],['user info','https://go.shopmy.us@evil.example/p'],['backslash trick','https://evil.example\\.shopmy.us/p'],['port','https://go.shopmy.us:444/p'],['no link',null]].map(([n,u])=>[n,{...good,shop_url:u}]),
  ['no image type',untyped(good)],...[null,'','AI','Photo','drawing','constructor',1,['ai']].map(t=>['image type '+JSON.stringify(t),{...good,image_type:t}]),
  ...['../rose-executive-assets/references/x.png','https://evil.example/x.png','A'.repeat(64)+'.png','a'.repeat(64)+'.svg',null].map(a=>['artwork name '+a,{...good,artwork:a}])];
 for(const [name,answer] of ordinary){const v=await visitor(width,answer);assert.equal(await dom(v.page),baseline,name);assert.deepEqual(v.errors,[]);assert(v.calls.filter(c=>c==='rose_public_campaign').length===1);await v.context.close()}
 pass(width+'px visitor: '+ordinary.length+' ordinary, failing or malformed answers render exactly the page of 47d59a8');

 let v=await visitor(width,good),{page}=v;const buy=page.locator('.map-button.primary');
 assert.deepEqual([await buy.getAttribute('href'),await buy.getAttribute('rel'),await buy.getAttribute('target'),await buy.textContent()],[LINK,'sponsored noopener noreferrer','_blank','Shop at QA Brand →']);
 assert.match(await page.locator('#shop-disclosure').textContent(),/Affiliate link: Amanda may earn a commission/);assert.equal(await buy.getAttribute('aria-describedby'),'shop-disclosure');
 const [note,button]=[await page.locator('#shop-disclosure').boundingBox(),await buy.boundingBox()];assert(button.y>note.y&&button.y-(note.y+note.height)<30,'disclosure is not next to the button');
 await page.locator('.map-campaign:not(.is-loading)').waitFor();
 assert.match(await page.locator('.map-campaign figcaption').textContent(),/AI-generated image.*not a real photo of Amanda.*does not mean she has used/);
 assert.equal(await page.locator('.map-campaign figure img').evaluate(async i=>{await i.decode();return i.src}),'https://project.supabase.invalid/storage/v1/object/public/rose-campaign-public/'+good.artwork);
 assert.equal(await page.locator('.map-campaign>img').getAttribute('src'),product.image,'the retailer photo stays');
 assert(!(await dom(page)).includes(RETAILER),'retailer link still offered');assert.equal(v.calls.filter(c=>c==='rose_public_campaign').length,1);await wide(page);await shot(page,'product-campaign-'+width);
 const popup=v.context.waitForEvent('page');await buy.click();await (await popup).waitForLoadState();
 for(let i=0;i<40&&!v.events.some(e=>e.event_type==='product_click');i++)await page.waitForTimeout(50);
 assert.deepEqual(v.events.filter(e=>e.event_type==='product_click').map(({item_id,item_name,source})=>({item_id,item_name,source})),[{item_id:PID,item_name:product.name,source:'product'}]);
 pass(width+'px visitor: published campaign shows labelled artwork, disclosure and the reviewed link, with the same analytics');
 // A corrected type changes the label of an open page too; an unknown one ends the campaign.
 const show=()=>page.evaluate(()=>[document.querySelector('.map-campaign figcaption').textContent,document.querySelector('.map-campaign figure img').alt]);
 assert.deepEqual(await show(),['AI-generated image, for illustration only. It is not a real photo of Amanda and does not mean she has used this product.','AI-generated illustration for QA Blazer Dress']);
 for(const [type,label,alt] of [['photo','Campaign photo.','Campaign photo for QA Blazer Dress'],['layout','Campaign image made from a photo.','Campaign image for QA Blazer Dress']]){v.state.answer={...good,image_type:type};await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.waitForFunction(l=>document.querySelector('.map-campaign:not(.is-loading) figcaption')?.textContent===l,label);assert.deepEqual(await show(),[label,alt]);assert(!/\bAI\b|generated|Amanda|uses?\b|loves?/i.test(label+alt));assert.match(await page.locator('#shop-disclosure').textContent(),/^Affiliate link: Amanda may earn a commission if you buy through this button, at no additional cost to you\. It opens through ShopMy\.$/)}
 // The campaign ends while the page is open in the background.
 const back=()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 v.state.answer=null;await back();await page.locator('.map-campaign').waitFor({state:'detached'});await page.locator('#shopping-app .map-tile').first().waitFor();assert.equal(await dom(page),baseline);assert.deepEqual(v.errors,[]);await v.context.close();
 v=await visitor(width,good,{artwork:'gone'});await v.page.locator('.map-campaign').waitFor({state:'detached'});await v.page.locator('#shopping-app .map-tile').first().waitFor();assert.equal(await dom(v.page),baseline);await v.context.close();
 pass(width+'px visitor: a campaign that ended, or whose artwork is gone, returns to the ordinary page');
}
async function elsewhere(){
 const context=await browser.newContext(),calls=[];await context.route(isApi,r=>{calls.push(new URL(r.request().url()).pathname);return r.fulfill({status:200,headers:cors,contentType:'application/json',body:'[]'})});
 for(const name of ['index.html','shop.html','brand.html?brand=qa','product.html?id=not-an-id']){const page=await context.newPage();await page.goto(base+name);await page.waitForTimeout(400);await page.close()}
 assert(calls.length>3);assert.deepEqual(calls.filter(c=>/campaign/.test(c)),[]);await context.close();pass('pages without products, and invalid product addresses, never ask for a campaign');
}

// ---------- Administrator ----------
async function admin(width,over={}){
 const context=await browser.newContext({viewport:{width,height:900}});
 const b={installed:true,releasable:true,file:png,live:null,plan:null,objects:new Map(),log:[],fail:{},lapsed:false,n:0,refs:{'likeness.png':variant(png,'another photo')},...over};
 const file=()=>[...b.objects.keys()].filter(k=>k!==b.live?.path&&k!==b.plan?.path);
 const publication=()=>!b.installed?{available:false,owner_decisions:['public_artwork_hosting']}:{channel:'website',social:'not_built',state:b.live?(b.lapsed?'lapsed':'live'):b.plan?'preparing':'none',available:b.releasable&&!(b.live&&!b.lapsed),release_id:(b.live||b.plan)?.id||null,public_path:(b.live||b.plan)?.path||null,published_at:b.live?'2026-12-22T12:00:00Z':null};
 const plan=()=>b.plan||={id:'release-'+(++b.n),path:String(b.n).repeat(64)+'.png'};
 await context.route(isApi,async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,method=req.method(),name=p.split('/').pop(),send=(v,status=200)=>route.fulfill({status,headers:cors,contentType:'application/json',body:JSON.stringify(v)});
  if(method==='OPTIONS')return send(null);const body=()=>req.postDataJSON(),key=p.includes('rose-campaign-public')?method:name;b.log.push(key);
  const fault=b.fail[key]?.shift(),answer=(v,status)=>fault==='lost'?route.abort('failed'):send(v,status);
  if(fault==='offline')return route.abort('failed');if(fault?.message)return send(fault,fault.status||400);
  if(name==='user')return send({id:'one',email:'one@x.test'});if(name==='shop_admins')return send([{user_id:'one'}]);
  const none=require('./executive-no-library.cjs')(new URL(req.url()));if(none)return send(none,404);
  if(name==='rose_exec_settings')return send([{id:true,paused:false,additional_budget_cents:0}]);if(name==='rose_exec_agents'||name==='rose_exec_events'||name==='rose_offer_catalog')return send([]);
  if(name==='rose_exec_reviews')return send([]);
  if(name==='rose_exec_campaigns')return send([{id:CID,product_id:PID,status:'ready',product:{name:product.name},created_at:'2026-12-22T10:00:00Z'}]);
  if(name==='rose_exec_tasks')return send([{campaign_id:CID,kind:'distribution',status:b.live?'done':'blocked',reason:b.live?'Published to the website only. Social posting is not built.':'Requires verified website/social publishing adapters',output:{}}]);
  if(name==='rose_exec_publication_queue')return send([{campaign_id:CID,ready:true,approved:true,releasable:b.releasable,release_blockers:b.releasable?[]:['not_published'],state:'ready',fingerprint:FP,missing:[],review:null,preview:{product_id:PID,name:product.name,retailer_url:RETAILER,affiliate_url:LINK,caption:'Synthetic caption',image_type:'photo',artwork_path:'campaigns/'+CID+'/art.png'},publication:publication()}]);
  if(name==='rose_exec_release_problems'){if(!b.installed)return send({code:'PGRST202',message:'Could not find the function'},404);if(body().p_after)return send({files:[{path:'9'.repeat(64)+'.png',release_id:'old',product:'Older Coat',reason:'lapsed'}],next:null});return send({files:file().map(path=>({path,release_id:null,product:product.name,reason:'ended'})),next:b.more||null})}
  if(name==='rose_exec_assets')return answer(assetRows([{id:'art',kind:'campaign_image',object_path:'campaigns/'+CID+'/art.png',reference_id:'ref',image_type:'photo',...b.art},{id:'ref',kind:'likeness',object_path:'references/likeness.png'}],new URL(req.url())));
  if(p.endsWith('/object/list/rose-executive-assets')){b.listed=body();return answer(b.list||fileList(Object.entries(b.refs).map(([k,v])=>['references/'+k,v])))}
  if(p.includes('/authenticated/rose-executive-assets/references/')){b.log.push('compared');return b.unreadable?send({message:'boom'},500):route.fulfill({contentType:'image/png',headers:cors,body:b.refs[name]})}
  if(p.includes('/authenticated/rose-executive-assets/'))return route.fulfill({contentType:'image/png',headers:cors,body:b.file});
  if(name==='rose_exec_release_prepare'){assert.deepEqual(body(),{p_campaign:CID,p_fingerprint:FP});const r=b.live&&!b.lapsed?b.live:plan();return answer({release_id:r.id,state:r===b.live?'live':'preparing',source_path:'campaigns/'+CID+'/art.png',public_path:r.path,size:b.file.length,mimetype:'image/png'})}
  if(key==='POST'){const path=decodeURIComponent(name),h=req.headers();assert.deepEqual([h['x-upsert'],h['content-type'],h['cache-control'],h.authorization],['false','image/png','max-age=300','Bearer token']);if(b.objects.has(path))return send({statusCode:'409',error:'Duplicate',message:'The resource already exists'},400);b.objects.set(path,req.postDataBuffer());return answer({Key:path})}
  // Which picture a campaign used, read when it is taken down.
  if(key==='GET'){const f=b.objects.get(decodeURIComponent(name));return f?route.fulfill({contentType:'image/png',headers:cors,body:f}):send({message:'Object not found'},400)}
  if(name==='rose_exec_releases')return send([{source_path:'campaigns/'+CID+'/art.png',size:b.file.length}]);
  if(key==='DELETE'){b.objects.delete(decodeURIComponent(name));return answer({message:'Successfully deleted'})}
  if(name==='rose_exec_release_publish'){const r=[b.live,b.plan].find(x=>x?.id===body().p_release);if(!r)return send({message:'This publication was replaced or taken down; refresh and publish again'},400);if(!b.objects.get(r.path)?.equals(b.file))return send({message:'The public copy was not found; press Publish to website again'},400);const replaced=b.live&&b.live!==r?[b.live.path]:[];b.live=r;b.plan=null;b.lapsed=false;return answer({release_id:r.id,state:'live',replaced})}
  if(name==='rose_exec_release_takedown'){const r=[b.live,b.plan].find(x=>x?.id===body().p_release);if(r){if(r===b.live)b.live=null;else b.plan=null;b.lapsed=false}return answer({state:'down',public_path:r?.path||body().p_release.padEnd(64,'0')+'.png'})}
  return route.fallback();
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'rose-executive.css');await page.evaluate(()=>localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:'token',refresh_token:'r',expires_at:Date.now()+3600000,saved_at:Date.now(),email:'one@x.test'})));
 await page.goto(base+'executive.html');await page.locator('#campaigns h3').waitFor();
 // The page ignores clicks until its own refresh after an action has finished.
 const settle=async()=>{for(let seen=-1;seen!==b.log.length;){seen=b.log.length;await page.waitForTimeout(200)}};
 return Object.assign(b,{context,page,errors,panel:page.locator('.website'),press:label=>page.getByRole('button',{name:label,exact:true}).click(),count:k=>b.log.filter(x=>x===k).length,
  says:async t=>{await page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t,{timeout:6000}).catch(async()=>{throw Error('Expected "'+t+'", saw "'+await page.locator('#status').textContent()+'"')});await settle()},
  end:async()=>{assert.deepEqual(errors,[]);await wide(page);await context.close()}});
}
async function administrator(width){
 let b=await admin(width);
 // An album link typed as review evidence is refused: not sent, logged or repeated.
 const logs=[];b.page.on('console',m=>logs.push(m.text()));
 await b.page.locator('summary',{hasText:'Review exact'}).click();await b.page.locator('textarea[name=evidence]').fill('Synthetic review https://cvws.icloud-content.com/B/BEARERFAKE');
 await b.press('Reject');await b.says('Remove the private photo link');assert.equal(b.count('rose_exec_review_campaign'),0);assert(!(logs.join(' ')+await b.page.locator('#status').textContent()).includes('BEARERFAKE'));
 await b.end();b=await admin(width);
 assert.match(await b.panel.innerText(),/makes the approved artwork public.*go\.shopmy\.us.*retailer link stays on record/s);assert(!/owner decision/i.test(await b.page.content()));assert.match(await b.page.locator('#website-status').textContent(),/Administrator only/);await wide(b.page);await shot(b.page,'admin-publish-'+width);
 await b.page.locator('.website button').evaluate(x=>{x.click();x.click()});await b.says('Published to the website product page. No social post was made.');
 assert.deepEqual([b.count('rose_exec_release_prepare'),b.count('POST'),b.count('rose_exec_release_publish')],[1,1,1]);assert(b.objects.get(b.live.path).equals(png),'uploaded bytes differ from the reviewed file');
 assert.match(await b.panel.innerText(),/Live on website.*Website only\. Social posting is not built/s);assert.equal(await b.panel.locator('a').getAttribute('href'),'product.html?id='+PID);assert.equal(await b.page.getByRole('button',{name:'Publish to website'}).count(),0);
 await b.page.locator('summary',{hasText:'Campaign tasks'}).click();assert.match(await b.page.locator('.task').innerText(),/done[\s\S]*Social posting is not built/);await wide(b.page);await shot(b.page,'admin-live-'+width);
 await b.press('Take down');await b.says('Taken down, and the public file was deleted.');assert.equal(b.objects.size,0);assert.equal(b.live,null);await b.page.getByRole('button',{name:'Publish to website'}).waitFor();await b.end();
 pass(width+'px admin: publish once on a double click with identical bytes, then take down and delete');

 for(const [what,extra] of [['location data',chunk('eXIf','GPS')],['a prompt',chunk('tEXt','parameters\0private prompt')]]){
  b=await admin(width,{file:Buffer.concat([png.subarray(0,33),extra,png.subarray(33)])});await b.press('Publish to website');await b.says('Not published. This picture carries hidden details');
  assert.equal(await b.page.locator('#status a',{hasText:'Make a clean copy'}).getAttribute('href'),'executive-creative.html#artwork='+CID);
  assert.deepEqual([b.count('rose_exec_release_prepare'),b.count('POST')],[0,0],what);
  await b.page.locator('summary',{hasText:'Review exact'}).click();await b.page.locator('.review .note',{hasText:'cannot be made public'}).waitFor();assert.equal(await b.page.locator('.review .note a').getAttribute('href'),'executive-creative.html#artwork='+CID);assert(await b.page.getByRole('button',{name:'Approve campaign'}).isDisabled(),'a review that cannot lead to publishing');await b.end();
 }
 b=await admin(width,{file:png.subarray(0,png.length-5)});await b.press('Publish to website');await b.says('damaged or incomplete');assert.equal(b.count('rose_exec_release_prepare'),0);await b.end();
 pass(width+'px admin: files with metadata or damage are refused before anything is reserved, and flagged during review');

 for(const [name,fail] of [['upload reply lost',{POST:['lost']}],['publish reply lost',{rose_exec_release_publish:['lost']}]]){b=await admin(width,{fail});await b.press('Publish to website');await b.says('Published to the website');assert.equal(b.objects.size,1,name);await b.end()}
 b=await admin(width,{fail:{rose_exec_release_publish:['lost','lost']}});await b.press('Publish to website');await b.says('may or may not be live');await b.panel.getByText('Live on website').waitFor();await b.end();
 b=await admin(width,{fail:{rose_exec_release_prepare:['lost']}});await b.press('Publish to website');await b.panel.getByText('Publication unfinished').waitFor();await b.press('Publish to website');await b.says('Published to the website');assert.equal(b.n,1);await b.end();
 b=await admin(width,{fail:{POST:[{message:'Payload refused',status:500}]}});await b.press('Publish to website');await b.says('could not be uploaded: Payload refused');assert.equal(b.count('rose_exec_release_publish'),0);assert.match(await b.panel.innerText(),/Nothing is shown on the website/);await wide(b.page);
 await b.press('Publish to website');await b.says('Published to the website');assert.equal(b.n,1);await b.end();
 b=await admin(width,{fail:{rose_exec_release_publish:[{message:'Campaign changed since it was displayed; refresh and review it again'}]}});await b.press('Publish to website');await b.says('Campaign changed since');assert.equal(b.live,null);await b.press('Cancel publication');await b.says('Taken down, and');assert.equal(b.objects.size,0);await b.end();
 pass(width+'px admin: lost replies, partial failures and refusals recover without a second copy');

 b=await admin(width);await b.press('Publish to website');await b.says('Published');b.fail.DELETE=[{message:'Object not found',status:400}];await b.press('Take down');await b.says('could not be deleted');
 await b.page.locator('#public-files',{hasText:'the file was not deleted'}).waitFor();await wide(b.page);await shot(b.page,'admin-leftover-'+width);await b.press('Delete public file');await b.says('Public file deleted.');assert(!await b.page.locator('#public-section').isVisible());
 await b.press('Publish to website');await b.says('Published');const old=b.live.path;b.lapsed=true;b.more='x';await b.press('Refresh');await b.panel.getByText('No longer showing').waitFor();
 await b.press('Check more published campaigns');await b.page.locator('#public-files',{hasText:'Older Coat'}).waitFor();await b.press('Take down and delete file');await b.says('Taken down, and');b.more=null;
 await b.press('Publish to website');await b.says('Published');assert(!b.objects.has(old)&&b.objects.size===1,'replaced file kept');await b.end();
 pass(width+'px admin: undeleted, lapsed and replaced files are shown and removed');

 // The private reference photo is never published, and neither is artwork that could not be compared with it.
 const twin=variant(png,'twin');
 b=await admin(width,{art:{source_note:'My photo, use agreed [Clean copy. Removed: content credentials. The file says it was made or changed with AI.]'}});await b.press('Publish to website');await b.says('said it was made or changed with AI');assert.equal(b.count('rose_exec_release_prepare'),0);await b.end();
 b=await admin(width,{art:{image_type:'ai',source_note:'Synthetic [Clean copy. The file says it was made or changed with AI.]'}});await b.press('Publish to website');await b.says('Published to the website');await b.end();
 for(const [what,over,says] of [['the likeness',{refs:{'likeness.png':png}},'same picture as a private reference photo'],['a second reference',{refs:{'likeness.png':twin,'pose.png':png}},'same picture as a private reference photo'],
  ['a failed list',{fail:{'rose-executive-assets':['offline']}},'could not be compared'],['a refused list',{fail:{'rose-executive-assets':[{message:'no',status:403}]}},'could not be compared'],['an empty list',{refs:{}},'could not be compared'],['a malformed list',{list:{}},'could not be compared'],
  ['a missing asset record',{fail:{rose_exec_assets:[null,{message:'no',status:500}]}},'could not be compared'],['an unreadable reference',{refs:{'likeness.png':twin},unreadable:true},'could not be compared']]){
  b=await admin(width,over);await b.press('Publish to website');await b.says(says);assert.deepEqual([b.count('rose_exec_release_prepare'),b.count('POST'),b.objects.size],[0,0,0],what);if(what==='the likeness')await shot(b.page,'admin-reference-'+width);await b.end()}
 // A private photo with camera data, and the clean copy of it as artwork.
 {const photo=intoPng(png,chunk('eXIf','GPS'));for(const refs of [{'likeness.png':photo},{'likeness.png':twin,'pose.png':Buffer.concat([png,Buffer.from('trailing')])}]){b=await admin(width,{refs});await b.press('Publish to website');await b.says('same picture as a private reference photo');assert.equal(b.count('rose_exec_release_prepare'),0);await b.end()}}
 // Each reference is loaded once.
 b=await admin(width);await b.page.locator('summary',{hasText:'Review exact'}).click();assert.match(await b.page.locator('form.review').innerText(),/must not be the private reference photo.*does not recognize a cropped, edited or recolored copy/);await shot(b.page,'admin-review-'+width);
 await b.press('Publish to website');await b.says('Published to the website');assert.equal(b.count('compared'),1);assert.equal(b.count('rose-executive-assets'),1);assert.equal(b.listed.prefix,'references');await b.end();
 b=await admin(width,{refs:{'likeness.png':twin,'pose.png':twin}});await b.press('Publish to website');await b.says('Published to the website');assert.equal(b.count('compared'),2);await b.end();
 pass(width+'px admin: the same picture as any private reference, also without its hidden data, or artwork that cannot be compared, is refused before anything is reserved');

 b=await admin(width,{installed:false});assert.match(await b.panel.innerText(),/not installed yet/);assert.equal(await b.page.getByRole('button',{name:/Publish to website|Take down/}).count(),0);assert.match(await b.page.locator('#website-status').textContent(),/Not installed/);await b.end();
 b=await admin(width,{releasable:false});assert.match(await b.panel.innerText(),/once the product is releasable/);assert.equal(await b.page.getByRole('button',{name:'Publish to website'}).count(),0);await b.end();
 pass(width+'px admin: no publish button without the migration or while not releasable');
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();
 try{
  const maker=await browser.newPage();png=Buffer.from(await maker.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=800;const x=c.getContext('2d');x.fillStyle='#d9b8c2';x.fillRect(0,0,600,800);x.fillStyle='#85334c';x.fillRect(180,160,240,480);return c.toDataURL('image/png').split(',')[1]}),'base64');
  if(process.env.WRITE_BASELINE){const v=await visitor(1440,null,{script:fs.readFileSync(process.env.WRITE_BASELINE,'utf8')});assert(!v.calls.includes('rose_public_campaign'));fs.writeFileSync(fixture,await dom(v.page));await v.context.close();console.log('Baseline written');return}
  await Promise.all([visitors(390),visitors(1440),elsewhere(),administrator(390),administrator(1440)]);
  console.log(passed+' groups passed');
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
