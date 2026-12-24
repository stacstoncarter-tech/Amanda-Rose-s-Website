// The clean copy on the real pages and the real SQL: artwork saved earlier with hidden data, new imports with it, files
// that say they are AI, private photos in changed form, two administrators and lost replies. Started by artwork-pages.sh.
const {launch,variant}=require('../executive-browser-support.cjs'),f=require('../image-fixtures.cjs'),{inspect}=require('../../rose-image-metadata.js'),{create,lit}=require('./live-api.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const [,,db,w]=process.argv,width=Number(w),root=path.resolve(__dirname,'../..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'},NOTE='Synthetic picture, own work, use agreed',LINK='https://go.shopmy.us/p/TEST-FIXTURE',BUCKET='rose-executive-assets';
const server=http.createServer((q,r)=>{const file=path.join(root,new URL(q.url,'http://x').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');r.end(fs.readFileSync(file))});
const pass=text=>console.log('PASS '+width+'px '+text);
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/',browser=await launch(),api=create(db),errors=[];try{
 const blank=f.makePng(600,750,()=>[0,0,0]);let serial=0;
 const maker=await browser.newPage(),jpeg=async seed=>Buffer.from(await maker.evaluate(async b=>{const i=new Image();i.src='data:image/png;base64,'+b;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;c.getContext('2d').drawImage(i,0,0);return c.toDataURL('image/jpeg',.95).split(',')[1]},variant(blank,seed).toString('base64')),'base64');
 const secret=['GPS SECRETPLACE','SECRETAUTHOR'],file=(buffer,name='IMG_1.jpeg',mimeType='image/jpeg')=>({name,mimeType,buffer}),picture=()=>file(variant(blank,'picture '+(++serial)),'p.png','image/png');
 const phone=async(seed,turn=1,...extra)=>f.intoJpeg(await jpeg(seed),f.exif(turn),f.iptc(),f.xmp('SECRETAUTHOR'),...extra);
 const tick=()=>api.sql('set role service_role; select public.rose_exec_tick()'),row=async q=>JSON.parse(await api.sql(`select to_json(x) from (${q}) x`));
 const {open,says,shot,press,campaign,choose,pickRef,saveRef,view,shop,card,review,shown}=require('./page-steps.cjs')({browser,api,base,width,errors,picture,tick,NOTE,LINK});
 const NONE=['product_accuracy','people_shown','image_type','claims_and_disclosure','affiliate_attribution'],AMANDA=[...NONE.slice(0,2),'authorized_likeness',...NONE.slice(2)],FIVE=['product_accuracy','authorized_likeness',...NONE.slice(2)];
 const rows=c=>row(`select count(*)::int n from rose_exec_assets where campaign_id='${c}'`).then(r=>r.n),latest=c=>row(`select * from rose_exec_assets where campaign_id='${c}' order by created_at desc,id limit 1`),bytes=a=>api.files.get(BUCKET+'/'+a.object_path);
 // Saved the way the page did before: the file as it is.
 const early=async(c,b,type,ref)=>{const p=`campaigns/${c}/${crypto.randomUUID()}.jpeg`;await api.as('one',`insert into storage.objects(bucket_id,name,metadata) values(${lit(BUCKET)},${lit(p)},${lit({eTag:'"'+crypto.createHash('md5').update(b).digest('hex')+'"',size:b.length,mimetype:'image/jpeg'})}::jsonb)`);api.files.set(BUCKET+'/'+p,b);
  const id=await api.as('one',`select public.rose_exec_register_asset(${lit(p)},'campaign_image','${c}','${ref}',${lit(NOTE)})`);await api.as('one',`select public.rose_exec_set_image_type('${id}','${type}')`);await api.as('one',`select public.rose_exec_attach_asset('${c}','${id}','Synthetic check of the picture')`);return row(`select * from rose_exec_assets where id='${id}'`)};
 const approve=async c=>{const v=JSON.parse(await api.as('one',`select public.rose_exec_publication_status('${c}')`));const checks=Object.fromEntries((v.preview.people==='none'?NONE:v.preview.people?AMANDA:FIVE).map(k=>[k,true]));await api.as('one',`select public.rose_exec_review_campaign('${c}',${lit(v.fingerprint)},'approved',${lit(checks)}::jsonb,'Synthetic combined review done')`)};
 const live=async c=>{const [path]=(await api.sql(`select public_path from rose_exec_releases where campaign_id='${c}' and state='live'`)).split('\n');return api.files.get('rose-campaign-public/'+path)};
 const attach=async(page,text='Reviewed image attached')=>{await page.locator('#attach-form').waitFor();await page.check('#image-confirm');await press(page,'#attach-form button',text)};
 const nothingHidden=(b,name)=>{assert.deepEqual(inspect(b).found,[],name);for(const s of [...secret,'Exif','8BIM','jumb'])assert(!b.toString('latin1').includes(s),name+' '+s)};
 const link=async(name)=>{const page=await open('executive.html'),box=card(page,name);await box.getByRole('button',{name:'Publish to website'}).click();await says(page,'Not published. This picture carries hidden details');await shot(page,'refused');await page.locator('#status a').click();await page.locator('#clean-copy').waitFor();return page};

 // ---- The owner's case, on the database without the artwork update. ----
 const boots=await campaign('QA Boots');let page=await open('executive-creative.html');await page.setInputFiles('#reference-file',file(await phone('likeness one',6)));await page.fill('#reference-note','Synthetic likeness one, agreed');await page.check('#reference-confirm');await press(page,'#reference-form button','Reference saved privately');
 const ref=(await row("select id from rose_exec_assets where kind='likeness'")).id,saved=await early(boots,await phone('boots'),'photo',ref),kept=Buffer.from(bytes(saved));await choose(page,boots);await shop(page);await approve(boots);await tick();
 {const ec=await open('executive.html'),box=card(ec,'QA Boots');await box.locator('summary',{hasText:'Review exact'}).click();await box.getByRole('button',{name:'Load private artwork'}).click();await box.locator('.review .note a',{hasText:'Make a clean copy'}).waitFor();assert(await box.getByRole('button',{name:'Approve campaign'}).isDisabled());await ec.context().close()}
 await page.context().close();page=await link('QA Boots');
 assert.equal(await page.locator('#campaign').inputValue(),boots);assert(!page.url().includes('#'));assert.match(await page.locator('#clean-now').innerText(),/your answers are kept, and this picture stays saved/);assert.equal(await page.locator('#attach-form').isVisible(),false);await shot(page,'clean-copy');
 const second=await open('executive-creative.html','two');await second.selectOption('#campaign',boots);await view(second);
 api.fail.POST=['lost'];api.fail.rose_exec_register_asset=['lost'];await press(page,'#clean-make','Clean copy saved. Next: compare it');assert.equal(await rows(boots),2);await shot(page,'clean-ready');
 const copy=await latest(boots);nothingHidden(bytes(copy),'copy');assert.deepEqual([copy.image_type,copy.reference_id,copy.source_revision],['photo',ref,saved.source_revision]);
 assert.equal(copy.source_note,NOTE+' [Clean copy of '+saved.id.slice(0,8)+'. Removed: camera or location details, editing details.]');assert(bytes(copy).equals(await jpeg('boots')),'the picture data is untouched');
 assert(bytes(saved).equals(kept));assert.deepEqual(await row(`select * from rose_exec_assets where id='${saved.id}'`),saved,'the earlier record is unchanged');
 // The second administrator still sees the old state: the same copy is opened, no other one is made.
 await press(second,'#clean-make','This is the clean copy');assert.equal(await rows(boots),2);await second.context().close();
 await view(page,1);assert.equal(await page.locator('#clean-make').innerText(),'Open the clean copy');await press(page,'#clean-make','This is the clean copy');assert.equal(await rows(boots),2);
 await attach(page);assert.notEqual((await row(`select public.rose_exec_publication_state('${boots}')->>'approved' a`)).a,'true','the earlier approval does not carry over');
 await review('QA Boots',FIVE);assert((await live(boots)).equals(bytes(copy)));assert.equal(await shown(boots),'photo');
 pass('artwork saved with hidden data: refused with a link, one press makes the copy, then look, attach, review and publish; the earlier record and file stay; repeats, lost replies and a second administrator make no other copy');

 // ---- With the artwork update. ----
 await api.sql("set role rose_test_owner; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ad01',false);\n"+fs.readFileSync(path.join(root,'database/executive_artwork_people.sql'),'utf8'));assert.equal(await shown(boots),'photo');
 await page.goto(base+'executive-creative.html');await page.locator('#references article').waitFor();
 // Straight from a phone, sideways, with location: chosen, saved, attached.
 const mug=await campaign('QA Mug'),raw=await phone('mug',6,f.icc(),f.seg(0xE2,f.ascii('MPF\0x')));await choose(page,mug);
 const put=async(b,people,type,name)=>{await page.setInputFiles('#image-file',file(b,name));await page.check(`#people [value=${people}]`);if(people==='amanda')await pickRef(page,'#likeness','likeness one');if(type)await page.check('#image-type [value='+type+']');await page.fill('#image-note',NOTE)};
 await put(Buffer.concat([raw,await jpeg('mug')]),'none','photo');await page.locator('#file-note',{hasText:'Ready.'}).waitFor();assert.match(await page.locator('#file-note').innerText(),/Hidden details such as location or editing data are left out.*Your own file is not changed/);assert(!/EXIF|IPTC|XMP|C2PA|metadata/i.test(await page.locator('main').innerText()));await shot(page,'chosen');
 await press(page,'#image-form button','Image stored privately. Next: compare it');let art=await latest(mug);nothingHidden(bytes(art),'phone picture');assert(bytes(art).includes(f.profile()));assert.match(art.source_note,/ \[Clean copy\. Removed: camera or location details, editing details, extra pictures or data\. Turned upright\.\]$/);
 assert.deepEqual(await page.evaluate(()=>[document.querySelector('#preview').naturalWidth,document.querySelector('#preview').naturalHeight]),[750,600]);await shot(page,'opened');
 await attach(page);await shop(page);const words=await review('QA Mug',NONE);assert((await live(mug)).equals(bytes(art)));assert(!secret.some(s=>words.includes(s)));
 assert.equal(await api.sql(`select count(*) from (select a::text t from rose_exec_assets a union all select e::text from rose_exec_events e union all select k::text from rose_exec_tasks k) x where t like '%SECRET%'`),'0','no value of the removed data is recorded');
 pass('a sideways phone picture with location goes from the file to the website without an export; it is upright, keeps its colours, and only the kinds of removed data are recorded');

 // Live artwork replaced: the campaign is named first.
 await put(await phone('mug two'),'none','photo');await press(page,'#image-form button','Next: compare it');page.answer=false;await attach(page,'Nothing was changed.');assert.match(page.asked.at(-1),/takes a published campaign off the website: QA Mug/);assert.equal(await shown(mug),'photo');page.answer=true;await page.click('#close-preview');await view(page);await attach(page);assert.equal(await shown(mug),'hidden');
 pass('attaching another picture to a live campaign names it first; cancel changes nothing');

 // ---- A file that says it is AI. ----
 const bag=await campaign('QA Bag');await choose(page,bag);const ai=await phone('bag',1,f.c2pa(f.EDITED));await put(ai,'none','');await page.locator('#file-note',{hasText:'can only be recorded as AI'}).waitFor();
 assert.equal(await page.locator('#image-type input:checked').inputValue(),'ai');assert.equal(await page.locator('#image-type input:disabled').count(),2);await shot(page,'ai');
 // Even with the choice forced, a photo is refused and nothing is stored.
 const stored=api.files.size;await page.evaluate(()=>{for(const i of document.querySelectorAll('#image-type input')){i.disabled=false;i.checked=i.value==='photo'}});await press(page,'#image-form button','can only be recorded as AI');assert.equal(api.files.size,stored);assert.equal(await page.locator('#image-type input:checked').inputValue(),'ai');
 await press(page,'#image-form button','Next: compare it');art=await latest(bag);assert.equal(art.image_type,'ai');nothingHidden(bytes(art),'AI copy');assert(!bytes(art).includes('lgorithmicMedia'));assert.match(art.source_note,/content credentials\. The file says it was made or changed with AI\.\]$/);
 // The clean copy no longer says it, but the record does: it cannot be corrected to a photo, and the line survives a new note.
 assert.equal(await page.locator('#type-form [value=photo]').isDisabled(),true);assert.equal(await page.inputValue('#fix-note'),NOTE);await page.evaluate(()=>{const i=document.querySelector('#type-form [value=photo]');i.disabled=false;i.checked=true});await press(page,'#fix-save','can only be recorded as AI');await view(page);
 await page.fill('#fix-note','Synthetic picture with a better note');await press(page,'#fix-save','Correction saved');art=await latest(bag);assert.match(art.source_note,/^Synthetic picture with a better note \[Clean copy\..*with AI\.\]$/);await view(page);await attach(page);await shop(page);await review('QA Bag',NONE);assert.equal(await shown(bag),'ai');
 // Another choice of file frees the question again.
 await page.setInputFiles('#image-file',file(ai));await page.locator('#file-note',{hasText:'recorded as AI'}).waitFor();await page.setInputFiles('#image-file',picture());await page.waitForFunction(()=>!/AI/.test(document.querySelector('#file-note').textContent)&&/Ready/.test(document.querySelector('#file-note').textContent));assert.equal(await page.locator('#image-type input:disabled').count(),0);
 // Saved earlier as a photo although its file says AI.
 const vase=await campaign('QA Vase'),wrong=await early(vase,await phone('vase',1,f.c2pa(f.AI)),'photo',ref);await choose(page,vase);await view(page);assert.match(await page.locator('#clean-now').innerText(),/the copy is recorded as AI/);await press(page,'#clean-make','It is recorded as AI, because the file says so');art=await latest(vase);assert.notEqual(art.id,wrong.id);assert.equal(art.image_type,'ai');assert.equal(art.reference_id,ref);
 pass('a file that says it is AI is recorded and shown as AI: at import, in corrections and in a clean copy of older artwork; cleaning never makes it a photo');

 // ---- The private photo, in every form it can be chosen. ----
 const lamp=await campaign('QA Lamp');await choose(page,lamp);const own=await phone('likeness one',6),upright=await maker.evaluate(async b=>{const i=new Image();i.src='data:image/jpeg;base64,'+b;await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;c.getContext('2d').drawImage(i,0,0);return c.toDataURL('image/png').split(',')[1]},own.toString('base64'));
 const before=api.files.size;for(const [b,name] of [[own,'the file itself'],[await jpeg('likeness one'),'without hidden data, sideways'],[Buffer.from(upright,'base64'),'saved again as PNG, upright']])for(const people of ['none','amanda']){await put(b,people,'photo');await press(page,'#image-form button','same picture as a private reference photo');assert.equal(api.files.size,before,name)}
 assert.equal(await rows(lamp),0);await shot(page,'private-photo');
 // If the comparison fails, nothing is saved. A new page, because a compared photo is remembered while the page is open.
 await page.reload();await page.locator('#references article').waitFor();await choose(page,lamp);await put(await phone('lamp'),'none','photo');api.fail.GET=['error','error','error'];await press(page,'#image-form button','could not be compared');assert.equal(api.files.size,before);api.fail.GET=[];
 // A clean form of the private photo that got in another way is refused at publishing.
 await early(lamp,Buffer.from(await jpeg('likeness one')),'photo',ref);await shop(page);await approve(lamp);const ec=await open('executive.html');await card(ec,'QA Lamp').getByRole('button',{name:'Publish to website'}).click();await says(ec,'Not published. The artwork is the same picture as a private reference photo');assert.equal(await shown(lamp),'hidden');
 pass('the private photo is refused with its camera data, without it, turned and saved again, at import and at publishing, with and without Amanda; a failed comparison saves nothing');
 assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}})().catch(e=>{console.error('FAIL '+width+'px',e.stack||e);process.exitCode=1;server.close()});
