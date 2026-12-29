// One image of each type from import to the public product page: Creative Production, the combined review in
// Executive Command Center, Publish, then a visitor. The stateful stand-in follows the rules of the database
// file, which tests/executive-image-type.sql tests for real. Synthetic images only.
const {variant,launch,isApi,fileList,assetRows,noPeople}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const PID='123e4567-e89b-12d3-a456-426614174000',CID='123e4567-e89b-12d3-a456-426614174001',REV='2026-12-20T12:00:00Z',LINK='https://go.shopmy.us/p/TEST-FIXTURE',NOTE='Synthetic note for the image type test',LIKE='references/likeness.png';
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','content-range':'0-0/1'};
const product={id:PID,name:'QA Dress',category:'fashion',url:'https://retailer.example/dress',image:'',description:'A synthetic product.',status:'published',catalog:{},effective_catalog:{brand:'QA Brand',department:'fashion'}};
const types={photo:{is:/Real photo\. No part was made or changed with AI/,label:'Campaign photo.',alt:'Campaign photo for QA Dress'},layout:{is:/Layout made from a real photo or product image\. No part was made or changed with AI/,label:'Campaign image made from a photo.',alt:'Campaign image for QA Dress'},
 ai:{is:/AI-generated or AI-edited, in whole or in part/,label:'AI-generated image, for illustration only. It is not a real photo of Amanda and does not mean she has used this product.',alt:'AI-generated illustration for QA Dress'}};
