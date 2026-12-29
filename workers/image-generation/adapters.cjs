'use strict';
// Every engine has the same shape: {id, model, licence, workflow_sha256, generate(job,{signal,references,reserve})}
// and returns the bytes of one PNG or JPEG. references are image files in the order the prompt names them. An engine
// whose calls can cost anything must await reserve() immediately before each one. Errors carry a code only,
// because messages from an engine can repeat the prompt.
const crypto=require('crypto'),fs=require('fs'),{encode,shrink,MAX}=require('./png.cjs');
class EngineError extends Error{constructor(code){super(code);this.code=code}}
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');

// NOT IMAGE GENERATION. Draws a striped warning pattern so the queue can be exercised. The database never
// registers its output as artwork.
function testAdapter(){return {id:'test',model:'test-pattern-1',licence:'none: test pattern, not generated artwork',workflow_sha256:hash('rose-test-pattern-1'),
 async generate(job){return encode(job.width,job.height,(x,y)=>(x+y+job.seed)%64<32?[255,214,0]:[20,20,20])}}}

// A ComfyUI server on this same computer. The workflow file is fixed by the owner; a request only fills in
// the listed inputs. Anything other than a loopback address is refused.
async function read(response,limit){
 if(Number(response.headers.get('content-length'))>limit)throw new EngineError('oversized');
 const parts=[];let size=0;for await(const p of response.body){size+=p.length;if(size>limit)throw new EngineError('oversized');parts.push(p)}return Buffer.concat(parts);
}
function comfyAdapter({url='http://127.0.0.1:8188',file,wait=1000}){
 const base=new URL(url);
 if(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||base.username||base.password||base.pathname!=='/'||base.search)throw Error('COMFYUI_URL must be a plain http address on this computer');
 const source=fs.readFileSync(file),config=JSON.parse(source),{id,model,licence,nodes,workflow}=config;
 const input=([node,name])=>{const at=workflow[node]?.inputs;if(!at||!(name in at))throw Error('The workflow file does not contain every listed input');return at};
 if(!/^[a-z][a-z0-9-]{1,40}$/.test(id||'')||!model||!licence||!nodes?.output||!workflow?.[nodes.output])throw Error('The workflow file needs id, model, licence, nodes and workflow');
 for(const k of ['prompt','seed','width','height'])input(nodes[k]);const slots=nodes.references||[];slots.forEach(input);
 if(!Object.values(workflow).some(n=>Object.values(n.inputs||{}).includes(model)))throw Error('The workflow does not load the stated model file');
 return {id,model,licence,workflow_sha256:hash(source),async generate(job,{signal,references}){
  // A workflow is written for a fixed number of reference images; leaving one empty would change the result.
  if(references.length!==slots.length)throw new EngineError('unsupported_request');
  const call=async(path,options={},limit=5e6)=>{let r;try{r=await fetch(new URL(path,base),{...options,signal,redirect:'error'})}catch(e){if(signal.aborted)throw signal.reason;throw new EngineError('engine_unavailable')}
   if(!r.ok){await r.body?.cancel();throw new EngineError('engine_error')}
   try{return await read(r,limit)}catch(e){if(signal.aborted)throw signal.reason;throw e instanceof EngineError?e:new EngineError('engine_error')}};
  const json=async(path,body)=>{const b=await call(path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});try{return b.length?JSON.parse(b):{}}catch{throw new EngineError('engine_error')}};
  const graph=structuredClone(workflow),set=(k,v)=>{graph[nodes[k][0]].inputs[nodes[k][1]]=v};
  set('prompt',job.prompt);set('seed',job.seed);set('width',job.width);set('height',job.height);
  for(const [n,[node,name]] of slots.entries()){const f=new FormData();f.set('image',new Blob([references[n]]),'rose-reference-'+n+'.img');f.set('overwrite','true');
   const up=await call('/upload/image',{method:'POST',body:f});let stored;try{stored=JSON.parse(up).name}catch{}if(!stored)throw new EngineError('engine_error');graph[node].inputs[name]=stored}
  const prompt=(await json('/prompt',{prompt:graph,client_id:crypto.randomUUID()})).prompt_id;if(typeof prompt!=='string'||!/^[\w-]{1,80}$/.test(prompt))throw new EngineError('engine_error');
  const tidy=async(path,body)=>{try{await (await fetch(new URL(path,base),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(3000),redirect:'error'})).body?.cancel()}catch{}};
  try{for(;;){
   signal.throwIfAborted();const run=(await json('/history/'+prompt))[prompt];
   if(run?.status?.status_str==='error')throw new EngineError('engine_error');
   if(run?.outputs){const images=run.outputs[nodes.output]?.images;if(images?.length!==1)throw new EngineError('engine_error');
    const {filename='',subfolder='',type=''}=images[0];return await call('/view?'+new URLSearchParams({filename,subfolder,type}),{},MAX)}
   await new Promise(done=>{const end=()=>{clearTimeout(t);signal.removeEventListener('abort',end);done()},t=setTimeout(end,wait);signal.addEventListener('abort',end)});
  }}catch(e){await tidy('/queue',{delete:[prompt]});await tidy('/interrupt',{prompt_id:prompt});throw e}
  finally{await tidy('/history',{delete:[prompt]})}
 }}}

