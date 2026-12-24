const {test}=require('node:test'),assert=require('node:assert/strict'),prepare=require('../rose-image-prepare.js'),{inspect}=require('../rose-image-metadata.js');
const f=require('./image-fixtures.cjs'),{ascii,seg,chunk,part}=f;
const jfif=seg(0xE0,ascii('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),scan=Buffer.concat([seg(0xDA,Buffer.alloc(10)),Buffer.from([1,0xFF,0,2,0xFF,0xD0,3])]);
const jpeg=Buffer.concat([Buffer.from([0xFF,0xD8]),jfif,seg(0xDB,Buffer.alloc(65)),seg(0xC2,[8,0,80,0,120,3],Buffer.alloc(9)),seg(0xC4,Buffer.alloc(20)),scan,seg(0xC4,Buffer.alloc(20)),scan,Buffer.from([0xFF,0xD9])]);
const png=f.makePng(12,8,(x,y)=>[x*9,y*9,40]),vp8=Buffer.from([0,0,0,0x9d,1,0x2a,12,0,8,0,1,2]),webp=Buffer.concat([ascii('RIFF'),Buffer.from([4+20,0,0,0]),ascii('WEBP'),part('VP8 ',vp8)]);
const same=(a,b)=>assert(Buffer.from(a).equals(Buffer.from(b)));
test('a clean picture is returned byte for byte',()=>{for(const b of [jpeg,png,webp]){const r=prepare.strip(b);same(r.bytes,b);assert.deepEqual(r.removed,[])}});
test('every kind of hidden data is cut out and the picture data is not touched',()=>{
 const secret=/SECRET/,kinds=new Set();
 for(const [name,b,clean] of [
  ['EXIF',f.intoJpeg(jpeg,f.exif(1)),jpeg],['XMP',f.intoJpeg(jpeg,f.xmp('SECRET')),jpeg],['Photoshop',f.intoJpeg(jpeg,f.iptc()),jpeg],['APP13 of another program',f.intoJpeg(jpeg,seg(0xED,ascii('OTHER SECRET'))),jpeg],
  ['comment',f.intoJpeg(jpeg,seg(0xFE,ascii('SECRET'))),jpeg],['credentials',f.intoJpeg(jpeg,f.c2pa('SECRET')),jpeg],['APP11 of another kind',f.intoJpeg(jpeg,seg(0xEB,ascii('HDR SECRET'))),jpeg],
  ['several pictures',f.intoJpeg(jpeg,seg(0xE2,ascii('MPF\0SECRET'))),jpeg],['gain map after the picture',Buffer.concat([jpeg,jpeg,ascii('SECRET')]),jpeg],['preview',f.intoJpeg(jpeg,seg(0xE0,ascii('JFXX\0SECRET'))),jpeg],
  ['after the first scan',Buffer.concat([jpeg.subarray(0,-2),f.exif(1),jpeg.subarray(-2)]),jpeg],['unknown segment',f.intoJpeg(jpeg,seg(0xE7,ascii('SECRET'))),jpeg],
  ['PNG camera',f.intoPng(png,chunk('eXIf',f.tiff())),png],['PNG text',f.intoPng(png,chunk('tEXt',ascii('Author\0SECRET')),chunk('zTXt','x'),chunk('iTXt','x'),chunk('tIME','1234567')),png],['PNG credentials',f.intoPng(png,chunk('caBX',ascii('SECRET'))),png],['PNG unknown',f.intoPng(png,chunk('zzZz',ascii('SECRET'))),png],['PNG movement',f.intoPng(png,chunk('acTL','12345678')),png],['PNG after the end',Buffer.concat([png,ascii('SECRET')]),png],
  ['WebP camera and editing',f.intoWebp(webp,part('EXIF',f.tiff()),part('XMP ',ascii('SECRET'))),webp],['WebP after the end',Buffer.concat([webp,ascii('SECRET')]),webp]]){
  assert(inspect(b).found.length,name+' is found by the detector');const r=prepare.strip(b);same(r.bytes,clean);assert(r.removed.length,name);assert.deepEqual(inspect(Buffer.from(r.bytes)).found,[],name);assert(!secret.test(ascii(Buffer.from(r.bytes).toString('latin1'))),name);assert(!secret.test(r.removed.join()));r.removed.forEach(k=>kinds.add(k))}
 assert.deepEqual([...kinds].sort(),['an embedded preview','animation frames','camera or location details','comments or embedded text','content credentials','editing details','extra pictures or data','other hidden details']);
});
test('only real content credentials are called that',()=>{assert.deepEqual(prepare.strip(f.intoJpeg(jpeg,seg(0xEB,ascii('HDR data')))).removed,['other hidden details']);assert.deepEqual(prepare.strip(f.intoJpeg(jpeg,f.c2pa('x'.repeat(70000)))).removed,['content credentials'])});
test('the colour profile stays, and unusual headers become standard ones',()=>{
 let r=prepare.strip(f.intoJpeg(jpeg,f.icc(),f.exif(1)));assert(Buffer.from(r.bytes).includes(f.profile()));assert.deepEqual(inspect(Buffer.from(r.bytes)).found,[]);
 r=prepare.strip(f.intoPng(png,chunk('iCCP',ascii('p\0\0'),f.zlib.deflateSync(f.profile())),chunk('eXIf','x')));assert(Buffer.from(r.bytes).includes('iCCP'));
 r=prepare.strip(Buffer.concat([jpeg.subarray(0,2),seg(0xE0,ascii('JFIF\0\x01\x01\0\0\x01\0\x01\x01\x01'),Buffer.from('SEC')),jpeg.subarray(20)]));same(r.bytes,jpeg);
 r=prepare.strip(f.intoJpeg(jpeg,seg(0xEE,ascii('Adobe\0d\0\0\0\0\x01SECRET'))));assert(Buffer.from(r.bytes).includes('Adobe')&&!Buffer.from(r.bytes).includes('SECRET'));
 r=prepare.strip(f.intoWebp(Buffer.concat([ascii('RIFF\0\0\0\0WEBP'),part('VP8X',[0x3E,0,0,0,11,0,0,7,0,0]),part('ICCP',ascii('pp')),part('VP8 ',vp8)]),part('EXIF',f.tiff())));assert.equal(r.bytes[20],0x30,'the header no longer announces removed data');assert.deepEqual(inspect(Buffer.from(r.bytes)).found,[]);
});
test('orientation and size are read',()=>{for(let n=1;n<=8;n++){const r=prepare.strip(f.intoJpeg(jpeg,f.exif(n)));assert.deepEqual([r.turn,r.width,r.height],[n,120,80])}
 assert.equal(prepare.strip(f.intoJpeg(jpeg,f.exif(9))).turn,1);assert.equal(prepare.strip(f.intoJpeg(jpeg,seg(0xE1,ascii('Exif\0\0MM')))).turn,1);assert.deepEqual(prepare.size(f.intoJpeg(jpeg,f.exif(6))),[120,80]);assert.deepEqual(prepare.size(png),[12,8]);assert.equal(prepare.size(jpeg.subarray(0,30)),null)});
test('truncated, fake and moving files are refused',()=>{
 for(const b of [jpeg,png,webp])for(let n=0;n<b.length;n++)assert.throws(()=>prepare.strip(b.subarray(0,n)),undefined,'cut at '+n);
 for(const t of ['<svg xmlns="x"></svg>','GIF89a............','plain text'])assert.throws(()=>prepare.strip(ascii(t)),/only JPEG/);
 assert.throws(()=>prepare.strip(f.intoWebp(Buffer.concat([ascii('RIFF\0\0\0\0WEBP')]),part('ANIM','xxxxxx'),part('ANMF','xx'))),/moving picture/);
});
test('files that say they are AI are recognised, also in split, two-byte and compressed text',async()=>{
 const far='x'.repeat(59990)+f.AI,wide=t=>Buffer.from(t,'utf16le');
 for(const [name,b] of [['credentials',f.intoJpeg(jpeg,f.c2pa(f.AI))],['edited with AI',f.intoJpeg(jpeg,f.c2pa(f.EDITED))],['split over two segments',f.intoJpeg(jpeg,f.c2pa(far))],['XMP',f.intoJpeg(jpeg,f.xmp(f.AI))],['Google credit',f.intoJpeg(jpeg,f.press(110,'Made with Google AI'))],
  ['two-byte camera comment',f.intoJpeg(jpeg,seg(0xE1,ascii('Exif\0\0'),f.tiff(1,''),wide('a lamp Negative prompt: blurry Steps: 20, Sampler: Euler')))],['after the picture',Buffer.concat([jpeg,ascii(f.AI)])],['extended XMP',f.intoJpeg(jpeg,...[f.AI.slice(0,60),f.AI.slice(60)].map((t,i)=>seg(0xE1,ascii('http://ns.adobe.com/xmp/extension/\0'+'A'.repeat(32)+'\0\0\0x\0\0\0'+i+t))))],
  ['PNG credentials',f.intoPng(png,chunk('caBX',ascii(f.AI)))],['generator settings',f.intoPng(png,chunk('tEXt',ascii('parameters\0a lamp Steps: 20, Sampler: Euler')))],['workflow',f.intoPng(png,chunk('tEXt',ascii('prompt\0{"3":{"class_type":"KSampler"}}')))],['compressed text',f.intoPng(png,chunk('zTXt',ascii('Software\0\0'),f.zlib.deflateSync(ascii('Midjourney'))))],['compressed international text',f.intoPng(png,chunk('iTXt',ascii('XML\0\x01\0en\0t\0'),f.zlib.deflateSync(ascii(f.AI))))],['WebP',f.intoWebp(webp,part('XMP ',ascii(f.AI)))]])assert.equal(await prepare.declaresAI(b),true,name);
 for(const b of [jpeg,png,webp,f.intoJpeg(jpeg,f.exif(1),f.iptc(),f.xmp('http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture'),f.c2pa('digitalCapture c2pa.training-mining notAllowed')),f.intoPng(png,chunk('zTXt',ascii('broken\0\0nonsense')))])assert.equal(await prepare.declaresAI(b),false);
});
test('only firm evidence fixes the answer; a word is a mention, and unread credentials claim nothing',async()=>{
 const text=t=>f.intoJpeg(jpeg,seg(0xFE,ascii(t))),x=t=>f.intoJpeg(jpeg,f.xmp(t)),png2=(k,t)=>f.intoPng(png,chunk('tEXt',ascii(k+'\0'+t))),kind=async b=>{const m=await prepare.marks(b);return m.ai?'ai':m.word?'word':m.credentials?'credentials':''};
 const firm=['Edited with Google AI','Made with Google AI','AI-generated'];
 for(const [want,cases] of Object.entries({
  ai:{...Object.fromEntries(firm.map(t=>['credit '+t,f.intoJpeg(jpeg,f.press(110,t))])),'XMP credit':x('<rdf:Description photoshop:Credit="Edited with Google AI" dc:x="1">'),'XMP credit element':x('<photoshop:Credit>Edited with Google AI</photoshop:Credit>'),
   ...Object.fromEntries(['Gemini','Grok','Ideogram 3.0','Leonardo.Ai','FLUX.1','Midjourney','DALL-E 3','DALL\xB7E','Adobe Firefly','ChatGPT'].flatMap(n=>[['camera program '+n,f.intoJpeg(jpeg,f.cameraSeg({0x131:n}))],['creator tool '+n,x('<rdf:Description xmp:CreatorTool="'+n+'">')],['PNG program '+n,png2('Software',n)]])),
   'history':x('<rdf:li stEvt:action="edited" stEvt:softwareAgent="Adobe Firefly 3"/>'),'tool element':x('<xmp:CreatorTool>Grok</xmp:CreatorTool>'),'AI system':x('<Iptc4xmpExt:AISystemUsed>any name</Iptc4xmpExt:AISystemUsed>'),'credentials program':f.intoJpeg(jpeg,f.c2pa('claim_generator_info\x81\xa1dnameiChatGPT')),'other digital source form':x('<Iptc4xmpExt:DigitalSourceType>trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>'),
   'Midjourney settings':png2('Description','a lamp --ar 3:2 --v 6 Job ID: 12345678-1234-1234-1234-123456789abc'),'generator field':png2('invokeai_metadata','{}'),'own source':png2('Source','Stable Diffusion XL')},
  word:{'caption':text('Not made with Stable Diffusion'),'comment':text('Compared with a Midjourney picture'),'person':f.intoJpeg(jpeg,f.cameraSeg({0x13B:'Leonardo Rossi'})),'title':png2('Title','Grok festival'),'credit of a person':f.intoJpeg(jpeg,f.press(110,'Leonardo Rossi')),'denied credit':f.intoJpeg(jpeg,f.press(110,'Not made with Google AI')),'phrase in a caption':f.intoJpeg(jpeg,f.press(120,'This is not AI-generated')),
   'caption after an empty tool':x('<xmp:CreatorTool/><dc:description>Gemini twins</dc:description>'),'caption after a tool':x('<xmp:CreatorTool>Photos</xmp:CreatorTool><dc:description>FLUX</dc:description>'),'only half the settings':text('Negative prompt: blurry'),'name in credentials':f.intoJpeg(jpeg,f.c2pa('digitalsourcetype/digitalCapture ingredient compared with chatgpt.jpg'))},
  '':{'Italian':text('Lampada dalle Alpi'),'Italian camera':f.intoJpeg(jpeg,f.cameraSeg({0x10E:'Aperto dalle 2 alle 4, vista dalle Alpi',0x131:'Photos 9.1'})),'part of a word':text('influx, grokking and fluxes'),'embedded picture text':x('<GImage:Data>'+'QUJD'.repeat(99)+'/flux/'+'QUJD'.repeat(99)+'</GImage:Data>'),'binary':Buffer.concat([jpeg,ascii('\x01\x02 flux grok')]),'camera credentials':f.intoJpeg(jpeg,f.c2pa('http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture'))},
  credentials:{'compressed':f.intoJpeg(jpeg,f.c2pa('brob\x01\x02\x03')),'PNG':f.intoPng(png,chunk('caBX',ascii('jumbc2pa?')))}
 }))for(const [name,b] of Object.entries(cases))assert.equal(await kind(b),want,name);
});
test('a colour profile is cut to its declared length',()=>{
 const p=f.profile(),tail=Buffer.concat([p,ascii('SECRET')]),long=Buffer.concat([p,Buffer.alloc(90000)]);
 for(const b of [f.intoJpeg(jpeg,seg(0xE2,ascii('ICC_PROFILE\0\x01\x01'),tail)),f.intoJpeg(jpeg,...[0,1].map(n=>seg(0xE2,ascii('ICC_PROFILE\0'),[n+1,2],long.subarray(n*60000,(n+1)*60000))))]){const r=prepare.strip(b);same(r.bytes,f.intoJpeg(jpeg,f.icc()).length===r.bytes.length?Buffer.concat([jpeg.subarray(0,20),f.icc(),jpeg.subarray(20)]):b);assert.deepEqual(r.removed,['other hidden details'])}
 const w=prepare.strip(Buffer.concat([ascii('RIFF'),Buffer.from([0,0,0,0]),ascii('WEBP'),part('ICCP',tail),part('VP8 ',vp8)].map((x,n)=>n===1?(()=>{const l=Buffer.alloc(4);l.writeUInt32LE(4+8+tail.length+(tail.length&1)+20);return l})():x)));assert(!Buffer.from(w.bytes).includes('SECRET')&&Buffer.from(w.bytes).includes(p));
 const two=f.intoJpeg(jpeg,f.icc(),f.icc());assert.equal(prepare.strip(two).bytes.length,two.length,'an unclear profile is left alone');
});
test('the note keeps what was removed and what the file said, never the values',()=>{
 const n=prepare.note('My own photo, use agreed',{removed:['camera or location details'],changes:['turned upright'],ai:true,of:'12345678-aaaa'});
 assert.equal(n,'My own photo, use agreed [Clean copy of 12345678. Removed: camera or location details. Turned upright. The file says it was made or changed with AI.]');
 assert.equal(prepare.own(n),'My own photo, use agreed');assert.equal(prepare.own(n)+prepare.added(n),n);assert(prepare.saysAI(n)&&prepare.copyOf(n,'12345678-aaaa')&&!prepare.copyOf(n,'99999999-aaaa'));assert(!prepare.saysAI('The file says it was made or changed with AI.'));
 assert.equal(prepare.note('My own photo'),'My own photo');
 const w=prepare.note('My photo',{word:true,type:'photo',credentials:true,twin:'person',skipped:2});assert.equal(w,'My photo [Clean copy. The file mentions an AI tool. Answer given: real photo. It carried content credentials that could not be read. The same picture was already saved as AI. Not compared with 2 saved AI pictures that could not be opened.]');assert(!prepare.saysAI(w)&&prepare.own(w)==='My photo');
 {const t=prepare.note('My photo',{twin:'said',type:'ai'});assert(prepare.saysAI(t)&&!prepare.itself(t));
  // A person told it apart from one or more AI pictures: the earlier claim goes, the rest of the line stays.
  const a='1a2b3c4d-0000',b='5e6f7a8b-0000',x=prepare.amend(t,{different:[a],drop:true});assert.equal(x,'My photo [Clean copy. A person compared it with saved AI picture 1a2b3c4d: different pictures.]');assert(!prepare.saysAI(x));assert.deepEqual(prepare.differs(x),['1a2b3c4d']);
  const y=prepare.amend(x,{different:[b,a],words:'New words'});assert.equal(y,'New words [Clean copy. A person compared it with saved AI pictures 1a2b3c4d, 5e6f7a8b: different pictures.]');assert.deepEqual(prepare.differs(y),['1a2b3c4d','5e6f7a8b']);
  assert.equal(prepare.amend('My photo',{different:[a]}),'My photo [Compared. A person compared it with saved AI picture 1a2b3c4d: different pictures.]');assert.equal(prepare.own(prepare.amend('My photo',{different:[a]})),'My photo');assert.equal(prepare.amend('My photo',{drop:true}),'My photo');assert.equal(prepare.note('My photo',{different:[a]}),'My photo [Clean copy. A person compared it with saved AI picture 1a2b3c4d: different pictures.]');
  const own=prepare.note('My photo',{ai:true});assert.equal(prepare.amend(own,{drop:true}),own,'what the file itself said always stays');assert.deepEqual(prepare.differs('A person compared it with saved AI picture 1a2b3c4d: different pictures.'),[],'only the added line counts')}
const long=prepare.note('y'.repeat(1500),{ai:true});assert.equal(long.length,1500);assert(prepare.saysAI(long));
});
