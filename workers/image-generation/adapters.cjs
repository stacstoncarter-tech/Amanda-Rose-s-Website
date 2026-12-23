'use strict';
// Every engine has the same shape: {id, model, licence, workflow_sha256, generate(job,{signal,reference})}
// and returns PNG bytes. Errors carry a code only, because messages from an engine can repeat the prompt.
const crypto=require('crypto'),fs=require('fs'),{encode,MAX}=require('./png.cjs');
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
 for(const k of ['prompt','seed','width','height'])input(nodes[k]);if(nodes.reference)input(nodes.reference);
 if(!Object.values(workflow).some(n=>Object.values(n.inputs||{}).includes(model)))throw Error('The workflow does not load the stated model file');
 return {id,model,licence,workflow_sha256:hash(source),async generate(job,{signal,reference}){
  if(job.subject==='authorized_likeness'&&!(nodes.reference&&reference))throw new EngineError('unsupported_request');
  const call=async(path,options={},limit=5e6)=>{let r;try{r=await fetch(new URL(path,base),{...options,signal,redirect:'error'})}catch(e){if(signal.aborted)throw signal.reason;throw new EngineError('engine_unavailable')}
   if(!r.ok){await r.body?.cancel();throw new EngineError('engine_error')}
   try{return await read(r,limit)}catch(e){if(signal.aborted)throw signal.reason;throw e instanceof EngineError?e:new EngineError('engine_error')}};
  const json=async(path,body)=>{const b=await call(path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});try{return b.length?JSON.parse(b):{}}catch{throw new EngineError('engine_error')}};
  const graph=structuredClone(workflow),set=(k,v)=>{graph[nodes[k][0]].inputs[nodes[k][1]]=v};
  set('prompt',job.prompt);set('seed',job.seed);set('width',job.width);set('height',job.height);
  if(job.subject==='authorized_likeness'){const f=new FormData();f.set('image',new Blob([reference]),'rose-reference.img');f.set('overwrite','true');
   const up=await call('/upload/image',{method:'POST',body:f});let name;try{name=JSON.parse(up).name}catch{}if(!name)throw new EngineError('engine_error');set('reference',name)}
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

// DISABLED. There is no provider here and no network code, so it cannot spend money even if switched on.
// Adding one needs the owner's written spending approval, a new reviewed adapter and an enabled engine row.
function cloudAdapter(){return {id:'cloud',model:'none',licence:'none',workflow_sha256:hash('none'),async generate(){throw new EngineError('engine_disabled')}}}

function chooseAdapter(env){
 switch(env.ROSE_IMAGE_ENGINE){
  case 'test':return testAdapter();
  case 'comfyui':if(!env.COMFYUI_WORKFLOW)throw Error('Set COMFYUI_WORKFLOW to the approved workflow file');return comfyAdapter({url:env.COMFYUI_URL||undefined,file:env.COMFYUI_WORKFLOW});
  case 'cloud':throw Error('The cloud engine is disabled: no provider or spending is approved');
  default:throw Error('Set ROSE_IMAGE_ENGINE to test or comfyui');
 }}
module.exports={testAdapter,comfyAdapter,cloudAdapter,chooseAdapter,EngineError};
