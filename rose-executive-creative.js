(function(){
'use strict';
const $=id=>document.getElementById(id),cfg=window.ROSE_SUPABASE,session=window.RoseAdminSession,links=window.RoseAlbumLinks,next=window.RoseCampaignNext;
const bucket='rose-executive-assets', allowed={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};
// people: the database knows who is shown and allows corrections (database/executive_artwork_people.sql).
let token='',campaigns=[],assets=[],tasks=[],gates=null,people=false,busy=false,view=null,viewUrl=null,viewRevision=0;
const el=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value||'';if(cls)n.className=cls;return n};
const chosen=()=>campaigns.find(c=>c.id===$('campaign').value), pathFor=p=>p.split('/').map(encodeURIComponent).join('/');
const {stale}=next,taskFor=(c,kind)=>tasks.find(t=>t.campaign_id===c.id&&t.kind===kind),attached=(a,c)=>{const t=taskFor(c,'image');return t?.status==='done'&&t.output?.asset_id===a.id};
// No status means the network failed; 5xx may still have been applied. Either can be retried safely.
const uncertain=e=>!e.stopped&&(!e.status||e.status>=500||e.status===408||e.status===429);
// The token was refused, so nothing is known to be wrong with the file or its details.
const tokenRefused=e=>e.status===401||/jwt|claim timestamp/i.test(e.message);
const locked=()=>session.problem()||'Sign in required';
// Words for a recorded type come from the import form, so both always say the same. No type is assumed.
const picked=name=>document.querySelector('input[name="'+name+'"]:checked')?.value||'';
const typeWords=type=>[...document.querySelectorAll('input[name="image-type"]')].find(i=>i.value===type)?.parentNode.textContent.trim()||'';
const steps=[['creative','Creative brief'],['copy','Draft caption'],['affiliate','ShopMy link'],['image','Reviewed artwork'],['quality','Combined quality review'],['distribution','Website publication']];
const step=(c,kind)=>next.explain(kind,{campaign:c,tasks,assets,gate:gateFor(c)});
// Stored task results can outlive the evidence they were based on. Only the live database answer counts as
// reviewed or ready; without one (an older database or a failed check) the result is shown as unverified.
const gateFor=c=>gates?.get(c.id),changed=g=>!!g?.missing?.some(m=>m==='product'||m==='campaign');
const confirmed=(kind,c)=>kind==='quality'?gateFor(c)?.approved===true:kind==='distribution'?gateFor(c)?.publication?.state==='live':true;
const unverifiedNote=(c,kind)=>{const g=gateFor(c);return kind==='distribution'&&g?.ready===true?'It was published before, but it is not confirmed as showing on the website now.':!g||g.state==='unknown'?'Live readiness could not be verified, so the stored result is not shown as done.':changed(g)?'The product changed or the campaign was closed after this was recorded.':g.state==='on_hold'?'Approved, but an administrator is holding this campaign.':g.missing?.includes('product_unavailable')?next.unavailable:'The stored result does not match the current evidence. A new combined review is needed.'};
function nextFor(c){
 const g=gateFor(c),kind=steps.find(([k])=>taskFor(c,k)?.status!=='done'||!confirmed(k,c)||step(c,k).state!=='done')?.[0];
 if(!kind)return 'Nothing. This campaign is live on the website. Social posting is not built.';
 if(changed(g))return 'The product changed or the campaign was closed. Press “Assign to executive again” in Executive Command Center, then add the artwork and ShopMy link again.';
 if(taskFor(c,kind)?.status==='done'&&!confirmed(kind,c))return unverifiedNote(c,kind)+' Check it in Executive Command Center.';
 return step(c,kind).text;
}
let pendingUpload=null,leftovers=[];
// Every lock or sign-out starts a new epoch: running requests are aborted and late replies are ignored.
let epoch=0,live=new AbortController(),owner='',signOutMark=session.mark(),selected={},draftReview=null,gone=null;
const stopped=()=>Object.assign(Error('Stopped'),{stopped:true}),alive=mine=>{if(mine!==epoch)throw stopped()};
// #status is the only announced message. #note repeats it visually next to the control that was used.
const note=el('p','','note');note.id='note';note.setAttribute('aria-hidden','true');note.hidden=true;
function spot(anchor){note.hidden=!anchor;$('status').classList.toggle('visually-hidden',!!anchor);if(anchor)anchor.after(note)}
function say(message){
 message=links.hide(message);
 $('status').textContent=message;note.textContent=message;
 if(!note.hidden&&!note.offsetParent)spot(null);
 if(message&&message!=='Working…')(note.hidden?$('status'):note).scrollIntoView({block:'nearest'});
}
async function request(path,method='GET',body,contentType){
 const mine=epoch;
 if(!token)throw Error('Administrator session required');
 const abort=new AbortController(),stop=()=>abort.abort(),timer=setTimeout(stop,body instanceof Blob?300000:30000);
 live.signal.addEventListener('abort',stop);
 try{
  const r=await fetch(cfg.url+path,{method,cache:'no-store',signal:abort.signal,headers:{apikey:cfg.key,Authorization:'Bearer '+token,...(contentType?{'Content-Type':contentType}:{}),...(contentType&&contentType!=='application/json'?{'x-upsert':'false'}:{})},body});
  if(!r.ok){const d=await r.json().catch(()=>null);const e=Error(d?.message||d?.error||'Request failed ('+r.status+')');e.status=Number(d?.statusCode)||r.status;e.duplicate=e.status===409||d?.error==='Duplicate';throw e}
  // Read the body inside the timeout so a stalled reply cannot hang the page.
  const data=await (r.headers.get('content-type')?.includes('json')?r.json():r.blob());alive(mine);return data;
 }catch(e){alive(mine);throw e}
 finally{clearTimeout(timer);live.signal.removeEventListener('abort',stop)}
}
const rest=path=>request('/rest/v1/'+path);
const rpc=(name,body)=>request('/rest/v1/rpc/rose_exec_'+name,'POST',JSON.stringify(body),'application/json');
function clearLists(){for(const id of ['campaign','likeness','brief','handoff','references','artwork'])$(id).replaceChildren();$('next-step').textContent=''}
function resetForms(){for(const id of ['reference-form','image-form','affiliate-form'])$(id).reset();draftReview=null;gone=null;selected={};pendingUpload=null;leftovers=[]}
// Private data leaves the page on every lock. Typed entries survive an outage or expiry, not a sign-out.
function lock(){
 epoch++;live.abort();live=new AbortController();busy=false;token='';
 if(campaigns.length)selected={campaign:$('campaign').value,name:chosen()?.product?.name,likeness:$('likeness').value};
 clearView();campaigns=[];assets=[];tasks=[];gates=null;clearLists();spot(null);
 const signedOut=session.mark()!==signOutMark;
 if(signedOut){signOutMark=session.mark();owner='';resetForms()}
 $('workspace').hidden=true;$('auth').hidden=false;$('retry').hidden=!session.read();$('mode').textContent='Sign in required';
 return signedOut;
}
function unlock(s){
 if(owner&&owner!==s.user_id){lock();resetForms()}
 owner=s.user_id;signOutMark=session.mark();token=s.access_token;
 $('auth').hidden=true;$('workspace').hidden=false;$('retry').hidden=true;$('mode').textContent='Private workspace';
}
// True: verified. False: locked. Null: the page was locked or signed out meanwhile, so this answer is void.
async function authorize(){const mine=epoch;let s=null;try{s=await session.ensure()}catch{}if(mine!==epoch)return null;if(!s||session.read()?.access_token!==s.access_token){lock();return false}unlock(s);return true}
async function enter(){let ok;do ok=await authorize();while(ok===null);if(!ok)throw Error(locked())}
// Another tab changed the session, or the page came back from the background.
async function recheck(){
 if(!session.read()){if(token)say(lock()?'Signed out.':'Session ended. Sign in again; your entries are kept.');return}
 // Signed out and replaced before this page noticed: hide the old view before checking the new session.
 if(token&&session.mark()!==signOutMark){lock();say('Signed out in another tab.')}
 const mine=epoch,before=token,previousOwner=owner,s=await session.ensure().catch(()=>null);if(mine!==epoch)return;
 if(!s){if(!session.read()&&token)say(lock()?'Signed out.':'Session ended. Sign in again; your entries are kept.');return}
 if(session.read()?.access_token!==s.access_token)return;
 unlock(s);if(!before||previousOwner!==owner)await refresh().then(notice=>say('Signed in.'+notice),e=>{if(!e.stopped)say(e.message)});
}
function clearView(){viewRevision++;if(viewUrl)URL.revokeObjectURL(viewUrl);viewUrl=null;view=null;$('preview').removeAttribute('src');$('preview-note').textContent='';$('viewer').hidden=true;for(const id of ['attach-form','type-form']){$(id).hidden=true;$(id).reset()}$('likeness-fix').replaceChildren();$('reference-use').hidden=true;for(const id of ['attach-block','reference-now','type-now'])$(id).textContent=''}
function showReview(){
 const c=chosen(),a=view?.asset,art=a?.kind==='campaign_image',words=typeWords(a?.image_type),why=art?next.artworkProblem(a,assets):'';
 const task=c&&art?taskFor(c,'image'):null,retry=task&&attached(a,c)&&!next.readable(task.output?.evidence);
 const mine=art&&c?.id===a.campaign_id&&!stale(a,c)&&(!attached(a,c)||retry);
 $('type-form').hidden=!a||!art&&!people;$('fix-more').hidden=!people;$('fix-type').hidden=$('fix-type').disabled=!art;$('fix-people').hidden=$('fix-people').disabled=!art||!people;
 $('type-now').textContent=!art?'':'Image type: '+(words||'not recorded. This image cannot be attached or published until it is.');
 $('fix-warning').textContent=people?(art?'Saving a correction cancels the approval of this campaign. ':'Saving a correction cancels the approval of every campaign that uses this reference. ')+'If one is live on the website, you are asked first. The old value stays in the activity log.':'Correcting a recorded type cancels the approval and takes a published campaign off the product page; the image must then be attached and reviewed again.';
 $('fix-save').textContent=people?'Save corrections':'Save image type';
 const ref=!!a&&!art&&people;$('reference-use').hidden=!ref;
 if(ref){const n=assets.filter(x=>x.reference_id===a.id).length;$('reference-now').textContent=(a.disabled_at?'Disabled for new use since '+new Date(a.disabled_at).toLocaleString()+'.':'New artwork may use this reference.')+' '+n+' saved artwork record'+(n===1?' uses':'s use')+' it and keep'+(n===1?'s':'')+' it when it is disabled. To withdraw it there too, open that artwork and unlink or replace the reference.';$('reference-toggle').textContent=a.disabled_at?'Allow new use again':'Disable for new use'}
 $('attach-block').textContent=mine&&why?'It cannot be attached yet. '+why:'';
 $('attach-form').hidden=!(mine&&!why);
}
// The form shows what is recorded now, so only a real change is sent.
function fillFix(){
 const a=view.asset;$('fix-note').value=a.source_note||'';
 for(const [name,value] of [['type-fix',people?a.image_type:''],['people-fix',a.people]])for(const i of document.querySelectorAll('input[name="'+name+'"]'))i.checked=i.value===value;
 const list=assets.filter(r=>r.kind==='likeness'&&(!r.disabled_at||r.id===a.reference_id));
 $('likeness-fix').replaceChildren(new Option('No reference linked',''),...list.map(refOption));$('likeness-fix').value=a.reference_id||'';fixPeople();
}
const fixPeople=()=>{$('likeness-fix-row').hidden=picked('people-fix')==='none'};
const refOption=a=>new Option(links.hide(a.source_note).slice(0,60)+(a.disabled_at?' (disabled for new use)':''),a.id);
// Which fields the import form needs depends on who is shown.
function showPeople(){
 const shown=picked('people');
 $('likeness-row').hidden=shown!=='amanda';$('likeness').required=shown==='amanda';
 const none=!people&&shown==='none',other=shown==='other',unsaved=$('likeness').options.length<2&&(shown==='amanda'||!people);
 $('people-note').textContent=other?'Artwork that shows anyone other than Amanda cannot be used here.':none?'Artwork without a person is not available yet: it needs a database update that has not been applied. Nothing was uploaded.':unsaved&&chosen()?'Save an authorized likeness reference in the private reference library first.':'';
 $('image-form').querySelector('button').disabled=!chosen()||none||other||unsaved;
}
function fileDownload(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function assetCard(a){
 const row=el('article','','item'),art=a.kind==='campaign_image',line=(text,cls='muted')=>row.append(el('p',text,cls));
 row.append(el('strong',a.kind.replaceAll('_',' ')));line(links.hide(a.source_note));line(new Date(a.created_at).toLocaleString());
 if(art){
  if(typeWords(a.image_type))line('Image type: '+typeWords(a.image_type));else line('Image type not recorded. View the image to record it.','pill warning');
  const r=assets.find(x=>x.id===a.reference_id);
  if(people)line('People: '+(next.people[a.people]||'not recorded, so a likeness reference is required')+(a.people==='none'?'.':'. Likeness reference: '+(r?links.hide(r.source_note).slice(0,60)+(r.disabled_at?' (disabled for new use)':''):'none linked')+'.'));
 }else if(a.disabled_at)line('Disabled for new use','pill warning');
 const b=el('button','View private image','secondary');b.type='button';b.onclick=()=>perform(()=>openAsset(a),b,false);row.append(b);return row;
}
function render(){
 const c=chosen(),refs=assets.filter(a=>a.kind!=='campaign_image');
 $('references').replaceChildren(...refs.map(assetCard));if(!refs.length)$('references').append(el('p','No authorized references saved.','muted'));
 const previous=$('likeness').value||selected.likeness;const likeness=refs.filter(a=>a.kind==='likeness'&&!a.disabled_at);
 $('likeness').replaceChildren(new Option(likeness.length?'Choose authorized likeness':'No likeness references saved',''),...likeness.map(refOption));if(likeness.some(a=>a.id===previous))$('likeness').value=previous;
 showReview();$('brief').replaceChildren();$('handoff').replaceChildren();$('next-step').textContent='';$('artwork').replaceChildren();
 for(const id of ['packet','image-form','affiliate-form']){const n=$(id);if(n.tagName==='FORM')for(const b of n.querySelectorAll('button'))b.disabled=!c;else n.disabled=!c}
 showPeople();
 if(!c){$('brief').append(el('p','No active campaign selected. Assign a product in Executive Command Center.','muted'));return}
 const creative=tasks.find(t=>t.campaign_id===c.id&&t.kind==='creative');
 $('brief').append(el('strong',c.product?.name||c.id),el('p','Image: '+next.words[step(c,'image').state].toLowerCase()+' · ShopMy: '+next.words[step(c,'affiliate').state].toLowerCase(),'muted'));
 if(String(c.product?.url||'').startsWith('https://')&&!links.has(c.product.url)){const a=el('a','Open exact product');a.href=c.product.url;a.target='_blank';a.rel='noopener noreferrer';$('brief').append(a)}
 for(const [kind,label] of steps){const t=taskFor(c,kind),recorded=t?.status==='done',now=step(c,kind),current=recorded&&confirmed(kind,c),done=current&&now.state==='done',li=el('li'),head=el('div','','itemhead');head.append(el('strong',label),el('span',done?(kind==='distribution'?'Live on website':'Done'):recorded&&!current?(gateFor(c)&&gateFor(c).state!=='unknown'?'Not current':'Unverified'):next.words[now.state],'pill '+(done?'good':'warning')));li.append(head);if(!done)li.append(el('p',recorded&&!current?unverifiedNote(c,kind):now.text,'muted'));$('handoff').append(li)}
 $('next-step').textContent='Next: '+nextFor(c);
 if(Array.isArray(creative?.output?.shots)){const ul=el('ul');creative.output.shots.forEach(s=>ul.append(el('li',links.hide(String(s)))));$('brief').append(ul)}
 const outputs=assets.filter(a=>a.campaign_id===c.id);for(const a of outputs){const row=assetCard(a);if(stale(a,c))row.append(el('p','Stale product revision — cannot attach. Import artwork made for the current product.','muted'));else if(attached(a,c))row.append(el('span','Reviewed and attached','pill good'));else row.append(el('span','Imported, not attached yet','pill warning'));$('artwork').append(row)}
 if(!outputs.length)$('artwork').append(el('p','No imported artwork yet.','muted'));
}
async function refresh(){
 const mine=epoch;
 const [nextCampaigns,nextAssets]=await Promise.all([rest('rose_exec_campaigns?select=*&status=neq.archived&order=created_at.desc&limit=100'),rest('rose_exec_assets?select=*&order=created_at.desc&limit=500')]);
 const ids=nextCampaigns.map(c=>c.id),nextTasks=ids.length?await rest('rose_exec_tasks?select=*&campaign_id=in.('+ids.join(',')+')&limit=600'):[];
 const nextGates=ids.length?await rpc('publication_queue',{p_campaigns:ids}).then(rows=>new Map((rows||[]).map(g=>[g.campaign_id,g])),e=>{if(e.stopped)throw e;return null}):null;
 // Records name everyone who can be shown once the database update is applied. Without any record, ask for the column.
 const nextPeople=nextAssets.length?'people' in nextAssets[0]:await rest('rose_exec_assets?select=people&limit=1').then(()=>true,e=>{if(e.stopped||!/people.* does not exist/i.test(e.message))throw e;return false});
 alive(mine);people=nextPeople;const previous=$('campaign').value||selected.campaign;const name=chosen()?.product?.name||selected.name;campaigns=nextCampaigns;assets=nextAssets;tasks=nextTasks;gates=nextGates;
 const has=id=>campaigns.some(c=>c.id===id),lost=previous&&!has(previous),entries=['image-note','affiliate-url','affiliate-note'].some(id=>$(id).value)||$('image-file').files.length||picked('image-type')||picked('people')||$('affiliate-confirm').checked;
 $('campaign').replaceChildren(new Option(campaigns.length?'Choose campaign':'No active campaigns',''),...campaigns.map(c=>new Option(c.product?.name||c.id,c.id)));
 // Never move typed entries to a different campaign when the selected one has gone.
 $('campaign').value=previous?(lost?'':previous):gone?(has(gone.id)?gone.id:''):(campaigns[0]?.id||'');
 if(lost&&entries)gone={id:previous,name:name||'The selected campaign'};else if($('campaign').value)gone=null;
 render();selected={campaign:$('campaign').value};
 return lost&&entries?' “'+gone.name+'” is no longer available. What you entered for it is still in the forms; copy anything you need, because choosing another campaign clears it.':'';
}
async function perform(fn,anchor=null,reload=true){
 if(busy)return;busy=true;spot(anchor);say('Working…');const admin=owner,ok=await authorize();
 if(ok===null)return;if(!ok){say(locked());return}
 if(admin&&admin!==owner){await refresh().catch(()=>{});say('A different administrator is now signed in. Nothing was saved.');return}
 const mine=epoch;
 try{
  await fn();alive(mine);if($('status').textContent==='Working…')say('Done.');
  if(reload)try{const notice=await refresh();if(notice)say($('status').textContent+notice)}catch(e){alive(mine);say($('status').textContent+' The list could not be refreshed: '+e.message)}
 }catch(e){
  if(mine!==epoch)return;
  const notice=e.refresh?await refresh().catch(()=>''):'';
  if(mine===epoch)say(e.message+notice);
 }finally{if(mine===epoch)busy=false}
}
// The same rule as the publication gate, so a note that is saved here is never refused later.
const documented=(value,what)=>{const text=value.trim();links.refuse(text);if(!next.readable(text))throw Error('Write at least 20 characters describing '+what+'. Repeated spaces and symbols alone do not count.');return text};
// Clears a form after saving only if it still holds what was submitted.
const formState=form=>JSON.stringify([...form.elements].filter(n=>n.type!=='file').map(n=>n.type==='checkbox'||n.type==='radio'?n.checked:n.value)),fileIn=form=>form.querySelector('input[type=file]')?.files[0];
const settle=form=>{const before=formState(form),file=fileIn(form);return ()=>{if(formState(form)===before&&fileIn(form)===file)form.reset()}};
async function isType(file){
 const b=new Uint8Array(await file.slice(0,12).arrayBuffer()),text=(from,to)=>String.fromCharCode(...b.slice(from,to));
 return file.type==='image/png'?text(0,8)==='\x89PNG\r\n\x1a\n':file.type==='image/jpeg'?text(0,3)==='\xff\xd8\xff':text(0,4)==='RIFF'&&text(8,12)==='WEBP';
}
// Storage policy only permits deleting an object that no registered asset uses.
async function removeUnregistered(){
 for(const path of [...leftovers]){
  try{await request('/storage/v1/object/'+bucket+'/'+pathFor(path),'DELETE')}
  catch(e){if(e.stopped)throw e;if(uncertain(e)||tokenRefused(e))continue}
  leftovers=leftovers.filter(p=>p!==path);
 }
 return leftovers.length?' An unregistered private file could not be removed yet: '+leftovers.join(', ')+'. It will be retried with the next save.':'';
}
async function upload(file,kind,campaign,reference,sourceNote,done,type,shown){
 if(!file)throw Error('Choose an image first');
 const mine=epoch,bad=reason=>Error('“'+(links.has(file.name)?'The chosen image':file.name)+'” was not saved: '+reason);
 if(!allowed[file.type])throw bad('only JPEG, PNG or WebP is accepted here.');
 if(file.size===0)throw bad('the file is empty.');
 if(file.size>10485760)throw bad('it is '+(file.size/1048576).toFixed(1)+' MB; the limit is 10 MB.');
 // A file extension or MIME alone is not proof of valid image content.
 try{if(!await isType(file))throw 0;(await createImageBitmap(file)).close()}catch{alive(mine);throw bad('the image is damaged or is not really a '+allowed[file.type].toUpperCase()+'.')}
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
 alive(mine);
 // The private reference photo itself must never become artwork. If that cannot be ruled out, nothing is saved.
 if(kind==='campaign_image'){
  // Artwork may become public, and publishing refuses such a file. Say so now, before the review work.
  let found;try{({found}=window.RoseImageMetadata.inspect(await file.arrayBuffer()))}catch{throw bad('the image is damaged or incomplete.')}
  alive(mine);if(found.length)throw bad('it contains '+found.join(', ')+', which could reveal private details if published. Export a clean copy without metadata and choose that instead.');
  let same;try{same=await window.RoseReferenceCheck.matches(file,shown==='none'?assets.filter(a=>a.kind!=='campaign_image').map(a=>a.object_path):assets.find(a=>a.id===reference)?.object_path,{
   list:body=>request('/storage/v1/object/list/'+bucket,'POST',JSON.stringify(body),'application/json'),read:path=>request('/storage/v1/object/authenticated/'+bucket+'/'+pathFor(path))})}
  catch(e){alive(mine);throw bad(tokenRefused(e)?'the sign-in was no longer accepted. Your entries are kept; try again.':'it could not be compared with the private reference photos, so nothing was uploaded. Your entries are kept; try again.')}
  alive(mine);if(same)throw bad('it is identical to a private reference photo. Choose the finished artwork instead.');
 }
 // Saving the same image again after an unconfirmed attempt resumes that upload, so bytes are never stored twice.
 const key=[hash,kind,campaign,reference].join('|');
 if(pendingUpload?.key!==key){
  if(pendingUpload)leftovers.push(pendingUpload.path);
  pendingUpload={key,stored:false,path:(campaign?'campaigns/'+campaign:'references')+'/'+crypto.randomUUID()+'.'+allowed[file.type]};
 }
 const job=pendingUpload,expired=()=>bad('the sign-in was no longer accepted. Your entries are kept; save again to resume.');
 const put=()=>request('/storage/v1/object/'+bucket+'/'+pathFor(job.path),'POST',file,file.type).catch(e=>{if(!e.duplicate)throw e});
 if(!job.stored){
  try{await put().catch(e=>{if(uncertain(e))return put();throw e})}
  catch(e){
   if(e.stopped)throw e;if(tokenRefused(e))throw expired();
   if(uncertain(e))throw bad('the upload was not confirmed. Your entries are kept; press save again to resume.');
   pendingUpload=null;throw bad(e.message);
  }
  job.stored=true;
 }
 const register=()=>shown?rpc('import_artwork',{p_path:job.path,p_campaign:campaign,p_reference:reference,p_note:sourceNote,p_image_type:type,p_people:shown}):rpc('register_asset',{p_path:job.path,p_kind:kind,p_campaign:campaign,p_reference:reference,p_note:sourceNote});
 // The type is recorded with the image. Until it is, the database refuses to review or publish the image.
 const recordType=async id=>{
  if(!type||shown)return '';
  const save=()=>rpc('set_image_type',{p_asset:id,p_type:type});
  try{await save().catch(e=>{if(uncertain(e))return save();throw e});return ''}
  catch(e){
   if(e.stopped)throw e;if(tokenRefused(e))throw expired();
   if(uncertain(e))throw bad('it is stored privately, but its image type is not yet recorded. Your entries are kept; press save again to finish.');
   return ' Its image type could NOT be recorded: '+e.message+'. View the image to record it; until then it cannot be used.';
  }
 };
 const unconfirmed=()=>bad('it is stored privately but not yet registered. Your entries are kept; press save again to finish.');
 let id;try{id=await register().catch(e=>{if(uncertain(e))return register();throw e})}
 catch(e){
  if(e.stopped)throw e;if(tokenRefused(e))throw expired();if(uncertain(e))throw unconfirmed();
  // An earlier attempt may have registered it although its reply was lost. Check before calling this a failure.
  let known;try{known=(await rest('rose_exec_assets?select=id,object_path&object_path=eq.'+encodeURIComponent(job.path))).find(a=>a.object_path===job.path)}catch(e2){if(e2.stopped)throw e2;throw unconfirmed()}
  if(known){const typed=await recordType(known.id);pendingUpload=null;return 'Saved. An earlier attempt had already registered this image, with the note entered at that time.'+(shown?' Open it to check its details.':'')+typed+await removeUnregistered()}
  pendingUpload=null;
  leftovers.push(job.path);const left=await removeUnregistered();
  throw Object.assign(bad(e.message+(left?'.'+left:'. The unregistered upload was removed.')),{refresh:true});
 }
 const typed=await recordType(id);pendingUpload=null;return done+typed+await removeUnregistered();
}
// A lost reply is not a failure: read the task back before deciding.
async function recordEvidence(name,body,kind,confirmed){
 try{await rpc(name,body)}
 catch(e){
  if(e.stopped)throw e;
  if(tokenRefused(e))throw Error('The sign-in was no longer accepted, so nothing was saved. Your entries are kept; try again.');
  if(!uncertain(e))throw Object.assign(Error(/revision changed|Current campaign image not found/i.test(e.message)?'The product changed after this was prepared, so nothing was attached. Refresh the campaign and review again.':e.message),{refresh:true});
  let task;try{[task]=await rest('rose_exec_tasks?select=status,output&campaign_id=eq.'+body.p_campaign+'&kind=eq.'+kind)}catch{}
  if(!(task?.status==='done'&&confirmed(task.output||{})))throw Error('This was not confirmed as saved. Your entries are kept; try again.');
 }
}
async function openAsset(a){
 clearView();const rev=viewRevision;
 const blob=await request('/storage/v1/object/authenticated/'+bucket+'/'+pathFor(a.object_path));
 if(rev!==viewRevision)return;if(!allowed[blob?.type])throw Error('Stored file is not an approved image format');
 view={asset:a,blob};viewUrl=URL.createObjectURL(blob);$('preview').src=viewUrl;$('preview-note').textContent=links.hide(a.source_note);$('viewer').hidden=false;
 fillFix();
 if(draftReview?.asset===a.id)$('image-evidence').value=draftReview.text;
 showReview();$('viewer').scrollIntoView({behavior:'smooth',block:'start'});$('viewer-title').focus({preventScroll:true});$('status').textContent='Private image loaded.';note.hidden=true;
}
$('email-login').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;spot(button);try{await session.sendLink($('link-email').value);say('If your account can sign in, check your email. Open the link in this browser.')}catch(e){say(e.message)}finally{button.disabled=false}};
$('login').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;spot(button);say('Signing in…');try{await session.signIn($('email').value,$('password').value);$('password').value='';await enter();spot(null);const notice=await refresh();say('Signed in.'+notice)}catch(e){if(!e.stopped)say(e.message)}finally{button.disabled=false}};
$('retry').onclick=async()=>{const button=$('retry');button.disabled=true;spot(button);say('Checking access…');try{await enter();spot(null);const notice=await refresh();say('Access restored. Your entries were kept.'+notice)}catch(e){if(!e.stopped)say(e.message)}finally{button.disabled=false}};
$('logout').onclick=()=>{session.signOut();lock();say('Signed out.')};
$('campaign').onchange=()=>{const next=$('campaign').value,cleared=gone&&next&&next!==gone.id?gone.name:'';clearView();if(selected.campaign||cleared){$('affiliate-form').reset();$('image-form').reset()}if(next)gone=null;selected={campaign:next};render();if(cleared){spot(null);say('Entries made for “'+cleared+'” were cleared.')}};
$('refresh').onclick=()=>perform(async()=>clearView(),$('refresh'));
$('reference-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget,file=$('reference-file').files[0],kind=$('reference-type').value,text=$('reference-note').value,confirmed=$('reference-confirm').checked,finish=settle(form);perform(async()=>{if(!confirmed)throw Error('Verify source and authorized use');const saved=await upload(file,kind,null,null,documented(text,'the source and authorized use'),'Reference saved privately.');finish();say(saved)},form.querySelector('button'))};
$('image-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget,file=$('image-file').files[0],campaign=chosen()?.id,likeness=$('likeness').value,text=$('image-note').value,type=picked('image-type'),shown=picked('people'),finish=settle(form);perform(async()=>{if(!campaign)throw Error('Choose a campaign');if(!shown)throw Error('Choose who is shown on the image');if(shown==='other')throw Error('Artwork that shows anyone other than Amanda cannot be used here.');if(shown==='none'&&!people)throw Error('Artwork without a person is not available yet: it needs a database update that has not been applied.');if(shown==='amanda'&&!likeness)throw Error('Amanda is shown, so choose the authorized likeness reference. Save one in the private reference library first if there is none.');if(!type)throw Error('Choose how the image was made');const saved=await upload(file,'campaign_image',campaign,shown==='none'?null:likeness,documented(text,'how the image was made'),'Image stored privately. Next: view it under “Imported artwork”, compare it with the product and attach it.',type,people?shown:'');finish();showPeople();say(saved)},form.querySelector('button'))};
for(const i of document.querySelectorAll('input[name="people"]'))i.onchange=showPeople;
for(const i of document.querySelectorAll('input[name="people-fix"]'))i.onchange=fixPeople;
$('image-evidence').oninput=()=>{if(view)draftReview={asset:view.asset.id,text:$('image-evidence').value}};
$('attach-form').onsubmit=e=>{e.preventDefault();const asset=view?.asset,campaign=chosen()?.id,confirmed=$('image-confirm').checked,text=$('image-evidence').value;perform(async()=>{if(!asset||!confirmed||asset.campaign_id!==campaign)throw Error('Review the selected campaign image first');await recordEvidence('attach_asset',{p_campaign:campaign,p_asset:asset.id,p_evidence:documented(text,'your image review')},'image',o=>o.asset_id===asset.id);draftReview=null;if(view?.asset.id===asset.id)clearView();spot($('artwork-title'));say('Reviewed image attached. Next: the ShopMy link if it is missing, then the combined review in Executive Command Center.')},e.currentTarget.querySelector('button'))};
// For answers from the database: without one, the change may or may not have been saved.
const unsure=e=>{if(e.stopped)throw e;throw uncertain(e)?Error('This was not confirmed as saved. Press Refresh to see what is recorded, then try again.'):Object.assign(Error(e.message),{refresh:true})};
// Sends only what differs from the record as it was opened. The database refuses it if someone changed the record since.
async function correct(a){
 const change={},note=$('fix-note').value.trim();
 if(note!==a.source_note)change.note=documented(note,'the source and authorized use');
 if(a.kind==='campaign_image'){
  const type=picked('type-fix'),shown=picked('people-fix'),reference=shown==='none'?null:$('likeness-fix').value||null;
  if(type&&type!==a.image_type)change.image_type=type;
  if(shown&&shown!==a.people)change.people=shown;
  if(reference!==(a.reference_id||null)&&shown!=='none')change.reference=reference;
  if(change.people==='amanda'&&!reference)throw Error('Amanda is shown, so choose the authorized likeness reference');
 }
 if(!Object.keys(change).length)throw Error('Nothing was changed, so nothing was saved.');
 const body={p_asset:a.id,p_seen:{note:a.source_note,image_type:a.image_type,people:a.people,reference:a.reference_id},p_change:change};
 let r=await rpc('correct_artwork',body).catch(unsure);
 if(r?.confirm?.length){
  if(!window.confirm('This takes '+r.confirm.length+' published campaign'+(r.confirm.length===1?'':'s')+' off the website: '+links.hide(r.confirm.join(', '))+'.\n\nIt can be published again after a new review. Continue?'))throw Error('Nothing was changed.');
  r=await rpc('correct_artwork',{...body,p_confirm_live:true}).catch(unsure);
 }
 return r?.changed!==true?'It was already recorded this way. Nothing was changed.':'Correction saved.'+(r.attach_again?' Next: open the artwork, look at it and attach it again. Then it needs a new combined review.':r.review_again?' Next: a new combined review in Executive Command Center.':'');
}
$('type-form').onsubmit=e=>{e.preventDefault();const wanted=view,type=picked('type-fix');perform(async()=>{if(!wanted||view!==wanted)throw Error('Open the image again first');
 if(people){const message=await correct(wanted.asset);clearView();spot($('artwork-title'));say(message);return}
 if(!type)throw Error('Choose how the image was made');
 try{await rpc('set_image_type',{p_asset:wanted.asset.id,p_type:type})}catch(e){if(e.stopped)throw e;throw Error(uncertain(e)?'This was not confirmed as saved. Try again.':e.message)}
 clearView();spot($('artwork-title'));say('Image type recorded. View the image again to attach it.')},$('fix-save'))};
$('reference-toggle').onclick=()=>{const wanted=view;perform(async()=>{if(!wanted||view!==wanted)throw Error('Open the reference again first');const allow=!!wanted.asset.disabled_at;await rpc('set_reference_use',{p_reference:wanted.asset.id,p_allowed:allow}).catch(unsure);clearView();spot($('references-title'));say(allow?'New artwork may use this reference again.':'Disabled for new use. Nothing was deleted, and approved campaigns stay as they are.')},$('reference-toggle'))};
$('affiliate-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget,campaign=chosen()?.id,confirmed=$('affiliate-confirm').checked,url=$('affiliate-url').value.trim(),text=$('affiliate-note').value,finish=settle(form);perform(async()=>{if(!campaign||!confirmed)throw Error('Verify account attribution first');links.refuse(url);const evidence=documented(text,'the creator-account record');await recordEvidence('attach_affiliate',{p_campaign:campaign,p_url:url,p_evidence:evidence},'affiliate',o=>o.url===url&&o.evidence===evidence);finish();say('Account attribution evidence recorded. No publication performed.')},form.querySelector('button'))};
// Access is confirmed again before private bytes leave the page.
$('download').onclick=()=>{const wanted=view;if(wanted)perform(async()=>{if(view!==wanted)throw Error('Open the image again to download it');fileDownload(wanted.blob,wanted.asset.object_path.split('/').pop());say('Download started.')},$('close-preview'),false)};
$('close-preview').onclick=clearView;
$('packet').onclick=()=>perform(async()=>{const c=chosen();if(!c)return;const packet={campaign_id:c.id,product:c.product,creative_brief:tasks.find(t=>t.campaign_id===c.id&&t.kind==='creative')?.output||null,caption:tasks.find(t=>t.campaign_id===c.id&&t.kind==='copy')?.output||null,authorized_reference_ids:assets.filter(a=>a.kind==='likeness'&&!a.disabled_at).map(a=>a.id),instructions:'Use only an authorized reference. If you pick one by hand from the private album, use it directly in the image tool and do not record the album link. Preserve exact product design. Do not imply Amanda actually used the product. When importing the finished image, record truthfully whether nobody or Amanda is shown (artwork showing anyone else is refused) and whether it is a real photo, a layout made from a photo, or made or changed with AI, in whole or in part. Say so wherever an AI image is posted.'};const brief=JSON.stringify(links.hide(packet),null,2);fileDownload(new Blob([brief],{type:'application/json'}),'campaign-'+c.id+'.json');say('Production brief downloaded.'+(brief===JSON.stringify(packet,null,2)?'':' Text containing a private photo link was left out.'))},$('packet'),false);
session.watch(recheck);
(async()=>{
 let linkError='';try{await session.completeLink()}catch(e){linkError=e.message;say(linkError)}
 try{if(await authorize())await refresh();else if(session.problem())say([linkError,session.problem()].filter(Boolean).join(' '))}
 catch(e){if(!e.stopped)say([linkError,e.message].filter(Boolean).join(' '))}
})();
})();
