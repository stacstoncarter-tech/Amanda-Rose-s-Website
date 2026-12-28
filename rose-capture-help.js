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
const api={device,shopText};
if(typeof module!=='undefined'){module.exports=api;return}
const node=(tag,text,props)=>Object.assign(document.createElement(tag),text==null?{}:{textContent:text},props);
const store=(url,text)=>node('a',text,{href:url,target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'});
// The link a search started with, so it is still there when a capture comes back in another tab.
api.start=url=>{try{localStorage.setItem(KEY,JSON.stringify({url,at:Date.now()}))}catch{}};
api.forget=()=>{try{localStorage.removeItem(KEY)}catch{}};
api.started=()=>{try{const x=JSON.parse(localStorage.getItem(KEY)),age=Date.now()-x.at;return age>=0&&age<maxAge&&typeof x.url==='string'&&x.url.length<=4096&&new URL(x.url).protocol==='https:'?x.url:''}catch{return ''}};
api.guide=function(root,{setup,manual}){
 return url=>{
  root.replaceChildren();let link=null;try{link=new URL(url)}catch{}
  root.hidden=link?.protocol!=='https:';if(root.hidden)return;
  const kind=device(navigator),test=scope.RoseCaptureTarget.isPreview(location.href),steps=node('ol'),open=store(url,'Open store page'),others=node('p',null,{className:'muted'});
  const step=(...parts)=>{const li=node('li');li.append(...parts);steps.append(li)};
  root.style.overflowWrap='anywhere';open.className='button';steps.className='capture-steps';
  const install=node('a',null,{href:kind==='iphone'?'mobile-capture.html#setup':'product-import.html'}),hand=node('button',kind==='other'?'Fill in by hand':'Fill in by hand instead',{type:'button',className:'secondary'});
  hand.onclick=manual;hand.style.cssText='background:none;border:0;padding:0;margin:0;color:inherit;font:inherit;text-decoration:underline;min-height:0;width:auto';
  if(kind==='iphone'){
   step(open);step('In Safari, tap Share, then “'+(test?'Amanda Rose TEST':'Add to Amanda Rose')+'”.');step('The details open here for your review.');
   install.textContent=test?'Set up the test shortcut (once for this test address)':'Not set up yet? Set up the iPhone shortcut';
   if(setup)install.onclick=e=>{e.preventDefault();setup()};
  }else if(kind==='computer'){
   step(open);step('Click the Amanda Rose extension, then “Capture this product”.');step('Choose “Review in Shop Manager”.');
   install.textContent=test?'Set up the test extension for this test address':'Not installed yet? Get the extension';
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
 text.setAttribute('role','status');button.setAttribute('aria-describedby',text.id);root.append(text,button);root.style.marginBottom='16px';
 function render(){
  root.hidden=!own;const using=form.elements.url.value===own;
  text.textContent=own?(using?'Your own link is in the form. Store address: '+captured:'The form has the store address. If this is the product you were looking for, you can use the link you started with: '+own):'';button.textContent=using?'Use the store address':'Use my link';
 }
 button.onclick=()=>{const before=form.elements.url.value,now=before===own?captured:own;form.elements.url.value=now;changed(before,now);render();text.focus()};
 const show=address=>{captured=address||'';own=captured?api.started():'';if(own===captured)own='';render()};
 show();return show;
};
api.descriptionCheck=function(form,root){
 root.setAttribute('role','status');
 const check=()=>{root.textContent=shopText(form.elements.description.value)?'Check this description: it looks like shop text, not a description of the product.':'';root.hidden=!root.textContent};
 form.elements.description.addEventListener('change',check);check();return check;
};
scope.RoseCaptureHelp=api;
})(typeof window!=='undefined'?window:globalThis);
