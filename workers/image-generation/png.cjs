'use strict';
// Checks that bytes are one complete, decodable picture. Text and camera details are removed from a PNG without
// touching the picture; anything else that is not picture data is refused, content credentials included. A JPEG
// is decoded in full and saved again as a PNG, because the queue stores only PNG.
const zlib=require('zlib'),crypto=require('crypto'),jpeg=require('./vendor/jpeg-decoder.js'),metadata=require('../../rose-image-metadata.js');
const sum=(kind,x)=>crypto.createHash(kind).update(x).digest('hex');
const SIGN=Buffer.from('89504e470d0a1a0a','hex'),KEEP=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','gAMA','cHRM','sRGB','iCCP','sBIT','pHYs','bKGD','hIST','cICP','mDCV','cLLI']),DROP=new Set(['tEXt','zTXt','iTXt','tIME','eXIf']);
// zlib.crc32 is recent; not every place this can run has it.
const table=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^n>>>1:n>>>1;return n});
const crc32=zlib.crc32||(b=>{let c=~0;for(const x of b)c=table[(c^x)&255]^c>>>8;return ~c>>>0});
const MAX=10485760,CHANNELS={0:1,2:3,3:1,4:2,6:4},DEPTHS={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
class ImageError extends Error{constructor(code){super(code);this.code=code}}
const need=ok=>{if(!ok)throw new ImageError('invalid_image')};
const paeth=(a,b,c)=>{const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c};
function inspect(input,want,pixels,most=17e6){
 const b=Buffer.from(input);if(b.length>MAX)throw new ImageError('oversized');
 need(b.length>45&&b.subarray(0,8).equals(SIGN));
 const kept=[SIGN],data=[],removed=new Set();let head,palette,clear,ended=false,closed=false;
 for(let i=8;i<b.length;){
  need(!ended&&i+12<=b.length);const size=b.readUInt32BE(i),end=i+12+size;need(end<=b.length);
  const type=b.toString('latin1',i+4,i+8),body=b.subarray(i+8,end-4);need(crc32(b.subarray(i+4,end-4))===b.readUInt32BE(end-4));
  need((type==='IHDR')===(i===8));
  if(type==='IHDR'){need(size===13);head={width:body.readUInt32BE(0),height:body.readUInt32BE(4),depth:body[8],color:body[9]};
   need(DEPTHS[head.color]?.includes(head.depth)&&!body[10]&&!body[11]&&!body[12]);if(want&&(head.width!==want.width||head.height!==want.height))throw new ImageError('wrong_dimensions');need(head.width>0&&head.height>0&&head.width<=4096&&head.height<=4096&&head.width*head.height<=most)}
  if(type==='IDAT'){need(!closed);data.push(body)}else if(data.length)closed=true;
  if(type==='PLTE'){need(!palette&&!data.length&&size>0&&size%3===0&&size<=768);palette=body}if(type==='tRNS')clear=body
  if(type==='IEND'){need(size===0);ended=true}
  if(KEEP.has(type))kept.push(b.subarray(i,end));else{if(type==='caBX')throw new ImageError('content_credentials');need(DROP.has(type));removed.add(type)}
  i=end;
 }
 need(ended&&data.length&&(head.color!==3||palette));
 const bits=CHANNELS[head.color]*head.depth,row=Math.ceil(head.width*bits/8),step=Math.max(1,bits>>3),total=(row+1)*head.height;let raw;
 try{raw=zlib.inflateSync(Buffer.concat(data),{maxOutputLength:total})}catch{throw new ImageError('invalid_image')}
 need(raw.length===total);
 // Undo the row filters: this is the real decode. A picture of one flat colour is treated as a failed render.
 let flat=true;const first=Buffer.alloc(step);let above=Buffer.alloc(row);const rgb=pixels&&Buffer.alloc(head.width*head.height*3);
 for(let y=0;y<head.height;y++){
  const at=y*(row+1),filter=raw[at],line=raw.subarray(at+1,at+1+row);need(filter<=4);
  for(let x=0;x<row;x++){const l=x>=step?line[x-step]:0,u=above[x],c=x>=step?above[x-step]:0;line[x]+=filter===1?l:filter===2?u:filter===3?(l+u)>>1:filter===4?paeth(l,u,c):0;
   if(flat){if(!y&&x<step)first[x]=line[x];else if(line[x]!==first[x%step])flat=false}}
  if(rgb)paint(rgb,y*head.width*3,line,head,palette,clear);
  above=line;
 }
 need(!flat);
 const bytes=Buffer.concat(kept);
 return {bytes,width:head.width,height:head.height,size:bytes.length,removed:[...removed],sha256:sum('sha256',bytes),md5:sum('md5',bytes),...(rgb?{rgb}:{})};
}
// One decoded PNG row as 8-bit colour. Transparent parts become white.
function paint(out,at,line,{width,depth,color},palette,clear){
 const many=CHANNELS[color],top=(1<<depth)-1,get=i=>depth===8?line[i]:depth===16?line[i*2]:(line[i*depth>>3]>>(8-depth-(i*depth&7)))&top;
 for(let x=0;x<width;x++){
  let r,g,b,a=255;const i=x*many;
  if(color===3){const k=get(i)*3;need(k+2<palette.length);[r,g,b]=[palette[k],palette[k+1],palette[k+2]];a=clear?.[k/3]??255}
  else if(color===0||color===4){r=g=b=depth<8?Math.round(get(i)*255/top):get(i);if(color===4)a=get(i+1)}
  else{r=get(i);g=get(i+1);b=get(i+2);if(color===6)a=get(i+3)}
  for(const v of [r,g,b])out[at++]=a===255?v:Math.round((v*a+255*(255-a))/255);
 }
}
// {type, width, height, rgb} of a PNG or JPEG.
function decode(input,want,most=17e6){
 const b=Buffer.from(input);if(b.length>MAX)throw new ImageError('oversized');
 if(!(b[0]===0xFF&&b[1]===0xD8))return {type:'image/png',...inspect(b,want,true,most)};
 let found,image;try{found=metadata.inspect(b).found}catch{throw new ImageError('invalid_image')}
 if(found.some(x=>/content credentials/.test(x)))throw new ImageError('content_credentials');need(!found.includes('extra data after the image')&&upright(b));
 try{image=jpeg(b,{useTArray:true,formatAsRGBA:false,tolerantDecoding:false,maxResolutionInMP:most/1e6,maxMemoryUsageInMB:512})}catch{throw new ImageError('invalid_image')}
 const {width,height}=image,rgb=Buffer.from(image.data);if(want&&(width!==want.width||height!==want.height))throw new ImageError('wrong_dimensions');need(rgb.length===width*height*3);
 return {type:'image/jpeg',width,height,rgb};
}
// Phone photos can be stored sideways with a note to turn them. Reading them without turning would be wrong.
function upright(b){
 for(let i=2;i+4<b.length&&b[i]===0xFF&&b[i+1]!==0xDA;i+=2+b.readUInt16BE(i+2)){
  if(b[i+1]!==0xE1||b.toString('latin1',i+4,i+8)!=='Exif')continue;
  try{const t=i+10,le=b.toString('latin1',t,t+2)==='II',u16=x=>le?b.readUInt16LE(x):b.readUInt16BE(x),d=t+(le?b.readUInt32LE(t+4):b.readUInt32BE(t+4));
   for(let n=0;n<u16(d);n++)if(u16(d+2+n*12)===0x112)return u16(d+10+n*12)===1}catch{return false}
 }
 return true;
}
// The checked PNG that gets stored, plus what the engine originally sent.
function normalize(input,want){
 const b=Buffer.from(input),source={source_sha256:sum('sha256',b),source_type:b[0]===0xFF&&b[1]===0xD8?'image/jpeg':'image/png'};
 if(source.source_type==='image/png')return {...inspect(b,want),...source};
 const {width,height,rgb}=decode(b,want);return {...inspect(encodeRgb(width,height,rgb),want),...source};
}
// A copy no larger than max on either side, as PNG with nothing but the picture. Each new pixel is the average of
// the area it covers. Large photos are refused: a hosted worker has 256 MB of memory and two seconds of computing.
function shrink(input,max){
 const {width,height,rgb}=decode(input,undefined,5e6),k=Math.min(1,max/Math.max(width,height)),w=Math.max(1,Math.round(width*k)),h=Math.max(1,Math.round(height*k)),out=Buffer.alloc(w*h*3);
 for(let y=0;y<h;y++){const y0=Math.floor(y*height/h),y1=Math.max(y0+1,Math.floor((y+1)*height/h));
  for(let x=0;x<w;x++){const x0=Math.floor(x*width/w),x1=Math.max(x0+1,Math.floor((x+1)*width/w)),n=(y1-y0)*(x1-x0);let r=0,g=0,b=0;
   for(let v=y0;v<y1;v++)for(let u=x0;u<x1;u++){const i=(v*width+u)*3;r+=rgb[i];g+=rgb[i+1];b+=rgb[i+2]}
   const o=(y*w+x)*3;out[o]=Math.round(r/n);out[o+1]=Math.round(g/n);out[o+2]=Math.round(b/n)}}
 return encodeRgb(w,h,out);
}
function encodeRgb(width,height,rgb){
 const row=width*3,raw=Buffer.alloc((row+1)*height);
 for(let y=0;y<height;y++){const at=y*(row+1);raw[at]=1;for(let x=0;x<row;x++)raw[at+1+x]=rgb[y*row+x]-(x<3?0:rgb[y*row+x-3])}
 const chunk=(type,body)=>{const t=Buffer.concat([Buffer.from(type,'latin1'),body]),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(body.length);c.writeUInt32BE(crc32(t));return Buffer.concat([n,t,c])};
 const head=Buffer.alloc(13);head.writeUInt32BE(width,0);head.writeUInt32BE(height,4);head[8]=8;head[9]=2;
 return Buffer.concat([SIGN,chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
function encode(width,height,pixel){const rgb=Buffer.alloc(width*height*3);for(let y=0;y<height;y++)for(let x=0;x<width;x++)rgb.set(pixel(x,y),(y*width+x)*3);return encodeRgb(width,height,rgb)}
module.exports={inspect,normalize,decode,shrink,encode,ImageError,MAX};
