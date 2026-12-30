'use strict';
// Connects the real admin pages in a browser to the real SQL in a disposable local database. It answers the few
// Supabase requests those pages make: sign-in, REST tables, functions and Storage. Rules, grants and triggers are
// the database's own; this only translates. It is a stand-in for PostgREST and Storage, not proof of either.
const {spawn}=require('node:child_process'),crypto=require('node:crypto');
const {isApi}=require('../executive-browser-support.cjs');
const ADMINS={one:'00000000-0000-4000-8000-00000000ad01',two:'00000000-0000-4000-8000-00000000ad02',stranger:'00000000-0000-4000-8000-00000000beef'};
const lit=v=>v===null||v===undefined?'null':"'"+(typeof v==='object'?JSON.stringify(v):String(v)).replace(/'/g,"''")+"'";
const word=w=>{if(!/^[a-z_][a-z0-9_]*$/.test(w))throw Error('Unexpected name '+w);return w};
// A column, or part of a JSON column with a name of its own: name:column->key->>key
const column=c=>{if(c==='*')return c;const [,name,col,keys]=/^(?:([a-z_]+):)?([a-z_][a-z0-9_]*)((?:->>?[a-z_]+)*)$/.exec(c)||[];if(!col||keys&&!name)throw Error('Unsupported column '+c);return col+keys.replace(/(->>?)([a-z_]+)/g,"$1'$2'")+(name?' as '+name:'')};
if(!['127.0.0.1','localhost',undefined].includes(process.env.PGHOST))throw Error('Refusing a non-local database host');
function sql(db,text){return new Promise((ok,bad)=>{
 const p=spawn('psql',['-X','-q','-At','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-d',db],{env:{...process.env,PGHOST:process.env.PGHOST||'127.0.0.1',PGUSER:'postgres',PGOPTIONS:'-c client_min_messages=warning'}});let out='',err='';
 p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',bad);p.on('close',code=>{if(!code)return ok(out.trim());const m=/ERROR:\s+([0-9A-Z]{5}): (.*)/.exec(err);bad(Object.assign(Error(m?m[2]:err),{code:m?.[1]}))});p.stdin.end(text)})}
// The API's own login role, then the signed-in role with the person's ID.
const as=(db,who,text)=>sql(db,`begin; set session authorization authenticator; set local role ${who?'authenticated':'anon'}; select set_config('request.jwt.claim.sub',${lit(who?ADMINS[who]:'')},true) \\g /dev/null\n${text}; commit;`);
function where(q){return [...q].filter(([k])=>!['select','order','limit','offset'].includes(k)).map(([k,v])=>{const [,op,x]=/^(eq|neq|is|in|like)\.(.*)$/s.exec(v)||[];if(!op)throw Error('Unsupported filter '+k+'='+v);
  return op==='in'?`${word(k)}::text in (${x.slice(1,-1).split(',').map(lit).join()})`:op==='like'?`${word(k)}::text like ${lit(x.replaceAll('*','%'))}`:op==='is'?`${word(k)} is ${word(x)}`:`${word(k)}::text${op==='eq'?'=':'<>'}${lit(x)}`}).join(' and ')||'true'}
// api.who is the signed-in person, api.files the stored bytes, api.fail one-time faults by request name.
function create(db){
 const api={db,who:'one',files:new Map(),fail:{},log:[],types:new Map(),sql:text=>sql(db,text),as:(who,text)=>as(db,who,text)};
 const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*','access-control-expose-headers':'*'};
 // Resolves when no page has a request open for a moment. The pages count it themselves: on a slow machine a request
 // arrives here late, and a page that is still refreshing its lists ignores the next press.
 const contexts=new Set(),calm=()=>new Promise(done=>{let n=0;const t=setInterval(()=>{n=window.openRequests?0:n+1;if(n>=4){clearInterval(t);done()}},50)});
 api.idle=async()=>{for(const c of contexts)for(const p of c.pages())await p.evaluate(calm).catch(e=>{if(!/closed|navigation|context was destroyed/i.test(e.message))throw e})};
 api.handle=async route=>{await new Promise(r=>setTimeout(r,process.env.LAG||0));return api.answer(route)};
 api.answer=async route=>{
  const req=route.request(),url=new URL(req.url()),p=decodeURIComponent(url.pathname),method=req.method(),who=req.headers().authorization?.startsWith('Bearer session-')?req.headers().authorization.slice(15):null;
  const send=(v,status=200,headers={})=>route.fulfill({status,headers:{...cors,...headers},contentType:'application/json',body:JSON.stringify(v??null)});
  if(method==='OPTIONS')return route.fulfill({status:200,headers:cors});
  const name=p.split('/').pop(),key=p.includes('/object/list/')?'list':p.includes('/storage/')?method:method==='POST'&&/^\/rest\/v1\/[a-z_]+$/.test(p)?'insert':name;api.log.push(method+' '+p);const fault=api.fail[key]?.shift();if(fault==='offline')return route.abort('failed');if(fault==='error')return send({message:'Synthetic server error'},500);
  try{const answer=await (async()=>{
   if(p==='/auth/v1/user')return who?[{id:ADMINS[who],email:who+'@example.test'}]:[{message:'no'},401];
   if(p.startsWith('/auth/'))return [{}];
   if(p.startsWith('/rest/v1/rpc/')){
    const body=req.postDataJSON()||{};if(!api.types.has(name))api.types.set(name,JSON.parse(await sql(db,`select coalesce(jsonb_agg(jsonb_build_object('args',(select jsonb_object_agg(n,format_type(t,null)) from unnest(p.proargnames,p.proargtypes::oid[]) u(n,t) where n<>''),'void',prorettype='void'::regtype,'set',proretset)),'[]') from pg_proc p where pronamespace='public'::regnamespace and proname=${lit(name)}`)));
    const fn=api.types.get(name).find(f=>Object.keys(body).every(k=>f.args&&k in f.args));if(!fn)return [{code:'PGRST202',message:'Could not find the function public.'+name+'('+Object.keys(body).sort().join(', ')+') in the schema cache'},404];
    const args=Object.entries(body).map(([k,v])=>`${word(k)}=>${Array.isArray(v)&&fn.args[k].endsWith('[]')?'array['+v.map(lit).join()+']':lit(v)}::${fn.args[k]}`).join();
    const out=await as(db,who,fn.set?`select coalesce(json_agg(x),'[]') from public.${word(name)}(${args}) x`:`select ${fn.void?`public.${word(name)}(${args})::text`:`to_json(public.${word(name)}(${args}))`}`);return [fn.void||!out?null:JSON.parse(out)];
   }
   if(p.startsWith('/rest/v1/')){
    const cols=(url.searchParams.get('select')||'*').split(',').map(column).join(),order=url.searchParams.get('order'),limit=Number(url.searchParams.get('limit')||1000),offset=Number(url.searchParams.get('offset')||0);
    if(method==='PATCH'){const b=req.postDataJSON();await as(db,who,`update public.${word(name)} set ${Object.entries(b).map(([k,v])=>word(k)+'='+lit(v)).join()} where ${where(url.searchParams)}`);return [[b]]}
    if(method==='POST'){const b=req.postDataJSON();await as(db,who,`insert into public.${word(name)}(${Object.keys(b).map(word).join()}) values(${Object.values(b).map(lit).join()})`);return {status:201,headers:cors,body:''}}
    const sort=order?' order by '+order.split(',').map(o=>{const [c,d]=o.split('.');return word(c)+(d==='desc'?' desc':'')}).join():'';
    const rows=JSON.parse(await as(db,who,`select coalesce(json_agg(x),'[]') from (select ${cols} from public.${word(name)} where ${where(url.searchParams)}${sort} limit ${limit} offset ${offset}) x`));return [rows,200,{'content-range':`0-${rows.length}/${rows.length}`}];
   }
   const object=/^\/storage\/v1\/object\/(?:(authenticated|public)\/)?([a-z-]+)\/(.+)$/.exec(p);
   if(p.startsWith('/storage/v1/object/list/')){const b=req.postDataJSON(),rows=JSON.parse(await as(db,who,`select coalesce(json_agg(x),'[]') from (select substr(name,${b.prefix.length+2}) as name,id,metadata from storage.objects where bucket_id=${lit(name)} and name like ${lit(b.prefix+'/%')} order by name limit ${Number(b.limit)} offset ${Number(b.offset)}) x`));return [rows]}
   if(object){const [,access,bucket,path]=object,at=`bucket_id=${lit(bucket)} and name=${lit(path)}`;
    if(method==='POST'){const bytes=req.postDataBuffer();
     await as(db,who,`insert into storage.objects(bucket_id,name,metadata) values(${lit(bucket)},${lit(path)},${lit({eTag:'"'+crypto.createHash('md5').update(bytes).digest('hex')+'"',size:bytes.length,mimetype:req.headers()['content-type']})}::jsonb)`);api.files.set(bucket+'/'+path,bytes);return [{Key:path}]}
    if(method==='DELETE'){const n=await as(db,who,`with d as (delete from storage.objects where ${at} returning 1) select count(*) from d`);if(n!=='1')return [{message:'Object not found',statusCode:'404'},400];api.files.delete(bucket+'/'+path);return [{message:'Successfully deleted'}]}
    const found=await (access==='public'?sql(db,`select o.metadata->>'mimetype' from storage.objects o join storage.buckets b on b.id=o.bucket_id and b.public where o.bucket_id=${lit(bucket)} and o.name=${lit(path)}`):as(db,who,`select metadata->>'mimetype' from storage.objects where ${at}`)),bytes=api.files.get(bucket+'/'+path);
    const range=/^bytes=0-(\d+)$/.exec(req.headers().range||''),part=range&&bytes?.subarray(0,Number(range[1])+1);
    return found&&bytes?{status:part?206:200,headers:cors,contentType:found,body:part||bytes}:[{message:'Object not found',statusCode:'404'},400]}
   throw Error('Not translated: '+method+' '+p);
  })();
   if(fault==='lost')return route.abort('failed');
   return Array.isArray(answer)?send(...answer):route.fulfill(answer)}
  catch(e){if(!e.code)throw e;return send({code:e.code,message:e.message,...(p.includes('/storage/')?{statusCode:e.code==='23505'?'409':'403',error:e.code==='23505'?'Duplicate':'Unauthorized'}:{})},e.code==='42501'?403:400)}
 };
 // A context that is already signed in as api.who.
 api.context=async(browser,options={})=>{const context=await browser.newContext(options),who=options.who||api.who;
  await context.addInitScript(who=>{if(!sessionStorage.getItem('started')){sessionStorage.setItem('started','1');localStorage.setItem('rose_admin_session_v1',JSON.stringify({access_token:'session-'+who,refresh_token:'r',expires_at:Date.now()+3600000,lifetime:3600000,saved_at:Date.now(),email:who+'@example.test'}))}},who);
  await context.addInitScript(()=>{const real=window.fetch;window.openRequests=0;window.fetch=async(...a)=>{window.openRequests++;const end=()=>{window.openRequests--};try{const r=await real(...a);r.clone().arrayBuffer().then(end,end);return r}catch(e){end();throw e}}});
  contexts.add(context);context.on('close',()=>contexts.delete(context));
  await context.route(isApi,route=>api.handle(route));return context};
 return api;
}
module.exports={create,sql,ADMINS,lit};
