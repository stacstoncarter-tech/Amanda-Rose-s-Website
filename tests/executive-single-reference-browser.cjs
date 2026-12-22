// One saved likeness through the real Creative Production page: two administrators, two campaigns, a product
// edit, lost replies, a second save and the size limit. One shared synthetic backend; no real image or link.
const {launch}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64'),limit=10485760;
const file=(name,extra='')=>({name,mimeType:'image/png',buffer:Buffer.concat([png,Buffer.from(extra)])}),sized=n=>({name:'large.png',mimeType:'image/png',buffer:Buffer.concat([png,Buffer.alloc(n-png.length)])});
const first='123e4567-e89b-12d3-a456-426614174001',second='123e4567-e89b-12d3-a456-426614174002',note='Synthetic likeness: owner agreed to creative use';
function backend(){
 const s={objects:new Map(),assets:[],attached:[],revision:{[first]:'2026-12-20T12:00:00Z',[second]:'2026-12-20T12:00:00Z'},lose:{},reads:[]};
 s.lost=name=>{if(!s.lose[name])return false;s.lose[name]--;return true};
 s.kept=()=>[...s.objects.keys()].filter(n=>n.startsWith('references/'));s.likeness=()=>s.assets.filter(a=>a.kind==='likeness');return s;
}
async function admin(browser,width,s,who){
 const ctx=await browser.newContext({viewport:{width,height:900}}),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(who=>localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:who,refresh_token:'r',expires_at:Date.now()+3600000,email:who+'@example.com'})),who);
 await page.route('https://project.supabase.invalid/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,method=req.method(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'},ok=(v,status=200)=>route.fulfill({status,contentType:'application/json',headers,body:JSON.stringify(v)});
  if(method==='OPTIONS')return ok(null);assert.equal(req.headers().authorization,'Bearer '+who);
  if(p==='/auth/v1/user')return ok({id:who,email:who+'@example.com'});
  if(p.endsWith('/shop_admins'))return ok([{user_id:who}]);
  if(p.endsWith('/rose_exec_campaigns'))return ok([first,second].map((id,i)=>({id,product:{name:'QA product '+(i+1),url:'https://example.com/'+i,source_updated_at:s.revision[id]},status:'blocked'})));
  if(p.endsWith('/rose_exec_tasks'))return ok([first,second].flatMap(id=>['creative','image'].map(kind=>({campaign_id:id,kind,status:'blocked',reason:''}))));
  if(p.endsWith('/rose_exec_publication_queue'))return ok([]);
  if(p.endsWith('/rose_exec_assets'))return ok(s.assets);
  const name=decodeURIComponent(p.split('/rose-executive-assets/')[1]||'');
  if(name&&method==='GET'){s.reads.push(name);return route.fulfill({status:200,contentType:'image/png',headers,body:s.objects.get(name)})}
  if(name&&method==='POST'){assert.equal(req.headers()['x-upsert'],'false');if(s.objects.has(name))return ok({statusCode:'409',error:'Duplicate',message:'exists'},400);s.objects.set(name,req.postDataBuffer());return s.lost('upload')?route.abort('failed'):ok({Key:name})}
  if(p.endsWith('/rose_exec_register_asset')){const b=req.postDataJSON();if(s.lost('refused'))return ok({message:'unavailable'},503);assert(s.objects.has(b.p_path));
   let a=s.assets.find(a=>a.object_path===b.p_path);if(!a)s.assets.push(a={id:'asset-'+(s.assets.length+1),object_path:b.p_path,kind:b.p_kind,campaign_id:b.p_campaign,reference_id:b.p_reference,source_revision:b.p_campaign&&s.revision[b.p_campaign],source_note:b.p_note,created_by:who,created_at:new Date().toISOString()});return s.lost('register')?route.abort('failed'):ok(a.id)}
  if(p.endsWith('/rose_exec_attach_asset')){s.attached.push(req.postDataJSON().p_asset);return ok(null)}
  return ok({message:'Unexpected mocked request '+p},404);
 });
 const open=async()=>{await page.goto('http://127.0.0.1:'+server.address().port+'/executive-creative.html');await page.locator('#workspace').waitFor();await page.waitForFunction(()=>document.querySelectorAll('#campaign option').length===3)};await open();
 const press=async(form,text)=>{await page.evaluate(()=>{document.querySelector('#status').textContent=''});await page.locator('#'+form+' button').click();await page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),text,{timeout:15000}).catch(async()=>{throw Error('Expected "'+text+'", saw "'+await page.locator('#status').textContent()+'"')})};
 // The list is read again after each save.
 const listed=()=>page.waitForFunction(n=>document.querySelectorAll('#likeness option').length===n,1+s.likeness().length,{timeout:8000});
 return {page,open,listed,
  async reference(f,text='Reference saved privately.'){await page.locator('#reference-file').setInputFiles(f);await page.locator('#reference-note').fill(note);await page.locator('#reference-confirm').check();await press('reference-form',text)},
  async artwork(campaign,f){await page.selectOption('#campaign',campaign);await listed();await page.selectOption('#likeness',s.likeness()[0].id);await page.locator('#image-file').setInputFiles(f);await page.locator('#image-note').fill('Synthetic artwork made with the saved likeness');await press('image-form','Image stored privately')},
  async close(){assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);await ctx.close()}};
}
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await launch();try{
 // The two file pickers take one file each, and only this script writes to the private bucket.
 const pickers=fs.readFileSync(path.join(root,'executive-creative.html'),'utf8').match(/<input[^>]*type="file"[^>]*>/g);assert.equal(pickers.length,2);assert(!pickers.some(x=>/\b(multiple|webkitdirectory)\b/.test(x)));
 assert(!/type="file"/.test(fs.readFileSync(path.join(root,'executive.html'),'utf8')));
 const users=fs.readdirSync(root).filter(f=>/\.(js|html)$/.test(f)&&fs.readFileSync(path.join(root,f),'utf8').includes('rose-executive-assets'));assert.deepEqual(users.sort(),['rose-executive-creative.js','rose-executive.js']);
 assert(fs.readFileSync(path.join(root,'rose-executive.js'),'utf8').split('rose-executive-assets').length===2);
 console.log('PASS no page has a bulk upload; one script writes to the private bucket, one file at a time');
 for(const width of [390,1440]){
  const s=backend(),one=await admin(browser,width,s,'one');
  // Both replies are lost: still one file and one record.
  s.lose={upload:1,register:1};await one.reference(file('likeness.png'));assert.equal(s.kept().length,1);assert.equal(s.likeness().length,1);const kept=s.kept()[0];
  await one.artwork(first,file('a.png','a'));await one.artwork(second,file('b.png','b'));
  const two=await admin(browser,width,s,'two');await two.artwork(second,file('c.png','c'));
  s.revision[first]='2026-12-21T12:00:00Z';await two.page.locator('#refresh').click();await two.page.selectOption('#campaign',first);await two.page.getByText('Stale product revision').waitFor();
  await two.artwork(first,file('d.png','d'));const latest=two.page.locator('#artwork article').filter({hasText:'Awaiting review'});await latest.waitFor();await latest.getByRole('button').click();await two.page.locator('#image-evidence').fill('Synthetic review of the new artwork');await two.page.locator('#image-confirm').check();await two.page.locator('#attach-form button').click();
  await two.page.waitForFunction(()=>/Reviewed image attached/.test(document.querySelector('#status').textContent));assert.deepEqual(s.attached,[s.assets.at(-1).id]);
  assert.deepEqual(s.kept(),[kept]);assert(s.objects.get(kept).equals(png));assert.equal(s.assets.filter(a=>a.reference_id===s.likeness()[0].id).length,4);assert(!s.reads.includes(kept),'the likeness was downloaded although nobody opened it');
  console.log('PASS '+width+'px one likeness, lost replies, two campaigns, second administrator, product edit: one file, uploaded once');
  await two.close();
  // Size: exactly 10 MB is accepted; one byte more, or an empty file, sends nothing.
  const before=s.objects.size;await one.open();await one.reference(sized(limit+1),'the limit is 10 MB');await one.reference({name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)},'the file is empty');assert.equal(s.objects.size,before);
  await one.reference(sized(limit));assert.equal(s.objects.size,before+1);assert.equal(s.objects.get(s.kept()[1]).length,limit);
  console.log('PASS '+width+'px size limit is 10,485,760 bytes per file');
  // Documented behaviour, not protection: the page does not recognise a photo that is already saved.
  await one.reference(file('likeness.png'));assert.equal(s.likeness().length,3);assert(s.objects.get(s.kept()[2]).equals(png));await one.listed();
  // An interrupted save resumes with the same file while the page stays open. After a reload it starts again, and the first file stays behind unregistered.
  s.lose={refused:2};await one.reference(file('new.png','new'),'press save again to finish');assert.equal(s.kept().length,4);await one.reference(file('new.png','new'));assert.equal(s.kept().length,4);assert.equal(s.likeness().length,4);
  s.lose={refused:2};await one.reference(file('late.png','late'),'press save again to finish');await one.open();await one.reference(file('late.png','late'));assert.equal(s.kept().length,6);assert.equal(s.likeness().length,5);
  // Nor does it notice when the likeness itself is chosen as finished artwork; only the reviewer can.
  await one.artwork(second,file('likeness.png'));assert.equal(s.assets.at(-1).kind,'campaign_image');assert(s.objects.get(s.assets.at(-1).object_path).equals(png));
  console.log('PASS '+width+'px documented limits: saving again after success stores another copy; a reload during an interrupted save leaves a spare file; the likeness is accepted as artwork');
  await one.close();
 }
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
