#!/usr/bin/env node
'use strict';
// Private image worker. It only makes outbound requests and opens no port. See README.md.
// Log lines hold an event, a job number and a fixed code. Never add prompts, products, paths or error text.
const {chooseAdapter,EngineError}=require('./adapters.cjs'),{normalize,ImageError,MAX}=require('./png.cjs'),crypto=require('crypto');
const pause=(ms,signal)=>new Promise(done=>{if(signal?.aborted)return done();const end=()=>{clearTimeout(t);signal?.removeEventListener('abort',end);done()},t=setTimeout(end,ms);signal?.addEventListener('abort',end)});
class ApiError extends Error{constructor(status,lost){super('api '+status);this.status=status;this.lost=lost}}

function client({url,key,email,password,timeout=30000,retryWait=1000}){
 const base=new URL(url),local=['127.0.0.1','localhost','[::1]'].includes(base.hostname);
 if(!(base.protocol==='https:'||base.protocol==='http:'&&local)||base.username||base.password)throw Error('ROSE_API_URL must be an https address');
 let token;
 const send=async(path,options)=>{try{return await fetch(new URL(path,base),{...options,redirect:'error',signal:AbortSignal.timeout(timeout)})}catch{throw new ApiError(0)}};
 async function signIn(){const r=await send('/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key,'content-type':'application/json'},body:JSON.stringify({email,password})});
  if(!r.ok){await r.body?.cancel();throw new ApiError(r.status)}token=(await r.json().catch(()=>({}))).access_token;if(typeof token!=='string')throw new ApiError(0)}
 async function call(path,options={},again=true){
  if(!token)await signIn();const r=await send(path,{...options,headers:{apikey:key,authorization:'Bearer '+token,...options.headers}});
  if(r.status===401&&again){await r.body?.cancel();token=null;return call(path,options,false)}return r}
 // Repeats only when the answer never arrived or the server was unavailable. Every repeated call is safe to repeat.
 async function steady(work){for(let n=0;;n++)try{return await work()}catch(e){if(!(e instanceof ApiError)||e.lost||e.status&&e.status<500||n===2)throw e;await pause(retryWait*(n+1))}}
 const post=async(name,body)=>{const r=await call('/rest/v1/rpc/'+name,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const v=await r.json().catch(()=>undefined);if(!r.ok)throw new ApiError(r.status,v?.code==='55000');if(v===undefined)throw new ApiError(0);return v};
 const object=p=>'/storage/v1/object/'+p.split('/').map(encodeURIComponent).join('/');
 return {
  // Ends the sign-in, so that finished runs do not pile up as open sessions.
  close:async()=>{if(token)try{await (await send('/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:key,authorization:'Bearer '+token}})).body?.cancel()}catch{}token=undefined},
  claim:body=>post('rose_image_claim',body),rpc:(name,body)=>steady(()=>post(name,body)),
  upload:(path,bytes)=>steady(async()=>{const r=await call(object('rose-executive-assets/'+path),{method:'POST',headers:{'content-type':'image/png','x-upsert':'false'},body:bytes});
   const v=await r.json().catch(()=>null);
   // An earlier try may have stored the file before its answer was lost. The database compares checksums next.
   if(!r.ok&&!(r.status===409||String(v?.statusCode)==='409'))throw new ApiError(r.status)}),
  download:path=>steady(async()=>{const r=await call(object('authenticated/rose-executive-assets/'+path));if(!r.ok){await r.body?.cancel();throw new ApiError(r.status)}
   const parts=[];let size=0;try{for await(const p of r.body){size+=p.length;if(size>MAX)throw new EngineError('reference_unavailable');parts.push(p)}}catch(e){throw e instanceof EngineError?e:new ApiError(0)}return Buffer.concat(parts)})
 };
}

async function runOnce({api,adapter,lease=120,beat=lease*1000/3,limit=20*60000,log=()=>{},signal}){
 if(signal?.aborted)return 'stopped';
 const job=await api.claim({p_engines:[adapter.id],p_lease_seconds:lease});if(!job)return 'idle';
 const held={p_job:job.job_id,p_token:job.token},note=(event,code)=>log({event,job:job.job_id,attempt:job.attempt,code});note('claimed');
 const stop=new AbortController(),end=code=>stop.abort(new EngineError(code)),stopped=()=>end('worker_stopped');
 signal?.addEventListener('abort',stopped);if(signal?.aborted)stopped();
 const timer=setTimeout(()=>end('engine_timeout'),limit);
 // Keeps the claim alive; stops at once if the claim or the product has gone.
 let beating=true;const beats=(async()=>{while(beating&&!stop.signal.aborted){await pause(beat,stop.signal);if(!beating||stop.signal.aborted)return;
  try{if(await api.rpc('rose_image_heartbeat',{...held,p_lease_seconds:lease})!=='running')end('gone')}catch(e){if(e.lost||e.status===403)end('gone')}}})();
 // An engine that ignores the stop signal must not hold the worker.
 const ended=new Promise((_,no)=>stop.signal.addEventListener('abort',()=>no(stop.signal.reason)));ended.catch(()=>{});
 let code,released;
 try{
  if(['id','model','licence','workflow_sha256'].some(k=>job.engine[k]!==adapter[k]))throw new EngineError('engine_mismatch');
  stop.signal.throwIfAborted();
  const references=[],sums=[];for(const r of job.references||[]){let b;try{b=await api.download(r.path)}catch{throw new EngineError('reference_unavailable')}
   if(b.length!==Number(r.size)||crypto.createHash('md5').update(b).digest('hex')!==r.md5)throw new EngineError('reference_unusable');references.push(b);sums.push(crypto.createHash('sha256').update(b).digest('hex'))}
  stop.signal.throwIfAborted();
  // The database checks what is about to be sent, by checksum, and counts the cost of the call before it is made. Any
  // answer but 'allowed' means: do not call.
  const reserve=async()=>{let v;try{v=await api.rpc('rose_image_spend',{...held,p_sha256:sums})}catch(e){throw new EngineError(e.lost?'gone':'engine_unavailable')}
   if(v==='already_spent')throw new EngineError('engine_unavailable');if(v!=='allowed'){released=v;throw new EngineError('gone')}note('neurons_reserved')};
  // A last look before drawing: pausing, or a withdrawn permission, stops the request here.
  let go;try{go=await api.rpc('rose_image_heartbeat',{...held,p_lease_seconds:lease})}catch(e){throw new EngineError(e.lost?'gone':'engine_unavailable')}if(go!=='running'){released=go;throw new EngineError('gone')}
  // Engines get what they need to draw and nothing else.
  const {prompt,width,height,seed,subject}=job,made=await Promise.race([adapter.generate({prompt,width,height,seed,subject},{signal:stop.signal,references,reserve,answered:status=>note('engine_answered',status)}),ended]);
  const image=normalize(made,{width,height});note('generated');
  try{await api.upload(job.result_path,image.bytes)}catch(e){throw new EngineError('upload_failed')}
  stop.signal.throwIfAborted();
  const {sha256,md5,size,source_sha256,source_type}=image;let done;
  try{done=await api.rpc('rose_image_complete',{...held,p_result:{engine:adapter.id,model:adapter.model,licence:adapter.licence,workflow_sha256:adapter.workflow_sha256,seed,sha256,md5,size,source_sha256,source_type,width,height,product_fingerprint:job.product_fingerprint}})}
  catch(e){if(e.lost)throw new EngineError('gone');throw new EngineError(e.status>=400&&e.status<500?'result_refused':'upload_failed')}
  note(done.status);return done.status;
 }catch(e){code=e instanceof EngineError||e instanceof ImageError?e.code:'engine_error'}
 finally{beating=false;clearTimeout(timer);signal?.removeEventListener('abort',stopped);end('finished');await beats}
 if(released){note(released);return released}
 if(code==='gone'){note('lease_lost');return 'lost'}
 let state='unreported';try{state=await api.rpc('rose_image_fail',{...held,p_code:code})}catch(e){if(e.lost)state='lost'}
 note(state,code);return state;
}

async function main(env,args){
 const missing=['ROSE_API_URL','ROSE_API_KEY','ROSE_WORKER_EMAIL','ROSE_WORKER_PASSWORD'].filter(k=>!env[k]);if(missing.length)throw Error('Missing settings: '+missing.join(', '));
 const adapter=chooseAdapter(env),api=client({url:env.ROSE_API_URL,key:env.ROSE_API_KEY,email:env.ROSE_WORKER_EMAIL,password:env.ROSE_WORKER_PASSWORD});
 const stop=new AbortController();for(const s of ['SIGINT','SIGTERM'])process.once(s,()=>stop.abort());
 const log=x=>console.log(JSON.stringify({at:new Date().toISOString(),...x}));let wait=15000;log({event:'started',engine:adapter.id});
 do{let state;try{state=await runOnce({api,adapter,log,signal:stop.signal});wait=15000}catch(e){state='offline';wait=Math.min(wait*2,300000);log({event:'offline',code:e.status??'error'})}
  if(args.includes('--once')){if(state==='offline')process.exitCode=1;break}
  if(state==='idle'||state==='offline')await pause(wait,stop.signal)}while(!stop.signal.aborted);
 await api.close();log({event:'stopped'});
}
if(require.main===module)main(process.env,process.argv.slice(2)).catch(e=>{console.error(e instanceof Error&&/^(Missing settings|Set |Only the official|COMFYUI_URL|ROSE_API_URL|The workflow)/.test(e.message)?e.message:'The image worker could not start');process.exitCode=1});
module.exports={client,runOnce};
