'use strict';
// Part of image-faults.sh. See there.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawn,execFileSync}=require('node:child_process');
const {encode}=require('../../workers/image-generation/png.cjs'),root=path.resolve(__dirname,'../..'),[,,TEMPLATE,DB,OWNER]=process.argv;
const ADMIN='00000000-0000-4000-8000-00000000ad01',W='00000000-0000-4000-8000-0000000000e1',STRANGER='00000000-0000-4000-8000-00000000beef',NOTE='Synthetic fixture: rights checked for this test only',PRIVATE='rose-executive-assets';
const {db,as,lit,put,files}=require('./image-gateway.cjs')(DB,{});let passed=0,failed=0;
const run=(cmd,...a)=>execFileSync(cmd,a,{stdio:['ignore','pipe','pipe'],encoding:'utf8'}),fresh=()=>{run('dropdb','--if-exists','--force',DB);run('createdb','-T',TEMPLATE,DB)};
const ok=async(sql,who=ADMIN)=>{const r=await as(who,sql);assert(r.ok,r.message+' <- '+sql.slice(0,160));return r.value.split('\n').pop()};
const no=async(sql,like,who=ADMIN)=>{const r=await as(who,sql);assert(!r.ok,'accepted: '+sql.slice(0,160));assert.match(r.message,like)};
const count=(who,role)=>as(who,`select count(*) from storage.objects where bucket_id='${PRIVATE}'`,role).then(r=>r.ok?r.value:r.state);
// Every picture must also look different: the pages compare what pictures look like.
let shade=0;const art=()=>{const h=crypto.createHash('md5').update(String(++shade)).digest();return encode(64,64,(x,y)=>[h[(x>>4)+(y>>4)*4],h[15-(x>>4)-(y>>4)*4],x*4])},name=folder=>folder+'/'+crypto.randomUUID()+'.png';
const store=async(n,data=art())=>{files.set(n,data);await ok(put(n,data));return n},register=(n,kind,c,ref,note='Synthetic image for this test only')=>`select public.rose_exec_register_asset(${lit(n)},'${kind}',${lit(c)},${lit(ref)},${lit(note)})`;
const campaign=async title=>{const p=db(`insert into shopping_offers(name,category,url,image,description,status,catalog) values(${lit(title)},'home','https://shop.example.com/${crypto.randomUUID()}','https://example.com/i.png','Synthetic mug','published','{"brand":"Fixture Brand"}') returning id`);await ok(`select public.rose_exec_enqueue('${p}')`);await ok('select public.rose_exec_tick()');
 const c=db(`select id from rose_exec_campaigns where product_id='${p}'`);await ok(`select public.rose_exec_attach_affiliate('${c}','https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link')`);return {p,c}};

