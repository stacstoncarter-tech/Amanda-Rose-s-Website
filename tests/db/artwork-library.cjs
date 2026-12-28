// Artwork and the Private Image Library, through the real page on the real SQL. Started by artwork-pages.sh.
// First the database as it is on the live website, without the library; then with it, one photo for every kind of record.
const {launch,variant}=require('../executive-browser-support.cjs'),{create}=require('./live-api.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [,,db,w]=process.argv,width=Number(w),root=path.resolve(__dirname,'../..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'},NOTE='Synthetic picture, own work, use agreed',LINK='https://go.shopmy.us/p/TEST-FIXTURE';
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
const pass=text=>console.log('PASS '+width+'px '+text),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/',browser=await launch(),api=create(db),errors=[];try{
 const m=await browser.newPage(),png=Buffer.from(await m.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=750;c.getContext('2d').fillRect(0,0,600,750);return c.toDataURL('image/png').split(',')[1]}),'base64');await m.close();
 let next='';const picture=()=>({name:next+'.png',mimeType:'image/png',buffer:variant(png,next)});
 const tick=()=>api.sql('set role service_role; select public.rose_exec_tick()'),owner=file=>api.sql("set role rose_test_owner; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ad01',false);\n"+fs.readFileSync(path.join(root,'database/'+file+'.sql'),'utf8'));
 const {open,press,campaign,choose,fill,saveRef,view,correct,attach,shop,review,shown,shot}=require('./page-steps.cjs')({browser,api,base,width,errors,picture,tick,NOTE,LINK});
 const FIVE=['product_accuracy','authorized_likeness','image_type','claims_and_disclosure','affiliate_attribution'];
 const count=async()=>[api.files.size,Number(await api.sql('select count(*) from rose_exec_assets'))],save=async(name,people,text)=>{next=name;await fill(page,people,people==='amanda'?'likeness one':undefined);await press(page,'#image-form button',text)};
 // ---- No library, no artwork update: the live website today. ----
 assert.equal(await api.sql("select count(*) from pg_proc where proname like 'rose_private_image%'"),'0');
 const live=await campaign('QA Live');let page=await open('executive-creative.html');next='likeness';await saveRef(page,'Synthetic likeness one, agreed');await choose(page,live);
 await save('live','amanda','Image stored privately');await attach(page);await shop(page);await review('QA Live',FIVE);assert.equal(await shown(live),'photo');
 let before=await count();next='refused';await fill(page,'amanda','likeness one');await page.evaluate(()=>{document.querySelector('#image-form').noValidate=true;for(const i of document.querySelectorAll('#child input'))i.checked=false});await press(page,'#image-form button','Answer whether the picture shows, or might show, a child');assert.deepEqual(await count(),before);
 pass('without the library and the artwork update, as on the live website: artwork goes from import to the website, and no answer about a child refuses it');
 // ---- Everything installed. ----
 for(const f of ['executive_artwork_people','private_image_intake','private_image_library'])await owner(f);api.types.clear();
 const add=(name,status,subject)=>api.sql(`insert into rose_private_images(sha256,byte_size,media_type,store,stored_bytes,original_name,source,batch_id,status,created_by,subject) values('${sha(variant(png,name))}',1000,'image/png','none',0,'${name}.png','file',gen_random_uuid(),'${status}','00000000-0000-4000-8000-00000000ad01',${subject?`'${subject}'`:'null'})`);
 // The live picture itself turns out to be a child in the library: nothing about the campaign changes by itself.
 await add('live','accepted','child');await page.goto(base+'executive-creative.html');await page.locator('#references article').waitFor();await choose(page,live);assert.equal(await shown(live),'photo');await view(page);assert.equal(await shown(live),'photo');await page.click('#close-preview');
 pass('a live campaign stays as it is, also when its picture is later marked as a child in the library');
 const kinds=[['alone','accepted','amanda_alone'],['waiting','pending','amanda_alone'],['child','accepted','child'],['child waiting','pending','child'],['others','accepted','other_people'],['not sure','accepted','unsure'],['unmarked','accepted',null],['rejected','rejected','amanda_alone'],['unfinished','uploading',null]];for(const k of kinds)await add(...k);
 await api.sql(`insert into rose_private_image_deletions(sha256,deleted_by) values('${sha(variant(png,'deleted'))}','00000000-0000-4000-8000-00000000ad01')`);
 const c=await campaign('QA Library');await choose(page,c);
 for(const people of ['amanda','none'])for(const name of ['child','child waiting','others','not sure','unmarked','rejected','unfinished','deleted']){before=await count();await save(name,people,name==='deleted'?'was deleted from the Private Image Library':'does not say that it shows only Amanda');assert.deepEqual(await count(),before,name)}
 await shot(page,'library-refused');
 for(const name of ['alone','waiting','not in the library']){before=await count();await save(name,'amanda','Image stored privately');assert.deepEqual(await count(),before.map(n=>n+1),name)}
 await page.check('#people [value=none]');assert.equal(await page.locator('#child').isVisible(),false);before=await count();await save('product only','none','Image stored privately');assert.deepEqual(await count(),before.map(n=>n+1));
 pass('with the library: only photos marked "Amanda alone" pass; child, others, not sure, unmarked, rejected, unfinished and deleted ones send nothing, whatever the form says; product pictures need no extra answer');
 // A picture saved as "no person" cannot become a picture of Amanda without the same answer.
 const row=()=>api.sql(`select people from rose_exec_assets where source_note like '${NOTE}%' and campaign_id='${c}' order by created_at desc limit 1`);await view(page);await correct(page);assert.equal(await page.locator('#child-fix').isVisible(),false);await page.check('#type-form [value=amanda]');await page.selectOption('#likeness-fix',{index:1});assert(await page.locator('#child-fix').isVisible());
 await page.evaluate(()=>{document.querySelector('#type-form').noValidate=true});await press(page,'#fix-save','Answer whether the picture shows, or might show, a child');await page.check('#child-fix [value=unsure]');await press(page,'#fix-save','child cannot be used here');assert.equal(await row(),'none');await shot(page,'library-correct');await page.check('#child-fix [value=no]');await press(page,'#fix-save','Correction saved');assert.equal(await row(),'amanda');
 pass('changing a record from "no person" to "Amanda" asks the same question');
 assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);process.exit(1)});
