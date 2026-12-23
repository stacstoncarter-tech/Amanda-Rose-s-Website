'use strict';
// Checks that bytes are one complete, decodable PNG, using only Node. Text and camera details are removed
// without touching the picture; anything else that is not picture data is refused, content credentials included.
const zlib=require('zlib'),crypto=require('crypto');
const SIGN=Buffer.from('89504e470d0a1a0a','hex'),KEEP=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','gAMA','cHRM','sRGB','iCCP','sBIT','pHYs','bKGD','hIST','cICP','mDCV','cLLI']),DROP=new Set(['tEXt','zTXt','iTXt','tIME','eXIf']);
const MAX=10485760,CHANNELS={0:1,2:3,3:1,4:2,6:4},DEPTHS={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
class ImageError extends Error{constructor(code){super(code);this.code=code}}
const need=ok=>{if(!ok)throw new ImageError('invalid_image')};
const paeth=(a,b,c)=>{const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c};
function inspect(input,want){
 const b=Buffer.from(input);if(b.length>MAX)throw new ImageError('oversized');
 need(b.length>45&&b.subarray(0,8).equals(SIGN));
 const kept=[SIGN],data=[],removed=new Set();let head,palette,ended=false,closed=false;
 for(let i=8;i<b.length;){
  need(!ended&&i+12<=b.length);const size=b.readUInt32BE(i),end=i+12+size;need(end<=b.length);
  const type=b.toString('latin1',i+4,i+8),body=b.subarray(i+8,end-4);need(zlib.crc32(b.subarray(i+4,end-4))===b.readUInt32BE(end-4));
  need((type==='IHDR')===(i===8));
  if(type==='IHDR'){need(size===13);head={width:body.readUInt32BE(0),height:body.readUInt32BE(4),depth:body[8],color:body[9]};
   need(DEPTHS[head.color]?.includes(head.depth)&&!body[10]&&!body[11]&&!body[12]);if(want&&(head.width!==want.width||head.height!==want.height))throw new ImageError('wrong_dimensions');need(head.width>0&&head.height>0&&head.width<=4096&&head.height<=4096)}
  if(type==='IDAT'){need(!closed);data.push(body)}else if(data.length)closed=true;
  if(type==='PLTE'){need(!palette&&!data.length&&size>0&&size%3===0&&size<=768);palette=true}
  if(type==='IEND'){need(size===0);ended=true}
  if(KEEP.has(type))kept.push(b.subarray(i,end));else{need(DROP.has(type));removed.add(type)}
  i=end;
 }
 need(ended&&data.length&&(head.color!==3||palette));
 const bits=CHANNELS[head.color]*head.depth,row=Math.ceil(head.width*bits/8),step=Math.max(1,bits>>3),total=(row+1)*head.height;let raw;
 try{raw=zlib.inflateSync(Buffer.concat(data),{maxOutputLength:total})}catch{throw new ImageError('invalid_image')}
 need(raw.length===total);
 // Undo the row filters: this is the real decode. A picture of one flat colour is treated as a failed render.
 let flat=true;const first=Buffer.alloc(step);let above=Buffer.alloc(row);
 for(let y=0;y<head.height;y++){
  const at=y*(row+1),filter=raw[at],line=raw.subarray(at+1,at+1+row);need(filter<=4);
  for(let x=0;x<row;x++){const l=x>=step?line[x-step]:0,u=above[x],c=x>=step?above[x-step]:0;line[x]+=filter===1?l:filter===2?u:filter===3?(l+u)>>1:filter===4?paeth(l,u,c):0;
   if(flat){if(!y&&x<step)first[x]=line[x];else if(line[x]!==first[x%step])flat=false}}
  above=line;
 }
 need(!flat);
 const bytes=Buffer.concat(kept);
 return {bytes,width:head.width,height:head.height,size:bytes.length,removed:[...removed],sha256:crypto.createHash('sha256').update(bytes).digest('hex'),md5:crypto.createHash('md5').update(bytes).digest('hex')};
}
function encode(width,height,pixel){
 const raw=Buffer.alloc((width*3+1)*height);for(let y=0;y<height;y++)for(let x=0;x<width;x++)raw.set(pixel(x,y),y*(width*3+1)+1+x*3);
 const chunk=(type,body)=>{const t=Buffer.concat([Buffer.from(type,'latin1'),body]),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(body.length);c.writeUInt32BE(zlib.crc32(t));return Buffer.concat([n,t,c])};
 const head=Buffer.alloc(13);head.writeUInt32BE(width,0);head.writeUInt32BE(height,4);head[8]=8;head[9]=2;
 return Buffer.concat([SIGN,chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
module.exports={inspect,encode,ImageError,MAX};
