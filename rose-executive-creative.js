(function(){
'use strict';
const $=id=>document.getElementById(id),cfg=window.ROSE_SUPABASE,session=window.RoseAdminSession,links=window.RoseAlbumLinks,next=window.RoseCampaignNext,clean=window.RoseImagePrepare;
const bucket='rose-executive-assets', allowed={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};
// people: the database knows who is shown and allows corrections (database/executive_artwork_people.sql).
// kids: it also accepts pictures of only children (database/executive_artwork_children.sql). adults: and of other adults.
let token='',campaigns=[],assets=[],tasks=[],gates=null,people=false,kids=false,adults=false,busy=false,view=null,viewUrl=null,viewRevision=0;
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
let pendingUpload=null,leftovers=[],savedPath='';
// Executive Command Center links to one campaign (#campaign=) or to its attached artwork (#artwork=).
let linked=/^#(campaign|artwork)=([0-9a-f-]{36})$/.exec(location.hash);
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
async function request(path,method='GET',body,contentType,range){
 const mine=epoch;
 if(!token)throw Error('Administrator session required');
 const abort=new AbortController(),stop=()=>abort.abort(),timer=setTimeout(stop,body instanceof Blob?300000:30000);
 live.signal.addEventListener('abort',stop);
 try{
  const r=await fetch(cfg.url+path,{method,cache:'no-store',signal:abort.signal,headers:{apikey:cfg.key,Authorization:'Bearer '+token,...(contentType?{'Content-Type':contentType}:{}),...(range?{Range:range}:{}),...(contentType&&contentType!=='application/json'?{'x-upsert':'false'}:{})},body});
  if(!r.ok){const d=await r.json().catch(()=>null);const e=Error(d?.message||d?.error||'Request failed ('+r.status+')');e.status=Number(d?.statusCode)||r.status;e.code=d?.code;e.duplicate=e.status===409||d?.error==='Duplicate';throw e}
  // Read the body inside the timeout so a stalled reply cannot hang the page.
  const data=await (r.headers.get('content-type')?.includes('json')?r.json():r.blob());alive(mine);return data;
 }catch(e){alive(mine);throw e}
 finally{clearTimeout(timer);live.signal.removeEventListener('abort',stop)}
}
const rest=(path,method='GET',body)=>request('/rest/v1/'+path,method,body&&JSON.stringify(body),body&&'application/json');
const rpc=(name,body)=>request('/rest/v1/rpc/rose_exec_'+name,'POST',JSON.stringify(body),'application/json');
function clearLists(){shop.clear();for(const id of ['campaign','likeness','brief','handoff','references','artwork'])$(id).replaceChildren();$('next-step').textContent=''}
function resetForms(){for(const id of ['reference-form','image-form','affiliate-form'])$(id).reset();draftReview=null;gone=null;selected={};pendingUpload=null;leftovers=[]}
// Private data leaves the page on every lock. Typed entries survive an outage or expiry, not a sign-out.
function lock(){
 epoch++;live.abort();live=new AbortController();busy=false;token='';
 if(campaigns.length)selected={campaign:$('campaign').value,name:chosen()?.product?.name,likeness:$('likeness').value};
 clearView();window.RoseReferenceCheck.forget();campaigns=[];assets=[];tasks=[];gates=null;clearLists();spot(null);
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
function clearView(){viewRevision++;if(viewUrl)URL.revokeObjectURL(viewUrl);viewUrl=null;view=null;$('preview').removeAttribute('src');$('preview-note').textContent='';$('viewer').hidden=true;for(const id of ['attach-form','type-form']){$(id).hidden=true;$(id).reset()}$('likeness-fix').replaceChildren();$('reference-use').hidden=$('clean-copy').hidden=true;for(const id of ['clean-now','attach-block','reference-now','type-now','child-now'])$(id).textContent=''}
function showReview(){
 const c=chosen(),a=view?.asset,art=a?.kind==='campaign_image',words=typeWords(a?.image_type),why=art?next.artworkProblem(a,assets):'';
 const task=c&&art?taskFor(c,'image'):null,retry=task&&attached(a,c)&&!next.readable(task.output?.evidence);
 const mine=art&&c?.id===a.campaign_id&&!stale(a,c)&&(!attached(a,c)||retry);
 $('fix').hidden=$('type-form').hidden=!a||!art&&!people;$('fix-more').hidden=!people;$('fix-type').hidden=$('fix-type').disabled=!art;$('fix-people').hidden=$('fix-people').disabled=!art||!people;
 const child=art&&window.RoseReferenceCheck.shows(window.RoseReferenceCheck.answered(a,tasks)),grown=art&&next.withAdults(a.people),whose=child&&grown?'a person’s':grown?'the person’s':'a child’s';
 $('child-now').textContent=child||grown?(child&&grown?'A child and another adult are shown.':grown?'Another adult is shown.':'A child is shown.')+' The permission is asked for before it becomes public. Do not write '+whose+' name in any note, and never send this picture to an AI image tool.':'';
 $('type-now').textContent=!art?'':'Image type: '+(words||'not recorded. This image cannot be attached or published until it is.');
 $('fix-warning').textContent=people?(art?'Saving a correction cancels the approval of this campaign. ':'Saving a correction cancels the approval of every campaign that uses this reference. ')+'If one is live on the website, you are asked first. The old value stays in the activity log.':'Correcting a recorded type cancels the approval and takes a published campaign off the product page; the image must then be attached and reviewed again.';
 $('fix-save').textContent=people?'Save corrections':'Save image type';
 const ref=!!a&&!art&&people;$('reference-use').hidden=!ref;
 if(ref){const n=assets.filter(x=>x.reference_id===a.id).length;$('reference-now').textContent=(a.disabled_at?'Disabled for new use since '+new Date(a.disabled_at).toLocaleString()+'.':'New artwork may use this reference.')+' '+n+' saved artwork record'+(n===1?' uses':'s use')+' it and keep'+(n===1?'s':'')+' it when it is disabled. To withdraw it there too, open that artwork and unlink or replace the reference.';$('reference-toggle').textContent=a.disabled_at?'Allow new use again':'Disable for new use'}
 // A picture saved before clean copies were made automatically, or another way. Publishing would refuse it.
 const old=art&&view.problem&&c?.id===a.campaign_id&&!stale(a,c),copy=old&&copyFor(a);$('clean-copy').hidden=!old;
 if(old){$('clean-now').textContent=copy?'This picture carries hidden details, so it cannot be published. A clean copy of it is already saved.':view.problem+(why?' First: '+why:'');$('clean-make').textContent=copy?'Open the clean copy':'Make a clean copy';$('clean-make').hidden=!copy&&(!!why||view.damaged)}
 $('attach-block').textContent=mine&&why&&!old?'It cannot be attached yet. '+why:'';
 $('attach-form').hidden=!(mine&&!why&&!old);
}
// The form shows what is recorded now, so only a real change is sent.
function fillFix(){
 const a=view.asset;$('fix-note').value=clean.own(a.source_note);
 for(const [name,value] of [['type-fix',people?a.image_type:''],['people-fix',a.people]])for(const i of document.querySelectorAll('input[name="'+name+'"]'))i.checked=i.value===value;
 onlyAI('type-fix',view.ai);
 const list=assets.filter(r=>r.kind==='likeness'&&(!r.disabled_at||r.id===a.reference_id));
 $('likeness-fix').replaceChildren(new Option('No reference linked',''),...list.map(refOption));$('likeness-fix').value=a.reference_id||'';fixPeople();
}
// A picture whose file says it was made or changed with AI is recorded as AI. Nothing else can be chosen.
function onlyAI(name,ai){for(const i of document.querySelectorAll('input[name="'+name+'"]')){i.disabled=ai&&i.value!=='ai';if(ai)i.checked=i.value==='ai'}}
const AI_ONLY='The file says it was made or changed with AI, so it can only be recorded as AI.';
const MENTIONS='The file mentions an AI tool, so AI is selected. Change it if no part of the picture was made or changed with AI.';
const CREDENTIALS='The file carries content credentials, a record of how it was made, but this page could not read an answer in them. Take care when you answer how this image was made.';
const copyFor=a=>assets.find(x=>x.campaign_id===a.campaign_id&&x.source_revision===a.source_revision&&clean.copyOf(x.source_note,a.id));
// Each chosen file is prepared once: when it is chosen, and otherwise when it is saved.
const ready=new WeakMap(),told=new WeakSet();
function prepared(file){if(!ready.has(file)){const job=clean.prepare(file);ready.set(file,job);job.catch(()=>ready.delete(file))}return ready.get(file)}
const PREPARING='Preparing the picture…';
// When the picture is ready the note grows and the answers below move by about one row. Until then they cannot be pressed,
// so that a tap never lands on another answer.
function fileNote(text,bad=false){for(const id of ['people','image-type'])$(id).disabled=text===PREPARING;$('file-note').textContent=text;$('file-note').className=bad?'warn':'muted'}
// What the person should know before answering how the picture was made. A mention only suggests AI; the person decides.
function hints(file,r){told.add(file);if(r.word)for(const i of document.querySelectorAll('input[name="image-type"]'))i.checked=i.value==='ai';return [r.word&&MENTIONS,r.credentials&&CREDENTIALS].filter(Boolean).join(' ')}
async function chooseFile(){
 const file=$('image-file').files[0];onlyAI('image-type',false);if(!file){fileNote('');return}
 fileNote(PREPARING);const current=()=>$('image-file').files[0]===file;
 try{
  const r=await prepared(file);if(!current())return;
  if(r.ai)onlyAI('image-type',true);const hint=hints(file,r);
  const small=r.changes.some(t=>/fit$/.test(t));
  fileNote('Ready.'+(r.removed.length?' Hidden details such as location or editing data are left out of the saved copy.':'')+(small?' The picture was too large, so the copy was made a little smaller.':'')+(r.ai?' '+AI_ONLY:'')+(hint&&' '+hint)+' Your own file is not changed.');
 }catch(e){if(current())fileNote('This picture cannot be used: '+e.message,true)}
}
const fixPeople=()=>{$('likeness-fix-row').hidden=next.withoutAmanda(picked('people-fix'))};
// Only children, and other adults: offered when the database can record it.
function showKids(){
 const offer=(id,on)=>{const row=$(id),i=row.querySelector('input');row.hidden=i.disabled=!on;if(!on)i.checked=false};
 for(const name of ['people','people-fix']){offer(name+'-children',kids);offer(name+'-adults',adults);offer(name+'-amanda-adults',adults);$(name+'-alone').hidden=!adults}
 // With these answers nothing is left that has to be refused.
 offer('people-other-row',!adults);
 $('people-other').textContent=kids?'Another adult is shown, alone, with Amanda or with children.':'Another adult is shown, or children without Amanda.';
}
const withAmanda=shown=>shown==='amanda'||shown==='amanda_adults';
const otherAdult=()=>kids?'Artwork can show no person, Amanda (alone or with children), or only children. Another adult cannot be recorded, so a picture with one cannot be used here, also when it shows children.':'This picture cannot be used here yet. Artwork can show Amanda, alone or with children, or no person.';
const refOption=a=>new Option(links.hide(a.source_note).slice(0,60)+(a.disabled_at?' (disabled for new use)':''),a.id);
// Which fields the import form needs depends on who is shown.
function showPeople(){
 const shown=picked('people');
 $('likeness-row').hidden=!withAmanda(shown);$('likeness').required=withAmanda(shown);
 const none=!people&&shown==='none',other=shown==='other',unsaved=$('likeness').options.length<2&&(withAmanda(shown)||!people);
 $('people-note').textContent=other?otherAdult():none?'Artwork without a person is not available yet: it needs a database update that has not been applied. Nothing was uploaded.':unsaved&&chosen()?'Save an authorized likeness reference in the private reference library first.':'';
 $('image-form').querySelector('button').disabled=!chosen()||none||other||unsaved;
}
function fileDownload(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function assetCard(a){
 const row=el('article','','item'),art=a.kind==='campaign_image',line=(text,cls='muted')=>row.append(el('p',text,cls));
 row.append(el('strong',a.kind.replaceAll('_',' ')));line(links.hide(clean.own(a.source_note)));if(clean.added(a.source_note))line(clean.added(a.source_note).trim().slice(1,-1).replace('] [',' '));line(new Date(a.created_at).toLocaleString());
 if(art){
  if(typeWords(a.image_type))line('Image type: '+typeWords(a.image_type));else line('Image type not recorded. View the image to record it.','pill warning');
  const r=assets.find(x=>x.id===a.reference_id);
  if(people)line('People: '+(next.people[a.people]||'not recorded, so a likeness reference is required')+(next.withoutAmanda(a.people)?'.':'. Likeness reference: '+(r?links.hide(r.source_note).slice(0,60)+(r.disabled_at?' (disabled for new use)':''):'none linked')+'.'));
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
 showKids();showPeople();shop.show(c);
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
// A reference removed in the Private Image Library keeps its record, but its photo is gone and nothing may use it.
const usable=rows=>rows.filter(a=>!a.object_path?.startsWith('revoked/'));
async function refresh(){
 const mine=epoch;
 // Only this very answer means that the database cannot record pictures of only children or of other adults.
 const [nextKids,nextCampaigns,nextAssets]=await Promise.all([rpc('people_shown',{}).then(list=>Array.isArray(list)?list:[],e=>{if(e.status===404&&e.code==='PGRST202')return [];throw e}),rest('rose_exec_campaigns?select=*&status=neq.archived&order=created_at.desc&limit=100'),rest('rose_exec_assets?select=*&order=created_at.desc&limit=500').then(usable)]);
 const ids=nextCampaigns.map(c=>c.id),nextTasks=ids.length?await rest('rose_exec_tasks?select=*&campaign_id=in.('+ids.join(',')+')&limit=600'):[];
 const nextGates=ids.length?await rpc('publication_queue',{p_campaigns:ids}).then(rows=>new Map((rows||[]).map(g=>[g.campaign_id,g])),e=>{if(e.stopped)throw e;return null}):null;
 // Records name everyone who can be shown once the database update is applied. Without any record, ask for the column.
 const nextPeople=nextAssets.length?'people' in nextAssets[0]:await rest('rose_exec_assets?select=people&limit=1').then(()=>true,e=>{if(e.stopped||!/people.* does not exist/i.test(e.message))throw e;return false});
 alive(mine);people=nextPeople;kids=nextPeople&&nextKids.includes('children');adults=nextPeople&&nextKids.includes('adults')&&nextKids.includes('amanda_adults');const previous=$('campaign').value||selected.campaign;const name=chosen()?.product?.name||selected.name;campaigns=nextCampaigns;assets=nextAssets;tasks=nextTasks;gates=nextGates;
 const has=id=>campaigns.some(c=>c.id===id),lost=previous&&!has(previous),entries=['image-note','affiliate-url'].some(id=>$(id).value)||$('image-file').files.length||picked('image-type')||picked('people');
 $('campaign').replaceChildren(new Option(campaigns.length?'Choose campaign':'No active campaigns',''),...campaigns.map(c=>new Option(c.product?.name||c.id,c.id)));
 // Never move typed entries to a different campaign when the selected one has gone.
 const go=linked&&has(linked[2])?linked:null;linked=null;
 $('campaign').value=go?go[2]:previous?(lost?'':previous):gone?(has(gone.id)?gone.id:''):(campaigns[0]?.id||'');
 if(lost&&entries)gone={id:previous,name:name||'The selected campaign'};else if($('campaign').value)gone=null;
 render();selected={campaign:$('campaign').value};
 if(go){history.replaceState(null,'',location.pathname+location.search);const a=go[1]==='artwork'&&assets.find(x=>attached(x,chosen()));if(a)await openAsset(a).catch(e=>{if(e.stopped)throw e})}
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
const nameOf=a=>'“'+links.hide(clean.own(a.source_note)).slice(0,60)+'”, saved '+new Date(a.created_at).toLocaleString();
// Damaged in storage: disabling the photo changes nothing, because its file could still be the chosen picture.
function unreadable(path){
 const a=assets.find(x=>x.object_path===path);
 return 'it cannot be compared with one private photo, because the stored file of that photo is damaged: '+(a?nameOf(a)+' (record '+a.id.slice(0,8)+')':'an unfinished upload that is not in the list')+'. Try once more. If this stays, save a good copy of that photo in the private reference library, and ask the person who runs the Supabase project to delete the damaged file. Disabling the photo does not help.';
}
const skippedText=list=>list.length?' '+(list.length===1?'One saved AI picture':list.length+' saved AI pictures')+' could not be opened, so this picture was not compared with '+(list.length===1?'it':'them')+': '+list.slice(0,3).map(nameOf).join('; ')+(list.length>3?'; …':'')+'.':'';
const listFiles=body=>request('/storage/v1/object/list/'+bucket,'POST',JSON.stringify(body),'application/json');
// The saved AI artwork that shows this picture. note: the private note of its own record, which names the pairs a person
// has already compared.
async function sameAI(file,{except,note:text='',bad=Error}={}){
 const mine=epoch;
 try{return await window.RoseReferenceCheck.savedAI(file,{except,note:text,rows:offset=>rest('rose_exec_assets?select=*&kind=eq.campaign_image&order=created_at.desc,id&limit=1000&offset='+offset),list:listFiles,read:privateFile,head:path=>privateFile(path,'bytes=0-262143'),progress:(n,all)=>{if(mine===epoch&&all>3)say('Comparing with saved AI pictures: '+n+' of '+all+'…')}})}
 catch(e){alive(mine);throw bad(tokenRefused(e)?'the sign-in was no longer accepted. Your entries are kept; try again.':'it could not be compared with the saved AI pictures, so nothing was saved. Your entries are kept; try again.')}
}
// A person looks at both pictures and decides. Without an answer nothing is saved.
async function decide(found,file,name,until,bad=Error){
 const mine=epoch;if(found.some(m=>!m.known))say('Compare the two pictures.');
 try{return await window.RoseReferenceCheck.decide(found,file,{name,hide:links.hide,until})}
 catch(e){alive(mine);throw bad(e.unanswered?'the question about the two pictures was not answered. Nothing was changed, and your entries are kept.':e.message)}
 finally{if(mine===epoch)say('Working…')}
}
const NEEDS_UPDATE='Not saved. This answer can only be recorded after the artwork database update. Import the picture again as new artwork and answer there; that works now.';
const saidAI=m=>m.said||clean.saysAI(m.asset.source_note);
// Before a picture is recorded as made without AI. different: records a person told apart from it. group: records of the
// same picture that are AI only because a person said so; they are corrected together, so none can block another.
async function mayBe(type,a,blob){
 const mine=epoch,found=await sameAI(blob,{except:a.id,note:a.source_note,bad:reason=>Error('Not saved: '+reason)});alive(mine);
 const {same,different}=await decide(found.matches,blob,nameOf(a),m=>m.said,reason=>Error('Not saved: '+reason));alive(mine);
 const firm=same.find(m=>m.said);
 if(firm)throw Error('Not saved. It is the same picture as '+nameOf(firm.asset)+', and that file said it was made or changed with AI. So this one can only be recorded as AI.');
 const group=same.map(m=>m.asset),repeats=x=>clean.saysAI(x.source_note)&&!clean.itself(x.source_note);
 // A record that repeats what another file said is freed only by telling it apart from such a picture.
 if([a,...group].some(repeats)&&!different.some(saidAI)&&!found.matches.some(m=>m.known&&saidAI(m))){
  const first=group.find(repeats);
  throw Error(first?'Not saved. The same picture '+nameOf(first)+' was recorded as AI because of a file that said so. Correct that one first; this one is then corrected with it.':'Not saved. It was recorded as AI because the file of another picture said so, and that picture can no longer be compared. If it is wrong, import this picture again as new artwork.');
 }
 if(!people&&(different.length||[a,...group].some(repeats)))throw Error(NEEDS_UPDATE);
 return {different:[...new Set([...clean.differs(a.source_note),...different.map(m=>m.asset.id)])],group,extra:skippedText(found.skipped)};
}
// Sends one correction. named: the live campaigns the person has already agreed to take off the website.
const takesOff=names=>'This takes '+names.length+' published campaign'+(names.length===1?'':'s')+' off the website: '+links.hide(names.join(', '))+'.\n\nIt can be published again after a new review. Continue?';
async function sendCorrection(a,change,named=[]){
 const body={p_asset:a.id,p_seen:{note:a.source_note,image_type:a.image_type,people:a.people,reference:a.reference_id},p_change:change};
 let r=await rpc('correct_artwork',body).catch(unsure);
 if(r?.confirm?.length){
  if(!r.confirm.every(n=>named.includes(n))&&!window.confirm(takesOff(r.confirm)))throw Error('Nothing was changed.');
  r=await rpc('correct_artwork',{...body,p_confirm_live:true}).catch(unsure);
 }
 return r;
}
// One question for all records of the same picture; for a single one only if it is live. Answers the names of the live campaigns it takes off the website.
async function agree(a,group,type){
 const mine=epoch,all=[a,...group],ids=[...new Set(all.map(x=>x.campaign_id))];let live,titles,now;
 try{
  const [rows,queue,fresh]=await Promise.all([rest('rose_exec_campaigns?select=*&id=in.('+ids.join(',')+')'),rpc('publication_queue',{p_campaigns:ids}),rest('rose_exec_assets?select=*&id=eq.'+a.id)]);
  titles=new Map(rows.map(c=>[c.id,c.product?.name||c.id]));now=fresh[0];
  live=[...new Set(queue.filter(g=>['live','lapsed'].includes(g.publication?.state)&&(!g.preview||all.some(x=>x.id===g.preview.artwork_asset))).map(g=>titles.get(g.campaign_id)))];
 }catch(e){alive(mine);throw Error('Not saved: it could not be checked which campaigns use these records. Nothing was changed; try again.')}
 if(!now||['source_note','image_type','people','reference_id'].some(k=>now[k]!==a[k]))throw Object.assign(Error('This record was changed after you opened it. Refresh, check it and try again'),{refresh:true});
 const text=!group.length?live.length?takesOff(live):'':'No file of this picture said AI; only people did. It is saved '+all.length+' times:\n'+all.slice(0,8).map(x=>'• '+nameOf(x)+' ('+links.hide(titles.get(x.campaign_id)||'')+')').join('\n')+(all.length>8?'\n• …':'')+'\n\nRecord all '+all.length+' as “'+typeWords(type)+'”? Their approvals end, and each needs a new look and review.'+(live.length?'\n\nThis takes off the website: '+links.hide(live.join(', '))+'.':'');
 if(text&&!window.confirm(text))throw Error('Nothing was changed.');
 return live;
}
// The other records first: if one fails, those already corrected block nothing, and saving again finishes the rest.
async function correctGroup(a,group,type,different,named){
 let done=0;
 for(const x of group){
  try{
   if(!people)await rpc('set_image_type',{p_asset:x.id,p_type:type}).catch(unsure);
   else{
    const text=clean.amend(x.source_note,{different,drop:true});if(text.length>1500)throw Error('Its note is too long. Shorten it there first.');
    await sendCorrection(x,{image_type:type,...(text===x.source_note?{}:{note:text})},named);
   }
   done++;
  }catch(e){if(e.stopped)throw e;throw Object.assign(Error('Not finished. '+done+' of '+(group.length+1)+' records were corrected, then '+nameOf(x)+' was not: '+e.message+(/[.!?]$/.test(e.message)?'':'.')+' Open this picture and save again to finish the rest.'),{refresh:true})}
 }
}
// Every way in which a picture becomes a reference or artwork here goes through this one check (rose-executive-reference.js).
async function mayUse(files,options){const mine=epoch;try{return await window.RoseReferenceCheck.mayUse(files,{send:(name,body)=>request('/rest/v1/rpc/'+name,'POST',JSON.stringify(body),'application/json'),log:rest,...options})}catch(e){alive(mine);throw e}}
// New artwork may not be linked to a reference which the library knows as anything but "Amanda alone".
async function mayRefer(id,start){
 const mine=epoch,a=assets.find(x=>x.id===id),bad=reason=>Error(start+'the likeness reference '+(a?nameOf(a):'chosen for it')+' cannot be used: '+reason.replace('Choose another picture','Choose another reference'));if(!a)throw bad('it is no longer available. Refresh and choose again.');
 try{
  await window.RoseReferenceCheck.mayRefer(a.object_path,{read:privateFile,send:(name,body)=>request('/rest/v1/rpc/'+name,'POST',JSON.stringify(body),'application/json'),log:rest,bad});alive(mine);
 }catch(e){alive(mine);throw e}
}
// What was answered goes to the activity log after every check and right before the database saves the picture or the correction,
// so that nothing is ever saved without it. If the database then refuses, the line stays: it can only ask for more, never for less.
async function record(later,bad){for(const write of later)try{await write()}catch(e){if(e.stopped)throw e;throw bad('your answer about who is shown could not be recorded. ')}}
// Tells which live campaigns show the same file without naming another adult.
function elsewhere(later){
 const live=campaigns.filter(c=>(later.campaigns||[]).includes(c.id)&&gates?.get(c.id)?.publication?.state==='live'&&!next.withAdults(assets.find(a=>attached(a,c))?.people)).map(c=>'“'+links.hide(c.product?.name||c.id)+'”');
 return live.length?' The same file is live in '+live.join(', ')+', where no other adult is recorded. If one is shown, take that campaign down.':'';
}
// A picture that is saved already. It is asked about once, unless nobody is shown.
const mayUseSaved=(a,blob,{again=false,type=a.image_type,people:shown=a.people,later}={})=>mayUse([blob],{people:shown||'',saved:true,later,answer:again?'':window.RoseReferenceCheck.answered(a,tasks),use:a.kind==='campaign_image'?'artwork':'reference',type,note:a.source_note,campaign:a.campaign_id||null,bad:reason=>Error('Not saved: '+reason)});
async function upload(file,kind,campaign,reference,sourceNote,done,type,shown,from){
 if(!file)throw Error('Choose an image first');
 const mine=epoch,named=links.has(file.name)?'The chosen image':file.name,bad=reason=>Error('“'+named+'” was not saved: '+reason);
 const original=file;let same,line=null;
 if(kind==='campaign_image'){
  // Only a clean copy is ever stored as artwork. The chosen file stays as it is.
  const said=await prepared(file).catch(e=>{alive(mine);throw bad(e.message)});alive(mine);
  const firm=said.ai||clean.itself(from?.source_note),ai=firm||clean.saysAI(from?.source_note);
  if(ai&&type!=='ai'){if(!from){if($('image-file').files[0]===file)onlyAI('image-type',true);throw bad(AI_ONLY+' That is now selected. Press “Save artwork” again if it is right.')}type='ai';done+=' It is recorded as AI, because the file says so.'}
  const removed=[...said.removed],changes=[...said.changes];file=said.file;line={removed,changes,ai:firm,twin:ai&&!firm?'said':'',of:from?.id,word:said.word,credentials:said.credentials,different:clean.differs(from?.source_note)};
 }
 if(!allowed[file.type])throw bad('only JPEG, PNG or WebP is accepted here.');
 if(file.size===0)throw bad('the file is empty.');
 if(file.size>10485760)throw bad('it is '+(file.size/1048576).toFixed(1)+' MB; the limit is 10 MB.');
 // A file extension or MIME alone is not proof of valid image content.
 try{if(!await isType(file))throw 0;(await createImageBitmap(file)).close()}catch{alive(mine);throw bad('the image is damaged or is not really a '+allowed[file.type].toUpperCase()+'.')}
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
 const later=[],child=await mayUse([file,original],{people:from?.people||shown||'',saved:!!from,later:from?undefined:later,answer:from?window.RoseReferenceCheck.answered(from,tasks):'',use:kind==='campaign_image'?'artwork':'direct',type,note:from?.source_note,campaign,bad,kept:'nothing was uploaded. Your entries are kept.'});
 alive(mine);
 // The private reference photo itself must never become artwork. If that cannot be ruled out, nothing is saved.
 if(kind==='campaign_image'){
  try{same=await window.RoseReferenceCheck.matches(file,next.withoutAmanda(shown)?assets.filter(a=>a.kind!=='campaign_image').map(a=>a.object_path):assets.find(a=>a.id===reference)?.object_path,{
   list:listFiles,read:privateFile,head:path=>privateFile(path,'bytes=0-262143'),progress:(n,all)=>{if(mine===epoch&&all>3)say('Comparing with your private photos: '+n+' of '+all+'…')}})}
  catch(e){alive(mine);throw bad(tokenRefused(e)?'the sign-in was no longer accepted. Your entries are kept; try again.':e.missing?'the likeness photo chosen for it is no longer stored. Choose another saved likeness photo.':e.unreadable?unreadable(e.path)+' Nothing was uploaded, and your entries are kept.':'it could not be compared with the private reference photos, so nothing was uploaded. Your entries are kept; try again.')}
  alive(mine);if(same)throw bad('it is the same picture as a private reference photo. Choose the finished artwork instead.');
  if(reference&&shown!=='none')await mayRefer(reference,'“'+named+'” was not saved: ');
  // A picture that was saved as AI stays AI, also when its clean copy is downloaded and chosen again.
  if(type!=='ai'){
   const found=await sameAI(file,{note:from?.source_note,bad});alive(mine);
   const {same:[twin],different}=await decide(found.matches,file,'“'+links.hide(clean.own(sourceNote)).slice(0,60)+'”, not saved yet',()=>true,bad);alive(mine);
   if(twin){type='ai';line.twin=saidAI(twin)?'said':'person';done+=' It is recorded as AI, because it is the same picture as '+nameOf(twin.asset)+', which is saved as AI.'+(line.twin==='said'?'':' If that is wrong, correct one of them; the other is then corrected with it.')}
   else if(different.length)done+=' Your answer is recorded: different from '+different.map(m=>nameOf(m.asset)).join('; ')+'.';
   line.different=[...new Set([...line.different,...different.map(m=>m.asset.id)])];done+=skippedText(found.skipped);line.skipped=found.skipped.length;
  }
  if(type==='ai'&&(next.withAdults(shown)||window.RoseReferenceCheck.shows(window.RoseReferenceCheck.says(child))))throw bad('a picture of '+(next.withAdults(shown)?'another adult or a child':'a child')+' must not be made or changed with AI, and the same picture is saved as AI. Choose a real photo.');
  sourceNote=clean.note(clean.own(sourceNote),{...line,type,child});
 }else sourceNote=clean.note(clean.own(sourceNote),{child});
 savedPath='';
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
 savedPath=job.path;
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
 await record(later,reason=>bad(reason+'Your entries are kept; press save again to finish.'));alive(mine);
 let id;try{id=await register().catch(e=>{if(uncertain(e))return register();throw e})}
 catch(e){
  if(e.stopped)throw e;if(tokenRefused(e))throw expired();if(uncertain(e))throw unconfirmed();
  // An earlier attempt may have registered it although its reply was lost. Check before calling this a failure.
  let known;try{known=(await rest('rose_exec_assets?select=id,object_path&object_path=eq.'+encodeURIComponent(job.path))).find(a=>a.object_path===job.path)}catch(e2){if(e2.stopped)throw e2;throw unconfirmed()}
  if(known){const typed=await recordType(known.id);pendingUpload=null;return 'Saved. An earlier attempt had already registered this image, with the note entered at that time.'+(shown?' Open it to check its details.':'')+elsewhere(later)+typed+await removeUnregistered()}
  pendingUpload=null;
  leftovers.push(job.path);const left=await removeUnregistered();
  throw Object.assign(bad(e.message+(left?'.'+left:'. The unregistered upload was removed.')),{refresh:true});
 }
 const typed=await recordType(id);pendingUpload=null;return done+elsewhere(later)+typed+await removeUnregistered();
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
const privateFile=(path,range)=>request('/storage/v1/object/authenticated/'+bucket+'/'+pathFor(path),'GET',undefined,undefined,range);
// What would stop this picture from being published, in plain words, and whether its file says it was made with AI.
async function condition(a,blob){
 const ai=clean.itself(a.source_note)||await clean.declaresAI(new Uint8Array(await blob.arrayBuffer())).catch(()=>false);
 try{return {ai,problem:window.RoseImageMetadata.inspect(await blob.arrayBuffer()).found.length?'This picture carries hidden details, so it cannot be published. Make a clean copy: your answers are kept, and this picture stays saved.'+(ai&&a.image_type!=='ai'?' The file says it was made or changed with AI, so the copy is recorded as AI.':''):''}}
 catch{return {ai,damaged:true,problem:'The stored picture is damaged, so it cannot be published. Import it again.'}}
}
// message: shown next to the opened picture instead of the usual one.
async function openAsset(a,message=''){
 clearView();const rev=viewRevision;
 const blob=await privateFile(a.object_path);
 if(rev!==viewRevision)return;if(!allowed[blob?.type])throw Error('Stored file is not an approved image format');
 const state=a.kind==='campaign_image'?await condition(a,blob):{ai:false,problem:''};if(rev!==viewRevision)return;
 view={asset:a,blob,...state};viewUrl=URL.createObjectURL(blob);$('preview').src=viewUrl;$('preview-note').textContent=links.hide(clean.own(a.source_note));$('viewer').hidden=false;
 fillFix();
 // Folded away, unless something has to be recorded or corrected here.
 $('fix').open=a.kind!=='campaign_image'||!typeWords(a.image_type)||!!next.artworkProblem(a,assets);
 if(draftReview?.asset===a.id)$('image-evidence').value=draftReview.text;
 showReview();$('viewer').scrollIntoView({behavior:'smooth',block:'start'});$('viewer-title').focus({preventScroll:true});if(message){spot($('viewer-title'));say(message)}else{$('status').textContent='Private image loaded.';note.hidden=true}
}
// Shows saved artwork straight away, so looking at it and attaching it is the next thing on the screen.
async function lead(message){
 const path=savedPath;let notice='';
 try{notice=await refresh()}catch(e){if(e.stopped)throw e;say(message+' The list could not be refreshed: '+e.message);return}
 const a=assets.find(x=>x.object_path===path&&x.campaign_id===chosen()?.id);
 if(a)await openAsset(a,message+notice).catch(e=>{if(e.stopped)throw e;say(message+notice+' Open it under “Imported artwork”.')});else say(message+notice);
}
$('email-login').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;spot(button);try{await session.sendLink($('link-email').value);say('If your account can sign in, check your email. Open the link in this browser.')}catch(e){say(e.message)}finally{button.disabled=false}};
$('login').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;spot(button);say('Signing in…');try{await session.signIn($('email').value,$('password').value);$('password').value='';await enter();spot(null);const notice=await refresh();say('Signed in.'+notice)}catch(e){if(!e.stopped)say(e.message)}finally{button.disabled=false}};
$('retry').onclick=async()=>{const button=$('retry');button.disabled=true;spot(button);say('Checking access…');try{await enter();spot(null);const notice=await refresh();say('Access restored. Your entries were kept.'+notice)}catch(e){if(!e.stopped)say(e.message)}finally{button.disabled=false}};
$('logout').onclick=()=>{session.signOut();lock();say('Signed out.')};
$('campaign').onchange=()=>{const next=$('campaign').value,cleared=gone&&next&&next!==gone.id?gone.name:'';clearView();if(selected.campaign||cleared){$('affiliate-form').reset();$('image-form').reset()}if(next)gone=null;selected={campaign:next};render();if(cleared){spot(null);say('Entries made for “'+cleared+'” were cleared.')}};
$('refresh').onclick=()=>perform(async()=>clearView(),$('refresh'));
$('reference-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget,file=$('reference-file').files[0],kind=$('reference-type').value,text=$('reference-note').value,confirmed=$('reference-confirm').checked,finish=settle(form);perform(async()=>{if(!confirmed)throw Error('Verify source and authorized use');const saved=await upload(file,kind,null,null,documented(text,'the source and authorized use'),'Reference saved privately.');finish();say(saved)},form.querySelector('button'))};
$('image-form').onsubmit=e=>{e.preventDefault();const form=e.currentTarget,file=$('image-file').files[0],campaign=chosen()?.id,likeness=$('likeness').value,text=$('image-note').value,type=picked('image-type'),shown=picked('people'),informed=!file||told.has(file),finish=settle(form);perform(async()=>{if(!campaign)throw Error('Choose a campaign');if(!shown)throw Error('Choose who is shown on the image');if(shown==='other')throw Error(otherAdult());if(shown==='none'&&!people)throw Error('Artwork without a person is not available yet: it needs a database update that has not been applied.');if(withAmanda(shown)&&!likeness)throw Error('Amanda is shown, so choose the authorized likeness reference. Save one in the private reference library first if there is none.');if(!type)throw Error('Choose how the image was made');if(!informed){const r=await prepared(file).catch(()=>null),hint=r&&!r.ai&&hints(file,r);if(hint)throw Error('Nothing was saved yet. '+hint+' Then press “Save artwork” again.')}const saved=await upload(file,'campaign_image',campaign,withAmanda(shown)?likeness:null,documented(text,'how the image was made'),'Image stored privately. Next: compare it with the product and attach it.',type,people?shown:'');finish();showPeople();await lead(saved)},form.querySelector('button'),false)};
// An answer about a child belongs to one file: choosing or clearing a file forgets it.
$('reference-file').onchange=window.RoseReferenceCheck.clearAnswer;$('image-file').onchange=()=>{window.RoseReferenceCheck.clearAnswer();chooseFile()};$('image-form').onreset=()=>{fileNote('');onlyAI('image-type',false)};
// iPhones hand over a JPEG when HEIC is not on the list, which is quicker and always works. Computers would hide the file.
if(!navigator.maxTouchPoints)$('image-file').accept+=',image/heic,image/heif,.heic,.heif';
for(const i of document.querySelectorAll('input[name="people"]'))i.onchange=()=>{window.RoseReferenceCheck.clearAnswer();showPeople()};
for(const i of document.querySelectorAll('input[name="people-fix"]'))i.onchange=fixPeople;
$('image-evidence').oninput=()=>{if(view)draftReview={asset:view.asset.id,text:$('image-evidence').value}};
$('attach-form').onsubmit=e=>{e.preventDefault();const asset=view?.asset,blob=view?.blob,campaign=chosen()?.id,confirmed=$('image-confirm').checked,text=$('image-evidence').value,stated=$('image-confirm').parentNode.textContent.trim();perform(async()=>{if(!asset||!confirmed||asset.campaign_id!==campaign)throw Error('Review the selected campaign image first');
 links.refuse(text);const noted=window.RoseReferenceCheck.answered(asset,tasks),child=await mayUseSaved(asset,blob),evidence=(stated+' '+text.trim()).trim()+(child&&!noted?' '+child:''),showing=gates?.get(campaign);
 if(showing?.publication?.state==='live'&&!window.confirm('This takes a published campaign off the website: '+links.hide(chosen()?.product?.name||'this campaign')+'.\n\nIt can be published again after a new review. Continue?'))throw Error('Nothing was changed.');
 await recordEvidence('attach_asset',{p_campaign:campaign,p_asset:asset.id,p_evidence:evidence},'image',o=>o.asset_id===asset.id);draftReview=null;if(view?.asset.id===asset.id)clearView();spot($('artwork-title'));say('Reviewed image attached. Next: the ShopMy link if it is missing, then the combined review in Executive Command Center.')},e.currentTarget.querySelector('button'))};
// For answers from the database: without one, the change may or may not have been saved.
const unsure=e=>{if(e.stopped)throw e;throw uncertain(e)?Error('This was not confirmed as saved. Press Refresh to see what is recorded, then try again.'):Object.assign(Error(e.message),{refresh:true})};
const together=group=>group.length?', also for '+(group.length===1?'the other record':'the '+group.length+' other records')+' of this picture':'';
// Sends only what differs from the record as it was opened. The database refuses it if someone changed the record since.
async function correct(a,blob){
 let extra='',group=[],different=[];const later=[],change={},text=$('fix-note').value.trim();
 // The line about the clean copy is not shown in the form and always stays.
 if(text!==clean.own(a.source_note).trim())change.note=clean.own(documented(text,'the source and authorized use'))+clean.added(a.source_note);
 if(a.kind==='campaign_image'){
  const type=picked('type-fix'),shown=picked('people-fix'),reference=next.withoutAmanda(shown)?null:$('likeness-fix').value||null;
  if(view?.ai&&type!=='ai')throw Error(AI_ONLY);
  if(shown&&shown!==a.people)change.people=shown;
  if(reference!==(a.reference_id||null)&&!next.withoutAmanda(shown))change.reference=reference;
  if(withAmanda(change.people)&&!reference)throw Error('Amanda is shown, so choose the authorized likeness reference');
  if(type&&type!==a.image_type){
   change.image_type=type;
   if(type!=='ai'){
    ({extra,group,different}=await mayBe(type,a,blob));
    const note=clean.amend(a.source_note,{words:change.note===undefined?undefined:clean.own(change.note),different,drop:true});if(note!==a.source_note)change.note=note;
   }
  }
 }
 if(change.people==='none'&&window.RoseReferenceCheck.shows(window.RoseReferenceCheck.answered(a,tasks)))throw Error('Not saved: someone said that this picture shows a child, so “No person is shown” cannot be right. A “Yes” stays with the file. If it was wrong, choose another picture.');
 if(change.people==='none'&&next.withAdults(a.people))throw Error('Not saved: it is recorded that this picture shows another adult, so “No person is shown” cannot be right. If the record was wrong, choose another picture.');
 const known=change.people||a.people;
 if((known==='children'||next.withAdults(known))&&change.image_type==='ai')throw Error('Not saved: a picture of '+(known==='children'?'a child':'another adult or a child')+' must not be made or changed with AI. Choose a real photo.');
 if(change.people&&change.people!=='none'){const child=await mayUseSaved(a,blob,{again:a.people==='none',type:change.image_type||a.image_type,people:change.people,later});change.note=clean.answer(change.note??a.source_note,child)}
 if(!Object.keys(change).length)throw Error('Nothing was changed, so nothing was saved.');
 if(change.reference||withAmanda(change.people))await mayRefer(change.reference||a.reference_id,'Not saved: ');
 if(change.note?.length>1500)throw Error('The note is too long. Shorten it a little.');
 // With an answer to write down, the question about live campaigns comes first, so that "Cancel" leaves nothing behind.
 const mine=epoch,named=group.length||later.length?await agree(a,group,change.image_type):[];await record(later,reason=>Error('Not saved: '+reason+'Nothing was changed. Try again.'));alive(mine);await correctGroup(a,group,change.image_type,different,named);
 const r=await sendCorrection(a,change,named);extra+=elsewhere(later);
 return r?.changed!==true?'It was already recorded this way. Nothing was changed.':'Correction saved'+together(group)+'.'+(r.attach_again?' Next: open the artwork, look at it and attach it again. Then it needs a new combined review.':r.review_again?' Next: a new combined review in Executive Command Center.':'')+extra;
}
$('type-form').onsubmit=e=>{e.preventDefault();const wanted=view,type=picked('type-fix');perform(async()=>{if(!wanted||view!==wanted)throw Error('Open the image again first');
 if(people){const message=await correct(wanted.asset,wanted.blob);clearView();spot($('artwork-title'));say(message);return}
 if(!type)throw Error('Choose how the image was made');
 if(wanted.ai&&type!=='ai')throw Error(AI_ONLY);
 const {extra,group}=type==='ai'?{extra:'',group:[]}:await mayBe(type,wanted.asset,wanted.blob);
 if(group.length){await agree(wanted.asset,group,type);await correctGroup(wanted.asset,group,type)}
 try{await rpc('set_image_type',{p_asset:wanted.asset.id,p_type:type})}catch(e){if(e.stopped)throw e;throw Error(uncertain(e)?'This was not confirmed as saved. Try again.':e.message)}
 clearView();spot($('artwork-title'));say('Image type recorded'+together(group)+'. View the image again to attach it.'+extra)},$('fix-save'))};
// The earlier record and file stay. The copy is new artwork with the same answers, so it needs its own look and review.
$('clean-make').onclick=()=>{const wanted=view,campaign=chosen()?.id;perform(async()=>{
 if(!wanted||view!==wanted||wanted.asset.campaign_id!==campaign)throw Error('Open the image again first');
 // Someone may have made the copy, or corrected the answers, since this was opened.
 await refresh();const a=assets.find(x=>x.id===wanted.asset.id),c=chosen();
 if(!a||c?.id!==campaign)throw Error('This artwork is no longer available. Refresh and choose the campaign again.');
 const copy=copyFor(a);if(copy){await openAsset(copy,'This is the clean copy. Next: compare it with the product and attach it.');return}
 const why=stale(a,c)?'The product changed after this artwork was made. Import artwork for the current product.':next.artworkProblem(a,assets);if(why)throw Error(why);
 wanted.file??=new File([wanted.blob],'This picture',{type:wanted.blob.type});
 await lead(await upload(wanted.file,'campaign_image',campaign,a.reference_id,a.source_note,'Clean copy saved. Next: compare it with the product and attach it.',a.image_type,a.people||'',a));
},$('clean-make'),false)};
// Allowing a disabled reference again is a way in as well, so it is checked first; then the press goes on.
const checked=new WeakSet();$('reference-toggle').addEventListener('click',e=>{const wanted=view,button=$('reference-toggle');if(!wanted?.asset.disabled_at||checked.has(wanted))return;e.stopImmediatePropagation();perform(async()=>{await mayUseSaved(wanted.asset,wanted.blob);checked.add(wanted)},button,false).then(()=>{if(view===wanted&&checked.has(wanted))button.click()})});
$('reference-toggle').onclick=()=>{const wanted=view;perform(async()=>{if(!wanted||view!==wanted)throw Error('Open the reference again first');const allow=!!wanted.asset.disabled_at;await rpc('set_reference_use',{p_reference:wanted.asset.id,p_allowed:allow}).catch(unsure);clearView();spot($('references-title'));say(allow?'New artwork may use this reference again.':'Disabled for new use. Nothing was deleted, and approved campaigns stay as they are.')},$('reference-toggle'))};
const shop=window.RoseShopmyStep.create({rest,rpc,say,spot,perform,recordEvidence,chosen});
// Access is confirmed again before private bytes leave the page.
$('download').onclick=()=>{const wanted=view;if(wanted)perform(async()=>{if(view!==wanted)throw Error('Open the image again to download it');fileDownload(wanted.blob,wanted.asset.object_path.split('/').pop());say('Download started.')},$('close-preview'),false)};
$('close-preview').onclick=clearView;
$('packet').onclick=()=>perform(async()=>{const c=chosen();if(!c)return;const packet={campaign_id:c.id,product:c.product,creative_brief:tasks.find(t=>t.campaign_id===c.id&&t.kind==='creative')?.output||null,caption:tasks.find(t=>t.campaign_id===c.id&&t.kind==='copy')?.output||null,authorized_reference_ids:assets.filter(a=>a.kind==='likeness'&&!a.disabled_at).map(a=>a.id),instructions:'Use only an authorized reference. If you pick one by hand from the private album, use it directly in the image tool and do not record the album link. Preserve exact product design. Do not imply Amanda actually used the product. Never use or send a picture that shows, or might show, a child or another real adult. When importing the finished image, record truthfully who is shown and whether it is a real photo, a layout made from a photo, or made or changed with AI, in whole or in part. Say so wherever an AI image is posted.'};const brief=JSON.stringify(links.hide(packet),null,2);fileDownload(new Blob([brief],{type:'application/json'}),'campaign-'+c.id+'.json');say('Production brief downloaded.'+(brief===JSON.stringify(packet,null,2)?'':' Text containing a private photo link was left out.'))},$('packet'),false);
session.watch(recheck);
(async()=>{
 let linkError='';try{await session.completeLink()}catch(e){linkError=e.message;say(linkError)}
 try{if(await authorize())await refresh();else if(session.problem())say([linkError,session.problem()].filter(Boolean).join(' '))}
 catch(e){if(!e.stopped)say([linkError,e.message].filter(Boolean).join(' '))}
})();
})();
