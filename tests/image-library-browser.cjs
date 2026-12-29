// The upload and library pages in Chromium against the real SQL: every call runs in a disposable local PostgreSQL as
// the signed-in role, so row rules, storage rules and functions decide. Auth and Storage are simulated. Made-up
// pictures only. PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres node tests/image-library-browser.cjs
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFile,execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {png,heif,zip}=require('./bulk-fixtures.cjs'),root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'},sha=b=>createHash('sha256').update(b).digest('hex');
if(!['127.0.0.1','localhost'].includes(process.env.PGHOST||'127.0.0.1'))throw Error('Local database only');
const env={...process.env,PGHOST:process.env.PGHOST||'127.0.0.1',PGUSER:process.env.PGUSER||'postgres',PGOPTIONS:'-c client_min_messages=warning'},admins={one:'00000000-0000-4000-8000-00000000ad01',two:'00000000-0000-4000-8000-00000000ad02',stranger:'00000000-0000-4000-8000-00000000beef'};
const psql=(db,args,input,options)=>execFileSync('psql',['-X','-q','-At','-v','ON_ERROR_STOP=1','-d',db,...args],{env:{...env,...options},input,encoding:'utf8',cwd:root,maxBuffer:1e8});
function setup(db){
 execFileSync('createdb',[db],{env});const owner={PGOPTIONS:env.PGOPTIONS+' -c role=rose_test_owner -c request.jwt.claim.sub='+admins.one},own=(...f)=>f.forEach(n=>psql(db,['-f','database/'+n+'.sql'],'',owner));
 psql(db,['-f','tests/db/supabase-stub.sql','-f','tests/db/release-roles.sql']);own('admin_catalog','scalable_catalog','scalable_catalog_readonly');psql(db,['-1','-f','database/catalog_stored_search.sql'],'',owner);
 own('executive_agent','executive_agent_assets','executive_agent_mobile_capture','executive_publication_gate','executive_publication_release','private_image_intake','private_image_library');
}
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
function backend(db){
 const s={files:new Map(),log:[],fail:{}};
 // One request, one transaction, as PostgREST does it.
 const sql=(who,text)=>new Promise((yes,no)=>{const p=execFile('psql',['-X','-q','-At','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-d',db],{env,maxBuffer:1e8},(e,out,err)=>e?no(Object.assign(Error((/ERROR:\s+\w+: (.*)/.exec(err)||[])[1]||err),{code:(/ERROR:\s+(\w+):/.exec(err)||[])[1]})):yes(out.trim()));
  p.stdin.end('set session authorization authenticator; begin; set local role authenticated; select set_config(\'request.jwt.claim.sub\','+lit(admins[who]||'')+',true) \\g /dev/null\n'+text+';\ncommit;')});
 s.sql=sql;
 const value=(k,v)=>v===null?'null':['p_ids','p_live','p_hashes'].includes(k)?lit('{'+v.join()+'}'):typeof v==='object'?lit(JSON.stringify(v))+'::jsonb':typeof v==='number'?v:lit(v);
 s.server=http.createServer((req,res)=>{const chunks=[];req.on('data',c=>chunks.push(c));req.on('end',async()=>{
  const body=Buffer.concat(chunks),url=new URL(req.url,'http://x'),p=url.pathname,json=(d,c=200)=>{res.writeHead(c,{'content-type':'application/json'});res.end(JSON.stringify(d))};
  try{
  if(p==='/rose-supabase.js'){res.setHeader('content-type','text/javascript');return res.end('window.ROSE_SUPABASE={url:location.origin,key:"fixture"}')}
  if(!/^\/(auth|rest|storage)\//.test(p)){const f=path.join(root,p);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');return res.end(fs.readFileSync(f))}
  s.log.push(req.method+' '+req.url+' '+(/^\/rest/.test(p)?body:''));
  if(p==='/auth/v1/token'){const who=JSON.parse(body).email.split('@')[0];return json({access_token:who+'.'+Buffer.from(JSON.stringify({sub:admins[who]})).toString('base64url')+'.x',refresh_token:'r',expires_in:3600})}
  const who=/^Bearer (\w+)\./.exec(req.headers.authorization||'')?.[1];if(!who)return json({message:'no token'},401);
  if(p==='/auth/v1/user')return json({id:admins[who]});if(p==='/auth/v1/logout')return json({});
  if(p==='/rest/v1/shop_admins')return json(JSON.parse(await sql(who,"select coalesce(jsonb_agg(to_jsonb(a)),'[]') from public.shop_admins a where user_id="+lit(admins[who]))));
  const rpc=p.split('/rpc/')[1];
  if(rpc){if(s.silent===rpc){s.waiting=true;return}if(s.fail[rpc]>0){s.fail[rpc]--;return json({message:'busy'},503)}
   assert(/^rose_private_image_\w+$/.test(rpc));const call='public.'+rpc+'('+Object.entries(JSON.parse(body)).map(([k,v])=>k+'=>'+value(k,v)).join()+')';
   return json(JSON.parse(await sql(who,/lookup|leftovers/.test(rpc)?"select coalesce(jsonb_agg(to_jsonb(t)),'[]') from "+call+' t':'select to_jsonb('+call+')')||'null'));}
  const [,,,,auth,...rest]=p.split('/'),[bucket,...name]=auth==='authenticated'?rest:[auth,...rest],key=name.join('/'),where='bucket_id='+lit(bucket)+' and name='+lit(key);
  if(req.method==='GET'){const n=await sql(who,'select count(*) from storage.objects where '+where);if(n!=='1')return json({statusCode:'404',message:'Object not found'},400);const f=s.files.get(bucket+'/'+key);res.setHeader('content-type',f.type);return res.end(f.body)}
  if(req.method==='POST'){await sql(who,'insert into storage.objects(bucket_id,name,metadata) values('+[bucket,key,JSON.stringify({eTag:'"'+createHash('md5').update(body).digest('hex')+'"',size:body.length,mimetype:req.headers['content-type']})].map(lit)+')');s.files.set(bucket+'/'+key,{body,type:req.headers['content-type']});return json({Key:key})}
  if(req.method==='DELETE'){if(s.fail.delete>0){s.fail.delete--;return json({message:'busy'},503)}const n=await sql(who,'with d as (delete from storage.objects where '+where+' returning 1) select count(*) from d');if(n!=='1')return json({statusCode:'403',error:'Unauthorized',message:'Access denied'},400);s.files.delete(bucket+'/'+key);return json({})}
  json({message:'Unexpected '+p},404);
  }catch(e){json({message:e.message,code:e.code},/row-level/.test(e.message)?403:400)}
 })});return s;
}
async function run(browser,width,shots){
 const db='rose_exec_test_'+process.pid+'_pages_'+width;setup(db);const s=backend(db);await new Promise(r=>s.server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+s.server.address().port;
 const ctx=await browser.newContext({viewport:{width,height:900}});ctx.setDefaultTimeout(15000);const stray=[],errors=[];await ctx.route('**/*',r=>{const u=r.request().url();if(u.startsWith(origin+'/')||/^(blob|data):/.test(u))return r.continue();stray.push(u);return r.abort()});
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));let answer=true;const asked=[];page.on('dialog',d=>{asked.push(d.message());return answer?d.accept():d.dismiss()});
 const file=(name,buffer)=>({name,mimeType:'',buffer}),q=t=>psql(db,['-c',t]).trim(),status=t=>page.locator('#status',{hasText:t}).waitFor().catch(async()=>{throw Error('Expected "'+t+'", saw "'+await page.locator('#status').textContent()+'"')}),summary=t=>page.locator('#summary').getByText(t,{exact:true}).waitFor().catch(async()=>{throw Error('Expected "'+t+'", saw "'+await page.locator('#summary').textContent()+'"')});
 const signIn=async who=>{await page.fill('#email',who+'@example.com');await page.fill('#password','x');await page.keyboard.press('Enter')},shot=async n=>{if(shots)await page.screenshot({path:path.join(shots,n+'-'+width+'.png'),fullPage:true})},fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'page is too wide');
 try{
 // Previews only: the photo itself never leaves the browser.
 await page.goto(origin+'/bulk-upload.html');await page.locator('#auth').waitFor();await signIn('one');await page.getByText('Originals stay where you keep them now.').waitFor();
 // A real JPEG with a made-up location block, wider than a preview.
 const photo=Buffer.from(await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=1600;c.height=800;const g=c.getContext('2d'),x=g.createLinearGradient(0,0,1600,800);x.addColorStop(0,'#c8567a');x.addColorStop(1,'#2d6f8f');g.fillStyle=x;g.fillRect(0,0,1600,800);return [...new Uint8Array(await (await new Promise(r=>c.toBlob(r,'image/jpeg',.9))).arrayBuffer())]})),secret=Buffer.from('Exif\0\0MADE-UP-LOCATION'),marked=Buffer.concat([photo.subarray(0,2),Buffer.from([0xff,0xe1,0,secret.length+2]),secret,photo.subarray(2)]);
 const a=png(1,120),b=png(2,130),c=png(3,140),archive=zip([{name:'x/first.png',data:a},{name:'x/marked.jpg',data:marked},{name:'x/first copy.png',data:a},{name:'x/IMG_5.MOV',data:Buffer.from('film')},{name:'x/IMG_6.HEIC',data:heif()},{name:'x/note.txt',data:Buffer.from('x')}]);
 await page.locator('#archive').setInputFiles(file('download.zip',archive));await status('1 video set aside');await summary('3 ready · 1 duplicate · 1 set aside · 1 not accepted');
 await page.fill('#label','see icloud.com/sharedalbum/#B0SECRET');await page.click('#start');await status('Remove the private photo link');await page.fill('#label','Synthetic shoot');await page.click('#start');
 await status('1 could not be uploaded');await page.getByText('HEIC photos need Safari').waitFor();await summary('1 duplicate · 2 saved · 1 failed · 1 set aside · 1 not accepted');await shot('upload');await fits();
 assert.equal(s.files.size,2);for(const [k,f] of s.files){assert.match(k,/^rose-private-originals\/previews\//);assert.equal(f.type,'image/jpeg');assert(!f.body.includes('MADE-UP-LOCATION'),'location kept in a preview')}
 const kept=s.files.get('rose-private-originals/previews/'+sha(marked).slice(0,2)+'/'+sha(marked)+'.jpg').body,box=await page.evaluate(async d=>{const i=await createImageBitmap(await (await fetch(d)).blob());return [i.width,i.height]},'data:image/jpeg;base64,'+kept.toString('base64'));assert.deepEqual(box,[1024,512]);
 // The same photo in a later import is counted there and stored once, also when nothing is left to upload.
 await page.click('#clear');await page.fill('#label','Second import');await page.locator('#photos').setInputFiles([file('again.png',a),file('clip.mp4',Buffer.from('film'))]);await summary('1 duplicate · 1 set aside');await page.getByRole('button',{name:'Save batch list'}).click();await status('Batch list saved.');
 await page.click('#clear');await page.locator('#photos').setInputFiles([file('b.png',b),file('c.png',c)]);await summary('2 ready');await page.click('#start');await status('Upload finished.');
 assert.equal(q("select count(*) from rose_private_images where status='pending'"),'4');assert(!s.log.some(l=>/SECRET|sharedalbum/i.test(l)),'album link sent');

 // Library: counts, thumbnails, duplicates, filters.
 await page.goto(origin+'/image-library.html');await status('Ready.');const cards=page.locator('.photo');assert.equal(await cards.count(),4);
 await page.getByText('6 files · 2 saved · 1 duplicate · 2 set aside · 1 not saved').waitFor();await page.getByText('2 files · 0 saved · 1 duplicate · 1 set aside').waitFor();
 await page.locator('.batch',{hasText:'Synthetic shoot'}).locator('summary').click();await page.getByText('IMG_5.MOV · Video, not imported').waitFor();
 const card=name=>page.locator('.photo',{hasText:name}),pick=name=>card(name).locator('input').check(),none=async()=>{if(await page.locator('#select-none').isEnabled())await page.click('#select-none')};
 await card('first.png').scrollIntoViewIfNeeded();await card('first.png').locator('img').waitFor();await card('first.png').getByText('Also imported as first copy.png in Synthetic shoot, again.png in Second import').waitFor();
 // Folded on a phone, so that the photos come first.
 const folded=page.locator('#filter-box');assert.equal(await folded.evaluate(d=>d.open),width>540);if(width<=540)await folded.locator('summary').click();
 await page.check('[data-filter=duplicate]');await page.getByText('1 to 1 of 1 photos').waitFor();assert.equal(await folded.locator('summary').innerText(),'Filters (1 on)');await page.click('#filters button');await page.getByText('1 to 4 of 4 photos').waitFor();
 // Tags on several photos change only what is filled in.
 await page.click('#select-all');await page.fill('#tag-form [name=setting]','Studio');await page.fill('#tag-form [name=source]','https://www.icloud.com/sharedalbum/#B0SECRET');await page.click('#tag-form button');await status('Remove the private photo link');await page.fill('#tag-form [name=source]','Synthetic');await page.click('#tag-form button');await status('Saved on 4 photos.');
 assert.equal(q("select count(*) from rose_private_images where setting='Studio' and tag_source='Synthetic' and subject is null"),'4');assert(!s.log.some(l=>/SECRET/.test(l)));
 // Who is in it decides whether a photo can be a reference.
 await none();await pick('first.png');await page.locator('#large').waitFor();const create=page.getByRole('button',{name:'Create private reference'}),subject=page.locator('#tag-form [name=subject]'),save=async v=>{await subject.selectOption(v);await page.click('#tag-form button');await status('Saved on 1 photo.')};assert.equal(await page.inputValue('#tag-form [name=setting]'),'Studio');
 for(const v of ['child','other_people','unsure']){await save(v);assert(await create.isDisabled());assert.match(await page.textContent('#blocked'),/Not possible/)}
 await save('amanda_alone');assert(await create.isDisabled());await page.fill('#tag-form [name=permission]','Synthetic written permission for tests');await page.click('#tag-form button');await status('Saved on 1 photo.');assert(await create.isEnabled());assert.match(asked.at(-1),/1 photo was marked as a child or other people before.*recorded with your account/);assert.match(await page.textContent('#facts'),/Marks: A child on .* by you, Other people on .*Unsure on .*Amanda alone on/);assert.match(await page.textContent('#blocked'),/unchanged original.*where and when the photo was taken/);
 // The original is chosen again and must be the same file.
 await page.check('#promote-form [value=likeness]');await page.check('#promote-form [name=sure]');await page.locator('#promote-form [name=original]').setInputFiles(file('first.png',b));await create.click();await status('This is not the same file');assert.equal(q("select count(*) from storage.objects where bucket_id='rose-executive-assets'"),'0');
 // Refused by the database after the copy was sent: the copy is deleted again.
 q("update rose_private_images set subject='child' where original_name='first.png'");await page.locator('#promote-form [name=original]').setInputFiles(file('first.png',a));await create.click();await status('Only an image marked');assert.equal(q("select count(*) from storage.objects where bucket_id='rose-executive-assets'"),'0');q("update rose_private_images set subject='amanda_alone' where original_name='first.png'");
 s.fail.rose_private_image_promote=1;await create.click();await status('Private reference created.');const [ref]=[...s.files.keys()].filter(k=>k.startsWith('rose-executive-assets/'));assert(s.files.get(ref).body.equals(a),'reference is not the unchanged original');
 assert.equal(q('select count(*) from rose_exec_assets')+q('select count(*) from rose_private_image_references'),'11');await card('first.png').getByText('Likeness reference').waitFor();await shot('library');await fits();
 // Changing who is in it is refused while it is in use.
 await subject.selectOption('child');await page.click('#tag-form button');await status('Remove the reference before');
 const reads=()=>s.log.filter(l=>l.startsWith('GET /storage')).length;await page.fill('#tag-form [name=use]','Reference only');await subject.selectOption('amanda_alone');await card('c.png').scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelectorAll('.thumb img').length===4);const seen=reads();await page.click('#tag-form button');await status('Saved on 1 photo.');await page.waitForTimeout(300);assert.equal(reads(),seen,'photos downloaded again after saving a tag');assert.equal(await page.locator('.thumb img').count(),4);

 // A live campaign uses it: removal says so, needs a tick, takes it down and deletes the file.
 psql(db,[],`\\ir tests/db/gate-fixture.sql
 \\ir tests/db/release-fixture.sql
 insert into public.shopping_offers(name,category,url,image,description,status) values('PAGE QA','fashion','https://example.com/p','https://example.com/i.png','QA only','published');
 set session authorization authenticator; set role authenticated; select pg_temp.become('one');
 do $$ declare c uuid; a uuid; f text; begin c:=public.rose_exec_enqueue((select id from public.shopping_offers where name='PAGE QA')); perform public.rose_exec_tick(); f:='campaigns/'||c||'/'||gen_random_uuid()||'.png';
  insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',f,'{"eTag":"\\"${'a'.repeat(32)}\\"","size":68,"mimetype":"image/png"}');
  a:=public.rose_exec_register_asset(f,'campaign_image',c,(select asset_id from public.rose_private_image_references),'Synthetic artwork provenance'); perform public.rose_exec_set_image_type(a,'photo'); perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
  perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link'); perform pg_temp.review(c); perform pg_temp.publish(c); end $$;`);
 const live=()=>q("select public.rose_public_campaign(id) is not null from shopping_offers where name='PAGE QA'"),list=page.locator('#references'),remove=list.getByRole('button',{name:'Remove reference'});assert.equal(live(),'t');
 // The page has not heard of the campaign yet, so the database refuses and the page then shows it.
 await list.locator('input').first().fill('Synthetic permission withdrawn');await remove.click();await status('used by a live campaign: PAGE QA');assert.equal(live(),'t');await list.getByText('Take down from the website: PAGE QA').waitFor();await shot('remove');
 await list.locator('input').first().fill('Synthetic permission withdrawn');await remove.click();await page.waitForTimeout(100);assert.equal(live(),'t','removed without the tick');await list.locator('input[type=checkbox]').check();s.fail.delete=9;await remove.click();await status('1 campaign was taken down');assert.equal(live(),'f');s.fail.delete=0;
 await list.getByRole('button',{name:'Delete the leftover file'}).click();await status('File deleted.');assert(!s.files.has(ref));await list.getByText('Removed',{exact:true}).waitFor();assert.equal(await list.getByRole('button').count(),0);

 // A reference whose save is never confirmed leaves a listed copy: both replies lost, and a reload before the answer.
 const copies=body=>[...s.files].filter(([k,f])=>k.startsWith('rose-executive-assets/references/')&&f.body.equals(body)).length,make=async(name,body)=>{await none();await pick(name);await page.fill('#tag-form [name=pose]','try '+s.log.length);await subject.selectOption('amanda_alone');await page.fill('#tag-form [name=permission]','Synthetic written permission for tests');await page.click('#tag-form button');await status('Saved on 1 photo.');await page.check('#promote-form [value=pose]');await page.check('#promote-form [name=sure]');await page.locator('#promote-form [name=original]').setInputFiles(file(name,body));await create.click()};
 s.fail.rose_private_image_promote=2;await make('c.png',c);await status('It is not confirmed that the reference was saved');await page.getByText('1 full private copy made for a reference was never saved: c.png.').waitFor();assert.equal(copies(c),1);
 await page.click('#finish');await status('Private files deleted.');assert.equal(copies(c),0);assert.equal(await page.locator('#unfinished').isVisible(),false);
 s.silent='rose_private_image_promote';await make('c.png',c);while(!s.waiting)await new Promise(r=>setTimeout(r,20));await page.reload();s.silent=null;await status('Ready.');await page.getByText('Private copy left over').waitFor();assert.equal(copies(c),1);await shot('leftover');await fits();
 await page.click('#finish');await status('Private files deleted.');assert.equal(copies(c),0);await none();
 // Older references from Creative Production: only the same bytes count, not the same size.
 const direct=(n,body)=>{const p='references/00000000-0000-4000-8000-00000000000'+n+'.png';s.files.set('rose-executive-assets/'+p,{body,type:'image/png'});psql(db,['-c',"insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets','"+p+"','{\"size\":"+body.length+",\"mimetype\":\"image/png\"}'); insert into rose_exec_assets(object_path,kind,source_note) values('"+p+"','pose','Synthetic older direct reference "+n+"')"])};
 const near=Buffer.from(c);near[near.length-1]^=1;direct(1,c);direct(2,near);await pick('c.png');await subject.selectOption('unsure');await page.click('#tag-form button');await status('Saved on 1 photo.');await page.getByText('Marked: Unsure').waitFor();
 const odd=page.locator('#older-list');assert.equal(await odd.locator('article').count(),1);await shot('older');await fits();await odd.locator('input').fill('Synthetic: should not be used');await odd.getByRole('button').click();await status('Reference removed.');assert.equal(copies(c),0);assert.equal(copies(near),1);assert.equal(await page.locator('#older').isVisible(),false);await none();
 // What the page says when a picture cannot be made smaller.
 const says=await page.evaluate(async()=>{const P=window.RoseImagePreview,m=async b=>P.jpeg(b,{edge:10}).then(()=>'',e=>e.message),bad=await m(new Blob([new Uint8Array(64)])),heic=await m(new Blob(['\0\0\0\x18ftypheic'])),real=HTMLCanvasElement.prototype.toBlob,c=document.createElement('canvas');c.width=c.height=20;const b=await new Promise(r=>c.toBlob(r));HTMLCanvasElement.prototype.toBlob=f=>f(null);const big=await m(b);HTMLCanvasElement.prototype.toBlob=real;return [bad,heic,big]});
 assert.match(says[0],/damaged, or too large/);assert.match(says[1],/HEIC photos need Safari/);assert.match(says[2],/20 × 20 pixels, is too large/);assert(!/HEIC/.test(says[0]+says[2]));

 // Setting a photo aside, then the other choice: unchanged originals on the website.
 await none();await pick('b.png');await page.fill('#reject-form [name=note]','Synthetic: blurred');await page.locator('#reject-form button').click();await status('Set aside.');assert(await create.isDisabled());
 // An import without pictures needs no preview, so HEIC works in any browser, and nothing is stored.
 const held=()=>[...s.files.keys()].filter(k=>k.startsWith('rose-private-originals/')).length,atRest=held();await page.goto(origin+'/bulk-upload.html');await page.locator('#plain-text',{hasText:'Do not save previews for this batch'}).waitFor();
 const p1=png(21,150),p2=heif('heic',['heic'],22);await page.check('#plain');await page.locator('#photos').setInputFiles([file('plain.png',p1),file('plain.heic',p2)]);await summary('2 ready');await page.click('#start');await status('Upload finished.');await summary('2 saved');assert.equal(held(),atRest);assert.equal(q("select count(*) from rose_private_images where store='none' and status='pending'"),'2');
 await page.click('#clear');assert.equal(await page.isChecked('#plain'),false);
 await page.goto(origin+'/image-library.html');await status('Ready.');await card('plain.heic').getByText('No picture kept').waitFor();await pick('plain.heic');assert.equal(await page.locator('#delete-preview').isVisible(),false);assert(/No picture is stored/.test(await page.textContent('#facts')));await none();

 // Marking a child or other people offers to delete the picture, and does nothing by itself.
 await pick('marked.jpg');await save('child');await page.getByText('You marked a child. Delete the stored picture of 1 photo now?').waitFor();assert.equal(held(),atRest);await shot('offer');await fits();await page.click('#offer-no');await status('The picture stays.');assert.equal(held(),atRest);await none();
 await pick('c.png');await save('other_people');await page.click('#offer-yes');await status('Stored picture deleted.');assert.equal(held(),atRest-1);await card('c.png').getByText('No picture kept').waitFor();await card('c.png').getByText('Other people').waitFor();assert.equal(await page.locator('#offer').isVisible(),false);await none();

 // Permanent deletion: asks first, survives a failure and a reload, and leaves only the mark.
 await pick('first.png');await pick('marked.jpg');answer=false;await page.click('#delete');assert.match(asked.at(-1),/Permanently delete 2 photos.*cannot be undone.*Your own originals.*not touched.*later import asks/);assert.match(await page.textContent('#remove'),/never the permission written here/);assert(!/unchanged original/.test(asked.at(-1)));answer=true;assert.equal(q("select count(*) from rose_private_image_deletions"),'0');
 s.fail.delete=1;await page.click('#delete');await status('The deletion is not finished.');await page.locator('#unfinished').waitFor();assert.equal(await card('first.png').count(),0);await shot('unfinished');await fits();
 await page.reload();await status('Ready.');await page.getByText('Stopped before every private file was deleted: first.png, marked.jpg.').or(page.getByText('Stopped before every private file was deleted: marked.jpg, first.png.')).waitFor();await page.click('#finish');await status('Private files deleted.');
 assert.equal(await page.locator('#unfinished').isVisible(),false);for(const x of [a,marked])assert(![...s.files.keys()].some(k=>k.includes(sha(x))),'file kept');
 assert.equal(q("select count(*) from rose_private_image_deletions"),'2');assert.equal(q("select count(*) from rose_private_images where original_name in ('first.png','marked.jpg')"),'0');assert.equal(await list.getByText('first.png').count(),0);await page.getByText('6 files · 0 saved · 1 duplicate · 2 set aside · 2 deleted · 1 not saved').waitFor();
 assert.equal(await page.getByText('IMG_5.MOV').count(),0,'name of a skipped file kept');await page.locator('.batch',{hasText:'Second import'}).getByRole('button',{name:'Remove file names'}).click();await status('File names removed.');assert.equal(q("select count(*) from rose_private_image_batches where duplicates::text||aside::text ~ 'clip|again.png'"),'0');
 // Deleting a photo whose reference was interrupted deletes that full copy too, and an older identical reference blocks it.
 s.waiting=false;s.silent='rose_private_image_promote';await make('plain.png',p1);while(!s.waiting)await new Promise(r=>setTimeout(r,20));await page.reload();s.silent=null;await status('Ready.');assert.equal(copies(p1),1);
 direct(3,p1);await pick('plain.png');await page.click('#delete');await status('is also a reference made in Creative Production');await list.locator('article',{hasText:'plain.png'}).locator('input').fill('Synthetic: photo will be deleted');await list.locator('article',{hasText:'plain.png'}).getByRole('button').click();await status('Reference removed.');
 if(!await card('plain.png').locator('input').isChecked())await pick('plain.png');await page.click('#delete');await status('1 photo deleted.');assert.equal(copies(p1),0);assert.equal(await page.locator('#unfinished').isVisible(),false);
 // A later import does not bring it back unless asked.
 await page.goto(origin+'/bulk-upload.html');await page.locator('#photos').setInputFiles([file('holiday.png',a),file('other.jpg',marked)]);await summary('2 deleted earlier');await page.getByRole('button',{name:'Save batch list'}).click();await status('Batch list saved.');assert.equal(q("select count(*) from rose_private_image_batches where aside::text ~ 'holiday|other.jpg'"),'0');
 await page.locator('#list article',{hasText:'holiday.png'}).getByRole('button',{name:'Import again'}).click();await summary('1 ready · 1 deleted earlier');await shot('again');await fits();await page.click('#start');await status('Upload finished.');await summary('1 saved · 1 deleted earlier');assert.equal(q("select count(*) from rose_private_image_deletions"),'2');

 q("update rose_private_image_settings set store='website'");await page.goto(origin+'/bulk-upload.html');await page.getByText('Files are uploaded unchanged').waitFor();await page.locator('#plain-text',{hasText:'Do not save the photos of this batch'}).waitFor();const h=heif('heic',['heic'],9),d=png(8,160);await page.locator('#photos').setInputFiles([file('d.png',d),file('h.heic',h),file('gone.heic',heif())]);await summary('3 ready');await page.click('#start');await status('Upload finished.');assert(s.files.get('rose-private-originals/originals/'+sha(d).slice(0,2)+'/'+sha(d)+'.png').body.equals(d));
 await page.goto(origin+'/image-library.html');await status('Ready.');await card('d.png').scrollIntoViewIfNeeded();await card('d.png').locator('img').waitFor();await card('h.heic').scrollIntoViewIfNeeded();await card('h.heic').getByText('HEIC photo. This browser cannot show it; open this page in Safari.').waitFor();
 await pick('d.png');const [got]=await Promise.all([page.waitForEvent('download'),page.click('#download')]);assert(fs.readFileSync(await got.path()).equals(d));await status('Downloaded.');
 await subject.selectOption('amanda_alone');await page.fill('#tag-form [name=permission]','Synthetic written permission for tests');await page.click('#tag-form button');await status('Saved on 1 photo.');await page.check('#promote-form [value=pose]');await page.check('#promote-form [name=sure]');await create.click();await status('Private reference created.');assert([...s.files].some(([k,f])=>k.startsWith('rose-executive-assets/references/')&&f.body.equals(d)));

 // Leaving: sign-out here or in another tab clears photos and names; a stranger sees nothing.
 const other=await ctx.newPage();await other.goto(origin+'/image-library.html');await other.locator('#workspace').waitFor();await other.click('#logout');await page.locator('#auth').waitFor();
 for(const t of [page,other]){assert.equal(await t.locator('.photo,.batch,#references article').count(),0);assert(!/d\.png|Synthetic/.test(await t.evaluate(()=>document.querySelector('main').textContent+[...document.querySelectorAll('input,textarea,select')].map(n=>n.value).join())));assert.equal(await t.locator('img[src]').count(),0)}
 const quiet=s.log.length;await page.waitForTimeout(300);assert.equal(s.log.length,quiet,'the locked page keeps asking the server');
 await signIn('stranger');await status('Administrator access required');assert.equal(await page.locator('#workspace').isVisible(),false);await signIn('two');await status('Signed in.');assert.equal(await cards.count(),7);
 // A website original: the question says that copy goes too.
 await pick('h.heic');await page.click('#delete');assert.match(asked.at(-1),/unchanged original/);await status('1 photo deleted.');assert(![...s.files.keys()].some(k=>k.includes(sha(h))));
 assert.deepEqual(errors,[]);assert.deepEqual(stray,[]);
 console.log('PASS '+width+'px on real SQL: preview-only import without location data, videos set aside, duplicates across imports, album link refused, HEIC notice, tags, who can be a reference, wrong file, refused and retried saves, live take-down with a tick, leftover file, originals on the website, download, import without pictures, offered and permanent deletion, resume after a failure, importing again, copies of interrupted references, older references, file names removed, history of marks, sign-out, access');
 }catch(e){if(shots)await page.screenshot({path:path.join(shots,'failure-'+width+'.png'),fullPage:true});throw e}
 finally{await ctx.close();s.server.closeAllConnections();s.server.close();execFileSync('dropdb',['--force',db],{env})}
}
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});try{for(const w of [390,1440])await run(browser,w,process.env.SHOTS)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
