const {launch}=require('./executive-browser-support.cjs'), http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const queue=require('../extension/product-importer/queue.js');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const capture=id=>({version:1,name:'QA '+id,brand:'Fixture',url:'https://vendor.example/products/'+id+'?variant=blue&affiliate=amanda',price:'19.99',currency:'USD',captured_at:'2026-12-19T14:00:00Z',warnings:['Check brand logo.']});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/offer-editor.html';
 const browser=await launch();
 try{
  for(const width of [320,412,1440]){
   const ctx=await browser.newContext({viewport:{width,height:900}}),page=await ctx.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   const existing={id:'existing',name:'Original existing',url:capture('duplicate').url,category:'fashion',status:'published',featured:false,catalog:{brand:'Original'}};
   const rows=[existing];let failure=true,inserts=0;
   await page.route('https://project.supabase.invalid/**',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname,method=req.method(),body=req.postDataJSON?.()||{};
    const ok=(json,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'content-range','content-range':'0-'+(rows.length-1)+'/'+rows.length},body:JSON.stringify(json)});
    if(method==='OPTIONS')return ok(null);
    if(p==='/auth/v1/user')return ok({id:'fixture-admin'});
    if(p==='/auth/v1/token')return ok({access_token:'test-token',refresh_token:'test-refresh',expires_in:3600,email:'qa@example.com'});
    if(p==='/auth/v1/logout')return ok({});
    if(p.endsWith('/shop_admins'))return ok([{user_id:'fixture-admin'}]);
    if(p.endsWith('/rose_offer_catalog'))return ok(rows);
    if(p.endsWith('/rose_find_offer_url'))return ok(rows.filter(x=>queue.identity(x.url)===queue.identity(body.p_url)));
    if(p.endsWith('/shopping_offers')){
     if(method==='POST'){if(body.name==='QA retry'&&failure){failure=false;return ok({message:'Test transient error'},503)}inserts++;const row={...body,id:'draft-'+inserts};rows.push(row);return ok([row],201)}
     if(u.searchParams.get('id'))return ok(rows.filter(x=>'eq.'+x.id===u.searchParams.get('id')));
     if(u.searchParams.get('category')==='eq.codes')return ok([]);
     return ok(rows);
    }
    return ok({message:'Unexpected mocked request '+p},404);
   });
   await page.goto(url+queue.encode([capture('new'),capture('duplicate'),capture('retry')]));
   const panel=page.locator('#capture-batch'),btn=panel.getByRole('button',{name:'Save selected as drafts'});
   await panel.waitFor();assert.equal(await page.locator('#workspace').isVisible(),false);assert.equal(new URL(page.url()).hash,'');
   await panel.locator('select').first().selectOption('fashion');await btn.click();await panel.getByText('Sign in to Shop Manager before saving drafts.').waitFor();assert.equal(inserts,0);
   await page.reload();await panel.getByRole('heading',{name:'Resume capture batch'}).waitFor();
   assert.equal(await page.locator('#batch-category-0').inputValue(),'fashion');
   await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('test-only');await page.locator('#login button').click();
   await page.locator('#workspace').waitFor({state:'visible'});await page.locator('#offer-form input[name=name]').fill('Unsaved existing form');
   await btn.click();await panel.getByText('1 verified draft(s) · 1 existing product(s) · 1 failed.',{exact:false}).waitFor();
   assert.equal(rows.length,2);assert.equal(rows[0].name,'Original existing');assert.equal(rows[1].status,'draft');assert.equal(rows[1].featured,false);assert.equal(rows[1].url,capture('new').url);assert.equal(rows[1].catalog.imported_price,null);
   assert.equal(await page.locator('#offer-form input[name=name]').inputValue(),'Unsaved existing form');
   await page.reload();await panel.getByText('Draft saved and verified.').waitFor();await page.locator('#workspace').waitFor({state:'visible'});
   // A price is saved only after its own button; the choice survives a reload.
   await panel.getByRole('button',{name:'Use USD 19.99',exact:true}).click();assert.equal(inserts,1);await page.reload();await panel.getByText('USD 19.99 will be saved with this product.').waitFor();await page.locator('#workspace').waitFor({state:'visible'});await btn.click();
   await panel.getByText('1 verified draft(s) · 0 existing product(s) · 0 failed.',{exact:false}).waitFor();assert.equal(rows.length,3);assert.equal(inserts,2);assert.equal(rows[2].catalog.imported_price,'19.99');
   assert.ok(rows.slice(1).every(x=>x.status==='draft'&&x.featured===false));
   const overflow=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));assert.equal(overflow.scroll,overflow.client);assert.deepEqual(errors,[]);
   await panel.getByRole('button',{name:'Close batch'}).click();await page.reload();assert.equal(await panel.count(),0);
   console.log('PASS '+width+'px: authenticated batch, pending restore, duplicate skip, partial retry, verified drafts, no form overwrite or horizontal overflow.');
   await ctx.close();
  }
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
