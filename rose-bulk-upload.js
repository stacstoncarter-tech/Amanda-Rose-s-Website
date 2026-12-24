(function(){'use strict';
const $=id=>document.getElementById(id),session=window.RoseAdminSession,core=window.RoseImageIntake,links=window.RoseAlbumLinks;
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n};
const say=s=>{$('status').textContent=s},mb=n=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const label={checking:'Checking',ready:'Ready',duplicate:'Duplicate',uploading:'Uploading',saved:'Saved',failed:'Failed',aside:'Set aside',deleted:'Deleted earlier',rejected:'Not accepted'};
const stopped=()=>new DOMException('Stopped','AbortError'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let current=null,owner='',mark=null,items=[],hashes=new Map(),batch=crypto.randomUUID(),run=null,stop=new AbortController(),checks=Promise.resolve(),pending=null,recorded='';

// ensure() returns null both when the session is gone and when it could not be checked.
// A stored session that survived means the latter: wait briefly, then pause instead of signing out.
async function verify(){
 for(const wait of [1000,3000,0]){
  const s=await session.ensure();if(s||!session.read()||!wait)return s;
  await sleep(wait);if(!session.read())return null;
 }
}
// The account behind a stored session. Tokens carry the user id; the email is only a fallback.
function who(s){
 try{const p=JSON.parse(atob(s.access_token.split('.')[1].replaceAll('-','+').replaceAll('_','/')));if(p.sub)return p.sub}catch{}
 return String(s.email||'').trim().toLowerCase();
}
// Compares this page with the stored session, because a sign-out or account change elsewhere can go unheard.
// Returns the stored session if it still belongs to whoever built the list. While current is null a check is
// running or the session has ended, so a missing session alone does not discard the list.
function guard(event){
 const s=session.read();if(!owner)return s;
 if(s&&who(s)!==owner){
  lock();
  // Hiding the workspace drops keyboard focus, so put it on the first control of whichever view comes next.
  enter().then(ok=>{$(ok?'photos':'email').focus();say(ok?'Another administrator signed in. The earlier list was cleared.':'Signed out.')}).catch(e=>{$('email').focus();say(e.message)});return null;
 }
 if(!s&&(current||event?.type==='storage'||(session.mark&&session.mark()!==mark))){lock();say('Signed out.')}
 return s;
}
async function getToken(force){
 const now=guard();if(!now&&!owner)throw stopped();
 if(current&&!force&&now.expires_at-Date.now()>60000){current=now;return now.access_token}
 current=null;
 pending??=verify().finally(()=>{pending=null});
 const generation=stop,s=await pending;if(generation.signal.aborted||(s&&!guard()))throw stopped();
 if(s){current=s;return s.access_token}
 current=null;const gone=!session.read();
 if(gone&&!$('workspace').hidden){showAccess(false);$('email').focus()}
 throw Object.assign(Error(gone?'Your session ended. Sign in to continue; your list is kept.':'Could not confirm your session. Check the connection, then continue.'),{pause:true});
}
const store=window.RoseImageStorage.supabaseAdapter(window.ROSE_SUPABASE,getToken);
function showAccess(ok){$('auth').hidden=ok;$('workspace').hidden=!ok;$('mode').textContent=ok?'Private workspace':'Sign in required'}
function reset(){
 stop.abort();run?.abort();run=null;stop=new AbortController();checks=Promise.resolve();items=[];hashes=new Map();batch=crypto.randomUUID();
 $('plain').checked=false;$('list').replaceChildren();$('announce').textContent='';recorded='';for(const id of ['photos','archive','label','note','password'])$(id).value='';render();
}
function lock(){current=null;owner='';reset();$('usage').textContent='';$('leftover').hidden=true;showAccess(false)}

// Screen readers hear at most one summary every five seconds.
let quiet=null;
function announce(){quiet??=setTimeout(()=>{quiet=null;const t=items.length?$('summary').textContent:'';if($('announce').textContent!==t)$('announce').textContent=t},5000)}
function render(){
 const c={};for(const i of items)c[i.state]=(c[i.state]||0)+1;
 const text=items.length?Object.keys(label).filter(k=>c[k]).map(k=>c[k]+' '+label[k].toLowerCase()).join(' · '):'No images selected.';
 if($('summary').textContent!==text){$('summary').textContent=text;announce()}
 // A batch of only duplicates and videos has nothing to upload, but its list can still be saved.
 const listOnly=!c.ready&&!c.checking&&!c.failed&&(c.duplicate||c.aside||c.deleted)&&signature()!==recorded;
 $('start').disabled=!!run||!(c.ready||listOnly);$('start').textContent=c.ready?'Upload '+c.ready+(c.ready===1?' image':' images'):listOnly?'Save batch list':'Upload';
 // Buttons never move or vanish, so a second click cannot land on a different one.
 $('cancel').disabled=!run;$('retry').disabled=!!run||!c.failed;$('clear').disabled=!!run||!items.length;
 for(const i of items)i.fix.disabled=i.back.disabled=!!run;
 const live=items.filter(i=>['ready','uploading','saved','failed'].includes(i.state)),total=live.reduce((n,i)=>n+i.size,0);
 $('progress').value=total?live.reduce((n,i)=>n+i.size*(i.state==='saved'?1:i.state==='uploading'?i.progress||0:0),0)/total:0;
}
function paint(i){
 i.pill.textContent=label[i.state];i.pill.className='pill'+(i.state==='saved'?' good':['failed','rejected','deleted'].includes(i.state)?' warning':'');
 i.info.textContent=[i.type&&core.EXT[i.type].toUpperCase(),i.size&&mb(i.size),i.state==='uploading'&&Math.round((i.progress||0)*100)+'%',i.message].filter(Boolean).join(' · ');
 i.fix.hidden=!(i.state==='failed'&&i.conflict);i.back.hidden=i.state!=='deleted'||i.half;
}
function add(name,source,open,size){
 const i={name:core.cleanName(name),source,open,size,state:'checking',message:'',row:el('article','','item')};
 const head=el('div','','itemhead');i.pill=el('span','','pill');i.info=el('p','','muted');head.append(el('strong',i.name),i.pill);
 i.fix=el('button','Reset and retry','secondary');i.fix.type='button';i.fix.onclick=()=>repair(i);
 i.back=el('button','Import again','secondary');i.back.type='button';i.back.onclick=()=>{i.again=true;check(i);$('start').focus()};
 i.row.append(head,i.info,i.fix,i.back);$('list').append(i.row);items.push(i);paint(i);return i;
}
const set=(i,state,message='')=>{i.state=state;i.message=message;paint(i);render()};
// Once this page has started a file, finding it stored means this upload worked, even if a reply was lost.
const done=i=>i.attempted?set(i,'saved'):set(i,'duplicate','Already in the private library');

// One file at a time: hashing holds a whole file in memory.
function check(i){
 const signal=stop.signal;set(i,'checking');
 checks=checks.then(async()=>{
  if(signal.aborted)return;
  try{
   if(!i.sha256){
    const meta=await core.inspect(await i.open());if(signal.aborted)return;
    if(hashes.has(meta.sha256)){Object.assign(i,{type:meta.type,size:meta.size,twin:meta.sha256});return set(i,'duplicate','Same image as '+hashes.get(meta.sha256).name+' in this batch')}
    Object.assign(i,meta);hashes.set(i.sha256,i);
   }
   const row=(await store.lookup([i.sha256],signal))?.[0];if(signal.aborted)return;
   // A deleted photo comes back only if the person asks for it.
   i.half=row?.status==='deleting';
   if(i.half||(row?.status==='deleted'&&!i.again))return set(i,'deleted',i.half?'Its deletion has not finished. Finish it in the Private Image Library first':'This photo was deleted from the library. It is not imported unless you choose it again');
   if(row&&!['uploading','deleted'].includes(row.status)&&row.stored)return done(i);
   set(i,'ready',!row?'':row.status==='deleted'?'Deleted earlier. You chose to import it again':row.status==='uploading'?'Resumes an unfinished upload':'Stored file is missing and will be uploaded again');
  }catch(e){
   if(signal.aborted)return;
   if(e instanceof core.IntakeError||!i.sha256)set(i,'rejected',e instanceof core.IntakeError?e.message:'File could not be read');
   else{set(i,'failed',e.message);if(e.pause)say(e.message)}
  }
 });
 return checks;
}
// Files that were never candidates do not use up the batch.
function room(n){
 if(items.filter(i=>!['rejected','aside','deleted'].includes(i.state)).length+n<=core.LIMITS.batchFiles)return true;
 say('A batch can hold '+core.LIMITS.batchFiles+' images. Upload and clear this batch first, or choose fewer.');return false;
}
const aside=(name,source,size,reason)=>set(add(name,source,null,size),'aside',reason);
function choose(files){
 const videos=files.filter(f=>core.isVideo(f.name)),photos=files.filter(f=>!core.isVideo(f.name));if(!room(photos.length))return;say('');
 for(const f of photos)check(add(f.name,'file',async()=>f,f.size));for(const f of videos)aside(f.name,'file',f.size,'Video, not imported');
}
async function chooseZip(file){
 const signal=stop.signal;say('Reading ZIP…');
 try{
  const z=await core.openZip(file);if(signal.aborted||!room(z.entries.length))return;
  for(const x of z.entries)check(add(x.name,'zip',()=>core.extract(x),x.size));
  let videos=0;for(const x of z.skipped)if(x.video){videos++;aside(x.name,'zip',0,x.reason)}else set(add(x.name,'zip',null,0),'rejected',x.reason);
  say(z.entries.length+(z.entries.length===1?' image':' images')+' found in ZIP.'+(videos?' '+videos+(videos===1?' video':' videos')+' set aside.':''));
 }catch(e){if(!signal.aborted)say(e instanceof core.IntakeError?e.message+'.':'ZIP could not be read.')}
}
async function transfer(i,signal){
 const blob=await store.prepare(i,await i.open(),signal),row=await store.reserve(i,signal);if(row.status!=='uploading')return done(i);
 i.attempted=true;i.path=row.object_path;
 if(i.store==='none'){for(const path of row.remove)await store.discard(path,signal);await store.complete(i,signal);if(!signal.aborted)set(i,'saved');return}
 const progress=p=>{if(signal.aborted)return;i.progress=p;paint(i);render()};
 if(await store.put(i,blob,progress,signal)==='exists'){
  // An earlier attempt stored something at this path. Accept it only if the server confirms it matches.
  try{await store.complete(i,signal);return set(i,'saved')}
  catch(e){if(!/does not match/.test(e.message))throw e}
  await store.discard(i.path,signal);await store.put(i,blob,progress,signal);
 }
 await store.complete(i,signal);if(!signal.aborted)set(i,'saved');
}
// Accounts for every file of this batch, so the library can show what was saved, repeated or left out.
const signature=()=>JSON.stringify([batch,$('label').value.trim(),...items.map(i=>i.state)]);
async function record(signal){
 const now=signature(),is=s=>items.filter(i=>i.state===s);
 await store.batch({id:batch,label:$('label').value.trim()||null,found:items.length,duplicates:is('duplicate').map(i=>({sha256:i.sha256||i.twin,name:i.name})),aside:[...is('aside'),...is('rejected')].map(i=>({name:i.name,reason:i.message||'Not accepted'})).concat(is('deleted').map(()=>({name:'Deleted photo',reason:'Deleted earlier, not imported'})))},signal);
 recorded=now;
}
// Stops waiting as soon as the run is cancelled, even if a sign-in check is hanging.
const until=(p,signal)=>new Promise((resolve,reject)=>{const no=()=>reject(stopped());if(signal.aborted){p.catch(()=>{});return no()}signal.addEventListener('abort',no,{once:true});p.then(resolve,reject).finally(()=>signal.removeEventListener('abort',no))});
async function upload(queue){
 queue=queue.filter(i=>i.state==='ready');if(run)return;
 try{links.refuse($('note').value,$('label').value)}catch(e){return say(e.message)}
 if(!queue.length){if($('start').disabled)return;const signal=stop.signal;$('start').disabled=true;return record(signal).then(()=>{if(!signal.aborted){render();say('Batch list saved.')}},e=>{if(!signal.aborted){render();say('The batch list was not saved: '+e.message)}})}
 const mine=run=new AbortController(),signal=mine.signal;let halted='';say('');render();
 for(const i of queue){i.batch=batch;i.note=$('note').value.trim()||null;i.plain=$('plain').checked;i.started=true;i.conflict=false}
 async function worker(){
  for(let i;!halted&&!signal.aborted&&(i=queue.shift());){
   for(let attempt=1;;attempt++){
    i.progress=0;set(i,'uploading',attempt>1?'Retrying':'');
    try{await until(transfer(i,signal),signal);i.kept=null;break}
    catch(e){
     i.kept=null;if(signal.aborted){if(items.includes(i)&&i.state==='uploading')set(i,'ready','Stopped');return}
     if(e.pause){halted=e.message;set(i,'ready','Paused');break}
     if(e.retry&&attempt<3){await until(sleep(500*2**attempt),signal).catch(()=>{});if(!signal.aborted)continue;set(i,'ready','Stopped');return}
     i.conflict=/different file/.test(e.message);
     set(i,'failed',i.conflict?'An unfinished upload of this image has different details':e.undecodable?e.message+', or tick "'+$('plain').parentElement.textContent.trim()+'" and retry':e.message);
     if(/storage limit reached|intake is disabled|administrator access/i.test(e.message))halted=e.message+'.';break;
    }
   }
  }
 }
 await Promise.all([worker(),worker()]);if(run!==mine)return;
 let unlisted='';if(!halted)try{await until(record(stop.signal),stop.signal)}catch(e){if(run!==mine)return;unlisted=' The images are saved, but the batch counts were not: '+e.message+'.'}
 if(run!==mine)return;
 run=null;render();const bad=items.filter(i=>i.state==='failed').length;
 say(signal.aborted?'Upload cancelled. Finished images are saved.'+unlisted:halted||(bad?bad+' could not be uploaded. Retry when ready.':'Upload finished.')+unlisted);
 if(signal.aborted&&!$('start').disabled)$('start').focus();
 if(current)usage().catch(()=>{});
}
async function repair(i){
 if(run)return;const signal=stop.signal;i.fix.disabled=true;
 try{
  const r=await store.release(i,signal);
  if(r.object_path){await store.discard(r.object_path,signal);await store.release(i,signal)}
  if(signal.aborted)return;i.conflict=false;await check(i);upload([i]);
 }catch(e){if(!signal.aborted){say(e.message);i.fix.disabled=false}}
}
async function usage(){const signal=stop.signal,u=await store.usage(signal);if(signal.aborted)return;$('usage').textContent=store.name+': '+mb(u.used_bytes)+' of '+mb(u.max_total_bytes)+' used'+(u.unfinished?' · '+u.unfinished+' unfinished (select the same images again to finish)':'')+(u.enabled?'':' · Intake is disabled');
 $('how').textContent=u.store==='external'?'Originals stay where you keep them now. Only their details and a small private preview, without location or camera details, are saved here. Keep the originals.':'Files are uploaded unchanged, including any location or camera details they contain.';
 $('plain-text').textContent=u.store==='external'?'Do not save previews for this batch':'Do not save the photos of this batch, only their details';
 $('leftover').hidden=!u.leftover_files;$('leftover-note').textContent=mb(u.leftover_bytes)+' of that is '+u.leftover_files+(u.leftover_files===1?' file':' files')+' with no record.';return u}
async function enter(){
 const signal=stop.signal,s=await verify();if(signal.aborted)return false;
 if(!s){showAccess(false);if(session.read())throw Error('Could not confirm your session. Reload to try again.');return false}
 // A kept list belongs to whoever built it.
 if(owner&&who(s)!==owner)reset();
 current=s;owner=who(s);mark=session.mark?.();showAccess(true);usage().catch(e=>{if(e.name!=='AbortError')say(e.message)});return true;
}

$('login').onsubmit=async e=>{
 e.preventDefault();
 try{
  await session.signIn($('email').value,$('password').value);$('password').value='';say('');if(!await enter())return;
  const waiting=items.some(i=>i.state==='ready');if(waiting)say('Signed in. Your list is ready to continue.');
  $(waiting&&!$('start').disabled?'start':'photos').focus();
 }catch(e){$('password').value='';say(e.message)}
};
$('logout').onclick=async()=>{lock();$('email').focus();await session.signOut();say('Signed out.')};
$('photos').onchange=e=>{const f=[...e.target.files];e.target.value='';choose(f)};
$('archive').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)chooseZip(f)};
$('start').onclick=()=>upload([...items]);
$('cancel').onclick=()=>run?.abort();
$('retry').onclick=async()=>{
 const signal=stop.signal,again=items.filter(i=>i.state==='failed');await Promise.all(again.map(check));
 if(!signal.aborted)upload(again.filter(i=>i.started));
};
$('clear').onclick=()=>{reset();say('');usage().catch(e=>say(e.message))};
// Deletes files without a record. One that has gained a record since it was listed is refused by Storage and
// skipped. Any other failure stops the run. The result is reported from a fresh count, not from the replies alone.
async function sweep(rows,signal){
 const gone=[];let skipped=0,failure=null;
 for(const {object_path:path} of rows){
  try{if(await store.discard(path,signal))gone.push(path);else skipped++}
  catch(e){if(signal.aborted)throw e;if(e.status===403)skipped++;else{failure=e;break}}
 }
 const u=await usage();if(!u)return;
 const listed=new Set((await store.leftovers(signal)).map(r=>r.object_path)),deleted=gone.filter(p=>!listed.has(p)).length;
 const files=n=>n+(n===1?' file':' files'),other=Math.max(0,u.leftover_files-listed.size);
 say(['Deleted '+files(deleted)+'.',skipped&&'Skipped '+files(skipped)+' now in use or already gone.',failure&&'Stopped early: '+failure.message+'.',
  u.leftover_files?files(u.leftover_files)+' without a record '+(u.leftover_files===1?'remains':'remain')+'.':'No files without a record remain.',
  listed.size&&files(listed.size)+' can be deleted by trying again.',other&&files(other)+' not added by this page must be removed in the storage dashboard.'].filter(Boolean).join(' '));
}
$('sweep').onclick=async()=>{
 const signal=stop.signal,button=$('sweep');button.disabled=true;
 try{
  const rows=await store.leftovers(signal);
  if(!rows.length)say('The remaining files were not added by this page. Remove them in the storage dashboard.');
  else if(confirm('Permanently delete '+rows.length+(rows.length===1?' file':' files')+' that no image record refers to?'))await sweep(rows,signal);
 }catch(e){if(!signal.aborted)say(e.message)}finally{button.disabled=false}
};
addEventListener('storage',guard);addEventListener('pageshow',guard);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')guard()});
addEventListener('beforeunload',e=>{if(run)e.preventDefault()});
render();enter().catch(e=>say(e.message));
})();
