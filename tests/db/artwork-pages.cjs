// Import, attach, review, publish and correct through the real pages on the real SQL. Started by artwork-pages.sh.
const {launch,variant}=require('../executive-browser-support.cjs'),{create,lit}=require('./live-api.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [,,db,w]=process.argv,width=Number(w),root=path.resolve(__dirname,'../..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'},NOTE='Synthetic picture, own work, use agreed',LINK='https://go.shopmy.us/p/TEST-FIXTURE';
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
const pass=text=>console.log('PASS '+width+'px '+text);
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/',browser=await launch(),api=create(db),errors=[];try{
 const m=await browser.newPage(),png=Buffer.from(await m.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=750;const x=c.getContext('2d');x.fillStyle='#efe3df';x.fillRect(0,0,600,750);x.fillStyle='#85334c';x.fillRect(180,200,240,380);return c.toDataURL('image/png').split(',')[1]}),'base64');await m.close();
 let serial=0;const picture=()=>({name:'picture.png',mimeType:'image/png',buffer:variant(png,'picture '+String(++serial).padStart(4,'0'))});
 const tick=()=>api.sql('set role service_role; select public.rose_exec_tick()'),row=async q=>JSON.parse(await api.sql(`select to_json(x) from (${q}) x`));
 const {open,says,shot,fits,press,campaign,choose,pickRef,fill,saveRef,view,attach,shop,steps,card,review,shown}=require('./page-steps.cjs')({browser,api,base,width,errors,picture,tick,NOTE,LINK});
 const FIVE=['product_accuracy','authorized_likeness','image_type','claims_and_disclosure','affiliate_attribution'],NONE=['product_accuracy','people_shown','image_type','claims_and_disclosure','affiliate_attribution'],AMANDA=['product_accuracy','people_shown','authorized_likeness','image_type','claims_and_disclosure','affiliate_attribution'];

 // ---- The website update is live, the database update is not. ----
 const early=await campaign('QA Early'),lamp=await campaign('QA Lamp');let page=await open('executive-creative.html');
 await choose(page,early);assert.match(await page.locator('#people-note').innerText(),/Save an authorized likeness/);assert.deepEqual(await steps(page),['Done','Done','To do','To do','Waiting','Waiting']);await shot(page,'before-start');
 await saveRef(page,'Synthetic likeness one, agreed');await page.selectOption('#campaign',early);
 await page.check('#people [value=none]');assert.match(await page.locator('#people-note').innerText(),/not available yet: it needs a database update/);assert(await page.locator('#image-form button').isDisabled());assert.equal(await page.locator('#likeness').isVisible(),false);await shot(page,'before-product-only');
 await page.check('#people [value=other]');assert.match(await page.locator('#people-note').innerText(),/anyone other than Amanda cannot be used/);assert(await page.locator('#image-form button').isDisabled());
 const sent=api.log.filter(x=>x.startsWith('POST /storage/v1/object/rose')).length;await fill(page,'amanda','likeness one','my      own      photo');await press(page,'#image-form button','Repeated spaces and symbols alone do not count');assert.equal(api.log.filter(x=>x.startsWith('POST /storage/v1/object/rose')).length,sent);
 await page.fill('#image-note',NOTE);await press(page,'#image-form button','Image stored privately');await tick();await choose(page,early);assert.match(await page.locator('#handoff').innerText(),/imported but not attached yet/);
 await view(page);assert.equal(await page.locator('#fix-more').isVisible(),false);assert(await page.locator('#attach-form').isVisible());await page.click('#close-preview');await attach(page);await shop(page);await tick();await choose(page,early);assert.deepEqual(await steps(page),['Done','Done','Done','Done','To do','Waiting']);assert.match(await page.locator('#next-step').innerText(),/Ready for the separate combined review/);
 await review('QA Early',FIVE);assert.equal(await shown(early),'photo');const before=await row(`select public.rose_exec_publication_state('${early}')->>'fingerprint' f`);
 pass('before the database update: a picture of Amanda goes from import to the website; product-only says it is not available yet, someone else is refused, nothing is uploaded');

 // ---- The database update is applied while the page is open. ----
 await api.sql("set role rose_test_owner; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000ad01',false);\n"+fs.readFileSync(path.join(root,'database/executive_artwork_people.sql'),'utf8'));
 assert.deepEqual(await row(`select public.rose_exec_publication_state('${early}')->>'fingerprint' f`),before);assert.equal(await shown(early),'photo');
 const across=await campaign('QA Across');await page.goto(base+'executive-creative.html');await page.locator('#references article').waitFor();
 await choose(page,lamp);await page.check('#people [value=none]');assert.equal(await page.locator('#people-note').innerText(),'');assert.equal(await page.locator('#likeness').isVisible(),false);
 api.fail.rose_exec_import_artwork=['lost'];await fill(page,'none');await shot(page,'product-only');await press(page,'#image-form button','Image stored privately');assert.deepEqual(await row(`select count(*)::int n,min(people) p,min(image_type) t,count(reference_id)::int r from rose_exec_assets where campaign_id='${lamp}'`),{n:1,p:'none',t:'photo',r:0});
 await attach(page);await shop(page);assert.match(await page.locator('#artwork').innerText(),/People: No person is shown\./);const words=await review('QA Lamp',NONE);assert.match(words,/People: No person is shown\./);assert.match(words,/Who is shown is recorded correctly: No person is shown/);assert.equal(await shown(lamp),'photo');
 pass('after it: a product-only picture goes from import to the website without a likeness reference, also after a lost reply; the earlier campaign stayed live');

 await choose(page,across);await fill(page,'amanda','likeness one');await press(page,'#image-form button','Image stored privately');await attach(page);await shop(page);await review('QA Across',AMANDA);assert.equal(await shown(across),'photo');
 // A correction while live: asked first, and "Cancel" changes nothing.
 const other=await open('executive-creative.html','two');await other.selectOption('#campaign',across);await view(other);await choose(page,across);await view(page);assert.equal(await page.inputValue('#fix-note'),NOTE);assert.equal(await page.locator('#type-form [name=people-fix]:checked').inputValue(),'amanda');await shot(page,'correct');
 await press(page,'#fix-save','Nothing was changed, so nothing was saved');await page.fill('#fix-note','Synthetic picture, corrected owner and date');page.answer=false;await press(page,'#fix-save','Nothing was changed.');assert.match(page.asked.at(-1),/takes 1 published campaign off the website: QA Across/);assert.equal(await shown(across),'photo');
 page.answer=true;await press(page,'#fix-save','Correction saved. Next: a new combined review');assert.equal(await shown(across),'hidden');assert.match(await page.locator('#handoff').innerText(),/Combined quality review\s*To do/);
 await other.fill('#fix-note','Synthetic note by the second administrator');await press(other,'#fix-save','changed after you opened it');assert.match((await row(`select source_note n from rose_exec_assets where campaign_id='${across}'`)).n,/corrected owner/);
 assert.match((await row(`select string_agg(detail,' ') d from rose_exec_events where campaign_id='${across}' and event='artwork_corrected'`)).d,/Before: \{"note": "Synthetic picture, own work, use agreed"\}/);
 await review('QA Across',AMANDA);assert.equal(await shown(across),'photo');
 pass('a correction names the live campaign first, cancel changes nothing, the approval ends, the old value is logged, and a second administrator with an old view is refused');

 // References: disable, blocked with a reason, replace, unlink.
 await saveRef(page,'Synthetic likeness two, agreed');const coat=await campaign('QA Coat');await choose(page,coat);await fill(page,'amanda','likeness one');await press(page,'#image-form button','Image stored privately');
 await page.locator('#references article',{hasText:'likeness one'}).getByRole('button').click();await page.locator('#reference-use').waitFor();assert.match(await page.locator('#reference-now').innerText(),/3 saved artwork records use it and keep it/);assert.equal(await page.locator('#attach-form').isVisible(),false);await shot(page,'reference');await press(page,'#reference-toggle','Disabled for new use');
 assert.equal(await page.locator('#likeness option',{hasText:'likeness one'}).count(),0);
 {const [file]=await Promise.all([page.waitForEvent('download'),page.click('#packet')]),ids=await api.sql("select string_agg(id::text,',') from rose_exec_assets where kind='likeness' and disabled_at is null");assert.deepEqual(JSON.parse(fs.readFileSync(await file.path(),'utf8')).authorized_reference_ids,ids.trim().split(','));await api.idle()}
 assert.equal(await shown(across),'photo');await page.selectOption('#campaign',coat);assert.match(await page.locator('#next-step').innerText()+await page.locator('#handoff').innerText(),/disabled for new use\. Open the artwork and choose another/);
 await view(page);assert.equal(await page.locator('#attach-form').isVisible(),false);assert.match(await page.locator('#attach-block').innerText(),/cannot be attached yet.*disabled/);await shot(page,'blocked');await pickRef(page,'#likeness-fix','likeness two');await press(page,'#fix-save','Correction saved.');await attach(page);
 await view(page);await page.selectOption('#likeness-fix','');await press(page,'#fix-save','look at it and attach it again');await page.waitForFunction(()=>/no likeness reference/.test(document.querySelector('#handoff').textContent));
 await view(page);await page.check('#type-form [value=none]');assert.equal(await page.locator('#likeness-fix').isVisible(),false);await press(page,'#fix-save','Correction saved.');await attach(page);await shop(page);await review('QA Coat',NONE,false);
 assert.equal(Number(await api.sql("select count(*) from storage.objects o join rose_exec_assets a on a.object_path=o.name")),Number(await api.sql('select count(*) from rose_exec_assets')));
 pass('a reference can be disabled, replaced and unlinked; the page names the reason and the next step; no record or file is gone');

 // The defect found in the reproduction: a note saved earlier that the gate never accepts.
 const stuck=await campaign('QA Stuck');await choose(page,stuck);await fill(page,'none');await press(page,'#image-form button','Image stored privately');await attach(page);await shop(page);await api.sql(`update rose_exec_assets set source_note='my      own      photo' where campaign_id='${stuck}'`);await tick();
 const ec=await open('executive.html');assert.match(await card(ec,'QA Stuck').innerText(),/note saved with this artwork is too short to count as evidence\. Open it and correct the note/i);await shot(ec,'stuck');await choose(page,stuck);assert.match(await page.locator('#next-step').innerText(),/too short to count as evidence/);assert.equal((await steps(page))[3],'Needs attention');
 await view(page);await page.fill('#fix-note','My own photo, taken in December');api.fail.rose_exec_correct_artwork=['lost'];await press(page,'#fix-save','not confirmed as saved');await choose(page,stuck);assert.match(await page.locator('#next-step').innerText(),/Ready for the separate combined review/);await review('QA Stuck',NONE,false);
 pass('a campaign stuck on an unreadable note is named on both pages and only needs the note corrected');
 // The page never says "ready" when the database does not. Before the review, after it, and without an answer.
 const ended=await campaign('QA Ended'),end=when=>api.sql(`update shopping_offers set unpublish_at=${when} where id=(select product_id from rose_exec_campaigns where id='${ended}')`),next=()=>page.locator('#next-step').innerText(),both=async()=>await next()+await page.locator('#handoff').innerText();
 await choose(page,ended);await fill(page,'none');await press(page,'#image-form button','Image stored privately');await attach(page);await shop(page);assert.match(await next(),/Ready for the separate combined review/);
 const over=async()=>{await end("now()-interval '1 day'");await choose(page,ended);assert.match(await next(),/expired, ended or was withdrawn.*Shop Manager/s);assert.doesNotMatch(await both(),/Ready for the separate|new combined review is needed/);
  await ec.click('#refresh');await card(ec,'QA Ended').getByText('An available product').waitFor();await api.idle();const seen=await card(ec,'QA Ended').innerText();assert.doesNotMatch(seen,/Ready for the separate/);await card(ec,'QA Ended').locator('summary',{hasText:'Campaign tasks'}).click();assert.match(await card(ec,'QA Ended').innerText(),/cannot be reviewed or published/)};
 await over();assert.equal((await steps(page))[4],'Needs attention');await shot(page,'ended');
 await end('null');api.fail.rose_exec_publication_queue=['error'];await page.click('#refresh');await page.waitForFunction(()=>/could not be verified/.test(document.querySelector('#next-step').textContent));await api.idle();assert.doesNotMatch(await both(),/Ready for the separate/);
 await choose(page,ended);assert.match(await next(),/Ready for the separate combined review/);await review('QA Ended',NONE,false);await over();
 pass('an expired product or an unanswered readiness check is named on both pages, before and after approval, and is never called ready');
 await fits(page);assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}})().catch(e=>{console.error('FAIL '+width+'px',e.stack||e);process.exitCode=1;server.close()});
