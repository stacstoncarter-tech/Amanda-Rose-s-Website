// The social publishing page in the browser with a scripted database. Synthetic data; nothing real is contacted.
const {launch,isApi}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file))});
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'},C='11111111-1111-4111-8111-111111111111',ME='22222222-2222-4222-8222-222222222222',OTHER='33333333-3333-4333-8333-333333333333';
const opening='Affiliate link: Amanda may earn a commission if you buy.\nCampaign photo.',url='https://go.shopmy.us/p/TEST-FIXTURE';
const svg=(w,h)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#b9a"/></svg>`;
const post=(id,state,over={})=>({id,campaign_id:C,release_id:'r',platform:'instagram',account:'17840000000000001',account_name:'qa_instagram',product_name:'QA Lamp',image_type:'photo',body:opening+'\n\n<b>QA</b> Lamp\n\n'+url,scheduled_at:'2030-01-10T15:00:00Z',expires_at:'2030-01-10T17:00:00Z',state,reason:null,remote_id:null,permalink:null,sent_at:null,readback:null,campaign_live:true,events:[{at:'2030-01-09T15:00:00Z',event:'approved',reason:null}],...over});
let browser,base,passed=0;const pass=n=>{passed++;console.log('PASS '+n)};
const wide=page=>page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]).then(([a,b])=>assert(a<=b,'horizontal overflow '+a+' > '+b));
const shot=(page,name)=>process.env.SHOT_DIR?page.screenshot({path:path.join(process.env.SHOT_DIR,name+'.png'),fullPage:true}):null;
async function open(width,over={}){
 const context=await browser.newContext({viewport:{width,height:900},timezoneId:'Europe/London'});
 const b={context,me:ME,admin:true,calls:[],image:svg(1000,1000),posts:[],fail:{},settings:{enabled:false,instagram_enabled:false,instagram_account:null,instagram_name:null,facebook_enabled:false,facebook_account:null,facebook_name:null,time_zone:'America/New_York',sender_seen_at:null},...over};
 await context.addInitScript(()=>{if(!localStorage.getItem('rose_admin_session_v1')&&!sessionStorage.getItem('started')){sessionStorage.setItem('started','1');localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:'t',refresh_token:'r',expires_at:Date.now()+3600000,lifetime:3600000,saved_at:Date.now(),email:'qa@example.test'}))}});
 await context.route(isApi,async route=>{
  const req=route.request(),p=new URL(req.url()).pathname,send=(v,status=200)=>route.fulfill({status,headers:cors,contentType:'application/json',body:JSON.stringify(v)});
  if(req.method()==='OPTIONS')return send(null);
  if(p==='/auth/v1/user')return send({id:b.me,email:'qa@example.test'});if(p==='/auth/v1/logout')return send({});
  if(p==='/rest/v1/shop_admins')return send(b.admin?[{user_id:b.me}]:[]);
  if(p.includes('/object/public/rose-campaign-public/'))return route.fulfill({contentType:'image/svg+xml',body:b.image});
  if(!p.includes('/rpc/rose_social_'))return route.fallback();
  const name=p.split('rose_social_')[1],body=req.postDataJSON();if(name!=='overview')b.calls.push([name,body]);
  if(b.fail[name]){const f=b.fail[name];if(!f.keep)delete b.fail[name];return f==='offline'?route.abort('failed'):send({message:f.message,code:f.code},f.status||400)}
  const s=b.settings;
  if(name==='overview')return send({settings:s,paused:!!b.paused,now:new Date().toISOString(),campaigns:b.campaigns||[{id:C,name:'QA Lamp'}],posts:b.posts});
  if(name==='switch')s[body.p_which==='all'?'enabled':body.p_which+'_enabled']=body.p_on;
  if(name==='configure'){s[body.p_platform+'_account']=body.p_account;s[body.p_platform+'_name']=body.p_name}
  if(name==='draft')return send({platform:body.p_platform,account:s[body.p_platform+'_account'],account_name:s[body.p_platform+'_name'],release_id:'r',fingerprint:'f',image_path:'a.jpeg',image_type:'photo',alt_text:'Campaign photo for QA Lamp',product_name:'QA Lamp',shop_url:url,opening,body:opening+'\n\nDiscover QA Lamp.\n\n'+url,limit:2200,time_zone:s.time_zone,problem:b.problem||null});
  if(name==='approve')b.posts.unshift(post('p-new','scheduled',{platform:body.p_platform,body:body.p_body}));
  if(name==='cancel')b.posts.find(x=>x.id===body.p_post).state='cancelled';
  if(name==='resolve')b.posts.find(x=>x.id===body.p_post).state=body.p_found?'closed_found':'closed_not_found';
  if(name==='remove')b.posts.find(x=>x.id===body.p_post).state=body.p_by_hand?'removed':'removal_requested';
  return send(null);
 });
 const page=await context.newPage();b.errors=[];page.on('pageerror',e=>b.errors.push(e.message));b.ask=[];page.on('dialog',d=>{b.ask.push(d.message());return b.refuse?d.dismiss():d.accept()});
 await page.goto(base+'executive-social.html');b.page=page;b.status=t=>page.waitForFunction(x=>document.querySelector('#status').textContent.includes(x),t);return b;
}
const ready={instagram_account:'17840000000000001',instagram_name:'qa_instagram',facebook_account:'100000000000001',facebook_name:'QA Page'};
async function width(w){
 let b=await open(w),{page}=b;await page.locator('#workspace').waitFor();
 assert.match(await page.locator('#sending').textContent(),/^OFF\. Nothing is sent/);assert.match(await page.locator('#sender').textContent(),/never run/);
 const ig=page.locator('.account[data-platform=instagram]');await ig.locator('[name=account]').fill('17840000000000001');await ig.locator('[name=name]').fill('qa_instagram');await ig.locator('button').click();await b.status('account saved');
 await page.getByRole('button',{name:'Prepare draft'}).click();await b.status('Draft ready');
 assert.match(await page.locator('#draft-account').textContent(),/qa_instagram \(ID 17840000000000001\)/);assert.equal((await page.locator('#body').inputValue()).split('\n')[0],'Affiliate link: Amanda may earn a commission if you buy.');
 assert.match(await page.locator('#when-label').textContent(),/America\/New York/);await wide(page);await shot(page,'social-draft-'+w);
 // Not without the box; and any later edit clears it.
 await page.locator('#when').fill('2030-01-10T10:00');await page.locator('#approve').click();assert(!b.calls.some(c=>c[0]==='approve'));
 await page.locator('#sure').check();await page.locator('#body').fill(opening+'\n\nEdited.\n\n'+url);assert.equal(await page.locator('#sure').isChecked(),false);
 await page.locator('#sure').check();await page.locator('#when').fill('2030-11-03T01:30');assert.equal(await page.locator('#sure').isChecked(),false);
 b.fail.approve={message:'That time happens twice because the clocks go back. Choose the first or the second'};await page.locator('#sure').check();await page.locator('#approve').click();await b.status('happens twice');await page.locator('#twice').waitFor();
 assert.match(await page.locator('#body').inputValue(),/Edited/,'the text was lost after a refusal');
 b.fail.approve={message:'JWT expired',code:'PGRST303',status:401};await page.locator('#occurrence').selectOption('second');await page.locator('#sure').check();await page.locator('#approve').click();await b.status('The sign-in was no longer accepted, so nothing was saved. Your entries are kept; try again.');assert.match(await page.locator('#body').inputValue(),/Edited/);assert(!/JWT/.test(await page.locator('body').innerText()));
 await page.locator('#occurrence').selectOption('second');await page.locator('#sure').check();await page.locator('#approve').click();await b.status('Approved and scheduled');
 assert.deepEqual(b.calls.at(-1),['approve',{p_campaign:C,p_platform:'instagram',p_shown:{account:'17840000000000001',release_id:'r',fingerprint:'f',image_path:'a.jpeg',time_zone:'America/New_York'},p_body:opening+'\n\nEdited.\n\n'+url,p_local:'2030-11-03T01:30',p_occurrence:'second',p_window_minutes:120}]);
 assert.equal(await page.locator('#approve-form').isHidden(),true);
 await page.getByRole('button',{name:'Cancel post'}).click();await b.status('Cancelled');
 b.refuse=true;await page.getByRole('button',{name:'Turn on all sending'}).click();assert.equal(b.settings.enabled,false);b.refuse=false;await page.getByRole('button',{name:'Turn on all sending'}).click();await b.status('Turned on all sending');await page.getByRole('button',{name:'Turn on Instagram'}).click();await b.status('Turned on Instagram');assert.match(await page.locator('#sending').textContent(),/^ON for Instagram\./);
 await page.getByRole('button',{name:'Turn off all sending'}).click();await b.status('Turned off');assert.equal(b.ask.length,3,'turning off must not ask');assert.deepEqual(b.errors,[]);await b.context.close();
 pass(w+'px: accounts, draft, edit, repeated hour, approve, cancel and switches');

 const states=[post('1','sent',{sent_at:'2030-01-10T15:01:00Z',readback:'matched',remote_id:'1',permalink:'https://www.instagram.com/p/QA/'}),post('2','sent',{platform:'facebook',image_type:'ai',sent_at:'2030-01-10T15:01:00Z',readback:'different',remote_id:'2',campaign_live:false,permalink:'javascript:alert(1)'}),post('3','needs_review',{reason:'no_answer'}),post('4','failed',{reason:'meta_190'}),post('5','void',{reason:'campaign_changed'}),post('6','missed',{reason:'not_sent_in_time'}),post('7','remove_by_hand',{reason:'meta_10',remote_id:'7'})];
 b=await open(w,{posts:states,settings:{enabled:true,instagram_enabled:true,facebook_enabled:true,time_zone:'America/New_York',sender_seen_at:new Date(Date.now()-3600000).toISOString(),...ready}});page=b.page;await page.locator('#posts article').first().waitFor();
 const text=i=>page.locator('#posts article').nth(i).innerText();
 assert.match(await page.locator('#sender').textContent(),/too long ago/);assert.match(await text(0),/match the approval\. The picture is not compared/);assert.match(await text(0),/10:01/,'time not in the owner’s zone');
 assert.match(await text(1),/DIFFERENT/);assert.match(await text(1),/paid partnership label and AI label are not added/);assert.match(await text(1),/no longer live on the website, but this post is still public/);assert.equal(await page.locator('#posts a').count(),1,'unsafe link shown');
 assert.match(await text(2),/may or may not be public/);assert.match(await text(3),/no longer accepts the access token/);assert.match(await text(6),/delete the post there/);
 await page.locator('#posts summary').first().click();assert.equal(await page.locator('#posts b').count(),0,'markup was rendered');await wide(page);await shot(page,'social-posts-'+w);
 await page.getByRole('button',{name:'It is there'}).click();await b.status('Recorded as posted');await page.getByRole('button',{name:'Remove from Facebook'}).click();await b.status('Removal requested');
 assert.deepEqual(b.calls,[['resolve',{p_post:'3',p_found:true}],['remove',{p_post:'2'}]]);assert.match(b.ask.at(-1),/cannot be undone/);
 b.fail.cancel='offline';b.fail.overview={message:'database down'};await page.locator('#refresh').click();await b.status('database down');assert.deepEqual(b.errors,[]);await b.context.close();
 pass(w+'px: every result is explained, unclear posts and removals need a person');

 b=await open(w,{image:svg(1000,2000),settings:{enabled:false,time_zone:'America/New_York',sender_seen_at:null,...ready}});page=b.page;await page.locator('#workspace').waitFor();await page.getByRole('button',{name:'Prepare draft'}).click();await page.locator('#draft-problem').waitFor();assert.match(await page.locator('#draft-problem').textContent(),/1000 × 2000/);assert.equal(await page.locator('#approve').isDisabled(),true);
 await page.locator('#platform').selectOption('facebook');await page.getByRole('button',{name:'Prepare draft'}).click();await page.waitForFunction(()=>/Facebook/.test(document.querySelector('#draft-title').textContent)&&!document.querySelector('#approve').disabled);
 // Another administrator, then a sign-out in another tab.
 b.me=OTHER;await page.locator('#when').fill('2030-01-10T10:00');await page.locator('#sure').check();await page.locator('#approve').click();await b.status('different administrator');assert(!b.calls.some(c=>c[0]==='approve'));assert.equal(await page.locator('#body').inputValue(),'');
 const tab=await b.context.newPage();await tab.goto(base+'rose-supabase.js');await tab.evaluate(()=>localStorage.removeItem('rose_admin_session_v1'));await page.locator('#auth').waitFor();assert.equal(await page.locator('#workspace').isHidden(),true);assert.equal((await page.locator('#posts').textContent())+(await page.locator('.account [name=account]').first().inputValue()),'');await wide(page);assert.deepEqual(b.errors,[]);await b.context.close();
 b=await open(w,{admin:false});await b.page.locator('#auth').waitFor();assert.equal(b.calls.length,0);await b.context.close();
 b=await open(w,{paused:true,posts:[post('8','scheduled',{reason:'paused',campaign_live:false})],settings:{enabled:false,off_reason:'sender_gap',time_zone:'America/New_York',sender_seen_at:null,...ready}});page=b.page;await page.locator('#posts article').waitFor();assert.match(await page.locator('#held').innerText(),/PAUSED in the Executive Command Center[\s\S]*Removals still work[\s\S]*restored from a backup/);assert.match(await page.locator('#posts article').innerText(),/Held back by Pause[\s\S]*no longer live on the website, so this will not be posted/);await wide(page);await shot(page,'social-held-'+w);await b.context.close();
 b=await open(w,{fail:{overview:{message:'x',code:'PGRST202',keep:true}}});await b.status('not installed');await b.context.close();
 pass(w+'px: wrong image shape, other administrators, sign-out, strangers, Pause, a restored copy and a missing migration');
}
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/';browser=await launch();try{for(const w of [390,1440])await width(w);console.log(passed+' social publishing browser checks passed')}finally{await browser.close();server.close()}})().catch(e=>{console.error('FAIL',e);process.exit(1)});
