(function(){
'use strict';
// The "ShopMy link" step in Creative Production: offers the link approved earlier for the same product, or takes a
// pasted one, and shows both on the same card. Nothing is saved before a person opened the link from the card and
// pressed "Yes, this is the right product". It never contacts ShopMy, so it cannot tell where a link leads.
const $=id=>document.getElementById(id),match=window.RoseAffiliateMatch,links=window.RoseAlbumLinks,next=window.RoseCampaignNext;
const NONE='We couldn’t find one sure link. Paste it below.',YES='Yes, this is the right product';
const QUESTION='Is this Amanda’s own ShopMy link, and does it open exactly this product, in the right color and size?';
const el=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value||'';if(cls)n.className=cls;return n};
const button=(label,cls,press)=>{const b=el('button',label,cls);b.type='button';b.onclick=press;return b};
const day=at=>new Date(at).toLocaleDateString(undefined,{dateStyle:'medium'}),isoDay=at=>new Date(at).toISOString().slice(0,10);
const quoted=name=>'“'+(links.hide(String(name||'')).slice(0,60)||'another product')+'”';
const listed=names=>names.slice(0,3).join(', ')+(names.length>3?' and '+(names.length-3)+' more':'');

// What a person has to know before deciding about this link, in plain words.
function warnings(item){
 const out=[];
 if(item.changed?.length)out.push('Possible match only. Since then this changed for the product: '+item.changed.join(', ')+'. Check the color and size with care.');
 if(item.rejected)out.push('A later review of a campaign with this link was rejected.');
 if(item.replaced)out.push('Another ShopMy link was used for this product after that. This may be the old one.');
 else if(item.savedLater)out.push('A ShopMy link was saved again for this product after that. The page cannot tell whether it was another one.');
 if(item.saved.length)out.push('This link is already saved for '+listed(item.saved)+'. A ShopMy link normally belongs to one product.');
 if(item.before.length)out.push('This link was used earlier for '+listed(item.before)+'.');
 if(item.elsewhere)out.push('The link itself names another shop page than the one saved for this product.');
 return out;
}
const NEXT=item=>warnings(item).length?'Read the notes on the card, then open the link.':'Next: open the link and look at the page.';
const source=item=>item.kept?'This link was saved for this product before, but without a usable note.':item.at?'An administrator approved this link for this product on '+day(item.at)+'.':'You pasted this link.';
// Stored as the evidence. It says only what happened on this page.
const note=item=>[(item.kept?'Saved earlier for this product, without a usable note.':item.at?'Offered by the page: approved earlier for this product, on '+isoDay(item.at)+'.':'Pasted by an administrator.'),
 ...warnings(item).map(w=>'Shown before the decision: '+w),'The administrator opened the link from the page and then pressed “'+YES+'” below the question: '+QUESTION].join(' ').slice(0,1500);

function create(host){
 // data: what the database said, for one campaign. item: the link on the card. opened: it was opened from this card.
 let data=null,item=null,opened=false,leaving=null,waiting=false,run=0,timer=0;
 const card=$('shopmy-card'),offer=$('shopmy-offer'),form=$('affiliate-form'),input=$('affiliate-url'),title=$('shopmy-title');
 // The message belongs next to the card. The offer is redrawn, so nothing inside it can carry the message.
 const anchor=()=>item&&!pasted()?offer:card,tell=text=>{host.spot(anchor());host.say(text)};
 // A database without this table answers 404. That means there is nothing earlier, not that something failed.
 const missing=e=>{if(e.stopped||!(e.status===404||/does not exist|schema cache/i.test(e.message)))throw e;return []};
 async function all(path){const rows=[];for(;;){const page=await host.rest(path+'&limit=1000&offset='+rows.length);rows.push(...page);if(page.length<1000)return rows}}
 async function load(c){
  const [current,campaigns,tasks,reviews,own,saves]=await Promise.all([
   host.rest('rose_exec_campaigns?select=id,status,product&id=eq.'+c.id),
   all('rose_exec_campaigns?select=id,name:product->>name&order=id'),
   all('rose_exec_tasks?select=campaign_id,kind,status,output&kind=eq.affiliate&status=eq.done&order=campaign_id'),
   all('rose_exec_reviews?select=id,campaign_id,url:binding->affiliate->>url&decision=eq.approved&order=id').catch(missing),
   all('rose_exec_reviews?select=id,campaign_id,decision,at:created_at,url:binding->affiliate->>url,live:binding->live&campaign_id=eq.'+c.id+'&order=id').catch(missing),
   // The product's edits clear the saved link itself. The log only keeps when one was saved.
   host.rest('rose_exec_events?select=created_at&event=eq.affiliate_done&campaign_id=eq.'+c.id+'&order=created_at.desc&limit=1').catch(missing)]);
  const row=current.find(x=>x.id===c.id),saved=tasks.find(t=>t.campaign_id===c.id&&t.kind==='affiliate'&&t.status==='done')?.output||null;
  return {campaign:c.id,product:row&&row.status!=='archived'?row.product:null,saved,names:new Map(campaigns.map(x=>[x.id,x.name])),
   used:tasks.filter(t=>t.kind==='affiliate'&&t.status==='done').map(t=>({campaign:t.campaign_id,url:t.output?.url})),
   approved:reviews.map(v=>({campaign:v.campaign_id,url:v.url})),own:own.filter(v=>v.campaign_id===c.id),lastSave:saves[0]?.created_at||''};
 }
 function describe(d,url,earlier={}){
  const others=rows=>[...new Set(rows.filter(x=>x.campaign!==d.campaign&&x.url&&match.sameLink(x.url,url)).map(x=>x.campaign))];
  const saved=others(d.used);
  return {campaign:d.campaign,revision:d.product?.source_updated_at,url,at:earlier.at||'',kept:!!earlier.kept,changed:earlier.changed||[],rejected:!!earlier.rejected,
   replaced:!!earlier.replaced,savedLater:!!earlier.at&&Date.parse(d.lastSave)>Date.parse(earlier.at),
   saved:saved.map(id=>quoted(d.names.get(id))),before:others(d.approved).filter(id=>!saved.includes(id)).map(id=>quoted(d.names.get(id))),elsewhere:match.elsewhere(url,d.product?.url)};
 }
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),done=d=>!!d.saved&&next.readable(d.saved.evidence);
 const earlier=d=>{const found=match.earlierLinks(d.product,d.own);return {...found,links:found.links.filter(l=>!links.has(l.url)&&!(done(d)&&d.saved.url===l.url))}};
 // Another link on the card always has to be opened first.
 const put=wanted=>{item=wanted;opened=false;leaving=null};
 const pasted=()=>!!item&&!item.at&&!item.kept;
 function take(wanted){if(!same(wanted,item))put(wanted);draw()}
 // Keeps the card, and that its link was opened, as long as nothing on it changed.
 function settle(){
  if(!item)return;
  const l=item.at&&earlier(data).links.find(x=>x.url===item.url);
  if(!data.product||item.campaign!==data.campaign||item.at&&!l||done(data)&&data.saved.url===item.url)put(null);else take(describe(data,item.url,l||(item.kept?{kept:true}:{})));
 }
 function draw(){
  const focus=document.activeElement,held=(card.contains(focus)||offer.contains(focus))&&(focus.id||'shopmy-title');
  offer.replaceChildren();card.replaceChildren();card.hidden=true;form.after(card);fill();
  if(held&&!title.closest('[hidden]'))($(held)?.disabled?title:$(held)||title).focus({preventScroll:true});
 }
 function fill(){
  if(!data)return;
  if(data.failed){offer.append(el('p','The saved links could not be looked up, so no link can be checked now. Press Refresh.','warn'));return}
  if(!data.product)return;
  if(done(data)){
   const p=el('p','Saved: ');p.append(el('strong',links.hide(data.saved.url)),document.createTextNode('. To use another link, paste it below.'));offer.append(p);
  }else{
   const found=earlier(data);
   // One earlier link goes straight to the card. Several are shown, and none is chosen for the person.
   if(data.saved?.url&&!links.has(data.saved.url)&&match.saveable(data.saved.url)){const p=el('p','Saved without a usable note, so it does not count yet: ');p.append(el('strong',data.saved.url));offer.append(p);if(!item)put(describe(data,data.saved.url,{kept:true}))}
   if(found.links.length===1&&!item)put(describe(data,found.links[0].url,found.links[0]));
   if(!found.links.length&&!item?.kept)offer.append(el('p',NONE));
   if(found.links.length>1){
    offer.append(el('p',NONE+' Or choose one of the '+found.links.length+' earlier links of this product:'));
    for(const l of found.links){const row=el('div','','item');row.append(el('strong',l.url),el('p','Approved on '+day(l.at)+'.'+(l.changed.length?' The product changed since.':''),'muted'),button('Look at this link','secondary',()=>{input.value='';take(describe(data,l.url,l));tell(NEXT(item))}));offer.append(row)}
   }
  }
  if(!item)return;
  const box=el('div','','gate shopmy'),product=data.product,mine=item,warn=warnings(item);
  box.append(el('h4',!item.at?'Check this link':warn.length?'Possible match':'We found a link for this product'));
  const name=el('p','Product: ');
  if(/^https:\/\//i.test(product.url||'')&&!links.has(product.url)){const a=el('a',links.hide(product.name));a.href=product.url;a.target='_blank';a.rel='noopener noreferrer';name.append(a)}else name.append(el('strong',links.hide(product.name)));
  const link=el('p','ShopMy link: ');link.append(el('strong',item.url));box.append(name,link,el('p',source(item),'muted'));
  for(const w of warn)box.append(el('p',w,'warn'));
  const state=el('p','','muted'),yes=button(YES,'',()=>decide(mine));yes.id='shopmy-yes';
  const ready=()=>{yes.disabled=!opened;state.textContent=opened?'You opened the link.':'Open the link first. Then you can answer.'};
  const mark=()=>{if(item!==mine)return;opened=true;leaving=null;ready();help.hidden=true};
  const help=el('p','','warn');help.id='shopmy-blocked';help.hidden=true;
  const open=button('Open link','secondary',()=>{
   // The new page gets no handle on this one. Without a window the browser refused to open it.
   let page=null;try{page=window.open('about:blank','_blank')}catch{}
   if(page&&!page.closed){
    // A link inside the new page, so that ShopMy is not told the address of this one.
    page.opener=null;const go=page.document.createElement('a');go.href=mine.url;go.rel='noreferrer';page.document.body.append(go);go.click();mark();return;
   }
   const a=el('a','Open it with this link');a.href=mine.url;a.target='_blank';a.rel='noopener noreferrer';a.onclick=()=>{leaving=mark;clearTimeout(timer);timer=setTimeout(()=>{leaving=null},3000)};
   help.replaceChildren(document.createTextNode('Your browser blocked the new page. Allow pop-ups for this site and press “Open link” again. Or: '),a);help.hidden=false;
  });open.id='shopmy-open';
  const actions=el('div','','actions');actions.append(open,yes);
  const about=el('details');about.append(el('summary','What is saved'),el('p',note(item),'muted'));
  box.append(el('p',QUESTION),actions,help,state,about);ready();
  card.append(box);card.hidden=false;if(!pasted())offer.append(card);
 }
 // The plain link cannot report whether it opened. This page going to the background right after the press shows it.
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&leaving)leaving()});
 function paste(){
  const c=host.chosen(),url=input.value.trim();if(!c)throw Error('Choose a campaign first');
  links.refuse(url);
  if(!match.saveable(url))throw Error('This is not a ShopMy link. It has to start with https://shopmy.us/ or, for example, https://go.shopmy.us/.');
  if(data?.failed)throw Error('The saved links could not be looked up. Press Refresh, then try again.');
  if(!data||data.campaign!==c.id){waiting=true;throw Error('One moment: the saved links are still being looked up.')}
  if(!data.product)throw Error('The product changed or the campaign was closed. Press Refresh.');
  if(done(data)&&data.saved.url===url)throw Error('This link is already saved for this product. There is nothing to do.');
  take(describe(data,url,{}));
 }
 const look=()=>{try{waiting=false;paste();tell(NEXT(item))}catch(e){if(pasted()){put(null);draw()}tell(e.message)}};
 form.onsubmit=e=>{e.preventDefault();look()};
 // Pasting needs no extra press. While typing by hand nothing is judged, but a card for other text goes away.
 input.addEventListener('paste',()=>setTimeout(()=>{if(input.value.trim())look()}));
 input.addEventListener('input',()=>{if(pasted()&&input.value.trim()!==item.url){put(null);if(data)draw()}});
 form.addEventListener('reset',()=>{if(pasted()){put(null);if(data)draw()}});

 const decide=shown=>host.perform(async()=>{
  if(item!==shown||!opened||host.chosen()?.id!==shown.campaign)throw Error('Open the link first');
  links.refuse(shown.url);
  // Someone else may have changed something since the card was shown.
  let now,queue;const unchecked=e=>{if(e.stopped)throw e;throw Error('It could not be checked whether something changed, so nothing was saved. Try again.')};
  try{[now,queue]=await Promise.all([load({id:shown.campaign}),host.rpc('publication_queue',{p_campaigns:[shown.campaign]}).catch(missing)])}catch(e){unchecked(e)}
  const again=text=>Object.assign(Error(text+' Nothing was saved.'),{refresh:true});
  if(now.product?.source_updated_at!==shown.revision)throw again('The product changed after this link was shown. Look at it again.');
  if(now.saved?.url!==data.saved?.url||now.saved?.recorded_at!==data.saved?.recorded_at)throw again('Another administrator saved a ShopMy link for this product in the meantime. Look at it first.');
  const l=shown.at&&earlier(now).links.find(x=>x.url===shown.url);
  if(shown.at&&!l||!same(describe(now,shown.url,l||(shown.kept?{kept:true}:{})),shown))throw again('Something about this link changed after it was shown. Read the card again.');
  if((queue||[]).some(g=>g.campaign_id===shown.campaign&&g.publication?.state==='live')&&!window.confirm('This takes a published campaign off the website: '+links.hide(now.product.name||'this campaign')+'.\n\nIt can be published again after a new review. Continue?'))throw Error('Nothing was changed.');
  const evidence=note(shown);links.refuse(evidence);
  await host.recordEvidence('attach_affiliate',{p_campaign:shown.campaign,p_url:shown.url,p_evidence:evidence},'affiliate',o=>o.url===shown.url&&o.evidence===evidence);
  if(input.value.trim()===shown.url)form.reset();
  host.say('ShopMy link recorded. Nothing was published.');
 },anchor());
 async function show(c){
  const mine=++run;
  if(!c||data&&data.campaign!==c.id){data=null;put(null);waiting=false;draw()}
  if(!c)return;
  if(!data)offer.replaceChildren(el('p','Looking for an earlier link of this product…','muted'));
  let found;try{found=await load(c)}catch(e){if(e.stopped)return;found={campaign:c.id,failed:true}}
  if(mine!==run)return;
  data=found;if(data.failed)put(null);else settle();draw();if(waiting)look();
 }
 return {show,clear(){run++;data=null;put(null);waiting=false;draw()}};
}
window.RoseShopmyStep=Object.freeze({create,note,warnings});
})();
