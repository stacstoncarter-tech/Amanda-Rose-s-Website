// One saved likeness through the real Creative Production page: two administrators, two campaigns, a product
// edit, lost replies, a second save and the size limit. One shared synthetic backend; no real image or link.
const {launch,fileList,variant,noPeople}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64'),limit=10485760;
const file=(name,extra='')=>({name,mimeType:'image/png',buffer:extra?variant(png,extra):png}),sized=n=>({name:'large.png',mimeType:'image/png',buffer:Buffer.concat([png,Buffer.alloc(n-png.length)])});
const first='123e4567-e89b-12d3-a456-426614174001',second='123e4567-e89b-12d3-a456-426614174002',note='Synthetic likeness: owner agreed to creative use';
function backend(){
 const s={objects:new Map(),assets:[],attached:[],revision:{[first]:'2026-12-20T12:00:00Z',[second]:'2026-12-20T12:00:00Z'},lose:{},reads:[],asked:[]};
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
  if(p.endsWith('/rose_exec_events'))return s.log==='offline'?route.abort('failed'):ok([]);
  if(p.endsWith('/rose_exec_reviews'))return ok([]);
  if(p.endsWith('/rose_exec_campaigns'))return ok([first,second].map((id,i)=>({id,product:{name:'QA product '+(i+1),url:'https://example.com/'+i,source_updated_at:s.revision[id]},status:'blocked'})));
  if(p.endsWith('/rose_exec_tasks'))return ok([first,second].flatMap(id=>['creative','image'].map(kind=>({campaign_id:id,kind,status:'blocked',reason:''}))));
  if(p.endsWith('/rose_exec_publication_queue'))return ok([]);
  if(p.endsWith('/rose_exec_assets')){const old=noPeople(new URL(req.url()));if(old)return ok(old,400)}if(p.endsWith('/rose_exec_assets'))return ok(s.assets);
  if(p.endsWith('/rpc/rose_exec_people_shown'))return ok(require('./executive-no-library.cjs')(new URL(req.url())),404);
  if(p.endsWith('/rpc/rose_private_image_lookup')){const h=req.postDataJSON().p_hashes,l=s.library;assert(h.length&&h.every(x=>/^[0-9a-f]{64}$/.test(x)));s.asked.push(h);
   return !l?ok(require('./executive-no-library.cjs')(new URL(req.url())),404):l.reply?ok(...l.reply):l.offline?route.abort('failed'):ok([{sha256:h.at(-1),status:'accepted',stored:true,subject:null,people_ok:false,...l}])}
  if(p.includes('/object/list/'))return s.broken==='list'?route.abort('failed'):s.broken==='refused'?ok({message:'no'},403):ok(fileList(s.objects));
  const name=decodeURIComponent(p.split('/rose-executive-assets/')[1]||'');
  if(name&&method==='GET'){s.reads.push(name);if(s.broken==='read'&&name.startsWith('references/'))return ok({message:'boom'},500);return route.fulfill({status:200,contentType:'image/png',headers,body:s.objects.get(name)})}
  if(name&&method==='POST'){assert.equal(req.headers()['x-upsert'],'false');if(s.objects.has(name))return ok({statusCode:'409',error:'Duplicate',message:'exists'},400);s.objects.set(name,req.postDataBuffer());return s.lost('upload')?route.abort('failed'):ok({Key:name})}
  if(p.endsWith('/rose_exec_register_asset')){const b=req.postDataJSON();if(s.lost('refused'))return ok({message:'unavailable'},503);assert(s.objects.has(b.p_path));
   let a=s.assets.find(a=>a.object_path===b.p_path);if(!a)s.assets.push(a={id:'asset-'+(s.assets.length+1),object_path:b.p_path,kind:b.p_kind,campaign_id:b.p_campaign,reference_id:b.p_reference,source_revision:b.p_campaign&&s.revision[b.p_campaign],source_note:b.p_note,created_by:who,created_at:new Date().toISOString()});return s.lost('register')?route.abort('failed'):ok(a.id)}
  if(p.endsWith('/rose_exec_set_image_type')){const b=req.postDataJSON();s.assets.find(a=>a.id===b.p_asset).image_type=b.p_type;return ok(b.p_type)}
  if(p.endsWith('/rose_exec_attach_asset')){s.attached.push(req.postDataJSON().p_asset);s.evidence=req.postDataJSON().p_evidence;return ok(null)}
  return ok({message:'Unexpected mocked request '+p},404);
 });
 const open=async()=>{await page.goto('http://127.0.0.1:'+server.address().port+'/executive-creative.html');await page.locator('#workspace').waitFor();await page.waitForFunction(()=>document.querySelectorAll('#campaign option').length===3)};await open();
 const press=async(form,text)=>{await page.evaluate(()=>{document.querySelector('#status').textContent=''});await page.locator('#'+form+' button').click();await page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),text,{timeout:15000}).catch(async()=>{throw Error('Expected "'+text+'", saw "'+await page.locator('#status').textContent()+'"')})};
 // The list is read again after each save.
 const listed=()=>page.waitForFunction(n=>document.querySelectorAll('#likeness option').length===n,1+s.likeness().length,{timeout:8000});
 return {page,open,listed,
  async reference(f,text='Reference saved privately.',type='likeness'){await page.selectOption('#reference-type',type);await page.locator('#reference-file').setInputFiles(f);await page.locator('#reference-note').fill(note);await page.locator('#reference-confirm').check();await press('reference-form',text)},
  async artwork(campaign,f,text='Image stored privately'){await page.selectOption('#campaign',campaign);await listed();await page.check('#people [value=amanda]');await page.selectOption('#likeness',s.likeness()[0].id);await page.locator('#image-file').setInputFiles(f);await page.locator('#image-note').fill('Synthetic artwork made with the saved likeness');await page.check('#image-type [value=layout]');await press('image-form',text)},
  async close(){assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);await ctx.close()}};
}
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await launch();try{
 // The two file pickers take one file each, and only this script and the Private Image Library, which copies one chosen reference, write to the private bucket.
 const pickers=fs.readFileSync(path.join(root,'executive-creative.html'),'utf8').match(/<input[^>]*type="file"[^>]*>/g);assert.equal(pickers.length,2);assert(!pickers.some(x=>/\b(multiple|webkitdirectory)\b/.test(x)));
 assert(!/type="file"/.test(fs.readFileSync(path.join(root,'executive.html'),'utf8')));
 const users=fs.readdirSync(root).filter(f=>/\.(js|html)$/.test(f)&&fs.readFileSync(path.join(root,f),'utf8').includes('rose-executive-assets'));assert.deepEqual(users.sort(),['rose-executive-creative.js','rose-executive.js','rose-image-library.js']);
 assert.deepEqual(fs.readFileSync(path.join(root,'rose-executive.js'),'utf8').match(/[\w/]*rose-executive-assets/g),['/storage/v1/object/authenticated/rose-executive-assets','/storage/v1/object/list/rose-executive-assets'],'the Command Center only reads the private bucket');
 console.log('PASS these pages have no bulk upload; only two known scripts write to the reference bucket, one file at a time');
 for(const width of [390,1440]){
  const s=backend(),one=await admin(browser,width,s,'one');
  // Both replies are lost: still one file and one record.
  s.lose={upload:1,register:1};await one.reference(file('likeness.png'));assert.equal(s.kept().length,1);assert.equal(s.likeness().length,1);const kept=s.kept()[0];
  await one.artwork(first,file('a.png','a'));await one.artwork(second,file('b.png','b'));
  const two=await admin(browser,width,s,'two');await two.artwork(second,file('c.png','c'));
  s.revision[first]='2026-12-21T12:00:00Z';await two.page.locator('#refresh').click();await two.page.selectOption('#campaign',first);await two.page.getByText('Stale product revision').waitFor();
  await two.artwork(first,file('d.png','d'));await two.page.locator('#attach-form').waitFor();await two.page.locator('#image-evidence').fill('Synthetic review of the new artwork');await two.page.locator('#image-confirm').check();await two.page.locator('#attach-form button').click();
  await two.page.waitForFunction(()=>/Reviewed image attached/.test(document.querySelector('#status').textContent));assert.deepEqual(s.attached,[s.assets.at(-1).id]);
  assert.deepEqual(s.kept(),[kept]);assert(s.objects.get(kept).equals(png));assert.equal(s.assets.filter(a=>a.reference_id===s.likeness()[0].id).length,4);
  // Loaded once per page to compare it with the artwork, never for each picture again.
  assert.equal(s.reads.filter(n=>n===kept).length,2);
  console.log('PASS '+width+'px one likeness, lost replies, two campaigns, second administrator, product edit: one file, uploaded once');
  await two.close();
  // Size: exactly 10 MB is accepted; one byte more, or an empty file, sends nothing.
  // Hidden data never reaches the saved artwork; a private reference may keep it.
  const plain=variant(png,'plain');await one.artwork(first,{...file('gps.png'),buffer:Buffer.concat([plain,Buffer.from('hidden')])});assert(s.objects.get(s.assets.at(-1).object_path).equals(plain));assert.match(s.assets.at(-1).source_note,/ \[Clean copy\. Removed: extra pictures or data\.\]$/);
  console.log('PASS '+width+'px artwork with hidden data is saved as a clean copy');
  const before=s.objects.size;await one.open();await one.reference(sized(limit+1),'the limit is 10 MB');await one.reference({name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)},'the file is empty');assert.equal(s.objects.size,before);
  // Appended bytes do not change the picture, so later comparisons still find it.
  await one.reference(sized(limit));assert.equal(s.objects.size,before+1);assert.equal(s.objects.get(s.kept()[1]).length,limit);
  console.log('PASS '+width+'px size limit is 10,485,760 bytes per file');
  // A photo from the Private Image Library becomes a reference only there. If that cannot be checked, nothing is sent.
  const had=s.objects.size;s.library={status:'pending'};await one.reference(file('known.png','known'),'it is in the Private Image Library');s.library={status:'deleted'};await one.reference(file('known.png','known'),'it was deleted from the Private Image Library');s.library={reply:[{}]};await one.reference(file('known.png','known'),'could not be checked');s.library={reply:[{message:'busy'},503]};await one.reference(file('known.png','known'),'could not be checked');s.library=null;assert.equal(s.objects.size,had);
  // A reference removed there is no longer offered.
  s.assets.push({id:'gone',object_path:'revoked/gone',kind:'likeness',source_note:'Synthetic removed reference',created_at:new Date().toISOString()});await one.open();assert.equal(await one.page.getByText('Synthetic removed reference').count(),0);s.assets.pop();await one.open();
  console.log('PASS '+width+'px library photos are refused here and removed references are not offered');
   // Artwork and children. Every refusal below sends nothing.
   {const p=one.page,before=new Set([...s.kept(),...s.assets.map(a=>a.id)]);let kept,records;const count=()=>{kept=s.objects.size;records=s.assets.length},nothing=()=>assert.deepEqual([s.objects.size,s.assets.length],[kept,records]),MARK=/ \[No child is shown\.\]/;
    const answer=t=>p.evaluate(t=>{window.childAnswer=t},t),asked=()=>p.evaluate(()=>{const n=window.childAsked;window.childAsked=0;return n}),box=p.locator('dialog.child');
    const fill=async name=>{await p.selectOption('#campaign',second);await one.listed();await p.check('#people [value=amanda]');await p.selectOption('#likeness',s.likeness()[0].id);await p.locator('#image-file').setInputFiles(file(name,name));await p.locator('#image-note').fill('Synthetic artwork made with the saved likeness');await p.check('#image-type [value=layout]');await p.locator('#file-note',{hasText:'Ready.'}).waitFor()};
    const fillRef=async name=>{await p.locator('#reference-file').setInputFiles(file(name,name));await p.locator('#reference-note').fill(note);await p.locator('#reference-confirm').check()};
    const press=async(button,text)=>{await p.evaluate(()=>{document.querySelector('#status').textContent=''});await p.click(button);await p.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),text,{timeout:15000}).catch(async()=>{throw Error('Expected "'+text+'", saw "'+await p.locator('#status').textContent()+'"')})};
    const ART='#image-form button',REF='#reference-form button',REFUSED=[['Not sure','while you are not sure'],['Not now','was not answered']];
    // New artwork and new references alike: one question, about the picture itself.
    for(const [button,start,kind] of [[ART,fill,'art'],[REF,fillRef,'ref']]){
     count();await start(kind+' asked.png');await asked();for(const [a,text] of REFUSED){await answer(a);await press(button,text);nothing();assert.equal(await asked(),1)}
     await answer('');await p.click(button);await box.getByRole('button',{name:'No',exact:true}).and(p.locator(':enabled')).waitFor();assert.equal(await box.locator('img').evaluate(i=>i.naturalWidth>0),true);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);if(process.env.SHOT_DIR)await p.screenshot({path:path.join(process.env.SHOT_DIR,'child-'+kind+'-'+width+'.png')});await p.keyboard.press('Escape');await p.waitForFunction(()=>/was not answered/.test(document.querySelector('#status').textContent));nothing();await asked();
     // "No" for picture A is no answer for picture B, nor after another answer about who is shown.
     await answer('No');s.lose={refused:9};await press(button,'not yet registered');assert.equal(await asked(),1);await press(button,'not yet registered');assert.equal(await asked(),0,'a retry of the same file asks again');
     if(kind==='art'){await p.check('#people [value=other]');await p.check('#people [value=amanda]');await press(button,'not yet registered');assert.equal(await asked(),1,'another answer about who is shown keeps the old answer')}
     else{await fill('other form.png');await fillRef('ref again.png');await asked();await press(REF,'not yet registered');await press(ART,'not yet registered');assert.equal(await asked(),2,'an answer about one file counts for another')}
     s.lose={};count();await answer('Not sure');await start(kind+' second.png');await press(button,'while you are not sure');nothing();assert.equal(await asked(),1,'the answer survived a change of file');
     await answer('No');await press(button,kind==='art'?'Image stored privately':'Reference saved privately');assert.match(s.assets.at(-1).source_note,MARK);await asked();
    }
    // What the library says wins, before any question. An unclear answer is no answer.
    const missing='Could not find the function public.rose_private_image_lookup(p_hashes) in the schema cache';await fill('known.png');count();await answer('No');
    const unclear=[{offline:true},{reply:[{message:'busy'},503]},{reply:[{}]},{reply:[null]},{reply:[[{people_ok:true}]]},{reply:[[{sha256:'0'.repeat(64),status:'accepted',people_ok:true}]]},{reply:[{message:'not found'},404]},{reply:[{code:'PGRST205',message:"Could not find the table 'public.rose_private_images' in the schema cache"},404]},{reply:[{code:'PGRST202',message:'Could not find the function public.other(p_hashes) in the schema cache'},404]},{reply:[{code:'PGRST202',message:missing},500]},{reply:[{message:missing},404]},{reply:[{code:'42501',message:'Administrator access required'},403]}].map(x=>[x,'could not be checked, so nothing was']);
    const says=[[{status:'accepted'},'does not say that it shows only Amanda'],[{status:'rejected',subject:'child'},'might show a child'],[{status:'pending',subject:'unsure'},'If it shows a child, mark it “A child” there'],[{status:'uploading',subject:'child'},'might show a child'],[{people_ok:'true'},'does not say'],[{status:'deleted'},'Choose another picture'],[{status:'deleting'},'was deleted from']];
    for(const [library,text] of [...says,...unclear]){s.library=library;await press(ART,text);nothing();assert.equal(await p.locator('#image-note').inputValue(),'Synthetic artwork made with the saved likeness')}assert.equal(await asked(),0);
    // Both the chosen file and the copy that would be saved are looked up. "Amanda alone" needs no question.
    const raw=Buffer.concat([variant(png,'known'),Buffer.from('hidden')]);s.library={status:'accepted',subject:'amanda_alone',people_ok:true};s.asked=[];await p.locator('#image-file').setInputFiles({...file('known.png'),buffer:raw});await p.locator('#file-note',{hasText:'left out'}).waitFor();await press(ART,'Image stored privately');
    const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');assert.deepEqual(s.asked,[[sha(variant(png,'known')),sha(raw)],[sha(s.objects.get(s.likeness()[0].object_path))]],'the library is asked about the picture, the chosen file and its reference');assert.equal(await asked(),0);assert.match(s.assets.at(-1).source_note,MARK);
    // Attaching: answered at import, so no second question. Artwork saved before the question existed is asked about, and the library still wins.
    const attached=s.attached.length,attach=async text=>{await p.locator('#image-confirm').check();await press('#attach-form button',text)};await p.locator('#attach-form').waitFor();s.library=null;
    s.assets.at(-1).source_note='Synthetic artwork saved before the question';await one.open();await answer('Not sure');await p.selectOption('#campaign',second);await p.locator('#artwork article',{hasText:'saved before the question'}).getByRole('button').click();await p.locator('#attach-form').waitFor();await asked();
    await attach('while you are not sure');assert.equal(await asked(),1);await answer('Not now');await attach('was not answered');await answer('No');for(const [library,text] of [...says,...unclear.slice(0,2)]){s.library=library;await attach(text)}assert.equal(s.attached.length,attached);assert.equal(await asked(),1);
    s.library=null;s.log='offline';await attach('earlier answers about who is shown could not be read, so nothing was changed. Try again');s.log='';await attach('Reviewed image attached');assert.equal(await asked(),1);assert.match(s.evidence,/\[No child is shown\.\]$/);assert.equal(s.attached.length,attached+1);
    // The checks below count references, so those made here go.
    for(const k of s.kept())if(!before.has(k))s.objects.delete(k);s.assets=s.assets.filter(a=>before.has(a.id)||a.kind==='campaign_image');await one.open()}
   console.log('PASS '+width+'px artwork and references: a child, no answer, another file, a library record without "Amanda alone" and an unclear library answer send nothing; saved artwork is asked about when it is attached');
  // Documented behaviour, not protection: the page does not recognise a photo that is already saved.
  await one.reference(file('likeness.png'));assert.equal(s.likeness().length,3);assert(s.objects.get(s.kept()[2]).equals(png));await one.listed();
  // An interrupted save resumes with the same file while the page stays open. After a reload it starts again, and the first file stays behind unregistered.
  s.lose={refused:2};await one.reference(file('new.png','new'),'press save again to finish');assert.equal(s.kept().length,4);await one.reference(file('new.png','new'));assert.equal(s.kept().length,4);assert.equal(s.likeness().length,4);
  s.lose={refused:2};await one.reference(file('late.png','late'),'press save again to finish');await one.open();await one.reference(file('late.png','late'));assert.equal(s.kept().length,6);assert.equal(s.likeness().length,5);
  console.log('PASS '+width+'px documented limits: saving again after success stores another copy; a reload during an interrupted save leaves a spare file');
  // The same picture as any private reference is refused as artwork, and so is anything that cannot be compared.
  await one.reference(file('pose.png','pose photo'),undefined,'pose');const stored=s.objects.size,twin=file('twin.png','POSE PHOTO');s.reads.length=0;
  for(const [f,says] of [[file('likeness.png'),'same picture as a private reference photo'],[file('pose.png','pose photo'),'same picture as a private reference photo'],[{...file('likeness.png'),buffer:Buffer.concat([png,Buffer.from('other bytes')])},'same picture as a private reference photo']])await one.artwork(second,f,says);
  for(const broken of ['list','refused','read']){s.broken=broken;if(broken==='read')await one.open();await one.artwork(second,twin,'could not be compared');assert.equal(await one.page.locator('#image-note').inputValue(),'Synthetic artwork made with the saved likeness')}
  if(process.env.SHOT_DIR)await one.page.screenshot({path:path.join(process.env.SHOT_DIR,'reference-refused-'+width+'.png')});
  s.broken='';assert.equal(s.objects.size,stored);assert(!s.assets.some(a=>a.campaign_id===second&&s.objects.get(a.object_path).equals(png)));
  await one.artwork(second,twin);assert.equal(s.objects.size,stored+1);s.reads.length=0;await one.artwork(second,file('other.png','finished artwork'));assert.deepEqual(s.reads.filter(n=>n.startsWith('references/')),[],'references are loaded once');
  console.log('PASS '+width+'px artwork showing the same picture as a likeness or pose, or that cannot be compared, is refused before upload; other artwork is saved');
  await one.close();
 }
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
