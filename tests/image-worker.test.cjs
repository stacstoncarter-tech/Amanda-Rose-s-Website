'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{spawn}=require('node:child_process');
const {inspect,encode}=require('../workers/image-generation/png.cjs'),{testAdapter,comfyAdapter,cloudAdapter,chooseAdapter}=require('../workers/image-generation/adapters.cjs'),{client,runOnce}=require('../workers/image-generation/worker.cjs');
const {fakeComfy,withChunk,listen,body}=require('./image-worker-support.cjs'),file=path.join(__dirname,'fixtures/comfyui-workflow.json'),program=path.join(__dirname,'../workers/image-generation/worker.cjs');
const good=encode(256,256,(x,y)=>[x&255,y&255,9]),size={width:256,height:256},code=c=>e=>e.code===c;

test('a complete PNG passes and private text is removed without changing the picture',()=>{
 const plain=inspect(good,size),noisy=inspect(withChunk(good,'tEXt','prompt\0secret words'),size);
 assert.deepEqual(noisy.removed,['tEXt']);assert.equal(noisy.sha256,plain.sha256);assert(!noisy.bytes.includes('secret words'));assert(plain.bytes.equals(good));
});
test('damaged, disguised, flat, oversized and mislabelled files are refused',()=>{
 const flipped=Buffer.from(good);flipped[good.length>>1]^=1;
 for(const [bad,why] of [[Buffer.alloc(0)],[Buffer.from('<html></html>'.repeat(9))],[good.subarray(0,-1)],[good.subarray(0,good.length>>1)],[flipped],[Buffer.concat([good,Buffer.from('extra')])],[encode(256,256,()=>[0,0,0])],
  [withChunk(good,'caBX','credentials')],[withChunk(good,'acTL','12345678')],[Buffer.alloc(10485761),'oversized']])assert.throws(()=>inspect(bad,size),code(why||'invalid_image'));
 assert.throws(()=>inspect(good,{width:512,height:256}),code('wrong_dimensions'));
});
test('ComfyUI is accepted only on this computer and only with a matching workflow file',t=>{
 for(const url of ['http://192.168.1.5:8188','https://example.com','http://127.0.0.1.example.com','http://user:x@127.0.0.1:8188','http://127.0.0.1:8188/x','http://0.0.0.0:8188'])assert.throws(()=>comfyAdapter({url,file}),/this computer/);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rose-'));t.after(()=>fs.rmSync(dir,{recursive:true}));const base=JSON.parse(fs.readFileSync(file)),write=x=>{const f=path.join(dir,'w.json');fs.writeFileSync(f,JSON.stringify(x));return f};
 assert.throws(()=>comfyAdapter({file:write({...base,model:'another.safetensors'})}),/stated model/);assert.throws(()=>comfyAdapter({file:write({...base,nodes:{...base.nodes,seed:['99','seed']}})}),/listed input/);
});
test('the ComfyUI adapter fills in only the approved inputs and cleans up',async t=>{
 const c=await fakeComfy();t.after(()=>c.server.close());const a=comfyAdapter({url:c.url,file,wait:5}),run=(o={},signal=new AbortController().signal,reference)=>a.generate({prompt:'a teal mug on a table',width:256,height:256,seed:7,subject:'no_person',...o},{signal,reference});
 assert.equal(inspect(await run(),size).width,256);const g=c.state.graphs[0];assert.equal(g[6].inputs.text,'a teal mug on a table');assert.equal(g[3].inputs.seed,7);assert.equal(g[3].inputs.steps,20);assert.equal(c.state.uploads.length,0);assert(c.state.tidied.includes('/history'));
 await run({subject:'authorized_likeness'},undefined,good);assert(c.state.uploads[0].includes(good));assert.equal(c.state.graphs[1][10].inputs.image,'rose-reference.img');
 await assert.rejects(run({subject:'authorized_likeness'}),code('unsupported_request'));
 for(const [mode,why] of [['error','engine_error'],['off','engine_error'],['two','engine_error'],['huge','oversized']]){c.state.mode=mode;await assert.rejects(run(),e=>e.code===why&&!e.message.includes('mug'),mode)}
 c.state.mode='hang';c.state.tidied=[];const stop=new AbortController();setTimeout(()=>stop.abort(Object.assign(Error('x'),{code:'engine_timeout'})),40);await assert.rejects(run({},stop.signal),code('engine_timeout'));assert(c.state.tidied.includes('/interrupt'));
 const gone=comfyAdapter({url:'http://127.0.0.1:1',file});await assert.rejects(gone.generate({prompt:'x',subject:'no_person'},{signal:new AbortController().signal}),code('engine_unavailable'));
});
test('the cloud engine is disabled and makes no request',async t=>{
 const real=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;throw Error()};t.after(()=>{globalThis.fetch=real});
 assert.throws(()=>chooseAdapter({ROSE_IMAGE_ENGINE:'cloud',OPENAI_API_KEY:'fake'}),/disabled/);assert.throws(()=>chooseAdapter({}),/Set ROSE_IMAGE_ENGINE/);await assert.rejects(cloudAdapter().generate({}),code('engine_disabled'));assert.equal(calls,0);
});
test('the worker sends its credential only to an https address',()=>{
 for(const url of ['http://example.com','ftp://example.com','https://a:b@example.com'])assert.throws(()=>client({url}),/https/);
});
const job=()=>({job_id:'j1',token:'t',attempt:1,engine:testAdapter(),prompt:'p',...size,seed:1,subject:'no_person',product_fingerprint:'f',result_path:'x/y.png',reference_path:null});
const fake=(o={})=>{const calls=[];return {calls,api:{claim:async()=>job(),rpc:async(n,b)=>{calls.push([n,b]);return o[n]?o[n](b):n==='rose_image_heartbeat'?'running':n==='rose_image_fail'?'queued':{status:'succeeded'}},upload:async()=>calls.push(['upload']),...o.api}}};
test('a lost claim stops the engine and uploads nothing, even if the engine ignores the signal',async()=>{
 const f=fake({rose_image_heartbeat:()=>{throw Object.assign(Error(),{lost:true})}}),a={...testAdapter(),generate:()=>new Promise(()=>{})};
 assert.equal(await runOnce({api:f.api,adapter:a,beat:5}),'lost');assert(!f.calls.some(c=>c[0]==='upload'||c[0]==='rose_image_fail'));
});
test('time limits, stopping, changed products and mismatched engines are reported by code',async()=>{
 const slow={...testAdapter(),generate:()=>new Promise(()=>{})},last=f=>f.calls.find(c=>c[0]==='rose_image_fail')[1].p_code;
 let f=fake();await runOnce({api:f.api,adapter:slow,limit:10});assert.equal(last(f),'engine_timeout');
 f=fake();const s=new AbortController();setTimeout(()=>s.abort(),10);await runOnce({api:f.api,adapter:slow,signal:s.signal});assert.equal(last(f),'worker_stopped');
 f=fake();await runOnce({api:f.api,adapter:{...testAdapter(),model:'other'}});assert.equal(last(f),'engine_mismatch');
 f=fake({rose_image_heartbeat:()=>'stale'});assert.equal(await runOnce({api:f.api,adapter:slow,beat:5}),'lost');
});
test('the program opens no port, signs in again when needed and logs nothing private',async t=>{
 const seen=[];let signs=0,claims=0;const server=http.createServer(async(q,r)=>{const b=await body(q);seen.push(q.url);r.setHeader('content-type','application/json');
  if(q.url.startsWith('/auth')){signs++;return r.end(JSON.stringify({access_token:'TOKEN-SECRET-'+signs}))}
  if(q.url.endsWith('claim')){if(!claims++){r.statusCode=401;return r.end('{}')}return r.end(JSON.stringify({...job(),prompt:'PRIVATE PROMPT',token:'LEASE-SECRET',result_path:'PRIVATE-PATH/x.png'}))}
  if(q.url.startsWith('/storage')){r.statusCode=400;return r.end('{"statusCode":"409","error":"Duplicate","message":"PRIVATE-PATH"}')}
  if(q.url.endsWith('complete')){assert.equal(JSON.parse(b).p_result.seed,1);return r.end('{"status":"succeeded"}')}r.end('"running"')});
 const url=await listen(server);t.after(()=>server.close());
 const run=(env,pre=[])=>new Promise(done=>{const p=spawn(process.execPath,[...pre,program,'--once'],{env:{PATH:process.env.PATH,...env}});let out='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>out+=x);p.on('close',status=>done({status,out}))});
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rose-'));t.after(()=>fs.rmSync(dir,{recursive:true}));const trap=path.join(dir,'trap.cjs');fs.writeFileSync(trap,"require('net').Server.prototype.listen=()=>{console.log('LISTENED')}");
 const env={ROSE_API_URL:url,ROSE_API_KEY:'KEY-SECRET',ROSE_WORKER_EMAIL:'worker@example.test',ROSE_WORKER_PASSWORD:'PASS-SECRET',ROSE_IMAGE_ENGINE:'test'},{status,out}=await run(env,['-r',trap]);
 assert.equal(status,0,out);assert.match(out,/"event":"succeeded"/);assert.equal(signs,2);assert.doesNotMatch(out,/SECRET|PRIVATE|example|LISTENED/);
 const failed=await run({...env,ROSE_API_URL:'http://127.0.0.1:1'});assert.equal(failed.status,1);assert.doesNotMatch(failed.out,/SECRET|example/);
 const none=await run({});assert.equal(none.status,1);assert.match(none.out,/Missing settings/);
});
