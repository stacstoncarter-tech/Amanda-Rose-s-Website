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
async function open(width,file,{answers={1:answer()},images={1:null},files='ok',count=5,script=true,delay=0,height=900}={}){
 const context=await browser.newContext({viewport:{width,height}}),s={answers,files,asked:[],held:[],errors:[],art:0,now:0,most:0};
 await context.route(u=>!u.href.startsWith(base),r=>r.abort());if(!script)await context.route('**/rose-campaign-image.js',r=>r.abort());
 await context.route('https://retailer.example/**',r=>r.request().url().includes('broken')?r.abort():r.fulfill({contentType:'image/png',body:retail}));
 await context.route(isApi,async route=>{
  const q=route.request(),u=new URL(q.url()),p=u.pathname,send=(v,status=200,extra={})=>route.fulfill({status,headers:{...cors,...extra},contentType:'application/json',body:JSON.stringify(v)});if(q.method()==='OPTIONS')return send(null);
  if(p.endsWith('/rose_public_catalog')){const all=Array.from({length:count},(_,i)=>i+1).map(n=>({id:pid(n),name:'QA Item '+n,category:'fashion',url:'https://retailer.example/'+n,image:n in images?images[n]:'https://retailer.example/'+n+'.png',description:'Synthetic.',featured:n<4,status:'published',catalog:{},effective_catalog:{brand:'QA Brand',department:'fashion'}})),id=u.searchParams.get('id'),o=+u.searchParams.get('offset')||0,n=+u.searchParams.get('limit')||24,rows=id?.startsWith('eq.')?all.filter(x=>id==='eq.'+x.id):all.filter(x=>id!=='neq.'+x.id);return send(rows.slice(o,o+n),200,{'content-range':'0-0/'+rows.length})}
  if(p.endsWith('/rose_public_campaign')){const n=+q.postDataJSON().p_product.slice(-12);s.asked.push(n);s.now++;s.most=Math.max(s.most,s.now);const a=s.answers[n]??null;if(a==='hang')return;if(delay)await new Promise(r=>setTimeout(r,delay));s.now--;return a==='error'?send({message:'boom'},500):a==='offline'?route.abort('failed'):send(a)}
  if(p.includes('/rose-campaign-public/')){s.art++;const go=()=>s.files==='gone'?send({},400):route.fulfill({contentType:'image/png',headers:cors,body:art});if(s.files==='hold'){s.held.push(go);return}return go()}
  return send([]);
 });
 const page=await context.newPage();page.on('pageerror',e=>s.errors.push(e.message));await page.goto(base+file,{waitUntil:'domcontentloaded'});await page.locator(file===DETAIL?BUTTON:FIRST).first().waitFor();
 return Object.assign(s,{page,until:async f=>{for(let i=0;i<120&&!f();i++)await page.waitForTimeout(50);assert(f(),'timeout')},release:async(files='ok')=>{s.files=files;for(const go of s.held.splice(0))await go()},back:()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))),close:async()=>{assert.deepEqual(s.errors,[]);await context.close()}});
}
const app=s=>s.page.evaluate(()=>document.querySelector('#featured-offers,#shopping-app').outerHTML.replace(/brands-[a-z0-9]+/g,'').replace(/ data-orientation="\w+"| style=""/g,''));
const fig=s=>s.page.locator(ONE).locator('.campaign-image'),scrollTop=(s,sel,at)=>s.page.evaluate(([q,at])=>scrollBy({top:document.querySelector(q).getBoundingClientRect().top-at,behavior:'instant'}),[sel,at]);
const wait=(s,ms=700)=>s.page.waitForTimeout(ms);
// Everything the shopper sees of the cards and headings, with its place.
const visible=s=>s.page.evaluate(()=>Object.fromEntries([...document.querySelectorAll('.map-tile strong,.featured-deal strong,h1,h2,.map-toolbar input')].map(n=>[(n.textContent||n.placeholder),n.getBoundingClientRect()]).filter(([,r])=>r.top>=0&&r.bottom<=innerHeight).map(([t,r])=>[t,Math.round(r.top)])));
const still=(a,b,m)=>{for(const k in a)if(k in b||true)assert(Math.abs(a[k]-(b[k]??NaN))<=1,m+': '+k+' from '+a[k]+' to '+b[k])};

