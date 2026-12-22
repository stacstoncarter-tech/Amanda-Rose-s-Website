/* Storage adapter for private image intake.
   Interface: usage(), lookup(hashes), reserve(item), put(item,blob,onProgress,signal), complete(item), discard(item).
   Only a private Supabase bucket is implemented. Google Drive is NOT connected; an adapter for it
   needs a trusted server-side credential and must keep the same reserve/complete guarantees. */
(function(scope){'use strict';
const bucket='rose-private-originals';
class StorageError extends Error{constructor(message,status,retry){super(message);this.status=status;this.retry=retry}}
function supabaseAdapter(cfg,getToken){
 const headers=async force=>({apikey:cfg.key,Authorization:'Bearer '+await getToken(force)});
 const transient=s=>s===0||s===408||s===429||s>=500;
 async function rpc(name,body,signal){
  for(let force=false;;force=true){
   let r;const h=await headers(force);
   try{r=await fetch(cfg.url+'/rest/v1/rpc/rose_private_image_'+name,{method:'POST',cache:'no-store',signal,headers:{...h,'Content-Type':'application/json'},body:JSON.stringify(body)})}
   catch(e){if(signal?.aborted)throw e;throw new StorageError('Connection interrupted',0,true)}
   if(r.status===401&&!force)continue;
   const d=await r.json().catch(()=>null);
   if(!r.ok)throw new StorageError(d?.message||'Request failed ('+r.status+')',r.status,transient(r.status));
   return d;
  }
 }
 const objectUrl=item=>cfg.url+'/storage/v1/object/'+bucket+'/'+item.path;
 // XMLHttpRequest because fetch cannot report upload progress. The Blob is sent as is.
 function send(item,blob,h,onProgress,signal){return new Promise((resolve,reject)=>{
  const x=new XMLHttpRequest(),stop=()=>x.abort();x.open('POST',objectUrl(item));
  for(const [k,v] of Object.entries({...h,'Content-Type':item.type,'x-upsert':'false','Cache-Control':'private, no-store'}))x.setRequestHeader(k,v);
  x.upload.onprogress=e=>{if(e.lengthComputable)onProgress?.(e.loaded/e.total)};
  x.onload=()=>{let d=null;try{d=JSON.parse(x.responseText)}catch{}resolve({status:x.status,d})};
  x.onerror=()=>reject(new StorageError('Connection interrupted',0,true));
  x.onabort=()=>reject(new DOMException('Stopped','AbortError'));
  x.onloadend=()=>signal?.removeEventListener('abort',stop);
  if(signal?.aborted)return reject(new DOMException('Stopped','AbortError'));
  signal?.addEventListener('abort',stop);x.send(blob);
 })}
 return {
  name:'Private website storage',
  usage:signal=>rpc('usage',{},signal),
  lookup:(hashes,signal)=>rpc('lookup',{p_hashes:hashes},signal),
  reserve:(item,signal)=>rpc('reserve',{p_sha256:item.sha256,p_bytes:item.size,p_type:item.type,p_name:item.name,p_batch:item.batch,p_source:item.source,p_note:item.note},signal),
  complete:(item,signal)=>rpc('complete',{p_sha256:item.sha256},signal),
  async put(item,blob,onProgress,signal){
   let r=await send(item,blob,await headers(false),onProgress,signal);
   if(r.status===401||String(r.d?.statusCode)==='401')r=await send(item,blob,await headers(true),onProgress,signal);
   if(r.status>=200&&r.status<300)return 'stored';
   if(r.status===409||String(r.d?.statusCode)==='409')return 'exists'; // Supabase reports duplicates as 400 + statusCode 409.
   throw new StorageError(r.status===413||String(r.d?.statusCode)==='413'?'File exceeds the storage limit':'Upload failed ('+r.status+')',r.status,transient(r.status));
  },
  async discard(item,signal){
   const r=await fetch(objectUrl(item),{method:'DELETE',signal,headers:await headers(false)}).catch(()=>null);
   if(!r?.ok)throw new StorageError('Could not clear an incomplete upload',r?.status||0,true);
  }
 };
}
const api={supabaseAdapter,StorageError,bucket};
scope.RoseImageStorage=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
