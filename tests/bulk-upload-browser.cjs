// Drives the real page against a local HTTP server standing in for Supabase, so uploaded bytes cross a real socket.
const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {png,jpeg,heif,zip}=require('./bulk-fixtures.cjs'),root=path.resolve(__dirname,'..'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const sha=b=>createHash('sha256').update(b).digest('hex'),id='00000000-0000-0000-0000-00000000000a';
function backend(){
 const s={rows:new Map(),objects:new Map(),log:[],puts:0,admin:true,dropAfterStore:0,fail503:0,expire:false,hold:null};
 s.server=http.createServer((req,res)=>{const chunks=[];req.on('data',c=>chunks.push(c));req.on('end',async()=>{
  const body=Buffer.concat(chunks),url=new URL(req.url,'http://x'),p=url.pathname,json=(d,c=200)=>{res.writeHead(c,{'content-type':'application/json'});res.end(JSON.stringify(d))};
  if(p==='/rose-supabase.js'){res.setHeader('content-type','text/javascript');return res.end('window.ROSE_SUPABASE={url:location.origin,key:"fixture"}')}
  if(!/^\/(auth|rest|storage)\//.test(p)){const f=path.join(root,p);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end()}res.setHeader('content-type',mime[path.extname(f)]||'application/octet-stream');return res.end(fs.readFileSync(f))}
  s.log.push(req.method+' '+req.url);
  if(p==='/auth/v1/token')return json({access_token:'t'+s.log.length,refresh_token:'r',expires_in:3600});
  if(!/^Bearer t/.test(req.headers.authorization||''))return json({message:'no token'},401);
  if(p==='/auth/v1/user')return json({id});if(p==='/auth/v1/logout')return json({});
  if(p==='/rest/v1/shop_admins')return json(s.admin?[{user_id:id}]:[]);
  if(!s.admin)return json({message:'Administrator access required'},403);
  const rpc=p.split('/rose_private_image_')[1],b=rpc?JSON.parse(body):null;
  if(rpc==='usage')return json({enabled:true,max_total_bytes:524288000,used_bytes:[...s.rows.values()].reduce((n,r)=>n+r.size,0),unfinished:[...s.rows.values()].filter(r=>r.status==='uploading').length});
  if(rpc==='lookup')return json(b.p_hashes.filter(h=>s.rows.has(h)).map(h=>({sha256:h,status:s.rows.get(h).status})));
  if(rpc==='reserve'){if(!s.rows.has(b.p_sha256))s.rows.set(b.p_sha256,{status:'uploading',size:b.p_bytes,type:b.p_type,name:b.p_name,source:b.p_source,note:b.p_note});return json({status:s.rows.get(b.p_sha256).status})}
  if(rpc==='complete'){const r=s.rows.get(b.p_sha256),o=[...s.objects].find(([k])=>k.includes(b.p_sha256))?.[1];if(!o)return json({message:'Private upload not found'},400);if(o.body.length!==r.size||o.type!==r.type)return json({message:'Stored file does not match the reservation'},400);r.status='pending';return json({status:'pending'})}
  if(p.startsWith('/storage/v1/object/rose-private-originals/')){
   const name=p.split('/rose-private-originals/')[1];
   if(req.method==='DELETE'){s.objects.delete(name);return json({})}
   s.puts++;assert.equal(req.headers['x-upsert'],'false');
   if(s.fail503>0){s.fail503--;return json({message:'busy'},503)}
   if(s.expire){s.expire=false;return json({statusCode:'401',message:'jwt expired'},400)}
   if(s.hold){res.on('close',()=>{s.cancelled=!res.writableEnded});await s.hold}
   if(s.objects.has(name))return json({statusCode:'409',error:'Duplicate'},400);
   s.objects.set(name,{body,type:req.headers['content-type']});
   if(s.dropAfterStore>0){s.dropAfterStore--;return req.socket.destroy()}
   return json({Key:name});
  }
  json({message:'Unexpected '+p},404);
 })});return s;
}
async function run(browser,width){
 const s=backend();await new Promise(r=>s.server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+s.server.address().port+'/bulk-upload.html';
 const ctx=await browser.newContext({viewport:{width,height:900}});ctx.setDefaultTimeout(10000);const page=await ctx.newPage(),errors=[],consoles=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>consoles.push(m.text()));
 const file=(name,buffer,mimeType='')=>({name,mimeType,buffer}),status=t=>page.locator('#status',{hasText:t}).waitFor(),summary=t=>page.locator('#summary').getByText(t,{exact:true}).waitFor();
 const signIn=async()=>{await page.locator('#email').fill('qa@example.com');await page.locator('#password').fill('x');await page.locator('#login button').click()};
 try{
 await page.goto(url);await page.locator('#auth').waitFor();assert.equal(await page.locator('#workspace').isVisible(),false);
 assert.match(await page.locator('meta[name=robots]').getAttribute('content'),/noindex/);
 s.admin=false;await signIn();await status('Administrator access required');assert.equal(await page.locator('#workspace').isVisible(),false);s.admin=true;
 await signIn();await page.locator('#workspace').waitFor();

 // Mixed selection: every supported format, an in-batch duplicate, and a disguised file.
 const h=heif(),j=jpeg(3,300000),p=png(5,200);
 await page.locator('#photos').setInputFiles([file('IMG_1.HEIC',h),file('IMG_2.jpg',j,'image/jpeg'),file('p.png',p,'image/png'),file('copy of 2.jpg',j,'image/jpeg'),file('fake.jpg',Buffer.from('<html>'),'image/jpeg')]);
 await summary('3 ready · 1 duplicate · 1 not accepted');assert.equal(s.puts,0);
 await page.locator('#note').fill('Synthetic batch');s.fail503=1;s.dropAfterStore=1;s.expire=true;
 await page.locator('#start').click();await status('Upload finished.');await summary('1 duplicate · 3 saved · 1 not accepted');
 for(const [b,t,e] of [[h,'image/heic','heic'],[j,'image/jpeg','jpg'],[p,'image/png','png']]){const o=s.objects.get('originals/'+sha(b).slice(0,2)+'/'+sha(b)+'.'+e);assert(o&&o.body.equals(b),'stored bytes differ for '+t);assert.equal(o.type,t);assert.equal(s.rows.get(sha(b)).status,'pending');assert.equal(s.rows.get(sha(b)).note,'Synthetic batch')}
 assert.equal(s.objects.size,3);

 // Fresh page: stored images are recognised, and a mismatched leftover object is replaced.
 await page.reload();await page.locator('#workspace').waitFor();const w=jpeg(9,5000),wp='originals/'+sha(w).slice(0,2)+'/'+sha(w)+'.jpg';
 s.rows.set(sha(w),{status:'uploading',size:w.length,type:'image/jpeg'});s.objects.set(wp,{body:w.subarray(0,10),type:'image/jpeg'});
 await page.locator('#photos').setInputFiles([file('renamed.heic',h),file('w.jpg',w)]);await summary('1 ready · 1 duplicate');await page.getByText('Resumes an unfinished upload').waitFor();
 await page.locator('#start').click();await status('Upload finished.');assert(s.objects.get(wp).body.equals(w));

 // ZIP import, then a hostile ZIP.
 await page.locator('#clear').click();const a=png(7,120),b=heif('heic',['heic'],8);
 await page.locator('#archive').setInputFiles(file('trip.zip',zip([{name:'t/a.png',data:a},{name:'t/b.heic',data:b,method:0},{name:'t/bad.png',data:a,crc:5},{name:'__MACOSX/t/._a.png',data:j},{name:'readme.txt',data:Buffer.from('x')}])));
 await summary('2 ready · 2 not accepted');await page.locator('#start').click();await status('Upload finished.');
 assert(s.objects.get('originals/'+sha(a).slice(0,2)+'/'+sha(a)+'.png').body.equals(a));assert(s.objects.get('originals/'+sha(b).slice(0,2)+'/'+sha(b)+'.heic').body.equals(b));assert.equal(s.rows.get(sha(a)).source,'zip');
 await page.locator('#clear').click();await page.locator('#archive').setInputFiles(file('evil.zip',zip([{name:'../x.png',data:a}])));await status('unsafe file path');await summary('No images selected.');

 // Persistent failure becomes a manual retry.
 const f=jpeg(11,900);s.fail503=3;await page.locator('#photos').setInputFiles([file('f.jpg',f)]);await summary('1 ready');await page.locator('#start').click();await status('1 could not be uploaded');
 await page.locator('#retry').click();await status('Upload finished.');await summary('1 saved');

 // Sign-out mid-upload clears everything and records nothing further.
 await page.locator('#clear').click();let release;s.hold=new Promise(r=>{release=r});const g=jpeg(12,900);
 await page.locator('#photos').setInputFiles([file('Private Name.jpg',g)]);await summary('1 ready');const before=s.puts;await page.locator('#start').click();await page.waitForFunction(()=>document.querySelector('#summary').textContent==='1 uploading');
 while(s.puts===before)await new Promise(r=>setTimeout(r,20));
 await page.locator('#logout').click();await status('Signed out.');for(let n=0;n<50&&!s.cancelled;n++)await new Promise(r=>setTimeout(r,20));assert(s.cancelled,'sign-out must cancel the active upload');release();s.hold=null;
 assert.equal(await page.locator('#workspace').isVisible(),false);assert.equal(await page.locator('#list article').count(),0);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
 await new Promise(r=>setTimeout(r,300));assert.equal(s.rows.get(sha(g)).status,'uploading');
 // Signing back in and choosing the same image finishes it.
 await signIn();await page.locator('#workspace').waitFor();await page.locator('#photos').setInputFiles([file('again.jpg',g)]);await summary('1 ready');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
 await page.locator('#start').click();await status('Upload finished.');assert.equal(s.rows.get(sha(g)).status,'pending');

 // Signing out in another tab clears this one.
 const other=await ctx.newPage();await other.goto(url);await other.locator('#workspace').waitFor();await other.locator('#logout').click();await page.locator('#auth').waitFor();assert.equal(await page.locator('#list article').count(),0);
 assert(!/IMG_|Private|trip|copy|\.HEIC/.test(s.log.join('\n')),'file name in a URL');
 assert(consoles.every(t=>/Failed to load resource/.test(t)&&!/IMG_|Private|trip/.test(t)),consoles.join('\n'));assert.deepEqual(errors,[]);
 console.log('PASS '+width+'px: admin gate, HEIC/JPEG/PNG byte-identical upload, duplicates, retry, lost response, expired token, resume, ZIP, hostile ZIP, sign-out clearing, no names in URLs, no overflow');
 }finally{await ctx.close();s.server.closeAllConnections();s.server.close()}
}
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox']});try{await Promise.all([390,1440].map(w=>run(browser,w)))}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
