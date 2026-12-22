const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto,createHash}=require('node:crypto');
const source=fs.readFileSync(process.env.SESSION_SOURCE||'rose-admin-session.js','utf8');
const storage=()=>{const map=new Map;return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
const localStorage=storage(),sessionStorage=storage();let url='https://example.invalid/executive-creative.html',allow=true,fault=null,refreshes=0,requests=[];
const me={id:'admin',email:'fixture@example.invalid'};
const session={access_token:'access',refresh_token:'refresh',expires_in:3600};
const context={window:{ROSE_SUPABASE:{url:'https://supabase.invalid',key:'fixture'},isSecureContext:true},localStorage,sessionStorage,navigator:{locks:{request:async(k,o,f)=>(f||o)()}},crypto:webcrypto,TextEncoder,btoa,URL,URLSearchParams,AbortController,setTimeout:(f,ms)=>setTimeout(f,ms/50),clearTimeout,location:{origin:'https://example.invalid',get href(){return url}},history:{state:null,replaceState:(state,title,path)=>{url='https://example.invalid'+path;}},fetch:async(path,options)=>{const p=new URL(path);const body=options.body&&JSON.parse(options.body);requests.push({p,body});const f=fault?.(p,body);if(f==='network')throw TypeError('Failed to fetch');if(f)return {ok:false,status:f,json:async()=>({msg:'fixture fault'})};let d={};if(p.pathname==='/auth/v1/token'){if(p.searchParams.get('grant_type')==='refresh_token')refreshes++;d=session;}if(p.pathname==='/auth/v1/user')d=me;if(p.pathname==='/rest/v1/shop_admins')d=allow?[{user_id:me.id}]:[];return {ok:true,json:async()=>d};}};
vm.runInNewContext(source,context);const auth=context.window.RoseAdminSession;
(async()=>{
 assert.equal(await auth.ensure(),null);
 await auth.sendLink('fixture@example.invalid');
 const otp=requests.at(-1);const pending=JSON.parse(localStorage.getItem('rose_admin_pkce_v1'));
 assert.equal(otp.p.pathname,'/auth/v1/otp');assert.equal(otp.p.searchParams.get('redirect_to'),'https://example.invalid/executive-creative.html');assert.equal(otp.body.create_user,false);assert.equal(otp.body.code_challenge_method,'s256');assert.equal(otp.body.code_challenge,createHash('sha256').update(pending.verifier).digest('base64url'));assert.equal(auth.read(),null);
 url+='?code=fixture-code&keep=1';assert.equal(await auth.completeLink(),true);assert.equal(url,'https://example.invalid/executive-creative.html?keep=1');assert.equal(localStorage.getItem('rose_admin_pkce_v1'),null);assert.equal(auth.read().email,me.email);assert.equal(requests.find(x=>x.p.searchParams.get('grant_type')==='pkce').body.code_verifier,pending.verifier);
 vm.runInNewContext(source,context);assert.equal((await context.window.RoseAdminSession.ensure()).access_token,'access');
 auth.save({...session,expires_at:Date.now()-1});await Promise.all([auth.ensure(),auth.ensure(),auth.ensure()]);assert.equal(refreshes,1);
 await auth.signOut();assert.equal(auth.read(),null);
 url='https://example.invalid/executive-creative.html?code=unsolicited';await assert.rejects(auth.completeLink(),/expired or opened/);assert(!url.includes('code'));assert.equal(auth.read(),null);
 allow=false;await auth.sendLink(me.email);url='https://example.invalid/executive-creative.html?code=fixture-nonadmin';await assert.rejects(auth.completeLink(),/administrator access/);assert.equal(auth.read(),null);
 await assert.rejects(auth.signIn(me.email,'fixture'),/Administrator access/);assert.equal(auth.read(),null);
 allow=true;await auth.signIn(me.email,'fixture');assert(auth.read().access_token);allow=false;assert.equal(await auth.ensure(),null);assert.equal(auth.read(),null);
 await auth.sendLink(me.email);const expired=JSON.parse(localStorage.getItem('rose_admin_pkce_v1'));expired.created-=7200000;localStorage.setItem('rose_admin_pkce_v1',JSON.stringify(expired));url='https://example.invalid/executive-creative.html?code=fixture-expired';await assert.rejects(auth.completeLink(),/expired/);
 // Each check runs even if an earlier one fails, so a regression lists every broken guarantee.
 const failures=[],check=async(name,fn)=>{fault=null;allow=true;url='https://example.invalid/executive-creative.html';localStorage.removeItem('rose_admin_pkce_v1');auth.save(session);try{await fn();console.log('PASS: '+name)}catch(e){failures.push(name);console.error('FAIL: '+name+': '+e.message)}};
 const on=(path,result)=>{fault=p=>p.pathname.endsWith(path)?result:null},pkce=()=>JSON.parse(localStorage.getItem('rose_admin_pkce_v1'))?.verifier;
 for(const down of ['network',503,429])await check('transient '+down+' failure locks the page but keeps the session',async()=>{
  for(const path of ['/user','/shop_admins']){on(path,down);assert.equal(await auth.ensure(),null);assert.equal(auth.read()?.access_token,'access');assert.match(auth.problem(),/session was kept/)}
  fault=null;assert.equal((await auth.ensure()).access_token,'access');assert.equal(auth.problem(),'');
 });
 await check('definitive rejection clears the session',async()=>{on('/user',403);assert.equal(await auth.ensure(),null);assert.equal(auth.read(),null)});
 await check('rejected refresh token clears the session',async()=>{auth.save({...session,expires_at:Date.now()-1});on('/token',400);assert.equal(await auth.ensure(),null);assert.equal(auth.read(),null)});
 await check('rotated refresh token survives a failed admin lookup',async()=>{auth.save({...session,refresh_token:'old',expires_at:Date.now()-1});on('/shop_admins',503);assert.equal(await auth.ensure(),null);assert.equal(auth.read()?.refresh_token,'refresh')});
 await check('session renewed by another tab is not cleared by a losing refresh',async()=>{auth.save({...session,access_token:'mine',expires_at:Date.now()-1});fault=p=>{if(p.pathname.endsWith('/token')){auth.save({...session,access_token:'theirs'});return 400}};assert.equal((await auth.ensure())?.access_token,'theirs')});
 await check('sign-out during a check wins',async()=>{fault=p=>{if(p.pathname.endsWith('/shop_admins'))auth.clear()};assert.equal(await auth.ensure(),null);assert.equal(auth.read(),null)});
 await check('refused resend keeps the first link usable',async()=>{await auth.sendLink(me.email);const first=pkce();on('/otp',429);await assert.rejects(auth.sendLink(me.email));fault=null;assert.equal(pkce(),first);url+='?code=first';assert.equal(await auth.completeLink(),true)});
 await check('either of two sent links can complete',async()=>{await auth.sendLink(me.email);const first=pkce();await auth.sendLink(me.email);assert.equal(pkce(),first)});
 await check('lost reply to a link request keeps the verifier',async()=>{on('/otp','network');await assert.rejects(auth.sendLink(me.email));assert(pkce())});
 await check('refused first request leaves no verifier',async()=>{on('/otp',500);await assert.rejects(auth.sendLink(me.email));assert.equal(localStorage.getItem('rose_admin_pkce_v1'),null)});
 await check('stray error or bad code does not burn a pending link',async()=>{await auth.sendLink(me.email);const v=pkce();url+='?error=access_denied';await assert.rejects(auth.completeLink());on('/token',400);url+='?code=junk';await assert.rejects(auth.completeLink(),/invalid or already used/);assert.equal(pkce(),v)});
 await check('error returned in the URL fragment is reported and scrubbed',async()=>{url+='#error=access_denied&error_code=otp_expired';await assert.rejects(auth.completeLink(),/expired/);assert(!url.includes('error'))});
 await check('non-admin link never replaces the stored session',async()=>{auth.clear();await auth.sendLink(me.email);allow=false;url+='?code=x';await assert.rejects(auth.completeLink(),/administrator access/);assert.equal(auth.read(),null)});
 assert.deepEqual(failures,[]);fault=null;
 const html=fs.readFileSync('executive-creative.html','utf8'),creative=fs.readFileSync('rose-executive-creative.js','utf8');
 assert(html.includes('id="email-login"'));assert(html.includes('id="login"'));assert(creative.includes('await session.completeLink()'));assert(creative.includes('await session.ensure()'));assert(/id="workspace"[^>]*hidden/.test(html));
 console.log('PASS: passwordless PKCE challenge, no auto-creation, callback scrubbing, approved-admin gate, session reuse/refresh deduplication, unauthorized/expired/unsolicited rejection, password fallback, hidden workspace.');
})().catch(e=>{console.error(e);process.exitCode=1});
