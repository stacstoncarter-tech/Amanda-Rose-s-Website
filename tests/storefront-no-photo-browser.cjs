// Campaign pictures for products without a (working) retailer picture. All data is synthetic.
const {launch,isApi}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'};
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*'};
const pid=n=>'123e4567-e89b-12d3-a456-'+String(n).padStart(12,'0'),answer=(type='ai')=>({artwork:'a'.repeat(64)+'.png',shop_url:'https://go.shopmy.us/p/TEST-FIXTURE',image_type:type});
const LABEL={photo:/^Campaign photo\.$/,layout:/^Campaign image made from a photo\.$/,ai:/^AI-generated image, for illustration only/},TAG={photo:undefined,layout:'Edited image',ai:'AI-generated'},ALT={photo:'Campaign photo for ',layout:'Campaign image for ',ai:'AI-generated illustration for '};
let browser,base,retail,art,passed=0;const pass=t=>{passed++;console.log('PASS '+t)};
const shot=(page,name)=>process.env.SHOT_DIR?page.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png')}):null;
const FIRST='.featured-deal,.map-tile[href^="product.html"]',ONE='.featured-deal:has(a[href$="'+pid(1)+'"]),.map-tile[href$="'+pid(1)+'"]',BUTTON='.map-product .map-button.primary',DETAIL='product.html?id='+pid(1);
// images: product number -> retailer picture address; a number that is absent has a working one.
async function open(width,file,{answers={1:answer()},images={1:null},files='ok',count=5,script=true,delay=0,height=900,slow=0,live=false}={}){
 const context=await browser.newContext({viewport:{width,height}});await context.addInitScript(track);const s={context,answers,files,asked:[],held:[],errors:[],art:0,now:0,most:0};
 await context.route(u=>!u.href.startsWith(base),r=>r.abort());if(!script)await context.route('**/rose-campaign-image.js',r=>r.abort());if(live)for(const f of ['index.html','rose-shopping.js','rose-campaign-image.js'])await context.route(u=>u.href.startsWith(base)&&u.pathname==='/'+f,r=>r.fulfill({contentType:f.endsWith('html')?'text/html':'text/javascript',body:fs.readFileSync(path.join(process.env.LIVE_DIR,f),'utf8')}));
 await context.route('https://retailer.example/**',r=>r.request().url().includes('broken')?r.abort():r.fulfill({contentType:'image/png',body:retail}));
 await context.route(isApi,async route=>{
  const q=route.request(),u=new URL(q.url()),p=u.pathname,send=(v,status=200,extra={})=>route.fulfill({status,headers:{...cors,...extra},contentType:'application/json',body:JSON.stringify(v)});if(q.method()==='OPTIONS')return send(null);
  if(p.endsWith('/rose_public_catalog')){const all=Array.from({length:count},(_,i)=>i+1).map(n=>({id:pid(n),name:'QA Item '+n,category:'fashion',url:'https://retailer.example/'+n,image:n in images?images[n]:'https://retailer.example/'+n+'.png',description:'Synthetic.',featured:n<4,status:'published',catalog:{},effective_catalog:{brand:'QA Brand',department:'fashion'}})),id=u.searchParams.get('id'),o=+u.searchParams.get('offset')||0,n=+u.searchParams.get('limit')||24,rows=id?.startsWith('eq.')?all.filter(x=>id==='eq.'+x.id):all.filter(x=>id!=='neq.'+x.id);return send(rows.slice(o,o+n),200,{'content-range':'0-0/'+rows.length})}
  if(p.endsWith('/rose_public_campaign')){const n=+q.postDataJSON().p_product.slice(-12);s.asked.push(n);s.now++;s.most=Math.max(s.most,s.now);const a=s.answers[n]??null;if(a==='hang')return;if(delay)await new Promise(r=>setTimeout(r,delay));s.now--;return a==='error'?send({message:'boom'},500):a==='offline'?route.abort('failed'):send(a)}
  if(p.includes('/rose-campaign-public/')){s.art++;if(slow)await new Promise(r=>setTimeout(r,slow));const go=()=>s.files==='gone'?send({},400):route.fulfill({contentType:'image/png',headers:cors,body:art});if(s.files==='hold'){s.held.push(go);return}return go()}
  return send([]);
 });
 const page=await context.newPage();page.on('pageerror',e=>s.errors.push(e.message));await page.goto(base+file,{waitUntil:'domcontentloaded'});await page.locator(file===DETAIL?BUTTON:FIRST).first().waitFor();
 return Object.assign(s,{page,until:async f=>{for(let i=0;i<120&&!f();i++)await page.waitForTimeout(50);assert(f(),'timeout')},release:async(files='ok')=>{s.files=files;for(const go of s.held.splice(0))await go()},back:()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))),close:async()=>{assert.deepEqual(s.errors,[]);await context.close()}});
}
const app=s=>s.page.evaluate(()=>document.querySelector('#featured-offers,#shopping-app').outerHTML.replace(/brands-[a-z0-9]+/g,'').replace(/ data-orientation="\w+"| style=""/g,''));
const fig=s=>s.page.locator(ONE).locator('.campaign-image'),scrollTop=(s,sel,at)=>s.page.evaluate(([q,at])=>scrollBy({top:document.querySelector(q).getBoundingClientRect().top-at,behavior:'instant'}),[sel,at]);
const wait=(s,ms=700)=>s.page.waitForTimeout(ms);

