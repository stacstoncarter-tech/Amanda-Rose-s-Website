// Drives the real page against a local HTTP server standing in for Supabase, so uploaded bytes cross a real socket.
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {png,jpeg,heif,zip}=require('./bulk-fixtures.cjs'),root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const sha=b=>createHash('sha256').update(b).digest('hex'),id='00000000-0000-0000-0000-00000000000a';
function backend(){
 const s={rows:new Map(),objects:new Map(),log:[],puts:0,admin:true,dropAfterStore:0,fail503:0,expire:false,hold:null,failRpc:{},drop:{},store:'website',batches:new Map()};
 s.server=http.createServer((req,res)=>{const chunks=[];req.on('data',c=>chunks.push(c));req.on('end',async()=>{
  const body=Buffer.concat(chunks),url=new URL(req.url,'http://x'),p=url.pathname,json=(d,c=200)=>{res.writeHead(c,{'content-type':'application/json'});res.end(JSON.stringify(d))};
  if(p==='/rose-supabase.js'){res.setHeader('content-type','text/javascript');return res.end('window.ROSE_SUPABASE={url:location.origin,key:"fixture"}')}
  if(!/^\/(auth|rest|storage)\//.test(p)){const f=path.join(root,p);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');return res.end(fs.readFileSync(f))}
  s.log.push(req.method+' '+req.url);
  if(p==='/auth/v1/token')return json({access_token:'t'+s.log.length+'.'+Buffer.from(JSON.stringify({sub:/b@example/.test(body)?'admin-b':'admin-a'})).toString('base64url')+'.x',refresh_token:'r',expires_in:3600});
  if(!/^Bearer t/.test(req.headers.authorization||''))return json({message:'no token'},401);
  if(p==='/auth/v1/user')return json({id});if(p==='/auth/v1/logout')return json({});
  if(p==='/rest/v1/shop_admins')return json(s.admin?[{user_id:id}]:[]);
  if(!s.admin)return json({message:'Administrator access required'},403);
  const rpc=p.split('/rose_private_image_')[1],b=rpc?JSON.parse(body):null;
  if(rpc&&s.failRpc[rpc]>0){s.failRpc[rpc]--;return json({message:'busy'},503)}
  if(rpc&&s.drop[rpc]>0){s.drop[rpc]--;const r=s.rows.get(b.p_sha256);if(rpc==='complete')r.status='pending';res.writeHead(200,{'content-type':'application/json','content-length':'50'});res.write('{');return setTimeout(()=>req.socket.destroy(),20)} // Cut off mid-reply: browsers resend silently after a clean reset.
  const by=rpc&&JSON.parse(Buffer.from(req.headers.authorization.split('.')[1],'base64url')).sub,loose=()=>[...s.objects].filter(([k])=>!s.rows.has(k.split('/')[2]?.split('.')[0]));
  if(rpc==='leftovers')return json(loose().filter(([k])=>/^originals\/[0-9a-f]{2}\/[0-9a-f]{64}\.\w+$/.test(k)).map(([object_path])=>({object_path})));
  if(rpc==='usage')return json({store:s.store,leftover_files:loose().length,leftover_bytes:loose().reduce((n,[,o])=>n+o.body.length,0),enabled:true,max_total_bytes:524288000,used_bytes:[...s.rows.values()].reduce((n,r)=>n+r.size,0),unfinished:[...s.rows.values()].filter(r=>r.status==='uploading').length});
  if(rpc==='batch'){s.batches.set(b.p_id,b);return json(true)}
  if(rpc==='lookup')return json(b.p_hashes.filter(h=>s.rows.has(h)).map(h=>({sha256:h,status:s.rows.get(h).status,stored:[...s.objects.keys()].some(k=>k.includes(h))})));
  if(rpc==='release'){const r=s.rows.get(b.p_sha256),k=[...s.objects.keys()].find(k=>k.includes(b.p_sha256));if(k)return json({status:'uploading',object_path:k});s.rows.delete(b.p_sha256);return json({status:'released'})}
  if(rpc==='reserve'&&s.rows.has(b.p_sha256)){const r=s.rows.get(b.p_sha256);if(r.size!==b.p_bytes||r.type!==b.p_type)return json({message:'Checksum already belongs to a different file'},400);if(r.status==='pending'&&![...s.objects.keys()].some(k=>k.includes(b.p_sha256)))r.status='uploading'}
  if(rpc==='reserve'){if(!s.rows.has(b.p_sha256))s.rows.set(b.p_sha256,{by,status:'uploading',size:b.p_bytes,type:b.p_type,name:b.p_name,source:b.p_source,note:b.p_note});const ext={'image/jpeg':'jpg','image/png':'png','image/heic':'heic','image/webp':'webp','image/heif':'heif'}[b.p_type],dir=b.p_sha256.slice(0,2);assert.equal(b.p_store,s.store);Object.assign(s.rows.get(b.p_sha256),{kept:b.p_stored});return json({status:s.rows.get(b.p_sha256).status,object_path:s.store==='external'?'previews/'+dir+'/'+b.p_sha256+'.jpg':'originals/'+dir+'/'+b.p_sha256+'.'+ext})}
  if(rpc==='complete'){const r=s.rows.get(b.p_sha256),o=[...s.objects].find(([k])=>k.includes(b.p_sha256))?.[1];if(!o)return json({message:'Private upload not found'},400);if(o.body.length!==(r.kept??r.size)||o.type!==(s.store==='external'?'image/jpeg':r.type))return json({message:'Stored file does not match the reservation'},400);r.status='pending';return json({status:'pending'})}
  if(p.startsWith('/storage/v1/object/rose-private-originals/')){
   const name=p.split('/rose-private-originals/')[1];
   if(req.method==='DELETE'){
    const r=s.rows.get(name.split('/')[2]?.split('.')[0]);
    if(s.failDelete===name)return json({statusCode:'500',error:'InternalError',message:'internal'},400);
    if(!s.objects.has(name))return json({statusCode:'404',error:'not_found',message:'Object not found'},400);
    if(r&&r.status!=='uploading')return json({statusCode:'403',error:'Unauthorized',message:'Access denied'},400);
    s.objects.delete(name);return json({});
   }
   s.puts++;assert.equal(req.headers['x-upsert'],'false');
   if(s.fail503>0){s.fail503--;return json({statusCode:'503',code:'LockTimeout',error:'acquiring_lock_timeout',message:'acquiring lock timeout'},400)}
   if(s.expire){s.expire=false;return json({statusCode:'403',code:'AccessDenied',error:'Unauthorized',message:'"exp" claim timestamp check failed'},400)}
   if(s.hold){res.on('close',()=>{s.cancelled=!res.writableEnded});await s.hold}
   if(s.objects.has(name))return json({statusCode:'409',error:'Duplicate'},400);
   s.objects.set(name,{body,type:req.headers['content-type']});
   if(s.dropAfterStore>0){s.dropAfterStore--;return req.socket.destroy()}
   return json({Key:name});
  }
  json({message:'Unexpected '+p},404);
 })});return s;
}
// Nothing but the local server may be reached, whatever the page asks for.
const local=async(ctx,origin,stray)=>ctx.route('**/*',r=>{const u=r.request().url();if(u.startsWith(origin+'/')||/^(blob|data):/.test(u))return r.continue();stray.push(u);return r.abort()});
async function edges(browser){
 const s=backend();await new Promise(r=>s.server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+s.server.address().port;
 const ctx=await browser.newContext({viewport:{width:390,height:900}});ctx.setDefaultTimeout(10000);const page=await ctx.newPage(),errors=[],stray=[];await local(ctx,origin,stray);page.on('pageerror',e=>errors.push(e.message));
 const file=(name,buffer)=>({name,mimeType:'',buffer}),status=t=>page.locator('#status',{hasText:t}).waitFor(),summary=t=>page.locator('#summary').getByText(t,{exact:true}).waitFor(),click=id=>page.locator('#'+id).click(),pick=(...f)=>page.locator('#photos').setInputFiles(f),until=async f=>{for(let n=0;!await f();n++){assert(n<300,'timed out: '+f);await new Promise(r=>setTimeout(r,20))}};
 const signIn=async()=>{await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('x');await page.keyboard.press('Enter');await page.locator('#workspace').waitFor()},focus=()=>page.evaluate(()=>document.activeElement.id);
 let seed=100;const img=()=>png(++seed,24);
 try{
 await page.clock.install();await page.goto(origin+'/bulk-upload.html');await page.locator('#auth').waitFor();await signIn();await until(async()=>await focus()==='photos');

 // Lost completion reply: the image is ours, so it is Saved and not a duplicate.
 let a=img();await pick(file('a.png',a));await summary('1 ready');s.drop.complete=1;await click('start');await page.clock.runFor(1500);await status('Upload finished.');await summary('1 saved');
 // The same after every automatic attempt fails and Retry is pressed twice; an untouched image is left alone.
 await click('clear');a=img();await pick(file('a.png',a));await summary('1 ready');s.drop.complete=1;await click('start');await until(()=>s.drop.complete===0);s.failRpc.reserve=9;await page.clock.runFor(4000);await status('1 could not be uploaded');
 s.failRpc.reserve=0;await pick(file('later.png',img()));await summary('1 ready · 1 failed');await page.locator('#retry').dblclick({force:true});await summary('1 ready · 1 saved');assert.equal(await page.getByText('Already in the private library').count(),0);

 // Bytes sent for a file that then fails do not count as progress.
 await click('clear');await pick(file('a.png',img()));await summary('1 ready');s.failRpc.complete=9;await click('start');await page.clock.runFor(4000);await status('1 could not be uploaded');assert.equal(await page.locator('#progress').evaluate(e=>e.value),0,'failed files must not count as progress');
 s.failRpc.complete=0;await click('retry');await status('Upload finished.');await summary('1 saved');

 // A stalled upload times out and retries; Cancel stops one at once and the list can continue.
 await click('clear');s.hold=new Promise(()=>{});a=img();await pick(file('a.png',a));await summary('1 ready');let n=s.puts;await click('start');await until(()=>s.puts===n+1);
 s.hold=null;await page.clock.runFor(63000);await status('Upload finished.');await summary('1 saved');assert.equal(s.puts,n+2);
 await click('clear');s.hold=new Promise(()=>{});await pick(file('a.png',img()),file('b.png',img()),file('c.png',img()));await summary('3 ready');n=s.puts;await click('start');await until(()=>s.puts===n+2);await click('cancel');await status('Upload cancelled');await summary('3 ready');
 s.hold=null;await click('start');await status('Upload finished.');await summary('3 saved');

 // Session cannot be confirmed: pause, keep the list, stay signed in, continue.
 await click('clear');await pick(file('a.png',img()),file('b.png',img()));await summary('2 ready');
 await page.evaluate(()=>{const r=window.RoseAdminSession;window.real=r.ensure;r.ensure=async()=>null});s.expire=true;await click('start');await page.clock.runFor(6000);await status('Could not confirm your session');
 assert.equal(await page.locator('#auth').isVisible(),false);assert(!/failed/.test(await page.locator('#summary').textContent()));
 await page.evaluate(()=>{window.RoseAdminSession.ensure=window.real});await click('start');await status('Upload finished.');await summary('2 saved');
 // Session really gone: ask for sign-in, keep the list, return focus to the upload button.
 await click('clear');await pick(file('a.png',img()));await summary('1 ready');await page.evaluate(()=>{const r=window.RoseAdminSession;r.ensure=async()=>{r.clear();return null}});s.expire=true;await click('start');await page.locator('#auth').waitFor();await status('Your session ended');assert.equal(await focus(),'email');
 await page.evaluate(()=>{window.RoseAdminSession.ensure=window.real});await signIn();await status('Your list is ready to continue');assert.equal(await focus(),'start');await page.keyboard.press('Enter');await status('Upload finished.');await summary('1 saved');

 // A reservation with wrong details, including stored bytes, can be reset from the page.
 await click('clear');a=img();const h=sha(a),old='originals/'+h.slice(0,2)+'/'+h+'.jpg';s.rows.set(h,{status:'uploading',size:5,type:'image/jpeg'});s.objects.set(old,{body:Buffer.alloc(5),type:'image/jpeg'});
 await pick(file('a.png',a));await summary('1 ready');await click('start');await status('1 could not be uploaded');await page.getByRole('button',{name:'Reset and retry'}).click();await status('Upload finished.');await summary('1 saved');assert(!s.objects.has(old));assert(s.objects.get(old.replace('.jpg','.png')).body.equals(a));
 // A record whose stored file vanished is uploaded again rather than called a duplicate.
 await click('clear');s.objects.delete(old.replace('.jpg','.png'));await pick(file('a.png',a));await page.getByText('Stored file is missing').waitFor();await click('start');await status('Upload finished.');assert(s.objects.has(old.replace('.jpg','.png')));

 // Files without a record can be deleted from the page; recorded originals stay.
 const kept=s.objects.size,lone='originals/ab/ab'+'0'.repeat(62)+'.png';s.objects.set(lone,{body:Buffer.alloc(3000),type:'image/png'});await click('clear');await page.getByText('3 KB of that is 1 file with no record.').waitFor();
 page.once('dialog',d=>d.dismiss());await click('sweep');await new Promise(r=>setTimeout(r,200));assert(s.objects.has(lone));page.once('dialog',d=>d.accept());await click('sweep');await status('Deleted 1 file. No files without a record remain.');assert(!s.objects.has(lone));assert.equal(s.objects.size,kept);assert.equal(await page.locator('#leftover').isVisible(),false);
 // One file gains a record and one disappears after the list was read: both are skipped, the rest go, and the report matches what is left.
 {const at=c=>'originals/'+c+c+'/'+c.repeat(64)+'.png',[used,lost,free,bad]=['0','1','2','3'].map(at),put=k=>s.objects.set(k,{body:Buffer.alloc(3000),type:'image/png'});
  const said=async t=>{await status(t);assert.equal(await page.locator('#status').textContent(),t)},sweep=async f=>{page.once('dialog',async d=>{f?.();await d.accept()});await click('sweep')};
  [used,lost,free,'stray.txt'].forEach(put);await click('logout');await signIn();await page.getByText('is 4 files with no record.').waitFor();
  await sweep(()=>{s.rows.set('0'.repeat(64),{by:'admin-b',status:'pending',size:3000,type:'image/png'});s.objects.delete(lost)});
  await said('Deleted 1 file. Skipped 2 files now in use or already gone. 1 file without a record remains. 1 file not added by this page must be removed in the storage dashboard.');
  assert(s.objects.has(used)&&!s.objects.has(free)&&s.objects.has('stray.txt'));assert(await page.getByText('is 1 file with no record.').isVisible());
  // An unexpected failure stops the run but still reports what happened.
  [free,bad].forEach(put);s.failDelete=bad;await sweep();
  await said('Deleted 1 file. Stopped early: Could not delete a stored file (500). 2 files without a record remain. 1 file can be deleted by trying again. 1 file not added by this page must be removed in the storage dashboard.');
  s.failDelete=null;for(const k of [used,bad,'stray.txt'])s.objects.delete(k);s.rows.delete('0'.repeat(64));await click('logout');await signIn()}

 // Sign-outs and account changes this page never hears about (a same-tab write fires no storage event).
 const names=()=>page.evaluate(()=>/priv\.png|hush/.test(document.body.innerHTML+[...document.querySelectorAll('input')].map(i=>i.value))),load=async()=>{const b=img();await pick(file('priv.png',b));await summary('1 ready');await page.locator('#note').fill('hush');return sha(b)};
 const asB=()=>page.evaluate(()=>{const k='rose_admin_session_v1',v=JSON.parse(localStorage[k]);v.email='b@example.com';v.access_token='tb.'+btoa(JSON.stringify({sub:'admin-b'}))+'.x';localStorage[k]=JSON.stringify(v)});
 for(const hear of [()=>page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))),()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))),()=>click('start')]){
  const h=await load(),n=s.puts;await page.evaluate(()=>localStorage.clear());await hear();await page.locator('#auth').waitFor();await status('Signed out.');assert(!await names(),'names left after a missed sign-out');assert.equal(s.puts,n);assert(!s.rows.has(h));await signIn();
 }
 {const h=await load();await asB();await click('start');await status('Another administrator signed in');assert.equal(await focus(),'photos','focus lost after an account change');assert(!await names());assert(!s.rows.has(h),'list uploaded under another account');await page.locator('#workspace').waitFor();await click('logout');await status('Signed out.');await signIn()}
 {const h=await load();let go;s.hold=new Promise(r=>{go=r});const n=s.puts;await click('start');await until(()=>s.puts>n);await asB();go();s.hold=null;await status('Another administrator signed in');assert(!await names());await new Promise(r=>setTimeout(r,200));assert.equal(s.rows.get(h).by,'admin-a');assert.equal(s.rows.get(h).status,'uploading','registered under another account');await click('logout');await status('Signed out.');await signIn()}
 {const h=await load(),tab=await ctx.newPage();await tab.goto(origin+'/bulk-upload.html');await tab.locator('#workspace').waitFor();await tab.evaluate(()=>RoseAdminSession.signIn('b@example.com','x'));await status('Another administrator signed in');assert(!await names());assert(!s.rows.has(h));await tab.close();await click('logout');await status('Signed out.');await signIn()}

 // Videos and other skipped ZIP entries do not use up the 500 limit.
 await page.locator('#archive').setInputFiles(file('m.zip',zip([...Array(495).keys()].map(i=>({name:i+'.mov',data:Buffer.from('x')})).concat([...Array(10).keys()].map(i=>({name:i+'.png',data:img()}))))));await summary('10 ready · 495 set aside');await pick(file('more.png',img()));await summary('11 ready · 495 set aside');

 // Screen reader announcements are throttled.
 await page.clock.runFor(6000);await click('clear');await page.evaluate(()=>{window.heard=0;new MutationObserver(m=>heard+=m.length).observe(document.querySelector('#announce'),{childList:true})});
 await pick(...Array.from({length:20},(_,i)=>file(i+'.png',img())));await summary('20 ready');await click('start');await status('Upload finished.');await page.clock.runFor(5100);const heard=await page.evaluate(()=>window.heard);assert(heard>=1&&heard<=6,'announcements: '+heard);
 assert.deepEqual(errors,[]);assert.deepEqual(stray,[]);
 console.log('PASS edges: lost replies stay Saved, retry scope, honest progress, stall timeout, cancel, session pause and resume, focus, reservation reset, missing object, leftover files, missed sign-out, account change, ZIP limit, throttled announcements');
 }finally{await ctx.close();s.server.closeAllConnections();s.server.close()}
}
async function run(browser,width){
 const s=backend();await new Promise(r=>s.server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+s.server.address().port+'/bulk-upload.html';
 const ctx=await browser.newContext({viewport:{width,height:900}});ctx.setDefaultTimeout(10000);const page=await ctx.newPage(),errors=[],consoles=[],stray=[];await local(ctx,url.replace('/bulk-upload.html',''),stray);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>consoles.push(m.text()));
 const file=(name,buffer,mimeType='')=>({name,mimeType,buffer}),status=t=>page.locator('#status',{hasText:t}).waitFor(),summary=t=>page.locator('#summary').getByText(t,{exact:true}).waitFor();
 const signIn=async()=>{await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('x');await page.locator('#login button').click()};
 try{
 await page.goto(url);await page.locator('#auth').waitFor();assert.equal(await page.locator('#workspace').isVisible(),false);
 assert.match(await page.locator('meta[name=robots]').getAttribute('content'),/noindex/);
 s.admin=false;await signIn();await status('Administrator access required');assert.equal(await page.locator('#workspace').isVisible(),false);s.admin=true;
 await signIn();await page.locator('#workspace').waitFor();

 // Mixed selection: every supported format, an in-batch duplicate, and a disguised file.
 const h=heif(),j=jpeg(3,300000),p=png(5,200);
 await page.locator('#photos').setInputFiles([file('IMG_1.HEIC',h),file('IMG_2.jpg',j,'image/jpeg'),file('p.png',p,'image/png'),file('copy of 2.jpg',j,'image/jpeg'),file('fake.jpg',Buffer.from('<html>'),'image/jpeg')]);
 await summary('3 ready · 1 duplicate · 1 not accepted');assert.equal(s.puts,0);
 await page.locator('#note').fill('Synthetic batch');s.fail503=1;s.dropAfterStore=1;s.expire=true;
 await page.locator('#start').click();await status('Upload finished.');await summary('1 duplicate · 3 saved · 1 not accepted');
 for(const [b,t,e] of [[h,'image/heic','heic'],[j,'image/jpeg','jpg'],[p,'image/png','png']]){const o=s.objects.get('originals/'+sha(b).slice(0,2)+'/'+sha(b)+'.'+e);assert(o&&o.body.equals(b),'stored bytes differ for '+t);assert.equal(o.type,t);assert.equal(s.rows.get(sha(b)).status,'pending');assert.equal(s.rows.get(sha(b)).note,'Synthetic batch')}
 assert.equal(s.objects.size,3);

 // Fresh page: stored images are recognised, and a mismatched leftover object is replaced.
 await page.reload();await page.locator('#workspace').waitFor();const w=jpeg(9,5000),wp='originals/'+sha(w).slice(0,2)+'/'+sha(w)+'.jpg';
 s.rows.set(sha(w),{status:'uploading',size:w.length,type:'image/jpeg'});s.objects.set(wp,{body:w.subarray(0,10),type:'image/jpeg'});
 await page.locator('#photos').setInputFiles([file('renamed.heic',h),file('w.jpg',w)]);await summary('1 ready · 1 duplicate');await page.getByText('Resumes an unfinished upload').waitFor();
 await page.locator('#start').click();await status('Upload finished.');assert(s.objects.get(wp).body.equals(w));

 // ZIP import, then a hostile ZIP.
 await page.locator('#clear').click();const a=png(7,120),b=heif('heic',['heic'],8);
 await page.locator('#archive').setInputFiles(file('trip.zip',zip([{name:'t/a.png',data:a},{name:'t/b.heic',data:b,method:0},{name:'t/bad.png',data:a,crc:5},{name:'__MACOSX/t/._a.png',data:j},{name:'readme.txt',data:Buffer.from('x')}])));
 await summary('2 ready · 2 not accepted');await page.locator('#start').click();await status('Upload finished.');
 assert(s.objects.get('originals/'+sha(a).slice(0,2)+'/'+sha(a)+'.png').body.equals(a));assert(s.objects.get('originals/'+sha(b).slice(0,2)+'/'+sha(b)+'.heic').body.equals(b));assert.equal(s.rows.get(sha(a)).source,'zip');
 await page.locator('#clear').click();await page.locator('#archive').setInputFiles(file('evil.zip',zip([{name:'../x.png',data:a}])));await status('unsafe file path');await summary('No images selected.');

 // Persistent failure becomes a manual retry.
 const f=jpeg(11,900);s.fail503=3;await page.locator('#photos').setInputFiles([file('f.jpg',f)]);await summary('1 ready');await page.locator('#start').click();await status('1 could not be uploaded');
 await page.locator('#retry').click();await status('Upload finished.');await summary('1 saved');

 // Sign-out mid-upload clears everything and records nothing further.
 await page.locator('#clear').click();let release;s.hold=new Promise(r=>{release=r});const g=jpeg(12,900);
 await page.locator('#photos').setInputFiles([file('Private Name.jpg',g)]);await summary('1 ready');const before=s.puts;await page.locator('#start').click();await page.waitForFunction(()=>document.querySelector('#summary').textContent==='1 uploading');
 while(s.puts===before)await new Promise(r=>setTimeout(r,20));
 await page.locator('#logout').click();await status('Signed out.');for(let n=0;n<50&&!s.cancelled;n++)await new Promise(r=>setTimeout(r,20));assert(s.cancelled,'sign-out must cancel the active upload');release();s.hold=null;
 assert.equal(await page.locator('#workspace').isVisible(),false);assert.equal(await page.locator('#list article').count(),0);assert.deepEqual(await page.evaluate(()=>[...Object.keys(localStorage),...Object.keys(sessionStorage)].filter(k=>k!=='rose_admin_signout_v1')),[]); // PR #21 leaves a sign-out marker
 await new Promise(r=>setTimeout(r,300));assert.equal(s.rows.get(sha(g)).status,'uploading');
 // Signing back in and choosing the same image finishes it.
 await signIn();await page.locator('#workspace').waitFor();await page.locator('#photos').setInputFiles([file('again.jpg',g)]);await summary('1 ready');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 await page.locator('#start').click();await status('Upload finished.');assert.equal(s.rows.get(sha(g)).status,'pending');

 // Signing out in another tab clears this one.
 const other=await ctx.newPage();await other.goto(url);await other.locator('#workspace').waitFor();await other.locator('#logout').click();await page.locator('#auth').waitFor();assert.equal(await page.locator('#list article').count(),0);
 assert(!/IMG_|Private|trip|copy|\.HEIC/.test(s.log.join('\n')),'file name in a URL');
 assert(consoles.every(t=>/Failed to load resource/.test(t)&&!/IMG_|Private|trip/.test(t)),consoles.join('\n'));assert.deepEqual(errors,[]);assert.deepEqual(stray,[]);
 console.log('PASS '+width+'px: admin gate, HEIC/JPEG/PNG byte-identical upload, duplicates, retry, lost response, expired token, resume, ZIP, hostile ZIP, sign-out clearing, no names in URLs, no overflow');
 }finally{await ctx.close();s.server.closeAllConnections();s.server.close()}
}
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});try{await Promise.all([...[390,1440].map(w=>run(browser,w)),edges(browser)])}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
