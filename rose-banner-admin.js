(()=>{'use strict';const $=id=>document.getElementById(id),cfg=window.ROSE_SUPABASE,auth=window.RoseAdminSession;let items=[],editing=null,editingDesign={};
const form=$('editor'), renderer=window.RoseBannerRenderer;
const defaults=renderer.defaults, decode=renderer.decode;
const designElements=['eyebrow','title','subtitle','button'];
const designKeys=['overlay_opacity','overlay_color','button_padding_x','button_padding_y','button_bg_color','shadow_color','shadow_opacity','shadow_blur','shadow_x','shadow_y',...designElements.flatMap(key=>['position','color','size','x','y'].map(name=>key+'_'+name))];
const shadowFields=[['color','Shadow color','color'],['opacity','Shadow opacity (%)','number',0,100],['blur','Shadow blur (px)','number',0,50],['x','Horizontal offset (px)','number',-60,60],['y','Vertical offset (px)','number',-60,60]];
for(const key of designElements){
 const wrapper=form.elements[key+'_size'].closest('details');
 const inherit=document.createElement('label');
 const use=document.createElement('input');
 use.type='checkbox';
 use.name=key+'_shadow_custom';
 inherit.append(use,document.createTextNode(' Custom shadow'));
 const fields=document.createElement('fieldset');
 fields.hidden=true;
 for(const [name,label,type,min,max] of shadowFields){
  const field=document.createElement('input');
  field.type=type;
  field.name=key+'_shadow_'+name;
  if(type==='number'){field.min=min;field.max=max;}
  const row=document.createElement('label');
  row.append(document.createTextNode(label),field);
  fields.append(row);
 }
 use.addEventListener('change',()=>{fields.hidden=!use.checked;});
 wrapper.append(inherit,fields);
}
const cells=['Top left','Top center','Top right','Middle left','Middle center','Middle right','Bottom left','Bottom center','Bottom right'];for(const name of ['eyebrow_position','title_position','subtitle_position','button_position']){const select=form.elements[name];cells.forEach((label,i)=>{const option=document.createElement('option');option.value=Math.floor(i/3)+'-'+(i%3);option.textContent=label;select.append(option)})}function settings(){
 const values=new FormData(form), design={...editingDesign};
 for(const key of designKeys){
  const fallback=defaults[key]??0;
  design[key]=key.endsWith('_position')||key.endsWith('_color')
   ? String(values.get(key)||fallback)
   : Number(values.get(key)||fallback);
 }
 for(const key of designElements)for(const [name,,type] of shadowFields){
  const field=key+'_shadow_'+name;
  if(!values.has(key+'_shadow_custom'))delete design[field];
  else design[field]=type==='number'?Number(values.get(field)||0):String(values.get(field));
 }
 return design;
}
function saveState(state,message){const el=$('save-indicator');if(el){el.dataset.state=state;el.textContent=message}}function say(x){$('status').textContent=x}async function api(path,opts={}){const s=await auth.ensure();if(!s)throw Error('Administrator session expired. Please sign in again.');const r=await fetch(cfg.url+'/rest/v1/rose_home_banners'+path,{cache:'no-store',...opts,headers:{apikey:cfg.key,Authorization:'Bearer '+s.access_token,...(opts.headers||{})}});const data=await r.json().catch(()=>null);if(!r.ok)throw Error(data?.message||'Could not save banner ('+r.status+')');return data}const safeUrl=renderer.safeUrl;
const viewport=document.querySelector('.preview-viewport'),canvas=$('preview');
function fitPreview(){renderer.scale(canvas,viewport.clientWidth);}
if(typeof ResizeObserver!=='undefined')new ResizeObserver(fitPreview).observe(viewport);
else window.addEventListener('resize',fitPreview);

function readForm(){
 const values=new FormData(form);
 const data={};
 for(const key of ['title','eyebrow','subtitle','button_label','button_url','image_url'])data[key]=String(values.get(key)||'').trim();
 data.background_css='design:'+JSON.stringify({...settings(),banner_name:String(values.get('banner_name')||'').trim(),background:String(values.get('background_css')||'')});
 data.position=Number(values.get('position')||0);
 data.active=values.has('active');
 return data;
}

function preview(){
 const data=readForm(),design=decode(data.background_css);
 for(const output of document.querySelectorAll('[data-output]'))output.textContent=design[output.dataset.output]+'px';
 $('overlay-value').textContent=design.overlay_opacity+'%';
 $('shadow-value').textContent=design.shadow_opacity+'%';
 renderer.render(data,canvas);
 fitPreview();
}
function fill(o){editing=o?.id||null;editingDesign=decode(o?.background_css);saveState(o?'saved':'idle',o?'✓ Saved banner loaded':'New banner · not saved');form.reset();for(const key of ['title','eyebrow','subtitle','button_label','button_url','image_url','position','background_css'])form.elements[key].value=o?.[key]??(key==='position'?items.length:'');const design={...defaults,...editingDesign};form.elements.banner_name.value=design.banner_name||'';
for(const key of designKeys)form.elements[key].value=design[key]??0;
for(const key of designElements){
 const use=form.elements[key+'_shadow_custom'];
 use.checked=shadowFields.some(([name])=>design[key+'_shadow_'+name]!=null);
 use.closest('label').nextElementSibling.hidden=!use.checked;
 for(const [name] of shadowFields)form.elements[key+'_shadow_'+name].value=design[key+'_shadow_'+name]??design['shadow_'+name];
}
const backgrounds=form.elements.background_css;
for(const option of Array.from(backgrounds.options))if(option.dataset.legacy)option.remove();
if(design.background&&!Array.from(backgrounds.options).some(option=>option.value===design.background)){
 const option=new Option('Saved background',design.background);option.dataset.legacy='true';backgrounds.add(option);
}
backgrounds.value=design.background||'';form.elements.active.checked=o?.active??true;$('form-title').textContent=editing?'Edit banner':'Add banner';preview();form.scrollIntoView({behavior:'smooth',block:'start'})}async function load(){items=await api('?select=*&order=position.asc,created_at.asc');const root=$('banners');root.replaceChildren();for(const o of items){const row=document.createElement('div');row.className='banner-item';const title=document.createElement('strong');title.textContent=decode(o.background_css).banner_name||o.title||'(Untitled)';const details=document.createElement('p');details.className='muted';details.textContent='Position '+o.position+' · '+(o.active?'Visible':'Hidden');const actions=document.createElement('div');actions.className='actions';const edit=document.createElement('button');edit.textContent='Edit';edit.onclick=()=>fill(o);const toggle=document.createElement('button');toggle.className='secondary';toggle.textContent=o.active?'Hide':'Show';toggle.onclick=async()=>{try{await api('?id=eq.'+o.id,{method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=minimal'},body:JSON.stringify({active:!o.active})});await load();say('Banner visibility updated.')}catch(e){say(e.message)}};const del=document.createElement('button');del.className='secondary';del.textContent='Delete';del.onclick=async()=>{if(!confirm('Permanently delete this banner?'))return;try{await api('?id=eq.'+o.id,{method:'DELETE'});if(editing===o.id)fill(null);await load();say('Banner deleted.')}catch(e){say(e.message)}};actions.append(edit,toggle,del);row.append(title,details,actions);root.append(row)}}async function show(){const s=await auth.ensure();if(!s)return;$('auth').hidden=true;$('workspace').hidden=false;await load();fill(null)}$('login').onsubmit=async e=>{e.preventDefault();try{await auth.signIn($('email').value.trim(),$('password').value);$('password').value='';await show();say('Signed in.')}catch(err){say(err.message)}};$('upload-image').onclick=async()=>{const file=$('banner-file').files?.[0],button=$('upload-image'),message=$('upload-status');if(!file){message.textContent='Choose an image first.';return}const allowed=['image/jpeg','image/png','image/webp','image/gif'];if(!allowed.includes(file.type)){message.textContent='Please choose a JPG, PNG, WebP, or GIF.';return}if(file.size>10485760){message.textContent='Image must be 10 MB or smaller.';return}button.disabled=true;message.textContent='Uploading image…';try{const session=await auth.ensure();if(!session)throw Error('Please sign in again.');const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'})[file.type];const path='homepage/'+crypto.randomUUID()+'.'+ext;const response=await fetch(cfg.url+'/storage/v1/object/rose-banners/'+path,{method:'POST',headers:{apikey:cfg.key,Authorization:'Bearer '+session.access_token,'Content-Type':file.type,'x-upsert':'false'},body:file});if(!response.ok){const body=await response.json().catch(()=>null);throw Error(body?.message||body?.error||'Upload failed ('+response.status+')')}form.elements.image_url.value=cfg.url+'/storage/v1/object/public/rose-banners/'+path;preview();message.textContent='✓ Image uploaded. Save banner to publish it.';say('Image uploaded successfully. Click Save banner to apply it.')}catch(error){message.textContent=error.message}finally{button.disabled=false}};$('new').onclick=()=>fill(null);$('cancel').onclick=()=>fill(null);$('signout').onclick=()=>{auth.signOut();$('workspace').hidden=true;$('auth').hidden=false;say('Signed out.')};form.addEventListener('input',()=>{preview();saveState('dirty','● Unsaved changes')});form.addEventListener('change',()=>{preview();saveState('dirty','● Unsaved changes')});form.onsubmit=async event=>{
 event.preventDefault();
 const button=form.querySelector('button[type="submit"]');
 if(button.disabled)return;
 const data=readForm(),id=editing;
 if(data.image_url&&!safeUrl(data.image_url))return say('Please use a safe HTTPS or site-relative image URL.');
 if(data.button_url&&!safeUrl(data.button_url))return say('Please use a safe HTTPS or site-relative button link.');
 button.disabled=true;
 $('workspace').inert=true;
 try{
  saveState('saving','Saving banner…');
  const saved=await api(id?'?id=eq.'+encodeURIComponent(id):'',{
   method:id?'PATCH':'POST',headers:{'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(data)
  });
  if(saved?.length!==1||!saved[0].id)throw Error('The database did not confirm which banner was saved.');
  const checked=await api('?id=eq.'+encodeURIComponent(saved[0].id)+'&select=*');
  if(checked?.length!==1||Object.entries(data).some(([key,value])=>checked[0][key]!==value))
   throw Error('Saved fields did not match the database. Reload the saved banner to review it.');
  fill(checked[0]);
  saveState('saved','✓ Saved successfully');
  say('✓ Banner saved and confirmed in the database.');
  try{await load();}catch(error){say('Banner saved. The saved banner list could not reload. '+error.message);}
 }catch(error){saveState('error','Save could not be verified');say(error.message);}
 finally{button.disabled=false;$('workspace').inert=false;}
};
auth.ensure().then(s=>s?show():null).catch(e=>say(e.message))})();