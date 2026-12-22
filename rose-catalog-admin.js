(()=>{'use strict';const $=id=>document.getElementById(id),form=$('catalog-form'),login=$('catalog-login'),taxonomy=window.ROSE_SITE_MAP;let products=[],content=[],base={},selected=null,dirty=false,loading=false,loadQueued=false,offset=0,hasNext=false;let searchTimer;
const status=t=>$('catalog-status').textContent=t;
function options(select,entries,empty){select.replaceChildren();if(empty!==undefined)select.add(new Option(empty,''));for(const [value,title] of entries)select.add(new Option(title,value));}
function categories(cat='',sub=''){const d=taxonomy[form.elements.department.value];options(form.elements.shopping_category,Object.entries(d?.categories||{}).map(([id,c])=>[id,c.name]),'All categories');form.elements.shopping_category.value=cat;subcategories(sub)}
function subcategories(sub=''){const c=taxonomy[form.elements.department.value]?.categories[form.elements.shopping_category.value];options(form.elements.subcategory,(c?.subcategories||[]).map(s=>[s,s]),'All subcategories');form.elements.subcategory.value=sub;}
async function request(path,opts={}){const session=await RoseAdminSession.ensure();if(!session){$('catalog-workspace').hidden=true;login.hidden=false;throw Error(window.RoseAdminSession.problem()||'Please sign in with an approved administrator account.')}const cfg=window.ROSE_SUPABASE;const r=await fetch(cfg.url+'/rest/v1/'+path,{...opts,headers:{apikey:cfg.key,Authorization:'Bearer '+session.access_token,...opts.headers}});const d=await r.json().catch(()=>null);if(!r.ok){if(['42703','PGRST204'].includes(d?.code))throw Error('Catalog database setup is required before changes can be saved.');throw Error(d?.message||'Catalog request failed.')}return d;}
function show(id){selected=products.find(o=>String(o.id)===id);dirty=false;$('catalog-save').disabled=!selected||loading;if(!selected)return;const m={...base.products?.[id],...selected.catalog};form.reset();form.elements.brand.value=m.brand||'';form.elements.department.value=m.department||({lifestyle:'home'}[selected.category])||selected.category;categories(m.shopping_category||'',m.subcategory||'');for(const box of form.querySelectorAll('[name=collections]'))box.checked=(m.collections||[]).includes(box.value);form.elements.deal_type.value=m.deal_type||'';for(const opt of form.elements.related_content_ids.options)opt.selected=(m.related_content_ids||[]).includes(opt.value);$('catalog-title').textContent=selected.name;$('catalog-product-state').textContent=selected.status==='published'?'Published product — organization changes affect the public shop.':'Draft product — hidden from the public shop.';}
function renderList(){options($('catalog-product'),products.map(p=>[p.id,p.name+' ('+p.status+')']));$('catalog-product').value=selected?.id||'';}
function updatePager(){
 $('catalog-prev').disabled=loading||offset===0;
 $('catalog-next').disabled=loading||!hasNext;
}
async function load(){
 if(loading){loadQueued=true;return;}
 loading=true;
 $('catalog-save').disabled=true;
 updatePager();
 status('Loading saved products and content…');
 const requestedOffset=offset;
 try{
  const [offers,stories,defaults]=await Promise.all([
   request('rose_offer_catalog?'+RoseShopApi.params({products:true,search:$('catalog-search').value,offset:requestedOffset,limit:51,sort:'newest'})),
   request('creator_content?select=id,title,status&order=created_at.desc'),
   fetch('shopping-curation.json').then(r=>{if(!r.ok)throw Error('Classification defaults could not be loaded.');return r.json()})
  ]);
  if(loadQueued)return;
  hasNext=offers.length>50;
  products=offers.slice(0,50);
  content=stories;
  base=defaults;
  options(form.elements.related_content_ids,content.map(o=>[o.id,o.title+(o.status==='published'?'':' (draft)')]));
  $('catalog-workspace').hidden=false;
  login.hidden=true;
  renderList();
  const id=products.some(p=>p.id===selected?.id)?selected.id:products[0]?.id;
  if(id){$('catalog-product').value=id;show(id);}
  else{selected=null;$('catalog-title').textContent='Choose a product';$('catalog-product-state').textContent='';form.reset();}
  $('catalog-page').textContent=products.length?(requestedOffset+1)+'–'+(requestedOffset+products.length):'No matches';
  status(products.length?'Catalog loaded. Choose a product to organize.':'No matching products. Try another search or add a product in Shop Manager.');
 }catch(e){status(e.message);}
 finally{finishLoad();}
}
function finishLoad(){
 loading=false;
 if(loadQueued){loadQueued=false;void load();return;}
 $('catalog-save').disabled=!selected;
 updatePager();
}
options(form.elements.department,Object.entries(taxonomy).map(([id,d])=>[id,d.name]),'Choose department');
const labels={'favorites':'Amanda’s Favorites','shop-my-videos':'Shop My Videos','shop-the-look':'Shop the Look',seasonal:'Seasonal Finds','gift-guides':'Gift Guides'};for(const id of RoseCatalog.collections){const label=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.name='collections';box.value=id;label.append(box,document.createTextNode(labels[id]));$('catalog-collections').append(label)}
form.elements.department.onchange=()=>categories();form.elements.shopping_category.onchange=()=>subcategories();form.addEventListener('input',()=>{dirty=true;status('Unsaved organization changes.')});form.addEventListener('change',()=>{dirty=true;status('Unsaved organization changes.')});
$('catalog-search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(dirty&&!confirm('Search and discard unsaved changes?'))return;offset=0;load()},250)};$('catalog-prev').onclick=()=>{if(dirty&&!confirm('Change page and discard unsaved changes?'))return;offset=Math.max(0,offset-50);load()};$('catalog-next').onclick=()=>{if(dirty&&!confirm('Change page and discard unsaved changes?'))return;offset+=50;load()};$('catalog-product').onchange=e=>{if(dirty&&!confirm('Discard unsaved organization changes?')){e.target.value=selected?.id||'';return}show(e.target.value)};$('catalog-reload').onclick=()=>{if(!dirty||confirm('Reload and discard unsaved changes?'))load()};
form.onsubmit=async e=>{e.preventDefault();if(!selected||loading)return;const original=selected;try{const data=new FormData(form),catalog={...(original.catalog||{}),...RoseCatalog.normalize({...Object.fromEntries(data),collections:data.getAll('collections'),related_content_ids:data.getAll('related_content_ids')},taxonomy,content.map(o=>o.id))};loading=true;for(const control of $('catalog-workspace').querySelectorAll('input,select,button'))control.disabled=true;status('Saving organization…');const previous=original.catalog;const condition=previous==null?'&catalog=is.null':'&catalog=eq.'+encodeURIComponent(JSON.stringify(previous));const saved=await request('shopping_offers?id=eq.'+encodeURIComponent(original.id)+condition+'&select=id,catalog',{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify({catalog})});if(saved?.length!==1)throw Error('This product changed in another session. Reload before saving again.');const check=await request('shopping_offers?id=eq.'+encodeURIComponent(original.id)+'&select=id,catalog');if(check?.length!==1||Object.keys(catalog).some(key=>JSON.stringify(check[0].catalog[key])!==JSON.stringify(catalog[key])))throw Error('Save could not be verified. Reload to check the latest values.');original.catalog=check[0].catalog;dirty=false;status('Organization saved and verified. Published products now use these categories and connections.');}catch(e){status(e.message)}finally{for(const control of $('catalog-workspace').querySelectorAll('input,select,button'))control.disabled=false;finishLoad();}};
login.onsubmit=async e=>{e.preventDefault();const b=login.querySelector('button');b.disabled=true;try{await RoseAdminSession.signIn(login.elements.email.value.trim(),login.elements.password.value);login.elements.password.value='';await load()}catch(e){status(e.message)}finally{b.disabled=false}};
$('catalog-logout').onclick=async()=>{if(dirty&&!confirm('Sign out and discard unsaved changes?'))return;await RoseAdminSession.signOut();selected=null;products=[];content=[];dirty=false;form.reset();$('catalog-product').replaceChildren();$('catalog-workspace').hidden=true;login.hidden=false;status('Signed out.')};window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});RoseAdminSession.ensure().then(s=>{if(s)return load();login.hidden=false;status('Sign in with your website administrator account.')}).catch(e=>status(e.message));
})();
