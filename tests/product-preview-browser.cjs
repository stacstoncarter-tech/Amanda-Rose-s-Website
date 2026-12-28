// Importing from a store nobody prepared for, in Shop Manager and in the phone page: found, partly found, refused.
const {launch}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const link='https://www.anthropologie.com/shop/fixture-dress?color=011&u1=Amanda%20Rose&ranMID=1',clean='https://www.anthropologie.com/shop/fixture-dress';
const full={name:'Fixture <b>Dress</b>',description:'Soft',brand:'Fixture Label',image:'https://images.fixture.invalid/a.jpg',brand_logo:'',price:'168.00',currency:'USD',url:link,product_url:clean,missing:[],warnings:[],message:'All main details were found.'};
const partial={...full,name:'Only a title',description:'',image:'',price:'',currency:'',brand:'',missing:['brand','price','image','description'],message:'Not found on the page: brand, price, image, description. Add what you need by hand, or capture the product from your browser.'};
const refusal={error:'The store did not allow its page to be read automatically. Capture it from your browser, or fill in the details by hand.',code:'blocked'};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,browser=await launch();
 try{for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390}),errors=[],rows=[],saved=[];let reply=[200,full],asked=[],valid='token-1',renewals=0;
  await ctx.route('https://images.fixture.invalid/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'}));
  await ctx.route('**/api/product-preview',r=>{const auth=r.request().headers().authorization;asked.push([auth,r.request().postDataJSON().url]);return auth==='Bearer '+valid?r.fulfill({status:reply[0],json:reply[1]}):r.fulfill({status:401,json:{error:'Your sign-in has expired. Please sign in again.',code:'sign_in'}})});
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
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  const field=n=>page.locator('#offer-form [name='+n+']'),value=n=>field(n).inputValue(),note=page.locator('#import-status'),help=page.locator('#import-help');
  const find=async(url,text)=>{await page.fill('#import-url',url);await page.click('#import-product');await note.filter({hasText:text}).waitFor()};
  const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  await page.goto(base+'/offer-editor.html');await page.fill('#email','qa@example.com');await page.fill('#password','x');await page.click('#login button');await page.locator('#workspace').waitFor();
  // Everything found.
  await field('status').selectOption('published');await find(link,'All main details were found.');
  assert.deepEqual(asked,[['Bearer token-1',link]]);
  for(const k of ['name','description','brand','image','price','currency'])assert.equal(await value(k),full[k]);
  assert.equal(await value('url'),link);assert.equal(await value('status'),'draft');
  assert.equal(await page.locator('#preview-title').innerText(),full.name);assert.equal(await page.locator('#preview-title b').count(),0);
  assert.match(await page.locator('#preview-address').innerText(),new RegExp(clean.replace(/[.?]/g,'\\$&')+' \\(for reference'));assert(!await help.isVisible());await fits();
  await page.click('#save');await page.locator('#save-toast').waitFor();
  assert.equal(saved[0].url,link);assert.equal(saved[0].status,'draft');assert.equal(saved[0].catalog.imported_price,'168.00');assert(saved[0].catalog.import_price_checked_at);
  // Partly found: says what is missing; nothing of the earlier product remains; typed text survives a retry.
  reply=[200,partial];await find(link,'Not found on the page: brand, price, image, description.');
  assert.equal(await value('name'),'Only a title');for(const k of ['price','currency','image','brand'])assert.equal(await value(k),'');assert(await help.isVisible());
  await field('description').fill('typed by hand');await page.click('#import-product');await page.waitForFunction(()=>!document.querySelector('#import-product').disabled);assert.equal(await value('description'),'typed by hand');
  // Refused: the form is left alone, the next steps are offered, and one click starts by hand with the link kept.
  const other='https://shop.fixture-two.com/item/7?aff=amanda';reply=[422,refusal];await find(other,refusal.error);
  assert.equal(await value('name'),'Only a title');assert.equal(await value('url'),link);
  assert.equal(await page.locator('#import-open').getAttribute('href'),other);assert.match(await page.locator('#import-open').getAttribute('rel'),/noopener/);
  for(const h of ['product-import.html','mobile-capture.html'])assert(await help.locator('a[href="'+h+'"]').isVisible());await fits();
  await page.locator('#import-help').scrollIntoViewIfNeeded();if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/shop-'+width+'.png'});
  await page.click('#import-manual');assert.equal(await value('url'),other);assert.equal(await value('name'),'');assert.equal(await value('description'),'');assert.equal(await page.evaluate(()=>document.activeElement.name),'name');
  await field('name').fill('By hand');await page.click('#save');await page.waitForFunction(()=>document.querySelector('#offer-form [name=name]').value==='');assert.equal(saved[1].url,other);assert.equal(saved[1].status,'draft');assert(!await help.isVisible());
  // Not a secure link: no link is offered to open.
  reply=[400,{error:'Paste the full https:// link of a product page on a public store website.'}];await find('javascript:alert(1)','Paste the full https');assert(!await help.isVisible());
  // An expired token is renewed once and the import goes on.
  reply=[200,full];asked=[];valid='elsewhere';await find(link,'All main details were found.');assert.equal(renewals,1);assert.deepEqual(asked.map(a=>a[0]),['Bearer token-1','Bearer token-2']);

  // Phone page, link only.
  const phone=await ctx.newPage(),status=phone.locator('#status');phone.on('pageerror',e=>errors.push(e.message));
  const share=async(url,text)=>{await phone.goto('about:blank');await phone.goto(base+'/mobile-capture.html#rose-url='+encodeURIComponent(url));await status.filter({hasText:text}).waitFor()},v=n=>phone.locator('#capture-form [name='+n+']').inputValue();
  asked=[];await share(link,'All main details were found.');assert.deepEqual(asked,[['Bearer token-2',link]]);assert.equal(await v('name'),full.name);assert.equal(await v('price'),'168.00');assert.equal(await v('url'),link);
  reply=[422,refusal];await share(other,'did not allow its page to be read automatically');assert.match(await status.innerText(),/link is kept.*Share Sheet/);assert.equal(await v('url'),other);assert.equal(await v('name'),'');
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),width);if(process.env.SHOTS)await phone.screenshot({path:process.env.SHOTS+'/phone-'+width+'.png'});
  assert.equal(saved.length,2);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS '+width+'px: found, partly found, refused, by hand, renewed sign-in, phone link');
 }}finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
