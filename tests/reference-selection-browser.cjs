// Loads the real page over HTTP with synthetic images and checks that nothing leaves it or is kept.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {launch}=require('./executive-browser-support.cjs'),root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==','base64');
const photo=(name,mimeType='image/png',buffer=png)=>({name,mimeType,buffer});

(async()=>{
 const served=[];
 const server=http.createServer((q,r)=>{served.push(q.method+' '+q.url);const file=path.join(root,path.normalize(q.url.split('?')[0]));
  if(!fs.existsSync(file)||!fs.statSync(file).isFile()){r.writeHead(404);return r.end()}
  r.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(r)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/reference-selection.html',browser=await launch();
 try{
  for(const width of [390,1440]){
   const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[],requests=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
   await page.goto(url,{waitUntil:'load'});
   context.on('request',r=>{if(!r.url().startsWith('blob:'))requests.push(r.url())});
   const before=served.length;

   await page.setInputFiles('#photos',[photo('synthetic-one.png'),photo('synthetic-two.png'),photo('synthetic-three.heic','image/heic',Buffer.from('not decodable')),photo('notes.txt','text/plain',Buffer.from('x'))]);
   assert.equal(await page.locator('#list>li').count(),3);
   assert.match(await page.textContent('#status'),/not photos were left out/);
   await page.locator('.no-preview').waitFor();
   await page.getByLabel('synthetic-two.png').check();await page.getByLabel('synthetic-three.heic').check();
   assert.deepEqual(await page.locator('#selected li').allTextContents(),['synthetic-two.png','synthetic-three.heic']);
   assert.equal(await page.textContent('#summary'),'2 of 3 selected.');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no sideways scrolling at '+width);

   const kept=await page.evaluate(async()=>({local:localStorage.length,session:sessionStorage.length,databases:(await indexedDB.databases()).length,caches:(await caches.keys()).length,cookie:document.cookie}));
   assert.deepEqual(kept,{local:0,session:0,databases:0,caches:0,cookie:''});
   assert.equal(page.url(),url);
   assert.deepEqual(requests,[]);assert.equal(served.length,before);assert.deepEqual(errors,[]);

   const blob=await page.locator('#list img').first().getAttribute('src');
   await page.click('#clear');
   assert.equal(await page.locator('#list>li').count(),0);assert.equal(await page.isVisible('#chosen'),false);
   assert.equal(await page.evaluate(src=>new Promise(r=>{const i=new Image();i.onload=()=>r('loaded');i.onerror=()=>r('revoked');i.src=src}),blob),'revoked');

   await page.setInputFiles('#photos',Array.from({length:101},(_,n)=>photo('synthetic-'+n+'.png')));
   assert.equal(await page.locator('#list>li').count(),100);assert.match(await page.textContent('#status'),/holds 100 photos/);
   await page.reload();
   assert.equal(await page.locator('#list>li').count(),0);assert.equal(await page.textContent('#summary'),'No photos chosen.');

   // The page's own policy refuses a connection even if a later change tried to make one.
   const sent=served.length;
   assert.equal(await page.evaluate(()=>fetch('reference-selection.html',{method:'POST',body:'x'}).then(()=>'sent',()=>'blocked')),'blocked');
   assert.equal(served.length,sent);
   await context.close();
  }
  console.log('PASS: reference selection at 390 and 1440 px; nothing sent or stored.');
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
