// Prints what each page, the task records and the publication gate say after every step from import to approval.
// A tracing aid, not a pass/fail test: node tests/db/artwork-trace.cjs DATABASE [artwork note]. Disposable database only.
const W=require('path').resolve(__dirname,'../..')+'/';const {launch,variant}=require(W+'tests/executive-browser-support.cjs'),{create}=require(W+'tests/db/live-api.cjs'),http=require('http'),fs=require('fs'),path=require('path');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const server=http.createServer((q,r)=>{const f=path.join(W,new URL(q.url,'http://x').pathname);if(!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);return r.end()}r.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/',browser=await launch(),api=create(process.argv[2]);
const m=await browser.newPage();const png=Buffer.from(await m.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=400;c.getContext('2d').fillRect(0,0,99,99);return c.toDataURL('image/png').split(',')[1]}),'base64');
const pid=await api.sql("insert into shopping_offers(name,category,url,image,description,status) values('QA Lamp','fashion','https://retailer.example/l','','Synthetic','published') returning id");
const tick=()=>api.sql("set role service_role; select rose_exec_tick()");
await api.as('one',`select rose_exec_enqueue('${pid}')`);await tick();
const ctx=await api.context(browser,{viewport:{width:390,height:844}}),cp=await ctx.newPage(),ec=await ctx.newPage();for(const p of [cp,ec]){p.on('dialog',d=>d.accept());p.on('pageerror',e=>console.log('PAGEERR',e.message))}
const show=async l=>{await cp.goto(base+'executive-creative.html');await cp.locator('#handoff li').first().waitFor();await ec.goto(base+'executive.html');await ec.locator('.gate').first().waitFor();
 console.log('\n=== '+l);console.log('DB',await api.sql("select status||' '||(select string_agg(kind||'='||t.status||' ['||reason||']',E'\\n   ' order by kind) from rose_exec_tasks t where campaign_id=c.id) from rose_exec_campaigns c"));
 console.log('GATE',await api.sql("select (s->>'state')||' missing='||(s->>'missing') from (select rose_exec_publication_state(id) s from rose_exec_campaigns) x"));
 console.log('CP:',(await cp.locator('#handoff').innerText()).replace(/\n+/g,' | '),'\n  ',await cp.locator('#next-step').innerText(),'\n   art:',(await cp.locator('#artwork').innerText()).replace(/\n+/g,' | '));
 console.log('EC:',(await ec.locator('#campaigns .itemhead').first().innerText()).replace(/\n/g,' | '),'|',(await ec.locator('.gate').first().innerText()).replace(/\n+/g,' | ').slice(0,500))};
const says=(p,t)=>p.waitForFunction(x=>document.querySelector('#status').textContent.includes(x),t);
await show('start, nothing');
await cp.locator('#reference-file').setInputFiles({name:'l.png',mimeType:'image/png',buffer:variant(png,'like')});await cp.fill('#reference-note','Synthetic owner and permission');await cp.check('#reference-confirm');await cp.click('#reference-form button');await says(cp,'saved privately');
await cp.locator('#image-file').setInputFiles({name:'a.png',mimeType:'image/png',buffer:variant(png,'artwork')});await cp.fill('#image-note',process.argv[3]||'Synthetic product photo, own work');await cp.check('#people [value=amanda]');await cp.selectOption('#likeness',{index:1});await cp.check('#image-type [value=photo]');await cp.click('#image-form button');await says(cp,'stored privately');
await show('imported');await tick();await show('imported + worker run');
await cp.locator('#artwork button').first().click();await cp.locator('#attach-form').waitFor();await cp.fill('#image-evidence','I compared the exact product');await cp.check('#image-confirm');await cp.click('#attach-form button');await says(cp,'attached');
await show('attached ("reviewed image")');await tick();await show('attached + worker run');
await cp.fill('#affiliate-url','https://go.shopmy.us/p/TEST');await cp.fill('#affiliate-note','Synthetic creator record');await cp.check('#affiliate-confirm');await cp.click('#affiliate-form button');await says(cp,'recorded');await tick();
await show('ShopMy link recorded + worker run');
if(await ec.locator('details',{hasText:'Review exact'}).count()){await ec.locator('summary',{hasText:'Review exact'}).click();await ec.getByRole('button',{name:'Load private artwork'}).click();for(const b of await ec.locator('.review input[type=checkbox]').all())await b.check();await ec.fill('.review textarea','Synthetic combined review done');await ec.waitForFunction(()=>![...document.querySelectorAll('button')].find(b=>b.textContent==='Approve campaign').disabled);await ec.getByRole('button',{name:'Approve campaign'}).click();await says(ec,'approved');await tick();await show('combined review approved + worker run')}
await browser.close().catch(e=>console.log(e.message));server.close()})().catch(e=>{console.error(e);process.exit(1)});
