(function(){
'use strict';
const $=id=>document.getElementById(id),cfg=window.ROSE_SUPABASE,session=window.RoseAdminSession;
const bucket='rose-executive-assets', allowed={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};
let token='',campaigns=[],assets=[],tasks=[],busy=false,view=null,viewUrl=null,viewRevision=0;
const say=s=>{$('status').textContent=s}, el=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value||'';if(cls)n.className=cls;return n};
const chosen=()=>campaigns.find(c=>c.id===$('campaign').value), pathFor=p=>p.split('/').map(encodeURIComponent).join('/');
const stale=(a,c)=>Date.parse(a.source_revision)!==Date.parse(c.product?.source_updated_at),taskFor=(c,kind)=>tasks.find(t=>t.campaign_id===c.id&&t.kind===kind),attached=(a,c)=>{const t=taskFor(c,'image');return t?.status==='done'&&t.output?.asset_id===a.id};
// No status means the network failed; 5xx may still have been applied. Either can be retried safely.
const uncertain=e=>!e.status||e.status>=500||e.status===408||e.status===429;
const locked=()=>session.problem()||'Sign in required';
const steps=[['creative','Creative brief'],['copy','Draft caption'],['affiliate','ShopMy link'],['image','Reviewed artwork'],['quality','Combined quality review'],['distribution','Publication']];
const nextStep={creative:'Waiting for the scheduled worker to draft the creative brief.',copy:'Waiting for the scheduled worker to draft the caption.',affiliate:'Record the verified ShopMy link in ShopMy attribution below.',image:'Import finished artwork, view it, then attach the reviewed image.',quality:'Ready for the separate combined quality review. This page cannot approve it.',distribution:'Preparation recorded. Nothing has been published from this page; publication is a separate, verified step.'};
let pendingUpload=null;
async function request(path,method='GET',body,contentType){
 if(!token)throw Error('Administrator session required');
 const r=await fetch(cfg.url+path,{method,cache:'no-store',headers:{apikey:cfg.key,Authorization:'Bearer '+token,...(contentType?{'Content-Type':contentType}:{}),...(contentType&&contentType!=='application/json'?{'x-upsert':'false'}:{})},body});
 if(!r.ok){const d=await r.json().catch(()=>null);const e=Error(d?.message||d?.error||'Request failed ('+r.status+')');e.status=Number(d?.statusCode)||r.status;e.duplicate=e.status===409||d?.error==='Duplicate';throw e}
 return r;
}
const rest=async path=>(await request('/rest/v1/'+path)).json();
const rpc=async(name,body)=>(await request('/rest/v1/rpc/rose_exec_'+name,'POST',JSON.stringify(body),'application/json'));
async function authorize(){let s=null;try{s=await session.ensure()}catch{}token=s?.access_token||'';$('auth').hidden=!!s;$('workspace').hidden=!s;$('mode').textContent=s?'Private workspace':'Sign in required';if(!s)clearView();return !!s}
function clearView(){viewRevision++;if(viewUrl)URL.revokeObjectURL(viewUrl);viewUrl=null;view=null;$('preview').removeAttribute('src');$('viewer').hidden=true;$('attach-form').hidden=true;$('attach-form').reset()}
function fileDownload(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function assetCard(a){const row=el('article','','item');row.append(el('strong',a.kind.replaceAll('_',' ')),el('p',a.source_note,'muted'),el('p',new Date(a.created_at).toLocaleString(),'muted'));const b=el('button','View private image','secondary');b.type='button';b.onclick=()=>perform(()=>openAsset(a),false);row.append(b);return row}
function render(){
 const c=chosen(),refs=assets.filter(a=>a.kind!=='campaign_image');
 $('references').replaceChildren(...refs.map(assetCard));if(!refs.length)$('references').append(el('p','No authorized references saved.','muted'));
 const previous=$('likeness').value;const likeness=refs.filter(a=>a.kind==='likeness');
 $('likeness').replaceChildren(new Option(likeness.length?'Choose authorized likeness':'No likeness references saved',''),...likeness.map(a=>new Option(a.source_note.slice(0,85),a.id)));if(likeness.some(a=>a.id===previous))$('likeness').value=previous;
 $('brief').replaceChildren();$('handoff').replaceChildren();$('next-step').textContent='';$('artwork').replaceChildren();
 for(const id of ['packet','image-form','affiliate-form']){const n=$(id);if(n.tagName==='FORM')for(const b of n.querySelectorAll('button'))b.disabled=!c;else n.disabled=!c}
 $('image-form').querySelector('button').disabled=!c||!likeness.length;
 if(!c){$('brief').append(el('p','No active campaign selected. Assign a product in Executive Command Center.','muted'));return}
 const creative=tasks.find(t=>t.campaign_id===c.id&&t.kind==='creative');
 const affiliate=tasks.find(t=>t.campaign_id===c.id&&t.kind==='affiliate');
 const image=tasks.find(t=>t.campaign_id===c.id&&t.kind==='image');
 $('brief').append(el('strong',c.product?.name||c.id),el('p','Image: '+(image?.status||'pending')+' · ShopMy: '+(affiliate?.status||'pending'),'muted'));
 if(c.product?.url?.startsWith('https://')){const a=el('a','Open exact product');a.href=c.product.url;a.target='_blank';a.rel='noopener noreferrer';$('brief').append(a)}
 for(const [kind,label] of steps){const t=taskFor(c,kind),done=t?.status==='done',li=el('li'),head=el('div','','itemhead');head.append(el('strong',label),el('span',done?(kind==='distribution'?'Recorded':'Done'):t?.status==='blocked'?'Blocked':'Waiting','pill '+(done?'good':'warning')));li.append(head);if(!done&&t?.reason)li.append(el('p',t.reason,'muted'));$('handoff').append(li)}
 $('next-step').textContent='Next: '+nextStep[steps.find(([kind])=>taskFor(c,kind)?.status!=='done')?.[0]||'distribution'];
 if(creative?.output?.shots){const ul=el('ul');creative.output.shots.forEach(s=>ul.append(el('li',s)));$('brief').append(ul)}
 const outputs=assets.filter(a=>a.campaign_id===c.id);for(const a of outputs){const row=assetCard(a);if(stale(a,c))row.append(el('p','Stale product revision — cannot attach. Import artwork made for the current product.','muted'));else if(attached(a,c))row.append(el('span','Reviewed and attached','pill good'));else row.append(el('span','Awaiting review','pill warning'));$('artwork').append(row)}
 if(!outputs.length)$('artwork').append(el('p','No imported artwork yet.','muted'));
}
async function refresh(){
 const previous=$('campaign').value;[campaigns,assets]=await Promise.all([rest('rose_exec_campaigns?select=*&status=neq.archived&order=created_at.desc&limit=100'),rest('rose_exec_assets?select=*&order=created_at.desc&limit=500')]);
 const ids=campaigns.map(c=>c.id);tasks=ids.length?await rest('rose_exec_tasks?select=*&campaign_id=in.('+ids.join(',')+')&limit=600'):[];
 $('campaign').replaceChildren(new Option(campaigns.length?'Choose campaign':'No active campaigns',''),...campaigns.map(c=>new Option(c.product?.name||c.id,c.id)));
 $('campaign').value=campaigns.some(c=>c.id===previous)?previous:(campaigns[0]?.id||'');render();
}
async function perform(fn,reload=true){if(busy)return;busy=true;say('Working…');try{if(!await authorize())throw Error(locked());
 await fn();if($('status').textContent==='Working…')say('Done.');
 if(reload)try{await refresh()}catch(e){say($('status').textContent+' The list could not be refreshed: '+e.message)}
}catch(e){if(e.refresh)await refresh().catch(()=>{});say(e.message)}finally{busy=false}}
async function upload(file,kind,campaign,reference,note){
 if(!file)throw Error('Choose an image first');
 const bad=reason=>Error('“'+file.name+'” was not saved: '+reason);
 if(!allowed[file.type])throw bad('only JPEG, PNG or WebP is accepted here.');
 if(file.size===0)throw bad('the file is empty.');
 if(file.size>10485760)throw bad('it is '+(file.size/1048576).toFixed(1)+' MB; the limit is 10 MB.');
 // A file extension or MIME alone is not proof of valid image content.
 try{(await createImageBitmap(file)).close()}catch{throw bad('the image is damaged or is not really a '+allowed[file.type].toUpperCase()+'.')}
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
 // Saving the same image again after an unconfirmed attempt resumes that upload, so bytes are never stored twice.
 const key=[hash,kind,campaign,reference].join('|');
 if(pendingUpload?.key!==key)pendingUpload={key,stored:false,path:(campaign?'campaigns/'+campaign:'references')+'/'+crypto.randomUUID()+'.'+allowed[file.type]};
 const job=pendingUpload;
 const put=()=>request('/storage/v1/object/'+bucket+'/'+pathFor(job.path),'POST',file,file.type).catch(e=>{if(!e.duplicate)throw e});
 if(!job.stored){
  try{await put().catch(e=>{if(uncertain(e))return put();throw e})}
  catch(e){if(uncertain(e))throw bad('the upload was not confirmed. Your entries are kept; press save again to resume.');pendingUpload=null;throw bad(e.message)}
  job.stored=true;
 }
 const register=async()=>(await rpc('register_asset',{p_path:job.path,p_kind:kind,p_campaign:campaign,p_reference:reference,p_note:note})).json();
 try{const id=await register().catch(e=>{if(uncertain(e))return register();throw e});pendingUpload=null;return id}
 catch(e){
  if(uncertain(e))throw bad('it is stored privately but not yet registered. Your entries are kept; press save again to finish.');
  pendingUpload=null;
  if(/provenance differs/i.test(e.message))throw Object.assign(bad('it was already registered by the earlier attempt with its original note. Check the list.'),{refresh:true});
  // Storage policy only permits deleting an object that no registered asset uses.
  const cleaned=await request('/storage/v1/object/'+bucket+'/'+pathFor(job.path),'DELETE').then(()=>true,()=>false);
  throw Object.assign(bad(e.message+(cleaned?'. The unregistered upload was removed.':'. An unregistered private file remains at '+job.path+'.')),{refresh:true});
 }
}
// A lost reply is not a failure: read the task back before deciding.
async function recordEvidence(name,body,kind,confirmed){
 try{await rpc(name,body)}
 catch(e){
  if(!uncertain(e))throw Object.assign(Error(/revision changed|Current campaign image not found/i.test(e.message)?'The product changed after this was prepared, so nothing was attached. Refresh the campaign and review again.':e.message),{refresh:true});
  let task;try{[task]=await rest('rose_exec_tasks?select=status,output&campaign_id=eq.'+body.p_campaign+'&kind=eq.'+kind)}catch{}
  if(!(task?.status==='done'&&confirmed(task.output||{})))throw Error('This was not confirmed as saved. Your entries are kept; try again.');
 }
}
async function openAsset(a){
 clearView();const rev=viewRevision;
 const r=await request('/storage/v1/object/authenticated/'+bucket+'/'+pathFor(a.object_path));const blob=await r.blob();
 if(rev!==viewRevision)return;if(!allowed[blob.type])throw Error('Stored file is not an approved image format');
 view={asset:a,blob};viewUrl=URL.createObjectURL(blob);$('preview').src=viewUrl;$('preview-note').textContent=a.source_note;$('viewer').hidden=false;
 const c=chosen();$('attach-form').hidden=!(a.kind==='campaign_image'&&c?.id===a.campaign_id&&!stale(a,c)&&!attached(a,c));say('Private image loaded.');$('viewer').scrollIntoView({behavior:'smooth',block:'start'});
}
$('email-login').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;try{await session.sendLink($('link-email').value);say('If your account can sign in, check your email. Open the link in this browser.')}catch(e){say(e.message)}finally{button.disabled=false}};
$('login').onsubmit=async e=>{e.preventDefault();try{await session.signIn($('email').value,$('password').value);$('password').value='';if(!await authorize())throw Error(locked());await refresh();say('Signed in.')}catch(e){say(e.message)}};
$('logout').onclick=async()=>{if(busy)return;clearView();await session.signOut();token='';assets=[];campaigns=[];tasks=[];pendingUpload=null;$('campaign').replaceChildren();$('brief').replaceChildren();$('handoff').replaceChildren();$('next-step').textContent='';$('references').replaceChildren();$('artwork').replaceChildren();$('reference-form').reset();$('image-form').reset();$('affiliate-form').reset();await authorize();say('Signed out.')};
$('campaign').onchange=()=>{clearView();$('affiliate-form').reset();$('image-form').reset();render()};
$('refresh').onclick=()=>perform(async()=>clearView());
$('reference-form').onsubmit=e=>{e.preventDefault();perform(async()=>{if(!$('reference-confirm').checked)throw Error('Verify source and authorized use');await upload($('reference-file').files[0],$('reference-type').value,null,null,$('reference-note').value);$('reference-form').reset();say('Reference saved privately.')})};
$('image-form').onsubmit=e=>{e.preventDefault();perform(async()=>{const c=chosen();if(!c||!$('likeness').value)throw Error('Choose campaign and authorized reference');await upload($('image-file').files[0],'campaign_image',c.id,$('likeness').value,$('image-note').value);$('image-form').reset();say('Image stored privately. View it to review and attach.')})};
$('attach-form').onsubmit=e=>{e.preventDefault();perform(async()=>{if(!view||!chosen()||!$('image-confirm').checked||view.asset.campaign_id!==chosen().id)throw Error('Review the selected campaign image first');const asset=view.asset.id;await recordEvidence('attach_asset',{p_campaign:chosen().id,p_asset:asset,p_evidence:$('image-evidence').value},'image',o=>o.asset_id===asset);clearView();say('Reviewed image attached. Combined quality and publication are still separate.')})};
$('affiliate-form').onsubmit=e=>{e.preventDefault();perform(async()=>{if(!chosen()||!$('affiliate-confirm').checked)throw Error('Verify account attribution first');const url=$('affiliate-url').value.trim();await recordEvidence('attach_affiliate',{p_campaign:chosen().id,p_url:url,p_evidence:$('affiliate-note').value},'affiliate',o=>o.url===url&&o.evidence===$('affiliate-note').value.trim());$('affiliate-form').reset();say('Account attribution evidence recorded. No publication performed.')})};
$('download').onclick=()=>{if(view)fileDownload(view.blob,view.asset.object_path.split('/').pop())};
$('close-preview').onclick=clearView;
$('packet').onclick=()=>{const c=chosen();if(!c)return;const packet={campaign_id:c.id,product:c.product,creative_brief:tasks.find(t=>t.campaign_id===c.id&&t.kind==='creative')?.output||null,caption:tasks.find(t=>t.campaign_id===c.id&&t.kind==='copy')?.output||null,authorized_reference_ids:assets.filter(a=>a.kind==='likeness').map(a=>a.id),instructions:'Use only an authorized reference. Preserve exact product design. Label AI imagery; do not imply Amanda actually used the product. Import the real result for review.'};fileDownload(new Blob([JSON.stringify(packet,null,2)],{type:'application/json'}),'campaign-'+c.id+'.json')};
(async()=>{
 let linkError='';try{await session.completeLink()}catch(e){linkError=e.message;say(linkError)}
 try{if(await authorize())await refresh();else if(session.problem())say([linkError,session.problem()].filter(Boolean).join(' '))}
 catch(e){say([linkError,e.message].filter(Boolean).join(' '))}
})();
})();
