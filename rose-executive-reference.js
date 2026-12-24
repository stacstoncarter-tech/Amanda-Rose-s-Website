(function(){
'use strict';
// Stops a private likeness or pose photo from being used as campaign artwork, where it could become public, and finds
// artwork that was saved as AI before. Compares what the pictures look like, not their bytes: a copy without hidden data
// or colour profile, turned upright, saved again or made smaller is still found. A cropped, edited or recoloured one is
// not, so the reviewer remains the real safeguard. This runs in the browser; the database does not enforce it.
const folder='references',page=1000,{views,alike,couldBe,size,saysAI,itself,twinOnly}=window.RoseImagePrepare;
// Saved files never change, so each is loaded once. Only in memory, and emptied on every lock.
const seen=new Map(),shapes=new Map();
let round=0;
const forget=()=>{round++;seen.clear();shapes.clear()};
const same=async(a,b)=>{if(a.size!==b.size)return false;const [x,y]=await Promise.all([a,b].map(async f=>new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())).join()));return x===y};
// unreadable: trying again will not help, because the stored file itself is damaged or gone.
const unreadable=(path,why)=>Object.assign(Error(why),{path,unreadable:true});
// The first of files that shows the same picture, or null. read(path) loads one private file, head(path), optional, at
// least its first part (part bytes). broken(error) may accept that a file cannot be opened; without it that is an error.
async function find(blob,files,{read,head,part:length=262144,progress=()=>{},broken}){
 if(!files.length)return null;
 const mine=round,art=await views(blob);let done=0,hit=null,over=false,first=head;
 const load=async f=>{
  const whole=await read(f.path).catch(e=>{throw e?.status===404?unreadable(f.path,'A saved picture is gone'):e});
  if(!(whole instanceof Blob))throw Error('A saved picture could not be read');return whole;
 };
 const check=async f=>{
  if(!seen.has(f.path)){
   let whole=null;
   // Most pictures have another shape. The first part of the file shows that, so the rest need not be loaded.
   if(!shapes.has(f.path)&&first&&f.size!==blob.size){
    const start=await first(f.path).catch(e=>{if(e?.stopped)throw e;if(e?.status!==404)first=null;return null});
    if(start instanceof Blob&&start.size){
     if(start.size===f.size||start.size!==length&&Number.isNaN(f.size))whole=start;
     // Fewer or more bytes than the list says: the whole file is loaded and measured instead.
     if(whole||Number.isNaN(f.size)||start.size===Math.min(length,f.size)){const wh=size(await start.slice(0,length).arrayBuffer());if(wh?.every(n=>n>0))shapes.set(f.path,wh)}
    }
   }
   if(shapes.has(f.path)&&!couldBe(art[0],shapes.get(f.path)))return false;
   whole??=await load(f);
   if(!whole.size||!Number.isNaN(f.size)&&whole.size!==f.size)throw unreadable(f.path,'A saved picture is not complete');
   if(await same(whole,blob))return true;
   const shown=await views(whole).catch(()=>{throw unreadable(f.path,'A saved picture is damaged')});if(mine!==round)throw Error('Stopped');seen.set(f.path,shown);
  }
  return seen.get(f.path).some(a=>art.some(b=>alike(b,a,true)));
 };
 // Once one worker has found the picture or failed, the others start nothing and stay silent.
 const queue=files.values(),work=async()=>{for(const f of queue){
  let is=false;
  try{is=await check(f)}catch(e){if(over)return;if(!e.unreadable||!broken||mine!==round){over=true;throw e}broken(e)}
  if(over||mine!==round)return;
  if(is){hit=f;over=true;return}
  progress(++done,files.length);
 }};
 await Promise.all([work(),work(),work()]);
 if(mine!==round)throw Error('Stopped');
 return hit;
}
// list({prefix,limit,offset}) answers Storage's file list. own is the likeness this artwork was made with. It must be in
// the list, or the list cannot be trusted. For artwork without a person, own is an array of every saved reference: one of
// them must be listed, unless none is saved. Every failure is an error, never "no match". A reference whose file was
// deleted from Storage is not in the list and cannot be compared.
async function matches(blob,own,{list,...options}){
 const files=[];
 for(let offset=0;;offset+=page){
  const rows=await list({prefix:folder,limit:page,offset,sortBy:{column:'name',order:'asc'}});
  if(!Array.isArray(rows))throw Error('Unexpected file list');
  files.push(...rows.filter(f=>f?.id).map(f=>({path:folder+'/'+f.name,size:Number(f.metadata?.size??NaN)})));
  if(rows.length<page)break;
 }
 // An empty list may just as well be a refused one, so only a filled list proves that this one likeness is gone.
 if(!own||(own.length&&!files.some(f=>[].concat(own).includes(f.path))))throw Object.assign(Error('The saved likeness was not found'),{missing:typeof own==='string'&&files.length>0});
 return !!await find(blob,files,options);
}
// Is this picture already saved as AI artwork, in any campaign? rows(offset) answers the artwork records, page by page.
// asset: that record. said: its file said so itself, otherwise a person did. Records that are AI only because of such a
// comparison are left out, so that correcting the first one is enough. skipped: AI artwork whose file is damaged or gone.
// It is reported instead of refused: one lost draft must not stop all work, and a person answers and reviews as well.
async function savedAI(blob,{rows,except,...options}){
 const all=[];for(let offset=0;;offset+=page){const next=await rows(offset);if(!Array.isArray(next))throw Error('Unexpected artwork list');all.push(...next);if(next.length<page)break}
 const ai=all.filter(a=>a.kind==='campaign_image'&&a.id!==except&&(saysAI(a.source_note)||a.image_type==='ai'&&!twinOnly(a.source_note))),skipped=[];
 // First the ones whose own file said so, then their copies, then what only a person said.
 for(const [said,own] of [[true,true],[true,false],[false,false]]){
  const some=ai.filter(a=>saysAI(a.source_note)===said&&itself(a.source_note)===own),hit=await find(blob,some.map(a=>({path:a.object_path,size:NaN})),{...options,broken:e=>skipped.push(some.find(a=>a.object_path===e.path))});
  if(hit)return {asset:some.find(a=>a.object_path===hit.path),said,skipped:[]};
 }
 return {asset:null,said:false,skipped};
}
window.RoseReferenceCheck=Object.freeze({matches,savedAI,forget});
})();
