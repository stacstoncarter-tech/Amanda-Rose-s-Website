'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{spawn}=require('node:child_process');
const {inspect,encode,normalize,decode,shrink}=require('../workers/image-generation/png.cjs'),{testAdapter,comfyAdapter,cloudflareAdapter,chooseAdapter}=require('../workers/image-generation/adapters.cjs'),{client,runOnce}=require('../workers/image-generation/worker.cjs');
const {fakeComfy,fakeCloudflare,jpg,withChunk,listen,body}=require('./image-worker-support.cjs'),file=path.join(__dirname,'fixtures/comfyui-workflow.json'),program=path.join(__dirname,'../workers/image-generation/worker.cjs');
const good=encode(256,256,(x,y)=>[x&255,y&255,9]),size={width:256,height:256},code=c=>e=>e.code===c;

test('a complete PNG passes and private text is removed without changing the picture',()=>{
 const plain=inspect(good,size),noisy=inspect(withChunk(good,'tEXt','prompt\0secret words'),size);
 assert.deepEqual(noisy.removed,['tEXt']);assert.equal(noisy.sha256,plain.sha256);assert(!noisy.bytes.includes('secret words'));assert(plain.bytes.equals(good));
});
test('damaged, disguised, flat, oversized and mislabelled files are refused',()=>{
 const flipped=Buffer.from(good);flipped[good.length>>1]^=1;
 for(const [bad,why] of [[Buffer.alloc(0)],[Buffer.from('<html></html>'.repeat(9))],[good.subarray(0,-1)],[good.subarray(0,good.length>>1)],[flipped],[Buffer.concat([good,Buffer.from('extra')])],[encode(256,256,()=>[0,0,0])],
  [withChunk(good,'caBX','credentials'),'content_credentials'],[withChunk(good,'acTL','12345678')],[Buffer.alloc(10485761),'oversized']])assert.throws(()=>inspect(bad,size),code(why||'invalid_image'));
 assert.throws(()=>inspect(good,{width:512,height:256}),code('wrong_dimensions'));
});
test('a JPEG is decoded in full, checked and stored as a PNG; damaged ones and content credentials are refused',()=>{
 const want={width:256,height:320},x=normalize(jpg,want),d=decode(jpg);assert.equal(x.source_type,'image/jpeg');assert.notEqual(x.source_sha256,x.sha256);assert.equal(inspect(x.bytes,want).sha256,x.sha256);
 const at=(200*256+100)*3;[100,159,120].forEach((v,i)=>assert(Math.abs(d.rgb[at+i]-v)<8));
 const part=(m,t)=>{const p=Buffer.from(t,'latin1'),n=Buffer.alloc(2);n.writeUInt16BE(p.length+2);return Buffer.concat([jpg.subarray(0,2),Buffer.from([0xFF,m]),n,p,jpg.subarray(2)])},turn=n=>part(0xE1,'Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0'+String.fromCharCode(n)+'\0\0\0\0\0\0');
 assert(!normalize(part(0xFE,'private words'),want).bytes.includes('private words'));assert.equal(normalize(turn(1),want).sha256,x.sha256);
 for(const [bad,why] of [[jpg.subarray(0,-2)],[jpg.subarray(0,jpg.length>>1)],[Buffer.concat([jpg,Buffer.from('more')])],[turn(6)],[part(0xEB,'JP\0\x01credentials'),'content_credentials']])assert.throws(()=>normalize(bad,want),code(why||'invalid_image'));
 assert.throws(()=>normalize(jpg,size),code('wrong_dimensions'));
});
test('references are reduced below 512 pixels, keep their proportions and lose hidden text',()=>{
 const big=encode(1200,600,(x)=>x<600?[250,10,10]:[10,10,250]),s=shrink(withChunk(big,'tEXt','note\0private words'),511),d=decode(s);assert.deepEqual([d.width,d.height],[511,256]);assert(!s.includes('private'));
 assert.deepEqual([...d.rgb.subarray(30,33)],[250,10,10]);assert.deepEqual([...d.rgb.subarray(1500,1503)],[10,10,250]);assert.equal(decode(shrink(good,511)).width,256);
});
test('ComfyUI is accepted only on this computer and only with a matching workflow file',t=>{
 for(const url of ['http://192.168.1.5:8188','https://example.com','http://127.0.0.1.example.com','http://user:x@127.0.0.1:8188','http://127.0.0.1:8188/x','http://0.0.0.0:8188'])assert.throws(()=>comfyAdapter({url,file}),/this computer/);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rose-'));t.after(()=>fs.rmSync(dir,{recursive:true}));const base=JSON.parse(fs.readFileSync(file)),write=x=>{const f=path.join(dir,'w.json');fs.writeFileSync(f,JSON.stringify(x));return f};
 assert.throws(()=>comfyAdapter({file:write({...base,model:'another.safetensors'})}),/stated model/);assert.throws(()=>comfyAdapter({file:write({...base,nodes:{...base.nodes,seed:['99','seed']}})}),/listed input/);
});
test('the ComfyUI adapter fills in only the approved inputs and cleans up',async t=>{
 const c=await fakeComfy();t.after(()=>c.server.close());const a=comfyAdapter({url:c.url,file,wait:5}),run=(o={},signal=new AbortController().signal,references=[good])=>a.generate({prompt:'a teal mug on a table',width:256,height:256,seed:7,subject:'no_person',...o},{signal,references});
 assert.equal(inspect(await run(),size).width,256);const g=c.state.graphs[0];assert.equal(g[6].inputs.text,'a teal mug on a table');assert.equal(g[3].inputs.seed,7);assert.equal(g[3].inputs.steps,20);assert.equal(c.state.uploads.length,1);assert(c.state.uploads[0].includes(good));assert.equal(g[10].inputs.image,'rose-reference-0.img');assert(c.state.tidied.includes('/history'));
 for(const wrong of [[],[good,good]])await assert.rejects(run({},undefined,wrong),code('unsupported_request'));
 for(const [mode,why] of [['error','engine_error'],['off','engine_error'],['two','engine_error'],['huge','oversized']]){c.state.mode=mode;await assert.rejects(run(),e=>e.code===why&&!e.message.includes('mug'),mode)}
 c.state.mode='hang';c.state.tidied=[];const stop=new AbortController();setTimeout(()=>stop.abort(Object.assign(Error('x'),{code:'engine_timeout'})),40);await assert.rejects(run({},stop.signal),code('engine_timeout'));assert(c.state.tidied.includes('/interrupt'));
 const gone=comfyAdapter({url:'http://127.0.0.1:1',file});await assert.rejects(gone.generate({prompt:'x',subject:'no_person'},{signal:new AbortController().signal,references:[good]}),code('engine_unavailable'));
});
test('Cloudflare: settings, address and request shape',async t=>{
 const c=await fakeCloudflare();t.after(()=>c.server.close());
 for(const [env,like] of [[{},/ACCOUNT_ID/],[{CLOUDFLARE_ACCOUNT_ID:'../../x'},/ACCOUNT_ID/],[{CLOUDFLARE_ACCOUNT_ID:c.account},/API_TOKEN/],[{CLOUDFLARE_ACCOUNT_ID:c.account,CLOUDFLARE_API_TOKEN:'SECRET bad token'},/^Error: Set CLOUDFLARE_API_TOKEN$/]])assert.throws(()=>chooseAdapter({ROSE_IMAGE_ENGINE:'cloudflare',...env}),like);
 assert.throws(()=>chooseAdapter({}),/Set ROSE_IMAGE_ENGINE/);for(const base of ['https://gateway.ai.cloudflare.com','http://example.com'])assert.throws(()=>cloudflareAdapter({account:c.account,token:c.token,base}),/official address/);
 const a=cloudflareAdapter({account:c.account,token:c.token,base:c.url}),order=[],reserve=async()=>{order.push('reserved',c.state.calls.length)},big=encode(900,600,(x,y)=>[x&255,y&255,3]);
 const out=await a.generate({prompt:'a teal mug',width:256,height:320,seed:7},{signal:new AbortController().signal,references:[big,good],reserve});assert.equal(normalize(out,{width:256,height:320}).source_type,'image/png');
 const [call]=c.state.calls;assert.deepEqual(order,['reserved',0]);assert.equal(call.path,`/client/v4/accounts/${c.account}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`);assert.deepEqual(call.fields,{prompt:'a teal mug',width:'256',height:'320',seed:'7'});assert.equal(call.auth,'Bearer '+c.token);
 assert.deepEqual(call.images.map(x=>x[0]),['input_image_0','input_image_1']);for(const [,b] of call.images){const d=decode(b);assert(d.width<512&&d.height<512)}
});
test('Cloudflare: every kind of answer becomes one fixed code, one call and no private text',async t=>{
 const c=await fakeCloudflare();t.after(()=>{c.server.close();c.server.closeAllConnections()});let reserved=0;const run=(o={},signal=new AbortController().signal)=>cloudflareAdapter({account:c.account,token:c.token,base:c.url,...o}).generate({prompt:'PRIVATE',width:256,height:320,seed:1},{signal,references:[good],reserve:async()=>{reserved++}});
 for(const mode of ['ok','jpeg','raw']){c.state.mode=mode;assert(normalize(await run(),{width:256,height:320}).size>0)}
 for(const [mode,why] of [[[429,3036],'free_allowance_used'],[[429,0],'free_allowance_used'],[[429,3040],'engine_busy'],[[400,6003],'provider_configuration'],[[400,6111],'provider_configuration'],[[401,10000],'provider_configuration'],[[403,0],'provider_configuration'],[[403,5035],'paid_plan_required'],[[402,0],'paid_plan_required'],
  [[408,3007],'engine_timeout'],[[400,5004],'unsupported_request'],[[404,3042],'unsupported_request'],[[500,0],'engine_error'],[[503,0],'engine_error'],[[200,3036],'free_allowance_used'],['text','invalid_image'],['empty','invalid_image'],['drop','engine_unavailable']]){
  c.state.mode=mode;const before=c.state.calls.length;await assert.rejects(run(),e=>e.code===why&&!/PRIVATE|placeholder/.test(String(e.stack)),String(mode));assert.equal(c.state.calls.length,before+1)}
 c.state.mode='junk';assert.throws(()=>normalize(Buffer.alloc(300,7),size),code('invalid_image'));
 c.state.mode='hang';await assert.rejects(run({timeout:30}),code('engine_timeout'));const s=new AbortController();setTimeout(()=>s.abort(Object.assign(Error('x'),{code:'worker_stopped'})),30);await assert.rejects(run({},s.signal),code('worker_stopped'));
 const calls=c.state.calls.length;assert.equal(calls,reserved);await assert.rejects(cloudflareAdapter({account:c.account,token:c.token,base:c.url}).generate({prompt:'x'},{signal:new AbortController().signal,references:[good],reserve:async()=>{throw Error('no budget')}}));
 await assert.rejects(cloudflareAdapter({account:c.account,token:c.token,base:c.url}).generate({prompt:'x'},{signal:new AbortController().signal,references:[Buffer.from('not a picture')],reserve:async()=>{throw Error('reached')}}),code('reference_unusable'));assert.equal(c.state.calls.length,calls);
});
test('the worker sends its credential only to an https address',()=>{
 for(const url of ['http://example.com','ftp://example.com','https://a:b@example.com'])assert.throws(()=>client({url}),/https/);
});
const job=()=>({job_id:'j1',token:'t',attempt:1,engine:testAdapter(),prompt:'p',...size,seed:1,subject:'no_person',product_fingerprint:'f',result_path:'x/y.png',references:[]});
const fake=(o={})=>{const calls=[];return {calls,api:{claim:async()=>job(),rpc:async(n,b)=>{calls.push([n,b]);return o[n]?o[n](b):n==='rose_image_heartbeat'?'running':n==='rose_image_fail'?'queued':{status:'succeeded'}},upload:async()=>calls.push(['upload']),...o.api}}};
test('a lost claim stops the engine and uploads nothing, even if the engine ignores the signal',async()=>{
 let beats=0;const f=fake({rose_image_heartbeat:()=>{if(!beats++)return 'running';throw Object.assign(Error(),{lost:true})}}),a={...testAdapter(),generate:()=>new Promise(()=>{})};
 assert.equal(await runOnce({api:f.api,adapter:a,beat:5}),'lost');assert(!f.calls.some(c=>c[0]==='upload'||c[0]==='rose_image_fail'));
});
test('time limits, stopping, changed products and mismatched engines are reported by code',async()=>{
 const slow={...testAdapter(),generate:()=>new Promise(()=>{})},last=f=>f.calls.find(c=>c[0]==='rose_image_fail')[1].p_code;
 let f=fake();await runOnce({api:f.api,adapter:slow,limit:10});assert.equal(last(f),'engine_timeout');
 f=fake();const s=new AbortController();setTimeout(()=>s.abort(),10);await runOnce({api:f.api,adapter:slow,signal:s.signal});assert.equal(last(f),'worker_stopped');
 f=fake();await runOnce({api:f.api,adapter:{...testAdapter(),model:'other'}});assert.equal(last(f),'engine_mismatch');
 let beats=0;f=fake({rose_image_heartbeat:()=>beats++?'stale':'running'});assert.equal(await runOnce({api:f.api,adapter:slow,beat:5}),'lost');
 for(const v of ['deferred','stale']){let drew=false;f=fake({rose_image_heartbeat:()=>v});assert.equal(await runOnce({api:f.api,adapter:{...testAdapter(),generate:async()=>{drew=true}}}),v);assert(!drew)}
});
test('the program opens no port, signs in again when needed and logs nothing private',async t=>{
 const seen=[];let signs=0,claims=0;const server=http.createServer(async(q,r)=>{const b=await body(q);seen.push(q.url);r.setHeader('content-type','application/json');
  if(q.url.startsWith('/auth/v1/logout')){r.statusCode=204;return r.end()}if(q.url.startsWith('/auth')){signs++;return r.end(JSON.stringify({access_token:'TOKEN-SECRET-'+signs}))}
  if(q.url.endsWith('claim')){if(!claims++){r.statusCode=401;return r.end('{}')}return r.end(JSON.stringify({...job(),prompt:'PRIVATE PROMPT',token:'LEASE-SECRET',result_path:'PRIVATE-PATH/x.png'}))}
  if(q.url.startsWith('/storage')){r.statusCode=400;return r.end('{"statusCode":"409","error":"Duplicate","message":"PRIVATE-PATH"}')}
  if(q.url.endsWith('complete')){assert.equal(JSON.parse(b).p_result.seed,1);return r.end('{"status":"succeeded"}')}r.end('"running"')});
 const url=await listen(server);t.after(()=>server.close());
 const run=(env,pre=[])=>new Promise(done=>{const p=spawn(process.execPath,[...pre,program,'--once'],{env:{PATH:process.env.PATH,...env}});let out='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>out+=x);p.on('close',status=>done({status,out}))});
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rose-'));t.after(()=>fs.rmSync(dir,{recursive:true}));const trap=path.join(dir,'trap.cjs');fs.writeFileSync(trap,"require('net').Server.prototype.listen=()=>{console.log('LISTENED')}");
 const env={ROSE_API_URL:url,ROSE_API_KEY:'KEY-SECRET',ROSE_WORKER_EMAIL:'worker@example.test',ROSE_WORKER_PASSWORD:'PASS-SECRET',ROSE_IMAGE_ENGINE:'test'},{status,out}=await run(env,['-r',trap]);
 assert.equal(status,0,out);assert.match(out,/"event":"succeeded"/);assert.equal(signs,2);assert.equal(seen.at(-1),'/auth/v1/logout?scope=local');assert.doesNotMatch(out,/SECRET|PRIVATE|example|LISTENED/);
 const failed=await run({...env,ROSE_API_URL:'http://127.0.0.1:1'});assert.equal(failed.status,1);assert.doesNotMatch(failed.out,/SECRET|example/);
 const none=await run({});assert.equal(none.status,1);assert.match(none.out,/Missing settings/);
});
test('no call is made without an allowed reservation, and changed reference files are refused',async()=>{
 for(const [answer,state] of [['deferred','deferred'],['stale','stale'],['already_spent','queued']]){let called=false;const f=fake({rose_image_spend:()=>answer}),a={...testAdapter(),generate:async(_,{reserve})=>{await reserve();called=true}};assert.equal(await runOnce({api:f.api,adapter:a}),state);assert(!called)}
 // The checksums stated before the call are those of the exact bytes the engine was given, in the same order.
 {const sum=(k,b)=>require('node:crypto').createHash(k).update(b).digest('hex'),parts={a:good,b:Buffer.concat([good,Buffer.from([1])])};let given;const x=fake({rose_image_spend:()=>'allowed',api:{claim:async()=>({...job(),references:Object.entries(parts).map(([p,b])=>({path:p,md5:sum('md5',b),size:b.length}))}),download:async p=>parts[p]}});
 await runOnce({api:x.api,adapter:{...testAdapter(),generate:async(_,{references,reserve})=>{given=references.map(b=>sum('sha256',b));await reserve();throw Error('enough')}}});assert.equal(given.length,2);assert.deepEqual(x.calls.find(c=>c[0]==='rose_image_spend')[1].p_sha256,given)}
 const f=fake({api:{claim:async()=>({...job(),references:[{path:'x',md5:'0'.repeat(32),size:good.length}]}),download:async()=>good}});await runOnce({api:f.api,adapter:testAdapter()});assert.equal(f.calls.find(c=>c[0]==='rose_image_fail')[1].p_code,'reference_unusable');
});
