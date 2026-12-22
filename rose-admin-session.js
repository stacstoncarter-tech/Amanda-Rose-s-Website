/* One verified admin session shared across Amanda Rose's same-origin admin pages. */
window.RoseAdminSession=(()=>{
const key='rose_admin_session_v1',pendingKey='rose_admin_pkce_v1',cfg=window.ROSE_SUPABASE;
let checking=null;
const jsonHeaders={'Content-Type':'application/json'};
const read=()=>{try{return JSON.parse(localStorage.getItem(key)||sessionStorage.getItem(key)||'null')}catch{return null}};
const clear=()=>{localStorage.removeItem(key);sessionStorage.removeItem(key)};
const save=d=>{const s={access_token:d.access_token,refresh_token:d.refresh_token,expires_at:d.expires_at?(d.expires_at<1e12?d.expires_at*1000:d.expires_at):Date.now()+(d.expires_in||3600)*1000,email:d.email||read()?.email||''};localStorage.setItem(key,JSON.stringify(s));sessionStorage.removeItem(key);return s};
let lastProblem='';
const retryMessage='Could not reach the sign-in service. Your session was kept; check your connection and try again.';
// Errors carry the HTTP status. Only a definitive rejection may discard a stored session.
async function request(path,token,options={}){
 const r=await fetch(cfg.url+path,{...options,headers:{apikey:cfg.key,...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})}});
 const d=await r.json().catch(()=>null);
 if(!r.ok)throw Object.assign(Error(d?.msg||d?.message||d?.error_description||'Authentication failed'),{status:r.status});
 return d;
}
const rejected=e=>!!e?.denied||[400,401,403,422].includes(e?.status);
const denied=()=>Object.assign(Error('Administrator access required'),{denied:true});
async function requireAdmin(token){
 const me=await request('/auth/v1/user',token);
 if(!me?.id)throw Error('Unexpected sign-in service response');
 const admins=await request('/rest/v1/shop_admins?select=user_id&user_id=eq.'+encodeURIComponent(me.id)+'&limit=1',token);
 if(!Array.isArray(admins))throw Error('Unexpected sign-in service response');
 if(!admins.length)throw denied();
 return me;
}
// Returns a session only after shop_admins confirms it. A transient failure returns null
// (pages stay locked) but keeps the stored session so the next attempt can recover.
async function checkSession(retry=true){
 let s=read();lastProblem='';if(!s?.access_token)return null;
 try{
  if(Date.now()>=s.expires_at-60000){
   const original=s.access_token;
   const d=await request('/auth/v1/token?grant_type=refresh_token',null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({refresh_token:s.refresh_token})});
   if(!d?.access_token||!d?.refresh_token)throw Error('Unexpected sign-in service response');
   if(read()?.access_token!==original)return retry?checkSession(false):null;
   // The server has already rotated the refresh token; losing this one would sign the admin out.
   s=save({...d,email:s.email});
  }
  await requireAdmin(s.access_token);
 }catch(e){
  if(read()?.access_token!==s.access_token)return retry?checkSession(false):null;
  if(rejected(e))clear();else lastProblem=retryMessage;
  return null;
 }
 if(read()?.access_token===s.access_token)return s;
 return retry?checkSession(false):null;
}
async function ensure(){
 if(checking)return checking;
 checking=(navigator.locks?navigator.locks.request(key,()=>checkSession()):checkSession()).finally(()=>{checking=null});
 return checking;
}
async function verifiedSession(d,email){
 if(!d?.access_token||!d?.refresh_token)throw Error('Authentication failed');
 // One retry: these tokens are not stored yet, so a brief outage would otherwise waste the sign-in.
 const me=await requireAdmin(d.access_token).catch(e=>{if(rejected(e))throw e;return requireAdmin(d.access_token)});
 lastProblem='';
 return save({...d,email:me.email||email});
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
async function signOut(){const s=read();clear();lastProblem='';localStorage.removeItem(pendingKey);if(s?.access_token)fetch(cfg.url+'/auth/v1/logout',{method:'POST',headers:{apikey:cfg.key,Authorization:'Bearer '+s.access_token}}).catch(()=>{})}
return {read,save,clear,ensure,problem:()=>lastProblem,signIn,signOut,sendLink,completeLink};
})();