const correct=(id,change)=>`select public.rose_exec_correct_artwork(id,jsonb_build_object('note',source_note,'image_type',image_type,'people',people,'reference',reference_id),${lit(change)}) from public.rose_exec_assets where id='${id}'`;
// What administrators do, step by step, in the database. Each statement must also be quick.
async function people(s){
 assert(+await count(ADMIN)>=4,'private photos cannot be listed');assert.equal(await ok(`select count(*) from storage.objects where name=${lit(s.likenessPath)}`),'1');
 const ref=await ok(register(await store(name('references')),'likeness')),pose=await ok(register(await store(name('references')),'pose'));assert(ref&&pose);
 const a=await ok(register(await store(name('campaigns/'+s.c)),'campaign_image',s.c,ref));for(const type of ['photo','ai','layout'])assert.equal(await ok(`select public.rose_exec_set_image_type('${a}','${type}')`),type);
 await ok(`select public.rose_exec_attach_asset('${s.c}','${a}','Synthetic visual inspection only')`);await ok('select public.rose_exec_tick()');
 const fp=()=>ok(`select public.rose_exec_publication_status('${s.c}')->>'fingerprint'`);
 await ok(`select public.rose_exec_review_campaign('${s.c}','${await fp()}','approved','{"product_accuracy":true,"authorized_likeness":true,"image_type":true,"claims_and_disclosure":true,"affiliate_attribution":true}','Synthetic combined review evidence only')`);
 const plan=JSON.parse(await ok(`select public.rose_exec_release_prepare('${s.c}','${await fp()}')`));await ok(`insert into storage.objects(bucket_id,name,metadata) select 'rose-campaign-public',${lit(plan.public_path)},metadata from storage.objects where name=${lit(plan.source_path)}`);
 assert.equal(JSON.parse(await ok(`select public.rose_exec_release_publish('${plan.release_id}','${await fp()}')`)).state,'live');assert.equal(JSON.parse(await ok(`select public.rose_exec_release_takedown('${plan.release_id}')`)).state,'down');
 await ok(`set storage.allow_delete_query='true'; delete from storage.objects where bucket_id='rose-campaign-public' and name=${lit(plan.public_path)}`);assert.equal(db(`select count(*) from storage.objects where name=${lit(plan.public_path)}`),'0');
 // The lock limit of the queue's functions must not stay behind in the caller's transaction.
 assert.equal(await ok(`begin; set local lock_timeout='7s'; select count(*) from storage.objects; update storage.objects set metadata=metadata where false; select current_setting('lock_timeout')`),'7s');
 assert.equal(await ok(`begin; set local lock_timeout='7s'; ${register(await store(name('references')),'pose')}; select current_setting('lock_timeout')`),'7s');
}
// Nobody gains anything from a fault.
// reads: the queue can still tell which file the worker may use.
async function closed(s,healthy,reads){
 assert.equal(await count(null,'anon'),'0');assert.equal(await count(STRANGER),'0');assert.equal(await count(W),reads?'1':'0');
 for(const who of [STRANGER,W])for(const n of [name('references'),name('campaigns/'+s.c),name('generation-references')])await no(put(n,art()),/row-level security/,who);
 await no(put(s.path,art()),/row-level security/,STRANGER);if(!reads)await no(put(s.path,art()),/row-level security/,W);
 // A finished worker image keeps its type, and an unfinished one cannot be brought in by hand.
 for(const type of ['photo','layout'])await no(`select public.rose_exec_set_image_type('${s.draft}','${type}')`,/made with AI/);assert.equal(await ok(`select public.rose_exec_set_image_type('${s.draft}','ai')`),'ai');
 await no(correct(s.draft,{people:'amanda',reference:s.likeness}),healthy?/without any likeness of Amanda/:/without any likeness|queue cannot be read now/);assert.equal(JSON.parse(await ok(correct(s.draft,{people:'none'}))).changed,true);
 assert.throws(()=>db(`update rose_exec_assets set image_type=null where id='${s.draft}'`),/made with AI/);
 await no(register(s.leftPath,'campaign_image',s.c,s.likeness),healthy?/unfinished image request/:/queue cannot be read now/);
 // A note that claims to come from the worker is not believed while the queue cannot say so.
 if(!healthy)assert.throws(()=>db(`insert into rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,created_by,image_type) values('campaigns/${s.c}/made-up.png','campaign_image','${s.c}',now(),'${s.likeness}','AI-generated image from the image worker. Synthetic claim','${ADMIN}','photo')`),/queue cannot be read now/);
 assert.throws(()=>db(`insert into rose_exec_assets(object_path,kind,source_note,created_by) values(${lit(s.leftPath)},'likeness','Synthetic image for this test only','${ADMIN}')`),/cannot be a reference photo/);
 assert.throws(()=>db(`insert into rose_exec_assets(object_path,kind,campaign_id,reference_id,source_note,created_by) values('generation-tests/x.png','campaign_image','${s.c}','${s.likeness}','Synthetic image for this test only','${ADMIN}')`),/Test pattern/);
}