let browser,base,png;
async function world(width){
 const context=await browser.newContext({viewport:{width,height:900}}),b={assets:[{id:'like',kind:'likeness',object_path:LIKE,source_note:'Synthetic likeness authorization',created_at:REV}],files:new Map([[LIKE,variant(png,'another photo')]]),image:null,review:null,live:null,times:0,anonymous:[]};
 const art=()=>b.assets.find(a=>a.id===b.image?.asset_id),fp=()=>art()?.image_type?require('node:crypto').createHash('sha256').update(JSON.stringify([b.image,art()])).digest('hex'):null;
 const ready=()=>!!fp()&&b.review?.fingerprint===fp(),isLive=()=>ready()&&b.live?.fingerprint===fp();
 const gate=()=>({campaign_id:CID,ready:ready(),approved:ready(),releasable:ready(),release_blockers:ready()?[]:['not_ready'],state:ready()?'ready':fp()?'review_required':'incomplete',fingerprint:fp(),missing:!b.image?['image']:fp()?[]:['image_type'],review:null,
  preview:fp()&&{product_id:PID,name:product.name,retailer_url:product.url,affiliate_url:LINK,caption:'Synthetic caption',artwork_path:art().object_path,image_type:art().image_type},publication:{channel:'website',social:'not_built',state:isLive()?'live':b.live?'lapsed':'none',available:ready()&&!isLive(),release_id:b.live?'r1':null,public_path:b.live?.path||null,published_at:REV}});
 await context.route('https://go.shopmy.us/**',r=>r.fulfill({contentType:'text/html',body:'stand-in'}));
 await context.route(isApi,async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname,method=req.method(),name=p.split('/').pop(),send=(v,status=200)=>route.fulfill({status,headers:cors,contentType:'application/json',body:JSON.stringify(v)}),j=()=>req.postDataJSON();
  if(method==='OPTIONS')return send(null);
  if(name==='user')return send({id:'one',email:'one@x.test'});if(name==='shop_admins')return send([{user_id:'one'}]);
  if(name==='rose_public_catalog')return send([product]);if(name==='rose_public_campaign'){const v=isLive()?{artwork:b.live.path,shop_url:LINK,image_type:art().image_type}:null;b.anonymous.push(v);return send(v)}
  if(name==='rose_exec_settings')return send([{id:true,paused:false,additional_budget_cents:0}]);
  if(name==='rose_exec_reviews')return send([]);
  if(name==='rose_exec_campaigns')return send([{id:CID,product_id:PID,status:ready()?'ready':'blocked',product:{name:product.name,url:product.url,source_updated_at:REV},created_at:REV}]);
  if(name==='rose_exec_tasks')return send([['creative','done'],['copy','done'],['affiliate','done',{evidence:NOTE}],['image',b.image?'done':'blocked',b.image],['quality',ready()?'done':'blocked'],['distribution',b.live?'done':'blocked']].map(([kind,status,output])=>({campaign_id:CID,kind,status,reason:'',output:output||{}})));
  if(name==='rose_exec_publication_queue')return send([gate()]);if(name==='rose_exec_release_problems')return send({files:[],next:null});
  if(name==='rose_exec_assets'){const old=noPeople(new URL(req.url()));if(old)return send(old,400)}if(name==='rose_exec_assets')return send(assetRows(b.assets,u));
  if(p.includes('/object/list/'))return send(fileList(b.files));
  const none=require('./executive-no-library.cjs')(u);if(none)return send(none,404);
  if(name==='rose_exec_register_asset'){const r=j();let a=b.assets.find(a=>a.object_path===r.p_path);if(!a)b.assets.push(a={id:'art'+b.assets.length,kind:r.p_kind,object_path:r.p_path,campaign_id:r.p_campaign,reference_id:r.p_reference,source_revision:REV,source_note:r.p_note,image_type:null,created_at:REV});return send(a.id)}
  if(name==='rose_exec_set_image_type'){const r=j(),a=b.assets.find(a=>a.id===r.p_asset);if(!Object.hasOwn(types,r.p_type))return send({message:'Choose how the image was made'},400);if(a.image_type&&a.image_type!==r.p_type&&b.image?.asset_id===a.id){b.image=null;b.review=null}a.image_type=r.p_type;return send(r.p_type)}
  if(name==='rose_exec_attach_asset'){b.image={asset_id:j().p_asset,evidence:j().p_evidence,recorded:++b.times};return send(null)}
  if(name==='rose_exec_review_campaign'){const r=j();b.sent=r;if(r.p_fingerprint!==fp()||r.p_checks.image_type!==true)return send({message:'Approval requires every check: image_type'},400);b.review={fingerprint:fp()};return send(gate())}
  if(name==='rose_exec_release_prepare'){b.live={path:'d'.repeat(64)+'.png',fingerprint:'preparing'};return send({release_id:'r1',state:'preparing',source_path:art().object_path,public_path:b.live.path,size:png.length,mimetype:'image/png'})}
  if(name==='rose_exec_release_publish'){b.live.fingerprint=fp();return send({state:'live',replaced:[]})}
  if(p.includes('/rose-campaign-public/'))return method==='POST'?send({Key:name}):route.fulfill({contentType:'image/png',headers:cors,body:png});
  if(p.includes('/rose-executive-assets/')){const key=decodeURIComponent(p.split('/rose-executive-assets/')[1]);if(method==='POST'){b.files.set(key,req.postDataBuffer());return send({Key:key})}return route.fulfill({contentType:'image/png',headers:cors,body:b.files.get(key)})}
  return send([]);
 });
 const errors=[],setup=await context.newPage();await setup.goto(base+'rose-executive.css');await setup.evaluate(()=>localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:'token',refresh_token:'r',expires_at:Date.now()+3600000,saved_at:Date.now(),email:'one@x.test'})));await setup.close();
 const go=async name=>{const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base+name);return page};
 const says=(page,t)=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t,{timeout:8000}).catch(async()=>{throw Error('Expected "'+t+'", saw "'+await page.locator('#status').textContent()+'"')});
 const fits=async page=>{const [a,c]=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);assert(a<=c,'horizontal overflow '+a+' > '+c)};
 return Object.assign(b,{context,errors,go,says,fits,shot:(page,name)=>process.env.SHOT_DIR?page.screenshot({path:path.join(process.env.SHOT_DIR,name+'-'+width+'.png'),fullPage:true}):null});
}
async function attach(b,page){
 // Straight after an import the picture is already open.
 if(!await page.locator('#attach-form').isVisible())await page.locator('#artwork button').first().click();await page.locator('#attach-form').waitFor();await page.fill('#image-evidence',NOTE);await page.check('#image-confirm');await page.click('#attach-form button');await b.says(page,'Reviewed image attached');
}
async function review(b,type){
 const page=await b.go('executive.html');await page.locator('summary',{hasText:'Review exact'}).click();const form=page.locator('form.review'),gate=page.locator('.gate'),box=form.locator('input[name=image_type]');
 assert.match(await gate.innerText(),types[type].is);assert((await gate.innerText()).includes('Label visitors will see: '+types[type].label));assert.match(await form.innerText(),RegExp('The image type is correct: '+types[type].is.source));assert.equal(await box.isChecked(),false);
 await form.locator('img').waitFor();await form.locator('textarea').fill(NOTE);
 for(const c of await form.locator('input[type=checkbox]').all())await c.check();
 await box.uncheck();await form.getByRole('button',{name:'Approve campaign'}).click();await b.says(page,'Confirm every check before approving');assert.equal(b.sent,undefined);
 await box.check();await b.fits(page);await b.shot(page,'type-review-'+type);await form.getByRole('button',{name:'Approve campaign'}).click();await b.says(page,'Campaign approved. Nothing was published.');
 await page.getByRole('button',{name:'Publish to website'}).click();await b.says(page,'Published to the website product page');await page.close();
}
async function shown(b,type){
 const page=await b.go('product.html?id='+PID),img=page.locator('.map-campaign figure img');await page.locator('.map-product h1').waitFor();
 if(!type){assert.equal(await page.locator('.map-campaign').count(),0);assert.equal(await page.locator('.map-button.primary').getAttribute('href'),product.url);await page.close();return}
 await page.locator('.map-campaign:not(.is-loading)').waitFor();assert.equal(await page.locator('.map-campaign figcaption').textContent(),types[type].label);assert.equal(await img.getAttribute('alt'),types[type].alt);assert.equal(await page.locator('#shop-disclosure').textContent(),'Affiliate link: Amanda may earn a commission if you buy through this button, at no additional cost to you. It opens through ShopMy.');
 for(const [other,t] of Object.entries(types))if(other!==type)assert(!(await page.locator('#shopping-app').innerText()).includes(t.label),'also shows the label for '+other);
 assert.deepEqual(Object.keys(b.anonymous.at(-1)).sort(),['artwork','image_type','shop_url']);await b.fits(page);await b.shot(page,'type-product-'+type);await page.close();
}
async function journey(width,type){
 const b=await world(width);let page=await b.go('executive-creative.html');await page.locator('#likeness option').nth(1).waitFor({state:'attached'});
 await page.check('#people [value=amanda]');await page.selectOption('#likeness','like');await page.setInputFiles('#image-file',{name:'a.png',mimeType:'image/png',buffer:png});await page.fill('#image-note',NOTE);
 assert.equal(await page.locator('#image-type input:checked').count(),0,'a type is preselected');await page.check('#image-type [value='+type+']');await b.fits(page);await b.shot(page,'type-import-'+type);
 await page.click('#image-form button');await b.says(page,'Image stored privately.');assert.equal(b.assets.at(-1).image_type,type);assert.equal(await page.locator('#image-type input:checked').count(),0,'the last choice stays selected for the next image');
 await attach(b,page);await shown(b,null);await review(b,type);await shown(b,type);
 // Corrected while live: the campaign disappears at once and returns only after a new review and Publish.
 const other=type==='ai'?'photo':'ai';await page.bringToFront();await page.click('#refresh');await b.says(page,'Done.');await page.locator('#artwork button').first().click();await page.locator('#fix summary').click();await page.locator('#type-form').waitFor();assert.match(await page.locator('#type-form').innerText(),/cancels the approval and takes a published campaign off/);
 await page.check('#type-form [value='+other+']');await b.shot(page,'type-correct-'+type);await page.click('#type-form button');await b.says(page,'Image type recorded');await shown(b,null);
 assert.equal(b.review,null);await attach(b,page);await shown(b,null);b.sent=undefined;await review(b,other);await shown(b,other);
 assert.deepEqual(b.errors,[]);await b.context.close();console.log('PASS '+width+'px '+type+': import, review, publish and label; corrected to '+other+' while live, hidden until reviewed and published again');
}
async function old(width){
 const b=await world(width);b.files.set('campaigns/'+CID+'/old.png',png);b.assets.push({id:'old',kind:'campaign_image',object_path:'campaigns/'+CID+'/old.png',campaign_id:CID,reference_id:'like',source_revision:REV,source_note:'Synthetic older artwork',created_at:REV});b.image={asset_id:'old',evidence:NOTE,recorded:0};
 let page=await b.go('executive.html');await page.locator('.gate').waitFor();assert.match(await page.locator('.gate').innerText(),/Open it in Creative Production and record the image type/);assert.equal(await page.locator('form.review').count(),0);assert.equal(await page.getByRole('button',{name:'Publish to website'}).count(),0);await b.fits(page);await b.shot(page,'type-missing');await page.close();
 page=await b.go('executive-creative.html');await page.getByText('Image type not recorded. View the image to record it.').waitFor();assert.match(await page.locator('#next-step').innerText(),/record how it was made/);await page.locator('#artwork button').click();await page.check('#type-form [value=layout]');await page.click('#type-form button');await b.says(page,'Image type recorded');
 await review(b,'layout');await shown(b,'layout');assert.deepEqual(b.errors,[]);await b.context.close();console.log('PASS '+width+'px older artwork without a type cannot be reviewed; recording the type completes it');
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();
 try{
  const maker=await browser.newPage();png=Buffer.from(await maker.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=400;const x=c.getContext('2d');x.fillStyle='#85334c';x.fillRect(0,0,300,400);return c.toDataURL('image/png').split(',')[1]}),'base64');
  for(const width of [390,1440]){for(const type of Object.keys(types))await journey(width,type);await old(width)}
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
