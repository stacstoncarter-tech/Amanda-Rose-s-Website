'use strict';
// See image-live.sh. Prints and saves evidence without the account ID, the token or the prompt's private parts.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const {encode,inspect}=require('../../workers/image-generation/png.cjs'),{fakeCloudflare,listen}=require('../image-worker-support.cjs');
const DB=process.argv[2],rehearse=process.argv[3]==='--rehearse',ADMIN='00000000-0000-4000-8000-00000000ad01',W='00000000-0000-4000-8000-0000000000e1',CAP=1000,COST=110,E='cloudflare-klein-4b';
const {db,as,lit,put,files,gateway}=require('./image-gateway.cjs')(DB,{'live@example.test':W}),root=path.resolve(__dirname,'../..');
const out=rehearse?fs.mkdtempSync(path.join(os.tmpdir(),'rose-rehearsal-')):path.resolve(process.env.ROSE_LIVE_OUT);assert(path.relative(root,out).startsWith('..'),'ROSE_LIVE_OUT must be outside the repository');fs.mkdirSync(out,{recursive:true});
const account=rehearse?null:fs.readFileSync(process.env.CLOUDFLARE_ACCOUNT_ID_FILE,'utf8').trim();
const admin=async sql=>{const r=await as(ADMIN,sql);assert(r.ok,r.message);return r.value},hash=b=>crypto.createHash('sha256').update(b).digest('hex');
// A made-up mug, drawn from simple shapes: teal body, one white band, handle on the right.
const mug=()=>encode(800,800,(x,y)=>{const body=x>=220&&x<=540&&y>=200+18*Math.sqrt(Math.max(0,1-((x-380)/160)**2))*-1&&y<=600+18*Math.sqrt(Math.max(0,1-((x-380)/160)**2)),ring=((x-545)/105)**2+((y-390)/125)**2,shade=1-Math.abs((x-330)/320)*.45;
 if(((x-380)/160)**2+((y-200)/18)**2<=1&&((x-380)/146)**2+((y-200)/12)**2<=1)return [18,78,82];if(body)return (y>=360&&y<=430?[245,245,240]:[24,140,146]).map(v=>v*shade|0);
 if(x>540&&ring<=1&&ring>=.5)return [20,120,126];return y>610?[226,222,214]:[240,238,232]});
// With DENO=path: the packed Edge Function in Deno, woken once like the database would, instead of the Node program.
async function edge(env,cloud){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rose-edge-')),key=crypto.randomBytes(48).toString('base64url'),port=await new Promise(r=>{const s=require('node:net').createServer().listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})}),pre=path.join(dir,'pre.mjs'),file=path.join(dir,'index.ts');let p;
 let text=require('../../workers/image-generation/build.cjs').build();if(cloud)text=text.replace("'https://api.cloudflare.com'",`'${cloud.url}'`);fs.writeFileSync(file,text);fs.writeFileSync(pre,"globalThis.EdgeRuntime={waitUntil:p=>{p.then(()=>console.log('BACKGROUND DONE'))}};");
 const proxy=env.HTTPS_PROXY||env.https_proxy,hosts=['127.0.0.1:'+port,new URL(env.ROSE_API_URL).host,cloud?new URL(cloud.url).host:'api.cloudflare.com',...(proxy?[new URL(proxy).host]:[])];
 try{return await new Promise((done,no)=>{let out='',asked=false;const late=setTimeout(()=>no(Error('The function did not finish')),150000);
  p=spawn(process.env.DENO,['run','--no-check','--no-prompt','--no-remote','--preload',pre,'--allow-env=SUPABASE_URL,ROSE_API_KEY,ROSE_WORKER_EMAIL,ROSE_WORKER_PASSWORD,ROSE_WORKER_KEY,CLOUDFLARE_ACCOUNT_ID,CLOUDFLARE_API_TOKEN','--allow-net='+hosts,file],{env:{...env,HOME:dir,NO_COLOR:'1',DENO_NO_UPDATE_CHECK:'1',DENO_SERVE_ADDRESS:'tcp:127.0.0.1:'+port,SUPABASE_URL:env.ROSE_API_URL,ROSE_WORKER_KEY:key,...(env.NODE_EXTRA_CA_CERTS?{DENO_CERT:env.NODE_EXTRA_CA_CERTS}:{})}});
  const more=x=>{out+=x;if(!asked&&/Listening/.test(out)){asked=true;fetch('http://127.0.0.1:'+port,{method:'POST',headers:{'x-rose-worker-key':key}}).then(r=>r.status===202||no(Error('The function answered '+r.status)),no)}if(/BACKGROUND DONE/.test(out)){clearTimeout(late);done(out.split('\n').filter(l=>l.startsWith('{')))}};p.stdout.on('data',more);p.stderr.on('data',more);p.on('exit',()=>no(Error('The function ended early')))})}
 finally{p?.kill('SIGKILL');fs.rmSync(dir,{recursive:true,force:true})}}
