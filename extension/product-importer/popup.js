(()=>{'use strict';const $=id=>document.getElementById(id);let captured=null;
const q=typeof RoseCaptureQueue==='undefined'?null:RoseCaptureQueue,queueKey='rose-capture-queue-v1';
let items=[],selected=new Set(),queueAvailable=false;
const queueStatus=m=>{if(q)$('queue-status').textContent=m};
function writeQueue(next){localStorage.setItem(queueKey,JSON.stringify(next));items=next;renderQueue()}
function renderQueue(){
 if(!q)return;
 const root=$('queue-list');root.replaceChildren();
 selected=new Set([...selected].filter(key=>items.some(x=>q.identity(x.url)===key)));
 for(const item of items){
  const key=q.identity(item.url),label=document.createElement('label'),check=document.createElement('input'),copy=document.createElement('span');
  check.type='checkbox';check.checked=selected.has(key);check.onchange=()=>{if(check.checked){if(selected.size>=q.MAX_BATCH){check.checked=false;queueStatus('Select up to 10 products per batch.');return}selected.add(key)}else selected.delete(key);updateQueueButtons()};
  copy.textContent=(item.name||'Untitled product')+' · '+(item.brand||new URL(item.url).hostname);label.append(check,copy);root.append(label)
 }
 if(!items.length){const p=document.createElement('p');p.textContent='No queued products yet.';root.append(p)}
 $('queue-count').textContent=String(items.length);updateQueueButtons()
}
function updateQueueButtons(){if(!q)return;$('queue-open').disabled=!queueAvailable||!selected.size;$('queue-remove').disabled=!queueAvailable||!selected.size;$('queue-add').disabled=!queueAvailable||!captured}
if(q){
 try{items=q.validate(JSON.parse(localStorage.getItem(queueKey)||'[]'));queueAvailable=true;selected=new Set(items.slice(0,q.MAX_BATCH).map(x=>q.identity(x.url)))}catch(e){queueStatus('Queue unavailable: '+e.message+' Single product review still works.')}
 renderQueue();
 $('queue-add').onclick=()=>{if(!captured||!queueAvailable)return;try{const result=q.add(items,captured);if(!result.added){queueStatus('Already queued. The original capture was kept.');return}if(selected.size<q.MAX_BATCH)selected.add(q.identity(captured.url));writeQueue(result.items);queueStatus('Product added to the capture queue.')}catch(e){queueStatus(e.message)}};
 $('queue-open').onclick=async()=>{if(!selected.size)return;try{const hash=q.encode(items.filter(x=>selected.has(q.identity(x.url))));await chrome.tabs.create({url:'https://amanda-rose-website.vercel.app/offer-editor.html'+hash});queueStatus('Batch opened in Shop Manager. Remove queued items only after verifying your drafts.')}catch(e){queueStatus(e.message||'Could not open batch. Try again.')}};
 $('queue-remove').onclick=()=>{if(!selected.size)return;try{writeQueue(items.filter(x=>!selected.has(q.identity(x.url))));queueStatus('Selected captures removed from this device. No catalog products were deleted.')}catch(e){queueStatus(e.message)}}
}

$('capture').onclick=async()=>{captured=null;updateQueueButtons();$('open').disabled=true;$('preview').hidden=true;$('capture').disabled=true;$('status').textContent='Reading the current product page…';try{const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||!tab.url?.startsWith('https://'))throw Error('Open an HTTPS vendor product page first.');const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:roseCaptureProduct});if(!result?.name&&!result?.image)throw Error('No product details found. Open the product itself and try again.');captured=result;updateQueueButtons();for(const key of ['name','brand','description'])$(key).textContent=result[key]||'';$('price').textContent=result.price?result.currency+' '+result.price+' (captured now)':'Price unavailable';$('image').hidden=!result.image;if(result.image)$('image').src=result.image;$('image').onerror=()=>{$('image').hidden=true;$('status').textContent='Product captured, but its image could not load. Check it in the editor.'};$('warnings').replaceChildren(...result.warnings.map(w=>{const li=document.createElement('li');li.textContent=w;return li}));$('preview').hidden=false;$('open').disabled=false;$('status').textContent='Captured. Review the details before adding this product.'}catch(e){$('status').textContent=e.message||'Unable to read this page. Reload the product and try again.'}finally{$('capture').disabled=false}};
$('open').onclick=async()=>{if(!captured)return;const hash=encodeURIComponent(JSON.stringify(captured));if(hash.length>24000){$('status').textContent='Product data is too large. Use the URL importer in Shop Manager.';return}try{await chrome.tabs.create({url:'https://amanda-rose-website.vercel.app/offer-editor.html#rose-import='+hash});window.close()}catch{$('status').textContent='Could not open Shop Manager. Please try again.'}};
})();
