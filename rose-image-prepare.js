/* Makes the copy of a finished picture that may be published: the same picture at full size, without the camera,
   location, editing and other hidden data in the file. The chosen file is never changed. Hidden data is cut out
   without touching the picture. The picture is drawn again only when it has to be turned upright, converted or made
   smaller. Every copy is checked by rose-image-metadata.js and compared with the original before it is used. */
(function(scope){'use strict';
const LIMIT=10485760,HUGE=104857600;
const ascii=(b,i,n)=>String.fromCharCode(...b.subarray(i,i+n)),view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const join=list=>{const out=new Uint8Array(list.reduce((n,x)=>n+x.length,0));let i=0;for(const x of list){out.set(x,i);i+=x.length}return out};
const damaged=()=>Error('the image is damaged or incomplete. Choose another copy of it.');
const kinds={exif:'camera or location details',edit:'editing details',c2pa:'content credentials',text:'comments or embedded text',thumb:'an embedded preview',more:'extra pictures or data',move:'animation frames',other:'other hidden details'};
// Orientation (1 to 8) from the camera data, or 1.
function turned(b){
 if(ascii(b,0,4)==='Exif')b=b.subarray(6);
 const le=ascii(b,0,2)==='II',v=view(b);if(b.length<14||!le&&ascii(b,0,2)!=='MM')return 1;
 const at=v.getUint32(4,le);if(at+2>b.length)return 1;
 for(let n=v.getUint16(at,le),i=at+2;n--&&i+12<=b.length;i+=12)if(v.getUint16(i,le)===0x112){const o=v.getUint16(i+8,le);return o>=1&&o<=8?o:1}
 return 1;
}
// Takes the file apart. keep: the picture. icc: its colour profile. hidden: everything else and where it was, only searched for AI marks.
function jpeg(b){
 const v=view(b),keep=[b.subarray(0,2)],icc=[],hidden=[],kind=new Set(),credentials=[],xmp=[];let turn=0,width=0,height=0,parts=0,start=1,first=true;
 const drop=(k,data,where='more')=>{kind.add(k);if(where)hidden.push({where,data})};
 for(let i=2;;){
  if(b[i]!==0xFF)throw damaged();while(b[i]===0xFF)i++;
  const m=b[i++];if(m===undefined)throw damaged();
  if(m===0xD9){keep.push(Uint8Array.of(0xFF,0xD9));if(i<b.length)drop('more',b.subarray(i));break}
  if(i+2>b.length)throw damaged();
  const from=i-2,size=v.getUint16(i),data=b.subarray(i+2,i+size);i+=size;if(size<2||i>b.length)throw damaged();
  const end=i,id=ascii(data,0,Math.min(data.length,40)),segment=()=>join([Uint8Array.of(0xFF,m),b.subarray(from+2,end)]);
  if(m===0xDA){while(i<b.length&&!(b[i]===0xFF&&b[i+1]!==0&&b[i+1]!==0xFF&&!(b[i+1]>=0xD0&&b[i+1]<=0xD7)))i++;
   keep.push(segment(),b.subarray(end,i));first=false;continue;
  }
  // The two standard headers matter for the colours, so an unusual one is shortened to its standard form.
  if(m===0xE0&&id.startsWith('JFIF\0')&&data.length>=14){if(data.length>14||data[12]||data[13])drop('thumb',data);const head=data.slice(0,14);head[12]=head[13]=0;keep.push(Uint8Array.of(0xFF,0xE0,0,16),head);if(keep.length===3)start=3;continue}
  if(m===0xEE&&id.startsWith('Adobe')&&data.length>=12){if(data.length>12)drop('other',data);keep.push(Uint8Array.of(0xFF,0xEE,0,14),data.subarray(0,12));continue}
  if(m===0xE2&&id.startsWith('ICC_PROFILE\0')){if(first)icc.push(segment());continue}
  if(m>=0xC0&&m<=0xCF&&m!==0xC8||m===0xDB||m===0xDD){
   if(m!==0xC4&&m!==0xCC&&m!==0xDB&&m!==0xDD){height=v.getUint16(from+5);width=v.getUint16(from+7);parts=b[from+9];if(!width||!height)throw damaged()}
   keep.push(segment());continue;
  }
  if(m===0xE1&&id.startsWith('Exif')){turn=turn||turned(data);drop('exif',data,'exif')}
  else if(m===0xE1){xmp.push(data.subarray(id.startsWith('http://ns.adobe.com/xmp/extension/')?75:0));drop(id.startsWith('http')?'edit':'other',data,'')}
  // Long credentials are split over several segments, each with its own header.
  else if(m===0xEB){credentials.push(data.subarray(data.length>8&&view(data).getUint32(4)>1?16:8));drop(/jumb|c2pa/.test(ascii(data,0,Math.min(data.length,400)))?'c2pa':credentials.length>1&&kind.has('c2pa')?'c2pa':'other',data,'')}
  else drop(m===0xED?'edit':m===0xFE?'text':m===0xE0?'thumb':m===0xE2?'more':'other',data,m===0xED?'press':m===0xFE?'text':'more');
 }
 if(!width)throw damaged();
 if(credentials.length)hidden.push({where:'c2pa',data:join(credentials)});if(xmp.length)hidden.push({where:'xmp',data:join(xmp)});
 let profile=icc.length?join(icc.map(s=>s.subarray(18))):null;const cut=profile&&icc.every((s,k)=>s[16]===k+1&&s[17]===icc.length)&&profileEnd(profile);
 if(cut){
  drop('other',profile.subarray(cut));profile=profile.subarray(0,cut);const n=Math.ceil(cut/65519);icc.length=0;
  for(let k=0;k<n;k++){const part=profile.subarray(k*65519,(k+1)*65519),head=Uint8Array.from('\xFF\xE2\0\0ICC_PROFILE\0',c=>c.charCodeAt(0));view(head).setUint16(2,part.length+16);icc.push(join([head,Uint8Array.of(k+1,n),part]))}
 }
 return {type:'image/jpeg',keep,icc,start,hidden,kind,turn:turn||1,width,height,rgb:parts===3&&(!profile||ascii(profile,16,4)==='RGB '),tagged:!!icc.length};
}
function png(b){
 const v=view(b),keep=[b.subarray(0,8)],icc=[],hidden=[],kind=new Set();let turn=1,start=2,done=false;
 const picture=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','sBIT','pHYs','bKGD','hIST']),colour=new Set(['gAMA','cHRM','sRGB','iCCP','cICP','mDCV','cLLI']);
 for(let i=8;!done;){
  if(i+12>b.length)throw damaged();
  const size=v.getUint32(i),type=ascii(b,i+4,4),chunk=b.subarray(i,i+12+size),data=chunk.subarray(8,8+size);i+=12+size;if(i>b.length)throw damaged();
  if(picture.has(type))keep.push(chunk);else if(colour.has(type))icc.push(chunk);
  else{
   if(type==='eXIf')turn=turned(data);
   const nul=data.indexOf(0),key=/^(?:tEXt|zTXt|iTXt)$/.test(type)&&nul>0?ascii(data,0,Math.min(nul,79)):'',where=key==='XML:com.adobe.xmp'?'xmp':'png';
   if(key&&type==='iTXt'){let k=nul+3;for(let n=0;n<2;n++)k=data.indexOf(0,k)+1;hidden.push({where,key,packed:data[nul+1]===1,data:data.subarray(k)})}
   else if(key)hidden.push({where,key,packed:type==='zTXt',data:data.subarray(nul+(type==='zTXt'?2:1))});
   else hidden.push({where:type==='eXIf'?'exif':type==='caBX'?'c2pa':'more',data});
   kind.add({eXIf:'exif',tEXt:'text',zTXt:'text',iTXt:'text',tIME:'edit',caBX:'c2pa',acTL:'move',fcTL:'move',fdAT:'move'}[type]||'other');
  }
  if(type==='IEND'){done=true;if(i<b.length){kind.add('more');hidden.push({where:'more',data:b.subarray(i)})}}
 }
 if(ascii(keep[1]||b,4,4)!=='IHDR')throw damaged();
 const colours=keep[1][17];return {type:'image/png',keep,icc,start,hidden,kind,turn,width:v.getUint32(16),height:v.getUint32(20),rgb:colours===2||colours===3||colours===6,tagged:!!icc.length};
}
function webp(b){
 const v=view(b),end=v.getUint32(4,true)+8,keep=[],icc=[],hidden=[],kind=new Set();let turn=1,frames=false,width=0,height=0;
 if(end>b.length)throw damaged();if(end<b.length){kind.add('more');hidden.push({where:'more',data:b.subarray(end)})}
 for(let i=12;i<end;){
  if(i+8>end)throw damaged();
  const type=ascii(b,i,4),size=v.getUint32(i+4,true),chunk=b.subarray(i,i+8+size+(size&1)),data=chunk.subarray(8,8+size);i+=8+size+(size&1);if(i>end)throw damaged();
  if(type==='VP8X'&&size>=10){const head=join([chunk.subarray(0,4),Uint8Array.of(10,0,0,0),data.subarray(0,10)]);head[8]&=0x30;keep.push(head)}
  else if(type==='ICCP'){
   const cut=profileEnd(data);let part=chunk;
   if(cut){part=new Uint8Array(8+cut+(cut&1));part.set(chunk.subarray(0,8+cut));view(part).setUint32(4,cut,true);kind.add('other');hidden.push({where:'more',data:data.subarray(cut)})}
   icc.push(part);keep.push(part)}
  else if(type==='VP8 '||type==='VP8L'||type==='ALPH'){
   keep.push(chunk);
   if(type==='VP8 '&&size>9){width=data[6]|(data[7]&63)<<8;height=data[8]|(data[9]&63)<<8}
   if(type==='VP8L'&&size>4){width=1+(data[1]|(data[2]&63)<<8);height=1+(data[2]>>6|data[3]<<2|(data[4]&15)<<10)}
  }else{if(type==='EXIF')turn=turned(data);if(type==='ANMF')frames=true;hidden.push({where:{EXIF:'exif','XMP ':'xmp',C2PA:'c2pa'}[type]||'more',data});kind.add({EXIF:'exif','XMP ':'edit',C2PA:'c2pa',ANIM:'move',ANMF:'move'}[type]||'other')}
 }
 if(!width)throw frames?Error('it is a moving picture. Choose a still picture.'):damaged();
 const head=Uint8Array.from('RIFF\0\0\0\0WEBP',c=>c.charCodeAt(0));view(head).setUint32(4,4+keep.reduce((n,x)=>n+x.length,0),true);
 return {type:'image/webp',keep:[head,...keep],icc,start:0,hidden,kind,turn,width,height,rgb:false,tagged:!!icc.length};
}
const box=b=>b.length>=12&&ascii(b,4,4)==='ftyp';
// null: not a format known here.
function parts(b){return b.length>=8&&ascii(b,0,8)==='\x89PNG\r\n\x1a\n'?png(b):b.length>=12&&ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP'?webp(b):b[0]===0xFF&&b[1]===0xD8?jpeg(b):null}
// The picture data with the given colour profile chunks. WebP keeps its profile in place.
const assemble=(p,icc=p.icc)=>p.type==='image/webp'?join(p.keep):join([...p.keep.slice(0,p.start),...icc,...p.keep.slice(p.start)]);
// ---- What the file says about AI. Finding nothing proves nothing, so the person is always asked as well. ----
// Firm: the source types of IPTC and content credentials, settings only a generator writes, or its name in a field that
// programs fill in themselves. A name anywhere else, such as in a caption, is only a mention: the person decides.
const source=/digitalsourcetype\/(?:trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|compositeSynthetic)/i;
const settings=/"class_type"\s*:|steps: \d+, sampler:|negative prompt:[^]{0,4000}?steps: \d+|--(?:ar|v|niji|stylize) [^]{0,300}?job id: [0-9a-f-]{36}/i;
const names=/midjourney|stable ?diffusion|openai|chatgpt|adobe firefly|google generative ai|image playground|comfyui|invokeai|novelai|automatic1111|\bdall(?:[-.\xB7]|\xC2\xB7|\xE2\u20AC\xA2)e\b|\bdalle-?[23]\b/i;
// Also ordinary words or names of people, so outside a program's own field they are only a mention.
const shared=/(?:^|[^a-z])(?:gemini|grok|ideogram|leonardo|flux)(?![a-z])/i;
const phrase=/\bai[- ]generated\b|\b(?:made|created|edited|generated) (?:by|with|using) (?:google )?ai\b|generative (?:fill|expand)|negative prompt:/i;
const program=t=>names.test(t)||shared.test(t)||phrase.test(t)||/\bdall.{0,3}e\b/i.test(t);
const credit=t=>!/\b(?:not|no|without)\b/i.test(t)&&(names.test(t)||phrase.test(t));
// Without the empty bytes, two-byte text reads like normal text.
const plain=b=>new TextDecoder('latin1').decode(b).replace(/\0/g,'');
// The text fields of camera data, by number.
function fields(b){
 if(ascii(b,0,4)==='Exif')b=b.subarray(6);
 const le=ascii(b,0,2)==='II',v=view(b),out=[];if(b.length<14||!le&&ascii(b,0,2)!=='MM')return out;
 const todo=[v.getUint32(4,le)];
 for(let k=0;k<todo.length&&k<4;k++){
  const at=todo[k];if(at+2>b.length)continue;
  for(let n=v.getUint16(at,le),i=at+2;n--&&i+12<=b.length;i+=12){
   const tag=v.getUint16(i,le),type=v.getUint16(i+2,le),size=v.getUint32(i+4,le);
   if(tag===0x8769)todo.push(v.getUint32(i+8,le));
   else if(type===1||type===2||type===7){const from=size>4?v.getUint32(i+8,le):i+8;out.push([tag,plain(b.subarray(from,from+size))])}
  }
 }
 return out;
}
const xmpField=(t,name)=>[...t.matchAll(new RegExp('\\s(?:[\\w.-]+:)?'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')|<(?:[\\w.-]+:)?'+name+'(?:\\s[^>]*[^/>])?>([^]{0,2000}?)</','gi'))].map(m=>m[1]??m[2]??m[3]);
const inXmp=t=>['CreatorTool','softwareAgent','Software'].some(n=>xmpField(t,n).some(program))||xmpField(t,'Credit').some(credit)
 ||xmpField(t,'DigitalSourceType').some(x=>/trainedAlgorithmicMedia|compositeSynthetic/i.test(x))||['AISystemUsed','AISystemVersionUsed','AIPromptInformation'].some(n=>xmpField(t,n).some(x=>/[a-z0-9]/i.test(x.replace(/<[^>]*>/g,''))));
const inCamera=b=>fields(b).some(([tag,t])=>(tag===0x131||tag===0x13C)&&program(t));
const inPress=b=>{for(let i=0;i+5<=b.length;i++)if(b[i]===0x1C&&b[i+1]===2&&(b[i+2]===65||b[i+2]===110)){const t=plain(b.subarray(i+5,i+5+(b[i+3]<<8|b[i+4])));if(b[i+2]===65?program(t):credit(t))return true}return false};
const inCredentials=t=>[...t.matchAll(/(?:claim_generator|softwareAgent)[^]{0,80}/g)].some(m=>program(m[0]));
const generators=/^(?:invokeai_metadata|invokeai_graph|sd-metadata|sd_metadata)$/i;
async function inflate(b){
 // Damaged text at the end must not hide what was readable before it. Bounded, so a small file cannot fill the memory.
 const reader=new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(),out=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;out.push(value);if((n+=value.length)>8e6){reader.cancel().catch(()=>{});break}}}catch{}
 return join(out);
}
// {ai: firm, word: only a mention, credentials: content credentials are there, but no answer could be read in them}
async function marks(b,p=parts(b)){
 let ai=false,word=false,credentials=false,readable=false;
 const list=p?p.hidden:box(b)?[{where:'all',data:b}]:[];
 for(const {where,data,key='',packed} of list){
  const raw=packed?await inflate(data):data,t=plain(raw);
  if(source.test(t)||settings.test(t))ai=true;
  if(/digitalsourcetype\//i.test(t))readable=true;
  if(where==='xmp'||where==='all')ai=ai||inXmp(t);
  if(where==='exif')ai=ai||inCamera(raw);
  if(where==='press')ai=ai||inPress(raw);
  if(where==='c2pa'||where==='all')ai=ai||inCredentials(t);
  if(where==='png')ai=ai||key==='Software'&&program(t)||key==='Source'&&names.test(t)||generators.test(key);
  if(where==='all'){const i=t.indexOf('ExifMM'),k=i<0?t.indexOf('ExifII'):i;if(k>=0)for(let n=0;n+16<raw.length;n++)if(raw[n]===0x45&&ascii(raw,n,4)==='Exif'){ai=ai||inCamera(raw.subarray(n));break}if(/jumb|c2pa/.test(t))credentials=true}
  // Pictures stored as text would give chance hits, and so would the short names in other binary data.
  const said=t.replace(/[A-Za-z0-9+/=]{200,}/g,' ');
  if(names.test(said)||!['more','all'].includes(where)&&(shared.test(said)||phrase.test(said)))word=true;
 }
 if(p?.kind.has('c2pa'))credentials=true;
 return {ai,word:word&&!ai,credentials:credentials&&!ai&&!readable};
}
const declaresAI=async b=>(await marks(b)).ai;
// Data after the declared end of a colour profile is not colour. PNG keeps the profile compressed.
const profileEnd=b=>{const n=b.length>=132?view(b).getUint32(0):0;return n>=128&&n<b.length?n:0};
function crc(b){let c=~0;for(const x of b){c^=x;for(let i=0;i<8;i++)c=c>>>1^(c&1?0xEDB88320:0)}return ~c>>>0}
async function tidy(p){
 if(p?.type!=='image/png')return p;
 for(const [n,chunk] of p.icc.entries()){
  if(ascii(chunk,4,4)!=='iCCP')continue;
  const data=chunk.subarray(8,chunk.length-4),at=data.indexOf(0)+2,whole=await inflate(data.subarray(at)),end=profileEnd(whole);if(!end)continue;
  const small=new Uint8Array(await new Response(new Blob([whole.subarray(0,end)]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const body=join([chunk.subarray(4,8),data.subarray(0,at),small]),size=new Uint8Array(4),sum=new Uint8Array(4);view(size).setUint32(0,body.length-4);view(sum).setUint32(0,crc(body));
  p.icc[n]=join([size,body,sum]);p.kind.add('other');p.hidden.push({where:'more',data:whole.subarray(end)});
 }
 return p;
}
// {type,bytes,removed,turn,width,height}: the file without hidden data, not yet turned. Throws when it is damaged.
function strip(buffer){
 const p=parts(new Uint8Array(buffer));if(!p)throw Error('only JPEG, PNG or WebP is accepted here.');
 return {type:p.type,bytes:assemble(p),removed:[...p.kind].map(k=>kinds[k]),turn:p.turn,width:p.width,height:p.height};
}
// Width and height from the first part of a file, or null when they are not in it.
function size(bytes){
 const b=new Uint8Array(bytes),v=view(b);
 try{
  if(ascii(b,0,8)==='\x89PNG\r\n\x1a\n')return [v.getUint32(16),v.getUint32(20)];
  if(ascii(b,0,4)==='RIFF'&&ascii(b,12,4)==='VP8X')return [1+(b[24]|b[25]<<8|b[26]<<16),1+(b[27]|b[28]<<8|b[29]<<16)];
  if(b[0]===0xFF&&b[1]===0xD8)for(let i=2;i+9<b.length&&b[i]===0xFF;){const m=b[i+1];if(m===0xFF){i++;continue}if(m>=0xC0&&m<=0xCF&&m!==0xC4&&m!==0xC8&&m!==0xCC)return [v.getUint16(i+7),v.getUint16(i+5)];i+=2+v.getUint16(i+2)}
 }catch{}
 return null;
}

// ---- What the picture looks like: 64 by 64 average colours, the way the browser shows it. ----
// Averaged here from 1024 by 1024 points, because browsers shrink a large picture in different ways.
const CELLS=64,PER=16;
async function load(blob){
 const img=new Image(),url=URL.createObjectURL(blob);
 try{
  img.src=url;
  // A browser that is short of room for a large picture turns decode() down now and then, although the file is fine.
  // The second way decodes the whole file as well, and fails only when it is really damaged.
  await img.decode().catch(async e=>{if(!img.complete||!img.naturalWidth)throw e;(await createImageBitmap(blob)).close()});
  if(!img.naturalWidth)throw 0;return img;
 }catch(e){throw Object.assign(damaged(),{cause:e})}finally{setTimeout(()=>URL.revokeObjectURL(url),0)}
}
function look(img){
 const side=CELLS*PER,c=document.createElement('canvas');c.width=c.height=side;const x=c.getContext('2d',{willReadFrequently:true});
 x.imageSmoothingQuality='high';x.drawImage(img,0,0,side,side);
 const d=x.getImageData(0,0,side,side).data,cells=new Float32Array(CELLS*CELLS*3);let opaque=true,drawn=false;
 for(let i=0;i<side*side;i++){const a=d[i*4+3]/255,at=((i/side|0)>>4)*CELLS+((i%side)>>4);if(a<1)opaque=false;if(a)drawn=true;for(let k=0;k<3;k++)cells[at*3+k]+=(d[i*4+k]*a+255*(1-a))/(PER*PER)}
 // Nothing was drawn, so nothing can be compared: never take that for a different picture.
 if(!drawn)throw damaged();
 return {width:img.naturalWidth,height:img.naturalHeight,cells,opaque};
}
const picture=async blob=>look(await load(blob));
// Also as it looks without its colour profile or display size, because a copy may have lost them.
async function views(blob){
 // A failure of the second look is an error like any other: it must never pass for "another picture".
 const shown=await picture(blob),p=parts(new Uint8Array(await blob.arrayBuffer())),real=p&&(p.width===shown.width&&p.height===shown.height||p.turn>4&&p.width===shown.height&&p.height===shown.width);
 return p&&p.type!=='image/webp'&&(p.tagged||!real)?[shown,await picture(new Blob([assemble(p,[])],{type:p.type}))]:[shown];
}
const shape=(w,h)=>Math.log(w/h),sameShape=(a,b)=>Math.abs(a-b)<.015;
const turns=[(x,y)=>[x,y],(x,y)=>[63-x,y],(x,y)=>[63-x,63-y],(x,y)=>[x,63-y],(x,y)=>[y,x],(x,y)=>[y,63-x],(x,y)=>[63-y,63-x],(x,y)=>[63-y,x]];
const apart=(a,b)=>{let sum=0,most=0;a.cells.forEach((v,i)=>{const d=Math.abs(v-b.cells[i]);sum+=d;most=Math.max(most,d)});return 'differs by '+(sum/a.cells.length).toFixed(1)+', at most '+most.toFixed(0)};
// The same picture, whatever its size, compression or hidden data. anyTurn: also when one was turned or mirrored.
function alike(a,b,anyTurn=false){
 const one=shape(a.width,a.height),two=shape(b.width,b.height);
 return turns.some((turn,n)=>{
  if(n&&!anyTurn||!sameShape(one,n>3?-two:two))return false;
  let sum=0;
  for(let y=0;y<CELLS;y++)for(let x=0;x<CELLS;x++){const [u,v]=turn(x,y),i=(y*CELLS+x)*3,j=(v*CELLS+u)*3;for(let k=0;k<3;k++){const d=Math.abs(a.cells[i+k]-b.cells[j+k]);if(d>32)return false;sum+=d}if(sum>3*CELLS*CELLS*3)return false}
  return true;
 });
}
// Could a file of this size show the same picture? Turned files are included.
const couldBe=(a,[w,h])=>sameShape(shape(a.width,a.height),shape(w,h))||sameShape(shape(a.width,a.height),-shape(w,h));

const matrix=(o,w,h)=>[null,[1,0,0,1,0,0],[-1,0,0,1,w,0],[-1,0,0,-1,w,h],[1,0,0,-1,0,h],[0,1,1,0,0,0],[0,1,-1,0,h,0],[0,-1,-1,0,h,w],[0,-1,1,0,0,w]][o];
async function draw(img,o,scale,type,quality,colorSpace){
 const w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale)),c=document.createElement('canvas');
 c.width=o>4?h:w;c.height=o>4?w:h;const x=c.getContext('2d',colorSpace?{colorSpace}:{});if(!x)throw 0;
 if(type==='image/jpeg'){x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height)}
 x.imageSmoothingQuality='high';x.setTransform(...matrix(o,w,h));x.drawImage(img,0,0,w,h);
 const blob=await new Promise(r=>c.toBlob(r,type,quality)),size=[c.width,c.height];c.width=c.height=0;
 if(blob?.type!==type)throw 0;return {blob,size};
}
// Browsers write hidden data of their own into a saved picture, so it is taken apart again.
async function redraw(source,p,o,scale,type,quality,space){
 const same=p&&p.type===type&&p.rgb&&type!=='image/webp';
 if(!same){const {blob,size}=await draw(await load(source),o,scale,type,quality,p&&!p.tagged?'':space);return {bytes:strip(await blob.arrayBuffer()).bytes,size}}
 // Drawn without its profile, the stored colour values pass through unchanged; then the original profile goes back on.
 const {blob,size}=await draw(await load(new Blob([assemble(p,[])],{type})),o,scale,type,quality),q=parts(new Uint8Array(await blob.arrayBuffer()));
 return {bytes:assemble(q,p.icc),size};
}
// {file,removed,changes,ai}. Throws with a reason and one next step when no safe copy can be made.
async function prepare(file){
 if(!file.size)throw Error('the file is empty. Choose another copy of it.');
 if(file.size>HUGE)throw Error('it is '+Math.round(file.size/1048576)+' MB, which is too large to open here. Choose a version under 100 MB.');
 const b=new Uint8Array(await file.arrayBuffer()),p=await tidy(parts(b)),foreign=!p&&box(b);
 if(!p&&!foreign)throw Error('it is not a JPEG, PNG or WebP picture. Choose the finished picture itself.');
 const source=new Blob([b],{type:p?.type||file.type});let original;
 try{original=await picture(source)}catch{throw foreign?Error('this browser cannot open iPhone HEIC pictures. Open this page on your iPhone or in Safari and choose the same picture there.'):damaged()}
 const {ai,word,credentials}=await marks(b,p),changes=[];
 // The file's own size, upright. Camera data can make the browser announce another one.
 const real=o=>!p?[original.width,original.height]:o>4?[p.height,p.width]:[p.width,p.height],[width,height]=real(1);
 // Why each attempt was turned down. Only for developers: it is never shown.
 const tried=[];
 const good=async(bytes,type,size)=>{
  if(!bytes||bytes.length>LIMIT)return null;
  const {type:is,found}=scope.RoseImageMetadata.inspect(bytes.slice().buffer);if(is!==type||found.length)return null;
  const blob=new Blob([bytes],{type}),now=await picture(blob);
  if(now.width===size[0]&&now.height===size[1]&&alike(original,now))return blob;
  tried.push(now.width+'x'+now.height+' for '+size.join('x')+' '+apart(original,now));return null;
 };
 const attempt=async run=>{try{return await run()}catch(e){tried.push(String(e?.message||e)+(e?.cause?' '+e.cause:''));return null}};
 let made=null,turn=1;
 // How the browser shows the original decides, in case it does not follow the recorded orientation.
 const ways=p&&p.turn>1?[p.turn,1]:[1],type=!p?'image/jpeg':p.type==='image/jpeg'?'image/jpeg':'image/png';
 const drawn=async(o,scale,as,quality)=>{
  for(const space of ['display-p3','']){
   const r=await attempt(()=>redraw(p?new Blob([assemble(p)],{type:p.type}):source,p,o,scale,as,quality,space));
   if(r?.bytes.length>LIMIT)return null;
   const ok=r&&(Math.abs(r.size[0]-real(o)[0]*scale)<=1&&Math.abs(r.size[1]-real(o)[1]*scale)<=1)&&await attempt(()=>good(r.bytes,as,r.size));if(ok)return ok;
   if(p&&(p.type===as&&p.rgb||!p.tagged))return null;
  }
  return null;
 };
 for(const o of ways){
  if(made)break;turn=o;
  if(p&&o===1)made=await attempt(()=>good(assemble(p),p.type,[width,height]));
  else made=await drawn(o,1,type,.95);
 }
 if(made&&turn>1)changes.push('turned upright');
 if(!made){
  // Larger than 10 MB, or more pixels than this device can draw at once.
  const as=type==='image/png'&&!original.opaque?'image/png':'image/jpeg',fits=Math.min(1,Math.sqrt(16.7e6/(width*height)));
  const steps=as==='image/png'?[1,.75,.56,.42,.3,.2].map(s=>[s]):[...(p?.type===as?[]:[[1,.95]]),[1,.9],[1,.82],[fits,.9],[.75*fits,.9],[.56*fits,.9],[.42*fits,.88]];
  search:for(const o of ways)for(const [scale,quality] of steps){made=await drawn(o,scale,as,quality);if(made){turn=o;if(scale<1)changes.push('made smaller to fit');else if(p&&as===p.type)changes.push('compressed to fit');if(p&&as!==p.type)changes.push('saved as JPEG to fit');if(o>1)changes.push('turned upright');break search}}
 }
 if(!made)throw Error('a clean copy could not be made and checked. Take a screenshot of the picture and choose that instead.',{cause:tried.join('; ')});
 if(!p)changes.push('converted to JPEG');
 return {file:new File([made],file.name||'picture',{type:made.type}),removed:p?[...p.kind].map(k=>kinds[k]):['camera or location details'],changes,ai,word,credentials,tried};
}

// ---- The line added to the private note of a clean copy. It keeps what was removed and what the file said about AI. ----
// Before it: that a person said no child is shown (rose-executive-reference.js).
const NO_CHILD='[No child is shown.]',line=/\s*(?:\[No child is shown\.\]|(?:\[No child is shown\.\]\s*)?\[(?:Clean copy|Compared\. A person)[^\]]*\])\s*$/,AI='The file says it was made or changed with AI.';
// The same picture was found among saved AI artwork. Firm when that file said so itself; otherwise a person said so.
const TWIN_SAID='The same picture was saved before, and its file said it was made or changed with AI.',TWIN='The same picture was already saved as AI.';
// A person looked at both pictures and said that they are different. Such a pair is not asked again.
const PAIRS=/ A person compared it with saved AI pictures? ([0-9a-f, ]+): different pictures\./,short=id=>id.slice(0,8);
const differs=text=>PAIRS.exec(added(text))?.[1].split(', ')||[],pairs=ids=>ids.length?' A person compared it with saved AI picture'+(ids.length===1?' ':'s ')+ids.join(', ')+': different pictures.':'';
const answers={photo:'real photo',layout:'layout',ai:'AI'};
const upper=t=>t[0].toUpperCase()+t.slice(1);
function note(text,{removed=[],changes=[],ai=false,of='',word=false,credentials=false,twin='',type='',skipped=0,different=[],child=false}={}){
 if(child){const end=note(text,{removed,changes,ai,of,word,credentials,twin,type,skipped,different}).slice(-1500),tail=' '+NO_CHILD+added(end),words=own(end);return (words.length+tail.length>1500?words.slice(0,1499-tail.length).trimEnd()+'…':words)+tail}
 if(!removed.length&&!changes.length&&!ai&&!of&&!word&&!credentials&&!twin&&!skipped&&!different.length)return text;
 const extra=' [Clean copy'+(of?' of '+of.slice(0,8):'')+'.'+(removed.length?' Removed: '+removed.join(', ')+'.':'')+(changes.length?' '+upper(changes.join(', '))+'.':'')+(ai?' '+AI:'')+(word?' The file mentions an AI tool. Answer given: '+(answers[type]||'none')+'.':'')+(credentials?' It carried content credentials that could not be read.':'')+(twin==='said'?' '+TWIN_SAID:twin?' '+TWIN:'')+(skipped?' Not compared with '+skipped+' saved AI picture'+(skipped===1?'':'s')+' that could not be opened.':'')+pairs([...new Set(different.map(short))])+']';
 return (text.length+extra.length>1500?text.slice(0,1499-extra.length).trimEnd()+'…':text)+extra;
}
const own=text=>String(text||'').replace(line,''),added=text=>line.exec(String(text||''))?.[0]||'';
// The note after a comparison: the pairs are added, and what an earlier comparison said about AI is taken back (drop).
function amend(text,{words=own(text),different=[],drop=false}={}){
 const ids=[...new Set([...differs(text),...different.map(short)])];let end=added(text).trimEnd().replace(PAIRS,'');
 if(drop)for(const t of [TWIN_SAID,TWIN])end=end.replace(' '+t,'');
 if(ids.length)end=end&&!end.endsWith(NO_CHILD)?end.slice(0,-1)+pairs(ids)+']':end+' [Compared.'+pairs(ids)+']';
 return words+end;
}
const saysAI=text=>[AI,TWIN_SAID].some(t=>added(text).includes(t)),itself=text=>added(text).includes(AI),copyOf=(text,id)=>added(text).includes('[Clean copy of '+id.slice(0,8)+'.');
// Artwork that a machine made or a file declared: no answer of a person can change that. The image worker's files carry
// no such line; they are known by the path that only the worker is given (database/image_generation_queue.sql).
const byWorker=a=>/^campaigns\/[^/]+\/[0-9a-f]{8}-[0-9a-f]{4}-8/.test(a?.object_path||''),machine=a=>byWorker(a)||itself(a?.source_note);
const api=Object.freeze({strip,size,declaresAI,marks,prepare,picture,views,alike,couldBe,note,own,added,saysAI,itself,byWorker,machine,differs,amend,copyOf});
scope.RoseImagePrepare=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
