(function(){
'use strict';
// Stops a private likeness or pose photo from being used as campaign artwork, where it could become public.
// Compares what the pictures look like, not their bytes: a copy without hidden data, turned upright, saved again or
// made smaller is still found. A cropped or edited photo is not, so the reviewer remains the real safeguard. This runs
// in the browser; the database does not enforce it.
const folder='references',page=1000,{picture,alike,couldBe,size}=window.RoseImagePrepare;
// Saved files never change, so each is loaded once. Only in memory, and emptied on every lock.
const seen=new Map(),shapes=new Map();
let round=0;
const forget=()=>{round++;seen.clear();shapes.clear()};
const same=async(a,b)=>{if(a.size!==b.size)return false;const [x,y]=await Promise.all([a,b].map(async f=>new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())).join()));return x===y};
// list({prefix,limit,offset}) answers Storage's file list, read(path) one private file, head(path), optional, at least
// its first part. own is the likeness this artwork was made with. It must be in the list, or the list cannot be trusted.
// For artwork without a person, own is an array of every saved reference: one of them must be listed, unless none is
// saved. Every failure is an error, never "no match". A reference whose file was deleted from Storage is not in the
// list and cannot be compared.
async function matches(blob,own,{list,read,head,progress=()=>{}}){
 const files=[],mine=round;
 for(let offset=0;;offset+=page){
  const rows=await list({prefix:folder,limit:page,offset,sortBy:{column:'name',order:'asc'}});
  if(!Array.isArray(rows))throw Error('Unexpected file list');
  files.push(...rows.filter(f=>f?.id).map(f=>({path:folder+'/'+f.name,size:Number(f.metadata?.size??NaN)})));
  if(rows.length<page)break;
 }
 if(!own||(own.length&&!files.some(f=>[].concat(own).includes(f.path))))throw Error('The saved likeness was not found');
 if(!files.length)return false;
 const art=await picture(blob);let done=0,found=false,first=head;
 const check=async f=>{
  let whole=null;
  if(!seen.has(f.path)){
   // Most photos have another shape. The first part of the file shows that, so the rest need not be loaded.
   if(!shapes.has(f.path)&&first&&f.size!==blob.size){
    const part=await first(f.path).catch(e=>{if(e?.stopped)throw e;first=null;return null});
    if(part instanceof Blob&&part.size){if(part.size===f.size)whole=part;const wh=size(await part.slice(0,262144).arrayBuffer());if(wh?.every(n=>n>0))shapes.set(f.path,wh)}
   }
   if(shapes.has(f.path)&&!couldBe(art,shapes.get(f.path)))return false;
   whole??=await read(f.path);if(!(whole instanceof Blob)||!whole.size)throw Error('A saved reference could not be read');
   if(await same(whole,blob))return true;
   const shown=await picture(whole);if(mine!==round)throw Error('Stopped');seen.set(f.path,shown);
  }
  return alike(art,seen.get(f.path),true);
 };
 const queue=files.values(),work=async()=>{for(const f of queue){if(found)return;if(await check(f))found=true;progress(++done,files.length)}};
 await Promise.all([work(),work(),work()]);
 return found;
}
window.RoseReferenceCheck=Object.freeze({matches,forget});
})();
