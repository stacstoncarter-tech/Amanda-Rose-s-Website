/* Finds anything inside an image file besides the picture itself: GPS and camera details, edit history,
   prompts, comments, hidden thumbnails and appended files. Only known picture data is accepted, so anything
   unrecognised is reported too. It never changes a file. */
(function(scope){'use strict';
const text=(b,i,n)=>String.fromCharCode(...b.subarray(i,i+n));
const names={eXIf:'EXIF camera or location details',tEXt:'embedded text, such as a prompt or author',zTXt:'embedded text, such as a prompt or author',iTXt:'embedded text, such as a prompt or author',tIME:'an edit date',caBX:'content credentials (C2PA)',acTL:'animation frames','EXIF':'EXIF camera or location details','XMP ':'XMP editing details',ANIM:'animation frames',ANMF:'animation frames'};
const damaged=()=>Error('The image file is damaged or incomplete.');
function png(b,v,found){
 const allowed=new Set(['IHDR','PLTE','IDAT','IEND','tRNS','gAMA','cHRM','sRGB','iCCP','sBIT','pHYs','bKGD','hIST','cICP','mDCV','cLLI']);
 for(let i=8;;){
  if(i+12>b.length)throw damaged();
  const size=v.getUint32(i),type=text(b,i+4,4);i+=12+size;if(i>b.length)throw damaged();
  if(!allowed.has(type))found.add(names[type]||'unrecognised data ('+type.replace(/[^\w]/g,'?')+')');
  if(type==='IEND'){if(i!==b.length)found.add('extra data after the image');return}
 }
}
function webp(b,v,found){
 const allowed=new Set(['VP8 ','VP8L','VP8X','ALPH','ICCP']),end=v.getUint32(4,true)+8;let picture=false;
 if(end>b.length)throw damaged();if(end<b.length)found.add('extra data after the image');
 for(let i=12;i<end;){
  if(i+8>end)throw damaged();
  const type=text(b,i,4),size=v.getUint32(i+4,true);i+=8+size+(size&1);if(i>end)throw damaged();
  if(type==='VP8 '||type==='VP8L')picture=true;
  if(!allowed.has(type))found.add(names[type]||'unrecognised data ('+type.replace(/[^\w]/g,'?')+')');
 }
 if(!picture&&!found.size)throw damaged();
}
function jpeg(b,v,found){
 for(let i=2;;){
  if(b[i]!==0xFF)throw damaged();
  while(b[i]===0xFF)i++;
  const m=b[i++];if(m===undefined)throw damaged();
  if(m===0xD9){if(i!==b.length)found.add('extra data after the image');return}
  if(i+2>b.length)throw damaged();
  const size=v.getUint16(i),at=i+2;i+=size;if(size<2||i>b.length)throw damaged();
  if(m===0xDA){while(i<b.length&&!(b[i]===0xFF&&b[i+1]!==0&&b[i+1]!==0xFF&&!(b[i+1]>=0xD0&&b[i+1]<=0xD7)))i++;continue}
  if(m===0xFE)found.add('an embedded comment');
  else if(m>=0xE0&&m<=0xEF){
   const id=text(b,at,Math.min(size-2,30));
   if(m===0xE0&&id.startsWith('JFIF\0')&&size===16||m===0xE2&&id.startsWith('ICC_PROFILE\0')||m===0xEE&&id.startsWith('Adobe')&&size===14)continue;
   found.add(m===0xE1&&id.startsWith('Exif')?names.eXIf:m===0xE1&&id.startsWith('http')?names['XMP ']:m===0xED?'IPTC or Photoshop details':m===0xEB?names.caBX:m===0xE0?'an embedded thumbnail':'unrecognised data (APP'+(m-0xE0)+')');
  }else if(!(m>=0xC0&&m<=0xCF&&m!==0xC8||m===0xDB||m===0xDD))found.add('unrecognised data (0x'+m.toString(16)+')');
 }
}
// {type, found}: found lists, in plain words, everything that is not picture data.
function inspect(buffer){
 const b=new Uint8Array(buffer),v=new DataView(b.buffer,b.byteOffset,b.byteLength),found=new Set();let type;
 if(b.length>=8&&text(b,0,8)==='\x89PNG\r\n\x1a\n'){type='image/png';png(b,v,found)}
 else if(b.length>=12&&text(b,0,4)==='RIFF'&&text(b,8,4)==='WEBP'){type='image/webp';webp(b,v,found)}
 else if(b[0]===0xFF&&b[1]===0xD8){type='image/jpeg';jpeg(b,v,found)}
 else throw Error('The file is not a JPEG, PNG or WebP image.');
 return {type,found:[...found]};
}
scope.RoseImageMetadata={inspect};if(typeof module!=='undefined')module.exports={inspect};
})(typeof window!=='undefined'?window:globalThis);
