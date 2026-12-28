// A refused store, then the capture from Safari or the extension, on the live address and on a preview.
// All hosts are answered from this folder; nothing reaches the network.
const {launch}=require('./executive-browser-support.cjs'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const live='https://amanda-rose-website.vercel.app',preview='https://amanda-rose-website-abc123xyz-stacstoncarter-5554.vercel.app',fake='https://amanda-rose-website-abc123xyz-evil-1234.vercel.app',git='https://amanda-rose-website-git-x-stacstoncarter-5554.vercel.app';
const own='https://go.fixture.test/amanda?to=dress&n=Amanda%20Rose|1',item='https://www.anthropologie.com/shop/fixture-dress?color=060&size=M';
const product={'@type':'Product',name:'Fixture Sweater Dress',description:'Shop the Fixture Sweater Dress and more at Fixture Store today.',brand:{name:'Fixture Label'},image:'https://images.fixture.invalid/a.jpg',offers:{price:'198.00',priceCurrency:'USD'}};
const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const fragment=(d,k='import')=>'#rose-'+k+'='+encodeURIComponent(typeof d==='string'?d:JSON.stringify(d));
(async()=>{
 const browser=await launch();
 try{for(const width of [390,1440]){
  const phone=width===390,ctx=await browser.newContext({viewport:{width,height:900},...(phone?{userAgent:iphone,isMobile:true,hasTouch:true}:{})}),errors=[],strange=[];let saves=[],answer=null;
  // Mocks registered here come before the general ones of the browser support file.
  await ctx.route(u=>!/\.supabase\.invalid$|rose-supabase\.js$/.test(u.hostname+u.pathname),route=>{
   const u=new URL(route.request().url());
   if(u.href.split('#')[0]===item)return route.fulfill({contentType:'text/html',body:'<title>Fixture</title><h1>Fixture Sweater Dress</h1><script type="application/ld+json">'+JSON.stringify(product)+'</script>'});
   if(u.hostname==='images.fixture.invalid')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'});
   if(u.hostname==='fonts.googleapis.com')return route.fulfill({contentType:'text/css',body:''});
   if(![live,preview,fake,git].includes(u.origin)){strange.push(u.origin);return route.abort()}
   if(u.search&&u.pathname.endsWith('.html'))strange.push('query '+u.search);
   if(u.pathname==='/api/product-preview')return route.fulfill(answer||{status:422,json:{error:'The store did not allow its page to be read automatically.',code:'blocked'}});
   const file=path.join(root,u.pathname);return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({contentType:mime[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)}):route.fulfill({status:404,body:''});
  });
  await ctx.route('https://project.supabase.invalid/**',route=>{
   const q=route.request(),p=new URL(q.url()).pathname,ok=v=>route.fulfill({json:v,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'content-range','content-range':'0-0/0'}});
   if(q.method()==='OPTIONS')return ok(null);if(p==='/auth/v1/token')return ok({access_token:'t',refresh_token:'r',expires_in:3600,email:'qa@example.com'});
   if(p==='/auth/v1/user')return ok({id:'admin'});if(p.endsWith('/shop_admins'))return ok([{user_id:'admin'}]);
   if(q.method()!=='GET'&&!p.endsWith('/rose_find_offer_url')){saves.push(q.postDataJSON());return route.fulfill({status:500,json:{message:'Not saved in this test'},headers:{'access-control-allow-origin':'*'}})}
   return ok([]);
  });
  const tab=async()=>{const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.dialogs=[];p.on('dialog',d=>{p.dialogs.push(d.message());return p.answer===false?d.dismiss():d.accept()});return p};
  const signIn=async p=>{await p.locator('#auth').waitFor();await p.fill('#email','qa@example.com');await p.fill('#password','x');await p.click('#login button');await p.locator('#workspace').waitFor()};
  const fits=async p=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
  for(const site of [live,preview]){
   const test=site===preview,shop=await tab();await shop.goto(site+'/offer-editor.html');await signIn(shop);
   // Refused: one main action for this device, smaller other ways, the way to install, the link kept.
   await shop.fill('#import-url',own);await shop.click('#import-product');const help=shop.locator('#import-help');await help.waitFor();
   assert.equal(await help.locator('.button').count(),1);const open=help.getByRole('link',{name:'Open store page'});assert.equal(await open.getAttribute('href'),own);assert.match(await open.getAttribute('rel'),/noopener noreferrer/);
   const words=await help.innerText();assert.equal(await help.locator('li').count(),3);
   if(phone){assert.match(words,/^Capture it with Safari/);assert.match(words,/On the store page, tap Share/);assert.match(words,/open on the Amanda Rose phone page, probably in a new tab/);assert(words.includes(test?'“Amanda Rose TEST”':'“Add to Amanda Rose”'));assert.equal(await help.locator('a[href="mobile-capture.html#setup"]').count(),1);assert(words.indexOf('Other ways')<words.indexOf('computer extension'))}
   else{assert.match(words,/^Capture it with the browser extension/);assert.equal(await help.locator('p a').first().getAttribute('href'),'product-import.html');assert(words.indexOf('Other ways')<words.indexOf('iPhone shortcut'))}
   await help.scrollIntoViewIfNeeded();if(process.env.SHOTS)await shop.screenshot({path:process.env.SHOTS+'/guide-'+(test?'preview-':'live-')+width+'.png'});await fits(shop);

   // The script offered here, run on the store page as the shortcut does, returns to this address only.
   const setup=await tab();await setup.goto(site+'/mobile-capture.html#setup');await setup.waitForFunction(()=>!document.querySelector('#copy-script').disabled);await setup.locator('#setup details').first().locator('summary').click();
   const script=await setup.locator('#script-text').inputValue();assert.equal(await setup.locator('#test-note').isVisible(),test);assert.equal(await setup.locator('#url-prefix').inputValue(),site+'/mobile-capture.html#rose-url=');
   if(!test)assert.equal(script,fs.readFileSync(path.join(root,'downloads/amanda-rose-safari-capture.js'),'utf8'));
   const store=await tab();await store.goto(item);const back=await store.evaluate(s=>new Promise(r=>new Function('completion',s)(r)),script);
   assert.equal(new URL(back).origin,site);assert.equal(new URL(back).search,'');await store.close();await setup.close();

   // It comes back in another tab. The live case is also what an already installed shortcut sends.
   const page=await tab(),field=n=>page.locator('#capture-form [name='+n+']'),v=n=>field(n).inputValue();await page.goto(back);await page.locator('#workspace').waitFor();
   assert.equal(page.url(),site+'/mobile-capture.html');assert.deepEqual([await v('name'),await v('brand'),await v('url'),await v('price'),await v('currency')],[product.name,'Fixture Label',item,'','']);
   assert.match(await page.locator('#description-check').innerText(),/looks like shop text/);assert.equal(await page.locator('#price-offer-text').textContent(),'The store page lists USD 198.00. Check it on the store page, then:');
   const choice=page.locator('#link-choice');assert.match(await choice.innerText(),/Your search at \d.* started with this link: https:.*only if this is the same product/);await choice.getByRole('button',{name:'Use my link'}).click();assert.equal(await v('url'),own);await choice.getByRole('button',{name:'Use the store address'}).click();assert.equal(await v('url'),item);await choice.getByRole('button').click();
   if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/capture-'+(test?'preview-':'live-')+width+'.png',fullPage:true});await fits(page);
   const price=page.getByRole('button',{name:'Use USD 198.00',exact:true});await price.click();assert.equal(await v('price'),'198.00');assert.equal(saves.length,0);
   // Own entries survive a failed save, a second share that is declined, and foreign messages.
   await field('name').fill('My title');await field('category').selectOption('fashion');await page.click('#save');await page.locator('#status',{hasText:'Not saved in this test'}).waitFor();
   assert.equal(saves.length,1);assert.equal(saves[0].p_capture.url,own);assert.equal(saves[0].p_capture.price,'198.00');saves=[];
   page.answer=false;await page.evaluate(h=>{location.hash=h},fragment({version:1,url:item,name:'Second'}));await page.locator('#status',{hasText:'was not opened'}).waitFor();
   await page.evaluate(d=>{const f=document.createElement('iframe');document.body.append(f);f.contentWindow.eval('parent.postMessage('+JSON.stringify(d)+',"*")');window.postMessage(d,'*')},{version:1,url:item,name:'Message',price:'1',currency:'USD'});await page.waitForTimeout(100);
   assert.equal(await v('name'),'My title');assert.equal(await v('url'),own);assert.equal(await v('price'),'198.00');assert.equal(saves.length,0);

   // Hostile payloads: refused or shown as plain text, never run, never saved.
   for(const [hash,shown] of [[fragment('{'),0],[fragment({version:1,url:'javascript:alert(1)'}),0],[fragment({version:2,url:item}),0],[fragment({version:1,url:item,description:'x'.repeat(30000)}),0],['#rose-import=%E0%A4%A',0],[fragment({version:1,url:item,name:'<img src=x onerror=alert(1)>',price:{a:1},currency:['USD'],image:'javascript:alert(1)',warnings:[{},'<b>w</b>']}),1]]){
    const p=await tab();await p.goto(site+'/mobile-capture.html'+hash);
    if(shown){await p.locator('#workspace').waitFor();assert.equal(await p.locator('#capture-form [name=name]').inputValue(),'<img src=x onerror=alert(1)>');assert.equal(await p.locator('#capture-form [name=image]').inputValue(),'');assert(await p.locator('#price-offer button').isHidden());assert.equal(await p.locator('#status b').count(),0)}
    else{await p.locator('#status',{hasText:'Capture rejected'}).waitFor();assert(await p.locator('#workspace').isHidden())}
    assert.equal(new URL(p.url()).hash,'');assert.deepEqual(p.dialogs,[]);await p.close();
   }
   // The phone page itself, refused: the same help, and a retry that works loses nothing.
   const again=await tab();await again.goto(site+'/mobile-capture.html'+fragment(own,'url'));await again.locator('#capture-help .button').waitFor();assert.match(await again.locator('#capture-help').innerText(),phone?/^Capture it with Safari/:/^Capture it with the browser extension/);
   await again.locator('#capture-help a[href="mobile-capture.html#setup"]').click();await again.locator('#setup').waitFor();assert.equal(await again.locator('#capture-form [name=url]').inputValue(),own);await again.close();

   // The extension, installed or test, hands over to Shop Manager in the same form as before.
   const capture={version:1,name:product.name,brand:'Fixture Label',url:item,price:'198.00',currency:'USD',description:'Ribbed cotton.',captured_at:'2026-12-19T14:00:00Z',warnings:[]},editor=await tab(),e=n=>editor.locator('#offer-form [name='+n+']');
   await shop.click('#import-product');await shop.locator('#import-help .button').waitFor();
   await editor.goto(site+'/offer-editor.html'+fragment(capture));await editor.locator('#workspace').waitFor();const use=editor.getByRole('button',{name:'Use captured product'});
   await e('name').fill('Mine');editor.answer=false;await use.click();assert.equal(await e('name').inputValue(),'Mine');editor.answer=true;await use.click();await editor.getByText(/The captured price waits next to the Price field/).waitFor();
   assert.deepEqual([await e('name').inputValue(),await e('url').inputValue(),await e('price').inputValue(),await e('status').inputValue()],[product.name,item,'','draft']);
   await editor.getByRole('button',{name:'Use my link'}).click();assert.equal(await e('url').inputValue(),own);
   // An address entered by hand is replaced only after asking, and is not called the store address.
   await e('url').fill('https://www.hand.test/x');assert.match(await editor.locator('#link-choice-text').textContent(),/^The form has the address you entered/);editor.answer=false;editor.dialogs=[];await editor.getByRole('button',{name:'Use my link'}).click();assert.equal(editor.dialogs.length,1);assert.equal(await e('url').inputValue(),'https://www.hand.test/x');
   editor.answer=true;await editor.getByRole('button',{name:'Use my link'}).click();assert.equal(await e('url').inputValue(),own);await e('url').fill(own);await editor.goto('about:blank');await editor.goto(site+'/offer-editor.html'+fragment(capture));await editor.locator('#workspace').waitFor();await use.click();await editor.getByText(/The captured price waits next to the Price field/).waitFor();
   assert(await editor.locator('#link-choice').isHidden(),'a link is offered for its first capture only');await editor.getByRole('button',{name:'Use USD 198.00',exact:true}).click();assert.equal(await e('price').inputValue(),'198.00');assert.equal(saves.length,0);await fits(editor);
   const install=await tab();await install.goto(site+'/product-import.html');assert.equal(await install.locator('#test-extension').isVisible(),test);assert.equal(await install.locator('a[href*=preview]').count(),0);await install.close();
   // A store that answers needs no help box, and the started link is forgotten.
   answer={json:{...product,brand:'Fixture Label',brand_logo:'',listed_price:null,price_note:'x',url:item,product_url:item,missing:[],warnings:[],message:'All main details were found.'}};
   await shop.fill('#import-url',item);await shop.click('#import-product');await shop.locator('#import-status',{hasText:'All main details'}).waitFor();assert(await help.isHidden());assert.equal(await shop.evaluate(()=>localStorage.getItem('rose_capture_start_v1')),null);answer=null;
   for(const p of [shop,page,editor])await p.close();
  }
  // Which captures may be offered the link of a search: on the phone page and in Shop Manager.
  const dress='https://www.shop-a.test/p/dress-a?aff=amanda',lamp='https://www.shop-b.test/p/lamp-b',shoes='https://www.shop-a.test/p/shoes-z',same='https://shop-a.test/p/dress-a?color=1',t=await tab();
  const search=async()=>{await t.goto('about:blank');await t.goto(live+'/offer-editor.html');await t.locator('#workspace').waitFor();await t.fill('#import-url',dress);await t.click('#import-product');await t.locator('#import-help .button').waitFor()};
  const get=async(name,url,price)=>{const c=fragment({version:1,name:'Captured',url,...(price?{price,currency:'USD'}:{})});await t.goto('about:blank');await t.goto(live+name+c);await t.locator('#workspace').waitFor();if(name==='/offer-editor.html'){await t.getByRole('button',{name:'Use captured product'}).click();await t.getByText(/Captured details filled in/).waitFor()}};
  for(const name of ['/mobile-capture.html','/offer-editor.html']){
   const box=t.locator('#link-choice'),url=t.locator((name[1]==='m'?'#capture-form':'#offer-form')+' [name=url]');
   for(const [captured,offered] of [[same,true],[shoes,false],[lamp,true]]){
    await search();await get(name,captured);assert.equal(await box.isVisible(),offered,name+' '+captured);assert.equal(await url.inputValue(),captured);
    if(captured===lamp)assert.match(await box.innerText(),/Your search at \d.*only if this is the same product/);
    if(name[1]==='m'){await t.reload();await t.locator('#workspace').waitFor();assert.equal(await box.isVisible(),offered,'kept with its own capture')}
    await get(name,lamp);assert(await box.isHidden(),'never for a second product');
   }
   // Discard and Clear form forget it.
   await search();if(name[1]==='m'){await t.goto('about:blank');await t.goto(live+name);await t.locator('#discard').evaluate(b=>b.click())}else await t.click('#cancel');
   await get(name,lamp);assert(await box.isHidden(),'forgotten');
  }
  // A price accepted for one product is not mentioned for the next.
  await get('/mobile-capture.html',lamp,'50');await t.getByRole('button',{name:'Use USD 50',exact:true}).click();await t.evaluate(h=>{location.hash=h},fragment({version:1,name:'Next',url:shoes,price:'60',currency:'USD'}));await t.locator('#price-offer-text',{hasText:'USD 60'}).waitFor();
  assert.equal(await t.locator('#capture-form [name=price]').inputValue(),'');assert.doesNotMatch(await t.locator('#price-offer-text').textContent(),/Your price/);await t.close();
  // Any other address says that the script opens the live site; the live site itself needs no note.
  const branch=await tab();await branch.goto(git+'/mobile-capture.html#setup');assert.match(await branch.locator('#test-note').innerText(),/opens the live site .*not this address/);await branch.close();
  if(phone){const c=await browser.newContext({userAgent:iphone.replace('Version/18.0','CriOS/140.0')}),p=await c.newPage();await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div id=x></div>'}));await p.goto(live+'/');for(const f of ['rose-capture-target.js','rose-capture-help.js'])await p.addScriptTag({content:fs.readFileSync(path.join(root,f),'utf8')});await p.evaluate(u=>RoseCaptureHelp.guide(document.querySelector('#x'),{})(u),lamp);assert.match(await p.locator('#x').innerText(),/works only in Safari: copy the page/);await c.close()}
  // On an address that only looks like ours, the script is the normal one for the live site.
  const lure=await tab();await lure.goto(fake+'/mobile-capture.html');await lure.waitForFunction(()=>!document.querySelector('#copy-script').disabled);assert((await lure.locator('#script-text').inputValue()).includes(live+'/')&&!(await lure.locator('#script-text').inputValue()).includes(fake));assert.match(await lure.locator('#test-note').innerText(),/opens the live site/);
  assert.deepEqual(errors,[]);assert.deepEqual(strange,[]);await ctx.close();console.log('PASS '+width+'px: refused, captured, returned to live and preview, hostile payloads, no save without a press');
 }}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