async function cards(width,file){
 const tag=width+'px '+file+': ';
 for(const [kind,image] of [['missing',null],['empty',''],['refused','javascript:alert(1)']]){
  let s=await open(width,file,{images:{1:image},script:false});await s.page.locator(ONE).scrollIntoViewIfNeeded();await wait(s,300);const plain=await app(s);assert.equal(await s.page.locator(ONE).locator('img').count(),0);await s.close();
  for(const [name,o] of kind==='missing'?Object.entries({none:{answers:{}},error:{answers:{1:'error'}},offline:{answers:{1:'offline'}},hang:{answers:{1:'hang'}},'unknown type':{answers:{1:answer('drawing')}},'broken picture':{files:'gone'}}):[['none',{answers:{}}]]){s=await open(width,file,{images:{1:image},...o});await s.page.locator(ONE).scrollIntoViewIfNeeded();await wait(s,name==='hang'?4800:900);assert.equal(await app(s),plain,name);assert(s.asked.includes(1));if(name==='broken picture')assert(s.art);await s.close()}
  s=await open(width,file,{images:{1:image},files:'hold'});await s.page.locator(ONE).scrollIntoViewIfNeeded();await s.until(()=>s.held.length);await wait(s);assert.equal(await app(s),plain,'before the picture has loaded');await s.release();await fig(s).waitFor();
  const got=await s.page.evaluate(q=>{const c=document.querySelector(q),f=c.querySelector('.campaign-image'),box=f.closest('.latest-art')||f,other=[...document.querySelectorAll('.featured-deal,.map-tile[href^="product.html"]')].find(n=>n!==c),ref=other.querySelector('.latest-art')||other.querySelector('img'),r=n=>{const b=n.getBoundingClientRect(),p=n.parentElement.getBoundingClientRect();return [b.width,b.height,b.top-p.top,b.left-p.left].map(Math.round)};return {mine:r(box),theirs:r(ref),first:c.firstElementChild===box,href:(c.querySelector('a')||c).getAttribute('href'),shopmy:c.outerHTML.includes('shopmy'),loaded:f.querySelector('img').naturalWidth>0,order:c.querySelector('strong').textContent,wide:document.documentElement.scrollWidth<=innerWidth}},ONE);
  assert.deepEqual(got.mine,got.theirs,'the same box as a picture card');assert(got.first&&got.loaded&&!got.shopmy&&got.wide);assert.equal(got.href,DETAIL);assert.equal(got.order,'QA Item 1');assert.equal(await fig(s).locator('figcaption').textContent(),TAG.ai);
  if(kind==='missing')await shot(s.page,'nophoto-'+file.slice(0,5)+'-'+width);
  for(const type of ['photo','layout']){s.answers[1]=answer(type);await s.back();await s.page.waitForFunction(l=>document.querySelector('.campaign-image img')?.alt===l,ALT[type]+'QA Item 1');assert.equal(await s.page.evaluate(()=>document.querySelector('.campaign-image figcaption')?.textContent),TAG[type])}
  s.answers[1]=null;await s.back();await fig(s).waitFor({state:'detached'});assert.equal(await app(s),plain,'after the campaign ended');assert(s.most<=3);await s.close();
 }
 pass(tag+'without a retailer picture the card is the ordinary one until the campaign picture has loaded, has the box of a picture card then, and returns after the end');
 const s=await open(width,file,{images:{1:'https://retailer.example/broken.png'}});await s.page.locator(ONE).scrollIntoViewIfNeeded();await fig(s).waitFor();assert.equal(await s.page.locator(ONE).locator('img').count(),1);await s.close();
 pass(tag+'a retailer picture that does not load is replaced by the campaign picture');
}
async function movement(width,height){
 const tag=width+'x'+height+' shop: ',hold={files:'hold',count:16,height},start=async o=>{const s=await open(width,'shop.html',{...hold,...o});await scrollTop(s,ONE,height-10);await s.until(()=>s.held.length);return s};
 // Below the screen: at once, unseen.
 let s=await start();await scrollTop(s,ONE,height+5);let a=await visible(s);await s.release();await fig(s).waitFor({state:'attached'});still(a,await visible(s),'below');await s.close();
 // Above the screen, and partly above: nothing on the screen moves, neither at the start nor at the end of the campaign.
 for(const [at,images] of [[-700,{1:null}],[-60,{1:null}],[-700,{1:null,2:null,3:null}],[-60,{1:null,2:null,3:null}]]){const strict=width<500||at<-300||images[2]===null;s=await start({images});await scrollTop(s,ONE,at);await wait(s);a=await visible(s);assert(Object.keys(a).length);await s.release();await fig(s).waitFor({state:'attached'});await wait(s,200);
  const b=await visible(s);if(strict)still(a,b,'above '+at);
  a=await visible(s);s.answers[1]=null;await s.back();await fig(s).waitFor({state:'detached'});await wait(s,200);if(strict)still(a,await visible(s),'ended above '+at);await s.close()}
 // Pressed, scrolling or aiming: nothing moves until the shopper rests.
 s=await start();await scrollTop(s,ONE,60);await wait(s);a=await visible(s);const two=s.page.locator('.map-tile[href$="'+pid(2)+'"]'),box=await two.boundingBox();await two.evaluate(n=>n.addEventListener('click',e=>{e.preventDefault();window.went=true}));
 await s.page.mouse.move(box.x+30,box.y+30);await s.page.mouse.down();await s.release();await wait(s,1500);still(a,await visible(s),'pressed');assert.equal(await fig(s).count(),0);await s.page.mouse.up();assert(await s.page.evaluate(()=>went));
 for(let i=0;i<8;i++){await s.page.mouse.move(box.x+30+i,box.y+30);await wait(s,150)}still(a,await visible(s),'aiming');assert.equal(await fig(s).count(),0);
 for(let i=0;i<6;i++){await s.page.evaluate(i=>scrollBy(0,i%2?1:-1),i);await wait(s,150)}assert.equal(await fig(s).count(),0,'scrolling');
 // At rest, fully on the screen: it grows downwards, once.
 a=await visible(s);const tall=await s.page.evaluate(()=>document.documentElement.scrollHeight);await fig(s).waitFor();const b=await visible(s),grown=await s.page.evaluate(()=>document.documentElement.scrollHeight)-tall,top=await s.page.locator(ONE).evaluate(n=>Math.round(n.getBoundingClientRect().top));assert(Math.abs(top-60)<=1);
 if(width<500)assert.equal(grown,252);else assert.equal(grown,0,'the row is as tall as its picture cards');await wait(s);await s.close();
 if(width>500){s=await start({images:{1:null,2:null,3:null}});await scrollTop(s,ONE,60);const h=await s.page.evaluate(()=>document.documentElement.scrollHeight);await s.release();await fig(s).waitFor();assert.equal(await s.page.evaluate(()=>document.documentElement.scrollHeight)-h,252,'a row without any picture');await s.close()}
 // Searched away and back within a minute: there from the start.
 s=await start();await s.release();await scrollTop(s,ONE,60);await fig(s).waitFor();await s.page.evaluate(q=>{window.seen=[];new MutationObserver(()=>{const c=document.querySelector(q);if(c)seen.push(!!c.querySelector('.campaign-image'))}).observe(document.querySelector('#shopping-app'),{subtree:true,childList:true})},ONE);
 await s.page.getByRole('searchbox').fill('qa');await s.page.waitForFunction(()=>window.seen.length);await wait(s);assert(await s.page.evaluate(()=>seen.every(Boolean)));assert.equal(s.asked.filter(n=>n===1).length,1);await s.close();
 pass(tag+'nothing on the screen moves for a card below or above it, during a press, scroll or while aiming; a resting shopper sees the page grow by '+grown+' px once');
}
async function pages(width){
 for(const file of ['brand.html?brand=qa-brand','department.html?department=fashion','category.html?department=fashion&category=clothing','collection.html?collection=favorites','deals.html','product.html?id='+pid(2)]){const s=await open(width,file);await s.page.locator(ONE).scrollIntoViewIfNeeded();await fig(s).waitFor();assert.equal(await fig(s).locator('figcaption').textContent(),TAG.ai);await s.close()}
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
  for(const o of [{delay:2500},...(image?[]:[{files:'hold'}])]){s=await open(width,DETAIL,{images:{1:image},...o,height:900});const was=await state(s);assert(off(was));if(o.files){assert.equal(await s.page.locator('.map-campaign').count(),0,'no empty frame');await s.until(()=>s.held.length);await s.release()}await s.page.waitForFunction(q=>document.querySelector(q).href.includes('shopmy'),BUTTON,{timeout:8000});const v=await state(s);assert(on(v));assert.equal(v.top,was.top,'button moved');assert(await s.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(!image&&o.delay)await shot(s.page,'nophoto-late-'+width);await s.close()}
 }
 pass(width+'px product page without a working retailer picture: ordinary page or whole campaign, early and late, never an empty frame or a moving button');
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();
 const p=await browser.newPage(),paint=async(w,h,a,b,t)=>Buffer.from((await p.evaluate(([w,h,a,b,t])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=a;x.fillRect(0,0,w,h);x.fillStyle=b;x.fillRect(w*.2,h*.2,w*.6,h*.6);x.fillStyle='#fff';x.font=w/9+'px Arial';x.fillText(t,w*.24,h*.5);return c.toDataURL()},[w,h,a,b,t])).split(',')[1],'base64');
 retail=await paint(600,600,'#dde4ee','#456','RETAILER');art=await paint(900,1200,'#f3dbe5','#a32b4d','CAMPAIGN');
 for(const width of [390,1440]){const run=async(name,f)=>{if(!process.env.ONLY||process.env.ONLY.includes(name))await f()};await run('cards',async()=>{await cards(width,'index.html');await cards(width,'shop.html')});await run('movement',()=>movement(width,width<500?844:900));await run('pages',()=>pages(width));await run('detail',()=>detail(width))}
 console.log(passed+' no-photo checks passed');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();server.close()});
