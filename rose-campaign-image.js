// The picture of an approved, live campaign, for the homepage, shop cards and the product page.
// The database decides on every question (release, review, price, file). Any error, delay or unexpected answer
// means "no campaign", and the shopper then sees the retailer picture exactly as without this file.
(()=>{
'use strict';
const TIMEOUT=4000,PARALLEL=3,NEAR='300px',EARLY='900px',FRESH=60000;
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
 if(!asking.has(id)){const known={at:Date.now()};known.answer=ask(id).then(c=>known.value=c).finally(()=>asking.delete(id));asking.set(id,known.answer);answers.set(id,known)}
 return asking.get(id);
}
const fresh=id=>{const known=answers.get(id);return known&&Date.now()-known.at<FRESH?known:null};
const find=id=>fresh(id)?.answer||recheck(id);
// The loaded picture, or null. It is only put on the page once it is complete.
const load=(c,name)=>new Promise(done=>{const img=new Image();img.alt=types.get(c.image_type).alt+name;img.onload=()=>done(img);img.onerror=()=>done(null);img.src=src(c)});

// What the shopper is doing: nothing on the page may move or change its target while something is pressed, or within
// a moment of a press, key or scroll. For cards that change size a moving mouse counts too: it may be aiming.
let pressed=false,touched=-1e4,aimed=-1e4;
const QUIET=400,busy=()=>pressed||performance.now()-touched<=QUIET,aiming=()=>busy()||performance.now()-aimed<=QUIET;
const calm=(restless=busy)=>new Promise(done=>{const look=()=>restless()?setTimeout(look,100):done();look()});
for(const type of ['scroll','resize'])window.visualViewport?.addEventListener(type,()=>{touched=performance.now()});
for(const type of ['resize','pointerdown','pointerup','pointercancel','pointermove','scroll','keydown','keyup'])window.addEventListener(type,e=>{
 if(type==='pointermove'){aimed=performance.now();if(!e.buttons)pressed=false;return}
 if(type.startsWith('pointer'))pressed=type==='pointerdown';touched=performance.now();
},{capture:true,passive:true});
// The part of the page the shopper can see now, without Safari's toolbars and what zooming hides.
const screenBox=()=>{const v=window.visualViewport;return v?{top:v.offsetTop,left:v.offsetLeft,bottom:v.offsetTop+v.height,right:v.offsetLeft+v.width}:{top:0,left:0,bottom:innerHeight,right:innerWidth}};

// Cards: the retailer picture stays until the campaign picture is ready. Picture and tag then take exactly its
// place, and leave together. The link of the card is not touched. A card without a retailer picture stays exactly that
// until the campaign picture is ready, then gets the box every picture card has, and loses it when the campaign ends.
const cards=new Set(),waiting=[],drawn=new Map();let running=0;
const alive=c=>(c.shown||c.host).isConnected;
function next(){
 while(running<PARALLEL&&waiting.length){const job=waiting.shift();running++;job().catch(()=>{}).finally(()=>{running--;next()})}
}
const queue=job=>{waiting.push(job);next()};
function picture(campaign,img){
 const figure=document.createElement('figure');figure.className='campaign-image';figure.style.setProperty('--picture','url("'+img.src+'")');figure.append(img);
 const {tag,alt}=types.get(campaign.image_type);
 // The description of an AI picture already says so; reading the tag too would say it twice.
 if(tag){const label=document.createElement('figcaption');label.textContent=tag;if(alt.startsWith(tag))label.setAttribute('aria-hidden','true');figure.append(label)}
 return figure;
}
const boxed=(card,figure)=>{if(!figure||!card.box)return figure;const box=document.createElement('div');box.className=card.box;box.append(figure);return box};
async function apply(card,campaign){
 if(same(card.campaign,campaign))return;
 card.campaign=campaign;const img=campaign&&await load(campaign,card.name);
 if(card.campaign!==campaign)return;
 const figure=img?picture(campaign,img):null;
 if(card.photo){const shown=figure||card.photo;if(card.shown!==shown){card.shown.replaceWith(shown);card.shown=shown}return}
 if(img)drawn.set(card.id,{campaign,img});
 const shown=boxed(card,figure);
 if(card.shown&&shown){card.shown.replaceWith(shown);card.shown=shown}else if(card.shown||shown)await resize(card,shown,()=>card.campaign===campaign&&card.host.isConnected);
}
// This changes the height of the card. Below the screen nobody notices. Otherwise it waits until the shopper rests;
// then, if the top of the card is above the screen, the page is scrolled by the same amount, so that what is on the
// screen stays where it is. A card fully on the screen grows downwards.
async function resize(card,shown,wanted){
 const {host}=card,list=host.parentElement,below=()=>host.getBoundingClientRect().top>=screenBox().bottom;
 while(wanted()&&!below()&&aiming())await new Promise(r=>setTimeout(r,100));
 if(!wanted())return;
 const above=host.getBoundingClientRect().top<screenBox().top,end=list.getBoundingClientRect().bottom,page=document.documentElement;
 if(above)page.style.overflowAnchor='none';
 if(shown)host.prepend(shown);else card.shown.remove();
 card.shown=shown;
 if(above){scrollBy({top:list.getBoundingClientRect().bottom-end,behavior:'instant'});requestAnimationFrame(()=>requestAnimationFrame(()=>page.style.removeProperty('overflow-anchor')))}
}
// Only cards near the screen are asked about; a card that would grow a little earlier, to be ready in time.
// Cards removed by paging or searching are forgotten.
const watch=margin=>'IntersectionObserver' in window?new IntersectionObserver((entries,seen)=>{
 for(const c of cards)if(!alive(c))cards.delete(c);
 for(const e of entries)if(e.isIntersecting){
 seen.unobserve(e.target);const card=[...cards].find(c=>(c.photo||c.host)===e.target);
 if(card)queue(async()=>{if(alive(card)){const c=await find(card.id);apply(card,c)}});
}},{rootMargin:margin,scrollMargin:margin}):null;
const near=watch(NEAR),early=watch(EARLY);
// `photo` is the retailer picture. Without one, `host` is the card and `box` the class of the box pictures have there.
function card(photo,id,name,host,box){
 if(!near||!(photo||host))return;const entry={photo,shown:photo,id:String(id),name,campaign:null,host,box};
 if(photo){cards.add(entry);near.observe(photo);return}
 // A picture that was already shown, with a recent answer, is there from the start.
 const known=fresh(entry.id)?.value,last=drawn.get(entry.id);
 if(known&&last&&same(known,last.campaign)){entry.campaign=known;entry.shown=boxed(entry,picture(known,last.img.cloneNode()));host.prepend(entry.shown)}
 cards.add(entry);if(!entry.shown)early.observe(host);
}
// A page the shopper comes back to may show a campaign that has since ended or changed.
function back(){
 const ids=new Set();for(const c of cards)if(c.campaign&&alive(c))ids.add(c.id);
 for(const id of ids)queue(async()=>{const now=await recheck(id);for(const c of cards)if(c.id===id&&c.campaign)apply(c,now)});
}
window.addEventListener('pageshow',e=>{if(e.persisted)back()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')back()});
window.RoseCampaign={types,find,recheck,load,card,same,busy,calm,screenBox};
})();
