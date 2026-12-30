(function(){
'use strict';
const $=id=>document.getElementById(id), session=window.RoseAdminSession, config=window.ROSE_SUPABASE, links=window.RoseAlbumLinks, next=window.RoseCampaignNext;
const blank=()=>({campaigns:[],assets:null,tasks:[],agents:[],events:[],settings:{},gates:new Map(),gateError:'',problems:null});
let token='', data=blank(), loading=false, searchRevision=0, searchTimer, artworkUrls=[];
const text=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value==null?'':String(value);if(cls)n.className=cls;return n};
const pill=(value,good=false,warn=false)=>text('span',value,'pill'+(good?' good':warn?' warning':''));
const date=value=>value?new Date(value).toLocaleString():'Not run yet';
const say=(message,link)=>{$('status').textContent=links.hide(message||'');if(link)$('status').append(' ',link)};
// The page belongs to one administrator (owner). Every lock starts a new epoch: running requests are aborted,
// late replies are ignored and actions already submitted never continue under a later sign-in.
let epoch=0,live=new AbortController(),owner='',account='',signOutMark=session.mark(),refused=false;
// Typed reviews by campaign and evidence fingerprint. Kept for the same administrator, never after a sign-out.
const drafts=new Map();
const OTHER='A different administrator is now signed in. Nothing was saved.';
const locked=()=>session.problem()||'Sign in to continue';
const stopped=()=>Object.assign(Error('Stopped'),{stopped:true}),alive=mine=>{if(mine!==epoch)throw stopped()};
// The account behind a stored session. Sessions saved by earlier versions hold no user id, but their token
// does. This can only close the page early; opening it always needs a verified session.
function who(s){
 try{const id=JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).sub;if(id)return String(id)}catch{}
 return String(s?.email||'').trim().toLowerCase();
}
const names={creative:'Creative direction',copy:'Campaign copy',affiliate:'Affiliate link',image:'Image production',quality:'Quality review',distribution:'Distribution'};
async function request(path,method='GET',body,prefer){return call('/rest/v1/'+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(prefer?{Prefer:prefer}:{})},body:body?JSON.stringify(body):undefined},async r=>{
 const payload=await r.json().catch(()=>null);if(!r.ok)throw Object.assign(Error(payload?.message||'Executive request failed ('+r.status+')'),{answered:true,status:r.status,code:payload?.code});return payload})}
