// The ShopMy step on the real pages and the real SQL. Started by shopmy-pages.sh. Links and products are invented.
const {launch,variant,openShopmy}=require('../executive-browser-support.cjs'),{create,lit}=require('./live-api.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [,,db,w]=process.argv,width=Number(w),root=path.resolve(__dirname,'../..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'},NOTE='Synthetic picture, own work, use agreed',GO='https://go.shopmy.us/p/';
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
const pass=text=>console.log('PASS '+width+'px '+text),NONE='We couldn’t find one sure link. Paste it below.';
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/',browser=await launch(),api=create(db),errors=[];try{
 const m=await browser.newPage(),png=Buffer.from(await m.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=750;return c.toDataURL('image/png').split(',')[1]}),'base64');await m.close();
 let serial=0;const picture=()=>({name:'picture.png',mimeType:'image/png',buffer:variant(png,'picture '+String(++serial).padStart(4,'0'))});
 const tick=()=>api.sql('set role service_role; select public.rose_exec_tick()');
 const {open,says,shot,press,campaign,choose,fill,attach,shop,review,shown}=require('./page-steps.cjs')({browser,api,base,width,errors,picture,tick,NOTE,LINK:GO+'FIRST'});
 const CHECKS=['product_accuracy','people_shown','image_type','claims_and_disclosure','affiliate_attribution'];
 const saved=async c=>JSON.parse(await api.sql(`select json_build_object('status',status,'url',output->>'url','note',output->>'evidence','quality',(select status from rose_exec_tasks q where q.campaign_id=t.campaign_id and q.kind='quality')) from rose_exec_tasks t where campaign_id='${c}' and kind='affiliate'`));
 const card=page=>page.locator('#shopmy-card'),yes=page=>page.locator('#shopmy-yes'),offer=page=>page.locator('#shopmy-offer');
 // As a person pastes: the text arrives, then the page is told.
 const paste=(page,url)=>page.evaluate(url=>{const n=document.querySelector('#affiliate-url');n.focus();n.dispatchEvent(new ClipboardEvent('paste',{bubbles:true}));n.value=url;n.dispatchEvent(new Event('input',{bubbles:true}))},url);
 // Saves the changed product the way Shop Manager does, then assigns it again.
 const change=async(c,set)=>{const p=await api.sql(`update shopping_offers set ${set},updated_at=clock_timestamp() where id=(select product_id from rose_exec_campaigns where id='${c}') returning id`);await api.as('one',`select public.rose_exec_enqueue('${p}')`);await tick()};
 const presses=page=>page.evaluate(()=>{window.presses=0;if(!window.counting){window.counting=true;document.addEventListener('click',()=>window.presses++,true)}}),count=page=>page.evaluate(()=>window.presses);

 // ---- Nothing known yet: paste, open, answer. ----
 const coat=await campaign('QA Coat'),lamp=await campaign('QA Lamp');let page=await open('executive-creative.html');
 await choose(page,coat);await api.idle();assert.equal(await offer(page).innerText(),NONE);assert.equal(await card(page).isVisible(),false);await shot(page,'shopmy-none');
 for(const [bad,why] of [['https://retailer.example/QA%20Coat','not a ShopMy link'],['http://go.shopmy.us/p/x','not a ShopMy link'],['https://shopmy.us.evil.example/x','not a ShopMy link'],['https://go.shopmy.us/p/x?u=https://www.icloud.com/sharedalbum/FAKE','Remove the private photo link']]){await paste(page,bad);await says(page,why);assert.equal(await card(page).isVisible(),false)}
 await presses(page);await paste(page,GO+'FIRST');await card(page).waitFor();assert(await yes(page).isDisabled());assert.match(await card(page).innerText(),/Product: QA Coat[\s\S]*FIRST[\s\S]*You pasted this link\.[\s\S]*Amanda’s own ShopMy link[\s\S]*color and size/);await shot(page,'shopmy-pasted');
 await yes(page).evaluate(b=>{b.disabled=false;b.click()});await says(page,'Open the link first');assert.equal((await saved(coat)).status,'blocked');await api.idle();
 await presses(page);const [tab,asked]=await Promise.all([page.waitForEvent('popup'),page.context().waitForEvent('request',q=>q.url()===GO+'FIRST'),page.click('#shopmy-open')]);await tab.waitForURL(GO+'FIRST');assert.equal((await asked.allHeaders()).referer,undefined);assert.equal(await tab.evaluate(()=>document.referrer),'');assert.equal(await tab.evaluate(()=>window.opener),null);await tab.close();
 assert(await yes(page).isEnabled());assert.equal((await saved(coat)).status,'blocked');await shot(page,'shopmy-opened');
 await yes(page).click();await says(page,'ShopMy link recorded. Nothing was published.');assert.equal(await count(page),2);await api.idle();
 assert.deepEqual(await saved(coat),{status:'done',url:GO+'FIRST',quality:(await saved(coat)).quality,note:'Pasted by an administrator. The administrator opened the link from the page and then pressed “Yes, this is the right product” below the question: Is this Amanda’s own ShopMy link, and does it open exactly this product, in the right color and size?'});
 assert.match(await offer(page).innerText(),/^Saved: https:\/\/go\.shopmy\.us\/p\/FIRST/);assert.equal(await page.inputValue('#affiliate-url'),'');assert.equal(await card(page).isVisible(),false);assert(await page.locator('#note').isVisible());
 await paste(page,GO+'FIRST');await says(page,'already saved for this product');assert.equal(await card(page).isVisible(),false);
 pass('no earlier link: says so; a pasted link is saved after opening it and one answer (paste and 2 presses), and never before');

 // ---- A link that only the database rule accepts, and one that another product uses. ----
 await choose(page,lamp);await paste(page,'https://shopmy.us/p/lämp');await card(page).waitFor();assert.equal(await page.locator('#shopmy-card .warn:visible').count(),0);await openShopmy(page);await press(page,'#shopmy-yes','ShopMy link recorded');assert.equal((await saved(lamp)).url,'https://shopmy.us/p/lämp');
 await paste(page,GO+'FIRST/?utm_source=x');await card(page).waitFor();assert.match(await card(page).innerText(),/already saved for “QA Coat”\. A ShopMy link normally belongs to one product/);assert(await yes(page).isDisabled());await shot(page,'shopmy-used-twice');
 await openShopmy(page);await press(page,'#shopmy-yes','ShopMy link recorded');assert.match((await saved(lamp)).note,/^Pasted by an administrator\. Shown before the decision: This link is already saved for “QA Coat”\./);
 await shop(page,GO+'LAMP');pass('a link the strict matcher refuses still works by pasting; a link of another product, also in another spelling, is named before the decision and in the note');

 // ---- Approve and publish, then change the product. ----
 await choose(page,coat);await fill(page,'none');await press(page,'#image-form button','Image stored privately');await attach(page);await tick();await review('QA Coat',CHECKS);assert.equal(await shown(coat),'photo');
 await choose(page,coat);await paste(page,GO+'SECOND');await openShopmy(page);page.answer=false;page.asked=[];const before=await saved(coat);await press(page,'#shopmy-yes','Nothing was changed.');assert.match(page.asked.join(),/takes a published campaign off the website: QA Coat\./);assert.deepEqual(await saved(coat),before);assert.equal(await shown(coat),'photo');page.answer=true;
 await page.fill('#affiliate-url','');await change(coat,`catalog=coalesce(catalog,'{}')||'{"imported_price":"12.00","imported_currency":"USD"}'`);assert.equal((await saved(coat)).url,null);
 await choose(page,coat);await card(page).waitFor();assert.match(await card(page).innerText(),/We found a link for this product[\s\S]*FIRST[\s\S]*An administrator approved this link for this product on \w/);assert(await yes(page).isDisabled());assert.equal((await saved(coat)).status==='done',false);assert.doesNotMatch(await card(page).innerText(),/after that/);await shot(page,'shopmy-earlier');
 await presses(page);await openShopmy(page);await press(page,'#shopmy-yes','ShopMy link recorded');assert.equal(await count(page),2);assert.match((await saved(coat)).note,/^Offered by the page: approved earlier for this product, on \d{4}-\d\d-\d\d\. The administrator opened/);
 pass('a live campaign is named before a new link takes it down; after a price change the approved link is offered with its date and saved with 2 presses');

 await change(coat,"url=url||'?variant=2',name='QA Coat Red'");await choose(page,coat);await card(page).waitFor();const possible=await card(page).innerText();assert.match(possible,/Possible match/);assert.match(possible,/Since then this changed for the product: shop address, name\. Check the color and size/);assert.notEqual((await saved(coat)).status,'done');await shot(page,'shopmy-possible');
 // Another change while the card is open: the answer no longer counts.
 await openShopmy(page);await change(coat,"description='Synthetic red'");await press(page,'#shopmy-yes','The product changed after this link was shown');assert.notEqual((await saved(coat)).status,'done');await card(page).waitFor();assert.match(await card(page).innerText(),/shop address, name, description/);assert(await yes(page).isDisabled());
 await openShopmy(page);await press(page,'#shopmy-yes','ShopMy link recorded');assert.match((await saved(coat)).note,/Possible match only\. Since then this changed/);
 pass('a changed address, name or description makes it a possible match that names the changes; a change after opening the link voids the answer');

 // Replaced after the approval, never reviewed, then edited: only the log still knows that a link was saved.
 await paste(page,GO+'REPLACED');await openShopmy(page);await press(page,'#shopmy-yes','ShopMy link recorded');await change(coat,"description='Synthetic replaced'");await choose(page,coat);await card(page).waitFor();assert.match(await card(page).innerText(),/FIRST[\s\S]*saved again for this product after that/);assert(await yes(page).isDisabled());
 // Replaced and reviewed later, without an approval.
 const later=await api.sql(`insert into rose_exec_reviews(campaign_id,decision,fingerprint,binding,checks,evidence,offer_status,reviewer,created_at) select campaign_id,'rejected',fingerprint,jsonb_set(binding,'{affiliate,url}','"${GO}REPLACED"'),checks,evidence,offer_status,reviewer,created_at+interval '1 second' from rose_exec_reviews where campaign_id='${coat}' limit 1 returning id`);
 await press(page,'#refresh','Done.');await api.idle();assert.match(await card(page).innerText(),/Possible match[\s\S]*FIRST[\s\S]*Another ShopMy link was used for this product after that/);assert(await yes(page).isDisabled());await shot(page,'shopmy-replaced');await api.sql(`delete from rose_exec_reviews where id=${lit(later.split('\n')[0])}`);await choose(page,lamp);
 pass('an earlier link that was replaced after its approval says so before it is opened');

 // ---- Several earlier links. The second approval is copied in, with another link. ----
 await api.sql(`insert into rose_exec_reviews(campaign_id,decision,fingerprint,binding,checks,evidence,offer_status,reviewer,created_at) select campaign_id,decision,fingerprint,jsonb_set(binding,'{affiliate,url}','"${GO}SECOND"'),checks,evidence,offer_status,reviewer,created_at-interval '9 days' from rose_exec_reviews where campaign_id='${coat}'`);
 await change(coat,"description='Synthetic again'");await choose(page,coat);await offer(page).getByText('2 earlier links').waitFor();assert(( await offer(page).innerText()).startsWith(NONE));assert.equal(await card(page).isVisible(),false);await shot(page,'shopmy-several');
 await offer(page).locator('.item').filter({hasText:'SECOND'}).getByRole('button').click();assert.match(await card(page).innerText(),/SECOND/);await openShopmy(page);
 await offer(page).locator('.item').filter({hasText:'FIRST'}).getByRole('button').click();assert(await yes(page).isDisabled());await offer(page).locator('.item').filter({hasText:'SECOND'}).getByRole('button').click();assert(await yes(page).isDisabled());
 await openShopmy(page);await press(page,'#shopmy-yes','ShopMy link recorded');assert.equal((await saved(coat)).url,GO+'SECOND');
 pass('several earlier links are listed and none is chosen; choosing another one asks to open that one');

 // ---- Two administrators. ----
 const bag=await campaign('QA Bag'),two=await open('executive-creative.html','two');await choose(page,bag);await choose(two,bag);await api.idle();
 await paste(page,GO+'MINE');await openShopmy(page);await shop(two,GO+'THEIRS');await press(page,'#shopmy-yes','Another administrator saved a ShopMy link for this product in the meantime');assert.equal((await saved(bag)).url,GO+'THEIRS');assert.match(await offer(page).innerText(),/THEIRS/);assert.match(await card(page).innerText(),/MINE/);
 await choose(two,lamp);await paste(page,GO+'NEW');await openShopmy(page);await shop(two,GO+'NEW');await press(page,'#shopmy-yes','Something about this link changed after it was shown');assert.match(await card(page).innerText(),/already saved for “QA Lamp”/);assert(await yes(page).isDisabled());assert.equal((await saved(bag)).url,GO+'THEIRS');await two.context().close();
 pass('two administrators: a link saved meanwhile for this or another product stops the save and is shown');

 // ---- Lost replies, failed lookups, blocked pop-ups, sign-out. ----
 await paste(page,GO+'BAG');await openShopmy(page);api.fail.rose_exec_attach_affiliate=['error'];await press(page,'#shopmy-yes','This was not confirmed as saved');assert.equal((await saved(bag)).url,GO+'THEIRS');assert(await yes(page).isEnabled());
 api.fail.rose_exec_tasks=['error'];await press(page,'#shopmy-yes','could not be checked whether something changed, so nothing was saved');assert.equal((await saved(bag)).url,GO+'THEIRS');
 api.fail.rose_exec_attach_affiliate=['lost'];await press(page,'#shopmy-yes','ShopMy link recorded');assert.equal((await saved(bag)).url,GO+'BAG');
 api.fail.rose_exec_reviews=['error'];await press(page,'#refresh','Done.');assert.match(await offer(page).innerText(),/could not be looked up/);await paste(page,GO+'BAG2');await says(page,'could not be looked up');await press(page,'#refresh','Done.');assert.match(await offer(page).innerText(),/^Saved/);
 await page.evaluate(()=>{window.realOpen=window.open;window.open=()=>null});await paste(page,GO+'BLOCKED');await page.click('#shopmy-open');assert.match(await page.locator('#shopmy-blocked').innerText(),/blocked the new page/);assert(await yes(page).isDisabled());await shot(page,'shopmy-blocked');
 const [plain]=await Promise.all([page.waitForEvent('popup'),page.click('#shopmy-blocked a')]);await plain.waitForURL(GO+'BLOCKED');await plain.close();assert(await yes(page).isDisabled());
 // Another window long after the press proves nothing; right after the press it does.
 const hide=()=>page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden});
 await page.waitForTimeout(3200);await hide();assert(await yes(page).isDisabled());
 await page.evaluate(()=>document.querySelector('#shopmy-blocked a').addEventListener('click',e=>e.preventDefault()));await page.click('#shopmy-blocked a');await hide();assert(await yes(page).isEnabled());
 await page.evaluate(()=>{window.open=window.realOpen});await page.selectOption('#campaign',lamp);await api.idle();await page.selectOption('#campaign',bag);await api.idle();assert.equal(await card(page).isVisible(),false);assert.equal(await page.inputValue('#affiliate-url'),'');
 // Saved long ago without a usable note: the same link is offered again, and answering makes it count.
 await api.sql(`update rose_exec_tasks set output=jsonb_set(output,'{evidence}','"short"') where campaign_id='${bag}' and kind='affiliate'`);await press(page,'#refresh','Done.');await card(page).waitFor();await api.idle();assert.match(await offer(page).innerText(),/does not count yet: https:\/\/go\.shopmy\.us\/p\/BAG[\s\S]*saved for this product before, but without a usable note/);await openShopmy(page);await press(page,'#shopmy-yes','ShopMy link recorded');assert.match((await saved(bag)).note,/^Saved earlier for this product, without a usable note\. The administrator opened/);
 await paste(page,GO+'LAST');await openShopmy(page);await page.click('#logout');await page.locator('#auth').waitFor();assert.doesNotMatch(await page.evaluate(()=>document.querySelector('#workspace').textContent+document.querySelector('#affiliate-url').value),/go\.shopmy\.us\/p\//);assert.equal((await saved(bag)).url,GO+'BAG');
 pass('a lost reply, a failed save or lookup and a blocked pop-up never save unseen or lose the entry; another campaign or sign-out clears the card; an old link without a usable note is offered again');
 assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}})().catch(e=>{console.error('FAIL '+width+'px',e.stack||e);process.exitCode=1;server.close()});
