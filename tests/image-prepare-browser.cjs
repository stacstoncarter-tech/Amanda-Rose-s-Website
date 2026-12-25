// The clean copy and the comparison with private photos, on real pictures in a real browser. Synthetic pictures only.
// Chromium. Safari writes other hidden data into the pictures it saves; a stand-in for that is tested below.
const {launch}=require('./executive-browser-support.cjs'),f=require('./image-fixtures.cjs'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),{inspect}=require('../rose-image-metadata.js'),prepare=require('../rose-image-prepare.js');
const html='<!doctype html>'+['rose-image-metadata','rose-image-prepare','rose-executive-reference'].map(n=>'<script src="'+n+'.js"></script>').join('');
const server=http.createServer((q,r)=>{if(q.url==='/'){r.setHeader('content-type','text/html');return r.end(html)}r.setHeader('content-type','text/javascript');r.end(fs.readFileSync(path.join(root,path.basename(q.url))))});
const pass=t=>console.log('PASS '+t),SECRET=/SECRET|GPS|Exif|http:\/\/ns|8BIM|jumb/;
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await launch(),errors=[];try{
 const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/');
 // An uneven picture, so every turn and mirror looks different.
 const draw=(w,h,type,q,seed=1,clear=false)=>page.evaluate(async([w,h,type,q,seed,clear])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');if(!clear){x.fillStyle='#efe3df';x.fillRect(0,0,w,h)}
  let n=seed*7919;const r=()=>(n=(n*16807)%2147483647)/2147483647;for(let i=0;i<60;i++){x.fillStyle='rgb('+[r(),r(),r()].map(v=>v*255|0)+')';x.fillRect(r()*w,r()*h,r()*w/4,r()*h/4)}x.fillStyle='#c00';x.fillRect(0,0,w/3,h/5);
  return new Promise(ok=>c.toBlob(b=>{const f=new FileReader();f.onload=()=>ok(f.result.split(',')[1]);f.readAsDataURL(b)},type,q))},[w,h,type,q,seed,clear]).then(b=>Buffer.from(b,'base64'));
 await page.evaluate(()=>{window.fileOf=(b,type='image/jpeg',name='IMG_1.jpeg')=>new File([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],name,{type});window.back=async blob=>{const b=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(s)};
  window.colours=async(blob,points,space='srgb')=>{const i=new Image();i.src=URL.createObjectURL(blob);await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext('2d',{colorSpace:space});x.drawImage(i,0,0);return points.map(([u,v])=>[...x.getImageData(u*c.width|0,v*c.height|0,1,1,{colorSpace:space}).data])}});
 const run=async(b,type)=>{const r=await page.evaluate(async([b,type])=>{const f=fileOf(b,type),size=f.size;try{const r=await RoseImagePrepare.prepare(f);const i=await RoseImagePrepare.picture(r.file);if(f.size!==size)throw Error('original changed');return {b:await back(r.file),type:r.file.type,removed:r.removed,changes:r.changes,ai:r.ai,tried:r.tried,width:i.width,height:i.height}}catch(e){return {error:e.message+(e.cause?' ['+e.cause+']':'')}}},[b.toString('base64'),type]);
  if(r.b){r.bytes=Buffer.from(r.b,'base64');delete r.b;assert.deepEqual(inspect(r.bytes),{type:r.type,found:[]});assert(!SECRET.test(r.bytes.toString('latin1')))}return r};
 const jpeg=await draw(400,300,'image/jpeg',.95),png=await draw(400,300,'image/png'),webp=await draw(400,300,'image/webp',.9);
 for(const [type,clean,dirty] of [['image/jpeg',jpeg,f.intoJpeg(jpeg,f.exif(1),f.xmp('SECRET'),f.iptc(),f.c2pa('SECRET'),f.seg(0xE2,f.ascii('MPF\0SECRET')),f.seg(0xFE,f.ascii('SECRET')))],['image/png',png,f.intoPng(png,f.chunk('eXIf',f.tiff()),f.chunk('tEXt',f.ascii('Author\0SECRET')))],['image/webp',webp,f.intoWebp(webp,f.part('EXIF',f.tiff()),f.part('XMP ',f.ascii('SECRET')))]]){
  let r=await run(clean,type);assert(r.bytes.equals(clean));assert.deepEqual([r.removed,r.changes,r.ai],[[],[],false]);
  r=await run(Buffer.concat([dirty,jpeg]),type);assert(r.bytes?.equals(clean),type+' '+r.error);assert(r.removed.includes('camera or location details')&&r.removed.includes('extra pictures or data'));assert.deepEqual([r.changes,r.ai,r.width,r.height],[[],false,400,300]);
 }
 // A wrong file ending, as phones sometimes give, is corrected instead of refused.
 {const r=await run(png,'image/jpeg');assert.equal(r.type,'image/png')}
 pass('hidden data is cut out of JPEG, PNG and WebP without touching the picture');

 // All orientations: the copy has no orientation mark and looks exactly like the original does in the browser.
 const points=[[.1,.1],[.9,.1],[.1,.9],[.9,.9],[.5,.5]];
 for(let turn=2;turn<=8;turn++)for(const [type,b] of [['image/jpeg',f.intoJpeg(jpeg,f.exif(turn),f.icc())],['image/webp',f.intoWebp(webp,f.part('EXIF',f.tiff(turn)))],['image/png',f.intoPng(png,f.chunk('eXIf',f.tiff(turn)))]]){
  const r=await run(b,type);assert(!r.error,type+' '+turn+' '+r.error);const size=await page.evaluate(async([b,type])=>{const i=await RoseImagePrepare.picture(fileOf(b,type));return [i.width,i.height]},[b.toString('base64'),type]);assert.deepEqual([r.width,r.height],size);
  if(type==='image/jpeg'){assert.deepEqual([r.width,r.height],turn>4?[300,400]:[400,300]);assert.deepEqual(r.changes,['turned upright']);assert(r.bytes.includes(f.profile()),'profile kept')}
  const [one,two]=await page.evaluate(async([a,at,b,bt,points])=>[await colours(fileOf(a,at),points),await colours(fileOf(b,bt),points)],[b.toString('base64'),type,r.bytes.toString('base64'),r.type,points]);
  one.forEach((c,i)=>c.forEach((v,k)=>assert(Math.abs(v-two[i][k])<=14,type+' '+turn+' colour '+c+' became '+two[i])));
 }
 pass('all orientations are applied to the picture itself, full size, with the same colours');

 // Wide colours outlive cleaning and turning. Compared in wide colours, where a lost profile would show.
 for(const turn of [1,6]){const flat=await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=360;c.height=240;const x=c.getContext('2d');x.fillStyle='rgb(250,10,10)';x.fillRect(0,0,360,240);x.fillStyle='rgb(10,250,10)';x.fillRect(0,0,120,240);return back(await new Promise(r=>c.toBlob(r,'image/jpeg',1)))}),b=f.intoJpeg(Buffer.from(flat,'base64'),f.exif(turn),f.icc()),r=await run(b,'image/jpeg');assert.equal(r.error,undefined,'turn '+turn);
  const [one,two,plain]=await page.evaluate(async([a,b,c])=>Promise.all([a,b,c].map(x=>colours(fileOf(x),[[.9,.9]],'display-p3'))),[b.toString('base64'),r.bytes.toString('base64'),flat]);
  assert(Math.abs(one[0][0]-two[0][0])<4&&Math.abs(one[0][1]-two[0][1])<4,one+' '+two);assert(Math.abs(one[0][1]-plain[0][1])>20,'the test profile has an effect')}
 pass('a wide-gamut profile is kept, also when the picture is turned');

 // Camera data that announces another display size: the copy has the real size. Also when it is turned.
 for(const turn of [1,6]){const b=f.intoJpeg(jpeg,f.cameraSeg({0x112:turn,0x11A:[144,1],0x11B:[144,1],0x128:2},{0xA002:200,0xA003:150})),shown=await page.evaluate(async b=>(await RoseImagePrepare.picture(fileOf(b))).width,b.toString('base64')),r=await run(b,'image/jpeg');assert.deepEqual([r.error,r.width,r.height],[undefined,...turn>4?[300,400]:[400,300]],'announced width '+shown);if(turn===1)assert.equal(shown,200,'the browser follows the announced size')}
 // Data hidden behind a colour profile in a PNG goes, the profile stays.
 {const b=f.intoPng(png,f.chunk('iCCP',f.ascii('p\0\0'),f.zlib.deflateSync(Buffer.concat([f.profile(),f.ascii('SECRET'.repeat(50))])))),r=await run(b,'image/png'),i=r.bytes.indexOf('iCCP');assert.deepEqual(r.removed,['other hidden details']);const size=r.bytes.readUInt32BE(i-4),data=r.bytes.subarray(i+4,i+4+size);assert(f.zlib.inflateSync(data.subarray(3)).equals(f.profile()));assert.equal(r.bytes.readUInt32BE(i+4+size),f.crc(r.bytes.subarray(i,i+4+size)))}
 pass('an announced display size and data behind a colour profile are handled');

 // Another browser may add its own camera and Photoshop data to every picture it saves. It is removed again.
 await page.evaluate(b=>{const real=HTMLCanvasElement.prototype.toBlob;window.restore=()=>{HTMLCanvasElement.prototype.toBlob=real};HTMLCanvasElement.prototype.toBlob=function(done,type,q){real.call(this,async blob=>{const a=new Uint8Array(await blob.arrayBuffer()),x=Uint8Array.from(atob(b),c=>c.charCodeAt(0));done(new Blob([a.slice(0,2),x,a.slice(2)],{type}))},type,q)}},Buffer.concat([f.exif(1),f.iptc()]).toString('base64'));
 {const r=await run(f.intoJpeg(jpeg,f.exif(6)),'image/jpeg');assert.deepEqual([r.error,r.width,r.height],[undefined,300,400])}await page.evaluate(()=>restore());
 const big=await draw(5000,3800,'image/jpeg',.7);
 // decode() may turn down a good large picture. A damaged one is still refused.
 await page.evaluate(()=>{const real=HTMLImageElement.prototype.decode;window.restore=()=>{HTMLImageElement.prototype.decode=real};HTMLImageElement.prototype.decode=async function(){await real.call(this).catch(()=>{});throw new DOMException('The source image cannot be decoded.','EncodingError')}});
 {const r=await run(f.intoJpeg(big,f.exif(6)),'image/jpeg');assert.deepEqual([r.error,r.width,r.height,r.changes],[undefined,3800,5000,['turned upright']]);assert.match((await run(png.subarray(0,png.length/2|0),'image/png')).error,/damaged/);const broken=await page.evaluate(async b=>RoseImagePrepare.picture(fileOf(b)).then(()=>'shown',e=>e.message),png.subarray(0,60).toString('base64'));assert.match(broken,/damaged/)}await page.evaluate(()=>restore());
 // A device that cannot draw so many pixels at once gives an empty picture. That is noticed, and a smaller copy is made.
 await page.evaluate(()=>{const real=HTMLCanvasElement.prototype.toBlob;window.restore=()=>{HTMLCanvasElement.prototype.toBlob=real};HTMLCanvasElement.prototype.toBlob=function(done,type,q){if(this.width*this.height>16777216){const c=document.createElement('canvas');c.width=this.width;c.height=this.height;return real.call(c,done,type,q)}real.call(this,done,type,q)}});
 for(let n=0;n<6;n++){const r=await run(f.intoJpeg(big,f.exif(6)),'image/jpeg');assert(!r.error,r.error);assert.deepEqual(r.changes,['made smaller to fit','turned upright']);assert(r.width*r.height>15e6&&r.width*r.height<=16777216,n+': '+r.width+' '+r.height+' '+r.tried.join('; '))}await page.evaluate(()=>restore());
 pass('data added by the browser itself, and a device that cannot draw the full size, are handled');

 // Over 10 MB. Uneven noise keeps the file large.
 {let n=1;const big=f.makePng(2400,1800,(x,y)=>[x*255/2400|0,y*255/1800|0,(n=n*16807%2147483647)&63],0),r=await run(big,'image/png');assert(big.length>10485760);assert.equal(r.type,'image/jpeg');assert.deepEqual([r.changes,r.width,r.height],[['saved as JPEG to fit'],2400,1800]);assert(r.bytes.length<=10485760);
  const huge=await page.evaluate(async()=>{try{await RoseImagePrepare.prepare({size:2e8,name:'x'})}catch(e){return e.message}});assert.match(huge,/191 MB.*under 100 MB/)}
 // Transparency is kept when nothing has to change.
 {const clear=await draw(200,100,'image/png',1,1,true),r=await run(f.intoPng(clear,f.chunk('tEXt','a\0b')),'image/png');assert(r.bytes.equals(clear))}
 pass('a picture over 10 MB becomes a smaller file by itself');

 // An AVIF file stands in for HEIC, which Chromium cannot open: the same file structure and the same way through the code.
 {const avif=fs.readFileSync(path.join(__dirname,'fixtures/synthetic.avif'));let r=await run(avif,'image/heic');assert.deepEqual([r.error,r.type,r.changes,r.width,r.height],[undefined,'image/jpeg',['converted to JPEG'],120,80]);
  r=await run(Buffer.concat([avif,f.ascii('\0\0\0\x60free'+f.AI)]),'image/heic');assert.equal(r.ai,true);
  r=await run(Buffer.concat([avif.subarray(0,4),f.ascii('ftypheic'),Buffer.alloc(80)]),'image/heic');assert.match(r.error,/cannot open iPhone HEIC pictures\. Open this page on your iPhone or in Safari/)}
 for(const b of [jpeg.subarray(0,jpeg.length/2|0),png.subarray(0,png.length/2|0)])assert.match((await run(b,'image/jpeg')).error,/damaged or incomplete/);
 assert.match((await run(f.ascii('<svg xmlns="http://www.w3.org/2000/svg"/>'),'image/png')).error,/not a JPEG, PNG or WebP/);assert.match((await run(Buffer.alloc(0),'image/png')).error,/empty/);
 assert.equal((await run(f.intoJpeg(jpeg,f.c2pa(f.AI)),'image/jpeg')).ai,true);
 pass('HEIC-like files are converted or explained; broken, fake and empty files are refused; AI marks are read before they go');

 // ---- A private photo is found in every form, and other pictures are not. ----
 const photo=await draw(1200,900,'image/jpeg',.95),art=await draw(1200,900,'image/jpeg',.9,2),store=async(files,blob,options={})=>page.evaluate(async([files,blob,o])=>{const all=Object.fromEntries(Object.entries(files).map(([k,b])=>[k,fileOf(b)])),reads=[],heads=[];
   const reader=o.broken?async()=>new Blob(['broken']):async p=>{reads.push(p);return all[p.slice(11)]};
   try{const found=await RoseReferenceCheck.matches(fileOf(blob),'references/a',{list:async()=>Object.entries(all).map(([name,b])=>({name,id:name,metadata:{size:b.size}})),read:reader,part:3000,...(o.head?{head:async p=>{heads.push(p);if(o.head==='refused')throw Error('no');return all[p.slice(11)].slice(0,o.head==='whole'?undefined:3000)}}:{})});return {found,reads:reads.length,heads:heads.length}}catch(e){return {error:e.message}}finally{if(!o.keep)RoseReferenceCheck.forget()}},[Object.fromEntries(Object.entries(files).map(([k,b])=>[k,b.toString('base64')])),blob.toString('base64'),options]);
 const raw=f.intoJpeg(photo,f.exif(6),f.icc()),upright=await run(raw,'image/jpeg'),sideways=Buffer.from(prepare.strip(raw).bytes),again=await page.evaluate(async b=>{const i=new Image();i.src=URL.createObjectURL(fileOf(b));await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth/2;c.height=i.naturalHeight/2;c.getContext('2d').drawImage(i,0,0,c.width,c.height);return back(await new Promise(r=>c.toBlob(r,'image/webp',.8)))},upright.bytes.toString('base64'));
 for(const [name,b] of [['itself',raw],['its clean, upright copy',upright.bytes],['its data removed but not turned',sideways],['saved again, smaller, as WebP',Buffer.from(again,'base64')]])for(const head of ['',true]){assert.deepEqual((await store({a:raw},b,{head})).found,true,'reference with camera data, artwork: '+name);assert.equal((await store({a:b},upright.bytes,{head})).found,true,'artwork upright, reference: '+name)}
 assert.equal((await store({a:raw},art)).found,false);assert.equal((await store({a:raw,b:art},art)).found,true);
 // A copy that lost its wide colour profile looks different, but is the same picture. In both directions.
 {const wide=f.intoJpeg(photo,f.icc());assert.equal(await page.evaluate(async([a,b])=>RoseImagePrepare.alike(await RoseImagePrepare.picture(fileOf(a)),await RoseImagePrepare.picture(fileOf(b))),[wide.toString('base64'),photo.toString('base64')]),false,'the lost profile is visible');assert.equal((await store({a:f.intoJpeg(photo,f.exif(6),f.icc())},photo)).found,true);assert.equal((await store({a:photo},wide)).found,true);assert.equal((await store({a:wide},f.intoJpeg(art,f.icc()))).found,false)}
 // A small change, such as another colour on one garment, is a different picture. That is for the reviewer.
 {const edited=await page.evaluate(async b=>{const i=new Image();i.src=URL.createObjectURL(fileOf(b));await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext('2d');x.drawImage(i,0,0);x.fillStyle='#0a0';x.fillRect(450,300,120,160);return back(await new Promise(r=>c.toBlob(r,'image/jpeg',.95)))},photo.toString('base64'));assert.equal((await store({a:photo},Buffer.from(edited,'base64'))).found,false)}
 pass('a private photo with camera data is found when it is cleaned, turned, resized, saved again or without its colour profile; other pictures are not refused');
 assert.match((await store({a:raw},art,{broken:true})).error,/not complete/);
 // If the browser draws nothing, that is an error, not a different picture.
 await page.evaluate(()=>{const real=CanvasRenderingContext2D.prototype.drawImage;window.restore=()=>{CanvasRenderingContext2D.prototype.drawImage=real};CanvasRenderingContext2D.prototype.drawImage=()=>{}});assert.match((await store({a:raw},art)).error,/damaged/);await page.evaluate(()=>restore());
 // The second look, without the profile or display size, may fail on its own. That is an error as well.
 {const wide=f.intoJpeg(photo,f.icc());assert.equal((await store({a:wide},art)).found,false);await page.evaluate(()=>{const real=HTMLImageElement.prototype.decode,bitmap=window.createImageBitmap;let n=0;window.restore=()=>{HTMLImageElement.prototype.decode=real;window.createImageBitmap=bitmap};window.createImageBitmap=async()=>{throw new DOMException('no room')};HTMLImageElement.prototype.decode=async function(){if(++n===3)throw new DOMException('declined');return real.call(this)}});assert.match((await store({a:wide},art)).error||'found nothing',/damaged/);await page.evaluate(()=>restore())}
 // Many references: other shapes need only their first part, and nothing is loaded twice.
 const others={};for(let i=0;i<30;i++)others['o'+i]=await draw(500,200+(i%2)*10,'image/jpeg',.8,i+5);others.a=photo;
 let r=await store(others,art,{head:true,keep:true});assert.deepEqual([r.found,r.reads,r.heads],[false,1,30+1]);r=await store(others,art,{head:true,keep:true});assert.deepEqual([r.found,r.reads,r.heads],[false,0,0]);r=await store(others,others.o7,{head:true});assert.equal(r.found,true);
 r=await store(others,art,{head:'refused'});assert.equal(r.found,false);assert.equal(r.reads,31);r=await store(others,art,{head:'whole'});assert.deepEqual([r.found,r.reads],[false,0]);
 pass('with many private photos, other shapes are recognised from their first part and nothing is loaded twice');
 assert.deepEqual(errors,[]);
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1;server.close()});