async function call(path,options,read){
 if(!token)throw Error('Administrator session required');
 const mine=epoch;
 try{const value=await read(await fetch(config.url+path,{...options,cache:'no-store',signal:live.signal,headers:{...options.headers,apikey:config.key,Authorization:'Bearer '+token}}));alive(mine);return value}
 catch(e){alive(mine);throw e}
}
async function rpc(name,body={}){return request('rpc/rose_exec_'+name,'POST',body)}
// Readiness is always the live database answer; a missing or failed gate is never shown as ready.
async function gateStatus(ids){if(!ids.length)return {gates:new Map(),gateError:''};try{const rows=await rpc('publication_queue',{p_campaigns:ids});return {gates:new Map((rows||[]).map(g=>[g.campaign_id,g])),gateError:''}}catch(e){if(e.stopped)throw e;return {gates:new Map(),gateError:'Publication gate unavailable: '+e.message}}}
// Files and publications an administrator should deal with. Null: website publishing is not installed or not answering.
async function publicProblems(){try{return await rpc('release_problems')}catch(e){if(e.stopped)throw e;return null}}
const releaseArtwork=()=>{artworkUrls.forEach(u=>URL.revokeObjectURL(u));artworkUrls=[]};
const privateArtwork=(path,headers={})=>call('/storage/v1/object/authenticated/rose-executive-assets/'+path.split('/').map(encodeURIComponent).join('/'),{headers},async r=>{if(!r.ok)throw Object.assign(Error('Private artwork could not be loaded ('+r.status+')'),{status:(await storageReply(r)).status});return r.blob()});
async function artwork(path){await verified();const blob=await privateArtwork(path);const url=URL.createObjectURL(blob);artworkUrls.push(url);return {url,blob}}
const publicFile='/storage/v1/object/rose-campaign-public/';
// Storage reports some errors as HTTP 400 with the real status in the body.
const storageReply=async r=>{const d=await r.json().catch(()=>null);return {ok:r.ok,status:Number(d?.statusCode)||r.status,message:d?.message||'storage error '+r.status,duplicate:!r.ok&&(d?.error==='Duplicate'||r.status===409||String(d?.statusCode)==='409')}};
async function extras(blob){const {type,found}=window.RoseImageMetadata.inspect(await blob.arrayBuffer());return {type,found}}
const extrasText='This picture carries hidden details that could reveal private information, so it cannot be made public. Make a clean copy of it, then review that copy. Your answers are kept.';
const studio=(label,campaign,at='campaign')=>{const a=text('a',label);a.href='executive-creative.html#'+at+'='+campaign;return a},cleanLink=campaign=>studio('Make a clean copy',campaign,'artwork');
// Returns how many files remain. Storage answers "not found" both for a missing file and for a refused
// deletion, so the database's own list decides.
async function removeAll(paths){
 if(!paths.length)return 0;
 for(const path of paths)try{await call(publicFile+encodeURIComponent(path),{method:'DELETE'},storageReply)}catch(e){if(e.stopped)throw e}
 const now=await publicProblems();return now?now.files.filter(f=>paths.includes(f.path)).length:paths.length;
}
const cached='Copies already loaded by browsers or the delivery network can last about five more minutes.';
const listFiles=body=>call('/storage/v1/object/list/rose-executive-assets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},r=>{if(!r.ok)throw Error('File list unavailable');return r.json()});
const comparing=what=>{const mine=epoch;return {list:listFiles,read:path=>privateArtwork(path),head:path=>privateArtwork(path,{Range:'bytes=0-262143'}),progress:(n,all)=>{if(mine===epoch&&all>3)say('Comparing with '+what+': '+n+' of '+all+'…')}}};
const nameOf=a=>'“'+links.hide(window.RoseImagePrepare.own(a.source_note)).slice(0,60)+'”, saved '+date(a.created_at);
// Damaged in storage: disabling the photo changes nothing, because its file could still be the published picture.
async function cannotCompare(e){
 if(e.missing)return 'The likeness photo used for this artwork is no longer stored. Choose another saved likeness photo in Creative Production.';
 if(!e.unreadable)return 'The artwork could not be compared with the private reference photos, so nothing was made public. Try again.';
 const [a]=await request('rose_exec_assets?select=*&object_path=eq.'+encodeURIComponent(e.path)).catch(()=>[]);
 return 'The artwork cannot be compared with one private photo, because the stored file of that photo is damaged: '+(a?nameOf(a)+' (record '+a.id.slice(0,8)+')':'an unfinished upload that is not in the list')+'. Nothing was made public. Try once more. If this stays, save a good copy of that photo in Creative Production, and ask the person who runs the Supabase project to delete the damaged file. Disabling the photo does not help.';
}
// Artwork may have been saved before Creative Production checked it, or another way, so it is compared again here.
async function isReference(art,blob){
 const none=next.withoutAmanda(art.people);
 // Without Amanda there is no likeness of its own, so every saved reference is known instead.
 const saved=await request('rose_exec_assets?select=object_path&kind='+(none?'in.(likeness,pose)&limit=1000':'eq.likeness&id=eq.'+encodeURIComponent(art.reference_id)));
 return window.RoseReferenceCheck.matches(blob,none?saved.map(a=>a.object_path):saved[0].object_path,comparing('your private photos'));
}
// Artwork may have been attached before Creative Production asked about children. An answer given here goes into the activity
// log, which changes neither the approval nor a live campaign.
const reviewed=c=>{const r=data.gates.get(c)?.review;return r?.matches?String(r.evidence||''):''},childNoted=(c,art)=>window.RoseReferenceCheck.answered(art,data.tasks.filter(t=>t.campaign_id===c))||window.RoseReferenceCheck.says(reviewed(c));
// What a permission is needed for, as the start of a sentence, or ''.
const permissionFor=(c,art)=>{const child=window.RoseReferenceCheck.shows(childNoted(c,art||{})),adult=next.withAdults(art?.people);return child&&adult?'A child and another adult are shown':adult?'Another adult is shown':child?'A child is shown':''},withdraw='If a permission is withdrawn, take down every campaign with this photo. The same file then needs a new confirmation before it can be published again. Rejecting a campaign also ends the confirmation. Posts on other sites have to be deleted there.';
async function mayUse(c,art,blob,what,type=art.image_type){
 const mine=epoch;try{return await window.RoseReferenceCheck.mayUse([blob],{send:(name,body)=>request('rpc/'+name,'POST',body),log:request,campaign:c,people:art.people||'',saved:true,answer:childNoted(c,art),type,note:art.source_note,publicText:data.gates.get(c)?.preview?.caption||'',account:owner,bad:reason=>Error(what+': '+reason)})}catch(e){alive(mine);throw e}
}
// The same picture may be saved as AI elsewhere, for example when its clean copy was downloaded and imported again. A person
// compares each pair that was not compared before. Answers false when the review must be done again first.
async function notAI(id,art,blob){
 const mine=epoch,clean=window.RoseImagePrepare,link=studio('Correct it in Creative Production',id,'artwork');
 let found;try{found=await window.RoseReferenceCheck.savedAI(blob,{except:art.id,note:art.source_note,rows:offset=>request('rose_exec_assets?select=*&kind=eq.campaign_image&order=created_at.desc,id&limit=1000&offset='+offset),...comparing('saved AI pictures')})}
 catch(e){alive(mine);throw Error('Not published. The artwork could not be compared with the saved AI pictures, so nothing was made public. Try again.')}
 alive(mine);if(found.matches.some(m=>!m.known))say('Compare the two pictures.');
 let answer;try{answer=await window.RoseReferenceCheck.decide(found.matches,blob,{name:nameOf(art),hide:links.hide})}
 catch(e){alive(mine);throw Error('Not published. '+(e.unanswered?'The question about the two pictures was not answered. Nothing was changed.':e.message))}
 alive(mine);const [twin]=answer.same;
 if(twin)throw Object.assign(Error('Not published. This artwork is recorded as made without AI, but the same picture is also saved as AI: '+nameOf(twin.asset)+'. '+(twin.said?'Its file said so. Correct the image type of this artwork, then review it again.':'Correct whichever record is wrong, then review again.')),{link});
 if(answer.different.length){
  // The reviewer must see this answer, so it goes into the record first. That ends the approval.
  if(!('people' in art))throw Error('Not published. Your answer can only be recorded after the artwork database update. Import the picture again as new artwork in Creative Production and answer there; that works now.');
  const note=clean.amend(art.source_note,{different:answer.different.map(m=>m.asset.id)});if(note.length>1500)throw Object.assign(Error('Not published. The note of this artwork is too long to add your answer. Shorten it first.'),{link});
  const body={p_asset:art.id,p_seen:{note:art.source_note,image_type:art.image_type,people:art.people,reference:art.reference_id},p_change:{note}};
  const send=more=>rpc('correct_artwork',{...body,...more}).catch(e=>{if(e.stopped||e.answered)throw e;throw Error('Not published. It is not confirmed that your answer was recorded. Press Refresh, then try again.')});
  let r=await send();
  if(r?.confirm?.length){if(!window.confirm('Recording your answer takes a published campaign off the website: '+links.hide(r.confirm.join(', '))+'.\n\nIt can be published again after a new review. Continue?'))throw Error('Not published. Nothing was changed.');r=await send({p_confirm_live:true})}
  say('Not published yet. Your answer was recorded: different pictures. Review this campaign once more, then publish it.');return false;
 }
 const n=found.skipped.length;
 if(n&&!window.confirm((n===1?'One saved AI picture':n+' saved AI pictures')+' could not be opened, so this artwork was not compared with '+(n===1?'it':'them')+': '+found.skipped.slice(0,3).map(nameOf).join('; ')+(n>3?'; …':'')+'.\n\nPublish anyway?'))throw Error('Not published. Nothing was changed.');
 return true;
}
// Reserve a name, upload the reviewed bytes, then let the database compare both files and publish. Every
// step can be repeated: a retry continues the same reservation and never overwrites a file.
async function publishCampaign(id,fingerprint,path){
 const mine=epoch,blob=await privateArtwork(path),{type,found}=await extras(blob);alive(mine);
 if(found.length)throw Object.assign(Error('Not published. '+extrasText),{link:cleanLink(id)});
 let same,art;try{[art]=await request('rose_exec_assets?select=*&kind=eq.campaign_image&object_path=eq.'+encodeURIComponent(path));same=await isReference(art,blob)}catch(e){alive(mine);const why=await cannotCompare(e);alive(mine);throw Error('Not published. '+why)}
 alive(mine);if(same)throw Error('Not published. The artwork is the same picture as a private reference photo. Reject this campaign, then import the finished artwork in Creative Production.')
 await mayUse(id,art,blob,'Not published');
 // Removing hidden data must never turn a picture that said it was AI into a photo.
 if(window.RoseImagePrepare.saysAI(art.source_note)&&art.image_type!=='ai')throw Object.assign(Error('Not published. The file of this artwork said it was made or changed with AI, but it is recorded as something else. Correct the image type, then review it again.'),{link:studio('Correct it in Creative Production',id,'artwork')});
 if(art.image_type!=='ai'&&!await notAI(id,art,blob))return;
 say('Working…');
 const plan=await rpc('release_prepare',{p_campaign:id,p_fingerprint:fingerprint});
 if(plan.state!=='live'){
  if(plan.source_path!==path||plan.size!==blob.size||plan.mimetype!==type)throw Error('Not published. The stored file does not match the reviewed artwork; refresh and review it again.');
  let sent;try{sent=await call(publicFile+encodeURIComponent(plan.public_path),{method:'POST',headers:{'Content-Type':type,'Cache-Control':'max-age=300','x-upsert':'false'},body:blob},storageReply)}catch(e){if(e.stopped)throw e;sent=null}
  // No answer: the upload may still have arrived, so the database decides.
  if(sent&&!sent.ok&&!sent.duplicate)throw Error('Not published. The public copy could not be uploaded: '+sent.message);
 }
 const publish=()=>rpc('release_publish',{p_release:plan.release_id,p_fingerprint:fingerprint});
 let result;try{result=await publish()}catch(e){if(e.stopped||e.answered)throw e;result=await publish().catch(again=>{throw again.stopped||again.answered?again:Error('No answer from the database, so the campaign may or may not be live. Press Refresh to check. Publishing again is safe.')})}
 if(result?.state!=='live')throw Error('Publication was not confirmed. Refresh and check the campaign.');
 const left=await removeAll(result.replaced||[]);
 say('Published to the website product page. No social post was made.'+(left?' The previous public file could not be deleted; see “Public files to remove”.':''));
}
// Which picture a rejected or ended campaign used. The rejection or take-down already counts, whatever happens here.
const unknownUse=' It could not be recorded which picture this was. If it shows a child or another adult, also take down or reject every other campaign with it.';
const publicCopy=path=>call('/storage/v1/object/public/rose-campaign-public/'+encodeURIComponent(path),{},r=>{if(!r.ok)throw Error('Not found');return r.blob()});
// First the public copy, which is exactly what was shown, but not for long, because it is waiting to be deleted. Then the
// private file, if it can still be the same one.
async function shownFile(release,path){
 const mine=epoch,late=new Promise((_,fail)=>setTimeout(()=>fail(Error('No answer')),5000)),file=await Promise.race([publicCopy(path),late]).catch(()=>null);alive(mine);
 return async()=>{if(file)return file;const [r]=await request('rose_exec_releases?select=source_path,size&id=eq.'+encodeURIComponent(release)),blob=await privateArtwork(r.source_path);if(blob.size!==r.size)throw Error('Another file');return blob};
}
async function endedUse(campaign,read,message){
 say(message);if(!campaign||!await window.RoseReferenceCheck.noteUse(read,{log:request,campaign}))say(message+unknownUse);
}
async function takeDown(release,path,campaign){
 const r=await rpc('release_takedown',{p_release:release});if(r?.state!=='down')throw Error('Take down was not confirmed. Refresh and check the campaign.');
 say('Taken down from the product page. Deleting the public file…');
 const file=await shownFile(release,r.public_path||path),left=await removeAll([r.public_path||path]);
 await endedUse(campaign,file,left?'Taken down from the product page, but the public file could not be deleted. Try again under “Public files to remove”.':'Taken down, and the public file was deleted. '+cached);
}
const states={ready:'Evidence approved',on_hold:'Approved · held by an administrator',review_required:'Combined review required',review_outdated:'Evidence changed · review again',rejected:'Review rejected',incomplete:'Evidence incomplete',unknown:'Unknown campaign'};
const needs={campaign:'Active campaign',product:'Current product details',creative:'Creative brief',copy:'Campaign copy',product_unavailable:'An available product (this one expired, ended or was withdrawn)',affiliate:'Verified ShopMy link',image:'Reviewed private artwork',image_type:'How the artwork was made. Open it in Creative Production and record the image type',evidence:'A saved record does not count as evidence yet',reference_disabled:'Another likeness reference, because the one used was disabled'};
const checks={product_accuracy:'The artwork matches the exact product, color and details',people_shown:'Who is shown is recorded correctly',authorized_likeness:'The likeness reference is authorized for this use',image_type:'The image type is correct',claims_and_disclosure:'The caption makes no false claims, discloses the affiliate link and does not contradict the image type',affiliate_attribution:'The ShopMy link opens this product and credits Amanda'};
// In plain words for the reviewer. The product page has its own copy of what visitors read.
const imageTypes={photo:{is:'Real photo. No part was made or changed with AI',seen:'Campaign photo.'},layout:{is:'Layout made from a real photo or product image. No part was made or changed with AI',seen:'Campaign image made from a photo.'},ai:{is:'AI-generated or AI-edited, in whole or in part',seen:'AI-generated image, for illustration only. It is not a real photo of Amanda and does not mean she has used this product.'}};
// Which campaign step explains a missing item.
const stepOf={affiliate:'affiliate',image:'image',image_type:'image',evidence:'image',reference_disabled:'image'};
const explain=(c,kind)=>next.explain(kind,{campaign:c,tasks:data.tasks,assets:data.assets,gate:data.gates.get(c.id)});
const holds={not_published:'still a draft in Shop Manager',scheduled:'scheduled for later',unavailable:'expired or ended',not_ready:'not approved'};
function field(label,value,link){const p=text('p','');p.append(text('strong',label+': '));if(link&&/^https:\/\//i.test(value||'')){const a=text('a',value);a.href=value;a.target='_blank';a.rel='noopener noreferrer';p.append(a)}else p.append(document.createTextNode(value||'None'));return p}
// Website publication as it is right now. Social posting does not exist and is never implied.
function websitePanel(c,g){
 const p=g.publication||{},box=text('div','','website'),state=p.channel==='website'?p.state:'missing';
 const button=(label,run,cls)=>{const b=text('button',label,cls);b.type='button';b.onclick=()=>perform(async()=>{try{await run()}catch(e){if(!e.stopped)await refresh().catch(x=>{if(x.stopped)throw x});throw e}});return b};
 const down=label=>button(label,()=>takeDown(p.release_id,p.public_path,c.id),'secondary');
 if(state==='missing'||state==='unknown'){if(g.ready===true)box.append(text('p',state==='missing'?'Not published. Website publishing is not installed yet.':'Website publication could not be checked. Refresh to try again.','muted'));return box}
 if(state==='live'){
  const line=text('p','');line.append(pill('Live on website',true),document.createTextNode(' Since '+date(p.published_at)+'. '));const a=text('a','Open product page');a.href='product.html?id='+encodeURIComponent(c.product_id);a.target='_blank';a.rel='noopener';line.append(a);
  box.append(line,text('p','Website only. Social posting is not built.','muted'),...(t=>t?[text('p',t+'. '+withdraw,'muted')]:[])(permissionFor(c.id,data.assets?.find(a=>a.object_path===g.preview?.artwork_path))),down('Take down'));return box}
 if(state==='lapsed')box.append(pill('No longer showing',false,true),text('p','This campaign was published, but the product, approval or file has changed. The product page is back to the retailer link. The public file still exists until you take it down'+(p.available?' or publish the new version':'')+'.'));
 if(state==='preparing')box.append(pill('Publication unfinished',false,true),text('p','An earlier attempt did not finish. Nothing is shown on the website. Publish again to continue, or cancel it.'));
 if(p.available===true&&g.preview&&g.fingerprint)box.append(text('p','Publishing makes the approved artwork public and points this product’s shop button to '+g.preview.affiliate_url+'. The retailer link stays on record.'),button('Publish to website',()=>publishCampaign(c.id,g.fingerprint,g.preview.artwork_path)));
 else if(g.ready===true&&state==='none')box.append(text('p','Not published. It can be published once the product is releasable.','muted'));
 if(state!=='none')box.append(down(state==='lapsed'?'Take down':'Cancel publication'));
 return box;
}
// The stored result can outlive the publication; only the live answer counts as done.
function websiteTask(t,g){
 const live=g?.publication?.state==='live';
 if(t.status==='done')return live?t:{...t,status:'not current',reason:'The website publication is no longer confirmed as showing.'};
 return {...t,reason:'Website: '+(g?.publication?.channel==='website'?'not published. An administrator publishes each approved campaign above.':'publishing is not installed yet.')+' Social posting is not built.'};
}
// The worker stores one general reason. This names what is really open for this campaign.
function plainTask(c,t){const e=explain(c,t.kind);return t.status==='done'&&e.state!=='problem'||!e.text?t:{...t,status:next.words[e.state].toLowerCase(),reason:e.text}}
const leftover={ended:'Taken down or replaced; the file was not deleted',unfinished:'Publication was never finished',unknown:'Not connected to any campaign',lapsed:'No longer showing; the approval, product or file changed'};
function renderProblems(){
 const box=$('public-files'),p=data.problems;box.replaceChildren();$('public-section').hidden=!p||(!p.files.length&&!p.next);
 $('website-status').textContent=p?'Administrator only · per campaign':'Not installed or not answering';$('website-status').className='pill '+(p?'good':'warning');
 if(!p)return;
 for(const f of p.files){const row=text('article','','item'),b=text('button',f.reason==='lapsed'?'Take down and delete file':'Delete public file','secondary');b.type='button';
  b.onclick=()=>perform(async()=>{if(f.release_id&&f.reason!=='ended')await takeDown(f.release_id,f.path,f.campaign_id);else{const file=f.release_id&&f.campaign_id&&await shownFile(f.release_id,f.path);if(await removeAll([f.path]))throw Error('The public file could not be deleted. Try again, or delete it in the Supabase Storage dashboard.');const done='Public file deleted. '+cached;if(file)await endedUse(f.campaign_id,file,done);else say(done)}});
  row.append(text('strong',f.product||'Unknown file'),text('p',(leftover[f.reason]||f.reason)+' · '+f.path,'muted'),b);box.append(row)}
 if(p.next){const more=text('button','Check more published campaigns','secondary');more.type='button';more.onclick=async()=>{more.disabled=true;try{await verified();const n=await rpc('release_problems',{p_after:p.next});data.problems={files:p.files.concat(n.files),next:n.next};renderProblems()}catch(e){more.disabled=false;await report(e)}};box.append(more)}
}
function gatePanel(c){
 const g=data.gates.get(c.id),box=text('section','','gate');box.append(text('h4','Publication readiness'));
 if(!g){box.append(text('p',data.gateError||'Readiness has not been verified.','muted'));return box}
 box.append(pill(states[g.state]||g.state,g.ready===true,g.ready!==true));
 // Approval and release are different: only the live releasable flag means the product is public now.
 if(g.ready===true)box.append(document.createTextNode(' '),g.releasable===true?pill('Releasable now',true):pill('Not releasable: '+((g.release_blockers||[]).map(b=>holds[b]||b).join(', ')||'not confirmed'),false,true));
 if(g.missing?.length){const ul=document.createElement('ul');g.missing.forEach(m=>{const why=stepOf[m]?explain(c,stepOf[m]):null;ul.append(text('li',(needs[m]||m)+(why&&why.state!=='done'?'. '+why.text:'')))});box.append(text('p','Still needed:','muted'),ul);
  if(g.missing.some(m=>stepOf[m]))box.append(studio('Open Creative Production',c.id))}
 if(g.missing?.some(m=>m==='product'||m==='campaign')){
  const again=text('div','','reassign'),b=text('button','Assign to executive again'),p=text('p',(g.missing.includes('campaign')?'This campaign was closed.':'The product changed after this campaign was prepared.')+' Assign it again to use the current product details. The previous artwork and ShopMy evidence will not carry over: add both again in ');
  p.append(studio('Creative Production',c.id),document.createTextNode(', then complete a new review.'));b.type='button';
  b.onclick=()=>perform(async()=>{await rpc('enqueue',{p_product:c.product_id});await rpc('tick');say('Assigned again. Now add the artwork and ShopMy evidence in Creative Production.')});
  again.append(p,b);box.append(again)}
 if(g.review)box.append(text('p','Last review: '+g.review.decision+' · '+date(g.review.created_at)+(g.review.matches?'':' · no longer matches')+' · '+links.hide(g.review.evidence),'muted'));
 box.append(websitePanel(c,g));
 const v=g.preview;if(!v||!g.fingerprint)return box;
 // What a person answered about look-alike AI artwork. Approve stays off until this is known.
 const compared=text('p',''),kid=text('p',''),record=r=>{const who=permissionFor(c.id,r);kid.textContent=who?(who==='A child is shown'?'Children: a child is shown':'Permission: '+who[0].toLowerCase()+who.slice(1))+'. The permission is asked for before this file becomes public. '+withdraw:'';kid.hidden=!kid.textContent;const ids=window.RoseImagePrepare.differs(r.source_note);compared.hidden=!ids.length;compared.replaceChildren(text('strong','Compared with saved AI artwork: '),document.createTextNode('A person looked at both pictures and answered “Different pictures” for '+ids.map(i=>{const a=data.assets?.find(x=>x.id.startsWith(i));return a?nameOf(a)+' (record '+i+')':'record '+i}).join('; ')+'. Check that this is right.'))};
 let saved=data.assets?.find(a=>a.object_path===v.artwork_path);compared.hidden=kid.hidden=true;if(saved)record(saved);
 const made=Object.hasOwn(imageTypes,v.image_type||'')?imageTypes[v.image_type]:null,d=document.createElement('details');d.append(text('summary','Review exact campaign evidence'),field('Product',v.name),field('Retailer link (unchanged)',v.retailer_url,true),field('ShopMy link',v.affiliate_url,true),field('Caption',v.caption),field('People',next.people[v.people]?next.people[v.people]+'.':'Not recorded, so the likeness reference applies'),kid,field('Image type',made?made.is+'.':'Not recorded'),compared,field('Label visitors will see',made?.seen));
 const form=text('form','','review'),load=text('button','Load the picture','secondary'),img=document.createElement('img');load.type='button';img.alt='Private campaign artwork under review';img.hidden=true;
 const approve=text('button','Approve campaign'),reject=text('button','Reject','secondary');approve.type=reject.type='button';approve.disabled=true;
 let seen=null;const warning=text('p','','note');load.onclick=async()=>{if(load.disabled)return;load.disabled=load.hidden=true;warning.textContent='Loading the picture…';try{if(!saved){await verified();[saved]=await request('rose_exec_assets?select=*&object_path=eq.'+encodeURIComponent(v.artwork_path));if(!saved)throw Error('The saved record of this artwork could not be read. Refresh and try again.');record(saved)}const {url,blob}=await artwork(v.artwork_path);img.src=url;await img.decode().catch(e=>{if(!img.complete||!img.naturalWidth)throw e});img.hidden=false;warning.textContent='';try{const {found}=await extras(blob);if(found.length)warning.replaceChildren(extrasText+' ',cleanLink(c.id));else{seen=blob;approve.disabled=false}}catch(e){warning.textContent='This file cannot be published: '+e.message}}catch(e){load.disabled=load.hidden=false;warning.textContent='';await report(e)}};
 // Opening the review shows the picture. Approve stays off until exactly this file is on the page.
 d.firstChild.onclick=()=>{if(!d.open&&img.hidden)load.onclick()};
 form.append(load,img,warning,text('p','The artwork must not be the private reference photo. Publishing refuses the same picture, but does not recognize a cropped, edited or recolored copy of a private photo, so compare them yourself.'));const boxes={};
 // Which questions apply depends on who is shown. Artwork without that answer keeps the earlier five.
 const asked=Object.entries(checks).filter(([k])=>k==='people_shown'?!!v.people:k!=='authorized_likeness'||!next.withoutAmanda(v.people));
 for(const [k,label] of asked){const l=text('label','','exec-check'),i=document.createElement('input');i.type='checkbox';i.name=k;boxes[k]=i;l.append(i,document.createTextNode(k==='image_type'?label+': '+(made?made.is:'not recorded'):k==='people_shown'?label+': '+(next.people[v.people]||'not recorded'):label));form.append(l)}
 const l=text('label','What did you check?'),note=document.createElement('textarea');note.name='evidence';note.minLength=20;note.maxLength=1470;l.append(note);
 const key=c.id+' '+g.fingerprint,draft=drafts.get(key);if(draft){note.value=draft.evidence;for(const k of draft.checked)if(boxes[k])boxes[k].checked=true;d.open=true}
 form.oninput=()=>drafts.set(key,{evidence:note.value,checked:Object.keys(boxes).filter(k=>boxes[k].checked)});
 const send=decision=>perform(async()=>{links.refuse(note.value);if(!next.readable(note.value))throw Error('Describe the review in at least 20 characters. Repeated spaces and symbols alone do not count');if(decision==='approved'&&!Object.values(boxes).every(b=>b.checked))throw Error('Confirm every check before approving');if(decision==='approved'&&!made)throw Error('Record the image type in Creative Production before approving');
  const noted=childNoted(c.id,saved||{}),child=decision==='approved'&&g.publication?.state!=='live'&&await mayUse(c.id,saved,seen,'Not approved',v.image_type)||'',line=child&&(child!==window.RoseReferenceCheck.NO_CHILD||!noted)?' '+child:'',evidence=note.value.trim()+line;
  if(evidence.length>1500)throw Error('Not approved. Shorten your note to '+(1500-line.length)+' characters: the confirmed permission is recorded with it.');
  const result=await rpc('review_campaign',{p_campaign:c.id,p_fingerprint:g.fingerprint,p_decision:decision,p_checks:Object.fromEntries(Object.entries(boxes).map(([k,b])=>[k,b.checked])),p_evidence:evidence});drafts.delete(key);
  if(decision==='approved'&&result?.ready!==true)throw Error('Approval was not confirmed. Refresh and check the campaign.');if(decision==='approved')say('Campaign approved. Nothing was published.');else if(v.artwork_path)await endedUse(c.id,async()=>seen||privateArtwork(v.artwork_path),'Campaign rejected.');else say('Campaign rejected.')});
 form.onsubmit=e=>e.preventDefault();approve.onclick=()=>send('approved');reject.onclick=()=>send('rejected');
 const actions=text('div','','actions');actions.append(approve,reject);form.append(l,actions);d.append(form);box.append(d);return box
}
function lock(){
 epoch++;live.abort();live=new AbortController();loading=false;refused=false;token='';searchRevision++;clearTimeout(searchTimer);
 releaseArtwork();window.RoseReferenceCheck.forget();data=blank();
 $('public-section').hidden=true;$('website-status').textContent='Checking';$('website-status').className='pill';for(const id of ['campaigns','agents','events','product','public-files'])$(id).replaceChildren();
 for(const id of ['count-campaigns','count-agents','count-done','count-blocked'])$(id).textContent='—';
 for(const id of ['mission','limits','last-tick'])$(id).textContent='';
 const signedOut=session.mark()!==signOutMark;
 if(signedOut){signOutMark=session.mark();forget()}
 $('workspace').hidden=true;$('auth').hidden=false;$('retry').hidden=!session.read();$('mode').textContent='Sign in required';$('mode').className='pill';
 return signedOut;
}
function forget(){owner='';account='';drafts.clear();$('enqueue').reset();$('register').reset()}
function unlock(s){
 if(owner&&owner!==s.user_id){lock();forget()}
 if(!token)$('mode').textContent='Standing authorization';
 owner=s.user_id;account=who(s);signOutMark=session.mark();token=s.access_token;
 $('auth').hidden=true;$('workspace').hidden=false;$('retry').hidden=true;
}
// True: verified. False: locked. Null: the page was locked meanwhile, so this answer is void.
async function authorize(){const mine=epoch;let s=null;try{s=await session.ensure()}catch{}if(mine!==epoch)return null;if(!s||session.read()?.access_token!==s.access_token){lock();return false}unlock(s);return true}
// For an action on what is displayed: the verified administrator must be the one it was drawn for.
async function verified(){
 const admin=owner,ok=await authorize();
 if(ok===null)throw Object.assign(stopped(),{unsent:true});
 if(!ok)throw Error(locked());
 if(admin&&admin!==owner)throw Object.assign(Error(OTHER),{other:true});
}
async function report(e){
 if(e.stopped)return;
 if(e.other)await load().catch(()=>{});
 say(e.message,e.link);
}
async function enter(){let ok;do ok=await authorize();while(ok===null);if(!ok)throw Error(locked())}
async function load(){await refresh();await products()}
// Another tab changed the session, or the page came back from the background.
async function recheck(){
 const previous=owner,ended=()=>{if(token)say(lock()?'Signed out.':'Session ended. Sign in again to continue.')};
 let s=session.read();if(!s)return ended();
 // Hide the old view before checking the new session, which may take a while.
 const other=token&&!!account&&who(s)!==account;
 if(token&&(other||session.mark()!==signOutMark)){lock();if(other)forget();say(other?'Another administrator signed in.':'Signed out in another tab.')}
 const mine=epoch,before=token;s=await session.ensure().catch(()=>null);if(mine!==epoch)return;
 if(!s){if(!session.read())ended();return}
 if(session.read()?.access_token!==s.access_token)return;
 unlock(s);if(before&&previous===owner)return;
 const after=epoch;
 try{await load()}catch(e){if(!e.stopped)say(e.message);return}
 if(after===epoch){say(previous&&previous!==owner?'A different administrator is now signed in. '+(refused?'Nothing was saved.':'Unsaved entries were cleared.'):'Signed in.'+(refused?' Nothing was saved.':''));refused=false}
}
async function productSearch(){await verified();await products()}
async function products(){const seq=++searchRevision,mine=epoch;const query=$('search').value.trim();
 // Search words are sent to the catalog, so a pasted photo link stops here.
 if(links.has(query)){$('product').replaceChildren(new Option('Remove the private photo link to search',''));return}
 const {rows}=await window.RoseShopApi.page({products:true,search:query,limit:50},{token}).catch(e=>{alive(mine);throw e});alive(mine);if(seq!==searchRevision)return;
 $('product').replaceChildren(new Option(rows.length?'Choose a product':'No matching products',''),...rows.map(p=>new Option(p.name+' · '+p.status,p.id)));
}
function render(){
 releaseArtwork();renderProblems();
 const {campaigns,tasks,agents,events,settings}=data;
 $('mode').textContent=settings.paused?'Paused':'Autopilot active';$('mode').className='pill '+(settings.paused?'warning':'good');
 $('last-tick').textContent='Last executive run: '+date(settings.last_tick);
 $('pause').textContent=settings.paused?'Resume':'Pause';$('run').disabled=!!settings.paused;
 $('mission').textContent=settings.mission||'Executive charter unavailable';
 $('limits').textContent='Additional paid-service budget: $'+(Number(settings.additional_budget_cents||0)/100).toFixed(2)+' · No routine approvals required.';
 $('count-campaigns').textContent=campaigns.length+ (campaigns.length===50?'+':'');
 $('count-agents').textContent=agents.filter(a=>a.active).length;
 $('count-done').textContent=tasks.filter(t=>t.status==='done').length;
 $('count-blocked').textContent=tasks.filter(t=>t.status!=='done').length;
 const queue=$('campaigns');queue.replaceChildren();
 if(!campaigns.length)queue.append(text('p','No campaigns yet. Save a new product or select an existing catalog product.','muted'));
 for(const c of campaigns){const item=text('article','','item'),head=text('div','','itemhead'),title=text('h3',c.product?.name||c.product_id);
 const ready=data.gates.get(c.id)?.ready===true,label=c.status==='ready'&&!ready?'unverified':ready&&c.status!=='archived'?'ready':c.status!=='blocked'?c.status:data.gates.get(c.id)?.state==='on_hold'?'held':'in progress';head.append(title,pill(label,label==='ready',['held','archived','unverified'].includes(label)));item.append(head,text('p','Product '+c.product_id+' · '+date(c.created_at),'muted'),gatePanel(c));
 const detail=document.createElement('details');detail.append(text('summary','Campaign tasks & evidence'));
 for(let t of tasks.filter(t=>t.campaign_id===c.id)){if(t.kind==='distribution')t=websiteTask(t,data.gates.get(c.id));else t=plainTask(c,t);const task=text('div','','task'),h=text('div','','itemhead');h.append(text('strong',names[t.kind]||t.kind),pill(t.status==='blocked'?'waiting':t.status,t.status==='done',t.status==='blocked'));task.append(h,text('p',t.reason||'Queued','muted'));if(t.output?.shots){const list=document.createElement('ul');t.output.shots.forEach(s=>list.append(text('li',s)));task.append(list,text('p',t.output.requirements,'muted'))}if(t.output?.caption)task.append(text('p',t.output.caption));if(t.output?.url)task.append(text('p',links.hide(t.output.url)));if(t.output?.evidence)task.append(text('p','Evidence: '+links.hide(t.output.evidence),'muted'));detail.append(task)}
 item.append(detail);queue.append(item)}
 const registry=$('agents');registry.replaceChildren();for(const a of agents){const r=text('article','','item'),h=text('div','','itemhead');h.append(text('h3',links.hide(a.title)),pill(a.active?'Active':'Inactive',a.active));r.append(h,text('p',links.hide(a.mission),'muted'));if(a.id!=='executive'){const b=text('button',a.active?'Retire':'Reactivate','secondary');b.type='button';b.onclick=()=>perform(async()=>{await request('rose_exec_agents?id=eq.'+encodeURIComponent(a.id),'PATCH',{active:!a.active},'return=representation');say('Agent updated. Executive will fill required roles automatically.')});r.append(b)}registry.append(r)}
 const logs=$('events');logs.replaceChildren();if(!events.length)logs.append(text('p','No activity yet.','muted'));for(const e of events){const r=text('article','','item'),h=text('div','','itemhead');h.append(text('strong',e.event.replaceAll('_',' ')),text('span',date(e.created_at),'muted'));r.append(h,text('p',links.hide(e.detail)));logs.append(r)}
}
async function refresh(){const mine=epoch;const [settings,campaigns,agents,events]=await Promise.all([
 request('rose_exec_settings?id=eq.true&select=*'),request('rose_exec_campaigns?select=*&order=created_at.desc&limit=50'),
 request('rose_exec_agents?select=*&order=created_at.asc&limit=100'),request('rose_exec_events?select=*&order=created_at.desc&limit=30')]);
 if(!settings.length)throw Error('Executive database is not installed or this account is not authorized');
 const ids=campaigns.map(c=>c.id);const tasks=ids.length?await request('rose_exec_tasks?select=*&campaign_id=in.('+ids.join(',')+')&order=updated_at.asc&limit=300'):[];
 // Only used to explain what is missing. Without it the general wording is shown.
 const assets=ids.length?request('rose_exec_assets?select=*&order=created_at.desc&limit=500').catch(e=>{if(e.stopped)throw e;return null}):null;
 const [gates,problems,records]=await Promise.all([gateStatus(ids),publicProblems(),assets]);alive(mine);data={settings:settings[0],campaigns,agents,events,tasks,assets:records,...gates,problems};render()
}
async function perform(fn){
 if(loading)return;loading=true;say('Working…');let mine=epoch;
 try{
  await verified();mine=epoch;await fn();alive(mine);
  try{await refresh()}catch(e){alive(mine);say(($('status').textContent==='Working…'?'':$('status').textContent+' ')+'The page could not be refreshed: '+e.message);return}
  if($('status').textContent==='Working…')say('Updated and verified.');
 }catch(e){if(e.unsent)refused=true;await report(e)}finally{if(mine===epoch)loading=false}
}
$('login').onsubmit=async e=>{e.preventDefault();try{await session.signIn($('email').value,$('password').value);$('password').value='';await enter();await load();refused=false;say('Signed in.')}catch(err){if(!err.stopped)say(err.message)}};
$('retry').onclick=async()=>{const b=$('retry');b.disabled=true;say('Checking access…');try{await enter();await load();say('Access restored.')}catch(e){if(!e.stopped)say(e.message)}finally{b.disabled=false}};
// Not an action: signing out must work while a request is running or stalled.
$('logout').onclick=()=>{session.signOut();lock();say('Signed out.')};
$('run').onclick=()=>perform(async()=>{const result=await rpc('tick');say('Executive: '+result.status+' · '+(result.enqueued||0)+' enqueued · '+(result.processed||0)+' processed'+(result.failed?' · '+result.failed+' failed; see recent activity':''))});
$('pause').onclick=()=>perform(async()=>{const paused=!data.settings.paused;await request('rose_exec_settings?id=eq.true','PATCH',{paused},'return=representation');say(paused?'Automatic processing paused.':'Automatic processing resumed.')});
$('refresh').onclick=()=>perform(products);
$('enqueue').onsubmit=e=>{e.preventDefault();perform(async()=>{const product=$('product').value;if(!product)throw Error('Select a product');const campaign=await rpc('enqueue',{p_product:product});const result=await rpc('tick');say('Campaign '+campaign+' assigned · '+result.status)})};
$('register').onsubmit=e=>{e.preventDefault();perform(async()=>{links.refuse($('agent-title').value,$('agent-mission').value);await rpc('register',{p_id:$('agent-id').value,p_capability:$('capability').value,p_title:$('agent-title').value,p_mission:$('agent-mission').value});$('register').reset();say('Specialist registered.')})};
$('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>productSearch().catch(report),250)};
session.watch(recheck);
(async()=>{try{if(await authorize())await load();else if(session.problem())say(session.problem())}catch(e){if(!e.stopped)say(e.message)}})();
})();
