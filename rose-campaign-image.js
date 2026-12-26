// The picture of an approved, live campaign, for the homepage, shop cards and the product page.
// The database decides on every question (release, review, price, file). Any error, delay or unexpected answer
// means "no campaign", and the shopper then sees the retailer picture exactly as without this file.
(()=>{
'use strict';
const TIMEOUT=4000,PARALLEL=3,NEAR='300px',FRESH=60000;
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
 if(!asking.has(id)){const answer=ask(id).finally(()=>asking.delete(id));asking.set(id,answer);answers.set(id,{answer,at:Date.now()})}
 return asking.get(id);
}
const find=id=>{const known=answers.get(id);return known&&Date.now()-known.at<FRESH?known.answer:recheck(id)};
// The loaded picture, or null. It is only put on the page once it is complete.
const load=(c,name)=>new Promise(done=>{const img=new Image();img.alt=types.get(c.image_type).alt+name;img.onload=()=>done(img);img.onerror=()=>done(null);img.src=src(c)});

// Cards: the retailer picture stays until the campaign picture is ready. Picture and tag then take exactly its
// place, and leave together. The link of the card is not touched.
const cards=new Set(),waiting=[];let busy=0;
function next(){
 while(busy<PARALLEL&&waiting.length){const job=waiting.shift();busy++;job().catch(()=>{}).finally(()=>{busy--;next()})}
}
const queue=job=>{waiting.push(job);next()};
async function apply(card,campaign){
 if(same(card.campaign,campaign))return;
 card.campaign=campaign;const img=campaign&&await load(campaign,card.name);
 if(card.campaign!==campaign)return;
 let shown=card.photo;
 if(img){shown=document.createElement('figure');shown.className='campaign-image';shown.style.setProperty('--picture','url("'+img.src+'")');shown.append(img);
  const {tag,alt}=types.get(campaign.image_type);
  // The description of an AI picture already says so; reading the tag too would say it twice.
  if(tag){const label=document.createElement('figcaption');label.textContent=tag;if(alt.startsWith(tag))label.setAttribute('aria-hidden','true');shown.append(label)}
 }
 if(card.shown!==shown){card.shown.replaceWith(shown);card.shown=shown}
}
// Only cards near the screen are asked about. Cards removed by paging or searching are forgotten.
const seen='IntersectionObserver' in window?new IntersectionObserver(entries=>{
 for(const c of cards)if(!c.shown.isConnected)cards.delete(c);
 for(const e of entries)if(e.isIntersecting){
 seen.unobserve(e.target);const card=[...cards].find(c=>c.photo===e.target);
 if(card)queue(async()=>{if(card.shown.isConnected){const c=await find(card.id);apply(card,c)}});
}},{rootMargin:NEAR,scrollMargin:NEAR}):null;
function card(photo,id,name){if(seen&&photo){cards.add({photo,shown:photo,id:String(id),name,campaign:null});seen.observe(photo)}}
// A page the shopper comes back to may show a campaign that has since ended or changed.
function back(){
 const ids=new Set();for(const c of cards)if(c.campaign&&c.shown.isConnected)ids.add(c.id);
 for(const id of ids)queue(async()=>{const now=await recheck(id);for(const c of cards)if(c.id===id&&c.campaign)apply(c,now)});
}
window.addEventListener('pageshow',e=>{if(e.persisted)back()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')back()});
window.RoseCampaign={types,find,recheck,load,card,same};
})();
