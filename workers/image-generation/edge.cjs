'use strict';
// The worker as a Supabase Edge Function: woken by the database when there is work, it makes at most one picture and
// ends. build.cjs packs it into one file. Only Cloudflare's free model can be used here. It reads the seven settings
// below by name and nothing else; Supabase also places a service_role key in every function, which this never reads.
const crypto=require('crypto'),{client,runOnce}=require('./worker.cjs'),{cloudflareAdapter}=require('./adapters.cjs');
const NAMES=['SUPABASE_URL','ROSE_API_KEY','ROSE_WORKER_EMAIL','ROSE_WORKER_PASSWORD','ROSE_WORKER_KEY','CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_API_TOKEN'];
const digest=x=>crypto.createHash('sha256').update(String(x)).digest(),answer=(status,state)=>new Response(JSON.stringify({state}),{status,headers:{'content-type':'application/json'}});
// setting(name) reads one setting; background(promise) keeps the function alive after it has answered.
module.exports=({setting,background,log=x=>console.log(JSON.stringify(x))})=>async request=>{
 const s=Object.fromEntries(NAMES.map(n=>[n,setting(n)||'']));
 if(s.ROSE_WORKER_KEY.length<43||!crypto.timingSafeEqual(digest(request.headers.get('x-rose-worker-key')),digest(s.ROSE_WORKER_KEY)))return answer(401,'refused');
 if(request.method!=='POST')return answer(405,'refused');
 let api,adapter;try{if(NAMES.some(n=>!s[n]))throw 0;
  adapter=cloudflareAdapter({account:s.CLOUDFLARE_ACCOUNT_ID,token:s.CLOUDFLARE_API_TOKEN,timeout:75000});
  api=client({url:s.SUPABASE_URL,key:s.ROSE_API_KEY,email:s.ROSE_WORKER_EMAIL,password:s.ROSE_WORKER_PASSWORD,timeout:15000});
 }catch{log({event:'not_configured'});return answer(500,'not_configured')}
 // The free plan ends a function after 150 seconds. If that happens anyway, the claim runs out and is tried again.
 background((async()=>{try{log({event:'finished',code:await runOnce({api,adapter,log,limit:100000})})}catch(e){log({event:'offline',code:e.status??'error'})}finally{await api.close()}})());
 return answer(202,'started');
};
