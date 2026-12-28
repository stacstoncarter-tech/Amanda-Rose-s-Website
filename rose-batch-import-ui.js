(()=>{
 'use strict';
 const queue=window.RoseCaptureQueue,core=window.RoseBatchImport,normalize=window.RoseProductImport.normalize,key='rose-pending-batch-v1',maxAge=2*60*60*1000;
 const main=document.querySelector('main'),node=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n};
 const say=(message)=>{const p=node('p',message);p.setAttribute('role','alert');main.prepend(p)};
 const remove=()=>{try{sessionStorage.removeItem(key)}catch{}};
 let items,received,restored=false,busy=false,storageAvailable=true;
 function newItem(capture){return {capture:{...normalize({...capture,version:1}),version:1},category:'',selected:true,usePrice:false,state:'pending',message:''}}
 function persist(){try{sessionStorage.setItem(key,JSON.stringify({received,items}))}catch{storageAvailable=false}}
 if(location.hash.startsWith(queue.PREFIX)){
  remove();
  try{items=queue.decode(location.hash).map(newItem);received=Date.now();persist()}
  catch(e){say('Capture batch could not be loaded: '+e.message);return}
  finally{window.RoseCaptureHelp?.forget();history.replaceState(null,'',location.pathname+location.search)}
 }else{
  // The single-product receiver owns its own explicit fragment.
  if(location.hash.startsWith('#rose-import='))return;
  try{
   const raw=sessionStorage.getItem(key);if(!raw)return;
   const saved=JSON.parse(raw),age=Date.now()-saved.received;
   if(!Number.isFinite(age)||age<0||age>maxAge||!Array.isArray(saved.items)||!saved.items.length||saved.items.length>queue.MAX_BATCH){remove();return}
   received=saved.received;
   items=saved.items.map(x=>({...newItem(x.capture),category:Object.hasOwn(core.categories,x.category)?x.category:'',selected:!!x.selected,usePrice:x.usePrice===true,state:['saved','existing','failed'].includes(x.state)?x.state:'pending',message:typeof x.message==='string'?x.message.slice(0,220):''}));
   restored=true;
  }catch{remove();return}
 }
 const panel=node('section');panel.className='panel';panel.id='capture-batch';
 const heading=node('h2',restored?'Resume capture batch':'Review capture batch'),intro=node('p','Select products, assign departments, then save as private drafts. Each product is checked for duplicates and read back after saving. The Executive Agent can discover newly saved products on its next scheduled run.');
 const controls=node('div');controls.className='grid';
 const bulkLabel=node('label','Set department for selected products'),bulk=node('select');
 bulk.append(new Option('Choose department',''),...Object.entries(core.categories).map(([v,t])=>new Option(t,v)));bulkLabel.append(bulk);
 const save=node('button','Save selected as drafts');save.type='button';
 const discard=node('button','Close batch');discard.type='button';discard.className='secondary';
 const status=node('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const list=node('div');list.id='capture-batch-list';controls.append(bulkLabel,save,discard);
 panel.append(heading,intro,controls,status,list);main.prepend(panel);
 function render(){
  list.replaceChildren();
  for(const [i,item] of items.entries()){
   const d=item.capture,done=item.state==='saved'||item.state==='existing',row=node('article');row.className='panel batch-item';row.style.padding='12px';row.style.margin='10px 0';
   const label=node('label'),check=node('input');check.type='checkbox';check.checked=item.selected&&!done;check.disabled=done||busy;check.id='batch-select-'+i;label.style.display='flex';label.style.alignItems='center';label.style.gap='8px';
   label.append(check,node('strong',d.name||'Name missing'));check.onchange=()=>{item.selected=check.checked;persist();render()};
   const details=node('p',[d.brand||new URL(d.url).hostname,d.price?'':'Price unavailable'].filter(Boolean).join(' · '));details.style.overflowWrap='anywhere';row.append(label,details);
   if(d.image){const image=node('img');image.src=d.image;image.alt='Captured product';image.referrerPolicy='no-referrer';image.style.cssText='display:block;width:100%;max-width:120px;height:120px;object-fit:contain;';image.onerror=()=>{image.hidden=true};row.append(image)}
   const link=node('a','View retailer');link.href=d.url;link.target='_blank';link.rel='noopener noreferrer';row.append(link);
   if(d.price){const label=d.currency+' '+d.price,text=node('p',item.usePrice?label+(done?' was accepted.':' will be saved with this product.'):'The store page lists '+label+'. '+(done?'It was not accepted.':'Check it on the store page, then:'));text.id='batch-price-'+i;text.tabIndex=-1;row.append(text);if(!done&&!item.usePrice){const use=node('button','Use '+label);use.type='button';use.disabled=busy;use.setAttribute('aria-describedby',text.id);use.onclick=()=>{item.usePrice=true;persist();render();document.getElementById(text.id).focus()};row.append(use)}}
   if(d.warnings.length){const ul=node('ul');for(const warning of d.warnings)ul.append(node('li',warning));row.append(ul)}
   const catLabel=node('label','Department'),category=node('select');category.id='batch-category-'+i;category.append(new Option('Choose department',''),...Object.entries(core.categories).map(([v,t])=>new Option(t,v)));category.value=item.category;category.disabled=done||busy;category.onchange=()=>{item.category=category.value;persist();render()};catLabel.append(category);row.append(catLabel);
   const message=node('p',item.message||(done?'Completed':'Not saved yet'));message.className='muted';row.append(message);
   list.append(row);
  }
  save.disabled=busy||!items.some(x=>x.selected&&!['saved','existing'].includes(x.state));discard.disabled=busy;bulk.disabled=busy;
 }
 bulk.onchange=()=>{if(!bulk.value)return;for(const item of items)if(item.selected&&!['saved','existing'].includes(item.state))item.category=bulk.value;bulk.value='';persist();render()};
 discard.onclick=()=>{if(busy)return;remove();panel.remove()};
 save.onclick=async()=>{
  if(busy)return;
  if(document.getElementById('workspace').hidden){status.textContent='Sign in to Shop Manager before saving drafts.';return}
  const selected=items.filter(x=>x.selected&&!['saved','existing'].includes(x.state));
  if(selected.some(x=>!Object.hasOwn(core.categories,x.category)||!x.capture.name)){status.textContent='Choose a department and make sure every selected product has a name.';return}
  busy=true;render();let saved=0,existing=0,failed=0;
  for(const item of selected){
   status.textContent='Checking '+item.capture.name+'…';
   try{const result=await window.RoseOfferEditor.saveCapturedDraft(item.usePrice?item.capture:{...item.capture,price:'',currency:''},item.category);item.state=result.status;item.message=result.status==='saved'?'Draft saved and verified.':'Already in catalog. Existing product kept unchanged.';item.selected=false;if(result.status==='saved')saved++;else existing++}
   catch(e){item.state='failed';item.message=e.message||'Save failed. Retry this item.';failed++;if(e.stopped){persist();render();break}}
   persist();render()
  }
  busy=false;render();
  status.textContent=saved+' verified draft(s) · '+existing+' existing product(s) · '+failed+' failed.'+(failed?' Select failed items and retry.':'')+(storageAvailable?'':' Capture recovery unavailable; keep this tab open.');
  if(saved)try{await window.RoseOfferEditor.refreshAfterBatch()}catch{status.textContent+=' Catalog list refresh failed; saved drafts were verified separately.'}
 };
 render();
 status.textContent=storageAvailable?'Nothing will be saved until you click Save selected as drafts. This review can be resumed in this tab for two hours.':'Capture recovery unavailable. Keep this tab open.';
})();
