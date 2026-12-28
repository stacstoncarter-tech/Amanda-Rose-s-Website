'use strict';
// What an administrator does on the two pages, shared by the browser tests on the real SQL.
const {lit}=require('./live-api.cjs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=({browser,api,base,width,errors,picture,tick,NOTE,LINK})=>{
 const open=async(file,who='one',ready='#workspace')=>{const c=await api.context(browser,{viewport:{width,height:844},who}),page=await c.newPage();page.on('pageerror',e=>errors.push(e.message));page.answer=true;page.asked=[];page.on('dialog',d=>{page.asked.push(d.message());return page.answer?d.accept():d.dismiss()});await page.goto(base+file);await page.locator(ready).waitFor();await page.waitForLoadState('networkidle');return page};
 const says=(page,t)=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t,{timeout:15000}).catch(async()=>{throw Error('Expected "'+t+'", saw "'+await page.locator('#status').textContent()+'"')});
 const fits=async page=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width),shot=async(page,name)=>{await fits(page);if(process.env.SHOT_DIR)await page.screenshot({path:path.join(process.env.SHOT_DIR,'pages-'+name+'-'+width+'.png'),fullPage:true})};
 const press=async(page,selector,text)=>{await page.evaluate(()=>{document.querySelector('#status').textContent=''});await page.click(selector);await says(page,text);await api.idle()};
 const campaign=async name=>{const p=await api.sql(`insert into shopping_offers(name,category,url,image,description,status) values(${lit(name)},'fashion','https://retailer.example/${encodeURIComponent(name)}','','Synthetic','published') returning id`);const c=await api.as('one',`select public.rose_exec_enqueue('${p}')`);await tick();return c};
 const choose=async(page,c)=>{await press(page,'#refresh','Done.');await page.selectOption('#campaign',c)};
 const pickRef=async(page,sel,text)=>page.selectOption(sel,await page.locator(sel+' option',{hasText:text}).first().getAttribute('value'));
 const fill=async(page,people,ref,note=NOTE)=>{await page.setInputFiles('#image-file',picture());await page.check(`#people [value=${people}]`);if(people==='amanda')await page.check('#child [value=no]');if(ref)await pickRef(page,'#likeness',ref);await page.check('#image-type [value=photo]');await page.fill('#image-note',note)};
 const saveRef=async(page,note)=>{await page.setInputFiles('#reference-file',picture());await page.fill('#reference-note',note);await page.check('#reference-confirm');await press(page,'#reference-form button','Reference saved privately')};
 const view=async(page,n=0)=>{await page.locator('#artwork button').nth(n).click();await page.waitForFunction(()=>document.querySelector('#preview').naturalWidth&&/loaded/.test(document.querySelector('#status').textContent))};
 const correct=async page=>{const s=page.locator('#fix:not([open]) > summary');if(await s.isVisible())await s.click()};
 const attach=async page=>{await view(page);await page.fill('#image-evidence','I compared this picture with the product');await page.check('#image-confirm');await press(page,'#attach-form button','Reviewed image attached')};
 const shop=async page=>{await page.fill('#affiliate-url',LINK);await page.fill('#affiliate-note','Synthetic creator account record');await page.check('#affiliate-confirm');await press(page,'#affiliate-form button','ShopMy link recorded')};
 const steps=page=>page.$$eval('#handoff li .pill',n=>n.map(x=>x.textContent));
 const card=(page,name)=>page.locator('#campaigns article').filter({has:page.locator('h3',{hasText:name})});
 const review=async(name,asked,publish=true)=>{const page=await open('executive.html'),box=card(page,name);await box.locator('summary',{hasText:'Review exact'}).click();const names=await box.locator('.review input[type=checkbox]').evaluateAll(n=>n.map(x=>x.name));assert.deepEqual(names,asked);
  await box.locator('.review img').waitFor();for(const i of await box.locator('.review input[type=checkbox]').all())await i.check();await box.locator('.review textarea').fill('Synthetic combined review of everything');await shot(page,'review-'+name.replace(/\W+/g,'-'));const words=await box.locator('.gate').innerText();
  await box.getByRole('button',{name:'Approve campaign'}).click();await says(page,'Campaign approved');if(publish){await box.getByRole('button',{name:'Publish to website'}).click();await says(page,'Published to the website product page')}await page.context().close();return words};
 const shown=c=>api.as(null,`select coalesce(public.rose_public_campaign((select product_id from public.rose_exec_campaigns where id='${c}'))->>'image_type','hidden')`).catch(()=>api.sql(`select coalesce(public.rose_public_campaign((select product_id from public.rose_exec_campaigns where id='${c}'))->>'image_type','hidden')`));
 return {open,says,shot,fits,press,campaign,choose,pickRef,fill,saveRef,view,correct,attach,shop,steps,card,review,shown};
};
