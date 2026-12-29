(()=>{
 'use strict';
 if(location.hash.startsWith('#rose-batch='))return;
 const prefix='#rose-import=';
 const key='rose-pending-product-capture-v1',maxAge=2*60*60*1000;
 const main=document.querySelector('main');
 const forget=()=>{try{sessionStorage.removeItem(key)}catch{}};
 const alert=message=>{const p=document.createElement('p');p.textContent=message;p.setAttribute('role','alert');main.prepend(p)};
 let start=null,pending,storageAvailable=true,restored=false;
 if(location.hash.startsWith(prefix)){
  forget();
  try{
   if(location.hash.length>24000)throw Error('Product capture is too large.');
   pending=RoseProductImport.normalize(JSON.parse(decodeURIComponent(location.hash.slice(prefix.length))));
   start=window.RoseCaptureHelp?.take()||null;
   try{sessionStorage.setItem(key,JSON.stringify({received:Date.now(),start,capture:{...pending,version:1}}))}catch{storageAvailable=false}
  }catch(e){
   alert('Product capture could not be loaded: '+e.message);
  }finally{
   history.replaceState(null,'',location.pathname+location.search);
  }
 }else{
  try{
   const raw=sessionStorage.getItem(key);
   if(!raw)return;
   const saved=JSON.parse(raw),age=Date.now()-saved.received;
   if(!Number.isFinite(age)||age<0||age>maxAge){forget();return}
   pending=RoseProductImport.normalize(saved.capture);start=saved.start;restored=true;
  }catch{forget();return}
 }
 if(!pending)return;
 const panel=document.createElement('section');panel.className='panel';
 const heading=document.createElement('h2');heading.textContent=restored?'Resume captured product':'Product captured from vendor';
 const summary=document.createElement('p');summary.textContent=[pending.name||'Untitled product',pending.brand||new URL(pending.url).hostname].join(' · ');
 const info=document.createElement('p');info.textContent='Sign in if needed, then apply these details to a new draft. Existing unsaved form values will be replaced. '+(storageAvailable?'This capture can be recovered in this tab for up to two hours before applying or discarding it.':'Keep this tab open; capture recovery on refresh is unavailable.');
 const button=document.createElement('button');button.type='button';button.textContent='Use captured product';
 const discard=document.createElement('button');discard.type='button';discard.className='secondary';discard.textContent='Discard capture';
 const status=document.createElement('p');status.setAttribute('role','status');
 panel.append(heading,summary,info);
 if(pending.warnings.length){
  const list=document.createElement('ul');
  for(const warning of pending.warnings){const li=document.createElement('li');li.textContent=warning;list.append(li)}
  panel.append(list);
 }
 panel.append(button,discard,status);main.prepend(panel);
 discard.onclick=()=>{forget();panel.remove()};
 button.onclick=async()=>{
  if(button.disabled)return;
  const workspace=document.getElementById('workspace');
  if(workspace.hidden){status.textContent='Sign in to Shop Manager first, then use the captured product.';return}
  const form=document.getElementById('offer-form');
  if([...form.querySelectorAll('input,textarea')].some(i=>i.value)&&!confirm('Replace current unsaved form values with this captured product?'))return;
  button.disabled=true;discard.disabled=true;
  try{
   status.textContent=await window.RoseOfferEditor.applyCapture({...pending,version:1},start);
   forget();discard.hidden=true;
   form.scrollIntoView({behavior:'smooth',block:'start'});
  }catch(e){
   status.textContent=e.message||'Unable to apply capture. Try again.';
   button.disabled=false;discard.disabled=false;
  }
 };
})();
