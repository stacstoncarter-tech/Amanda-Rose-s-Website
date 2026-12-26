(() => {
'use strict';
const root=document.getElementById('shopping-app');if(!root)return;
const map=window.ROSE_SITE_MAP,params=new URLSearchParams(location.search),route=location.pathname.split('/').pop().replace('.html','')||'shop';
const slug=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const url=(page,args={})=>page+'.html'+(Object.keys(args).length?'?'+new URLSearchParams(args):'');
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
const link=(text,href,cls)=>{const a=el('a',text,cls);a.href=href;return a};
const safe=value=>{try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}};
const collections={favorites:['Amanda’s Favorites','Amanda’s currently featured picks.'], 'shop-my-videos':['Shop My Videos','Products explicitly linked to Amanda’s published videos.'], 'shop-the-look':['Shop the Look','Outfit collections curated by Amanda.'],seasonal:['Seasonal Finds','Timely finds selected for the season.'],'gift-guides':['Gift Guides','Gifts curated for the people you love.']};
const dealTypes={codes:'Discount Codes',sales:'Current Sales',freebies:'Freebies',exclusive:'Exclusive Offers'};
let curation={products:{},content:{}},allOffers=[];const api=window.RoseShopApi;
// Without the shared campaign file every page is the ordinary one.
const campaigns=window.RoseCampaign||{card(){},find:async()=>null};
function crumbs(items){const n=el('nav',null,'map-breadcrumb');n.setAttribute('aria-label','Breadcrumb');n.append(link('Home','index.html'));for(const [title,href] of items){n.append(el('span','/'));n.append(href?link(title,href):el('span',title))}root.append(n)}
function hero(title,description){const h=el('div',null,'map-hero');h.append(el('span','The Rose Edit','map-eyebrow'),el('h1',title));if(description)h.append(el('p',description));root.append(h);document.title=title+' | Amanda Rose'}
function tile(title,href,desc,image){const a=link('',href,'map-tile');if(image){const img=el('img');img.src=image;img.alt=title;img.loading='lazy';a.append(img)}a.append(el('strong',title));if(desc)a.append(el('small',desc));a.append(el('span','Explore →','map-arrow'));return a}
function tiles(items){const grid=el('div',null,'map-grid');for(const i of items)grid.append(tile(...i));root.append(grid);return grid}
function nav(){const n=el('nav',null,'map-pills');n.setAttribute('aria-label','Shopping navigation');for(const [label,page] of [['Shop & Save','shop'],['Departments','departments'],['Brands','brands'],['Deals & Codes','deals'],['Amanda’s Picks','collections']]){const a=link(label,url(page));if(route===page)a.setAttribute('aria-current','page');n.append(a)}root.append(n)}
function note(text){const n=el('p',text,'map-message');n.setAttribute('role','status');root.append(n);return n}
const meta=o=>({...curation.products?.[o.id],...o.effective_catalog,...Object.fromEntries(Object.entries(o).filter(([k,v])=>['department','subcategory','shopping_category','collections','related_content_ids','deal_type'].includes(k)&&v!=null))});
function department(o){const m=meta(o);return m.department||({beauty:'beauty',fashion:'fashion',mom:'mom',home:'home',lifestyle:'home',wellness:'home'}[o.category])||''}
function brand(o){try{return String(meta(o).brand||o.brand||new URL(o.url).hostname.replace(/^www\./,'')).trim()}catch{return 'Other'}}
function brandId(o){return slug(brand(o))}
function matchesCategory(o,cat,sub){const m=meta(o);return m.shopping_category===cat&&(!sub||slug(m.subcategory)===sub)}
function inCollection(o,id){return id==='favorites'?((meta(o).collections||[]).includes('favorites')||o.featured==='yes'||o.featured===true):(meta(o).collections||[]).includes(id)||id==='shop-my-videos'&&(meta(o).related_content_ids||[]).length>0}
function inDeal(o,type){const m=meta(o);return type==='codes'?!!o.code:m.deal_type===type}
function productCard(o){const a=tile(o.name,url('product',{id:o.id}),brand(o),safe(o.image));campaigns.card(a.querySelector('img'),o.id,o.name);if(o.code)a.insertBefore(el('small','Code: '+o.code),a.lastChild);return a}
function listing(query){
 const tools=el('div',null,'map-toolbar'),searchLabel=el('label','Search these finds'),search=el('input');search.type='search';search.placeholder='Product or brand';searchLabel.append(search);
 const brandLabel=el('label','Brand (type or choose)'),brandInput=el('input'),suggestions=el('datalist');brandInput.placeholder='All brands';suggestions.id='brands-'+Math.random().toString(36).slice(2);brandInput.setAttribute('list',suggestions.id);brandLabel.append(brandInput,suggestions);
 const sortLabel=el('label','Sort by'),sort=el('select');[['Newest first','newest'],['Brand A–Z','brand'],['Product A–Z','name']].forEach(([t,v])=>sort.append(new Option(t,v)));sortLabel.append(sort);tools.append(searchLabel,brandLabel,sortLabel);root.append(tools);
 const count=el('p','','map-count');count.setAttribute('role','status');const grid=el('div',null,'map-grid'),pager=el('nav',null,'map-pills');pager.setAttribute('aria-label','Product pages');
 const prev=el('button','Previous','map-button'),next=el('button','Next','map-button'),pageLabel=el('span');prev.type=next.type='button';pager.append(prev,pageLabel,next);root.append(count,grid,pager);
 let offset=0,requestId=0,controller,timer,brandTimer;
 async function render(){const id=++requestId;controller?.abort();controller=new AbortController();count.textContent='Loading finds…';prev.disabled=next.disabled=true;grid.setAttribute('aria-busy','true');try{
  const {rows,total}=await api.page({...query,search:search.value,brand:brandInput.value?api.slug(brandInput.value):query.brand,sort:sort.value,offset,limit:24},{signal:controller.signal});if(id!==requestId)return;
  grid.replaceChildren(...rows.map(productCard));const found=total??rows.length;
  count.textContent=found?(offset+1)+'–'+(offset+rows.length)+' of '+found+' finds':'No matching finds.';
  if(!rows.length){grid.append(el('p',search.value||brandInput.value?'No matching finds. Try another search or brand.':'Amanda hasn’t added finds to this section yet. Browse all finds or check back soon.','map-empty'));if(offset){offset=0;return render()}}
  pageLabel.textContent='Page '+(Math.floor(offset/24)+1)+(total!==null?' of '+Math.max(1,Math.ceil(total/24)):'');prev.disabled=offset===0;next.disabled=total!==null?offset+rows.length>=total:rows.length<24;
 }catch(e){if(e.name==='AbortError'||id!==requestId)return;grid.replaceChildren(el('p','Finds could not load. Please try again.','map-empty'));const retry=el('button','Try again','map-button');retry.onclick=render;grid.append(retry);count.textContent='Shopping is temporarily unavailable.';}finally{if(id===requestId)grid.removeAttribute('aria-busy')}}
 function reset(){offset=0;render()}search.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(reset,250)});brandInput.addEventListener('change',reset);sort.addEventListener('change',reset);prev.onclick=()=>{offset=Math.max(0,offset-24);render()};next.onclick=()=>{offset+=24;render()};
 let brandRequest=0;async function suggest(){const id=++brandRequest;try{const {rows}=await api.brands({search:brandInput.value,limit:30});if(id!==brandRequest)return;suggestions.replaceChildren(...rows.map(b=>new Option(b.brand_name,b.brand_name)))}catch{}}
 brandInput.addEventListener('focus',suggest);brandInput.addEventListener('input',()=>{clearTimeout(brandTimer);brandTimer=setTimeout(suggest,250)});render();
}
function brandDirectory(){
 const label=el('label','Find a brand'),search=el('input');search.type='search';search.placeholder='Brand name';label.append(search);root.append(label);const grid=el('div',null,'map-grid'),status=el('p','','map-count'),pager=el('nav',null,'map-pills');status.setAttribute('role','status');pager.setAttribute('aria-label','Brand pages');const prev=el('button','Previous','map-button'),next=el('button','Next','map-button');prev.type=next.type='button';pager.append(prev,next);root.append(status,grid,pager);let offset=0,sequence=0,timer;
 async function load(){const id=++sequence;status.textContent='Loading brands…';prev.disabled=next.disabled=true;try{const {rows,total}=await api.brands({search:search.value,offset,limit:50});if(id!==sequence)return;grid.replaceChildren(...rows.map(b=>{const a=tile(b.brand_name,url('brand',{brand:b.brand_slug}),b.find_count+' finds');if(safe(b.brand_logo)){const img=el('img');img.src=safe(b.brand_logo);img.alt=b.brand_name+' logo';img.className='map-brand-logo';img.loading='lazy';a.prepend(img)}return a}));status.textContent=total?offset+1+'–'+(offset+rows.length)+' of '+total+' brands':'No matching brands.';prev.disabled=offset===0;next.disabled=offset+rows.length>=total;}catch{status.textContent='Brands could not load. Try again.';const retry=el('button','Try again','map-button');retry.onclick=load;grid.replaceChildren(retry)}}
 search.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{offset=0;load()},250)};prev.onclick=()=>{offset=Math.max(0,offset-50);load()};next.onclick=()=>{offset+=50;load()};load();
}
function relatedContent(o){const ids=meta(o).related_content_ids||[];if(!ids.length)return;const section=el('section',null,'map-related');section.append(el('h2','See it with Amanda'));for(const id of ids)section.append(link('View related story or video →','content.html?item='+encodeURIComponent(id),'map-button'));root.append(section)}
// An approved campaign for this product, or null; see rose-campaign-image.js. Null means exactly the ordinary page.
let campaign=null;
// Artwork and link were approved together, so if the artwork cannot be shown the page drops both.
// Until the artwork has loaded the retailer photo stands in its place, and the room for the label is kept free.
function campaignArtwork(o,photo){
 const shown=campaign,box=el('div',null,'map-campaign is-loading'),figure=el('figure'),stand=photo?photo.cloneNode():el('img');
 figure.append(stand,el('figcaption',campaigns.types.get(shown.image_type).label));box.append(figure);if(photo)box.append(photo);
 campaigns.load(shown,o.name).then(img=>{if(campaign!==shown||!box.isConnected)return;if(img){stand.replaceWith(img);box.classList.remove('is-loading')}else calm().then(()=>{if(campaign===shown&&box.isConnected){campaign=null;render()}})});
 return box;
}
// A page restored from the background may show a campaign that has since ended.
async function recheckCampaign(){const shown=campaign;if(!shown)return;const now=await campaigns.recheck(params.get('id'));if(campaign===shown&&!campaigns.same(now,shown)){campaign=now;render()}}
// The button never moves or changes its target while something is pressed, or within a moment of a press or scroll.
let pressed=false,touched=-1e4;
const busy=()=>pressed||performance.now()-touched<=400;
const calm=()=>new Promise(done=>{const look=()=>busy()?setTimeout(look,100):done();look()});
// The part of the page the shopper can see now, without Safari's toolbars and what zooming hides.
const screenBox=()=>{const v=window.visualViewport;return v?{top:v.offsetTop,left:v.offsetLeft,bottom:v.offsetTop+v.height,right:v.offsetLeft+v.width}:{top:0,left:0,bottom:innerHeight,right:innerWidth}};
// Resolves at the next scroll, resize or zoom, or when the size of this block changes, for example because it was removed.
const moved=block=>new Promise(done=>{
 const stop=new AbortController(),on=(target,type)=>target?.addEventListener(type,end,{capture:true,passive:true,signal:stop.signal});let first=true;
 const size=new ResizeObserver(()=>{if(first)first=false;else end()});function end(){stop.abort();size.disconnect();done()}
 for(const type of ['scroll','resize']){on(window,type);on(window.visualViewport,type)}size.observe(block);
});
const affiliateNote=()=>{const note=el('p','Affiliate link: Amanda may earn a commission if you buy through this button, at no additional cost to you. It opens through ShopMy.','map-disclosure');note.id='shop-disclosure';return note};
// An answer that came after the ordinary page was shown. Everything changes in one step, in the space the page
// already uses: picture and label share the place of the retailer photo, and the disclosure goes above the button
// only while the button is still below the screen, otherwise directly under it. If it would not be fully in view there,
// the page stays the ordinary one until the shopper scrolls or the size changes and it fits.
async function lateCampaign(o){
 const c=await campaigns.find(o.id);if(!c||campaign)return;
 const loading=campaigns.load(c,o.name),img=await Promise.race([loading,new Promise(r=>setTimeout(r,4000))]);if(img===null)return;
 const button=root.querySelector('.map-button.primary'),article=button.closest('.map-product'),note=affiliateNote();
 for(;;){
  await calm();if(campaign||!button.isConnected)return;
  if(!campaigns.same(await campaigns.find(o.id),c))return lateCampaign(o);
  // The question may have taken a while.
  if(busy())continue;if(campaign||!button.isConnected)return;
  // Trying the place and taking it back happen in one step, so nothing of it is painted.
  const seen=screenBox(),place=button.getBoundingClientRect();
  if(place.top>=seen.bottom){button.before(note);break}
  if(place.bottom>=seen.top){button.after(note);const n=note.getBoundingClientRect();if(n.top>=seen.top&&n.bottom<=seen.bottom&&n.left>=seen.left-1&&n.right<=seen.right+1)break;note.remove()}
  await moved(article);
 }
 campaign=c;button.setAttribute('aria-describedby',note.id);button.href=c.shop_url;button.rel='sponsored noopener noreferrer';
 const show=img=>{
  const photo=article.querySelector(':scope>img'),room=photo?.complete&&photo.naturalWidth?photo.getBoundingClientRect().height:0,box=el('div',null,'map-campaign'),figure=el('figure');
  figure.append(img,el('figcaption',campaigns.types.get(c.image_type).label));box.append(figure);
  if(room>=220){box.classList.add('in-place');box.style.height=room+'px';photo.replaceWith(box)}else article.append(box);
 };
 if(img)return show(img);
 // The picture hangs: link and disclosure stay with the retailer photo, picture and label follow or all goes.
 const later=await loading;if(later){if(campaign===c&&button.isConnected)show(later);return}
 await calm();if(campaign===c&&button.isConnected){campaign=null;render()}
}
function product(){const o=allOffers.find(o=>String(o.id)===params.get('id'));if(!o){crumbs([['Shop & Save','shop.html'],['Product unavailable']]);hero('This find is unavailable','It may have expired or is no longer published.');tiles([['Browse current finds','shop.html','Explore Amanda’s latest picks.']]);return}const d=department(o);crumbs([['Shop & Save','shop.html'],...(map[d]?[[map[d].name,url('department',{department:d})]]:[]),[o.name]]);const wrap=el('article',null,'map-product');let photo=null;if(safe(o.image)){photo=el('img');photo.src=safe(o.image);photo.alt=o.name}if(campaign)wrap.append(campaignArtwork(o,photo));else if(photo)wrap.append(photo);const info=el('div');info.append(link(brand(o),url('brand',{brand:brandId(o)})),el('h1',o.name));document.title=o.name+' | Amanda Rose';if(o.description)info.append(el('p',o.description));const pricing=meta(o);if(pricing.imported_price&&/^[A-Z]{3}$/.test(pricing.imported_currency||'')&&pricing.import_price_checked_at){const date=new Date(pricing.import_price_checked_at);if(Number.isFinite(date.getTime()))info.append(el('p','Recorded retailer price: '+pricing.imported_currency+' '+pricing.imported_price+' · '+date.toLocaleDateString()+'. Check retailer for current price.','map-count'));}if(o.code){info.append(el('p','Code: '+o.code));const b=el('button','Copy code','map-button');b.type='button';b.onclick=async()=>{try{await navigator.clipboard.writeText(o.code);b.textContent='Copied!';window.roseTrack?.('code_copy',{item_id:o.id,item_name:o.name,source:'product'})}catch{b.textContent='Select the code above to copy'}};info.append(b)}if(o.expires)info.append(el('p','Offer expires: '+o.expires));const a=link('Shop at '+brand(o)+' →',campaign?campaign.shop_url:safe(o.url),'map-button primary');a.target='_blank';a.rel=campaign?'sponsored noopener noreferrer':'noopener noreferrer sponsored';if(campaign){const note=affiliateNote();a.setAttribute('aria-describedby',note.id);info.append(note)}a.onclick=()=>window.roseTrack?.('product_click',{item_id:o.id,item_name:o.name,source:'product'});info.append(a,el('p','Retailer sets current pricing, stock, eligibility, and offer terms.','map-count'));wrap.append(info);root.append(wrap);relatedContent(o);root.append(el('h2','More from '+brand(o)));listing({products:true,brand:brandId(o),excludeId:o.id});}
function render(){root.replaceChildren();if(route==='product'){product();return}if(route==='category'||route==='department'){const d=map[params.get('department')],c=d?.categories[params.get('category')];crumbs([['Shop & Save','shop.html'],['Departments','departments.html'],...(d?[[d.name,route==='category'?url('department',{department:params.get('department')}):null]]:[]),...(c?[[c.name,params.get('subcategory')?url('category',{department:params.get('department'),category:params.get('category')}):null]]:[]),...(params.get('subcategory')?[[c?.subcategories.find(s=>slug(s)===params.get('subcategory'))||'Subcategory']]:[])]);}else crumbs(route==='shop'?[['Shop & Save']]:[['Shop & Save','shop.html'],[route==='department'?map[params.get('department')]?.name||'Department':route==='category'?'Category':route==='collection'?collections[params.get('collection')]?.[0]||'Collection':route==='brand'?params.get('brand')||'Brand':route[0].toUpperCase()+route.slice(1)]]);nav();
if(route==='shop'){hero('Shop & Save','Amanda’s favorite finds, brands, and offers. Start with a department or discover something through her stories.');tiles([['Shop by Department','departments.html','Beauty, fashion, home, and family.'],['Shop by Brand','brands.html','Explore the brands Amanda shares.'],['Deals & Discount Codes','deals.html','Current codes and curated offers.'],['Amanda’s Picks','collections.html','Favorites, seasonal edits, and gift guides.']]);root.append(el('h2','Browse All Finds'));listing({products:true});tiles([['Shop My Videos','collection.html?collection=shop-my-videos','Find products linked to Amanda’s content.'],['Beauty Life','beauty.html','Explore routines and tutorials.'],['Unbox','unbox.html','Discover new arrivals with Amanda.']]);}
else if(route==='departments'){hero('Shop by Department','Find your next favorite.');tiles(Object.entries(map).map(([id,d])=>[d.name,url('department',{department:id}),Object.values(d.categories).map(c=>c.name).join(' · ')]));}
else if(route==='department'||route==='category'){const id=params.get('department'),d=map[id],cat=params.get('category'),c=d?.categories[cat];if(!d||route==='category'&&!c){hero('Section not found','Choose one of Amanda’s shopping departments.');tiles([['Shop departments','departments.html']]);return}const sub=params.get('subcategory');hero(sub?c.subcategories.find(s=>slug(s)===sub)||c.name:c?.name||d.name,'Explore '+d.name.toLowerCase()+' finds curated by Amanda.');if(!c)tiles(Object.entries(d.categories).map(([key,c])=>[c.name,url('category',{department:id,category:key}),c.subcategories.join(' · ')]));else{const pills=el('nav',null,'map-pills');pills.setAttribute('aria-label','Subcategories');pills.append(link('All '+c.name,url('category',{department:id,category:cat})));c.subcategories.forEach(s=>{const a=link(s,url('category',{department:id,category:cat,subcategory:slug(s)}));if(slug(s)===sub)a.setAttribute('aria-current','page');pills.append(a)});root.append(pills)}listing({products:true,department:id,...(c?{category:cat,subcategory:sub}: {})});}
else if(route==='brands'){hero('Shop by Brand','Your favorite brands, all in one place.');brandDirectory();}
else if(route==='brand'){const rows=allOffers.filter(o=>brandId(o)===params.get('brand'));hero(rows[0]?brand(rows[0]):'Brand not found','Browse current finds and available codes.');listing({brand:params.get('brand')});}
else if(route==='deals'){const type=params.get('type');hero(dealTypes[type]||'Deals & Discount Codes','Explore Amanda’s codes and published offers. Availability and restrictions are set by each retailer.');tiles(Object.entries(dealTypes).map(([id,name])=>[name,id==='codes'?'discount-codes.html':url('deals',{type:id}),id==='codes'?'Copy Amanda’s current promotion codes.':'Browse published '+name.toLowerCase()+'.']));if(type==='codes')tiles([['Copy Discount Codes','discount-codes.html','Open Amanda’s current codes.']]);else listing(type?{deal:type}:{deals:true});}
else if(route==='collections'){hero('Amanda’s Picks','Discover favorites and curated collections.');tiles(Object.entries(collections).map(([id,[name,desc]])=>[name,url('collection',{collection:id}),desc]));}
else if(route==='collection'){const id=params.get('collection'),c=collections[id];hero(c?.[0]||'Collection not found',c?.[1]||'Explore Amanda’s curated collections.');listing({products:true,collection:id});}
}
(async()=>{if(route==='product'){if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.get('id')||'')){const id=params.get('id'),asked=campaigns.find(id),{rows}=await api.page({id,limit:1}),
 found=await Promise.race([asked,new Promise(r=>setTimeout(r,1500,null))]);/* a slow answer must not hold the page back; lateCampaign() adds it */allOffers=rows;campaign=rows.length?found:null;for(const type of ['scroll','resize'])window.visualViewport?.addEventListener(type,()=>{touched=performance.now()});for(const type of ['resize','pointerdown','pointerup','pointercancel','pointermove','scroll','keydown','keyup'])window.addEventListener(type,e=>{if(type==='pointermove'){if(!e.buttons)pressed=false;return}if(type.startsWith('pointer'))pressed=type==='pointerdown';touched=performance.now()},{capture:true,passive:true});window.addEventListener('pageshow',e=>{if(e.persisted)recheckCampaign()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recheckCampaign()});}}else if(route==='brand'){const {rows}=await api.page({brand:params.get('brand'),limit:1});allOffers=rows;}render();if(route==='product'&&allOffers.length&&!campaign)lateCampaign(allOffers[0]);})().catch(()=>{root.replaceChildren();crumbs([['Shop & Save','shop.html']]);hero('Shopping is temporarily unavailable','Please refresh to try again. Your favorite finds will be back shortly.');const retry=el('button','Try again','map-button');retry.onclick=()=>location.reload();root.append(retry,link('View discount codes','discount-codes.html','map-button'))});
})();
