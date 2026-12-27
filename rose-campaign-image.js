// The picture of an approved, live campaign, for the homepage, shop cards and the product page.
// The database decides on every question (release, review, price, file). Any error, delay or unexpected answer
// means "no campaign", and the shopper then sees the retailer picture exactly as without this file.
(()=>{
'use strict';
const TIMEOUT=4000,PARALLEL=3,NEAR=300,WAIT=1000,FRESH=60000;
// `label` is the full wording on the product page, `tag` the short one on cards; a real photo needs no tag there.
// How the image was made, as recorded and reviewed by administrators. An answer with any other type, or none,
// shows no campaign: a wrong label is worse than the ordinary picture.
const types=new Map([
 ['photo',{alt:'Campaign photo for ',label:'Campaign photo.'}],
 ['layout',{alt:'Campaign image for ',label:'Campaign image made from a photo.',tag:'Edited image'}],
 ['ai',{alt:'AI-generated illustration for ',label:'AI-generated image, for illustration only. It is not a real photo of Amanda and does not mean she has used this product.',tag:'AI-generated'}]]);
const src=c=>window.ROSE_SUPABASE.url+'/storage/v1/object/public/rose-campaign-public/'+c.artwork;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function ask(id){
 const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),TIMEOUT);
 try{
  const {rows:c}=await window.RoseShopApi.read('rpc/rose_public_campaign',{method:'POST',body:{p_product:id},signal:stop.signal}),to=new URL(c.shop_url);
  return /^[0-9a-f]{64}\.(png|jpeg|webp)$/.test(c.artwork)&&/^https:\/\/([a-z0-9-]+\.)?shopmy\.us\/\S+$/i.test(c.shop_url)&&to.protocol==='https:'&&/^([a-z0-9-]+\.)?shopmy\.us$/.test(to.host)&&!to.username&&types.has(c.image_type)?{artwork:c.artwork,shop_url:c.shop_url,image_type:c.image_type}:null;
 }catch{return null}finally{clearTimeout(timer)}
}
// An answer counts for a minute, so a card that comes back later is asked about again. recheck() always asks,
// but there is never more than one question per product at the same moment.
const answers=new Map(),asking=new Map();
function recheck(id){
 if(!asking.has(id)){const known={at:Date.now()};known.answer=ask(id).then(c=>{known.done=true;return known.value=c}).finally(()=>asking.delete(id));asking.set(id,known.answer);answers.set(id,known)}
 return asking.get(id);
}
const fresh=id=>{const known=answers.get(id);return known&&Date.now()-known.at<FRESH?known:null};
const find=id=>fresh(id)?.answer||recheck(id);
// The loaded picture, or null. It is only put on the page once it is complete.
const load=(c,name)=>new Promise(done=>{const img=new Image();img.alt=types.get(c.image_type).alt+name;img.onload=()=>done(img);img.onerror=()=>done(null);img.src=src(c)});

// What the shopper is doing: nothing on the page may move or change its target while something is pressed, or within
// a moment of a press, key or scroll.
let pressed=false,touched=-1e4;
const QUIET=400,busy=()=>pressed||performance.now()-touched<=QUIET;
const calm=()=>new Promise(done=>{const look=()=>busy()?setTimeout(look,100):done();look()});
for(const type of ['scroll','resize'])window.visualViewport?.addEventListener(type,()=>{touched=performance.now()});
for(const type of ['resize','pointerdown','pointerup','pointercancel','pointermove','scroll','keydown','keyup'])window.addEventListener(type,e=>{
 if(type==='pointermove'){if(!e.buttons)pressed=false;return}
 if(type.startsWith('pointer'))pressed=type==='pointerdown';touched=performance.now();
},{capture:true,passive:true});
// The part of the page the shopper can see now, without Safari's toolbars and what zooming hides.
const screenBox=()=>{const v=window.visualViewport;return v?{top:v.offsetTop,left:v.offsetLeft,bottom:v.offsetTop+v.height,right:v.offsetLeft+v.width}:{top:0,left:0,bottom:innerHeight,right:innerWidth}};

