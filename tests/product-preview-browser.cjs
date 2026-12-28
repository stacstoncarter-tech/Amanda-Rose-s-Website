// Importing from a store nobody prepared for, in Shop Manager and in the phone page: found, partly found, refused.
const {launch}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const link='https://www.anthropologie.com/shop/fixture-dress?color=011&u1=Amanda%20Rose&ranMID=1',clean='https://www.anthropologie.com/shop/fixture-dress';
const full={name:'Fixture <b>Dress</b>',description:'Soft',brand:'Fixture Label',image:'https://images.fixture.invalid/a.jpg',brand_logo:'',listed_price:{price:'168.00',currency:'USD'},price_note:'',url:link,product_url:clean,missing:[],warnings:[],message:'All main details were found.'};
const partial={...full,name:'Only a title',description:'',image:'',listed_price:null,price_note:'the page states more than one price',brand:'',missing:['brand','image','description'],message:'Not found on the page: brand, image, description. Add what you need by hand, or capture the product from your browser.'};
const refusal={error:'The store did not allow its page to be read automatically. Capture it from your browser, or fill in the details by hand.',code:'blocked'};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,browser=await launch();
 try{for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390}),errors=[],rows=[],saved=[];let hold=null;let reply=[200,full],asked=[],valid='token-1',renewals=0;
  await ctx.route('https://images.fixture.invalid/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'}));
  await ctx.route('**/api/product-preview',async r=>{const auth=r.request().headers().authorization;asked.push([auth,r.request().postDataJSON().url]);if(hold)await hold;return auth==='Bearer '+valid?r.fulfill(reply[1]===null?{status:reply[0],contentType:'text/html',body:'<h1>Bad gateway</h1>'}:{status:reply[0],json:reply[1]}):r.fulfill({status:401,json:{error:'Your sign-in has expired. Please sign in again.',code:'sign_in'}})});
  await ctx.route('https://project.supabase.invalid/**',route=>{
   const req=route.request(),u=new URL(req.url()),p=u.pathname,ok=(v,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'content-range','content-range':'0-0/'+rows.length},body:JSON.stringify(v)});
   if(req.method()==='OPTIONS')return ok(null);
   if(p==='/auth/v1/token'){if(u.searchParams.get('grant_type')==='refresh_token'){renewals++;valid='token-2'}return ok({access_token:valid,refresh_token:'r',expires_in:3600,email:'qa@example.com'})}
   if(req.headers().authorization!=='Bearer '+valid)return ok({message:'JWT expired'},p==='/auth/v1/user'?403:401);
   if(p==='/auth/v1/user')return ok({id:'admin'});if(p.endsWith('/shop_admins'))return ok([{user_id:'admin'}]);
   if(p.endsWith('/rose_find_offer_url'))return ok([]);if(p.endsWith('/rose_offer_catalog'))return ok(rows);
   if(p.endsWith('/shopping_offers')){if(req.method()==='POST'){const row={...req.postDataJSON(),id:'n'+saved.length};saved.push(row);return ok([row],201)}return ok(u.searchParams.get('id')?saved.filter(x=>'eq.'+x.id===u.searchParams.get('id')):[])}
   return ok({message:'Unexpected '+p},404);
  });
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));let answer=true,questions=0;page.on('dialog',d=>{questions++;return answer?d.accept():d.dismiss()});
  const field=n=>page.locator('#offer-form [name='+n+']'),value=n=>field(n).inputValue(),note=page.locator('#import-status'),help=page.locator('#import-help');
  const find=async(url,text)=>{await page.fill('#import-url',url);await page.click('#import-product');await note.filter({hasText:text}).waitFor()};
  const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  await page.goto(base+'/offer-editor.html');await page.fill('#email','qa@example.com');await page.fill('#password','x');await page.click('#login button');await page.locator('#workspace').waitFor();
  // Everything found.
  await field('status').selectOption('published');await find(link,'All main details were found.');
  assert.deepEqual(asked,[['Bearer token-1',link]]);
  for(const k of ['name','description','brand','image'])assert.equal(await value(k),full[k]);
  // The price is only suggested. The button works by keyboard and says what it does.
  const offer=page.locator('#price-offer p'),use=page.locator('#price-offer button'),says=async t=>assert.equal(await offer.textContent(),t),priceIs=async(p,c)=>{assert.equal(await value('price'),p);assert.equal(await value('currency'),c)};
  await priceIs('','');await says('The store page lists USD 168.00. Check it on the store page, then:');assert.equal(await offer.getAttribute('role'),'status');
  await page.getByRole('button',{name:'Use USD 168.00',exact:true}).waitFor();assert.equal(await use.getAttribute('aria-describedby'),await offer.getAttribute('id'));
  if(process.env.SHOTS){await use.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.SHOTS+'/price-'+width+'.png'})}
  await field('currency').focus();await page.keyboard.press('Tab');
  const go=page.getByRole('link',{name:'Open store page',exact:true});assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Open store page');assert.deepEqual([await go.getAttribute('href'),await go.getAttribute('target'),await go.getAttribute('rel')],[link,'_blank','noopener noreferrer']);assert.match(await note.textContent(),/a price\. It waits next to the Price field below for your check\./);
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Use USD 168.00');
  // Enter twice accepts the price and saves nothing.
  await page.keyboard.press('Enter');await page.keyboard.press('Enter');await page.waitForTimeout(150);assert.equal(saved.length,0);assert.equal(await value('name'),full.name);
  await priceIs('168.00','USD');assert(!await use.isVisible());assert.equal(await page.evaluate(()=>document.activeElement.id),'price-offer-text');await says('The store page lists USD 168.00. This price is now in the form.');
  assert.equal(await value('url'),link);assert.equal(await value('status'),'draft');
  assert.equal(await page.locator('#preview-title').innerText(),full.name);assert.equal(await page.locator('#preview-title b').count(),0);
  assert.match(await page.locator('#preview-address').innerText(),new RegExp(clean.replace(/[.?]/g,'\\$&')+' \\(for reference'));assert(!await help.isVisible());await fits();
  await page.click('#save');await page.locator('#save-toast').waitFor();
  assert.equal(saved[0].url,link);assert.equal(saved[0].status,'draft');assert.equal(saved[0].catalog.imported_price,'168.00');assert(saved[0].catalog.import_price_checked_at);
  // Partly found: says what is missing; nothing of the earlier product remains; typed text survives a retry.
  reply=[200,partial];await find(link,'Not found on the page: brand, image, description.');
  assert.equal(await value('name'),'Only a title');for(const k of ['price','currency','image','brand'])assert.equal(await value(k),'');await says('No price is suggested: the page states more than one price. Check it on the store page.');assert(!await use.isVisible());assert(await help.isVisible());
  await field('description').fill('typed by hand');await page.click('#import-product');await page.waitForFunction(()=>!document.querySelector('#import-product').disabled);assert.equal(await value('description'),'typed by hand');
  // Refused: the form is left alone, the next steps are offered, and one click starts by hand with the link kept.
  const other='https://shop.fixture-two.com/item/7?aff=amanda';reply=[422,refusal];await find(other,refusal.error);
  assert.equal(await value('name'),'Only a title');assert.equal(await value('url'),link);
  // This test browser is a computer: the extension is the main step, everything else is smaller.
  const main=help.getByRole('link',{name:'Open store page'});assert.equal(await main.getAttribute('href'),other);assert.match(await main.getAttribute('rel'),/noopener noreferrer/);assert.equal(await help.locator('.button').count(),1);assert.equal(await help.locator('li').count(),3);assert.match(await help.innerText(),/Capture it with the browser extension[\s\S]*Get the extension[\s\S]*Other ways: iPhone shortcut/);
  await fits();
  await page.locator('#import-help').scrollIntoViewIfNeeded();if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/shop-'+width+'.png'});
  await help.getByRole('button',{name:/^Fill in by hand/}).click();assert.equal(await value('url'),other);assert.equal(await value('name'),'');assert.equal(await value('description'),'');assert.equal(await page.evaluate(()=>document.activeElement.name),'name');
  await field('name').fill('By hand');await page.click('#save');await page.waitForFunction(()=>document.querySelector('#offer-form [name=name]').value==='');assert.equal(saved[1].url,other);assert.equal(saved[1].status,'draft');assert(!await help.isVisible());
  // Own entries are never lost: with an empty link, while the search runs, and against what the page says.
  const mine={name:'My title',description:'My words',price:'99.00',currency:'EUR'},put=async o=>{for(const [k,x] of Object.entries(o))await field(k).fill(x)},has=async o=>{for(const [k,x] of Object.entries(o))assert.equal(await value(k),x,k)},reset=()=>page.click('#cancel');
  questions=0;await reset();await put(mine);reply=[200,{...partial,name:''}];await find(link,'Not found on the page');await has({...mine,url:link});
  await reset();await put(mine);reply=[200,full];await find(link,'Your own entries were kept: title, description.');await has({...mine,url:link,brand:full.brand,image:full.image});
  await reset();let release;hold=new Promise(r=>release=r);reply=[200,partial];await page.fill('#import-url',link);await page.click('#import-product');await note.filter({hasText:'Looking for'}).waitFor();await put(mine);release();hold=null;await note.filter({hasText:'Your own entries were kept: title.'}).waitFor();await has({...mine,url:link});
  reply=[200,full];await find(link,'All main details');await says('The store page lists USD 168.00. Your price is EUR 99.00. Check it on the store page, then:');
  await reset();await put({price:'168.00',currency:'USD',name:full.name,brand:full.brand});await find(link,'All main details');await says('The store page lists USD 168.00. This price is now in the form.');
  // Own values that equal the imported ones are still own: a second search changes nothing.
  reply=[200,{...full,name:'Renamed',brand:'Other',listed_price:null,price_note:'it is over'}];await find(link,'All main details');await has({price:'168.00',currency:'USD',name:full.name,brand:full.brand,description:full.description});
  await reset();await put(mine);reply=[422,refusal];await find(link,refusal.error);await has(mine);await help.getByRole('button',{name:/^Fill in by hand/}).click();await has({...mine,url:link});assert.equal(questions,0);
  // Another product in the form: plain imported values go without a question, own entries only after one.
  await reset();reply=[200,full];await find(link,'All main details');reply=[200,{...partial,url:other,product_url:other}];await find(other,'Not found on the page');await has({name:partial.name,price:'',image:'',url:other});assert.equal(questions,0);await says('No price is suggested: the page states more than one price. Check it on the store page.');
  await put({description:'Mine for the other'});await field('code').fill('KEEP');answer=false;reply=[200,full];await find(link,'was left as it is');await has({name:partial.name,description:'Mine for the other',code:'KEEP',url:other});assert.equal(questions,1);
  answer=true;await page.click('#import-product');await note.filter({hasText:'All main details'}).waitFor();await has({name:full.name,description:full.description,code:'',url:link});assert.equal(questions,2);
  // The same product again with less on the page keeps what was found; an address changed by hand does not.
  // An accepted price stays when the store later states none, and never moves to another product unasked.
  await use.click();reply=[200,partial];await find(link,'Still in the form from the earlier search: description, image, brand');await has({brand:full.brand,image:full.image,price:'168.00',currency:'USD'});
  await field('url').fill(other);await says('');answer=false;await find(other,'was left as it is');await has({price:'168.00'});assert.equal(questions,3);answer=true;await find(other,'Not found on the page');await has({name:partial.name,brand:'',price:'',currency:'',image:'',url:other});assert.equal(questions,4);
  // Without an accepted price, an address changed by hand clears only what the import filled.
  await reset();reply=[200,full];await find(link,'All main details');await field('url').fill(other);assert(!await use.isVisible());reply=[200,partial];await find(other,'Not found on the page');await has({name:partial.name,brand:'',image:'',url:other});assert.equal(questions,4);
  // Saving without pressing the button saves no price.
  await reset();reply=[200,full];await find(link,'All main details');await page.click('#save');await page.waitForFunction(()=>document.querySelector('#offer-form [name=name]').value==='');assert.equal(saved.at(-1).catalog.imported_price,null);await says('');saved.pop();
  await reset();
  // Not a secure link: no link is offered to open.
  reply=[400,{error:'Paste the full https:// link of a product page on a public store website.'}];await find('javascript:alert(1)','Paste the full https');assert(!await help.isVisible());
  // An expired token is renewed once and the import goes on.
  reply=[200,full];asked=[];valid='elsewhere';await find(link,'All main details were found.');assert.equal(renewals,1);assert.deepEqual(asked.map(a=>a[0]),['Bearer token-1','Bearer token-2']);

  // A saved product keeps its price, and the page says so.
  rows.push({id:'s1',name:'Saved dress',url:link,category:'fashion',status:'draft',featured:false,catalog:{brand:'B',imported_price:'100.00',imported_currency:'USD'}});await page.click('#refresh');await page.locator('[data-offer-id=s1] button',{hasText:'Edit'}).click();
  const cheaper={...full,listed_price:{price:'80.00',currency:'USD'}};reply=[200,cheaper];await find(link,'Your own entries were kept: title');await says('The store page lists USD 80.00. Your price is USD 100.00. Check it on the store page, then:');await has({name:'Saved dress',price:'100.00',currency:'USD'});
  reply=[200,{...full,listed_price:{price:'100.00',currency:'USD'}}];await find(link,'All main');reply=[200,partial];await find(link,'Not found');await has({price:'100.00',currency:'USD'});
  reply=[200,cheaper];await find(link,'All main');await use.click();await has({price:'80.00',currency:'USD'});rows.length=0;
  // No answer at all, and a session that ends during a search.
  await reset();await page.clock.install();hold=new Promise(()=>{});await page.fill('#import-url',link);await page.click('#import-product');await note.filter({hasText:'Looking for'}).waitFor();await page.waitForTimeout(100);await page.clock.fastForward(21000);await note.filter({hasText:'took too long'}).waitFor();assert(await page.locator('#import-product').isEnabled());assert(await help.isVisible());
  await page.click('#import-product');await note.filter({hasText:'Looking for'}).waitFor();await page.evaluate(()=>{localStorage.removeItem('rose_admin_session_v1');window.dispatchEvent(new StorageEvent('storage',{key:'rose_admin_session_v1'}))});await page.locator('#auth').waitFor();assert.match(await note.textContent(),/search stopped/);hold=null;
  await page.reload();await page.fill('#email','qa@example.com');await page.fill('#password','x');await page.click('#login button');await page.locator('#workspace').waitFor();

  // Phone page, link only.
  const phone=await ctx.newPage(),status=phone.locator('#status');phone.on('pageerror',e=>errors.push(e.message));
  const share=async(url,text)=>{await phone.goto('about:blank');await phone.goto(base+'/mobile-capture.html#rose-url='+encodeURIComponent(url));await status.filter({hasText:text}).waitFor()},v=n=>phone.locator('#capture-form [name='+n+']').inputValue();
  asked=[];reply=[200,full];await share(link,'All main details were found.');assert.deepEqual(asked,[['Bearer token-2',link]]);assert.equal(await v('name'),full.name);assert.equal(await v('price'),'');assert.equal(await v('url'),link);
  const press=phone.getByRole('button',{name:'Use USD 168.00',exact:true});assert.equal(await phone.locator('#price-offer p').textContent(),'The store page lists USD 168.00. Check it on the store page, then:');if(process.env.SHOTS){await press.scrollIntoViewIfNeeded();await phone.screenshot({path:process.env.SHOTS+'/phone-price-'+width+'.png'})}await press.focus();await phone.keyboard.press('Enter');await phone.keyboard.press('Enter');assert.equal(await phone.evaluate(()=>document.activeElement.id),'price-offer-text');assert.equal(await v('price'),'168.00');assert.equal(await v('currency'),'USD');assert(!await press.isVisible());
  reply=[422,refusal];await share(other,'did not allow its page to be read automatically');assert.match(await status.innerText(),/Your link is kept\./);assert.equal(await v('url'),other);assert.equal(await v('name'),'');
  // Entries made while the search runs stay; empty fields are filled. A silent service ends with a message.
  // Price fields of the answer itself are ignored; a used item is named.
  reply=[200,{...full,price:'1.00',currency:'USD',listed_price:{price:'40.00',currency:'USD',condition:'used'}}];await share(link,'It waits next to the Price field');assert.equal(await v('price'),'');assert.equal(await v('currency'),'');assert.equal(await phone.locator('#price-offer p').textContent(),'The store page lists USD 40.00 (listed as used). Check it on the store page, then:');
  hold=new Promise(r=>release=r);reply=[200,full];await phone.goto('about:blank');await phone.goto(base+'/mobile-capture.html#rose-url='+encodeURIComponent(link));await status.filter({hasText:'Finding product'}).waitFor();await phone.locator('#capture-form [name=name]').fill('My title');release();hold=null;await status.filter({hasText:'Your own entries were kept: title.'}).waitFor();assert.equal(await v('name'),'My title');assert.equal(await v('price'),'');assert(await press.isVisible());assert.equal(await v('brand'),full.brand);
  // A second share asks before it replaces entries; a broken answer gets clear words.
  let yes=false,asks=0;phone.on('dialog',d=>{asks++;return yes?d.accept():d.dismiss()});const next=h=>phone.evaluate(x=>{location.hash=x},h);
  await next('rose-url='+encodeURIComponent(other));await status.filter({hasText:'was not opened. Your entries are still here.'}).waitFor();assert.equal(await v('name'),'My title');assert.equal(await v('url'),link);
  await next('rose-error');await status.filter({hasText:'Capture rejected'}).waitFor();assert.equal(await v('name'),'My title');assert.equal(asks,1);
  yes=true;reply=[502,null];await next('rose-url='+encodeURIComponent(other));await status.filter({hasText:'The preview service returned an error.'}).waitFor();assert.equal(await v('url'),other);assert.equal(await v('name'),'');assert.equal(asks,2);
  await phone.goto('about:blank');await phone.clock.install();hold=new Promise(()=>{});await phone.goto(base+'/mobile-capture.html#rose-url='+encodeURIComponent(link));await status.filter({hasText:'Finding product'}).waitFor();await phone.waitForTimeout(100);await phone.clock.fastForward(21000);await status.filter({hasText:'took too long'}).waitFor();assert.equal(await v('url'),link);hold=null;
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),width);if(process.env.SHOTS)await phone.screenshot({path:process.env.SHOTS+'/phone-'+width+'.png'});
  assert.equal(saved.length,2);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS '+width+'px: found, partly found, refused, by hand, renewed sign-in, phone link');
 }}finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
