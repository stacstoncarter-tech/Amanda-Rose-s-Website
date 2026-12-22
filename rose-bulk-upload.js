(function(){'use strict';
const $=id=>document.getElementById(id),session=window.RoseAdminSession,core=window.RoseImageIntake;
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n};
const say=s=>{$('status').textContent=s},mb=n=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const label={checking:'Checking',ready:'Ready',duplicate:'Duplicate',uploading:'Uploading',saved:'Saved',failed:'Failed',rejected:'Not accepted'};
let current=null,items=[],hashes=new Map(),batch=crypto.randomUUID(),running=false,stop=new AbortController(),checks=Promise.resolve(),pending=null;

async function getToken(force){
 if(current&&!force&&current.expires_at-Date.now()>300000)return current.access_token;
 pending??=session.ensure().finally(()=>{pending=null});
 const generation=stop,s=await pending;if(generation.signal.aborted)throw new DOMException('Stopped','AbortError');
 if(!s){current=null;showAccess(false);const e=Error('Sign in again, then retry');e.signedOut=true;throw e}
 current=s;return s.access_token;
}
const store=window.RoseImageStorage.supabaseAdapter(window.ROSE_SUPABASE,getToken);
function showAccess(ok){$('auth').hidden=ok;$('workspace').hidden=!ok;$('mode').textContent=ok?'Private workspace':'Sign in required'}
function reset(){
 stop.abort();stop=new AbortController();checks=Promise.resolve();items=[];hashes=new Map();batch=crypto.randomUUID();running=false;
 for(const id of ['list','usage'])$(id).replaceChildren();for(const id of ['photos','archive','note','password'])$(id).value='';render();
}
function lock(){current=null;reset();showAccess(false)}

function render(){
 const c={};for(const i of items)c[i.state]=(c[i.state]||0)+1;
 $('summary').textContent=items.length?Object.keys(label).filter(k=>c[k]).map(k=>c[k]+' '+label[k].toLowerCase()).join(' · '):'No images selected.';
 $('start').disabled=running||!c.ready;$('start').textContent=c.ready?'Upload '+c.ready+(c.ready===1?' image':' images'):'Upload';
 $('retry').hidden=!c.failed;$('retry').disabled=running;$('clear').disabled=running||!items.length;
 const live=items.filter(i=>['ready','uploading','saved','failed'].includes(i.state)),total=live.reduce((n,i)=>n+i.size,0);
 $('progress').value=total?live.reduce((n,i)=>n+i.size*(i.state==='saved'?1:i.progress||0),0)/total:0;
}
function paint(i){
 i.pill.textContent=label[i.state];i.pill.className='pill'+(i.state==='saved'?' good':['failed','rejected'].includes(i.state)?' warning':'');
 i.info.textContent=[i.type&&core.EXT[i.type].toUpperCase(),i.size&&mb(i.size),i.state==='uploading'&&Math.round((i.progress||0)*100)+'%',i.message].filter(Boolean).join(' · ');render();
}
function add(name,source,open,size){
 const i={name,source,open,size,state:'checking',message:'',row:el('article','','item')};
 const head=el('div','','itemhead');i.pill=el('span','','pill');i.info=el('p','','muted');head.append(el('strong',name),i.pill);i.row.append(head,i.info);
 $('list').append(i.row);items.push(i);paint(i);return i;
}
const set=(i,state,message='')=>{i.state=state;i.message=message;paint(i)};
const saved=s=>s&&s!=='uploading';

// One file at a time: hashing holds a whole file in memory.
function check(i){
 const signal=stop.signal;
 checks=checks.then(async()=>{
  if(signal.aborted)return;
  try{
   if(!i.sha256){
    const meta=await core.inspect(await i.open());if(signal.aborted)return;
    if(hashes.has(meta.sha256)){Object.assign(i,{type:meta.type,size:meta.size});return set(i,'duplicate','Same image as '+hashes.get(meta.sha256).name+' in this batch')}
    Object.assign(i,meta,{path:core.objectPath(meta.sha256,meta.type)});hashes.set(i.sha256,i);
   }
   const found=await store.lookup([i.sha256],signal);
   if(signal.aborted)return;
   if(saved(found?.[0]?.status))return set(i,'duplicate','Already in the private library');
   set(i,'ready',found?.length?'Resumes an unfinished upload':'');
  }catch(e){
   if(signal.aborted)return;
   if(e instanceof core.IntakeError||!i.sha256)set(i,'rejected',e instanceof core.IntakeError?e.message:'File could not be read');
   else set(i,'failed',e.message);
  }
 });
 return checks;
}
function room(n){const left=core.LIMITS.batchFiles-items.length;if(n>left){say('A batch can hold '+core.LIMITS.batchFiles+' images. Upload and clear this batch first.');return false}return true}
function choose(files){if(!room(files.length))return;say('');for(const f of files)check(add(f.name,'file',async()=>f,f.size))}
async function chooseZip(file){
 const signal=stop.signal;say('Reading ZIP…');
 try{
  const z=await core.openZip(file);if(signal.aborted||!room(z.entries.length+z.skipped.length))return;
  for(const x of z.entries)check(add(x.name,'zip',()=>core.extract(x),x.size));
  for(const x of z.skipped)set(add(x.name,'zip',null,0),'rejected',x.reason);
  say(z.entries.length+' images found in ZIP.');
 }catch(e){if(!signal.aborted)say(e instanceof core.IntakeError?e.message+'.':'ZIP could not be read.')}
}
async function transfer(i,signal){
 const row=await store.reserve(i,signal);if(saved(row.status))return set(i,'duplicate','Already in the private library');
 const blob=await i.open();
 if(await store.put(i,blob,p=>{i.progress=p;paint(i)},signal)==='exists'){
  // An earlier attempt stored something at this path. Accept it only if the server confirms it matches.
  try{await store.complete(i,signal)}
  catch(e){if(!/does not match/.test(e.message))throw e;await store.discard(i,signal);await store.put(i,blob,p=>{i.progress=p;paint(i)},signal);await store.complete(i,signal)}
 }else await store.complete(i,signal);
 set(i,'saved');
}
async function upload(){
 if(running)return;running=true;const signal=stop.signal,queue=items.filter(i=>i.state==='ready');let halted='';
 for(const i of queue){i.batch=batch;i.note=$('note').value.trim()||null}
 async function worker(){
  for(let i;!halted&&!signal.aborted&&(i=queue.shift());){
   for(let attempt=1;;attempt++){
    i.progress=0;set(i,'uploading');
    try{await transfer(i,signal);break}
    catch(e){
     if(signal.aborted)return;
     if(e.retry&&attempt<3){set(i,'uploading','Retrying');await new Promise(r=>setTimeout(r,500*2**attempt));if(signal.aborted)return;continue}
     set(i,'failed',e.message);if(e.signedOut||/storage limit reached|intake is disabled/i.test(e.message))halted=e.message;break;
    }
   }
  }
 }
 await Promise.all([worker(),worker()]);if(signal.aborted)return;
 running=false;render();const bad=items.filter(i=>i.state==='failed').length;
 say(halted||(bad?bad+' could not be uploaded. Retry when ready.':'Upload finished.'));
 if(current)usage().catch(()=>{});
}
async function usage(){const signal=stop.signal,u=await store.usage(signal);if(signal.aborted)return;$('usage').textContent=store.name+': '+mb(u.used_bytes)+' of '+mb(u.max_total_bytes)+' used'+(u.unfinished?' · '+u.unfinished+' unfinished (select the same images again to finish)':'')+(u.enabled?'':' · Intake is disabled')}
async function enter(){const signal=stop.signal,s=await session.ensure();if(signal.aborted)return;current=s;showAccess(!!s);if(s)await usage()}

$('login').onsubmit=async e=>{e.preventDefault();try{await session.signIn($('email').value,$('password').value);$('password').value='';say('');await enter()}catch(e){$('password').value='';say(e.message)}};
$('logout').onclick=async()=>{lock();await session.signOut();say('Signed out.')};
$('photos').onchange=e=>{const f=[...e.target.files];e.target.value='';choose(f)};
$('archive').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)chooseZip(f)};
$('start').onclick=upload;
$('retry').onclick=async()=>{await Promise.all(items.filter(i=>i.state==='failed').map(check));if(items.some(i=>i.state==='ready'))upload()};
$('clear').onclick=()=>{reset();say('');usage().catch(e=>say(e.message))};
// Signing out in another tab clears this one too.
addEventListener('storage',()=>{if(current&&!session.read()){lock();say('Signed out.')}});
addEventListener('beforeunload',e=>{if(running)e.preventDefault()});
render();enter().catch(e=>say(e.message));
})();