// The two real pages against this database: a small stand-in for the parts of Supabase's web address they use.
let launch;try{({launch}=require('../executive-browser-support.cjs'))}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;console.log('SKIPPED: the pages, because Playwright is not installed')}
const noLibrary=require('../executive-no-library.cjs');
// A column, or a part of a JSON column with a name of its own.
const column=c=>{if(c==='*')return c;const [,name,col,keys]=/^(?:([a-z_]+):)?([a-z_]+)((?:->>?[a-z_]+)*)$/.exec(c);return col+keys.replace(/(->>?)([a-z_]+)/g,"$1'$2'")+(name?' as '+name:'')};
const ident=x=>{assert.match(x,/^[a-z_]+$/);return x};
async function supabase(route){
 const q=route.request(),u=new URL(q.url()),p=decodeURIComponent(u.pathname),m=q.method(),who=(q.headers().authorization||'').replace('Bearer ',''),cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
 const send=(v,status=200)=>route.fulfill({status,headers:cors,contentType:'application/json',body:typeof v==='string'?v:JSON.stringify(v)}),answer=r=>r.ok?send(r.value||'null'):send({code:r.state,message:r.message},r.state==='42501'?403:400);
 if(m==='OPTIONS')return send(null);if(p==='/auth/v1/user')return send({id:who,email:'one@x.test'});if(p.startsWith('/auth/'))return send({});
 if(p.startsWith('/rest/v1/rpc/')){const absent=noLibrary(u);if(absent)return send(absent,404);const f=ident(p.split('/').pop()),b=q.postDataJSON()||{},[set,types]=JSON.parse(db(`select json_build_array(proretset,(select json_object_agg(n,format_type(t,null)) from unnest(proargnames[1:pronargs],proargtypes::oid[]) x(n,t))) from pg_proc where pronamespace='public'::regnamespace and proname='${f}'`));
  const call=`public.${f}(${Object.entries(b).map(([k,v])=>`${ident(k)}=>${Array.isArray(v)?`array[${v.map(lit)}]`:lit(v)}::${types[k]}`)})`;return answer(await as(who,set?`select coalesce(json_agg(x),'[]') from ${call} x`:`select to_json(${call})`))}
 if(p.startsWith('/rest/v1/')){if(m==='POST'){const b=q.postDataJSON(),r=await as(who,`insert into public.${ident(p.split('/').pop())}(${Object.keys(b).map(ident)}) values(${Object.values(b).map(lit)})`);return r.ok?send('',201):answer(r)}let where='true',tail='';for(const [k,v] of u.searchParams){if(k==='select')continue;if(k==='order'){tail=' order by '+v.split(',').map(o=>{const [c,d]=o.split('.');return ident(c)+(d==='desc'?' desc':'')});continue}if(k==='limit'){tail+=' limit '+Number(v);continue}if(k==='offset'){tail+=' offset '+Number(v);continue}
   const [,not,op,x]=v.match(/^(not\.)?(eq|neq|in|is|ilike|like)\.(.*)$/s),c=ident(k)+'::text';where+=` and ${not?'not ':''}(`+(op==='in'?`${c} in (${x.slice(1,-1).split(',').map(lit)})`:op==='is'?`${ident(k)} is ${ident(x)}`:`${c} ${{eq:'=',neq:'<>',ilike:'ilike',like:'like'}[op]} ${lit(op==='like'?x.replaceAll('*','%'):x)}`)+')'}
  return answer(await as(who,`select coalesce(json_agg(x),'[]') from (select ${(u.searchParams.get('select')||'*').split(',').map(column)} from public.${ident(p.split('/').pop())} where ${where}${tail}) x`))}
 const list=p.match(/^\/storage\/v1\/object\/list\/([a-z-]+)$/);if(list){const b=q.postDataJSON();return answer(await as(who,`select coalesce(json_agg(x),'[]') from (select substr(name,${b.prefix.length+2}) as name,id,metadata from storage.objects where bucket_id='${list[1]}' and name like ${lit(b.prefix+'/%')} order by name limit ${+b.limit} offset ${+b.offset}) x`))}
 const [,bucket,file]=p.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([a-z-]+)\/(.+)$/);
 if(m==='POST'){const data=q.postDataBuffer(),r=await as(who,put(file,data,q.headers()['content-type']).replace(PRIVATE,bucket));if(!r.ok)return send({statusCode:r.state==='23505'?'409':'403',error:'Refused',message:r.message},400);files.set(file,data);return send({Key:file})}
 if(m==='DELETE'){const r=await as(who,`set storage.allow_delete_query='true'; delete from storage.objects where bucket_id='${bucket}' and name=${lit(file)} returning 1`);return r.ok&&r.value?send({message:'Successfully deleted'}):send({statusCode:'404',message:'Object not found'},400)}
 const r=await as(who,`select count(*) from storage.objects where bucket_id='${bucket}' and name=${lit(file)}`);return r.value==='1'?route.fulfill({headers:cors,contentType:'image/png',body:files.get(file)}):send({statusCode:'404',message:r.message||'Object not found'},400);
}
async function pages(browser,base,s,width){
 const context=await browser.newContext({viewport:{width,height:900}}),errors=[];let last=Date.now(),open=0;await noLibrary.answers(context);await context.route('https://project.supabase.invalid/**',async route=>{open++;try{await supabase(route)}finally{open--;last=Date.now()}});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 const says=async t=>{await page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t,{timeout:15000}).catch(async()=>{throw Error(`${width} px page: expected "${t}", saw "${await page.locator('#status').textContent()}"`)});
  // A page ignores clicks until its own refresh after an action has finished.
  while(open||Date.now()-last<300)await page.waitForTimeout(50)},file=()=>({name:'fixture.png',mimeType:'image/png',buffer:art()});
 await page.goto(base+'rose-executive.css');await page.evaluate(id=>localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:id,refresh_token:'r',expires_at:Date.now()+3600000,saved_at:Date.now(),email:'one@x.test'})),ADMIN);
 await page.goto(base+'executive-creative.html');await page.locator(`#campaign option[value="${s.c}"]`).waitFor({state:'attached'});await page.selectOption('#campaign',s.c);
 const view=async()=>{await page.locator('#artwork button').first().click();await says('Private image loaded')};
 if(s.waiting){
  // The worker's draft: it cannot be attached before a person has recorded who is shown.
  assert.match(await page.locator('#artwork').innerText(),/People: not recorded/);await view();assert.equal(await page.locator('#attach-form').isVisible(),false);await page.locator('#fix-people').scrollIntoViewIfNeeded().catch(()=>{});await page.evaluate(()=>{for(let n=document.querySelector('#fix-people');n;n=n.parentElement)if(n.tagName==='DETAILS')n.open=true});
  // One plain next step. A likeness reference is not an answer, and no other type can be chosen.
  assert.match(await page.locator('#attach-block').innerText(),/^It cannot be attached yet\. Look at the picture and say who is shown\.$/);assert.match(await page.locator('#next-step').innerText(),/Look at the picture and say who is shown\.$/);
  assert.equal(await page.locator('#type-form [value=photo]').isDisabled(),true);assert.equal(await page.locator('#type-form [value=ai]').isChecked(),true);
  await page.selectOption('#likeness-fix',s.likeness);await page.locator('#fix-save').click();await says('Look at the picture and say who is shown.');assert.equal(db(`select coalesce(people,'empty')||coalesce(reference_id::text,'/none') from rose_exec_assets where id='${s.draft}'`),'empty/none');
  await page.check('#fix-people [value=none]');await page.locator('#fix-save').click();await says('Correction saved');
  if(s.healthy){
   // A smaller copy is a different file, but the same picture. No answer makes it, or the draft, a photo.
   const before=db(`select count(*) from rose_exec_assets where campaign_id='${s.c}'`),dialog=page.locator('dialog.compare');
   await page.check('#people [value=none]');await page.locator('#image-file').setInputFiles({name:'copy.png',mimeType:'image/png',buffer:s.smaller});await page.waitForFunction(()=>/^Ready/.test(document.querySelector('#file-note').textContent));await page.locator('#image-note').fill('Synthetic smaller copy of the draft');await page.check('#image-type [value=photo]');await page.locator('#image-form button').click();
   await dialog.waitFor();assert.match(await dialog.innerText(),/It was made with AI by the image worker\./);await dialog.getByRole('button',{name:'Same picture'}).click();await says('It is recorded as AI, because it is the same picture');
   assert.equal(db(`select count(*) from rose_exec_assets where campaign_id='${s.c}'`),String(+before+1));assert.equal(db(`select image_type from rose_exec_assets where source_note like 'Synthetic smaller copy%'`),'ai');
   await page.evaluate(()=>{document.querySelector('#fix').open=true});await page.check('#type-form [value=photo]');await page.locator('#fix-save').click();await dialog.waitFor();await dialog.getByRole('button',{name:'Same picture'}).click();await says('which the image worker made with AI. So this one can only be recorded as AI.');
   assert.equal(db(`select string_agg(distinct image_type,',') from rose_exec_assets where campaign_id='${s.c}'`),'ai');
   db(`delete from rose_exec_assets where source_note like 'Synthetic smaller copy%'`);await page.locator('#refresh').click();await says('Done.')}
 }else{
 await page.locator('#reference-file').setInputFiles(file());await page.locator('#reference-note').fill('Synthetic image authorization for test only');await page.locator('#reference-confirm').check();await page.locator('#reference-form button').click();await says('Reference saved privately');
 await page.check('#people [value=amanda]');await page.selectOption('#likeness',s.likeness);await page.locator('#image-file').setInputFiles(file());await page.locator('#image-note').fill('Synthetic image exported for test only');await page.check('#image-type [value=layout]');await page.locator('#image-form button').click();await says('Image stored privately');
 await view();await page.evaluate(()=>{document.querySelector('#fix').open=true});await page.check('#type-form [value=photo]');await page.locator('#fix-save').click();await says('Correction saved')}
 await view();await page.locator('#image-evidence').fill('Synthetic visual inspection only');await page.locator('#image-confirm').check();await page.locator('#attach-form button').click();await says('Reviewed image attached');await ok('select public.rose_exec_tick()');
 await page.goto(base+'executive.html');const box=page.locator('#campaigns .item',{hasText:s.title}),press=n=>box.getByRole('button',{name:n,exact:true}).click();await box.locator('summary',{hasText:'Review exact'}).click();await box.locator('.review img').waitFor();
 for(const c of await box.locator('.review input[type=checkbox]').all())await c.check();await box.locator('textarea[name=evidence]').fill('Synthetic combined review evidence only');await press('Approve campaign');await says('Campaign approved');
 await box.getByRole('button',{name:'Publish to website'}).waitFor();await press('Publish to website');await says('Published to the website');await box.getByRole('button',{name:'Take down',exact:true}).waitFor();await press('Take down');await says('Taken down');
 assert.deepEqual(errors,[]);await context.close();
}