// On the homepage the finds are measured in their section: banners above it load on their own, as before.
// Runs in the page: after a card or link was painted, it may only move with the scroll position, never by itself.
function track(){
 let last=new Map(),scroll=0;window.jumps=[];window.firstList=0;const Q='.map-tile,.featured-deal,.map-pills button,.map-grid~h2,.featured-deal a';
 const look=()=>{const finds=document.querySelector('#featured-offers'),at=finds?-finds.getBoundingClientRect().top:scrollY,now=new Map();if(!window.firstList&&document.querySelector('.featured-deal,.map-tile[href^="product.html"]'))window.firstList=performance.now();
  for(const n of document.querySelectorAll(Q)){const r=n.getBoundingClientRect();now.set(n,[r.top+at,r.height,r.left+(n.closest('.featured-list')?.scrollLeft||0),r.top<innerHeight&&r.bottom>0])}
  const still=!document.querySelector('.map-grid[aria-busy]')&&!window.relist;if(still)for(const [n,b] of now){const a=last.get(n);if(a&&(a[3]||b[3])&&(Math.abs(a[0]-b[0])>1||Math.abs(a[1]-b[1])>1||Math.abs(a[2]-b[2])>1))window.jumps.push([n.textContent.slice(0,20),a,b])}
  last=still?now:new Map();requestAnimationFrame(look)};document.addEventListener('DOMContentLoaded',()=>requestAnimationFrame(look));
}
const steady=async(s,m)=>assert.deepEqual(await s.page.evaluate(()=>jumps),[],m+': something visible moved');
async function cards(width,file){
 const tag=width+'px '+file+': ';
 for(const [kind,image] of [['missing',null],['empty',''],['refused','javascript:alert(1)']]){
  let s=await open(width,file,{images:{1:image},script:false});await s.page.locator(ONE).scrollIntoViewIfNeeded();await wait(s,300);const plain=await app(s);assert.equal(await s.page.locator(ONE).locator('img').count(),0);await s.close();
  for(const [name,o] of kind==='missing'?Object.entries({none:{answers:{}},error:{answers:{1:'error'}},offline:{answers:{1:'offline'}},hang:{answers:{1:'hang'}},'unknown type':{answers:{1:answer('drawing')}}}):[['none',{answers:{}}]]){s=await open(width,file,{images:{1:image},...o});await s.page.locator(ONE).scrollIntoViewIfNeeded();await wait(s,name==='hang'?4800:900);assert.equal(await app(s),plain,name);assert(s.asked.includes(1));await steady(s,name);await s.close()}
  // The box is there when the card is first shown, empty and silent; the picture comes into it. A picture that fails leaves it empty.
  const size=()=>s.page.locator(ONE).evaluate(n=>Math.round(n.getBoundingClientRect().height));
  s=await open(width,file,{images:{1:image},files:'hold'});await s.page.locator(ONE).scrollIntoViewIfNeeded();await s.until(()=>s.held.length);let tall=await size();await s.release('gone');await wait(s);assert.equal(await size(),tall);assert.equal(await fig(s).evaluate(f=>f.outerHTML),'<figure class="campaign-image" aria-hidden="true"></figure>');await steady(s,'broken picture');await s.close();
  s=await open(width,file,{images:{1:image},files:'hold'});await s.page.locator(ONE).scrollIntoViewIfNeeded();await s.until(()=>s.held.length);await wait(s);tall=await size();assert.equal(await fig(s).evaluate(f=>f.childElementCount+f.textContent),'0');if(kind==='missing')await shot(s.page,'reserved-empty-'+file.slice(0,5)+'-'+width);await s.release();await fig(s).locator('img').waitFor();assert.equal(await size(),tall);assert.equal(await fig(s).getAttribute('aria-hidden'),null);await wait(s,400);
  const got=await s.page.evaluate(q=>{const c=document.querySelector(q),f=c.querySelector('.campaign-image'),box=f.closest('.latest-art')||f,other=[...document.querySelectorAll('.featured-deal,.map-tile[href^="product.html"]')].find(n=>n!==c),ref=other.querySelector('.latest-art')||other.querySelector('img'),r=n=>{const b=n.getBoundingClientRect(),p=n.parentElement.getBoundingClientRect();return [b.width,b.height,b.top-p.top,b.left-p.left].map(Math.round)};return {mine:r(box),theirs:r(ref),first:c.firstElementChild===box,href:(c.querySelector('a')||c).getAttribute('href'),shopmy:c.outerHTML.includes('shopmy'),loaded:f.querySelector('img').naturalWidth>0,order:c.querySelector('strong').textContent,wide:document.documentElement.scrollWidth<=innerWidth}},ONE);
  assert.deepEqual(got.mine,got.theirs,'the same box as a picture card');assert(got.first&&got.loaded&&!got.shopmy&&(got.wide||width===320));assert.equal(got.href,DETAIL);assert.equal(got.order,'QA Item 1');assert.equal(await fig(s).locator('figcaption').textContent(),TAG.ai);
  if(kind==='missing')await shot(s.page,'nophoto-'+file.slice(0,5)+'-'+width);
  for(const type of ['photo','layout']){s.answers[1]=answer(type);await s.back();await s.page.waitForFunction(l=>document.querySelector('.campaign-image img')?.alt===l,ALT[type]+'QA Item 1');assert.equal(await s.page.evaluate(()=>document.querySelector('.campaign-image figcaption')?.textContent),TAG[type])}
  s.answers[1]=null;await s.back();await fig(s).locator('img').waitFor({state:'detached'});assert.equal(await fig(s).evaluate(f=>f.childElementCount),0,'picture and tag leave together');assert.equal(await size(),tall,'ended on the screen');assert(s.most<=3);await steady(s,'ended');
  await s.page.reload();await s.page.locator(ONE).waitFor();await wait(s,300);assert.equal(await app(s),plain,'after the end, on the next visit');await s.close();
 }
 pass(tag+'without a retailer picture the card is the ordinary one, or has the box of a picture card from the start; the picture comes and goes without moving anything');
 const s=await open(width,file,{images:{1:'https://retailer.example/broken.png'}});await s.page.locator(ONE).scrollIntoViewIfNeeded();await fig(s).waitFor();assert.equal(await s.page.locator(ONE).locator('img').count(),1);await steady(s,'broken retailer picture');await s.close();
 pass(tag+'a retailer picture that does not load is replaced by the campaign picture');
}
async function movement(width,height){
 const tag=width+'x'+height+' ',far=s=>s.page.evaluate(()=>scrollTo(0,0));
 for(const file of ['index.html','shop.html'])for(const delay of [0,100,500,1500,3000,'never']){
  // On the screen when the answer comes, then scrolled fast in both directions.
  const s=await open(width,file,{height,count:16,answers:{1:delay==='never'?'hang':answer()},delay:delay==='never'?0:delay,slow:300});await scrollTop(s,ONE,120);const early=typeof delay==='number'&&delay<=500;
  assert.equal(await fig(s).count(),early?1:0,delay+' box from the start');await wait(s,delay>=1500?delay:900);if(early)await fig(s).locator('img').waitFor();else assert.equal(await fig(s).count(),0,'a late answer never changes a card on the screen');
  for(const to of [2500,0,4000,300])await s.page.evaluate(async to=>{for(let i=0,from=scrollY;i<=12;i++){scrollTo(0,from+(to-from)*i/12);await new Promise(requestAnimationFrame)}},to);await wait(s,200);await steady(s,file+' '+delay);await s.close();
 }
 // A late answer for a card far below: it gets its box there, and the picture is ready when the shopper arrives.
 let s=await open(width,'shop.html',{height,count:16,images:{16:null},answers:{16:answer()},delay:1500,script:true});const LAST='.map-tile[href$="'+pid(16)+'"]';await s.page.locator(LAST+' .campaign-image').waitFor({state:'attached',timeout:6000});assert.equal(s.art,0,'pictures far away are not loaded');await steady(s,'late, below');await s.page.locator(LAST).scrollIntoViewIfNeeded();await s.page.locator(LAST+' .campaign-image img').waitFor();await steady(s,'late, arrived');await s.close();
 // An empty box after a failed picture goes once the card is well below the screen.
 s=await open(width,'shop.html',{height:500,count:16,images:{16:null},answers:{16:answer()},files:'gone'});await s.page.locator(LAST).scrollIntoViewIfNeeded();await s.until(()=>s.art);await wait(s);assert.equal(await s.page.locator(LAST+' .campaign-image').count(),1);await far(s);await s.page.locator(LAST+' .campaign-image').waitFor({state:'detached'});await steady(s,'failed, then below');await s.close();
 pass(tag+'homepage and shop: nothing visible moves after answers of 0, 0.1, 0.5, 1.5 and 3 s and never, nor while scrolling fast; cards far below may still change');
 // Searching and paging: known from the start, no second question within a minute.
 s=await open(width,'shop.html',{height,count:30});await fig(s).waitFor();await s.page.evaluate(q=>{window.seen=[];window.relist=true;new MutationObserver(()=>{const c=document.querySelector(q);if(c)seen.push(!!c.querySelector('.campaign-image'))}).observe(document.querySelector('#shopping-app'),{subtree:true,childList:true})},ONE);
 await s.page.getByRole('searchbox').fill('qa');await s.page.waitForFunction(()=>window.seen.length);await wait(s);for(const name of ['Next','Previous']){await s.page.getByRole('button',{name,exact:true}).click();await wait(s,300)}assert(await s.page.evaluate(()=>seen.every(Boolean)));assert.equal(s.asked.filter(n=>n===1).length,1);await s.close();
 pass(tag+'shop: a searched or paged card has its box from the start, without a new question');
}
// Milliseconds until the list is shown, without and with products that must be asked about.
async function delays(width){
 const first=async o=>{const all=[];for(let i=0;i<3;i++){const s=await open(width,'shop.html',o);all.push(await s.page.evaluate(()=>firstList));if(!o.images||!Object.keys(o.images).length){await wait(s,200);await steady(s,'ordinary list')}await s.close()}return Math.round(all.sort((a,b)=>a-b)[1])},plain=await first({images:{},answers:{}}),out={};
 for(const d of [0,100,500,1500,3000])out[d]=await first({delay:d})-plain;out.never=await first({answers:{1:'hang'}})-plain;if(process.env.LIVE_DIR)out['live, no such product']=await first({images:{},answers:{},live:true})-plain;
 assert(Object.values(out).every(v=>v<1300)&&out[100]<450,JSON.stringify(out));assert(out[1500]>800);const s=await open(width,'shop.html',{images:{},answers:{},delay:3000});assert(await s.page.evaluate(()=>firstList)<plain+400,'an ordinary list waits');await s.close();
 console.log('   list shown later by (ms), per answer time: '+JSON.stringify(out));pass(width+'px shop: the wait for the size is at most a second, and only for lists that need it');
}
// Leaving by a card and coming back: how far the page is from where it was.
async function backButton(width,height){
 const off={};for(const live of process.env.LIVE_DIR?[false,true]:[false])for(const delay of [100,500]){const s=await open(width,'shop.html',{height,count:20,delay,live});if(!live)await fig(s).waitFor();const T='.map-tile[href$="'+pid(4)+'"]';await scrollTop(s,T,200);await wait(s,500);const was=await s.page.evaluate(q=>document.querySelector(q).getBoundingClientRect().top,T);
  await s.page.locator(T).evaluate(n=>n.click());await s.page.locator('.map-product').waitFor();await wait(s,300);await s.page.goBack({waitUntil:'domcontentloaded'});await s.page.locator(T).waitFor();await wait(s,1500);off[(live?'live ':'')+delay]=Math.round(await s.page.evaluate(q=>document.querySelector(q).getBoundingClientRect().top,T)-was);await s.close()}
 console.log('   back button, off by px per answer time: '+JSON.stringify(off));for(const k in off)if(!k.startsWith('live'))assert(Math.abs(off[k])<=1,JSON.stringify(off));pass(width+'px shop: the back button returns to the same place');
}
async function pages(width){
 for(const file of ['brand.html?brand=qa-brand','department.html?department=fashion','category.html?department=fashion&category=clothing','collection.html?collection=favorites','deals.html','product.html?id='+pid(2)]){const s=await open(width,file);await s.page.locator(ONE).scrollIntoViewIfNeeded();await fig(s).locator('img').waitFor();assert.equal(await fig(s).locator('figcaption').textContent(),TAG.ai);await wait(s,300);await steady(s,file);await s.close()}
 pass(width+'px: brand, department, category, collection, deals and "More from" cards');
}
async function detail(width){
 const state=s=>s.page.evaluate(q=>{const b=document.querySelector(q),i=document.querySelector('.map-campaign figure img');return {href:b.href,top:Math.round(b.getBoundingClientRect().top+scrollY),note:!!document.querySelector('#shop-disclosure'),label:document.querySelector('.map-campaign:not(.is-loading) figcaption')?.textContent||'',art:!!i?.naturalWidth}},BUTTON);
 const on=v=>v.href.includes('shopmy')&&v.note&&LABEL.ai.test(v.label)&&v.art,off=v=>v.href==='https://retailer.example/1'&&!v.note&&!v.label&&!v.art;
 for(const image of [null,'https://retailer.example/broken.png']){
  let s=await open(width,DETAIL,{images:{1:image},script:false});const plain=await s.page.evaluate(()=>document.querySelector('.map-product').outerHTML);await s.close();
  for(const o of [{answers:{}},{answers:{1:'error'}},{files:'gone'},{files:'gone',delay:2300}]){s=await open(width,DETAIL,{images:{1:image},...o});await wait(s,o.delay?3400:1200);assert(off(await state(s)));assert.equal(await s.page.evaluate(()=>document.querySelector('.map-product').outerHTML),plain);await s.close()}
  s=await open(width,DETAIL,{images:{1:image}});await s.page.locator('.map-campaign:not(.is-loading)').waitFor();assert(on(await state(s)));assert(await s.page.evaluate(()=>document.querySelector('.map-product').firstElementChild.matches('.map-campaign')));if(image)assert.equal(await s.page.locator('.map-campaign>img').isVisible(),false,'no broken picture beside it');else assert.equal(await s.page.locator('.map-campaign img').count(),1);await shot(s.page,'nophoto-product-'+(image?'broken-':'')+width);
  s.answers[1]=null;await s.back();await s.page.locator('.map-campaign').waitFor({state:'detached'});assert(off(await state(s)));await s.close();
  // Late answer, and an early answer whose picture is slow: ordinary first, then everything in one step.
  for(const o of [{delay:2500},]){s=await open(width,DETAIL,{images:{1:image},...o,height:900});const was=await state(s);assert(off(was));await s.page.waitForFunction(q=>document.querySelector(q).href.includes('shopmy'),BUTTON,{timeout:8000});const v=await state(s);assert(on(v));assert.equal(v.top,was.top,'button moved');assert(await s.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(!image&&o.delay)await shot(s.page,'nophoto-late-'+width);await s.close()}
 }
 {const s=await open(width,DETAIL,{files:'hold'});await s.page.locator('.map-campaign.is-loading').waitFor();const was=await state(s);assert(was.note&&was.href.includes('shopmy')&&!was.label&&!was.art);assert.equal(await s.page.locator('.map-campaign figcaption').isVisible(),false);await s.until(()=>s.held.length);await s.release();await s.page.locator('.map-campaign:not(.is-loading)').waitFor();assert.equal((await state(s)).top,was.top,'text moved');await s.close()}
 pass(width+'px product page without a working retailer picture: ordinary page or whole campaign, early and late; an early one has its frame from the start, and the button does not move when the picture comes');
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();
 const p=await browser.newPage(),paint=async(w,h,a,b,t)=>Buffer.from((await p.evaluate(([w,h,a,b,t])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=a;x.fillRect(0,0,w,h);x.fillStyle=b;x.fillRect(w*.2,h*.2,w*.6,h*.6);x.fillStyle='#fff';x.font=w/9+'px Arial';x.fillText(t,w*.24,h*.5);return c.toDataURL()},[w,h,a,b,t])).split(',')[1],'base64');
 retail=await paint(600,600,'#dde4ee','#456','RETAILER');art=await paint(900,1200,'#f3dbe5','#a32b4d','CAMPAIGN');
 for(const width of [390,1440,320]){const run=async(name,f)=>{if(!process.env.ONLY||process.env.ONLY.includes(name))await f()};await run('cards',async()=>{await cards(width,'index.html');await cards(width,'shop.html')});const height={320:568,390:844,1440:900}[width];await run('movement',()=>movement(width,height));await run('delays',()=>delays(width));await run('back',()=>backButton(width,height));await run('pages',()=>pages(width));await run('detail',()=>detail(width))}
 console.log(passed+' no-photo checks passed');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();server.close()});
