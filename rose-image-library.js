(function(){'use strict';
const $=id=>document.getElementById(id),session=window.RoseAdminSession,links=window.RoseAlbumLinks,core=window.RoseImageIntake,cfg=window.ROSE_SUPABASE;
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n};
const say=s=>{$('status').textContent=links.hide(s)},mb=n=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB',date=t=>new Date(t).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
const people={amanda_alone:'Amanda alone',other_people:'Other people',child:'A child',unsure:'Unsure'},decision={pending:'Waiting',accepted:'Kept',rejected:'Set aside'},texts=['source','look','pose','setting','use'];
const size=24,referenceBucket='rose-executive-assets',referenceLimit=10485760,stopped=()=>new DOMException('Stopped','AbortError');
let current=null,owner='',mark=session.mark(),stop=new AbortController(),busy=false,offset=0,page={total:0,rows:[],ids:[]},overview={batches:[],references:[],tags:{},deleting:[]},offered=null,chosen=new Set(),known=new Map(),shown=null,thumbs=new Map(),largeUrl=null,watcher=null,loading=0,saved=null;

// The session is checked with the server, then reused until the stored one changes or nears its end.
async function getToken(force){
 const signal=stop.signal,s=session.read();
 if(!force&&current&&s?.access_token===current.access_token&&s.expires_at-Date.now()>60000)return s.access_token;
 const next=await session.ensure();if(signal.aborted)throw stopped();
 if(!next){lock();throw Error(session.problem()||'Your session ended. Sign in again.')}
 if(owner&&next.user_id!==owner){lock();throw Error('Another administrator signed in. Reload the page to continue.')}
 current=next;return next.access_token;
}
const store=window.RoseImageStorage.supabaseAdapter(cfg,getToken),rpc=(name,body)=>store.call(name,body,stop.signal);
// Thumbnails of the photos still listed are kept, so that saving a tag does not download them again.
function dropImages(keep=[]){watcher?.disconnect();for(const [id,u] of thumbs)if(!keep.some(r=>r.id===id)){URL.revokeObjectURL(u);thumbs.delete(id)}}
function dropLarge(){if(largeUrl)URL.revokeObjectURL(largeUrl);largeUrl=null;$('large').removeAttribute('src');$('large').hidden=true}
// Private photos and names leave the page whenever access does.
function lock(){
 stop.abort();stop=new AbortController();current=null;owner='';mark=session.mark();busy=false;offset=0;page={total:0,rows:[],ids:[]};overview={batches:[],references:[],tags:{},deleting:[]};offer(null);chosen=new Set();known=new Map();shown=null;saved=null;
 dropImages();dropLarge();for(const id of ['batches','grid','references'])$(id).replaceChildren();$('unfinished').hidden=true;for(const id of ['count','facts','tag-help','unfinished-text'])$(id).textContent='';
 for(const id of ['filters','tag-form','promote-form','reject-form'])$(id).reset();for(const t of texts)$('list-'+t).replaceChildren();for(const s of document.querySelectorAll('select[data-filter]'))if(!['subject','status','type'].includes(s.dataset.filter))s.replaceChildren();
 $('one').hidden=true;$('workspace').hidden=true;$('auth').hidden=false;$('retry').hidden=!session.read();$('mode').textContent='Sign in required';
}
async function enter(){
 const signal=stop.signal,s=await session.ensure();if(signal.aborted)return false;
 if(!s){lock();if(session.problem())say(session.problem());return false}
 current=s;owner=s.user_id;mark=session.mark();$('auth').hidden=true;$('workspace').hidden=false;$('mode').textContent='Private workspace';await refresh();return true;
}
// One action at a time. A failure is shown and nothing typed is lost.
async function perform(fn,done){
 if(busy)return;busy=true;const signal=stop.signal;say('Working…');
 try{const text=await fn();if(!signal.aborted)say(text||done||'Done.')}
 catch(e){if(!signal.aborted||$('workspace').hidden)say(e.name==='AbortError'?'Signed out.':e.message)}
 finally{if(!signal.aborted)busy=false}
}
const filters=()=>Object.fromEntries([...document.querySelectorAll('[data-filter]')].map(n=>[n.dataset.filter,n.type==='checkbox'?n.checked||'':n.value]).filter(([,v])=>v));
async function refresh(){
 const signal=stop.signal,mine=++loading,[next,all]=await Promise.all([rpc('browse',{p_filter:filters(),p_limit:size,p_offset:offset}),rpc('overview',{})]);
 if(signal.aborted)throw stopped();if(mine!==loading)return;
 if(offset&&!next.rows.length&&next.total){offset=Math.floor((next.total-1)/size)*size;return refresh()}
 page=next;overview=all;for(const [id] of known)if(!next.rows.some(r=>r.id===id)&&all.deleting.some(d=>d.id===id)){known.delete(id);chosen.delete(id)}
 for(const r of page.rows)known.set(r.id,r);render();
}
const picture=(id,box)=>{const img=el('img');img.alt='';img.src=thumbs.get(id);box.replaceChildren(img)};
// Thumbnails load only when scrolled into view. A stored preview is shown as it is; a stored original is
// downloaded and made small here. HEIC originals show only where the browser can open them.
async function thumb(row,box){
 const signal=stop.signal,mine=loading;
 try{const blob=await store.picture(row,signal),small=row.store==='external'?blob:await window.RoseImagePreview.jpeg(blob,{edge:320});if(signal.aborted||mine!==loading)return;thumbs.set(row.id,URL.createObjectURL(small));picture(row.id,box)}
 catch(e){if(!signal.aborted&&mine===loading)box.textContent=e.undecodable?core.EXT[row.media_type].toUpperCase()+' photo. This browser cannot show it; open this page in Safari.':e.message}
}
function options(select,first,values){const v=select.value;select.replaceChildren(new Option(first,''),...values.map(([value,text])=>new Option(text,value)));select.value=values.some(([x])=>x===v)?v:''}
function render(){
 dropImages(page.rows);const names=overview.batches.map(b=>[b.id,(b.label||'Import without a list')+' · '+date(b.created_at)]);
 options(document.querySelector('[data-filter=batch]'),'Any',names);
 for(const t of texts){const v=overview.tags?.[t]||[];options(document.querySelector('[data-filter='+t+']'),'Any',v.map(x=>[x,x]));$('list-'+t).replaceChildren(...v.map(x=>new Option(x,x)))}
 $('batches').replaceChildren(...overview.batches.map(batchRow));if(!overview.batches.length)$('batches').append(el('p','No photos imported yet.','muted'));
 watcher=new IntersectionObserver(seen=>{for(const s of seen)if(s.isIntersecting){watcher.unobserve(s.target);thumb(s.target.row,s.target)}},{rootMargin:'200px'});
 $('grid').replaceChildren(...page.rows.map(card));
 $('count').textContent=page.total?(offset+1)+' to '+(offset+page.rows.length)+' of '+page.total+' photos, newest first.':'No photos match.';
 $('previous').disabled=!offset;$('next').disabled=offset+size>=page.total;$('select-all').disabled=!page.total;$('select-all').textContent=page.total>500?'Select first 500 matching':'Select all matching';
 const half=overview.deleting;$('unfinished').hidden=!half.length;$('unfinished-text').textContent=half.length?'Stopped before every private file was deleted: '+half.slice(0,5).map(d=>d.name+(d.preview_only?' (only its picture)':'')).join(', ')+(half.length>5?' and '+(half.length-5)+' more':'')+'.':'';
 $('references').replaceChildren(...overview.references.map(referenceRow));if(!overview.references.length)$('references').append(el('p','None yet.','muted'));
 selection();
}
function batchRow(b){
 const row=el('article','','item batch'),show=el('button','Show photos','secondary'),aside=b.aside||[],lost=b.found==null?0:b.found-b.saved-b.duplicates-aside.length-b.deleted;show.type='button';
 show.onclick=()=>{$('filters').reset();document.querySelector('[data-filter=batch]').value=b.id;offset=0;perform(refresh,'Showing one import.').then(()=>$('photos-title').focus())};
 row.append(el('strong',b.label||'Import without a list'),el('p',[date(b.created_at),b.found!=null&&b.found+(b.found===1?' file':' files'),b.saved+' saved',b.duplicates+(b.duplicates===1?' duplicate':' duplicates'),aside.length+' set aside',b.deleted>0&&b.deleted+' deleted',lost>0&&lost+' not saved'].filter(Boolean).join(' · '),'muted'));
 if(aside.length){const d=el('details'),ul=el('ul');d.append(el('summary','Videos and files left out'));for(const a of aside)ul.append(el('li',a.name+' · '+(a.reason||'')));d.append(ul);row.append(d)}
 row.append(show);return row;
}
function card(r){
 const box=el('article','','photo'),label=el('label'),input=el('input'),frame=el('span',r.store==='none'?'No picture kept':'Loading','thumb');input.type='checkbox';input.checked=chosen.has(r.id);box.dataset.id=r.id;
 input.onchange=()=>{input.checked?chosen.add(r.id):chosen.delete(r.id);selection()};if(r.store!=='none')if(thumbs.has(r.id))picture(r.id,frame);else{frame.row=r;watcher.observe(frame)}
 label.append(frame,input,document.createTextNode(r.original_name));box.append(label,el('p',[core.EXT[r.media_type].toUpperCase(),mb(r.byte_size),date(r.created_at),r.batch].filter(Boolean).join(' · '),'muted'));
 box.append(el('span',people[r.subject]||'Not marked yet','pill'+(r.subject==='amanda_alone'?' good':' warning')));if(r.status==='rejected')box.append(el('span','Set aside','pill warning'));
 for(const k of r.reference)box.append(el('span',k==='likeness'?'Likeness reference':'Pose reference','pill good'));
 if(r.duplicates.length)box.append(el('p','Also imported as '+r.duplicates.slice(0,3).map(d=>d.name+' in '+d.batch).join(', ')+(r.duplicates.length>3?' and '+(r.duplicates.length-3)+' more':'')+'. Stored once.','muted'));
 const tags=texts.filter(t=>r[t]).map(t=>r[t]);if(tags.length)box.append(el('p',tags.join(' · '),'muted'));return box;
}
const formValues=()=>Object.fromEntries(['subject','permission',...texts].map(k=>[k,$('tag-form').elements[k].value.trim()]));
// One photo: the form shows its tags and saves what was changed. Several: only filled fields are applied to all.
function selection(){
 for(const n of $('grid').children)n.classList.toggle('chosen',chosen.has(n.dataset.id));for(const i of $('grid').querySelectorAll('input'))i.checked=chosen.has(i.closest('.photo').dataset.id);
 const n=chosen.size,one=n===1?known.get([...chosen][0]):null,key=[...chosen].sort().join(),f=$('tag-form').elements,changed=key!==saved?.key;
 $('tag-title').textContent=n?'Tags for '+n+(n===1?' photo':' photos'):'Tags';$('tag-help').textContent=!n?'Select one or more photos above.':one?'':'Only the fields you fill in are changed, on every selected photo.';
 for(const x of $('tag-form').elements)x.disabled=!n;$('select-none').disabled=!n;$('remove').hidden=!n;$('delete-preview').hidden=![...chosen].some(id=>known.get(id)?.store!=='none');$('delete').textContent=n>1?'Delete '+n+' photos permanently':'Delete this photo permanently';
 if(offered&&offered.key!==key)offer(null);
 // Never overwrite something typed for the same selection.
 if(changed||JSON.stringify(formValues())===JSON.stringify(saved.values)){
  const v=f.subject.value;f.subject.replaceChildren(...(one?[['','Not marked yet']]:[['','No change']]).concat(Object.entries(people)).map(([value,text])=>new Option(text,value)));f.subject.value=changed?'':v;
  for(const k of ['subject','permission',...texts])f[k].value=one?one[k]||'':'';saved={key,values:formValues()};
 }
 if(one?.id!==shown?.id){dropLarge();$('promote-form').reset();$('reject-form').reset();if(one)large(one)}
 shown=one;$('one').hidden=!one;if(!one)return;
 $('facts').textContent=[one.original_name,core.EXT[one.media_type].toUpperCase()+' '+mb(one.byte_size),{external:'Only a preview is stored here',website:'The unchanged original is stored here',none:'No picture is stored here, only its details'}[one.store],one.batch_note,one.review_note&&'Decision: '+one.review_note].filter(Boolean).map(x=>links.hide(x)).join(' · ');
 $('download').hidden=one.store!=='website';$('reject-form').hidden=one.status!=='pending';$('original-row').hidden=one.store==='website';$('promote-form').elements.original.required=one.store!=='website';
 const why=one.status==='rejected'?'This photo was set aside, so it cannot be a reference.':one.subject!=='amanda_alone'?'Not possible: only a photo marked "Amanda alone" can be a reference.':(one.permission||'').length<20?'Not possible yet: save the written permission above first, in at least 20 characters.':'';
 $('blocked').textContent=why||'A private copy is added to the references in Creative Production, with the source and permission above. The original is not changed.';for(const x of $('promote-form').elements)x.disabled=!!why;
}
async function large(row){
 if(row.store==='none')return;
 const signal=stop.signal;
 try{const blob=await store.picture(row,signal),view=row.store==='external'?blob:await window.RoseImagePreview.jpeg(blob,{edge:1600});if(signal.aborted||shown?.id!==row.id)return;largeUrl=URL.createObjectURL(view);$('large').src=largeUrl;$('large').hidden=false}
 catch(e){if(!signal.aborted&&shown?.id===row.id)say(e.message)}
}
// Deleting: the database marks the photos and names their files, this page deletes the files through Storage, and the
// database then removes the records. Stopped anywhere, the rest is listed on the page and can be finished later.
async function remove(ids,previewOnly){
 const signal=stop.signal;let failed='';
 let d=await store.remove(ids,previewOnly,signal);
 try{
  let n=0;for(const f of d.files){
   say('Deleting file '+(++n)+' of '+d.files.length+'…');
   if(f.bucket===referenceBucket)await send(f.path,'DELETE',null,null,signal);else await store.discard(f.path,signal);
  }
  if(d.files.length)d=await store.remove(ids,previewOnly,signal);
 }catch(e){if(signal.aborted)throw e;failed=e.message}
 for(const id of ids){if(!previewOnly){chosen.delete(id);known.delete(id)}else if(known.has(id))known.get(id).store='none';if(thumbs.has(id)){URL.revokeObjectURL(thumbs.get(id));thumbs.delete(id)}}
 offer(null);saved=null;shown=null;dropLarge();await refresh();
 if(d.left)throw Error((failed||'Storage did not delete every file')+'. The deletion is not finished. Use Finish deletion at the top of the page.');
}
const stored=ids=>ids.filter(id=>known.get(id)?.store!=='none'),count=(n,one,many)=>n+' '+(n===1?one:many);
// Whether only previews are at stake, or perhaps the unchanged originals.
const onlyPreviews=ids=>ids.every(id=>['external','none'].includes(known.get(id)?.store));
const spare=ids=>'It cannot be undone. Your own originals in Google Drive, iCloud or on your devices are not touched.'+(onlyPreviews(ids)?'':' For some of these the website may hold the unchanged original. That copy is deleted too, so make sure you have your own.');
function offer(ids,text){offered=ids?{ids,key:[...chosen].sort().join()}:null;$('offer').hidden=!ids;$('offer-text').textContent=text||''}
// The original from storage, or the file chosen by the person. Either must have the recorded checksum.
async function original(row,picked,signal){
 const blob=await store.original(row,signal)||picked;if(!blob)throw Error('Choose the original file.');
 const meta=await core.inspect(blob);if(meta.sha256!==row.sha256)throw Error(row.store==='website'?'The stored file does not match its recorded checksum. Nothing was used.':'This is not the same file. Choose the unchanged original, not an edited or converted copy.');
 return blob;
}
async function send(path,method,body,type,signal){
 for(let force=false;;force=true){
  const token=await getToken(force),r=await fetch(cfg.url+'/storage/v1/object/'+referenceBucket+'/'+path,{method,body,signal,cache:'no-store',headers:{apikey:cfg.key,Authorization:'Bearer '+token,...(type?{'Content-Type':type,'x-upsert':'false'}:{})}}).catch(e=>{if(signal.aborted)throw stopped();throw Error('Connection interrupted')});
  if(r.ok)return;const d=await r.json().catch(()=>null),status=Number(d?.statusCode)||r.status;if(!force&&(status===401||/jwt|exp\b/i.test(d?.message||'')))continue;
  if(method==='DELETE'&&status===404)return;throw Error('Storage refused the request ('+status+')');
 }
}
// JPEG, PNG and WebP are copied unchanged. The reference store takes neither HEIC nor files over 10 MB, so those
// become a large JPEG. The file is sent first; if it is then refused, it is deleted again.
async function promote(row,kind,picked){
 const signal=stop.signal,source=await original(row,picked,signal),convert=['image/heic','image/heif'].includes(row.media_type)||row.byte_size>referenceLimit;
 const copy=convert?await window.RoseImagePreview.jpeg(source,{edge:3000,quality:.92,limit:referenceLimit}):source,type=convert?'image/jpeg':row.media_type,path='references/'+crypto.randomUUID()+'.'+type.split('/')[1];
 if(signal.aborted)throw stopped();
 await send(path,'POST',copy,type,signal);const register=()=>rpc('promote',{p_image:row.id,p_kind:kind,p_path:path});
 try{await register().catch(e=>{if(e.retry)return register();throw e})}
 catch(e){
  if(signal.aborted||e.retry)throw e.retry?Error('It is not confirmed that the reference was saved. Refresh the page and look under References before trying again.'):e;
  const left=await send(path,'DELETE',null,null,signal).then(()=>'',()=>' An unused private copy remains in storage: '+path);throw Error(e.message+'.'+left);
 }
 await refresh();return 'Private reference created.'+(convert?' It is a JPEG copy, because this format or size cannot be stored as a reference.':'')+' Choose it in Creative Production.';
}
function referenceRow(r){
 const row=el('article','','item'),head=el('div','','itemhead'),live=r.uses.filter(u=>u.live);head.append(el('strong',(r.kind==='likeness'?'Likeness':'Pose')+' · '+r.name),el('span',r.removed_at?'Removed':'In use','pill'+(r.removed_at?'':' good')));
 row.append(head,el('p','Added '+date(r.created_at)+'. Permission: '+links.hide(r.permission)+(r.converted?' · JPEG copy':''),'muted'));
 if(r.uses.length)row.append(el('p','Used for: '+r.uses.map(u=>u.name+(u.live?' (live)':'')).join(', '),'muted'));
 if(r.removed_at){
  row.append(el('p','Removed '+date(r.removed_at)+': '+links.hide(r.removed_reason),'muted'));
  if(r.file_kept){const b=el('button','Delete the leftover file','secondary');b.type='button';b.onclick=()=>perform(async()=>{await send(r.file_path,'DELETE',null,null,stop.signal);await refresh()},'File deleted.');row.append(el('p','Its private file could not be deleted yet.','pill warning'),b)}
  return row;
 }
 const form=el('form'),label=el('label','Reason for removing'),reason=el('input'),button=el('button','Remove reference','secondary');reason.required=true;reason.minLength=10;reason.maxLength=500;reason.placeholder='Permission withdrawn, better photo chosen';label.append(reason);form.append(label);
 if(live.length){const c=el('label','','exec-check'),i=el('input');i.type='checkbox';i.required=true;c.append(i,document.createTextNode(' Take down from the website: '+live.map(u=>u.name).join(', ')));form.append(c)}
 form.append(button);
 form.onsubmit=e=>{e.preventDefault();perform(async()=>{
  links.refuse(reason.value);const signal=stop.signal;let d;
  try{d=await rpc('reference_remove',{p_reference:r.id,p_reason:reason.value.trim(),p_live:live.map(u=>u.campaign_id)})}catch(e){if(!signal.aborted)await refresh().catch(()=>{});throw e}
  const left=await send(d.file_path,'DELETE',null,null,signal).then(()=>'',()=>' Its private file could not be deleted yet; delete it from the list below.');await refresh();
  return 'Reference removed.'+(d.taken_down?' '+d.taken_down+(d.taken_down===1?' campaign was':' campaigns were')+' taken down. Delete the public '+(d.taken_down===1?'file':'files')+' in Executive Command Center.':'')+left;
 })};row.append(form);return row;
}

$('login').onsubmit=e=>{e.preventDefault();perform(async()=>{try{await session.signIn($('email').value,$('password').value)}finally{$('password').value=''}busy=false;if(await enter()){$('photos-title').focus();return 'Signed in.'}return session.problem()||'Sign in required.'})};
$('retry').onclick=()=>perform(async()=>await enter()?'Ready.':session.problem()||'Sign in required.');
$('logout').onclick=async()=>{lock();$('email').focus();await session.signOut();mark=session.mark();$('retry').hidden=true;say('Signed out.')};
// Locking the page also resets the filters, and must not load anything.
$('filters').onchange=()=>{if(!owner)return;offset=0;refresh().catch(e=>{if(e.name!=='AbortError')say(e.message)})};
$('filters').onreset=()=>setTimeout(()=>$('filters').onchange());$('filters').onsubmit=e=>e.preventDefault();
const move=by=>()=>{offset=Math.max(0,offset+by);perform(refresh,'Page loaded.').then(()=>$('photos-title').focus())};$('previous').onclick=move(-size);$('next').onclick=move(size);
$('select-all').onclick=()=>{chosen=new Set(page.ids);selection();say(chosen.size+' selected.')};$('select-none').onclick=()=>{chosen=new Set();selection();say('Nothing selected.')};
$('tag-form').onsubmit=e=>{e.preventDefault();const ids=[...chosen],now=formValues(),before=saved.values,change=Object.fromEntries(Object.entries(now).filter(([k,v])=>v!==before[k]));if(!ids.length)return;
 if(!Object.keys(change).length)return say('Nothing to save.');
 if(ids.length>1&&change.subject==='amanda_alone'&&!confirm('Mark all '+ids.length+' photos as "Amanda alone"? Do this only if you looked at every one.'))return;
 perform(async()=>{links.refuse(...Object.values(change));const n=await rpc('tag',{p_ids:ids,p_tags:change});saved=null;await refresh();const left=stored(ids);
 // Offered, never automatic: a picture of a child or of other people need not stay here to keep the record.
 if(['child','other_people'].includes(change.subject)&&left.length){offer(left,'You marked '+(change.subject==='child'?'a child':'other people')+'. Delete the stored '+(left.length===1?'picture':'pictures')+' of '+count(left.length,'photo','photos')+' now? The record and tags stay. '+spare(left));$('offer-text').focus()}
 return 'Saved on '+n+(n===1?' photo.':' photos.')})};
$('offer-no').onclick=()=>{offer(null);$('tag-title').focus();say('The picture stays.')};
$('offer-yes').onclick=()=>{const ids=offered.ids;perform(()=>remove(ids,true),'Stored picture deleted. The record and tags stay.').then(()=>$('tag-title').focus())};
$('delete-preview').onclick=()=>{const ids=stored([...chosen]);if(!confirm('Delete the stored '+(ids.length===1?'picture':'pictures')+' of '+count(ids.length,'photo','photos')+'? The record and tags stay. '+spare(ids)))return;perform(()=>remove(ids,true),'Stored picture deleted. The record and tags stay.')};
$('delete').onclick=()=>{const ids=[...chosen];if(!confirm('Permanently delete '+count(ids.length,'photo','photos')+' from this library, with the stored picture and all tags? '+spare(ids)+' Only a checksum, your account and the time are kept, so that a later import asks before bringing '+(ids.length===1?'it':'them')+' back.'))return;perform(()=>remove(ids,false),count(ids.length,'photo','photos')+' deleted.').then(()=>$('photos-title').focus())};
$('finish').onclick=()=>perform(async()=>{const half=overview.deleting;for(const only of [false,true]){const ids=half.filter(d=>d.preview_only===only).map(d=>d.id);for(let n=0;n<ids.length;n+=500)await remove(ids.slice(n,n+500),only)}},'Deletion finished.').then(()=>$('photos-title').focus());
$('reject-form').onsubmit=e=>{e.preventDefault();const row=shown,note=e.currentTarget.elements.note.value.trim();perform(async()=>{links.refuse(note);await rpc('review',{p_id:row.id,p_status:'rejected',p_note:note});await refresh();return 'Set aside. The photo is kept privately.'})};
$('promote-form').onsubmit=e=>{e.preventDefault();const row=shown,f=e.currentTarget;perform(async()=>{const text=await promote(row,f.elements.kind.value,f.elements.original.files[0]);f.reset();return text})};
$('download').onclick=()=>{const row=shown;perform(async()=>{const blob=await original(row,null,stop.signal),u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download=row.original_name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000)},'Downloaded.')};
// Another tab signed out or in, or the page came back from the background.
session.watch(()=>{const s=session.read();if(!owner)return;if(!s||session.mark()!==mark){lock();say('Signed out.')}else if(s.access_token!==current?.access_token)getToken(true).catch(e=>say(e.message))});
lock();$('auth').hidden=true;$('mode').textContent='Checking access';perform(async()=>{busy=false;return await enter()?'Ready.':session.problem()||'Sign in to continue.'});
})();
