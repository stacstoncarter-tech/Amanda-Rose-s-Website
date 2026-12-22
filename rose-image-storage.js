/* Storage adapter for private image intake.
   Interface: usage(), lookup(hashes), reserve(item), put(item,blob,onProgress,signal), complete(item),
   release(item), leftovers(), discard(path).
   Only a private Supabase bucket is implemented. Google Drive is NOT connected; an adapter for it
   needs a trusted server-side credential and must keep the same reserve/complete guarantees. */
(function(scope){'use strict';
const bucket='rose-private-originals';
class StorageError extends Error{constructor(message,status,retry){super(message);this.status=status;this.retry=retry}}
const transient=s=>s===0||s===408||s===429||s>=500;
// Storage usually answers HTTP 400 and puts the real status in the body.
const statusOf=(http,d)=>http>=400&&/^[45]\d\d$/.test(d?.statusCode)?Number(d.statusCode):http;
const policy=d=>/row-level security/i.test(d?.message||'');
const expired=(status,d)=>status===401||(status===403&&!policy(d)&&/jwt|token|exp\b|signature|unauthorized/i.test([d?.message,d?.error,d?.code].join(' ')));
function supabaseAdapter(cfg,getToken,{stallMs=60000,rpcMs=30000}={}){
 const headers=async force=>({apikey:cfg.key,Authorization:'Bearer '+await getToken(force)});
 async function call(path,options,signal){
  for(let force=false;;force=true){
   const h=await headers(force),c=new AbortController(),stop=()=>c.abort(),timer=setTimeout(stop,rpcMs);let r,d;
   if(signal?.aborted){clearTimeout(timer);throw new DOMException('Stopped','AbortError')}
   signal?.addEventListener('abort',stop);
   try{r=await fetch(cfg.url+path,{...options,cache:'no-store',signal:c.signal,headers:{...h,...options.headers}});d=await r.json().catch(e=>{if(r.ok)throw e;return null})}
   catch{if(signal?.aborted)throw new DOMException('Stopped','AbortError');throw new StorageError('Connection interrupted',0,true)}
   finally{clearTimeout(timer);signal?.removeEventListener('abort',stop)}
   const status=statusOf(r.status,d);
   if(expired(status,d)&&!force)continue;
   return {status,d};
  }
 }
 async function rpc(name,body,signal){
  const {status,d}=await call('/rest/v1/rpc/rose_private_image_'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},signal);
  if(status>=400)throw new StorageError(d?.message||'Request failed ('+status+')',status,transient(status));
  return d;
 }
 const objectUrl=path=>'/storage/v1/object/'+bucket+'/'+path;
 // XMLHttpRequest because fetch cannot report upload progress. The Blob is sent as is.
 function send(item,blob,h,onProgress,signal){return new Promise((resolve,reject)=>{
  const x=new XMLHttpRequest(),stop=()=>x.abort();let timer,stalled=false;
  // Large files may take long, so only a lack of progress counts as a stall.
  const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>{stalled=true;x.abort()},stallMs)};
  x.open('POST',cfg.url+objectUrl(item.path));
  for(const [k,v] of Object.entries({...h,'Content-Type':item.type,'x-upsert':'false','Cache-Control':'private, no-store'}))x.setRequestHeader(k,v);
  x.upload.onprogress=e=>{alive();if(e.lengthComputable)onProgress?.(e.loaded/e.total)};
  x.onload=()=>{let d=null;try{d=JSON.parse(x.responseText)}catch{}resolve({status:statusOf(x.status,d),d})};
  x.onerror=()=>reject(new StorageError('Connection interrupted',0,true));
  x.onabort=()=>reject(stalled?new StorageError('Upload stalled',0,true):new DOMException('Stopped','AbortError'));
  x.onloadend=()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop)};
  if(signal?.aborted)return reject(new DOMException('Stopped','AbortError'));
  signal?.addEventListener('abort',stop);alive();x.send(blob);
 })}
 return {
  name:'Private website storage',
  usage:signal=>rpc('usage',{},signal),
  lookup:(hashes,signal)=>rpc('lookup',{p_hashes:hashes},signal),
  reserve:(item,signal)=>rpc('reserve',{p_sha256:item.sha256,p_bytes:item.size,p_type:item.type,p_name:item.name,p_batch:item.batch,p_source:item.source,p_note:item.note},signal),
  complete:(item,signal)=>rpc('complete',{p_sha256:item.sha256},signal),
  leftovers:signal=>rpc('leftovers',{},signal),
  release:(item,signal)=>rpc('release',{p_sha256:item.sha256},signal),
  async put(item,blob,onProgress,signal){
   let r=await send(item,blob,await headers(false),onProgress,signal);
   if(expired(r.status,r.d))r=await send(item,blob,await headers(true),onProgress,signal);
   if(r.status<300)return 'stored';
   if(r.status===409)return 'exists';
   if(r.status===413)throw new StorageError('File exceeds the storage limit',413,false);
   // A policy refusal usually means another device just finished this file; a new reservation tells which.
   throw new StorageError(policy(r.d)?'Storage refused this file':'Upload failed ('+r.status+')',r.status,policy(r.d)||transient(r.status));
  },
  // True if this call deleted the file, false if Storage found nothing it may delete there.
  async discard(path,signal){
   const {status}=await call(objectUrl(path),{method:'DELETE'},signal);
   if(status>=400&&status!==404)throw new StorageError('Could not delete a stored file ('+status+')',status,transient(status));
   return status!==404;
  }
 };
}
const api={supabaseAdapter,StorageError,bucket};
scope.RoseImageStorage=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