// Cards: the retailer picture stays until the campaign picture is ready. Picture and tag then take exactly its
// place, and leave together. The link of the card is not touched. A card without a retailer picture
// is ordinary, or has from the start the box of a picture card, empty until the campaign picture has loaded.
// On the screen a card never changes its size.
const cards=new Set(),waiting=[];let running=0;
const alive=c=>(c.photo?c.shown:c.host).isConnected;
function next(){
 while(running<PARALLEL&&waiting.length){const job=waiting.shift();running++;job().catch(()=>{}).finally(()=>{running--;next()})}
}
const queue=job=>{waiting.push(job);next()};
// The browser restores the place after "back" while the page loads. A list that waited comes too late for that, so the
// place is restored here, unless the shopper has already done something.
let listed=false,acted=false;const PLACE='rose-place:'+location.pathname+location.search;
for(const type of ['pointerdown','keydown','wheel','touchstart'])window.addEventListener(type,()=>{acted=true},{capture:true,passive:true});
window.addEventListener('pagehide',()=>{try{sessionStorage.setItem(PLACE,scrollY)}catch{}});
function comeBack(){
 if(acted||performance.getEntriesByType('navigation')[0]?.type!=='back_forward')return;
 try{const y=sessionStorage.getItem(PLACE);if(y!==null)scrollTo({top:+y,behavior:'instant'})}catch{}
}
// Before a list is shown for the first time: products without a usable retailer picture are asked about, so that the
// size of their cards is known. Returns nothing when there are none, else a promise of at most a second.
function ready(offers){
 const usable=o=>{try{return /^https?:$/.test(new URL(o.image).protocol)}catch{return false}},ids=offers.filter(o=>!usable(o)&&!fresh(String(o.id))?.done).map(o=>String(o.id));
 const first=!listed;listed=true;if(!near||!ids.length)return;
 const wait=Promise.race([Promise.all(ids.map(id=>new Promise(r=>queue(()=>find(id).then(r))))),new Promise(r=>setTimeout(r,WAIT))]);
 if(first)wait.then(()=>requestAnimationFrame(comeBack));return wait;
}
const frame=()=>{const figure=document.createElement('figure');figure.className='campaign-image';return figure};
function fill(figure,campaign,img){
 figure.style.setProperty('--picture','url("'+img.src+'")');figure.append(img);
 const {tag,alt}=types.get(campaign.image_type);
 // The description of an AI picture already says so; reading the tag too would say it twice.
 if(tag){const label=document.createElement('figcaption');label.textContent=tag;if(alt.startsWith(tag))label.setAttribute('aria-hidden','true');figure.append(label)}
 return figure;
}
function fadeIn(figure){
 if(!figure.animate||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
 for(const n of figure.children)n.animate({opacity:[0,1]},300);figure.animate({opacity:[0,.55]},{duration:300,pseudoElement:'::before'});
}
async function apply(card,campaign){
 if(same(card.campaign,campaign))return;
 card.campaign=campaign;const img=campaign&&await load(campaign,card.name);
 if(card.campaign!==campaign)return;
 if(card.photo){const shown=img?fill(frame(),campaign,img):card.photo;if(card.shown!==shown){card.shown.replaceWith(shown);card.shown=shown}return}
 // Picture and tag appear and leave together; an empty box says nothing, also to screen readers.
 const {figure}=card;figure.replaceChildren();figure.removeAttribute('style');if(img)figure.removeAttribute('aria-hidden');else figure.setAttribute('aria-hidden','true');
 if(img){fill(figure,campaign,img);fadeIn(figure)}
 card.boxed=!!img;settle(card);
}
// Gives a card without a retailer picture its box, or takes it away, while it is well below the screen, where nobody
// sees it and nothing on the screen moves. Otherwise it stays as it is until it is there, or until the next visit.
function settle(card){
 const {host,box}=card,has=box.isConnected;if(card.boxed===has||!host.isConnected)return;
 if(host.getBoundingClientRect().top<screenBox().bottom+NEAR)return away.observe(host);
 away.unobserve(host);if(has)box.remove();else{host.prepend(box);near.observe(host)}
}
const watch=seen=>'IntersectionObserver' in window?new IntersectionObserver(seen,{rootMargin:NEAR+'px',scrollMargin:NEAR+'px'}):null;
const cardOf=target=>[...cards].find(c=>(c.photo||c.host)===target);
const away=watch(entries=>{for(const e of entries){const card=cardOf(e.target);if(card&&!e.isIntersecting)settle(card)}});
// Only cards near the screen load a picture. Cards removed by paging or searching are forgotten.
const near=watch(entries=>{
 for(const c of cards)if(!alive(c))cards.delete(c);
 for(const e of entries)if(e.isIntersecting){
 near.unobserve(e.target);const card=cardOf(e.target);
 if(card)queue(async()=>{if(alive(card)){const c=await find(card.id);apply(card,c)}});
}});
// `photo` is the retailer picture. Without one, `host` is the card and `wrapper` the class around pictures there.
function card(photo,id,name,host,wrapper){
 if(!near||!(photo||host))return;const entry={photo,shown:photo,id:String(id),name,campaign:undefined,host};cards.add(entry);
 if(photo)return near.observe(photo);
 entry.box=entry.figure=frame();entry.figure.setAttribute('aria-hidden','true');if(wrapper){entry.box=document.createElement('div');entry.box.className=wrapper;entry.box.append(entry.figure)}
 const known=fresh(entry.id);
 if(known?.done){entry.boxed=!!known.value;if(entry.boxed){host.prepend(entry.box);near.observe(host)}}
 else{entry.boxed=false;queue(async()=>{entry.boxed=!!await find(entry.id);settle(entry)})}
}
// A page the shopper comes back to may show a campaign that has since ended or changed.
function back(){
 const ids=new Set();for(const c of cards)if(c.campaign&&alive(c))ids.add(c.id);
 for(const id of ids)queue(async()=>{const now=await recheck(id);for(const c of cards)if(c.id===id&&c.campaign)apply(c,now)});
}
window.addEventListener('pageshow',e=>{if(e.persisted)back()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')back()});
window.RoseCampaign={types,find,recheck,load,ready,card,same,busy,calm,screenBox};
})();
