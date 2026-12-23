(function(){
'use strict';
const $=id=>document.getElementById(id),session=window.RoseAdminSession,cfg=window.ROSE_SUPABASE;
const el=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value==null?'':String(value);if(cls)n.className=cls;return n};
const say=message=>{$('status').textContent=message||'';if(message&&message!=='Working…')$('status').scrollIntoView({block:'nearest'})};
const names={instagram:'Instagram',facebook:'Facebook'};
// Every lock starts a new epoch: running requests are aborted and late replies are ignored.
let epoch=0,live=new AbortController(),token='',owner='',data=null,draft=null,busy=false;
const stopped=()=>Object.assign(Error('Stopped'),{stopped:true}),alive=mine=>{if(mine!==epoch)throw stopped()};
async function rpc(name,body={}){
 const mine=epoch,abort=new AbortController(),stop=()=>abort.abort(),timer=setTimeout(stop,20000);live.signal.addEventListener('abort',stop);
 try{
  const r=await fetch(cfg.url+'/rest/v1/rpc/rose_social_'+name,{method:'POST',cache:'no-store',signal:abort.signal,headers:{apikey:cfg.key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>null);alive(mine);
  if(r.status===401||/jwt|claim timestamp/i.test(d?.message||''))throw Error('The sign-in was no longer accepted, so nothing was saved. Your entries are kept; try again.');
  if(!r.ok)throw Error(d?.code==='PGRST202'?'Social publishing is not installed in the database yet.':d?.message||'Request failed ('+r.status+')');
  return d;
 }catch(e){alive(mine);throw e.name==='AbortError'||e instanceof TypeError?Error('No answer from the database. Press Refresh to see what was saved before trying again.'):e}
 finally{clearTimeout(timer);live.signal.removeEventListener('abort',stop)}
}
function lock(){
 epoch++;live.abort();live=new AbortController();token='';owner='';data=null;busy=false;discard();
 for(const id of ['campaign','posts','switches','sending','held','sender'])$(id).replaceChildren();document.querySelectorAll('.account').forEach(f=>f.reset());
 $('workspace').hidden=true;$('auth').hidden=false;$('retry').hidden=!session.read();$('mode').textContent='Sign in required';
}
// Opens the page only for a session that shop_admins just confirmed, and closes it when the administrator changes.
async function enter(){
 const s=await session.ensure();
 if(!s){lock();return false}
 if(owner&&owner!==s.user_id)lock();
 owner=s.user_id;token=s.access_token;$('auth').hidden=true;$('workspace').hidden=false;$('mode').textContent='Administrator verified';return true;
}
async function load(){data=await rpc('overview');render()}
async function perform(fn,done){
 if(busy)return;busy=true;say('Working…');const before=owner;let mine=epoch;
 try{
  if(!await enter())throw Error(session.problem()||'Sign in to continue');
  if(before&&before!==owner)throw Error('A different administrator is now signed in. Nothing was saved.');
  mine=epoch;await fn();alive(mine);await load();say(done||'');
 }catch(e){if(!e.stopped){say(e.message);if(owner)await load().catch(()=>{})}}finally{if(mine===epoch)busy=false}
}
const when=value=>value?new Date(value).toLocaleString([],{timeZone:data.settings.time_zone,dateStyle:'medium',timeStyle:'short'})+' ('+data.settings.time_zone.replace(/_/g,' ')+')':'';
const states={scheduled:['Scheduled',1],preparing:['Preparing',1],sending:['Sending now',1],sent:['Posted',2],needs_review:['Check by hand',0],failed:['Not posted',0],void:['Approval ended',0],missed:['Not sent in time',0],cancelled:['Cancelled',1],closed_found:['Posted, confirmed by a person',2],closed_not_found:['Closed: not found on the platform',1],removal_requested:['Removal waiting',1],removing:['Removing',1],remove_by_hand:['Remove by hand',0],removed:['Removed',1]};
const reasons={campaign_not_live:'The campaign is no longer live on the website.',campaign_changed:'The campaign, image or link changed after approval.',account_changed:'The account was changed after approval.',approver_not_administrator:'The person who approved it is no longer an administrator.',not_sent_in_time:'The latest sending time passed. Check that sending is switched on, then approve a new time.',sender_stopped:'The sender stopped before it finished.',switched_off:'Sending was switched off.',paused:'Held back by Pause in the Executive Command Center.',replaced_by_new_approval:'Replaced by a newer approval.',cancelled_by_administrator:'Cancelled by an administrator.',removed_by_hand:'Removed by hand.',token_missing:'The access token for this platform is not set up.',no_answer:'The platform did not answer.',image_unreachable:'The public image could not be opened.',image_changed:'The public image is not the approved file.',image_not_jpeg:'Instagram accepts only JPEG images.',image_shape:'Instagram accepts images from 4:5 (tall) to 1.91:1 (wide).',container_refused:'Instagram refused the image or text.',container_slow:'Instagram took too long to process the image.',wrong_account:'The access token belongs to a different Page.',not_confirmed:'The platform did not confirm the removal.',social_publishing_rolled_back:'Social publishing was uninstalled.'};
// Numbers from Meta, for looking up.
const why=code=>!code?'':reasons[code]||(/^meta_190/.test(code)?'Meta no longer accepts the access token. A new one is needed (code '+code.slice(5)+').':/^meta_/.test(code)?'Meta answered with error '+code.slice(5).replace('_',', detail ')+'.':'Reason: '+code.replace(/_/g,' ')+'.');
const button=(label,run,cls='secondary')=>{const b=el('button',label,cls);b.type='button';b.onclick=run;return b};
function render(){
 const s=data.settings,on=p=>s.enabled&&s[p+'_enabled'];
 $('sending').textContent=on('instagram')||on('facebook')?'ON for '+['instagram','facebook'].filter(on).map(p=>names[p]).join(' and ')+(data.paused?', but Pause holds posts back.':'. Approved posts go out at their time.'):'OFF. Nothing is sent to Instagram or Facebook.';
 const held=[data.paused&&'PAUSED in the Executive Command Center: no new post is sent until someone presses Resume there. A post that passes its latest time meanwhile is not sent. Removals still work while sending is on.',s.off_reason==='sender_gap'&&'Sending switched itself off because the sender had not run for 30 minutes. If the database was restored from a backup, some waiting posts may already be public: look on Instagram and Facebook and cancel those here before turning sending on.'].filter(Boolean);$('held').textContent=held.join(' ');$('held').hidden=!held.length;
 const seen=s.sender_seen_at&&Date.parse(data.now)-Date.parse(s.sender_seen_at);
 $('sender').textContent=!s.sender_seen_at?'The sender has never run.':'The sender last ran '+when(s.sender_seen_at)+'.'+(seen>1200000&&s.enabled?' That is too long ago: scheduled posts may be missed.':'');
 $('switches').replaceChildren(...[['all','all sending',s.enabled],['instagram','Instagram',s.instagram_enabled],['facebook','Facebook',s.facebook_enabled]].map(([key,label,value])=>button('Turn '+(value?'off ':'on ')+label,()=>{if(value||confirm('Turn on '+label+'? Approved posts can then become public at their time.'))perform(()=>rpc('switch',{p_which:key,p_on:!value}),(value?'Turned off ':'Turned on ')+label+'.')},value?'':'secondary')));
 const chosen=$('campaign').value;$('campaign').replaceChildren(...(data.campaigns.length?data.campaigns:[{id:'',name:'No campaign is live on the website'}]).map(c=>{const o=el('option',c.name);o.value=c.id;return o}));if(data.campaigns.some(c=>c.id===chosen))$('campaign').value=chosen;
 document.querySelectorAll('.account').forEach(f=>{if(f.contains(document.activeElement))return;f.elements.account.value=s[f.dataset.platform+'_account']||'';f.elements.name.value=s[f.dataset.platform+'_name']||''});
 const zones=[...new Set([s.time_zone,'America/New_York','America/Chicago','America/Denver','America/Phoenix','America/Los_Angeles','America/Anchorage','Pacific/Honolulu'])];$('zone').replaceChildren(...zones.map(z=>{const o=el('option',z.replace(/_/g,' '));o.value=z;return o}));$('zone').value=s.time_zone;
 $('posts').replaceChildren(...(data.posts.length?data.posts.map(row):[el('p','No posts yet.','muted')]));
}
function row(p){
 const [label,tone]=states[p.state]||[p.state,0],item=el('article','','item'),head=el('div','','itemhead'),name=names[p.platform];
 head.append(el('h3',name+' · '+p.product_name),el('span',label,'pill'+(tone===2?' good':tone?'':' warning')));item.append(head,el('p',p.account_name+' · '+(p.sent_at?'posted '+when(p.sent_at):'planned for '+when(p.scheduled_at)),'muted'));
 if(p.reason)item.append(el('p',why(p.reason)));
 if(['scheduled','preparing'].includes(p.state)&&!p.campaign_live)item.append(el('p','The campaign is no longer live on the website, so this will not be posted. The next run ends it.','note'));
 if(p.state==='sent')item.append(el('p',{pending:'Not compared with the approval yet.',matched:'Read back from '+name+': the account and text match the approval. The picture is not compared.',different:'Read back from '+name+': the account or text is DIFFERENT from the approval. Look at the post now.',unreadable:'The post could not be read back. Look at it yourself.'}[p.readback]));
 if(p.state==='sent'&&p.platform==='facebook')item.append(el('p','Facebook’s own paid partnership label'+(p.image_type==='ai'?' and AI label are':' is')+' not added automatically. Check on Facebook whether to add '+(p.image_type==='ai'?'them.':'it.'),'muted'));
 if(p.permalink&&/^https:\/\/(www\.)?(instagram|facebook)\.com\//.test(p.permalink)){const a=el('a','Open the post');a.href=p.permalink;a.target='_blank';a.rel='noopener noreferrer';const line=el('p');line.append(a);item.append(line)}
 const actions=el('div','','actions'),act=(text,name,body,done,ask)=>actions.append(button(text,()=>{if(!ask||confirm(ask))perform(()=>rpc(name,{p_post:p.id,...body}),done)}));
 if(['scheduled','preparing'].includes(p.state))act('Cancel post','cancel',{},'Cancelled. It will not be posted.');
 if(p.state==='needs_review'){item.append(el('p',name+' did not give a clear answer, so the post may or may not be public. It will never be sent again automatically. Open the account and look.','note'));act('It is there','resolve',{p_found:true},'Recorded as posted.');act('It is not there','resolve',{p_found:false},'Closed. It will not be posted.','Record that the post is not on '+name+'? This campaign then cannot be posted there again.')}
 if(p.state==='sent'||p.state==='remove_by_hand'){
  if(!p.campaign_live&&p.state==='sent')item.append(el('p','The campaign is no longer live on the website, but this post is still public.','note'));
  if(p.state==='remove_by_hand')item.append(el('p','The removal was not confirmed. Open '+name+' and delete the post there if it still exists.','note'));
  if(p.remote_id)act(p.state==='sent'?'Remove from '+name:'Try removing again','remove',{},'Removal requested. It happens at the next run while sending is switched on.','Delete this post from '+name+', with its likes and comments? This cannot be undone.')}
 if(['remove_by_hand','closed_found'].includes(p.state))act('I deleted it by hand','remove',{p_by_hand:true},'Recorded as removed.','Have you deleted it on '+name+' and checked that it is gone?');
 if(p.state==='removal_requested'&&!data.settings.enabled)item.append(el('p','Waiting: all sending is switched off, and that includes removals. Turn it on, or delete the post on '+name+' yourself.','note'));
 const d=el('details'),list=el('ul');p.events.forEach(e=>list.append(el('li',when(e.at)+': '+e.event.replace(/_/g,' ')+(e.reason?'. '+why(e.reason):''))));const text=el('p',p.body);text.style.whiteSpace='pre-wrap';d.append(el('summary','Approved text and history'),text,list);
 item.append(actions,d);return item;
}
function discard(){draft=null;$('approve-form').hidden=true;$('approve-form').reset();$('twice').hidden=true;$('preview').removeAttribute('src');$('body').value=''}
const length=text=>text.trim().replace(/\r\n?/g,'\n').length;
function count(){if(!draft)return;const n=length($('body').value);$('count').textContent=n+' of '+draft.limit+' characters';$('sure').checked=false}
function problem(message){$('draft-problem').textContent=message||'';$('draft-problem').hidden=!message;$('approve').disabled=!!message}
$('draft-form').onsubmit=e=>{e.preventDefault();discard();perform(async()=>{
 if(!$('campaign').value)throw Error('Publish a campaign to the website first');
 const campaign=$('campaign').value,d=await rpc('draft',{p_campaign:campaign,p_platform:$('platform').value});draft={...d,campaign};
 $('draft-title').textContent=names[d.platform]+' · '+d.product_name;$('draft-account').textContent=d.account?'Will be posted to: '+d.account_name+' (ID '+d.account+')':'';
 $('body').value=d.body;$('when-label').textContent='Date and time ('+d.time_zone.replace(/_/g,' ')+')';count();problem(d.account?/^(The text|The reviewed|Only the|Account tags)/.test(d.problem||'')?'':d.problem:'Enter the '+names[d.platform]+' account below first.');
 $('approve-form').hidden=false;const img=$('preview');img.alt=d.alt_text;img.src=cfg.url+'/storage/v1/object/public/rose-campaign-public/'+encodeURIComponent(d.image_path);
 try{await img.decode()}catch{if(draft)problem('The public image could not be opened, so it cannot be checked.');return}
 const ratio=img.naturalWidth/img.naturalHeight;if(draft&&d.platform==='instagram'&&!(ratio>=.8&&ratio<=1.91))problem(reasons.image_shape+' This image is '+img.naturalWidth+' × '+img.naturalHeight+' pixels.');
},'Draft ready. Nothing is scheduled yet.')};
$('approve-form').onsubmit=e=>{e.preventDefault();if(!draft)return;const d=draft;perform(async()=>{
 try{await rpc('approve',{p_campaign:d.campaign,p_platform:d.platform,p_shown:{account:d.account,release_id:d.release_id,fingerprint:d.fingerprint,image_path:d.image_path,time_zone:d.time_zone},p_body:$('body').value,p_local:$('when').value.slice(0,16),p_occurrence:$('occurrence').value||null,p_window_minutes:Number($('window').value)})}
 catch(x){if(/happens twice/.test(x.message))$('twice').hidden=false;throw x}
 discard();
},'Approved and scheduled.')};
$('body').oninput=count;for(const id of ['when','occurrence','window'])$(id).addEventListener('change',()=>{$('sure').checked=false;if(id==='when'){$('twice').hidden=true;$('occurrence').value=''}});
$('discard').onclick=()=>{discard();say('Draft discarded.')};
$('refresh').onclick=()=>perform(async()=>{},'Up to date.');
document.querySelectorAll('.account').forEach(f=>f.onsubmit=e=>{e.preventDefault();const p=f.dataset.platform;perform(async()=>{await rpc('configure',{p_platform:p,p_account:f.elements.account.value,p_name:f.elements.name.value});discard()},names[p]+' account saved. Posts approved for another account will not be sent.')});
$('zone-form').onsubmit=e=>{e.preventDefault();perform(async()=>{await rpc('set_zone',{p_zone:$('zone').value});discard()},'Time zone saved. Posts already scheduled keep their moment.')};
$('login').onsubmit=async e=>{e.preventDefault();try{await session.signIn($('email').value,$('password').value);$('password').value='';if(await enter())await load();say('Signed in.')}catch(x){if(!x.stopped)say(x.message)}};
const start=async()=>{try{if(await enter())await load();else say(session.problem())}catch(x){if(!x.stopped)say(x.message)}};
$('retry').onclick=start;$('logout').onclick=()=>{session.signOut();lock();say('Signed out.')};
session.watch(async()=>{const before=owner;try{if(!await enter())say(session.problem());else if(owner!==before)await load()}catch(x){if(!x.stopped)say(x.message)}});
start();
})();
