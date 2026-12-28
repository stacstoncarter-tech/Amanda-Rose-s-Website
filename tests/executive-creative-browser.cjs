const {launch,fileList,variant,noPeople}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/executive-creative.html';const browser=await launch();try{
for(const width of [390,1440]){
 const ctx=await browser.newContext({viewport:{width,height:900},acceptDownloads:true});const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 // Everything the page logs or sends, so a refused album link can be shown to appear in neither.
 const logs=[],sent=[];page.on('console',m=>logs.push(m.text()));page.on('request',r=>sent.push(r.url()+' '+(r.postData()||'')));
 const id='123e4567-e89b-12d3-a456-426614174000',cid='123e4567-e89b-12d3-a456-426614174001',rev='2026-12-20T12:00:00Z',assets=[],objects=new Map(),calls=[],typed=[];
 const campaigns=[{id:cid,product:{name:'QA Blazer Dress',url:'https://example.com/test',source_updated_at:rev},status:'blocked'}],tasks=[{campaign_id:cid,kind:'creative',status:'done',output:{shots:['Full look','Detail','Lifestyle']}},{campaign_id:cid,kind:'affiliate',status:'blocked'},{campaign_id:cid,kind:'image',status:'blocked'},{campaign_id:cid,kind:'quality',status:'blocked',reason:'Requires documented review'},{campaign_id:cid,kind:'distribution',status:'blocked'}],faults={},hit=name=>{const f=faults[name];if(!f?.length)return null;return f.shift()};
 await page.route('https://project.supabase.invalid/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,method=req.method();
  const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  const ok=(value,status=200)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(value)});
  if(method==='OPTIONS')return ok(null);
  if(p==='/auth/v1/token')return ok({access_token:'test-token',refresh_token:'test-refresh',expires_in:3600});
  assert.equal(req.headers().authorization,'Bearer test-token');
  if(p==='/auth/v1/user')return ok({id});
  if(p==='/auth/v1/logout')return ok({});
  if(p.endsWith('/shop_admins'))return ok([{user_id:id}]);
  if(p.endsWith('/rose_exec_campaigns'))return ok(campaigns);
  if(p.endsWith('/rose_exec_tasks')){const kind=new URL(req.url()).searchParams.get('kind');return ok(tasks.filter(t=>!kind||'eq.'+t.kind===kind))}
  if(p.endsWith('/rose_exec_publication_queue')){assert.deepEqual(req.postDataJSON(),{p_campaigns:[cid]});return ok([{campaign_id:cid,ready:false,approved:false,state:'incomplete',missing:[]}])}
  if(p.endsWith('/rose_exec_assets')){const old=noPeople(new URL(req.url()));if(old)return ok(old,400)}if(p.endsWith('/rose_exec_assets'))return ok(assets);
  if(p==='/storage/v1/object/list/rose-executive-assets')return ok(fileList(objects));
  if(p.startsWith('/storage/v1/object/rose-executive-assets/')&&method==='DELETE'){const name=decodeURIComponent(p.split('/rose-executive-assets/')[1]);assert(!assets.some(a=>a.object_path===name));objects.delete(name);calls.push('orphan-delete');return ok({message:'Successfully deleted'})}
  if(p.startsWith('/storage/v1/object/rose-executive-assets/')&&method==='POST'){
   assert.equal(req.headers()['content-type'],'image/png');assert.equal(req.headers()['x-upsert'],'false');
   const name=decodeURIComponent(p.split('/rose-executive-assets/')[1]),f=hit('put');
   if(objects.has(name))return ok({statusCode:'409',error:'Duplicate',message:'The resource already exists'},400);
   if(f==='down')return route.abort('failed');
   objects.set(name,req.postDataBuffer());calls.push('binary-upload');if(f==='lost')return route.abort('failed');return ok({Key:name});
  }
  if(p.startsWith('/storage/v1/object/authenticated/rose-executive-assets/')){
   const name=decodeURIComponent(p.split('/rose-executive-assets/')[1]);assert(objects.has(name));return route.fulfill({status:200,contentType:'image/png',headers:cors,body:objects.get(name)});
  }
  const none=require('./executive-no-library.cjs')(new URL(req.url()));if(none)return ok(none,404);
  if(p.endsWith('/rose_exec_register_asset')){
   const b=req.postDataJSON(),f=hit('register');if(f==='down')return ok({message:'unavailable'},503);if(f==='reject')return ok({message:'Catalog revision changed; refresh the campaign before adding evidence'},400);assert(objects.has(b.p_path));const known=assets.find(a=>a.object_path===b.p_path);if(known)return ok(known.id);const a={id:String(assets.length+1),object_path:b.p_path,kind:b.p_kind,campaign_id:b.p_campaign,reference_id:b.p_reference,source_revision:b.p_campaign?rev:null,source_note:b.p_note,created_at:rev};assets.push(a);if(f==='lost')return route.abort('failed');return ok(a.id);
  }
  if(p.endsWith('/rose_exec_set_image_type')){const b=req.postDataJSON(),f=hit('type');if(f==='down')return ok({message:'unavailable'},503);if(f==='missing')return ok({code:'PGRST202',message:'Could not find the function'},404);const a=assets.find(a=>a.id===b.p_asset);assert.equal(a.kind,'campaign_image');a.image_type=b.p_type;typed.push(b.p_type);if(f==='lost')return route.abort('failed');return ok(b.p_type)}
  if(p.endsWith('/rose_exec_attach_asset')){const b=req.postDataJSON();assert.equal(b.p_campaign,cid);if(hit('attach')==='reject')return ok({message:'Catalog revision changed; refresh the campaign before adding evidence'},400);assert.equal(b.p_asset,'2');assert(b.p_evidence.length>=20);tasks[2].status='done';tasks[2].output={asset_id:b.p_asset,evidence:b.p_evidence};calls.push('attach-image');if(hit('attach-reply')==='lost')return route.abort('failed');return ok(null)}
  if(p.endsWith('/rose_exec_attach_affiliate')){const b=req.postDataJSON();assert.equal(b.p_campaign,cid);assert.equal(b.p_url,'https://go.shopmy.us/p/TEST-FIXTURE');tasks[1].status='done';tasks[1].output={url:b.p_url,evidence:b.p_evidence};calls.push('attach-affiliate');return ok(null)}
  return ok({message:'Unexpected mocked request '+p},404);
 });
 await page.goto(url);assert.equal(await page.locator('#workspace').isVisible(),false);
 assert.equal(await page.locator('#password').isVisible(),false);await page.locator('#password-access summary').click();
 await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('test-only');await page.locator('#login button').click();await page.getByText('QA Blazer Dress',{exact:true}).last().waitFor();
 assert(await page.locator('#image-form button').isDisabled());
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=20;c.height=20;const x=c.getContext('2d');x.fillStyle='red';x.fillRect(0,0,20,20);return c.toDataURL('image/png').split(',')[1]});
 const file={name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
 const art={...file,buffer:variant(file.buffer,'artwork')};
 const status=t=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t,{timeout:8000}).catch(async()=>{throw Error('Expected status "'+t+'", saw "'+await page.locator('#status').textContent()+'"')});
 await page.locator('#reference-file').setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('not an image')});await page.locator('#reference-note').fill('Synthetic image authorization for test only');await page.locator('#reference-confirm').check();await page.locator('#reference-form button').click();await status('“broken.png” was not saved: the image is damaged');assert.equal(calls.length,0);assert.equal(await page.locator('#reference-note').inputValue(),'Synthetic image authorization for test only');
 // A shared-album link in a note is refused before anything is uploaded.
 await page.locator('#reference-file').setInputFiles(file);await page.locator('#reference-note').fill('Synthetic note https://www.icloud.com/sharedalbum/#FAKE');await page.locator('#reference-confirm').check();await page.locator('#reference-form button').click();await status('Remove the private photo link');assert.equal(objects.size,0);assert.equal(assets.length,0);
 // iCloud file links are refused too. An iCloud email address is not a link and saves below.
 await page.locator('#reference-file').setInputFiles(file);await page.locator('#reference-note').fill('Synthetic note https://cvws.icloud-content.com/B/BEARERFAKE/IMG.JPG');await page.locator('#reference-confirm').check();await page.evaluate(()=>document.querySelector('#status').textContent='');await page.locator('#reference-form button').click();await status('Remove the private photo link');assert.equal(calls.length,0);
 // Lost upload reply and lost registration reply must still end as one object and one record.
 faults.put=['lost'];faults.register=['lost'];
 await page.locator('#reference-file').setInputFiles(file);await page.locator('#reference-note').fill('Synthetic image authorization from owner@icloud.com');await page.locator('#reference-confirm').check();await page.locator('#reference-form button').click();
 await page.locator('#references article').waitFor();assert.equal(calls.length,1);assert.equal(objects.size,1);assert.equal(assets.length,1);
 await page.check('#people [value=amanda]');await page.check('#child [value=no]');await page.selectOption('#likeness','1');await page.locator('#image-file').setInputFiles(art);await page.locator('#image-note').fill('Synthetic image exported for test only');
 // There is no default type, and nothing is sent without one.
 assert.equal(await page.locator('#image-type input:checked').count(),0);assert.match(await page.locator('#image-type').innerText(),/any part was made or changed with AI, choose AI/);await page.locator('#image-form button').click();assert.equal(calls.length,1);assert.equal(await page.locator('#image-type input:invalid').count(),3);await page.evaluate(()=>document.querySelector('#image-form').noValidate=true);await page.locator('#image-form button').click();await status('Choose how the image was made');assert.equal(calls.length,1);
 await page.check('#image-type [value=photo]');// Total outage: entries stay, and pressing save again resumes the same object.
 faults.register=['down','down'];await page.locator('#image-form button').click();await status('press save again to finish');assert.equal(await page.locator('#image-note').inputValue(),'Synthetic image exported for test only');assert.equal(assets.length,1);
 // Registered, but the type did not arrive: pressing save again records it without a second copy.
 faults.put=['down','down'];faults.type=['down','down'];await page.locator('#image-form button').click();await status('image type is not yet recorded');assert.equal(assets[1].image_type,undefined);assert.equal(await page.locator('#image-type input:checked').inputValue(),'photo');
 faults.type=['lost'];await page.locator('#image-form button').click();
 await status('Next: compare it with the product and attach it');await page.locator('#attach-form').waitFor();assert.equal(calls.length,2);assert.equal(objects.size,2);assert.equal(assets.length,2);assert.equal(tasks[2].status,'blocked');assert.equal(await page.locator('#handoff li').count(),6);assert.match(await page.locator('#next-step').textContent(),/caption|ShopMy/);
 // Definitive rejection removes the unregistered object.
 faults.put=[];faults.register=['reject'];await page.check('#people [value=amanda]');await page.check('#child [value=no]');await page.selectOption('#likeness','1');await page.locator('#image-file').setInputFiles(art);await page.locator('#image-note').fill('Synthetic rejected revision for test only');await page.check('#image-type [value=ai]');await page.locator('#image-form button').click();await status('unregistered upload was removed');assert.equal(objects.size,2);assert.deepEqual(calls.splice(2),['binary-upload','orphan-delete']);
 await page.locator('#artwork button').click();await status('Private image loaded');await page.waitForFunction(()=>document.querySelector('#preview').naturalWidth===20);
 assert.match(await page.locator('#artwork article').innerText(),/Image type: Real photo/);assert.match(await page.locator('#type-now').innerText(),/^Image type: Real photo/);assert.equal(await page.locator('#type-form input:checked').count(),0);
 // Artwork saved before types existed can be viewed but not attached until its type is recorded.
 assets[1].image_type=null;await page.locator('#refresh').click();await page.getByText('Image type not recorded').waitFor();await page.locator('#artwork button').click();await page.locator('#type-form').waitFor();assert.equal(await page.locator('#attach-form').isVisible(),false);assert.match(await page.locator('#type-now').innerText(),/not recorded/);
 faults.type=['missing'];await page.check('#type-form [value=photo]');await page.locator('#type-form button').click();await status('Could not find the function');typed.length=0;await page.locator('#type-form button').click();await status('Image type recorded');assert.deepEqual(typed,['photo']);
 await page.locator('#artwork button').click();await page.locator('#attach-form').waitFor();
 await page.locator('#image-evidence').fill('Synthetic check https://www.icloud.com/sharedalbum/#BEARERFAKE');await page.locator('#image-confirm').check();await page.locator('#attach-form button').click();await status('Remove the private photo link');assert.equal(tasks[2].status,'blocked');
 await page.locator('#image-evidence').fill('Synthetic checked image fidelity and likeness');await page.locator('#image-confirm').check();faults.attach=['reject'];await page.locator('#attach-form button').click();await status('product changed after this was prepared');assert.equal(tasks[2].status,'blocked');
 faults['attach-reply']=['lost'];await page.locator('#attach-form button').click();await page.waitForFunction(()=>document.querySelector('#brief').textContent.includes('Image: done'));
 assert.equal(await page.locator('#artwork article').getByText('Reviewed and attached').count(),1);await page.locator('#artwork button').click();await page.locator('#viewer').waitFor();assert.equal(await page.locator('#attach-form').isVisible(),false);
 const kept=assets[1].source_revision;assets[1].source_revision='2026-12-19T12:00:00Z';await page.locator('#refresh').click();await page.getByText('Stale product revision').waitFor();await page.locator('#artwork button').click();await page.locator('#viewer').waitFor();assert.equal(await page.locator('#attach-form').isVisible(),false);assets[1].source_revision=kept;await page.locator('#refresh').click();await page.getByText('Reviewed and attached').waitFor();
 if(process.env.SHOT_DIR)await page.screenshot({path:path.join(process.env.SHOT_DIR,'creative-'+width+'.png'),fullPage:true});
 for(const [url,note] of [['https://go.shopmy.us/p/TEST-FIXTURE','Synthetic record https://share.icloud.com/photos/BEARERFAKE'],['https://go.shopmy.us/p/x?u=https://www.icloud.com/sharedalbum/BEARERFAKE','Synthetic account attribution review only']]){
  await page.locator('#affiliate-url').fill(url);await page.locator('#affiliate-note').fill(note);await page.locator('#affiliate-confirm').check();await page.evaluate(()=>document.querySelector('#status').textContent='');await page.locator('#affiliate-form button').click();await status('Remove the private photo link');
 }
 await page.locator('#affiliate-url').fill('https://go.shopmy.us/p/TEST-FIXTURE');await page.locator('#affiliate-note').fill('Synthetic account attribution review only');await page.locator('#affiliate-confirm').check();await page.locator('#affiliate-form button').click();await page.waitForFunction(()=>document.querySelector('#brief').textContent.includes('ShopMy: done'));
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#packet').click()]);assert.equal(download.suggestedFilename(),'campaign-'+cid+'.json');
 assert.deepEqual(calls,['binary-upload','binary-upload','attach-image','attach-affiliate']);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);assert.deepEqual(errors,[]);
 assert(sent.length>0);assert(!sent.join(' ').includes('BEARERFAKE'),'album link was sent');assert(!logs.join(' ').includes('BEARERFAKE'),'album link was logged');
 assert(!(await page.evaluate(()=>[document.querySelector('#status').textContent,JSON.stringify(localStorage),JSON.stringify(sessionStorage)].join(' '))).includes('BEARERFAKE'),'album link was repeated or stored');
 await page.locator('#logout').click();await page.locator('#auth').waitFor({state:'visible'});assert.equal(await page.locator('#workspace').isVisible(),false);assert.equal(await page.locator('#preview').getAttribute('src'),null);
 console.log('PASS '+width+'px private intake, binary upload, preview, segregated review, affiliate evidence, production packet, logout and overflow');await ctx.close();
}
// Email-link sign-in through the real page, including the return visit from the email.
for(const width of [390,1440]){
 const ctx=await browser.newContext({viewport:{width,height:900}});const page=await ctx.newPage();let admin=false,down=false,challenge='',exchanges=0,privateReads=0;
 await page.route('https://project.supabase.invalid/**',async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname,cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
  const ok=(v,status=200)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(v)});
  if(req.method()==='OPTIONS')return ok(null);
  if(p==='/auth/v1/otp'){const b=req.postDataJSON();assert.equal(b.create_user,false);assert.equal(u.searchParams.get('redirect_to'),url);challenge=b.code_challenge;return ok({})}
  if(p==='/auth/v1/token'){const b=req.postDataJSON();exchanges++;if(require('node:crypto').createHash('sha256').update(b.code_verifier).digest('base64url')!==challenge)return ok({msg:'bad verifier'},400);return ok({access_token:'link-token',refresh_token:'r',expires_in:3600})}
  if(p==='/auth/v1/user')return down?ok({},503):ok({id:'u',email:'qa@example.com'});
  if(p.endsWith('/shop_admins'))return ok(admin?[{user_id:'u'}]:[]);
  privateReads++;return ok([]);
 });
 const settled=t=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t)&&document.querySelector('#mode').textContent!=='Checking access',t);
 const locked=async()=>{assert.equal(await page.locator('#workspace').isVisible(),false);assert.equal(await page.locator('#auth').isVisible(),true);assert.equal(privateReads,0);assert(!page.url().includes('code'))};
 const ask=async()=>{await page.locator('#link-email').fill('qa@example.com');await page.locator('#email-login button').click();await settled('check your email')};
 await page.goto(url+'?code=unsolicited');await settled('expired or opened');await locked();assert.equal(exchanges,0);
 await ask();await locked();
 await page.goto(url+'?code=not-admin');await settled('administrator access is not authorized');await locked();
 admin=true;await ask();await page.goto(url+'?code=approved');await page.locator('#workspace').waitFor();assert.equal(page.url(),url);await page.waitForLoadState('networkidle');
 down=true;privateReads=0;await page.reload();await settled('session was kept');await locked();
 down=false;await page.reload();await page.locator('#workspace').waitFor();await page.waitForLoadState('networkidle');
 admin=false;privateReads=0;await page.reload();await page.waitForFunction(()=>document.querySelector('#mode').textContent==='Sign in required');await locked();assert.equal(await page.evaluate(()=>localStorage.getItem('rose_admin_session_v1')),null);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 console.log('PASS '+width+'px email link: unsolicited and non-admin rejected, approved PKCE callback, outage keeps session but stays locked, revoked admin removed');await ctx.close();
}
// Editors keep their own token copy; renewal must go through the shared session, not race it.
for(const name of ['offer-editor.html','content-editor.html']){
 const ctx=await browser.newContext(),page=await ctx.newPage();let renewals=0,down=false,last='';await page.clock.install();
 await page.route('https://project.supabase.invalid/**',async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*'};
  const ok=(v,status=200)=>route.fulfill({status,contentType:'application/json',headers:{...cors,'content-range':'*/0'},body:JSON.stringify(v)});
  if(req.method()==='OPTIONS')return ok(null);
  if(p==='/auth/v1/token'){renewals++;return down?ok({},503):ok({msg:'refresh token already used'},400)}
  last=req.headers().authorization;if(p==='/auth/v1/user')return ok({id:'u',email:'qa@example.com'});
  if(p.endsWith('/shop_admins'))return ok([{user_id:'u'}]);return ok([]);
 });
 const store=token=>page.evaluate(token=>localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:token,refresh_token:'r',expires_at:Date.now()+3600000,email:'qa@example.com'})),token);
 const base=url.replace('executive-creative.html',name);await page.goto(base);await store('mine');await page.reload();await page.locator('#workspace').waitFor();
 await page.clock.fastForward(7200000);await store('other-tab');await page.locator('#refresh').click();
 for(let i=0;i<50&&last!=='Bearer other-tab';i++)await new Promise(r=>setTimeout(r,100));
 assert.equal(last,'Bearer other-tab');assert.equal(renewals,0);assert(await page.locator('#workspace').isVisible());
 await page.clock.fastForward(7200000);down=true;await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('session was kept'));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('rose_admin_session_v1')).access_token),'other-tab');
 console.log('PASS '+name+' adopts a session renewed in another tab and survives an outage');await ctx.close();
}
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);server.close();process.exitCode=1});
