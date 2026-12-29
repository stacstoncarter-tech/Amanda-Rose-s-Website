/* What to do when a store page could not be read: one clear next step for the device in use. Shared by Shop Manager and the phone page. */
(function(scope){'use strict';
const KEY='rose_capture_start_v1',maxAge=2*60*60*1000;
// iPads call themselves Macintosh, but only they have a touch screen.
function device(nav){
 const ua=String(nav?.userAgent||'');
 if(/iPhone|iPod|iPad/.test(ua)||/Macintosh/.test(ua)&&nav.maxTouchPoints>1)return 'iphone';
 return /Android|Mobile/.test(ua)?'other':'computer';
}
// Descriptions that advertise the shop instead of describing the product.
const shopText=v=>/\b(shop|buy|browse)\b[^.!?]{0,160}\b(at|on|from)\b|\bread (customer )?reviews\b|\bdiscover (product details|more)\b|\bfree (shipping|returns|delivery)\b|\bofficial (site|store|website)\b|\bsign up\b/i.test(String(v||''));
// Whether the link a search started with may be offered for a captured product. In the same store it must be the same
// product page; another host (an affiliate or short link) cannot be compared. Better no offer than a wrong one.
const place=u=>u.hostname.toLowerCase().replace(/^(www|m|mobile)\./,'');
const idKey=/^(id|p|pid|sku|item|product|(product|item|style|prod|article)[_-]?(id|no|number|code))$/i;
const ids=u=>[...u.searchParams].filter(([k])=>idKey.test(k)).map(x=>x.join('=').toLowerCase()).sort().join('&')+(/^#[!/]/.test(u.hash)?u.hash:'');
function mayOffer(start,captured){
 try{
  const a=new URL(start),b=new URL(captured);
  if(start===captured)return false;
  return place(a)!==place(b)||a.pathname.replace(/\/$/,'')===b.pathname.replace(/\/$/,'')&&ids(a)===ids(b);
 }catch{return false}
}
// A start is {url, at}; anything else, or one older than two hours, is no start.
function validStart(x){
 try{const age=Date.now()-x.at;return age>=0&&age<maxAge&&typeof x.url==='string'&&x.url.length<=4096&&new URL(x.url).protocol==='https:'?{url:x.url,at:x.at}:null}catch{return null}
}
const api={device,shopText,mayOffer,validStart};
if(typeof module!=='undefined'){module.exports=api;return}
const node=(tag,text,props)=>Object.assign(document.createElement(tag),text==null?{}:{textContent:text},props);
const store=(url,text)=>node('a',text,{href:url,target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'});
// The link a search started with, so it is still there when a capture comes back in another tab.
api.start=url=>{try{localStorage.setItem(KEY,JSON.stringify({url,at:Date.now()}))}catch{}};
api.forget=()=>{try{localStorage.removeItem(KEY)}catch{}};
// The first capture takes the link with it, so it can never be offered for a later product.
api.take=()=>{let x=null;try{x=validStart(JSON.parse(localStorage.getItem(KEY)))}catch{}api.forget();return x};
api.guide=function(root,{setup,manual}){
 return url=>{
  root.replaceChildren();let link=null;try{link=new URL(url)}catch{}
  root.hidden=link?.protocol!=='https:';if(root.hidden)return;
  const kind=device(navigator),test=scope.RoseCaptureTarget.isPreview(location.href),elsewhere=scope.RoseCaptureTarget.origin(location.href)!==location.origin,safari=!/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo/.test(navigator.userAgent),steps=node('ol'),open=store(url,'Open store page'),others=node('p',null,{className:'muted'});
  const step=(...parts)=>{const li=node('li');li.append(...parts);steps.append(li)};
  root.style.overflowWrap='anywhere';open.className='button';steps.className='capture-steps';
  const install=node('a',null,{href:kind==='iphone'?'mobile-capture.html#setup':'product-import.html'}),hand=node('button',kind==='other'?'Fill in by hand':'Fill in by hand instead',{type:'button',className:'secondary'});
  hand.onclick=manual;hand.style.cssText='background:none;border:0;padding:0;margin:0;color:inherit;font:inherit;text-decoration:underline;min-height:0;width:auto';
  if(kind==='iphone'){
   step(open);step((safari?'On the store page, tap Share, then “':'The capture works only in Safari: copy the page’s address, open it in Safari, tap Share, then “')+(test?'Amanda Rose TEST':'Add to Amanda Rose')+'”.');step('The details open on the Amanda Rose phone page'+(elsewhere?' of the live site, not on this address':'')+', probably in a new tab. Review them there.');
   install.textContent=test?'Set up the test shortcut (once for this test address)':'Not set up yet? Set up the iPhone shortcut';
   if(setup)install.onclick=e=>{e.preventDefault();setup()};
  }else if(kind==='computer'){
   step(open);step('Click the Amanda Rose extension, then “Capture this product”.');step('Choose “Review in Shop Manager”. It opens in a new tab'+(test||elsewhere?', on the live site and not on this address':'')+'.');
   install.textContent='Not installed yet? Get the extension';
  }else{step(open);step('Copy the title, image address and price you need.');step('Come back here and fill them in.')}
  root.append(node('strong',kind==='iphone'?'Capture it with Safari':kind==='computer'?'Capture it with the browser extension':'Fill it in from the store page'),steps);
  if(kind!=='other')root.append(node('p')),root.lastChild.append(install);
  if(kind==='iphone')others.append('If the store’s app opens, press and hold the button and open the link in a new tab. ');
  others.append('Other ways: ');
  if(kind!=='iphone'){const phone=node('a','iPhone shortcut',{href:'mobile-capture.html#setup'});if(setup)phone.onclick=e=>{e.preventDefault();setup()};others.append(phone,' · ')}
  if(kind!=='computer')others.append(node('a','computer extension',{href:'product-import.html'}),' · ');
  others.append(hand);root.append(others);
 };
};
// The captured address stays in the form. The link the person started with is offered beside it, unchanged.
api.linkChoice=function(form,root,changed){
 const text=node('p',null,{id:root.id+'-text',tabIndex:-1}),button=node('button',null,{type:'button',className:'secondary'});let captured='',own='';
 let at='';
 text.setAttribute('role','status');button.setAttribute('aria-describedby',text.id);root.append(text,button);root.style.marginBottom='16px';
 function render(){
  const now=form.elements.url.value,using=now===own;root.hidden=!own;
  text.textContent=!own?'':using?'Your link from the search at '+at+' is in the form. Address of the captured page: '+captured:
   'The form has '+(now===captured?'the store address':now?'the address you entered':'no address')+'. Your search at '+at+' started with this link: '+own+' Use it only if this is the same product.';
  button.textContent=using?'Use the store address':'Use my link';
 }
 button.onclick=()=>{
  const before=form.elements.url.value,now=before===own?captured:own;
  if(before&&before!==own&&before!==captured&&!confirm('Replace the address you entered with your link from the search?'))return;
  form.elements.url.value=now;changed(before,now);render();text.focus();
 };
 form.elements.url.addEventListener('input',render);
 const show=(address,start)=>{
  const from=address?validStart(start):null;captured=address||'';own=from&&mayOffer(from.url,captured)?from.url:'';
  at=own?new Date(from.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'';render();
 };
 show();return show;
};
api.descriptionCheck=function(form,root){
 root.setAttribute('role','status');
 const check=()=>{root.textContent=shopText(form.elements.description.value)?'Check this description: it looks like shop text, not a description of the product.':'';root.hidden=!root.textContent};
 form.elements.description.addEventListener('change',check);check();return check;
};
scope.RoseCaptureHelp=api;
})(typeof window!=='undefined'?window:globalThis);
