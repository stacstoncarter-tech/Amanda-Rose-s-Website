'use strict';
// Shared by the queue tests and the live script. A small gateway stands in for Supabase's web address in front of
// a disposable local PostgreSQL. It never talks to a hosted project.
const assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto'),{execFile,execFileSync}=require('node:child_process'),{body}=require('../image-worker-support.cjs');
module.exports=(DB,users)=>{
assert(/^rose_exec_test_\d+_image$/.test(DB||'')&&['127.0.0.1','localhost'].includes(process.env.PGHOST),'Refusing anything but the disposable local database');
const args=['-X','-q','-At','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-d',DB,'-c'],lit=v=>v===null||v===undefined?'null':"'"+(typeof v==='object'?JSON.stringify(v):String(v)).replace(/'/g,"''")+"'";
const db=sql=>execFileSync('psql',[...args,sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const as=(who,sql,role='authenticated')=>new Promise(done=>execFile('psql',['-X','-q','-At','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-d',DB,'-c','set session authorization authenticator','-c','set role '+role,'-c',`do $$ begin perform set_config('request.jwt.claim.sub',${lit(who||'')},false); end $$`,'-c',sql],{encoding:'utf8'},(e,out,err)=>{const m=err.match(/ERROR:\s+(\w{5}): (.*)/);done(e?{ok:false,state:m?.[1],message:m?.[2]||err}:{ok:true,value:out.trim()})}));
const signatures={rose_image_claim:{p_engines:'text[]',p_lease_seconds:'int'},rose_image_heartbeat:{p_job:'uuid',p_token:'text',p_lease_seconds:'int'},rose_image_spend:{p_job:'uuid',p_token:'text',p_sha256:'text[]'},rose_image_fail:{p_job:'uuid',p_token:'text',p_code:'text'},rose_image_complete:{p_job:'uuid',p_token:'text',p_result:'jsonb'}};
const files=new Map(),hooks={};
const put=(name,data,type='image/png')=>`insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',${lit(name)},${lit({eTag:'"'+crypto.createHash('md5').update(data).digest('hex')+'"',size:data.length,mimetype:type})})`;
const gateway=http.createServer(async(q,r)=>{
 const data=await body(q),p=decodeURIComponent(new URL(q.url,'http://x').pathname),send=(s,v)=>{r.statusCode=s;r.setHeader('content-type','application/json');r.end(typeof v==='string'?v:JSON.stringify(v))},who=(q.headers.authorization||'').replace('Bearer ','')||null;
 if(p==='/auth/v1/logout'){hooks.signedOut=(hooks.signedOut||0)+1;r.statusCode=204;return r.end()}
 if(p==='/auth/v1/token')return send(200,{access_token:users[JSON.parse(data).email]});
 if(p.startsWith('/storage/v1/object/')){let n=p.slice(19).replace('authenticated/','').replace('rose-executive-assets/','');
  if(q.method==='POST'){await hooks.upload?.(n);const x=await as(who,put(n,data));if(!x.ok)return send(400,{statusCode:x.state==='23505'?'409':'403'});files.set(n,data);if(hooks.dropUpload){hooks.dropUpload=false;return r.destroy()}return send(200,{})}
  const x=await as(who,`select count(*) from storage.objects where bucket_id='rose-executive-assets' and name=${lit(n)}`);if(x.value!=='1')return send(400,{statusCode:'404'});r.end(files.get(n));return}
 const name=p.split('/').pop(),b=JSON.parse(data);await hooks[name]?.(b);
 const x=await as(who,`select to_json(public.${name}(${Object.entries(b).map(([k,v])=>`${k}=>${Array.isArray(v)?`array[${v.map(lit)}]`:lit(v)}::${signatures[name][k]}`)}))`);
 if(hooks.dropAfter===name){hooks.dropAfter=null;return r.destroy()}
 if(name==='rose_image_complete'&&hooks.dropComplete){hooks.dropComplete=false;return r.destroy()}
 return x.ok?send(200,x.value||'null'):send(x.state==='P0001'?400:x.state==='42501'?403:500,{code:x.state,message:x.message});
});
return {db,as,lit,put,files,hooks,gateway}};
