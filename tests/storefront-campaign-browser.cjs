// The picture of an approved campaign on the homepage, shop cards and product page. All data is synthetic.
const {launch,isApi}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'};
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*'};
const pid=n=>'123e4567-e89b-12d3-a456-'+String(n).padStart(12,'0'),product=n=>({id:pid(n),name:'QA Item '+n,category:'fashion',url:'https://retailer.example/'+n,image:'https://retailer.example/'+n+'.png',description:'Synthetic.',featured:n<4,status:'published',catalog:{},effective_catalog:{brand:'QA Brand',department:'fashion'}});
const answer=(type='ai',letter='a')=>({artwork:letter.repeat(64)+'.png',shop_url:'https://go.shopmy.us/p/TEST-FIXTURE',image_type:type});
const LABEL={photo:'Campaign photo.',layout:'Campaign image made from a photo.',ai:'AI-generated image, for illustration only. It is not a real photo of Amanda and does not mean she has used this product.'},ALT={photo:'Campaign photo for ',layout:'Campaign image for ',ai:'AI-generated illustration for '};
let browser,base,retail,art,passed=0;const pass=t=>{passed++;console.log('PASS '+t)};
const same=(d,p,m)=>{let i=0;while(d[i]===p[i]&&i<d.length)i++;assert(d===p,(m||'')+' differs: '+d.slice(Math.max(0,i-60),i+120)+' ||| '+p.slice(Math.max(0,i-60),i+120))};
const shot=(page,name)=>process.env.SHOT_DIR?page.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png')}):null;
// answers: product number -> answer, 'hang', 'error', 'offline'; files: 'ok','gone','hold'
async function open(width,file,{answers={},files='ok',count=3,script=true,wait=true}={}){
 const context=await browser.newContext({viewport:{width,height:900}}),s={answers,files,asked:[],now:0,most:0,held:[],errors:[],art:0,delay:0};
 await context.route(u=>!u.href.startsWith(base),r=>r.abort());
 if(!script)await context.route('**/rose-campaign-image.js',r=>r.abort());
 await context.route('https://retailer.example/**',r=>r.fulfill({contentType:'image/png',body:retail}));
 await context.route(isApi,async route=>{
  const q=route.request(),u=new URL(q.url()),p=u.pathname,send=(v,status=200,extra={})=>route.fulfill({status,headers:{...cors,...extra},contentType:'application/json',body:JSON.stringify(v)});
  if(q.method()==='OPTIONS')return send(null);
  if(p.endsWith('/rose_public_catalog')){const all=Array.from({length:count},(_,i)=>product(i+1)),id=u.searchParams.get('id'),o=+u.searchParams.get('offset')||0,n=+u.searchParams.get('limit')||24;const rows=id?.startsWith('eq.')?all.filter(x=>id==='eq.'+x.id):all.filter(x=>!id||id!=='neq.'+x.id);return send(rows.slice(o,o+n),200,{'content-range':'0-0/'+rows.length})}
  if(p.endsWith('/rose_public_campaign')){
   const n=+q.postDataJSON().p_product.slice(-12);assert.equal(q.headers().authorization,undefined);s.asked.push(n);s.now++;s.most=Math.max(s.most,s.now);const a=s.answers[n]??null;
   if(a==='hang')return;if(s.delay)await new Promise(r=>setTimeout(r,s.delay));s.now--;if(a==='offline')return route.abort('failed');if(a==='error')return send({message:'boom'},500);return send(a)}
  if(p.includes('/rose-campaign-public/')){s.art++;const go=()=>s.files==='gone'?send({message:'not found'},400):route.fulfill({contentType:'image/png',headers:cors,body:art});if(s.files==='hold'){s.held.push(go);return}return go()}
  return send([]);
 });
 const page=await context.newPage();page.on('pageerror',e=>s.errors.push(e.message));await page.goto(base+file,{waitUntil:'domcontentloaded'});
 if(wait)await page.locator(file==='index.html'?'.featured-deal':'.map-grid .map-tile[href^="product.html"]').first().waitFor();
 return Object.assign(s,{context,page,back:()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))),close:async()=>{assert.deepEqual(s.errors,[]);await context.close()}});
}
const view={'index.html':['.featured-deal','#featured-offers'],'shop.html':['.map-tile[href^="product.html"]','#shopping-app']};
const dom=(s,file)=>s.page.evaluate(q=>document.querySelector(q).outerHTML.replace(/brands-[a-z0-9]+/g,'').replace(/ data-orientation="\w+"| style=""/g,''),view[file][1]);
const boxes=(s,file)=>s.page.evaluate(q=>[...document.querySelectorAll(q)].map(n=>{const b=n.getBoundingClientRect();return [b.width,b.height,n.querySelector('strong').getBoundingClientRect().top-b.top].map(Math.round)}),view[file][0]);
const quiet=async s=>{await s.page.waitForLoadState('networkidle');await s.page.waitForTimeout(150)};
async function cards(width,file){
 const tag=width+'px '+file+': ',[card]=view[file],first=s=>s.page.locator(card).first();
 const look=async s=>{await first(s).scrollIntoViewIfNeeded();await quiet(s)};
 let s=await open(width,file);await look(s);const plain=await dom(s,file),size=await boxes(s,file);assert(!/campaign/i.test(plain));await s.close();
 s=await open(width,file,{script:false});await look(s);same(await dom(s,file),plain);assert.equal(s.asked.length,0);await s.close();
 for(const [name,over] of Object.entries({error:{answers:{1:'error'}},offline:{answers:{1:'offline'}},hang:{answers:{1:'hang'}},'unknown label':{answers:{1:answer('drawing')}},'no label':{answers:{1:{...answer(),image_type:undefined}}},'other shop':{answers:{1:{...answer(),shop_url:'https://evil.example/'}}},'broken picture':{answers:{1:answer()},files:'gone'}})){
  s=await open(width,file,over);await first(s).scrollIntoViewIfNeeded();await s.page.waitForTimeout(name==='hang'?4600:400);same(await dom(s,file),plain,name);assert(s.asked.includes(1));if(name==='broken picture')assert(s.art>0);await s.close();
 }
 pass(tag+'no campaign, failures, slow answers, unknown labels and a broken picture leave the cards exactly as they are');

 s=await open(width,file,{answers:{1:answer()},files:'hold'});await first(s).scrollIntoViewIfNeeded();for(let i=0;i<60&&!s.held.length;i++)await s.page.waitForTimeout(50);assert(s.held.length);
 same(await dom(s,file),plain,'the retailer picture stays while the campaign picture loads');s.files='ok';for(const go of s.held)await go();
 const fig=first(s).locator('figure.campaign-image');await fig.waitFor();await quiet(s);
 assert.deepEqual(await boxes(s,file),size,'layout moved');assert.equal(await fig.locator('img').getAttribute('alt'),ALT.ai+'QA Item 1');assert.equal(await fig.locator('figcaption').textContent(),LABEL.ai);
 const seen=await fig.evaluate(f=>{const b=f.getBoundingClientRect(),c=f.querySelector('figcaption'),l=c.getBoundingClientRect(),i=f.querySelector('img'),p=i.getBoundingClientRect(),holder=f.parentElement.getBoundingClientRect();return {inside:l.bottom<=Math.min(b.bottom,holder.bottom)+1&&l.right<=b.right+1&&c.scrollHeight<=c.clientHeight+1,clear:p.bottom<=l.top+1,high:p.height,loaded:i.complete&&i.naturalWidth>0,font:parseFloat(getComputedStyle(c).fontSize),pics:f.parentElement.querySelectorAll('img').length}});
 assert(seen.inside&&seen.clear&&seen.loaded&&seen.high>=100&&seen.font>=13&&seen.pics===1,JSON.stringify(seen));
 assert.equal(await s.page.locator('.campaign-image').count(),1);const html=await dom(s,file);assert(!html.includes('shopmy'),'no affiliate link on a card');
 const href=file==='index.html'?first(s).locator('a'):first(s);assert.equal(await href.getAttribute('href'),'product.html?id='+pid(1));
 assert.equal(new Set(s.asked).size,s.asked.length,'asked twice');assert.deepEqual(await s.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await shot(s.page,file.replace('.html','')+'-'+width);
 pass(tag+'the campaign picture replaces the retailer picture once loaded, with its label, without moving anything or changing the link');
 for(const type of ['photo','layout']){s.answers[1]=answer(type);await s.back();await s.page.waitForFunction(l=>document.querySelector('.campaign-image figcaption')?.textContent===l,LABEL[type]);assert.equal(await fig.locator('img').getAttribute('alt'),ALT[type]+'QA Item 1')}
 pass(tag+'each kind of picture has its own label and description');
 // Ended, taken down, lapsed or changed price: the database answers null.
 const before=s.asked.length;s.answers[1]=null;await s.back();await fig.waitFor({state:'detached'});same(await dom(s,file),plain);assert.equal(s.asked.length,before+1,'only the shown campaign is asked again');
 await s.page.reload();await s.page.locator(card).first().waitFor();await look(s);same(await dom(s,file),plain);await s.close();
 for(const bad of ['error','hang']){s=await open(width,file,{answers:{1:answer()}});await first(s).scrollIntoViewIfNeeded();await s.page.locator('.campaign-image').waitFor();s.answers[1]=bad;await s.back();await s.page.locator('.campaign-image').waitFor({state:'detached',timeout:7000});same(await dom(s,file),plain);await s.close()}
 pass(tag+'a campaign that ended, or that cannot be confirmed, leaves with its label on return to the page and on reload');
}
async function many(width){
 const answers=Object.fromEntries(Array.from({length:60},(_,i)=>[i+1,i%2?null:answer(['ai','photo','layout'][i%3],'abc'[i%3])]));
 const s=await open(width,'shop.html',{count:60,answers});s.delay=40;await quiet(s);const early=s.asked.length;assert(early<=(width<500?3:12),'asked '+early+' before scrolling');
 for(let y=0;y<14000;y+=500){await s.page.evaluate(y=>scrollTo(0,y),y);await s.page.waitForTimeout(60)}await quiet(s);
 assert.equal(s.asked.length,24);assert.equal(new Set(s.asked).size,24);assert(s.most<=3,'at once: '+s.most);assert.equal(await s.page.locator('.campaign-image').count(),12);
 const go=async name=>{await s.page.getByRole('button',{name,exact:true}).click();await s.page.waitForFunction(()=>!document.querySelector('.map-grid[aria-busy]'));for(let y=0;y<14000;y+=500){await s.page.evaluate(y=>scrollTo(0,y),y);await s.page.waitForTimeout(60)}await quiet(s)};
 await go('Next');assert.equal(s.asked.length,48);await go('Previous');assert.equal(s.asked.length,48,'answers are remembered');assert.equal(await s.page.locator('.campaign-image').count(),12);
 await s.close();pass(width+'px shop with 60 products: '+early+' questions before scrolling, one per product seen, at most three at once');
}
async function detail(width){
 const file='product.html?id='+pid(1),pic=s=>s.page.locator('.map-campaign figure img'),info=s=>s.page.locator('.map-product h1').evaluate(n=>Math.round(n.getBoundingClientRect().top+scrollY));
 let s=await open(width,file,{answers:{1:answer()},files:'hold'});await s.page.locator('.map-campaign.is-loading').waitFor();for(let i=0;i<60&&!s.held.length;i++)await s.page.waitForTimeout(50);await s.page.waitForFunction(()=>document.querySelector('.map-campaign figure img').naturalWidth>0);
 assert.equal(await pic(s).getAttribute('src'),product(1).image);assert.equal(await s.page.locator('.map-campaign figcaption').isVisible(),false,'no campaign label on the retailer picture');const top=await info(s);
 for(const go of s.held)await go();await s.page.locator('.map-campaign:not(.is-loading)').waitFor();assert.equal(await info(s),top,'text moved');assert.equal(await pic(s).getAttribute('alt'),ALT.ai+'QA Item 1');assert(await s.page.locator('.map-campaign figcaption').isVisible());assert.equal(await s.page.locator('.map-campaign>img').getAttribute('src'),product(1).image);assert(await s.page.locator('.map-campaign>img').isVisible());assert.equal(await s.page.locator('.map-button.primary').getAttribute('href'),answer().shop_url);assert(await s.page.locator('#shop-disclosure').isVisible());await shot(s.page,'product-'+width);
 s.answers[1]=null;await s.back();await s.page.locator('.map-campaign').waitFor({state:'detached'});assert.equal(await s.page.locator('.map-product>img').getAttribute('src'),product(1).image);assert.equal(await s.page.locator('.map-button.primary').getAttribute('href'),product(1).url);await s.close();
 s=await open(width,file,{answers:{1:'hang'},wait:false});await s.page.locator('.map-product>img').waitFor({timeout:3500});assert.equal(await s.page.locator('.map-campaign').count(),0);await s.close();
 s=await open(width,file,{answers:{1:answer()},files:'gone'});await s.page.locator('.map-product>img').waitFor();assert.equal(await s.page.locator('.map-campaign').count(),0);assert.equal(await s.page.locator('#shop-disclosure').count(),0);await s.close();
 s=await open(width,file,{script:false,answers:{1:answer()}});assert.equal(await s.page.locator('.map-product>img').getAttribute('src'),product(1).image);await s.close();
 // Cards under "More from" follow the same rules.
 s=await open(width,file,{answers:{2:answer('photo')}});await s.page.locator('.map-tile[href*="0002"]').scrollIntoViewIfNeeded();await s.page.locator('.map-tile[href*="0002"] .campaign-image').waitFor();await s.close();
 pass(width+'px product page: retailer picture first, then the campaign picture in the same place with the retailer picture below; slow, broken or ended campaigns give the ordinary page');
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();
 const p=await browser.newPage(),paint=async(w,h,a,b,t)=>Buffer.from((await p.evaluate(([w,h,a,b,t])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle=a;x.fillRect(0,0,w,h);x.fillStyle=b;x.fillRect(w*.2,h*.2,w*.6,h*.6);x.fillStyle='#fff';x.font=w/9+'px Arial';x.fillText(t,w*.24,h*.5);return c.toDataURL()},[w,h,a,b,t])).split(',')[1],'base64');
 retail=await paint(600,600,'#dde4ee','#456','RETAILER');art=await paint(800,1000,'#f3dbe5','#a32b4d','CAMPAIGN');await p.close();
 for(const width of (process.env.WIDTHS||"390,1440").split(",").map(Number)){for(const file of Object.keys(view))await cards(width,file);await many(width);await detail(width)}
 console.log(passed+' storefront campaign checks passed');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();server.close()});
