/* Private image intake core: format detection, checksums and defensive ZIP reading.
   No DOM, no network. File names never leave this module except as return values. */
(function(scope){'use strict';
const MB=1048576;
const LIMITS=Object.freeze({fileBytes:50*MB,batchFiles:500,archiveBytes:4095*MB,archiveEntries:2000,expandedBytes:16384*MB,ratio:100});
const EXT={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif'};
const HEIC=['heic','heix','heim','heis','hevc','hevx','hevm','hevs'];
class IntakeError extends Error{constructor(code,message){super(message);this.name='IntakeError';this.code=code}}
const fail=(code,message)=>{throw new IntakeError(code,message)};
// iCloud downloads hold a short video beside each Live Photo. Videos are listed, never imported.
const isVideo=name=>/\.(mov|mp4|m4v|avi|mkv|webm|3gp|3g2|mts|m2ts|mpe?g|wmv)$/i.test(name);
const ascii=(b,o,n)=>String.fromCharCode(...b.subarray(o,o+n));

// The bytes decide the type. Extensions and browser-reported MIME types are not trusted.
function detect(b){
 if(b.length>=3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'image/jpeg';
 if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return 'image/png';
 if(b.length>=12&&ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP')return 'image/webp';
 if(b.length>=16&&ascii(b,4,4)==='ftyp'){
  const size=((b[0]<<24)|(b[1]<<16)|(b[2]<<8)|b[3])>>>0;if(size<16||size>4096)return null;
  const major=ascii(b,8,4),brands=[major];
  for(let i=16;i+4<=Math.min(size,b.length);i+=4)brands.push(ascii(b,i,4));
  if(brands.some(x=>x==='avif'||x==='avis'))return null;
  if(brands.some(x=>HEIC.includes(x)))return 'image/heic';
  if(major==='mif1'||major==='msf1')return 'image/heif';
 }
 return null;
}
const bytesOf=async blob=>new Uint8Array(await blob.arrayBuffer());
// Web Crypto has no incremental digest, so one whole file is held in memory. The size
// check comes first and callers hash one file at a time, which bounds memory to one file.
async function inspect(blob,limits=LIMITS){
 if(!blob.size)fail('empty','File is empty');
 if(blob.size>limits.fileBytes)fail('too_large','Larger than '+Math.floor(limits.fileBytes/MB)+' MB');
 const type=detect(await bytesOf(blob.slice(0,4096)));
 if(!type)fail('type','Not a JPEG, PNG, WebP or HEIC/HEIF image');
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
 return {type,size:blob.size,sha256:Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')};
}
const objectPath=(sha,type)=>'originals/'+sha.slice(0,2)+'/'+sha+'.'+EXT[type];

const table=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0}
function crc32(b,seed=0){let c=~seed>>>0;for(let i=0;i<b.length;i++)c=table[(c^b[i])&255]^(c>>>8);return ~c>>>0}

// Without the UTF-8 flag a name is officially CP437, but many tools write UTF-8 anyway.
const CP437='ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
function decodeName(b,utf8){
 if(utf8)return new TextDecoder().decode(b);
 try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{return Array.from(b,x=>x<128?String.fromCharCode(x):CP437[x-128]).join('')}
}
// Control and text-direction characters can disguise a name; they are never needed.
const cleanName=s=>String(s||'').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,255)||'unnamed';
function safeName(raw){
 const name=raw.replaceAll('\\','/');
 if(!name||/[\0-\x1f\x7f]/.test(name)||name.startsWith('/')||/^[a-z]:/i.test(name)||name.split('/').includes('..'))fail('zip_path','ZIP contains an unsafe file path');
 return name;
}
// Reads only the directory. Everything here is untrusted, so any structural doubt rejects the archive.
async function openZip(file,limits=LIMITS){
 if(file.size>limits.archiveBytes)fail('zip_size','ZIP is larger than '+Math.floor(limits.archiveBytes/MB)+' MB. Split it into smaller archives');
 if(file.size<22)fail('zip_invalid','Not a valid ZIP file');
 const start=Math.max(0,file.size-65557),tail=await bytesOf(file.slice(start)),tv=new DataView(tail.buffer);
 let e=-1;for(let i=tail.length-22;i>=0;i--)if(tv.getUint32(i,true)===0x06054b50&&i+22+tv.getUint16(i+20,true)===tail.length){e=i;break}
 if(e<0)fail('zip_invalid','Not a complete ZIP file');
 const count=tv.getUint16(e+10,true),cdSize=tv.getUint32(e+12,true),cdAt=tv.getUint32(e+16,true);
 if(count===0xffff||cdSize===0xffffffff||cdAt===0xffffffff||(e>=20&&tv.getUint32(e-20,true)===0x07064b50))fail('zip64','ZIP64 archives are not supported. Split it into smaller archives');
 if(tv.getUint16(e+4,true)||tv.getUint16(e+6,true)||tv.getUint16(e+8,true)!==count)fail('zip_invalid','Multi-part ZIP files are not supported');
 if(count>limits.archiveEntries)fail('zip_entries','ZIP has more than '+limits.archiveEntries+' entries');
 if(cdAt+cdSize!==start+e||cdSize>count*(46+3*65535))fail('zip_invalid','ZIP directory is damaged');
 if(cdSize>16*MB)fail('zip_invalid','ZIP directory is too large');
 const cd=await bytesOf(file.slice(cdAt,cdAt+cdSize)),v=new DataView(cd.buffer),entries=[],skipped=[],ranges=[];let p=0,total=0;
 for(let i=0;i<count;i++){
  if(p+46>cd.length||v.getUint32(p,true)!==0x02014b50)fail('zip_invalid','ZIP directory is damaged');
  const n=v.getUint16(p+28,true),x=v.getUint16(p+30,true),k=v.getUint16(p+32,true);
  if(p+46+n+x+k>cd.length)fail('zip_invalid','ZIP directory is damaged');
  const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),crc=v.getUint32(p+16,true),packed=v.getUint32(p+20,true),size=v.getUint32(p+24,true),at=v.getUint32(p+42,true);
  const rawName=cd.slice(p+46,p+46+n),name=safeName(decodeName(rawName,flags&0x800));
  const mode=v.getUint16(p+4,true)>>8===3?v.getUint16(p+40,true)&0xf000:0;p+=46+n+x+k;
  if(flags&0x2041)fail('zip_encrypted','Password-protected ZIP files are not supported');
  if([packed,size,at].includes(0xffffffff))fail('zip64','ZIP64 archives are not supported. Split it into smaller archives');
  ranges.push({at,packed});
  const base=cleanName(name.split('/').pop());
  if(name.endsWith('/')||name.startsWith('__MACOSX/')||base==='.DS_Store'||base.startsWith('._'))continue;
  const skip=reason=>skipped.push({name:base,reason});
  if(mode===0xa000){skip('Link, not a file');continue}
  if(isVideo(base)){skipped.push({name:base,reason:'Video, not imported',video:true});continue}
  if(/\.(zip|rar|7z|tar|t?gz|bz2|xz)$/i.test(base)){skip('Archive inside an archive');continue}
  if(!/\.(jpe?g|png|webp|hei[cf])$/i.test(base)){skip('Not a supported image');continue}
  if(method!==0&&method!==8){skip('Unsupported ZIP compression');continue}
  if(size>limits.fileBytes){skip('Larger than '+Math.floor(limits.fileBytes/MB)+' MB');continue}
  if(size>MB&&size>packed*limits.ratio)fail('zip_bomb','ZIP expands suspiciously and was rejected');
  total+=size;if(total>limits.expandedBytes)fail('zip_bomb','ZIP expands beyond the allowed total size');
  entries.push({name:base,flags,method,crc,packed,size,at,rawName,file});
 }
 if(p!==cd.length)fail('zip_invalid','ZIP directory is damaged');
 // Overlapping entries let a small file expand many times over. The local header is read because its
 // extra field, which the directory does not describe, can be used to hide other entries.
 for(let i=0;i<ranges.length;i+=64)await Promise.all(ranges.slice(i,i+64).map(async r=>{
  const h=new DataView((await file.slice(r.at,r.at+30).arrayBuffer()));
  if(h.byteLength<30||h.getUint32(0,true)!==0x04034b50)fail('zip_invalid','ZIP entry header is damaged');
  r.end=r.at+30+h.getUint16(26,true)+h.getUint16(28,true)+r.packed;
  if(r.end>cdAt)fail('zip_invalid','ZIP entry is outside the archive');
 }));
 ranges.sort((a,b)=>a.at-b.at);for(let i=1;i<ranges.length;i++)if(ranges[i].at<ranges[i-1].end)fail('zip_bomb','ZIP entries overlap and were rejected');
 return {entries,skipped};
}
async function extract(entry){
 const {file,at}=entry,h=await bytesOf(file.slice(at,at+30)),v=new DataView(h.buffer);
 if(h.length<30||v.getUint32(0,true)!==0x04034b50||v.getUint16(8,true)!==entry.method||v.getUint16(6,true)&1)fail('zip_invalid','ZIP entry header does not match its directory');
 const n=v.getUint16(26,true),begin=at+30+n+v.getUint16(28,true),name=await bytesOf(file.slice(at+30,at+30+n));
 if(name.length!==entry.rawName.length||name.some((x,i)=>x!==entry.rawName[i]))fail('zip_invalid','ZIP entry header does not match its directory');
 let stream=file.slice(begin,begin+entry.packed).stream();
 if(entry.method===8){
  try{stream=stream.pipeThrough(new DecompressionStream('deflate-raw'))}catch{fail('zip_browser','This browser cannot open ZIP files. Update it, or select the images directly')}
 }
 const reader=stream.getReader(),parts=[];let size=0,crc=0;
 for(;;){
  let step;try{step=await reader.read()}catch{fail('zip_corrupt','ZIP entry is damaged')}
  if(step.done)break;size+=step.value.length;
  if(size>entry.size){await reader.cancel().catch(()=>{});fail('zip_size_mismatch','ZIP entry is larger than declared')}
  crc=crc32(step.value,crc);parts.push(step.value);
 }
 if(size!==entry.size)fail('zip_size_mismatch','ZIP entry is smaller than declared');
 if(crc!==entry.crc)fail('zip_crc','ZIP entry failed its integrity check');
 return new Blob(parts);
}
const api={LIMITS,EXT,isVideo,IntakeError,cleanName,detect,inspect,objectPath,crc32,openZip,extract};
scope.RoseImageIntake=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