// Cloudflare Workers AI over its REST address. One model, one call per attempt, no gateway, no other route.
// The account must be on the Workers FREE plan: this code cannot see the plan, and on a paid plan calls are billed.
const MODEL='@cf/black-forest-labs/flux-2-klein-4b',API='https://api.cloudflare.com';
// What a refusal means. Anything unclear about allowance or access stops all calls rather than trying again.
function refusal(status,codes){
 const has=(...x)=>x.some(c=>codes.includes(c));
 if(has(3036))return 'free_allowance_used';if(has(3040))return 'engine_busy';if(has(5035)||status===402)return 'paid_plan_required';
 if(status===429)return 'free_allowance_used';if(status===401||status===403||has(6003,6111,7003,9106,9109,10000,10001))return 'provider_configuration';
 if(status===408||has(3007,3008))return 'engine_timeout';return status>=400&&status<500?'unsupported_request':'engine_error';
}
function cloudflareAdapter({account,token,base=API,timeout=120000}){
 if(!/^[0-9a-f]{32}$/.test(account||''))throw Error('Set CLOUDFLARE_ACCOUNT_ID to the 32-character account ID');
 if(!/^[\x21-\x7e]{8,300}$/.test(token||''))throw Error('Set CLOUDFLARE_API_TOKEN');
 const root=new URL(base);if(base!==API&&!(root.protocol==='http:'&&root.hostname==='127.0.0.1'))throw Error('Only the official address can be used');
 return {id:'cloudflare-klein-4b',model:MODEL,licence:'Apache-2.0 weights; provider terms bfl.ai',workflow_sha256:hash('cloudflare:'+MODEL+':rest-multipart-1'),
  async generate(job,{signal,references,reserve,answered=()=>{}}){
   if(references.length>4)throw new EngineError('unsupported_request');
   const form=new FormData();for(const k of ['prompt','width','height','seed'])form.set(k,String(job[k]));
   // Each reference must be smaller than 512 by 512. Only a reduced copy without camera details is sent.
   for(const [n,bytes] of references.entries()){let small;try{small=shrink(bytes,511)}catch{throw new EngineError('reference_unusable')}form.set('input_image_'+n,new Blob([small],{type:'image/png'}),'reference-'+n+'.png')}
   signal.throwIfAborted();await reserve();signal.throwIfAborted();
   const late=AbortSignal.timeout(timeout),both=AbortSignal.any([signal,late]),why=(e,code)=>signal.aborted?signal.reason:late.aborted?new EngineError('engine_timeout'):e instanceof EngineError?e:new EngineError(code);
   let r,data;try{r=await fetch(new URL(`/client/v4/accounts/${account}/ai/run/${MODEL}`,root),{method:'POST',headers:{authorization:'Bearer '+token},body:form,signal:both,redirect:'error'})}catch(e){throw why(e,'engine_unavailable')}
   answered(r.status);
   try{data=await read(r,MAX*1.4)}catch(e){throw why(e,'engine_error')}
   // Documented as JSON with a base64 picture. A bare picture is accepted too.
   if(r.ok&&/^image\/(png|jpeg)\b/.test(r.headers.get('content-type')||''))return data;
   let v;try{v=JSON.parse(data)}catch{}
   if(!r.ok||v?.success===false)throw new EngineError(refusal(r.status,Array.isArray(v?.errors)?v.errors.map(e=>Number(e?.code)):[]));
   const text=v?.result?.image;if(typeof text!=='string'||text.length<100||text.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(text))throw new EngineError('invalid_image');
   return Buffer.from(text,'base64');
  }}}

function chooseAdapter(env){
 switch(env.ROSE_IMAGE_ENGINE){
  case 'test':return testAdapter();
  case 'comfyui':if(!env.COMFYUI_WORKFLOW)throw Error('Set COMFYUI_WORKFLOW to the approved workflow file');return comfyAdapter({url:env.COMFYUI_URL||undefined,file:env.COMFYUI_WORKFLOW});
  case 'cloudflare':return cloudflareAdapter({account:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN});
  default:throw Error('Set ROSE_IMAGE_ENGINE to test, comfyui or cloudflare');
 }}
module.exports={testAdapter,comfyAdapter,cloudflareAdapter,refusal,chooseAdapter,EngineError};