(async()=>{let cloud;try{
 // The limit covers every live run for the account. A line that cannot be read counts as the whole limit.
 const book=process.env.ROSE_LEDGER,before=fs.readFileSync(book,'utf8').split('\n').filter(Boolean).reduce((n,l)=>{const v=Number(l.split(' ')[1]);return n+(v>=0?v:CAP)},0);assert(before+COST<=CAP,'The 1,000 neuron limit for live tests is used up');
 const started=new Date().toISOString(),url=await listen(gateway),reference=mug(),likeness=encode(64,64,(x,y)=>[x*4,y*4,90]),refPath='generation-references/'+crypto.randomUUID()+'.png',likePath='references/'+crypto.randomUUID()+'.png';files.set(refPath,reference);files.set(likePath,likeness);
 const offer=db(`insert into shopping_offers(name,category,url,image,description,status,catalog) values('Teal ceramic mug with one white band','home','https://shop.example.com/made-up-mug','https://example.com/i.png','Made-up test product: a plain cylindrical teal mug with one wide white band around the middle and one handle.','published','{"brand":"Made-up Brand"}') returning id`);
 db(`insert into rose_image_workers(user_id,label) values('${W}','Live test worker'); update rose_image_limits set daily_neurons=${COST}; update rose_image_engines set commercial_use=true,free_plan_confirmation=${lit(rehearse?'Rehearsal only, no real provider':process.env.ROSE_LIVE_FREE_PLAN)},terms_confirmation=${lit(rehearse?'Rehearsal only, no real provider':process.env.ROSE_LIVE_TERMS)},enabled=true,automatic=true where id='${E}'`);
 await admin(put(likePath,likeness));await admin(`select public.rose_exec_register_asset(${lit(likePath)},'likeness',null,null,'Drawn grey plate for tests, not a person or a likeness')`);
 await admin(put(refPath,reference));await admin(`select public.rose_image_authorize_reference('product','${offer}',${lit(refPath)},null,'{"rights":true,"exact_product":true,"no_person":true,"provider_transfer":true}','Drawn by this script; a made-up product with no rights attached')`);
 for(const [kind,name] of [['brand','Made-up Brand'],['retailer','shop.example.com']])await admin(`select public.rose_image_set_brand_rule('${kind}','${name}',true,false,'Made-up name used only by this test script')`);
 // Everything from here on is what the Executive worker and the image worker do by themselves.
 await admin('select public.rose_exec_tick()');const campaign=db(`select id from rose_exec_campaigns where product_id='${offer}'`),state=()=>db(`select t.status||' / '||t.reason from rose_exec_tasks t where t.campaign_id='${campaign}' and t.kind='image'`),assigned=state();
 const env={PATH:process.env.PATH,ROSE_API_URL:url,ROSE_API_KEY:'local',ROSE_WORKER_EMAIL:'live@example.test',ROSE_WORKER_PASSWORD:'local',ROSE_IMAGE_ENGINE:'cloudflare'},pre=[];
 if(rehearse){cloud=await fakeCloudflare();cloud.state.during=()=>assert(fs.readFileSync(book,'utf8').includes(started),'the cost was not written down before the call');Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:cloud.account,CLOUDFLARE_API_TOKEN:cloud.token,REHEARSAL_URL:cloud.url});pre.push('-r',path.join(__dirname,'image-live-rehearsal.cjs'))}
 else{Object.assign(env,{CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:process.env.CLOUDFLARE_API_TOKEN});for(const k of ['HTTPS_PROXY','https_proxy','NODE_EXTRA_CA_CERTS'])if(process.env[k])env[k]=process.env[k];if(process.env.HTTPS_PROXY||process.env.https_proxy)Object.assign(env,{NODE_USE_ENV_PROXY:'1',NO_PROXY:'127.0.0.1,localhost'})}
 // Written down in full before the call and never taken back, even if this run is stopped or fails.
 const f=fs.openSync(book,'a');fs.writeSync(f,started+' '+COST+(rehearse?' rehearsal':'')+'\n');fs.fsyncSync(f);fs.closeSync(f);
 const log=process.env.DENO?await edge(env,cloud):await new Promise(done=>{const p=spawn(process.execPath,[...pre,path.join(root,'workers/image-generation/worker.cjs'),'--once'],{env});let t='';p.stdout.on('data',x=>t+=x);p.stderr.on('data',x=>t+=x);p.on('close',()=>done(t.trim().split('\n').filter(Boolean)))});
 const spent=Number(db('select coalesce(sum(neurons),0) from rose_image_usage'));
 const job=JSON.parse(db(`select coalesce((select row_to_json(j) from rose_image_jobs j where campaign_id='${campaign}'),'{}')`)),asset=job.asset_id?JSON.parse(db(`select row_to_json(a) from rose_exec_assets a where id='${job.asset_id}'`)):null;
 // Give it everything else publishing needs, so that the missing human review is the only thing in the way.
 let status=null,publish={ok:false,message:'no draft'};
 if(asset){await admin(`select public.rose_exec_attach_affiliate('${campaign}','https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link')`);
  status=JSON.parse(await admin(`select public.rose_exec_publication_status('${campaign}')`));publish=await as(ADMIN,`select public.rose_exec_release_prepare('${campaign}',${lit(status.fingerprint)})`)}
 const evidence={what:rehearse?'REHEARSAL with a stand-in. NOT a real image.':'Real image from Cloudflare Workers AI',started,finished:new Date().toISOString(),model:job.engine?.model,image_task_before:assigned,worker_log:log.map(l=>{try{return JSON.parse(l)}catch{return 'unreadable'}}),
  job:{status:job.status,origin:job.origin,attempts:job.attempts,error_code:job.error_code,subject:job.subject,seed:job.seed,prompt:job.prompt,neurons_reserved:job.neurons_reserved},result:job.result,neurons:{this_run:spent,written_down_for_all_runs:before+COST,limit:CAP},
  draft:asset&&{image_type:asset.image_type,kind:asset.kind,note:asset.source_note},image_task_after:state(),image_task_output:JSON.parse(db(`select output from rose_exec_tasks where campaign_id='${campaign}' and kind='image'`)),reviews:Number(db('select count(*) from rose_exec_reviews')),
  publication_status:status,publish_without_review:publish.ok?'ALLOWED - THIS IS A FAULT':'refused: '+publish.message,live_releases:Number(db("select count(*) from rose_exec_releases where state='live'")),audit:JSON.parse(db('select json_agg(a order by id) from (select id,at,event,attempt,detail from rose_image_audit) a'))};
 const text=JSON.stringify(evidence,null,1);assert(!account||!text.includes(account),'The evidence would show the account ID');
 const stamp=started.replace(/[:.]/g,'-');fs.writeFileSync(path.join(out,stamp+'-evidence.json'),text);fs.writeFileSync(path.join(out,stamp+'-reference.png'),reference);
 if(asset){const b=files.get(asset.object_path),x=inspect(b,{width:job.width,height:job.height});assert.equal(x.sha256,job.result.sha256);assert.equal(hash(b),job.result.sha256);fs.writeFileSync(path.join(out,stamp+'-result.png'),b)}
 console.log(text);assert(!publish.ok&&evidence.reviews===0&&evidence.live_releases===0);
 assert(asset&&asset.image_type==='ai'&&evidence.image_task_output.asset_id===job.asset_id&&evidence.image_task_output.reviewed_by_person===false,'No image was attached');
 console.log((rehearse?'PASS rehearsal only: no real image. ':'PASS real image attached as an unreviewed AI draft. ')+out);
}catch(e){console.log('FAIL '+(account?String(e.message).replaceAll(account,'[account]'):e.message));process.exitCode=1}finally{if(rehearse)fs.rmSync(out,{recursive:true,force:true});gateway.close();gateway.closeAllConnections();cloud?.server.close();cloud?.server.closeAllConnections()}})();
