// Drives the real Shop Manager form and records exactly what it saves when a draft is published.
// tests/db uses the recorded fixture, so this fails if the form and the database test drift apart.
// Refresh after an intended form change: node tests/editor-publish-payload.cjs --update
const {launch}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),file=path.join(root,'tests/fixtures/editor-publish.json');
const {draftPayload}=require(path.join(root,'rose-batch-import.js')),{normalize}=require(path.join(root,'rose-product-import.js'));
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'},at='2026-12-20T01:02:03.000Z',base={brand_logo:null,code:null,promo_genre:null,featured:false,expires:null,publish_at:null,unpublish_at:null,status:'draft'};
const drafts={
 // Column values as rose_exec_capture_mobile stores them; the SQL test checks that against the real function.
 mobile:{...base,name:'EDITOR mobile',category:'fashion',url:'https://shop.example.com/a?v=1',image:'',brand_logo:'',description:'',catalog:{capture_channel:'safari_share',imported_price:'10.00',imported_currency:'USD',import_price_checked_at:at,brand:'B'}},
 batch:{...base,...draftPayload({version:1,name:'EDITOR batch',url:'https://shop.example.com/b?aff=1',image:'https://example.com/b.png',brand:'B',price:'5',currency:'USD',description:'d',captured_at:at},'fashion',normalize)},
 legacy:{...base,name:'EDITOR legacy',category:'fashion',url:'https://shop.example.com/c',image:null,description:null,catalog:null},
 undated:{...base,name:'EDITOR undated',category:'beauty',url:'https://shop.example.com/d',image:'https://example.com/d.png',description:' two\r\nlines ',catalog:{imported_price:'7.50',imported_currency:'USD',collections:[]}}
};
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await launch();try{
 const page=await browser.newPage(),ids={},rows=Object.entries(drafts).map(([k,d],i)=>(ids[k]='00000000-0000-4000-8000-00000000e00'+i,{id:ids[k],created_at:at,updated_at:at,...d})),saves=[];
 await page.route('https://project.supabase.invalid/**',async route=>{const q=route.request(),u=new URL(q.url()),ok=j=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*','content-range':'0-9/'+rows.length},body:JSON.stringify(j)});
  if(q.method()==='OPTIONS')return ok(null);if(u.pathname.endsWith('/user'))return ok({id:'1'});if(u.pathname.endsWith('/token'))return ok({access_token:'t',refresh_token:'r',expires_in:3600,email:'qa@example.com'});if(u.pathname.endsWith('/shop_admins'))return ok([{user_id:'1'}]);if(u.pathname.includes('/rpc/'))return ok([]);
  const id=(u.searchParams.get('id')||'').replace('eq.','');
  if(q.method()==='POST'){const body=q.postDataJSON();saves.push(body);const row={...base,id:'00000000-0000-4000-8000-00000000e009',created_at:at,updated_at:at,...body};rows.push(row);return ok([row])}
  if(q.method()==='PATCH'){const body=q.postDataJSON(),row=rows.find(x=>x.id===id);saves.push(body);Object.assign(row,body);return ok([row])}
  if(id)return ok(rows.filter(x=>x.id===id));return ok(u.searchParams.get('category')==='eq.codes'?[]:rows)});
 await page.goto('http://127.0.0.1:'+server.address().port+'/offer-editor.html');await page.locator('input[type=email]').first().fill('qa@example.com');await page.locator('input[type=password]').first().fill('test-only');await page.locator('input[type=password]').first().press('Enter');await page.locator('.offer').first().waitFor();
 const save=async()=>{const n=saves.length;await page.locator('#save').click();for(let i=0;i<100&&saves.length===n;i++)await page.waitForTimeout(50);assert.equal(saves.length,n+1);await page.waitForFunction(()=>!document.querySelector('#save').disabled);return JSON.parse(JSON.stringify(saves.at(-1),(k,v)=>k==='import_price_checked_at'&&v&&v!==at?'<saved now>':v))};
 // A manual product is created with the same form, then published.
 const field=n=>page.locator('#save').locator('xpath=ancestor::form').locator('[name='+n+']').first();
 await field('name').fill('EDITOR manual');await field('category').selectOption('fashion');await field('url').fill('https://shop.example.com/m');await field('status').selectOption('draft');drafts.manual={...base,...await save()};ids.manual='00000000-0000-4000-8000-00000000e009';
 const publish={};for(const [k,id] of Object.entries(ids)){await page.locator('.offer[data-offer-id="'+id+'"] button',{hasText:'Edit'}).click();await page.waitForFunction(n=>document.querySelector('#save').closest('form').elements.name.value===n,drafts[k].name);await field('status').selectOption('published');publish[k]=await save();assert.equal(publish[k].status,'published')}
 const recorded=JSON.parse(JSON.stringify(publish));
 // The recorded price date stays with the recorded price: a new price or currency gets today's date.
 const edit=async(price,currency)=>{const id=ids.mobile,row=rows.find(x=>x.id===id);await page.locator('.offer[data-offer-id="'+id+'"] button',{hasText:'Edit'}).click();await page.waitForFunction(n=>document.querySelector('#save').closest('form').elements.name.value===n,row.name);await field('price').fill(price);await field('currency').fill(currency);const saved=(await save()).catalog;return [saved.imported_price,saved.import_price_checked_at]};
 assert.deepEqual(await edit('10','USD'),['10',at]);assert.deepEqual(await edit('10','CAD'),['10','<saved now>']);
 rows.find(x=>x.id===ids.mobile).catalog.import_price_checked_at=at;assert.deepEqual(await edit('79.00','CAD'),['79.00','<saved now>']);
 const got={drafts,publish:recorded};
 if(process.argv.includes('--update')){fs.writeFileSync(file,JSON.stringify(got,null,1)+'\n');console.log('UPDATED '+file)}
 else{assert.deepEqual(JSON.parse(JSON.stringify(got)),JSON.parse(fs.readFileSync(file)));console.log('PASS: real Shop Manager publish payloads match the database test fixture ('+Object.keys(publish).join(', ')+')')}
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
