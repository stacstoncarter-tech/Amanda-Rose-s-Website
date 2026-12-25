// No sideways scrolling on the three administrator pages with very long names, links and notes, and with every form,
// preview and message open. Chromium only: also checks the things that make real iPhone Safari scroll or zoom although
// Chromium does not (text under 16 px in fields, fields that may not shrink). It does not prove iPhone behaviour.
// LAYOUT_ROOT=/other/checkout measures another version; REPORT=1 prints instead of failing.
const {launch,isApi,variant}=require('./executive-browser-support.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.LAYOUT_ROOT||path.join(__dirname,'..')),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((q,r)=>{const f=path.join(root,new URL(q.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
const long='SyntheticVeryLongUnbrokenProductNameWithoutAnySpaces'.repeat(2),words='A synthetic product name with many ordinary words that goes on and on for testing',REV='2026-12-20T12:00:00Z',id=n=>'123e4567-e89b-12d3-a456-42661417400'+n;
const link='https://go.shopmy.us/p/'+'synthetic-long-path-'.repeat(14),note=n=>n+' '+'unbrokennote'.repeat(30),FP='a'.repeat(64);
const offer=(n,name,more)=>({id:id(n),name,category:'fashion',url:'https://'+'long-subdomain-name-'.repeat(3).slice(0,-1)+'.example.com/'+'path'.repeat(60),image:'',brand_logo:'',code:'',description:note('Description'),featured:true,status:'published',expires:'2026-12-31',publish_at:REV,unpublish_at:'2027-01-31T12:00:00Z',created_at:REV,updated_at:REV,catalog:{brand:long},...more});
// Pressed by script: on a page that is too wide the button may be covered.
const press=n=>n.click();
const widths=[320,375,390,414,768,1024,1440];
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/',browser=await launch(),problems=[],sizes=[];try{
 const m=await browser.newPage(),png=Buffer.from(await m.evaluate(()=>{const c=document.createElement('canvas');c.width=1600;c.height=1200;c.getContext('2d').fillRect(0,0,900,900);return c.toDataURL('image/png').split(',')[1]}),'base64');await m.close();
 const campaigns=[long,words].map((name,i)=>({id:id(i+1),product_id:id(i+3),status:'blocked',created_at:REV,product:{name,url:'https://retailer.example/x',source_updated_at:REV}}));
 const tasks=campaigns.flatMap((c,i)=>['creative','copy','affiliate','image','quality','distribution'].map((kind,k)=>({campaign_id:c.id,kind,status:k<(i?4:3)?'done':'blocked',reason:'',output:kind==='copy'?{caption:note('Discover')}:kind==='creative'?{shots:[note('Shot')],requirements:note('Requirements')}:kind==='affiliate'?{url:link,evidence:note('Evidence')}:kind==='image'&&i?{asset_id:id(8),evidence:note('Looked at')}:{}})));
 const asset=(n,kind,more)=>({id:id(n),kind,object_path:(kind==='campaign_image'?'campaigns/':'references/')+n+'.png',source_note:note('Synthetic '+kind),created_at:REV,campaign_id:null,reference_id:null,source_revision:null,image_type:null,people:null,disabled_at:null,...more});
 const assets=[asset(6,'likeness'),asset(5,'pose',{disabled_at:REV}),...[[7,1],[8,2]].map(([n,c])=>asset(n,'campaign_image',{campaign_id:id(c),reference_id:id(6),source_revision:REV,image_type:'layout',people:'amanda'}))];
 const gate=(c,i)=>({campaign_id:c.id,ready:false,approved:false,releasable:false,release_blockers:['not_ready'],missing:i?[]:['image','product'],state:i?'review_outdated':'incomplete',fingerprint:i?FP:null,review:{decision:'rejected',evidence:note('Rejected'),created_at:REV,matches:false},preview:i?{product_id:c.product_id,name:c.product.name,offer_status:'published',retailer_url:'https://retailer.example/'+'long'.repeat(80),affiliate_url:link,caption:note('Caption'),artwork_path:'campaigns/8.png',image_type:'layout',people:'amanda'}:null,publication:{channel:'website',state:i?'lapsed':'none',available:false,release_id:'r',public_path:'f'.repeat(64)+'.png'}});
 const rows={rose_exec_settings:[{id:true,paused:false,mission:note('Mission'),last_tick:REV}],rose_exec_campaigns:campaigns,rose_exec_tasks:tasks,rose_exec_assets:assets,rose_exec_agents:[{id:'executive',title:long,mission:note('Mission'),active:true}],rose_exec_events:[{event:'artwork_corrected',detail:note('Before: {"note": "x"}'),created_at:REV}],shop_admins:[{user_id:'one'}]};
 const offers=[offer(3,long),offer(4,words),offer(9,long,{category:'codes',code:'LONGCODE'.repeat(7)})];
 for(const width of widths){
  const context=await browser.newContext({viewport:{width,height:800},...(width<500?{isMobile:true,hasTouch:true,deviceScaleFactor:2}:{})}),errors=[];
  await context.addInitScript(()=>localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:'t',refresh_token:'r',expires_at:Date.now()+3600000,saved_at:Date.now(),email:'a-very-long-administrator-address-for-testing@example.test'})));
  await context.route(isApi,route=>{const q=route.request(),u=new URL(q.url()),name=u.pathname.split('/').pop(),send=v=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*','content-range':'0-2/3'},body:JSON.stringify(v)});
   if(q.method()==='OPTIONS')return send(null);if(name==='user')return send({id:'one',email:'one@example.test'});if(rows[name])return send(rows[name]);
   if(name==='rose_exec_publication_queue')return send(campaigns.map(gate));if(name==='rose_exec_release_problems')return send({files:[{path:'f'.repeat(64)+'.png',release_id:'r',product:long,reason:'ended'}],next:null});
   if(u.pathname.includes('/object/authenticated/'))return route.fulfill({status:200,contentType:'image/png',headers:{'access-control-allow-origin':'*'},body:png});
   if(/offers|catalog/.test(name)){const only=u.searchParams.get('category');return send(only==='eq.codes'?offers.slice(2):offers.slice(0,2))}return send([])});
  // What sticks out, unless a box of its own scrolls it; and fields that iPhone Safari zooms into or cannot shrink.
  const measure=async(page,what)=>{const r=await page.evaluate(()=>{
    const wide=document.documentElement.clientWidth,name=n=>n.tagName.toLowerCase()+(n.id?'#'+n.id:n.name?'[name='+n.name+']':n.className?'.'+String(n.className).split(' ')[0]:''),clipped=n=>{for(let p=n.parentElement;p&&p!==document.body;p=p.parentElement)if(getComputedStyle(p).overflowX!=='visible')return true};
    const seen=[...document.body.querySelectorAll('*')].filter(n=>n.getClientRects().length&&!n.closest('.visually-hidden'));
    return {scroll:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth),wide,inner:innerWidth,zoom:visualViewport.scale,out:seen.filter(n=>{const b=n.getBoundingClientRect();return b.right>wide+.5&&!clipped(n)||b.left<-.5}).map(name).slice(0,4),
     inside:seen.filter(n=>n.scrollWidth>n.clientWidth+1&&n.clientWidth&&!['INPUT','SELECT','TEXTAREA','OPTION'].includes(n.tagName)&&getComputedStyle(n).display!=='inline').map(name).slice(0,4),
     small:seen.filter(n=>n.matches('select,textarea,input:not([type=checkbox]):not([type=radio])')&&parseFloat(getComputedStyle(n).fontSize)<16).map(name).slice(0,3),stiff:seen.filter(n=>n.matches('select,textarea,input:not([type=checkbox]):not([type=radio])')&&(getComputedStyle(n).minWidth!=='0px'||getComputedStyle(n).maxWidth!=='100%')).map(name).slice(0,3)}});
   sizes.push(what+' '+width+': '+r.scroll);
   if(r.scroll>width||r.inner!==width||r.wide!==width)problems.push(width+' '+what+': page is '+r.scroll+' wide ('+r.inner+' visible): '+r.out);else if(r.out.length)problems.push(width+' '+what+': sticks out: '+r.out);
   if(r.inside.length)problems.push(width+' '+what+': content wider than its box: '+r.inside);
   if(width<1024&&r.small.length)problems.push(width+' '+what+': iPhone zooms into '+r.small);if(r.stiff.length)problems.push(width+' '+what+': may not shrink: '+r.stiff);
   if(process.env.SHOT_DIR)await page.screenshot({path:path.join(process.env.SHOT_DIR,'layout-'+what.replace(/\W+/g,'-')+'-'+width+'.png'),fullPage:true})};
  const open=async file=>{const page=await context.newPage();page.on('pageerror',e=>errors.push(file+': '+e.message));page.on('dialog',d=>d.accept());await page.goto(base+file);return page};

  let page=await open('executive-creative.html');await page.locator('#references article').first().waitFor();await measure(page,'Creative Production');
  await page.selectOption('#campaign',id(1));if(await page.locator('#people').count())await page.locator('#people [value=amanda]').evaluate(press);await page.setInputFiles('#image-file',{name:long+'.png',mimeType:'image/png',buffer:png});await page.setInputFiles('#reference-file',{name:long+'.png',mimeType:'image/png',buffer:variant(png,'x')});
  await page.selectOption('#likeness',{index:1});await page.fill('#image-note',note('Typed'));await page.fill('#affiliate-url',link);await page.locator('#artwork button').first().evaluate(press);await page.locator('#attach-form').waitFor();await page.waitForFunction(()=>document.querySelector('#preview').naturalWidth);await page.locator('#fix').evaluate(d=>{d.open=true});await measure(page,'Creative Production, artwork open');
  await page.locator('#references button').first().evaluate(press);await page.waitForFunction(()=>document.querySelector('#attach-form').hidden&&document.querySelector('#preview').naturalWidth);await measure(page,'Creative Production, reference open');
  await page.locator('#logout').evaluate(press);await page.locator('#auth').waitFor();await page.evaluate(()=>{document.querySelector('#password-access').open=true});await measure(page,'Creative Production, sign-in');await page.close();

  page=await open('executive.html');await page.locator('#campaigns article').first().waitFor();await measure(page,'Command Center');
  await page.evaluate(()=>{for(const d of document.querySelectorAll('details'))d.open=true});await page.getByRole('button',{name:'Load the picture'}).evaluate(press);await page.locator('.gate img').waitFor();await page.locator('.review textarea').fill(note('Typed'));await measure(page,'Command Center, all open');
  await page.locator('#logout').evaluate(press);await page.locator('#auth').waitFor();await measure(page,'Command Center, sign-in');await page.close();

  page=await open('offer-editor.html');await page.locator('.offer').first().waitFor();await measure(page,'Shop Manager');
  await page.locator('#list .offer button',{hasText:'Edit'}).first().evaluate(press);await page.evaluate(([a,b])=>{document.querySelector('#import-preview').hidden=false;document.querySelector('#preview-title').textContent=a;document.querySelector('#preview-brand').textContent=a;document.querySelector('#status').textContent=b;const t=document.querySelector('.save-toast');if(t){t.hidden=false;t.textContent=a}},[long,note('Message')]);await measure(page,'Shop Manager, editing');
  await page.evaluate(()=>{document.querySelector('#workspace').hidden=true;document.querySelector('#auth').hidden=false});await measure(page,'Shop Manager, sign-in');await page.close();
  assert.deepEqual(errors,[]);await context.close();
 }
 if(process.env.REPORT){console.log(sizes.join('\n'));console.log('\nPROBLEMS\n'+(problems.join('\n')||'none'))}else{assert.deepEqual(problems,[]);console.log('PASS no sideways scrolling in '+sizes.length+' measurements: '+widths.join(', ')+' px; every page state is exactly as wide as the screen')}
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
