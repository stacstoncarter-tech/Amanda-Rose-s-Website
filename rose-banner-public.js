(()=>{'use strict';const root=document.querySelector('.rose-banner');if(!root)return;const track=root.querySelector('.rose-banner-track'),dots=root.querySelector('.rose-banner-dots'),pause=document.getElementById('rose-banner-pause');let slides=[],buttons=[],index=0,timer=null,paused=window.matchMedia('(prefers-reduced-motion: reduce)').matches;const renderer=window.RoseBannerRenderer;function stop(){if(timer)clearInterval(timer);timer=null}function show(n){if(!slides.length)return;index=(n+slides.length)%slides.length;slides.forEach((el,i)=>{const active=i===index;el.classList.toggle('is-active',active);el.setAttribute('aria-hidden',String(!active));el.inert=!active});buttons.forEach((el,i)=>{el.classList.toggle('is-active',i===index);if(i===index)el.setAttribute('aria-current','true');else el.removeAttribute('aria-current')})}function start(){stop();if(!paused&&!document.hidden&&slides.length>1)timer=setInterval(()=>show(index+1),6500)}function manual(n){show(n);start()}function setup(){slides=[...track.querySelectorAll('.rose-slide')];dots.replaceChildren();buttons=slides.map((_,i)=>{const b=document.createElement('button');b.type='button';b.setAttribute('aria-label','Show banner '+(i+1));b.addEventListener('click',()=>manual(i));dots.append(b);return b});show(0);start()}
function fitBanners(){
 const width=track.clientWidth;
 track.querySelectorAll('.rose-render-canvas').forEach(canvas=>renderer.scale(canvas,width));
}
if(typeof ResizeObserver!=='undefined')new ResizeObserver(fitBanners).observe(track);
else window.addEventListener('resize',fitBanners);

function render(items){
 root.hidden=!items.length;
 track.replaceChildren();
 items.forEach((record,i)=>{
  const slide=document.createElement('article');
  slide.className='rose-slide';
  slide.setAttribute('aria-roledescription','slide');
  slide.setAttribute('aria-label',(i+1)+' of '+items.length);
  const canvas=document.createElement('div');
  slide.append(canvas);
  track.append(slide);
  renderer.render(record,canvas);
 });
 setup();
 fitBanners();
}
document.getElementById('rose-banner-prev').addEventListener('click',()=>manual(index-1));document.getElementById('rose-banner-next').addEventListener('click',()=>manual(index+1));pause.addEventListener('click',()=>{paused=!paused;pause.textContent=paused?'Play':'Pause';pause.setAttribute('aria-label',paused?'Resume automatic rotation':'Pause automatic rotation');start()});if(paused){pause.textContent='Play';pause.setAttribute('aria-label','Resume automatic rotation')}root.addEventListener('mouseenter',stop);root.addEventListener('mouseleave',start);root.addEventListener('focusin',stop);root.addEventListener('focusout',e=>{if(!root.contains(e.relatedTarget))start()});document.addEventListener('visibilitychange',start);setup();const cfg=window.ROSE_SUPABASE;
let lastPayload='',refreshing=false;
const notice=document.createElement('p');
notice.className='rose-banner-status';
notice.setAttribute('role','status');
notice.hidden=true;
root.after(notice);
async function refreshBanners(){
 if(!cfg||refreshing)return;
 refreshing=true;
 try{
  const url=cfg.url+'/rest/v1/rose_home_banners?select=*&active=eq.true&order=position.asc,created_at.asc,id.asc';
  const response=await fetch(url,{headers:{apikey:cfg.key,'Cache-Control':'no-cache'},cache:'no-store'});
  if(!response.ok)throw Error('Banner request failed: '+response.status);
  const data=await response.json();
  if(!Array.isArray(data))throw Error('Invalid banner response');
  const signature=JSON.stringify(data);
  if(signature!==lastPayload){render(data);lastPayload=signature;}
  notice.hidden=true;
 }catch(error){
  console.warn('Banner refresh:',error.message);
  notice.textContent='Latest banners are temporarily unavailable.';
  notice.hidden=false;
 }finally{refreshing=false;}
}
refreshBanners();
window.addEventListener('focus',refreshBanners);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshBanners()});
setInterval(()=>{if(!document.hidden)refreshBanners()},30000);
})();