(async()=>{let browser,server,lock;try{
 // One template with everything: a finished worker draft, an image left behind, and a request a worker holds right now.
 const target=TEMPLATE;fresh();const s={};db(`insert into rose_image_workers(user_id,label) values('${W}','Image worker'); update rose_image_engines set commercial_use=true,enabled=true,free_plan_confirmation=${lit(NOTE)},terms_confirmation=${lit(NOTE)},width=256,height=320 where kind='cloudflare'`);
 s.likenessPath=await store(name('references'));s.likeness=await ok(register(s.likenessPath,'likeness'));for(const [k,v] of [['brand','Fixture Brand'],['retailer','shop.example.com']])await ok(`select public.rose_image_set_brand_rule('${k}','${v}',true,false,${lit(NOTE)},true)`);
 let seed=0;const request=async c=>{const n=await store(name('generation-references'));await ok(`select public.rose_image_authorize_reference('product','${c.p}',${lit(n)},null,'{"rights":true,"exact_product":true,"no_person":true,"provider_transfer":true}',${lit(NOTE)})`);await ok(`select public.rose_image_request('fault-request-${++seed}-000000','${c.c}',${seed},'cloudflare-klein-4b')`);return JSON.parse(await ok("select public.rose_image_claim(array['cloudflare-klein-4b'])",W))};
 const one=await campaign('Waiting draft'),j=await request(one),data=encode(256,320,(x,y)=>[x%256,y%256,1]),sum=a=>crypto.createHash(a).update(data).digest('hex');assert.match(j.result_path,/^campaigns\/[0-9a-f-]{36}\/[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/);
 await ok(`select public.rose_image_spend('${j.job_id}','${j.token}',array[${j.references.map(r=>lit(crypto.createHash('sha256').update(files.get(r.path)).digest('hex')))}])`,W);files.set(j.result_path,data);await ok(put(j.result_path,data),W);
 s.draft=JSON.parse(await ok(`select public.rose_image_complete('${j.job_id}','${j.token}',${lit({engine:j.engine.id,model:j.engine.model,licence:j.engine.licence,workflow_sha256:j.engine.workflow_sha256,seed:j.seed,sha256:sum('sha256'),source_sha256:sum('sha256'),source_type:'image/png',md5:sum('md5'),size:data.length,width:256,height:320,product_fingerprint:j.product_fingerprint})})`,W)).asset_id;assert(s.draft);
 s.done=one.c;const two=await campaign('Left'),k=await request(two);await ok(put(k.result_path,art()),W);s.leftPath=k.result_path;await ok(`select public.rose_image_cancel('${k.job_id}')`);s.c=two.c;assert.equal(db("select count(*) from rose_image_jobs where status='running'"),'0');
 const three=await campaign('Held');s.path=(await request(three)).result_path;s[390]=(await campaign('Narrow page')).c;s[1440]=(await campaign('Wide page')).c;s.copyOf=data;s.smaller=encode(128,160,(x,y)=>[x*2%256,y*2%256,1]);
 db("update rose_image_jobs set deadline_at=now()+interval '1 day',lease_expires_at=now()+interval '1 day' where status='running'");
 run('dropdb','--force',target);run('createdb','-T',DB,target);
 const T='rose_image_workers,rose_image_engines,rose_image_limits,rose_image_usage,rose_image_brand_rules,rose_image_references,rose_image_jobs,rose_image_audit';
 const faults={'healthy':'','all tables missing':`drop table ${T} cascade`,'one table missing':'alter table rose_image_audit rename to elsewhere','no rights on the tables':`revoke all on ${T} from ${OWNER}`,'a column renamed':'alter table rose_image_jobs rename lease_worker to elsewhere','helpers dropped':'drop function rose_image_worker_copy(text,text),rose_image_file_facts(text,text,text)','locked':null};
 if(launch){browser=await launch();const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});await new Promise(r=>server.listen(0,'127.0.0.1',r))}
 for(const [what,sql] of Object.entries(faults)){if(process.env.ONLY&&!what.match(process.env.ONLY))continue;try{
  fresh();if(sql)db(sql);if(sql===null){lock=spawn('psql',['-X','-q','-d',DB,'-c',`begin; lock table ${T} in access exclusive mode; select pg_sleep(300)`],{stdio:'ignore'});for(let n=0;db("select count(*) from pg_locks where mode='AccessExclusiveLock' and granted and relation='rose_image_audit'::regclass")!=='1';n++)assert(n<50,'no lock')}
  const healthy=what==='healthy',began=Date.now();await closed(s,healthy,healthy||/one table|helpers/.test(what));await people(s);
  if(healthy){await ok(put(s.path,art()),W);const copy=await store(name('campaigns/'+s[1440]),s.copyOf),like=/say who is shown/;await no(register(copy,'campaign_image',s[1440],s.likeness),like);
   const id=await ok(`select public.rose_exec_import_artwork(${lit(copy)},'${s[1440]}',null,'Synthetic image for this test only','ai','none')`);await no(`select public.rose_exec_set_image_type('${id}','photo')`,/made with AI/)}
  passed++;console.log(`PASS: ${what}: administrators read, save, type, review, publish and take down; nobody else reads or saves more (${Date.now()-began} ms)`);
  if(browser&&/healthy|all tables|no rights|locked/.test(what)){const site=`http://127.0.0.1:${server.address().port}/`;
   for(const width of what==='locked'?[390,1440]:[1440]){await pages(browser,site,{...s,c:s[width],title:width===390?'Narrow page':'Wide page'},width);passed++;console.log(`PASS: ${what}: the same on the real pages at ${width} px`)}
   if(what!=='no rights on the tables'){db(`update rose_exec_assets set people=null where id='${s.draft}'`);const width=healthy?390:1440;await pages(browser,site,{...s,c:s.done,title:'Waiting draft',waiting:true,healthy},width);passed++;console.log(`PASS: ${what}: a worker’s draft is looked at, answered, attached, approved, published and taken down on the pages at ${width} px`)}}
 }catch(e){failed++;console.log(`FAIL: ${what}: ${e.stack||e}`)}finally{if(lock){db("select pg_terminate_backend(pid) from pg_stat_activity where datname=current_database() and query like '%pg_sleep(300)%' and pid<>pg_backend_pid()");lock=null}}}
}catch(e){failed++;console.log('FAIL: '+(e.stack||e))}finally{await browser?.close();server?.close();console.log(`${passed} passed, ${failed} failed`);process.exitCode=failed?1:0}})();
