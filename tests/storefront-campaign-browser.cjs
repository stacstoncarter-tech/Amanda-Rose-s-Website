// The picture of an approved campaign on the homepage, shop cards and product page. All data is synthetic.
const {launch,isApi}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'};
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*'};
const pid=n=>'123e4567-e89b-12d3-a456-'+String(n).padStart(12,'0'),product=n=>({id:pid(n),name:'QA Item '+n,category:'fashion',url:'https://retailer.example/'+n,image:'https://retailer.example/'+n+'.png',description:'Synthetic.',featured:n<4,status:'published',catalog:{},effective_catalog:{brand:'QA Brand',department:'fashion'}});
const answer=(type='ai',letter='a')=>({artwork:letter.repeat(64)+'.png',shop_url:'https://go.shopmy.us/p/TEST-FIXTURE',image_type:type});
const LABEL={photo:'Campaign photo.',layout:'Campaign image made from a photo.',ai:'AI-generated image, for illustration only. It is not a real photo of Amanda and does not mean she has used this product.'},TAG={photo:undefined,layout:'Edited image',ai:'AI-generated'},ALT={photo:'Campaign photo for ',layout:'Campaign image for ',ai:'AI-generated illustration for '};
let browser,base,retail,art,paint,passed=0;const pass=t=>{passed++;console.log('PASS '+t)};
const same=(d,p,m)=>{let i=0;while(d[i]===p[i]&&i<d.length)i++;assert(d===p,(m||'')+' differs: '+d.slice(Math.max(0,i-60),i+120)+' ||| '+p.slice(Math.max(0,i-60),i+120))};
const shot=(page,name)=>process.env.SHOT_DIR?page.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png')}):null;
// answers: product number -> answer, 'hang', 'error', 'offline'; files: 'ok','gone','hold'
async function open(width,file,{answers={},files='ok',count=3,script=true,wait=true,delay=0,main=null}={}){
 const context=await browser.newContext({viewport:{width,height:900}}),s={answers,files,asked:[],now:0,most:0,held:[],errors:[],art:0,delay};
 await context.route(u=>!u.href.startsWith(base),r=>r.abort());
 if(main)await context.route('**/rose-shopping.js',r=>r.fulfill({contentType:'text/javascript',body:main}));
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
 assert.deepEqual(await boxes(s,file),size,'layout moved');assert.equal(await fig.locator('img').getAttribute('alt'),ALT.ai+'QA Item 1');assert.equal(await fig.locator('figcaption').textContent(),TAG.ai);
 const seen=await fig.evaluate(f=>{const b=f.getBoundingClientRect(),c=f.querySelector('figcaption'),l=c.getBoundingClientRect(),i=f.querySelector('img'),p=i.getBoundingClientRect(),holder=f.parentElement.getBoundingClientRect();return {inside:l.bottom<=Math.min(b.bottom,holder.bottom)+1&&l.right<=b.right+1&&c.scrollHeight<=c.clientHeight+1,corner:l.top>b.top+b.height*2/3&&l.left>=b.left+4&&l.right<b.right,full:Math.abs(p.height-b.height)<=1&&Math.abs(p.width-b.width)<=1&&getComputedStyle(i).objectFit==='contain',loaded:i.complete&&i.naturalWidth>0,font:parseFloat(getComputedStyle(c).fontSize),pics:f.parentElement.querySelectorAll('img').length}});
 assert(seen.inside&&seen.corner&&seen.full&&seen.loaded&&seen.font>=12&&seen.pics===1,JSON.stringify(seen));
 assert.equal(await s.page.locator('.campaign-image').count(),1);const html=await dom(s,file);assert(!html.includes('shopmy'),'no affiliate link on a card');
 const href=file==='index.html'?first(s).locator('a'):first(s);assert.equal(await href.getAttribute('href'),'product.html?id='+pid(1));
 assert.equal(new Set(s.asked).size,s.asked.length,'asked twice');assert.deepEqual(await s.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await shot(s.page,file.replace('.html','')+'-'+width);
 pass(tag+'the campaign picture replaces the retailer picture once loaded, with its label, without moving anything or changing the link');
 for(const type of ['photo','layout']){s.answers[1]=answer(type);await s.back();await s.page.waitForFunction(l=>document.querySelector('.campaign-image img')?.alt===l,ALT[type]+'QA Item 1');assert.equal(await s.page.evaluate(()=>document.querySelector('.campaign-image figcaption')?.textContent),TAG[type]);const heard=await fig.ariaSnapshot();assert.equal((heard.match(/AI-generated/g)||[]).length,0);assert.equal(heard.includes('Edited image'),type==='layout')}
 pass(tag+'each kind of picture has its own label and description');
 // Ended, taken down, lapsed or changed price: the database answers null.
 const before=s.asked.length;s.answers[1]=null;await s.back();await fig.waitFor({state:'detached'});same(await dom(s,file),plain);assert.equal(s.asked.length,before+1,'only the shown campaign is asked again');
 await s.page.reload();await s.page.locator(card).first().waitFor();await look(s);same(await dom(s,file),plain);await s.close();
 for(const bad of ['error','hang']){s=await open(width,file,{answers:{1:answer()}});await first(s).scrollIntoViewIfNeeded();await s.page.locator('.campaign-image').waitFor();s.answers[1]=bad;await s.back();await s.page.locator('.campaign-image').waitFor({state:'detached',timeout:7000});same(await dom(s,file),plain);await s.close()}
 pass(tag+'a campaign that ended, or that cannot be confirmed, leaves with its label on return to the page and on reload');
}
// Pictures of every shape and brightness, normal and enlarged text.
async function shapes(width,file){
 const [card]=view[file],normal=art;
 for(const [name,w,h,a,b] of [['portrait-light',900,1200,'#fff','#f3dbe5'],['portrait-dark',900,1200,'#111','#333'],['square-busy',1000,1000,'busy','#fff'],['landscape-dark',1600,900,'#1a1a1a','#a32b4d']]){
  art=await paint(w,h,a,b,'CAMPAIGN');const s=await open(width,file,{answers:{1:answer()}});await s.page.locator(card).first().scrollIntoViewIfNeeded();const fig=s.page.locator('.campaign-image');await fig.waitFor();
  for(const size of ['100%','200%']){
   await s.page.addStyleTag({content:'html{font-size:'+size+'!important}'});
   await fig.scrollIntoViewIfNeeded();
   const v=await fig.evaluate(f=>{const c=f.querySelector('figcaption'),t=c.getBoundingClientRect(),b=f.getBoundingClientRect(),y=getComputedStyle(c),mid=[b.left+b.width/2,b.top+b.height/2],lum=q=>{const n=q.match(/[\d.]+/g).slice(0,3).map(x=>(x/=255)<=.03928?x/12.92:((x+.055)/1.055)**2.4);return .2126*n[0]+.7152*n[1]+.0722*n[2]},[l,d]=[lum(y.color),lum(y.backgroundColor)].sort((a,b)=>b-a);
    return {in:t.left>=b.left&&t.right<=b.right&&t.top>=b.top&&t.bottom<=b.bottom,mid:t.top>mid[1]+b.height/8,contrast:(l+.05)/(d+.05),solid:!/rgba/.test(y.backgroundColor)&&y.opacity==='1',font:parseFloat(y.fontSize),top:document.elementFromPoint(t.left+t.width/2,t.top+t.height/2)===c}});
   assert(v.in&&v.mid&&v.contrast>=4.5&&v.solid&&v.top&&v.font>=(size==='100%'?12:24),name+' '+size+JSON.stringify(v));if(size==='100%')assert(await s.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await s.page.locator(card).first().hover();assert(await fig.locator('figcaption').isVisible());if(process.env.SHOT_DIR)await s.page.locator(card).first().screenshot({path:path.join(process.env.SHOT_DIR,['tag',file.slice(0,5),name,size.slice(0,3),width].join('-')+'.png')});
  }
  await s.close();
 }
 art=normal;pass(width+'px '+file+': the tag is readable, in the corner and on top for light, dark and busy pictures of every shape, also with text twice as large');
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
const MAIN=process.env.MAIN_SHOPPING&&fs.readFileSync(process.env.MAIN_SHOPPING,'utf8');
const BUTTON='.map-product .map-button.primary';
const state=s=>s.page.evaluate(q=>{const b=document.querySelector(q),r=b.getBoundingClientRect(),f=document.querySelector('.map-campaign figure img');return {href:b.href,top:Math.round(r.top+scrollY),note:!!document.querySelector('#shop-disclosure'),label:document.querySelector('.map-campaign:not(.is-loading) figcaption')?.textContent||'',art:!!f&&/rose-campaign-public/.test(f.src)&&f.naturalWidth>0}},BUTTON);
const whole=(v,on,m)=>assert.deepEqual([v.href,v.note,v.label,v.art],on?[answer().shop_url,true,LABEL.ai,true]:[product(1).url,false,'',false],m);
// Every state the page is ever in, recorded in the page itself: link and disclosure, picture and label.
const watch=s=>s.page.evaluate(q=>{window.mixed=[];new MutationObserver(()=>{const b=document.querySelector(q);if(!b)return;const link=b.href.includes('shopmy'),note=!!document.querySelector('#shop-disclosure'),label=!!document.querySelector('.map-campaign:not(.is-loading) figcaption'),art=!!document.querySelector('.map-campaign figure img[src*="rose-campaign-public"]');if(new Set([link,note,label,art]).size>1)window.mixed.push([link,note,label,art])}).observe(document.querySelector('#shopping-app'),{subtree:true,childList:true,attributes:true})},BUTTON);
async function late(width){
 const file='product.html?id='+pid(1),change=s=>s.page.waitForFunction(q=>document.querySelector(q)?.href.includes('shopmy'),BUTTON,{timeout:9000}),ready=async s=>{await s.page.locator(BUTTON).waitFor();await s.page.evaluate(()=>scrollTo(0,200))};
 for(const delay of [500,2500,3800]){
  let s=await open(width,file,{answers:{1:answer()},delay,wait:false});await ready(s);const early=await state(s);
  if(delay>500){whole(early,false,'ordinary page first');await watch(s);await s.page.waitForFunction(()=>document.querySelector('.map-product>img').naturalWidth>0);const at=await state(s);await s.page.locator(BUTTON).evaluate(n=>n.focus({preventScroll:true}));await change(s);const v=await state(s);whole(v,true,'late '+delay);if(await s.page.evaluate(q=>document.querySelector(q).nextElementSibling?.id==='shop-disclosure',BUTTON))assert.equal(v.top,at.top,'button moved');else assert(at.top>900,'button moved on screen');assert.deepEqual(await s.page.evaluate(()=>window.mixed),[]);assert(await s.page.evaluate(q=>document.activeElement===document.querySelector(q),BUTTON));assert(await s.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const fit=await s.page.evaluate(()=>{const b=document.querySelector('.map-campaign').getBoundingClientRect(),c=document.querySelector('.map-campaign figcaption').getBoundingClientRect(),i=document.querySelector('.map-campaign figure img').getBoundingClientRect();return [c.bottom<=b.bottom+1,i.bottom<=c.top+1,i.height>=100]});assert.deepEqual(fit,[true,true,true]);await shot(s.page,'late-'+delay+'-'+width)}
  await s.page.locator('.map-campaign:not(.is-loading)').waitFor();whole(await state(s),true);
  s.answers[1]=null;s.delay=0;await s.back();await s.page.locator('.map-campaign').waitFor({state:'detached'});whole(await state(s),false);await s.close();
  if(MAIN){s=await open(width,file,{answers:{1:answer()},delay,wait:false,main:MAIN});await ready(s);await s.page.waitForFunction(()=>document.querySelector('.map-campaign figure img')?.naturalWidth>0);whole(await state(s),true,'main '+delay);await s.close()}
 }
 let s=await open(width,file,{answers:{1:'hang'},wait:false});await ready(s);await watch(s);const plain=await s.page.locator('#shopping-app').innerHTML();await s.page.waitForTimeout(5000);whole(await state(s),false);assert(!(await s.page.locator('#shopping-app').innerHTML()).includes('campaign'));assert(!plain.includes('campaign'));await s.close();
 pass(width+'px product page: answers after 0.5, 2.5 and 3.8 s all end with picture, label, ShopMy link and disclosure together'+(MAIN?', as on main':'')+'; none keeps the ordinary page');

 // Pressed when the answer arrives: nothing changes until well after the finger is lifted.
 s=await open(width,file,{answers:{1:answer()},delay:2200,wait:false});await ready(s);await s.page.waitForFunction(()=>document.querySelector('.map-product>img').naturalWidth>0);
 await s.page.locator(BUTTON).scrollIntoViewIfNeeded();const box=await s.page.locator(BUTTON).boundingBox();await s.page.evaluate(q=>document.querySelector(q).addEventListener('click',e=>{e.preventDefault();window.went=e.currentTarget.href}),BUTTON);
 await s.page.mouse.move(box.x+20,box.y+15);await s.page.mouse.down();await s.page.waitForTimeout(3500);assert(s.art>0,'the answer has arrived');whole(await state(s),false,'changed during a press');assert.deepEqual(await s.page.locator(BUTTON).boundingBox(),box);
 await s.page.mouse.up();assert.equal(await s.page.evaluate(()=>window.went),product(1).url,'the press goes where it started');await change(s);whole(await state(s),true);assert.deepEqual(await s.page.locator(BUTTON).boundingBox(),box,'button moved on screen');await s.close();
 pass(width+'px product page: the button neither moves nor changes its target during a press');

 // Broken picture: ordinary page, link and disclosure go too (as on main). Hanging picture: link and disclosure stay (as on main).
 for(const main of [null,...(MAIN?[MAIN]:[])])for(const delay of [0,2500]){
  s=await open(width,file,{answers:{1:answer()},files:'gone',delay,wait:false,main});await ready(s);for(let i=0;i<100&&!s.art;i++)await s.page.waitForTimeout(50);await s.page.waitForTimeout(900);whole(await state(s),false,'broken '+delay);await s.close();
  s=await open(width,file,{answers:{1:answer()},files:'hold',delay,wait:false,main});await ready(s);await change(s);let v=await state(s);assert(v.note&&!v.art);if(!main){assert.equal(v.label,'');assert(await s.page.locator('.map-product img').first().isVisible());for(const go of s.held)await go();await s.page.waitForFunction(()=>document.querySelector('.map-campaign:not(.is-loading) figcaption'));whole(await state(s),true,'picture follows')}await s.close();
 }
 s=await open(width,file,{answers:{1:answer()},files:'hold',delay:2500,wait:false});await ready(s);await change(s);s.files='gone';for(const go of s.held)await go();await s.page.waitForFunction(()=>!document.querySelector('#shop-disclosure'));whole(await state(s),false);await s.close();
 pass(width+'px product page: a broken picture gives the ordinary page; a hanging one keeps link and disclosure with the retailer picture');

 // A card that is searched away and comes back.
 s=await open(width,'shop.html',{answers:{1:answer()}});const bring=async()=>{await s.page.getByRole('searchbox').fill('x'+Math.random());await s.page.waitForTimeout(400);await s.page.waitForFunction(()=>!document.querySelector('.map-grid[aria-busy]'));await s.page.locator(view['shop.html'][0]).first().scrollIntoViewIfNeeded();await quiet(s)},ones=()=>s.asked.filter(n=>n===1).length;
 await s.page.locator(view['shop.html'][0]).first().scrollIntoViewIfNeeded();await s.page.locator('.campaign-image').waitFor();s.answers[1]=null;await bring();assert.equal(ones(),1,'a fresh answer is reused');assert.equal(await s.page.locator('.campaign-image').count(),1);
 await s.page.evaluate(()=>{const now=Date.now;Date.now=()=>now()+61000});await bring();assert.equal(ones(),2);assert.equal(await s.page.locator('.campaign-image').count(),0,'an ended campaign came back');await s.close();
 pass(width+'px shop: a card that comes back after more than a minute is asked about again');
}
// The button near the bottom edge: no ShopMy link until the disclosure under it is fully on the screen.
async function edge(width,height){
 const tag=width+'x'+height+' ',bottom=(s,gap)=>s.page.evaluate(([q,g])=>scrollBy(0,document.querySelector(q).getBoundingClientRect().bottom-innerHeight+g),[BUTTON,gap]);
 const begin=async(o={},css='')=>{const s=await open(width,'product.html?id='+pid(1),{answers:{1:answer()},delay:2300,wait:false,...o});await s.page.setViewportSize({width,height});await s.page.locator(BUTTON).waitFor();if(css)await s.page.addStyleTag({content:css});
  await s.page.waitForFunction(()=>document.querySelector('.map-product>img').naturalWidth>0);
  await s.page.evaluate(q=>{window.turns=[];window.changes=0;const root=document.querySelector('#shopping-app');new MutationObserver(()=>{changes++;const b=document.querySelector(q),n=document.querySelector('#shop-disclosure');if(!b?.href.includes('shopmy')||turns.length)return;const r=n?.getBoundingClientRect(),v=visualViewport;turns.push({ok:!!r&&(r.top>=v.offsetTop&&r.bottom<=v.offsetTop+v.height||b.getBoundingClientRect().top>=v.offsetTop+v.height&&r.bottom<=b.getBoundingClientRect().top),top:Math.round(b.getBoundingClientRect().top)})}).observe(document.querySelector('.map-product'),{subtree:true,childList:true,attributes:true})},BUTTON);return s};
 const waits=async(s,why)=>{for(let i=0;i<120&&!s.art;i++)await s.page.waitForTimeout(50);assert(s.art,'answer arrived');await s.page.waitForTimeout(700);const n=await s.page.evaluate(()=>changes);await s.page.waitForTimeout(700);whole(await state(s),false,tag+why);assert.equal(await s.page.evaluate(()=>changes),n,'tries again without a reason')};
 const turned=async(s,why)=>{await s.page.waitForFunction(()=>turns.length,null,{timeout:6000});assert.equal(await s.page.evaluate(()=>turns[0].ok),true,tag+why);whole(await state(s),true,tag+why)};
 let s=await begin();await bottom(s,11);await waits(s,'button at the edge');await shot(s.page,'edge-'+width);await bottom(s,60);await waits(s,'note only partly in view');await bottom(s,130);const at=await s.page.evaluate(q=>Math.round(document.querySelector(q).getBoundingClientRect().top),BUTTON);await turned(s,'after scrolling');assert.equal(await s.page.evaluate(()=>turns[0].top),at,'button moved');await s.close();
 s=await begin();await bottom(s,11);await waits(s,'before resizing');await s.page.setViewportSize({width,height:height+160});await turned(s,'after resizing');await s.close();
 // The button is still below the screen: the note goes above it.
 s=await begin();await bottom(s,-60);await turned(s,'below the screen');assert(await s.page.evaluate(q=>document.querySelector(q).previousElementSibling.id==='shop-disclosure',BUTTON));await s.close();
 // Text so large that button and note never fit together.
 s=await begin({},'.map-product .map-disclosure{font-size:64px!important}');for(const gap of [11,200,height-60]){await bottom(s,gap);await waits(s,'enlarged text '+gap)}
 await s.page.addStyleTag({content:'.map-product .map-disclosure{font-size:22px!important}'});await bottom(s,height-120);await turned(s,'text smaller again');await s.close();
 // Ended while waiting, and page rebuilt while waiting.
 s=await begin();await bottom(s,11);await waits(s,'waiting');s.answers[1]=null;await s.page.evaluate(()=>{const now=Date.now;Date.now=()=>now()+61000});await bottom(s,130);await s.page.waitForTimeout(3200);whole(await state(s),false,'ended while waiting');await s.close();
 pass(tag+'product page: a late ShopMy link waits until its disclosure is fully in view, after scrolling, resizing and with enlarged text');
}
async function zoomed(){
 const s=await open(390,'product.html?id='+pid(1),{answers:{1:answer()},delay:2300,wait:false});await s.page.locator(BUTTON).waitFor();await s.page.waitForFunction(()=>document.querySelector('.map-product>img').naturalWidth>0);await s.page.evaluate(()=>scrollTo(0,420));
 const cdp=await s.context.newCDPSession(s.page);await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});assert.equal(await s.page.evaluate(()=>visualViewport.scale),2);for(let i=0;i<120&&!s.art;i++)await s.page.waitForTimeout(50);await s.page.waitForTimeout(900);
 const place=await s.page.evaluate(q=>[document.querySelector(q).getBoundingClientRect().top,visualViewport.offsetTop+visualViewport.height],BUTTON);assert(place[0]<place[1]);whole(await state(s),false,'zoomed in, note cut off');
 await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});await s.page.waitForFunction(q=>document.querySelector(q).href.includes('shopmy'),BUTTON,{timeout:6000});whole(await state(s),true);await s.close();pass('zoomed in product page: the visible part of the screen counts; applied after zooming out');
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();
 const p=await browser.newPage();paint=async(w,h,a,b,t)=>Buffer.from((await p.evaluate(([w,h,a,b,t])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');if(a==='busy')for(let i=0;i<w;i+=25)for(let j=0;j<h;j+=25){x.fillStyle=['#000','#fff','#e33','#3a3','#33e'][(i*7+j*3)/25%5];x.fillRect(i,j,25,25)}else{x.fillStyle=a;x.fillRect(0,0,w,h)}x.fillStyle=b;x.fillRect(w*.2,h*.2,w*.6,h*.6);x.fillStyle='#fff';x.font=w/9+'px Arial';x.fillText(t,w*.24,h*.5);return c.toDataURL()},[w,h,a,b,t])).split(',')[1],'base64');
 retail=await paint(600,600,'#dde4ee','#456','RETAILER');art=await paint(800,1000,'#f3dbe5','#a32b4d','CAMPAIGN'); for(const width of (process.env.WIDTHS||"390,1440").split(",").map(Number)){for(const file of Object.keys(view)){await cards(width,file);await shapes(width,file)}await many(width);await detail(width);await late(width)}
 if(!process.env.WIDTHS){for(const size of [[390,664],[375,553],[360,640],[412,780],[430,740],[1440,320]])await edge(...size);await zoomed()}
 console.log(passed+' storefront campaign checks passed');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();server.close()});
