(function(scope){
'use strict';
const MAX=24000,KEY='rose_mobile_capture_v1';
const normalize=raw=>scope.RoseProductImport.normalize(raw);
function parseFragment(hash){
 if(hash==='#rose-error')throw Error('This is not a supported HTTPS product page.');
 if(!hash.startsWith('#rose-import=')&&!hash.startsWith('#rose-url='))return null;
 if(hash.length>MAX)throw Error('Capture is too large; try the URL-only shortcut.');
 if(hash.startsWith('#rose-import='))return {data:normalize(JSON.parse(decodeURIComponent(hash.slice(13)))),source:'safari_share'};
 return {data:normalize({version:1,url:decodeURIComponent(hash.slice(10))}),source:'mobile_link'};
}
function parseStored(raw){
 if(!raw)return null;const x=JSON.parse(raw);
 if(!['safari_share','mobile_link'].includes(x.source))throw Error('Invalid saved capture');
 return {data:normalize({...x.data,version:1}),source:x.source,start:x.start};
}
if(typeof module!=='undefined'){module.exports={parseFragment,parseStored};return}
const $=id=>document.getElementById(id),form=$('capture-form'),cfg=scope.ROSE_SUPABASE,session=scope.RoseAdminSession;
let pending=null,token='',busy=false,sessionRevision=0,script='',dirty=false;
const showPrice=scope.RoseProductImport.priceOffer(form,$('price-offer'),()=>{dirty=true;pending.data.captured_at=new Date().toISOString();persist()});
const help=scope.RoseCaptureHelp,target=scope.RoseCaptureTarget;let wantSetup=location.hash==='#setup';
const showLink=help.linkChoice(form,$('link-choice'),()=>{dirty=true}),checkDescription=help.descriptionCheck(form,$('description-check'));
const showHelp=help.guide($('capture-help'),{setup:openSetup,manual:()=>form.elements.name.focus()});
function openSetup(){wantSetup=true;$('setup').hidden=false;$('setup').scrollIntoView();getScript().catch(e=>{$('copy-status').textContent=e.message})}
const say=message=>{$('status').textContent=message||''};
function persist(){try{if(pending)sessionStorage.setItem(KEY,JSON.stringify(pending));else sessionStorage.removeItem(KEY)}catch{}}
function clearCapture(){showPrice();showLink();showHelp('');wantSetup=false;pending=null;sessionRevision++;persist();form.reset();$('preview').removeAttribute('src');$('preview-box').hidden=true;$('existing').textContent='';$('auth').hidden=true;$('workspace').hidden=true;$('success').hidden=true;$('setup').hidden=false;$('manual').hidden=false}
function readFragment(){
 if(location.hash.startsWith('#rose-')){
  const own=pending&&dirty,hash=location.hash;let next=null,problem='';
  try{next=parseFragment(hash)}catch(e){problem='Capture rejected: '+e.message}
  if(next?.source==='safari_share')next.start=help.take();
  // Entries made for the product on this page are given up only after asking.
  if(own&&(problem||!confirm('You have unsaved entries for the product on this page. Replace them with the newly shared product?'))){
   history.replaceState(null,'',location.pathname+location.search);say((problem||'The newly shared product was not opened.')+' Your entries are still here.');return false;
  }
  if(problem){clearCapture();say(problem)}else{pending=next;persist()}
  history.replaceState(null,'',location.pathname+location.search);
 }else{try{pending=parseStored(sessionStorage.getItem(KEY))}catch(e){clearCapture();say('An invalid pending capture was discarded.')}}
 return true;
}
const timeLimit=ms=>{const c=new AbortController();setTimeout(()=>c.abort(),ms);return c.signal};
async function request(path,method='GET',body,signal){
 if(!token)throw Error('Administrator sign-in required');
 const r=await fetch(cfg.url+'/rest/v1/'+path,{method,signal,cache:'no-store',headers:{apikey:cfg.key,Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const d=await r.json().catch(()=>null);if(!r.ok)throw Error(d?.message||'Capture request failed ('+r.status+')');return d;
}
function preview(url){
 const img=$('preview');img.onerror=()=>{$('preview-box').hidden=true};if(!url){img.removeAttribute('src');$('preview-box').hidden=true;return}
 img.src=url;$('preview-box').hidden=false;
}
function guessCategory(data){try{const h=new URL(data.url).hostname.toLowerCase();if(/(^|\.)(fashionnova\.com|ae\.com|aerie\.com|halara\.com)$/.test(h))return 'fashion';if(/(^|\.)(ulta\.com|sephora\.com)$/.test(h))return 'beauty'}catch{}return ''}
function showForm(){
 if(!pending)return;
 dirty=false;const d=pending.data,shared=pending.source==='safari_share';showHelp('');
 $('auth').hidden=true;$('workspace').hidden=false;$('setup').hidden=!wantSetup;$('manual').hidden=true;
 for(const key of ['name','brand','url','image','brand_logo','description'])form.elements[key].value=d[key]||'';
 form.elements.category.value=guessCategory(d);
 form.elements.price.value=form.elements.currency.value='';showPrice(shared?scope.RoseProductImport.capturedPrice(d):null,d.url);checkDescription();showLink(shared?d.url:'',pending.start);
 $('source-label').textContent=shared?'Captured from the current Safari page.':'Shared product URL; details may need to be filled in.';
 preview(d.image);
}
const labels={name:'title',brand:'brand',image:'image',brand_logo:'logo',description:'description'};
async function inspect(){
 const current=pending,revision=sessionRevision;if(!current)return;
 const d=current.data;
 // URL-only imports ask the preview service, which needs this administrator session; failure is recoverable.
 if(current.source==='mobile_link'&&!d.name){
  const limit=timeLimit(20000);
  try{say('Finding product details…');const r=await fetch('/api/product-preview',{signal:limit,method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({url:d.url})});const raw=await r.text();if(revision!==sessionRevision||pending!==current)return;
   let data;try{data=JSON.parse(raw)}catch{throw Error('The preview service returned an error. Try again in a moment.')}
   if(!r.ok)throw Error(data.error||'Automatic preview unavailable');
   const found=normalize({version:1,...data,price:'',currency:'',url:d.url,captured_at:new Date().toISOString()}),kept=[];
   if(!dirty){current.data=found;persist();showForm()}
   // Entries made while the search ran stay; only empty fields are filled.
   else{
    for(const [key,label] of Object.entries(labels)){const field=form.elements[key],own=field.value.trim();if(!own)field.value=found[key];else if(found[key]&&own!==found[key])kept.push(label)}
    if(!form.elements.category.value)form.elements.category.value=guessCategory(d);
    preview(form.elements.image.value);
   }
   showPrice(data,d.url);checkDescription();if(data.missing?.length){help.start(d.url);showHelp(d.url)}else help.forget();
   say(['Review the captured details.',data.message,data.listed_price?'The store page also lists a price. It waits next to the Price field below for your check.':'',kept.length?'Your own entries were kept: '+kept.join(', ')+'.':'',...(data.warnings||[])].filter(Boolean).join(' '));
  }catch(e){if(revision!==sessionRevision||pending!==current)return;say('Automatic preview unavailable. '+(limit.aborted?'The store or the service took too long.':e instanceof TypeError?'The service could not be reached.':e.message||'')+' Your link is kept.');help.start(d.url);showHelp(d.url)}
 }
 try{const found=await request('rpc/rose_find_offer_url','POST',{p_url:d.url},timeLimit(10000));if(revision!==sessionRevision||pending!==current)return;if(found?.[0]&&found[0].category!=='codes'){$('existing').textContent='Already saved: '+found[0].name+'. The existing product will be reused, not changed.';if(!form.elements.name.value)form.elements.name.value=found[0].name;if(!form.elements.category.value&&['fashion','beauty','mom'].includes(found[0].category))form.elements.category.value=found[0].category;}}
 catch(e){if(revision===sessionRevision)say('Could not check existing products yet; the save transaction will check again.')}
}
async function activate(){
 if(!pending)return;const revision=++sessionRevision;$('setup').hidden=!wantSetup;if(wantSetup)openSetup();$('manual').hidden=true;$('success').hidden=true;$('workspace').hidden=true;
 const s=await session.ensure();if(revision!==sessionRevision)return;token=s?.access_token||'';$('auth').hidden=!!s;
 if(!s){say('Sign in to continue with your captured product.');return}
 showForm();say(['Review the product before saving.',...(pending.source==='safari_share'?pending.data.warnings.filter(w=>!/price/i.test(w)):[])].join(' '));await inspect();
}
$('login').onsubmit=async e=>{e.preventDefault();try{await session.signIn($('email').value,$('password').value);$('password').value='';await activate()}catch(e){say(e.message)}};
$('logout').onclick=async()=>{if(busy)return;sessionRevision++;await session.signOut();token='';$('workspace').hidden=true;$('auth').hidden=false;$('password').value='';say('Signed out. Your pending product stays in this tab.')};
$('manual-form').onsubmit=e=>{e.preventDefault();try{pending={data:normalize({version:1,url:$('manual-url').value.trim()}),source:'mobile_link'};persist();activate().catch(e=>say(e.message))}catch(e){say(e.message)}};
$('discard').onclick=()=>{if(!busy){clearCapture();help.forget();say('Capture discarded. Nothing was saved.')}};
$('another').onclick=()=>{clearCapture();help.forget();$('manual-url').value='';say('Ready for another product.')};
form.addEventListener('input',()=>{dirty=true});
form.elements.image.addEventListener('change',()=>{try{const d=normalize({version:1,url:pending.data.url,image:form.elements.image.value});preview(d.image)}catch{}});
form.onsubmit=async e=>{
 e.preventDefault();if(busy||!pending)return;busy=true;$('save').disabled=true;say('Saving draft and assigning campaign…');
 try{
  const s=await session.ensure();if(!s)throw Error(session.problem()||'Session expired; sign in again before saving');token=s.access_token;
  const input=Object.fromEntries(new FormData(form)),category=input.category;
  if(!['fashion','beauty','mom'].includes(category))throw Error('Choose a category.');
  const clean=normalize({...input,version:1,captured_at:pending.data.captured_at});
  if(!clean.name)throw Error('Enter a product name.');
  if(input.price&&(!clean.price||!clean.currency))throw Error('Enter a valid price and currency.');
  if(input.image&&!clean.image||input.brand_logo&&!clean.brand_logo)throw Error('Image and logo links must use HTTPS.');
  const result=await request('rpc/rose_exec_capture_mobile','POST',{p_capture:{...clean,source:pending.source},p_category:category});
  if(!result?.product_id||!result?.campaign_id)throw Error('Save could not be confirmed. Retry to safely check the same product.');
  const [products,campaigns]=await Promise.all([request('shopping_offers?id=eq.'+encodeURIComponent(result.product_id)+'&select=id,name,url,status,category'),request('rose_exec_campaigns?id=eq.'+encodeURIComponent(result.campaign_id)+'&select=id,product_id,status')]);
  const p=products?.[0],c=campaigns?.[0];
  if(!p||!c||c.product_id!==p.id||(!result.reused&&(p.status!=='draft'||p.url!==clean.url)))throw Error('Campaign read-back could not be verified. Retrying will reuse the saved product.');
  clearCapture();help.forget();$('setup').hidden=true;$('manual').hidden=true;$('success').hidden=false;
  $('receipt').textContent=(result.reused?'Existing product reused: ':'New private draft saved: ')+p.name+'. Campaign '+c.id+' has been assigned. Current campaign state: '+c.status+'. No new publication performed.';say('Product and campaign verified.');
 }catch(e){say(e.message)}finally{busy=false;$('save').disabled=false;if(location.hash.startsWith('#rose-'))receive()}
};
async function getScript(){if(script)return script;const r=await fetch('downloads/amanda-rose-safari-capture.js',{cache:'no-store'});if(!r.ok)throw Error('Could not load the shortcut script');script=target.shortcutScript(await r.text(),location.href);$('script-text').value=script;$('copy-script').disabled=false;return script}
async function copy(value){if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);else throw Error('Select and copy the displayed text manually.')}
$('copy-script').onclick=async()=>{try{if(!script)throw Error('Script is still loading; try again.');await copy(script);$('copy-status').textContent='Script copied. Paste it into Run JavaScript on Webpage.'}catch(e){$('copy-status').textContent=e.message}};
$('copy-prefix').onclick=async()=>{try{await copy($('url-prefix').value);say('URL prefix copied.')}catch(e){say(e.message)}};
$('setup').querySelector('details').addEventListener('toggle',e=>{if(e.currentTarget.open)getScript().catch(err=>$('copy-status').textContent=err.message)});
function receive(){if(busy||!location.hash.startsWith('#rose-'))return;if(readFragment()&&pending)activate().catch(e=>say(e.message));}
if(target.isPreview(location.href)){
 $('test-note').hidden=false;$('test-note').textContent='Test address. The script below returns only to '+location.host+'. Create a second shortcut with it. Your normal shortcut stays as it is and keeps opening the live site.';
 $('shortcut-name').textContent='Amanda Rose TEST';
}else if(target.origin(location.href)!==location.origin){
 $('test-note').hidden=false;$('test-note').textContent='The script below opens the live site ('+new URL(target.LIVE).host+'), not this address.';
}
$('url-prefix').value=target.origin(location.href)+'/mobile-capture.html#rose-url=';
window.addEventListener('hashchange',receive);
readFragment();if(pending)activate().catch(e=>say(e.message));
else getScript().catch(e=>{$('copy-status').textContent=e.message});
})(typeof window!=='undefined'?window:globalThis);
