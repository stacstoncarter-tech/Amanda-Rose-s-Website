// "Only children are shown", through the real pages on the real SQL. Started by artwork-pages.sh.
// First without the artwork update, then without executive_artwork_children.sql, then with it; without and with the library.
// Coloured rectangles only, never a photo of a person.
const {launch,variant}=require('../executive-browser-support.cjs'),{create}=require('./live-api.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [,,db,w]=process.argv,width=Number(w),root=path.resolve(__dirname,'../..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'},NOTE='Synthetic picture, own work, use agreed',LINK='https://go.shopmy.us/p/TEST-FIXTURE';
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
const pass=text=>console.log('PASS '+width+'px '+text),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const OWN='Yes, only our own',OTHERS='Yes, other children too',AGREE='Yes, a parent agrees',WRITTEN='Yes, we have it for every child',NONE='No, only other children',LINE={[OWN]:'[Shows a child: our own.]',[OTHERS]:'[Shows a child: others too.]'},GIVEN='[Permission to publish confirmed.]',WHERE='signed form in our folder, 3 January';
const CHECKS=['product_accuracy','people_shown','image_type','claims_and_disclosure','affiliate_attribution'];
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/',browser=await launch(),api=create(db),errors=[];try{
 const m=await browser.newPage(),png=Buffer.from(await m.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=750;const x=c.getContext('2d');x.fillStyle='#7a9';x.fillRect(0,0,600,750);return c.toDataURL('image/png').split(',')[1]}),'base64');await m.close();
 let next='',kind='';const picture=()=>({name:next+'.png',mimeType:'image/png',buffer:variant(png,next)});
 const tick=()=>api.sql('set role service_role; select public.rose_exec_tick()'),owner=file=>{api.types.clear();return api.sql("set role rose_test_owner; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ad01',false);\n"+fs.readFileSync(path.join(root,'database/'+file+'.sql'),'utf8'))};
 const {open,press,campaign,choose,fill,saveRef,view,correct,shop,shown,shot,fits,says,card}=require('./page-steps.cjs')({browser,api,base,width,errors,picture,tick,NOTE,LINK});
 const say=(p,child,parent='',where=WHERE)=>p.evaluate(([c,a,w])=>{window.childAnswer=c;window.childAsked=0;window.parentAnswer=a;window.parentAsked=0;window.parentText='';window.parentWhere=w},[child,parent,where]),asked=p=>p.evaluate(()=>[window.childAsked,window.parentAsked]);
 const save=async(p,name,type,text,people='children')=>{next=name;await fill(p,people,people==='amanda'?'likeness one':undefined);await p.check(`#image-type [value=${type}]`);await press(p,'#image-form button',text)};
 const count=async()=>[api.files.size,Number(await api.sql('select count(*) from rose_exec_assets'))],refused=async(p,answer,type,text,n=1,name='refused '+kind)=>{const before=await count();await say(p,answer);await save(p,name,type,text);assert.deepEqual(await count(),before,text);assert.deepEqual(await asked(p),[n,0],text)};
 const last=c=>api.sql(`select row_to_json(a) from rose_exec_assets a where campaign_id='${c}' order by created_at desc limit 1`).then(JSON.parse);
 const log=(c,part=GIVEN)=>api.sql(`select coalesce(json_agg(detail order by created_at),'[]') from rose_exec_events where event='artwork_child_answer' and campaign_id='${c}' and position('${part}' in detail)>0`).then(JSON.parse);
 const go=async(p,box,label,text)=>{await p.evaluate(()=>{document.querySelector('#status').textContent=''});await box.getByRole('button',{name:label}).click();await says(p,text);await api.idle()};
 const known=(name,subject)=>api.sql(`insert into rose_private_images(sha256,byte_size,media_type,store,stored_bytes,original_name,source,batch_id,status,created_by,subject) values('${sha(variant(png,name))}',1000,'image/png','none',0,'synthetic.png','file',gen_random_uuid(),'accepted','00000000-0000-4000-8000-00000000ad01','${subject}')`);
 const row=(p,name='people')=>p.locator('#'+name+'-children'),there=async(p,yes)=>{assert.equal(await row(p).isVisible(),yes);assert.equal(await row(p).locator('input').isDisabled(),!yes)};

 // ---- Without the artwork update, then with it but without the children update. ----
 let page=await open('executive-creative.html');next='likeness';await saveRef(page,'Synthetic likeness one, agreed');const c0=await campaign('QA Before');await choose(page,c0);await there(page,false);
 await owner('executive_artwork_people');await choose(page,c0);await there(page,false);
 await page.check('#people [value=other]');assert.match(await page.locator('#people-note').textContent(),/This picture cannot be used here yet[.] Artwork can show Amanda, alone or with children, or no person[.]/);assert(await page.locator('#image-form button').isDisabled());
 assert.match(await page.locator('#people').innerText(),/Another adult is shown, or children without Amanda[.]/);await shot(page,'children-without');
 await say(page,OWN);await save(page,'before amanda','photo','Image stored privately','amanda');assert.deepEqual(await asked(page),[1,0]);await say(page,'Not sure');await save(page,'before none','photo','Image stored privately','none');assert.deepEqual(await asked(page),[0,0]);
 await view(page);await correct(page);assert.equal(await row(page,'people-fix').isVisible(),false);
 pass('without the SQL: the new answer is not offered anywhere, and the two others work as before');
 // Only the one answer "this function does not exist" hides it; any other error is shown like every failed reading.
 await owner('executive_artwork_children');api.fail.rose_exec_people_shown=['error','error','error'];await page.evaluate(()=>{document.querySelector('#status').textContent=''});await page.click('#refresh');await says(page,'Synthetic server error');api.fail={};await api.idle();
 // The earlier version of the update, which knows only children: other adults stay refused, in plain words.
 const answers=list=>{api.types.clear();return api.sql(`set role rose_test_owner; create or replace function public.rose_exec_people_shown() returns text[] language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $f$ begin perform public.rose_exec_assert_admin(); return array[${list.map(x=>"'"+x+"'")}]; end $f$`)};await answers(['none','amanda','children']);
 await choose(page,c0);await there(page,true);for(const n of ['adults','amanda-adults'])assert.equal(await page.locator('#people-'+n).isVisible(),false);assert.equal(await row(page).innerText(),'Only children are shown, in whole or in part. No Amanda and no other adult.');
 await page.check('#people [value=other]');assert.match(await page.locator('#people-note').textContent(),/Another adult cannot be recorded, so a picture with one cannot be used here, also when it shows children[.]/);assert(await page.locator('#image-form button').isDisabled());assert.match(await page.locator('#people').innerText(),/Another adult is shown, alone, with Amanda or with children[.]/);await shot(page,'children-adult');
 await page.check('#people [value=children]');assert.equal(await page.locator('#likeness-row').isVisible(),false);await shot(page,'children-choice');
 await answers(['none','amanda','children','adults','amanda_adults']);await choose(page,c0);await there(page,true);assert.equal(await page.locator('#people-other-row').isVisible(),false);
 pass('with the SQL: the answer is offered, no likeness is asked for, and with the earlier version of the SQL a picture with another adult is refused in plain words');

 const stage=async library=>{kind=library;const T=t=>library+' '+t,c=await campaign(T('refusals'));await choose(page,c);
  // No step more for the two other answers.
  for(const [people,answer,n] of [['none','Not sure',0],['amanda','No',1]]){await say(page,answer);await save(page,T('same '+people),'photo','Image stored privately',people);assert.deepEqual(await asked(page),[n,0],people)}
  await refused(page,'Not sure','photo','while you are not sure whether it shows a child');await refused(page,'Not now','photo','was not answered');
  for(let i=0;i<2;i++)await refused(page,'No','photo','you answered that it shows no child, but “Only children are shown” was chosen');
  await refused(page,OWN,'ai','must not be made or changed with AI');await page.evaluate(()=>{window.layoutAnswer='Yes, a collage'});await refused(page,OTHERS,'layout','a collage that shows a child cannot be used',1,library+' collage');await page.evaluate(()=>{delete window.layoutAnswer});
  // An earlier "No" for the same file does not count either.
  await say(page,'No');await save(page,T('changed mind'),'photo','Image stored privately','amanda');await refused(page,'No','photo','“Only children are shown” was chosen',1,T('changed mind'));
  if(library==='library'){await known(T('alone'),'amanda_alone');await refused(page,OWN,'photo','the Private Image Library says that it shows only Amanda',0,T('alone'));await known(T('marked'),'child');await say(page,OWN);await save(page,T('marked'),'photo','Image stored privately');assert.equal((await last(c)).people,'children')}
  pass(library+': "No", "Not sure", no answer, AI and a collage are refused and save nothing; the other two answers have no step more');
  // From import to the website and down again, with two administrators.
  for(const [type,said,answers] of [['photo',OWN,[AGREE]],['layout',OTHERS,[WRITTEN,NONE]]]){const name=T(type),id=await campaign(name),n=answers.length;await choose(page,id);await say(page,said);await save(page,name,type,'Image stored privately');const a=await last(id);
   assert.equal(a.people,'children');assert.equal(a.reference_id,null);assert(a.source_note.endsWith(LINE[said]));assert.match(await page.locator('#artwork').innerText(),/People: Only children are shown, no adult[.]/);await say(page,'Not sure');
   await page.fill('#image-evidence','I compared this picture with the product');await page.locator('#image-confirm').check();await press(page,'#attach-form button','Reviewed image attached');assert.deepEqual(await asked(page),[0,0]);await shop(page);await tick();
   const e=await open('executive.html','two'),box=card(e,name);await box.locator('summary',{hasText:'Review exact'}).click();await box.locator('.review img').waitFor();assert.deepEqual(await box.locator('.review input[type=checkbox]').evaluateAll(x=>x.map(i=>i.name)),CHECKS);for(const i of await box.locator('.review input[type=checkbox]').all())await i.check();await box.locator('.review textarea').fill('Synthetic combined review of everything');
   assert.match(await box.innerText(),/Only children are shown, no adult/);await shot(e,'children-review-'+library+'-'+type);
   await say(e,'Not sure','Not now');await go(e,box,'Approve campaign','Not approved');assert.deepEqual(await log(id),[]);await say(e,'Not sure',answers);await go(e,box,'Approve campaign','Campaign approved');assert.deepEqual(await asked(e),[0,n]);const kept=await log(id);assert.equal(kept.length,1);assert(kept[0].includes(LINE[said])&&kept[0].includes('checksum '+sha(api.files.get('rose-executive-assets/'+a.object_path))));
   await say(e,'Not sure');await go(e,box,'Publish to website','Published to the website product page');assert.equal(await shown(id),type);assert.deepEqual(await asked(e),[0,0]);
   // A visitor: the picture, and not a word about who is on it.
   const product=await api.sql(`select product_id from rose_exec_campaigns where id='${id}'`),v=await api.context(browser,{who:'nobody',viewport:{width,height:844}}),p=await v.newPage(),got=[];await v.addInitScript(()=>localStorage.clear());p.on('response',r=>{if(!r.url().startsWith(base))got.push(r.text().catch(()=>'').then(t=>r.url()+' '+t))});await p.goto(base+'product.html?id='+product);await p.locator('.map-campaign:not(.is-loading) img').waitFor();await p.waitForLoadState('networkidle');await fits(p);got.push(await p.locator('body').innerText(),await p.content());
   const all=(await Promise.all(got)).join('\n');assert.match(all,/rose_public_campaign/);assert.doesNotMatch(all.replace(/<script[^]*?<\/script>/g,''),/\bchild|people_shown|parent agrees|guardian|permission|signed form/i);await v.close();assert.deepEqual(Object.keys(JSON.parse(await api.as(null,`select public.rose_public_campaign('${product}')`))).sort(),['artwork','image_type','shop_url']);
   for(const who of [null,'stranger'])await assert.rejects(api.as(who,'select public.rose_exec_people_shown()'),/administrator|permission/i);
   await go(e,box,'Take down','Taken down, and');assert.equal(await shown(id),'hidden');await say(e,'Not sure','Not now');await go(e,box,'Publish to website','Not published');assert.equal(await shown(id),'hidden');await e.context().close()}
  pass(library+': our own and other children go from import to the website; the permission is asked for once at approval, again after taking down, and nothing reaches a visitor');
  // Corrections.
  const f=await campaign(T('fix')),now=()=>last(f).then(a=>[a.people,!!a.reference_id,a.image_type]),fix=async(change,text,answer='Not sure')=>{await choose(page,f);await view(page);await correct(page);await say(page,answer);await change();await press(page,'#fix-save',text)};
  await choose(page,f);await say(page,OWN);await save(page,T('fix'),'photo','Image stored privately','amanda');
  await fix(()=>page.check('#type-form [value=children]'),'Correction saved');assert.deepEqual(await now(),['children',false,'photo']);assert.deepEqual(await asked(page),[0,0],'the earlier yes counts');
  await fix(async()=>{assert.equal(await page.locator('#likeness-fix-row').isVisible(),false);await shot(page,'children-correct-'+library);await page.check('#type-form [value=none]')},'someone said that this picture shows a child');
  await fix(()=>page.check('#type-form [value=ai]'),'a picture of a child must not be made or changed with AI');assert.deepEqual(await now(),['children',false,'photo']);
  await fix(()=>page.check('#type-form [value=amanda]'),'choose the authorized likeness reference');await fix(async()=>{await page.check('#type-form [value=amanda]');await page.selectOption('#likeness-fix',{index:1})},'Correction saved');assert.deepEqual(await now(),['amanda',true,'photo']);
  const g=await campaign(T('fix two'));await choose(page,g);await say(page,'No');await save(page,T('fix two'),'photo','Image stored privately','amanda');await view(page);await correct(page);await say(page,'No');await page.check('#type-form [value=children]');await press(page,'#fix-save','“Only children are shown” was chosen');assert.equal((await last(g)).people,'amanda');
  await say(page,OTHERS);await page.check('#type-form [value=children]');await press(page,'#fix-save','Correction saved');const a=await last(g);assert.equal(a.people,'children');assert(a.source_note.includes(LINE[OTHERS])&&!a.source_note.includes('[No child is shown.]'));
  pass(library+': corrections to and from the new answer keep the same rules')};
 await stage('missing');
 for(const file of ['private_image_intake','private_image_library'])await owner(file);
 await page.reload();await page.locator('#workspace').waitFor();await stage('library');
 // Rolled back while such pictures exist: refused. The pages keep offering what the database accepts.
 await assert.rejects(owner('executive_artwork_children_rollback'),/Not reversed, and nothing was changed/);await choose(page,c0);await there(page,true);
 await page.context().close();assert.deepEqual(errors,[]);pass('no page error, and nothing wider than the screen');
}finally{await browser.close();server.close()}})().catch(e=>{console.error('FAIL '+width+'px',e);process.exit(1)});
