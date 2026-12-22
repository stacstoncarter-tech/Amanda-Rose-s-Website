/* One verified admin session shared across Amanda Rose's same-origin admin pages. */
window.RoseAdminSession=(()=>{
const key='rose_admin_session_v1',pendingKey='rose_admin_pkce_v1',cfg=window.ROSE_SUPABASE;
let checking=null;
const jsonHeaders={'Content-Type':'application/json'};
const read=()=>{try{return JSON.parse(localStorage.getItem(key)||sessionStorage.getItem(key)||'null')}catch{return null}};
const clear=()=>{localStorage.removeItem(key);sessionStorage.removeItem(key)};
const save=d=>{const s={access_token:d.access_token,refresh_token:d.refresh_token,expires_at:d.expires_at?(d.expires_at<1e12?d.expires_at*1000:d.expires_at):Date.now()+(d.expires_in||3600)*1000,email:d.email||read()?.email||''};localStorage.setItem(key,JSON.stringify(s));sessionStorage.removeItem(key);return s};
async function request(path,token,options={}){const r=await fetch(cfg.url+path,{...options,headers:{apikey:cfg.key,...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})}});const d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.msg||d?.message||d?.error_description||'Authentication failed');return d}
async function requireAdmin(token){
 const me=await request('/auth/v1/user',token);
 const admins=await request('/rest/v1/shop_admins?select=user_id&user_id=eq.'+encodeURIComponent(me.id)+'&limit=1',token);
 if(!admins?.length)throw Error('Administrator access required');
 return me;
}
async function checkSession(){
 let s=read();if(!s?.access_token)return null;
 const original=s.access_token;
 try{
  if(Date.now()>=s.expires_at-60000){
   const d=await request('/auth/v1/token?grant_type=refresh_token',null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({refresh_token:s.refresh_token})});
   await requireAdmin(d.access_token);
   if(read()?.access_token!==original)return null;
   return save({...d,email:s.email});
  }
  await requireAdmin(s.access_token);
  return read()?.access_token===s.access_token?s:null;
 }catch{if(read()?.access_token===original)clear();return null}
}
async function ensure(){
 if(checking)return checking;
 checking=(navigator.locks?navigator.locks.request(key,checkSession):checkSession()).finally(()=>{checking=null});
 return checking;
}
async function verifiedSession(d,email){
 if(!d?.access_token||!d?.refresh_token)throw Error('Authentication failed');
 const me=await requireAdmin(d.access_token);
 return save({...d,email:me.email||email});
}
async function signIn(email,password){
 const d=await request('/auth/v1/token?grant_type=password',null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({email,password})});
 return verifiedSession(d,email);
}
async function sendLink(email){
 if(!window.isSecureContext||!crypto.subtle)throw Error('Secure browser required for email sign-in.');
 const bytes=crypto.getRandomValues(new Uint8Array(32));
 const verifier=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
 const challenge=btoa(String.fromCharCode(...digest)).split('+').join('-').split('/').join('_').replace(/=+$/,'');
 const pending={verifier,created:Date.now()};
 localStorage.setItem(pendingKey,JSON.stringify(pending));
 try{
  const redirect=location.origin+'/executive-creative.html';
  await request('/auth/v1/otp?redirect_to='+encodeURIComponent(redirect),null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({email:email.trim(),create_user:false,code_challenge:challenge,code_challenge_method:'s256'})});
 }catch{
  if(localStorage.getItem(pendingKey)===JSON.stringify(pending))localStorage.removeItem(pendingKey);
  throw Error('Could not request a sign-in link. Try again or use password sign-in.');
 }
}
async function completeLink(){
 const url=new URL(location.href),code=url.searchParams.get('code');
 if(!url.searchParams.has('code')&&!url.searchParams.has('error')&&!url.searchParams.has('error_code'))return false;
 for(const field of ['code','error','error_code','error_description'])url.searchParams.delete(field);
 history.replaceState(history.state,'',url.pathname+url.search+url.hash);
 let pending;
 try{pending=JSON.parse(localStorage.getItem(pendingKey)||'null')}catch{}
 localStorage.removeItem(pendingKey);
 if(!code||!pending?.verifier||!Number.isFinite(pending.created)||Date.now()-pending.created>3600000||pending.created>Date.now())throw Error('Sign-in link expired or opened in a different browser. Request another link.');
 try{
  const d=await request('/auth/v1/token?grant_type=pkce',null,{method:'POST',headers:jsonHeaders,body:JSON.stringify({auth_code:code,code_verifier:pending.verifier})});
  await verifiedSession(d,'');
  return true;
 }catch{throw Error('Sign-in failed or administrator access is not authorized.')}
}
async function signOut(){const s=read();clear();localStorage.removeItem(pendingKey);if(s?.access_token)fetch(cfg.url+'/auth/v1/logout',{method:'POST',headers:{apikey:cfg.key,Authorization:'Bearer '+s.access_token}}).catch(()=>{})}
return {read,save,clear,ensure,signIn,signOut,sendLink,completeLink};
})();
