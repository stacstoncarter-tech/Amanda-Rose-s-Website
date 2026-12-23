/* One verified admin session shared across Amanda Rose's same-origin admin pages. */
window.RoseAdminSession=(()=>{
const key='rose_admin_session_v1',pendingKey='rose_admin_pkce_v1',markKey='rose_admin_signout_v1',renewedKey='rose_admin_renewed_v1',cfg=window.ROSE_SUPABASE;
let checking=null,checkingToken;
const requestLimit=12000,lockLimit=8000,raceGrace=3000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Changes only on a deliberate sign-out, so pages can tell that apart from an expired session.
const mark=()=>localStorage.getItem(markKey)||'';
const jsonHeaders={'Content-Type':'application/json'};
const read=()=>{try{return JSON.parse(localStorage.getItem(key)||sessionStorage.getItem(key)||'null')}catch{return null}};
const clear=()=>{localStorage.removeItem(key);sessionStorage.removeItem(key)};
// Expiry is counted on this device's clock from the token's lifetime, because the server's clock may
// differ. A token that already looks expired when saved is trusted until the server refuses it.
const save=d=>{
 const now=Date.now(),server=d.expires_at?(d.expires_at<1e12?d.expires_at*1000:d.expires_at):0;
 let lifetime=d.expires_in>0?d.expires_in*1000:server-now;if(!(lifetime>0))lifetime=3600000;
 const s={access_token:d.access_token,refresh_token:d.refresh_token,expires_at:now+lifetime,lifetime,saved_at:now,email:d.email||read()?.email||''};
 localStorage.setItem(key,JSON.stringify(s));sessionStorage.removeItem(key);return s;
};
let lastProblem='';
const retryMessage='Could not reach the sign-in service. Your session was kept; check your connection and try again.';
// Errors carry the HTTP status. Only a definitive rejection may discard a stored session.
async function request(path,token,options={}){
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),requestLimit);
 try{
  const r=await fetch(cfg.url+path,{...options,signal:abort.signal,headers:{apikey:cfg.key,...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})}});
  const d=await r.json().catch(e=>{if(abort.signal.aborted)throw e;return null});
  if(!r.ok)throw Object.assign(Error(d?.msg||d?.message||d?.error_description||'Authentication failed'),{status:r.status});
  return d;
 }finally{clearTimeout(timer)}
}
const rejected=e=>!!e?.denied||[400,401,403,422].includes(e?.status);
const denied=()=>Object.assign(Error('Administrator access required'),{denied:true});
async function requireAdmin(token){
 // A refused token may only be out of date; the caller may refresh once before treating this as final.
 const stale=codes=>e=>{throw codes.includes(e.status)?Object.assign(e,{stale:true}):e};
 const me=await request('/auth/v1/user',token).catch(stale([401,403]));
 if(!me?.id)throw Error('Unexpected sign-in service response');
 const admins=await request('/rest/v1/shop_admins?select=user_id&user_id=eq.'+encodeURIComponent(me.id)+'&limit=1',token).catch(stale([401]));
 if(!Array.isArray(admins))throw Error('Unexpected sign-in service response');
 if(!admins.length)throw denied();
 return me;
}
// saved_at stops tabs renewing in turn: a token renewed in the last few seconds is always used first.
const expiring=s=>Date.now()>=s.expires_at-Math.min(60000,(s.lifetime||3600000)/4)&&!(Math.abs(Date.now()-s.saved_at)<5000);
// Refresh tokens work once, so only one tab may use one at a time.
async function renew(refused){
 const s=read(),started=mark();
 if(!s?.access_token||!(refused?s.access_token===refused:expiring(s)))return;
 const changed=()=>read()?.access_token!==s.access_token;
 let d;
 try{d=await request('/auth/v1/token?grant_type=refresh_token',null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({refresh_token:s.refresh_token})})}
 catch(e){
  // Without locks another tab may have just used this token; let its result arrive before giving up.
  if(rejected(e)&&!navigator.locks)for(let waited=0;waited<raceGrace&&!changed();waited+=100)await sleep(100);
  if(changed())return;
  throw e;
 }
 if(!d?.access_token||!d?.refresh_token)throw Error('Unexpected sign-in service response');
 // A sign-out wins over this renewal, and so does a newer session. An empty store without a
 // sign-out means a losing tab cleared it, and this token is the valid one.
 if(mark()!==started||(changed()&&read()))return;
 // If the server refuses this replacement too, no tab may refresh again.
 if(refused)localStorage.setItem(renewedKey,d.access_token);
 save({...d,email:s.email});
}
async function renewAlone(refused){
 if(!navigator.locks)return renew(refused);
 // A suspended tab can hold the lock indefinitely. Giving up is a temporary failure, never access.
 const wait=new AbortController(),timer=setTimeout(()=>wait.abort(),lockLimit);
 try{return await navigator.locks.request(key,{signal:wait.signal},()=>{clearTimeout(timer);return renew(refused)})}
 finally{clearTimeout(timer)}
}
// Returns a session only after shop_admins confirms it. A transient failure returns null
// (pages stay locked) but keeps the stored session so the next attempt can recover.
async function checkSession(){
 let refused='';
 for(let attempt=0;attempt<4;attempt++){
  let s=read();if(!s?.access_token)return {session:null,problem:''};
  try{
   if(refused===s.access_token||expiring(s)){
    await renewAlone(refused===s.access_token?refused:'');
    s=read();if(!s?.access_token)return {session:null,problem:''};
   }
   const me=await requireAdmin(s.access_token);
   if(localStorage.getItem(renewedKey)===s.access_token)localStorage.removeItem(renewedKey);
   if(read()?.access_token===s.access_token)return {session:{...s,user_id:me.id},problem:''};
  }catch(e){
   if(read()?.access_token!==s?.access_token)continue;
   if(!rejected(e))return {session:null,problem:retryMessage};
   if(e.stale&&!refused&&localStorage.getItem(renewedKey)!==s.access_token){refused=s.access_token;continue}
   clear();return {session:null,problem:''};
  }
 }
 return {session:null,problem:read()?retryMessage:''};
}
async function ensure(){
 const current=read()?.access_token;
 // Share a running check, but never make a new sign-in wait for a stalled check of the old session.
 if(checking&&checkingToken===current)return checking;
 checkingToken=current;
 const mine=checkSession().then(r=>{if(checking===mine)lastProblem=r.problem;return r.session}).finally(()=>{if(checking===mine)checking=null});
 return checking=mine;
}
async function verifiedSession(d,email){
 if(!d?.access_token||!d?.refresh_token)throw Error('Authentication failed');
 // One retry: these tokens are not stored yet, so a brief outage would otherwise waste the sign-in.
 const me=await requireAdmin(d.access_token).catch(e=>{if(rejected(e))throw e;return requireAdmin(d.access_token)});
 lastProblem='';
 return {...save({...d,email:me.email||email}),user_id:me.id};
}
async function signIn(email,password){
 const d=await request('/auth/v1/token?grant_type=password',null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({email,password})});
 return verifiedSession(d,email);
}
function pendingLink(){
 try{const p=JSON.parse(localStorage.getItem(pendingKey)||'null');return p?.verifier&&Number.isFinite(p.created)&&p.created<=Date.now()&&Date.now()-p.created<=3600000?p:null}catch{return null}
}
async function sendLink(email){
 if(!window.isSecureContext||!crypto.subtle)throw Error('Secure browser required for email sign-in.');
 // A resend reuses the live verifier so whichever email is opened can still complete sign-in.
 const previous=pendingLink();
 const verifier=previous?.verifier||Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
 const challenge=btoa(String.fromCharCode(...digest)).split('+').join('-').split('/').join('_').replace(/=+$/,'');
 const pending=JSON.stringify({verifier,created:Date.now()});
 localStorage.setItem(pendingKey,pending);
 try{
  const redirect=location.origin+'/executive-creative.html';
  await request('/auth/v1/otp?redirect_to='+encodeURIComponent(redirect),null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({email:email.trim(),create_user:false,code_challenge:challenge,code_challenge_method:'s256'})});
 }catch(e){
  // Refused: no new email exists. Without a status the request may have been accepted, so keep the verifier.
  if(e.status&&localStorage.getItem(pendingKey)===pending){if(previous)localStorage.setItem(pendingKey,JSON.stringify(previous));else localStorage.removeItem(pendingKey)}
  if(e.status===429)throw Error('Too many sign-in link requests. Wait a minute, use the link already sent, or use password sign-in.');
  throw Error('Could not request a sign-in link. Try again or use password sign-in.');
 }
}
async function completeLink(){
 const url=new URL(location.href),fields=['code','error','error_code','error_description'];
 // The service may report link errors in the fragment as well as the query.
 const fragment=new URLSearchParams(url.hash.slice(1)),failedFragment=fragment.has('error')||fragment.has('error_code');
 const code=url.searchParams.get('code');
 if(!fields.slice(0,3).some(f=>url.searchParams.has(f))&&!failedFragment)return false;
 for(const field of fields)url.searchParams.delete(field);
 history.replaceState(history.state,'',url.pathname+url.search+(failedFragment?'':url.hash));
 const pending=pendingLink();
 if(!code||!pending)throw Error('Sign-in link expired or opened in a different browser. Request another link.');
 let d;
 try{d=await request('/auth/v1/token?grant_type=pkce',null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({auth_code:code,code_verifier:pending.verifier})})}
 catch(e){throw Error(rejected(e)?'Sign-in link is invalid or already used. Request another link.':'Could not reach the sign-in service. Request another link.')}
 localStorage.removeItem(pendingKey);
 try{await verifiedSession(d,'');return true}
 catch(e){throw Error(rejected(e)?'Sign-in failed or administrator access is not authorized.':'Could not verify administrator access. Request another link.')}
}
async function signOut(){const s=read();localStorage.setItem(markKey,Date.now()+'-'+Math.random());clear();lastProblem='';localStorage.removeItem(pendingKey);if(s?.access_token)fetch(cfg.url+'/auth/v1/logout',{method:'POST',keepalive:true,headers:{apikey:cfg.key,Authorization:'Bearer '+s.access_token}}).catch(()=>{})}
// Runs when another tab changes the session, or when this page returns from the background or back/forward cache.
function watch(changed){
 window.addEventListener('storage',e=>{if(e.key===key||e.key===null)changed()});
 window.addEventListener('pageshow',e=>{if(e.persisted)changed()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')changed()});
}
return {mark,watch,read,save,clear,ensure,problem:()=>lastProblem,signIn,signOut,sendLink,completeLink};
})();
