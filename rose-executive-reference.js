(function(){
'use strict';
// Stops a private likeness or pose photo from being used as campaign artwork, where it could become public, and finds
// artwork that was saved as AI before. Compares what the pictures look like, not their bytes: a copy without hidden data
// or colour profile, turned upright, saved again or made smaller is still found. A cropped, edited or recoloured one is
// not, so the reviewer remains the real safeguard. This runs in the browser; the database does not enforce it.
const folder='references',page=1000,{views,alike,couldBe,size,saysAI,byWorker,machine,differs,declaresAI,own}=window.RoseImagePrepare;
// Saved files never change, so each is loaded once. Only in memory, and emptied on every lock.
const seen=new Map(),shapes=new Map();
let round=0;
// An open question shows private pictures, so it closes as well, without an answer.
let close=null;
const forget=()=>{round++;seen.clear();shapes.clear();close?.()};
const same=async(a,b)=>{if(a.size!==b.size)return false;const [x,y]=await Promise.all([a,b].map(async f=>new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())).join()));return x===y};
// unreadable: trying again will not help, because the stored file itself is damaged or gone.
const unreadable=(path,why)=>Object.assign(Error(why),{path,unreadable:true});
// Loads one file and makes sure that all of it arrived.
async function complete(f,read){
 const whole=await read(f.path).catch(e=>{throw e?.status===404?unreadable(f.path,'A saved picture is gone'):e});
 if(!(whole instanceof Blob))throw Error('A saved picture could not be read');
 if(!whole.size||!Number.isNaN(f.size)&&whole.size!==f.size)throw unreadable(f.path,'A saved picture is not complete');
 return whole;
}
// The files that show the same picture: the first one found, or with every: true all of them. read(path) loads one private file, head(path), optional, at
// least its first part (part bytes). broken(error) may accept that a file cannot be opened; without it that is an error.
async function find(blob,files,{read,head,part:length=262144,progress=()=>{},broken,every=false}){
 if(!files.length)return [];
 const mine=round,hits=[],art=await views(blob);let done=0,over=false,first=head;
 const check=async f=>{
  if(!seen.has(f.path)){
   let whole=null;
   // Most pictures have another shape. The first part of the file shows that, so the rest need not be loaded.
   if(!shapes.has(f.path)&&first&&f.size!==blob.size){
    const start=await first(f.path).catch(e=>{if(e?.stopped)throw e;if(e?.status!==404)first=null;return null});
    if(start instanceof Blob&&start.size){
     if(start.size===f.size||start.size!==length&&Number.isNaN(f.size))whole=start;
     // Fewer or more bytes than the list says: the whole file is loaded and measured instead.
     if(whole||Number.isNaN(f.size)||start.size===Math.min(length,f.size)){const wh=size(await start.slice(0,length).arrayBuffer());if(wh?.every(n=>n>0))shapes.set(f.path,wh)}
    }
   }
   if(shapes.has(f.path)&&!couldBe(art[0],shapes.get(f.path)))return false;
   whole??=await complete(f,read);
   if(await same(whole,blob))return true;
   const shown=await views(whole).catch(()=>{throw unreadable(f.path,'A saved picture is damaged')});if(mine!==round)throw Error('Stopped');seen.set(f.path,shown);
  }
  return seen.get(f.path).some(a=>art.some(b=>alike(b,a,true)));
 };
 // Once one worker has found the picture or failed, the others start nothing and stay silent.
 const queue=files.values(),work=async()=>{for(const f of queue){
  let is=false;
  try{is=await check(f)}catch(e){if(over)return;if(!e.unreadable||!broken||mine!==round){over=true;throw e}broken(e)}
  if(over||mine!==round)return;
  if(is){hits.push(f);if(!every){over=true;return}}
  progress(++done,files.length);
 }};
 await Promise.all([work(),work(),work()]);
 if(mine!==round)throw Error('Stopped');
 return hits;
}
// list({prefix,limit,offset}) answers Storage's file list. own is the likeness this artwork was made with. It must be in
// the list, or the list cannot be trusted. For artwork without a person, own is an array of every saved reference: one of
// them must be listed, unless none is saved. Every failure is an error, never "no match". A reference whose file was
// deleted from Storage is not in the list and cannot be compared.
async function matches(blob,own,{list,...options}){
 const files=[];
 for(let offset=0;;offset+=page){
  const rows=await list({prefix:folder,limit:page,offset,sortBy:{column:'name',order:'asc'}});
  if(!Array.isArray(rows))throw Error('Unexpected file list');
  files.push(...rows.filter(f=>f?.id).map(f=>({path:folder+'/'+f.name,size:Number(f.metadata?.size??NaN)})));
  if(rows.length<page)break;
 }
 // An empty list may just as well be a refused one, so only a filled list proves that this one likeness is gone.
 if(!own||(own.length&&!files.some(f=>[].concat(own).includes(f.path))))throw Object.assign(Error('The saved likeness was not found'),{missing:typeof own==='string'&&files.length>0});
 return (await find(blob,files,options)).length>0;
}
// Where is this picture saved as AI artwork, in any campaign? rows(offset) answers the artwork records, page by page; list
// answers Storage's file list, which knows how large each file is. note: the private note of this picture's own record.
// matches: {asset,blob,said,known}. said: the file itself said AI or the image worker made it, otherwise a person did; those come first. known: a
// person already compared this pair and found two different pictures. skipped: AI artwork whose file is damaged, not
// complete or gone. It is reported instead of refused: one lost draft must not stop all work, and a person answers and
// reviews as well.
async function savedAI(blob,{rows,list,except,note='',...options}){
 const all=[],mine=round;for(let offset=0;;offset+=page){const next=await rows(offset);if(!Array.isArray(next))throw Error('Unexpected artwork list');all.push(...next);if(next.length<page)break}
 const ai=all.filter(a=>a.kind==='campaign_image'&&a.id!==except&&(saysAI(a.source_note)||a.image_type==='ai')),folders=[...new Set(ai.map(a=>a.object_path.replace(/\/[^/]*$/,'')))],sizes=new Map();
 const queue=folders.values(),listing=async()=>{for(const prefix of queue)for(let offset=0;;offset+=page){
  const next=await list({prefix,limit:page,offset,sortBy:{column:'name',order:'asc'}});if(!Array.isArray(next))throw Error('Unexpected file list');
  for(const f of next)if(f?.id)sizes.set(prefix+'/'+f.name,Number(f.metadata?.size??NaN));if(next.length<page)break}};
 await Promise.all([listing(),listing(),listing()]);if(mine!==round)throw Error('Stopped');
 const at=path=>ai.find(a=>a.object_path===path),skipped=ai.filter(a=>!sizes.has(a.object_path)),known=differs(note);
 const hits=await find(blob,ai.filter(a=>sizes.has(a.object_path)).map(a=>({path:a.object_path,size:sizes.get(a.object_path)})),{...options,every:true,broken:e=>skipped.push(at(e.path))});
 const matches=[];
 for(const f of hits){const asset=at(f.path),file=await complete(f,options.read);matches.push({asset,blob:file,said:machine(asset)||await declaresAI(new Uint8Array(await file.arrayBuffer())),known:known.includes(asset.id.slice(0,8))})}
 if(mine!==round)throw Error('Stopped');
 const rank=m=>m.said?0:saysAI(m.asset.source_note)?1:2;
 return {matches:matches.sort((a,b)=>rank(a)-rank(b)||ai.indexOf(a.asset)-ai.indexOf(b.asset)),skipped};
}
// Shows two pictures side by side and asks a person. Answers 'same', 'different', or '' when it was closed without an answer.
function ask(left,right,count){
 return new Promise((done,fail)=>{
  const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n},box=make('dialog','','compare'),urls=[];let answer='';
  if(!box.showModal){fail(Error('This browser cannot show the two pictures. Update it, then try again.'));return}
  const title=make('h2','Are these the same picture?'),warning=make('p','Loading the pictures…','note'),both=make('div','','pair'),actions=make('div','','actions');title.id='compare-title';title.tabIndex=-1;box.setAttribute('aria-labelledby',title.id);
  const loading=[left,right].map(({blob,label,text})=>{const f=make('figure'),i=make('img'),c=make('figcaption');i.alt=label;const url=URL.createObjectURL(blob);urls.push(url);i.src=url;c.append(make('strong',label),make('span',text));f.append(i,c);both.append(f);return i.decode().catch(e=>{if(!i.complete||!i.naturalWidth)throw e})});
  const button=(text,value,cls)=>{const b=make('button',text,cls);b.type='button';b.disabled=!!value;b.onclick=()=>{answer=value;box.close()};actions.append(b);return b},answers=[button('Same picture','same'),button('Different pictures','different')];button('Not now','','secondary');
  box.append(title,...(count?[make('p',count,'muted')]:[]),both,make('p','Same picture: one is a copy of the other, also when it was made smaller, turned or saved again.'),make('p','Different pictures: something in them differs. For example, one was edited with AI, or it shows another product.'),warning,actions);
  // Closing it in any way, also with Escape or by signing out, is no answer.
  box.onclose=()=>{close=null;for(const u of urls)URL.revokeObjectURL(u);box.remove();done(answer)};close=()=>{answer='';box.close()};
  document.body.append(box);box.showModal();title.focus();
  Promise.all(loading).then(()=>{warning.textContent='';for(const b of answers)b.disabled=false},()=>{warning.textContent='One of the pictures could not be shown, so no answer is possible now.'});
 });
}
// Asks about every match that was not compared before. until(match) ends it after the answer "same". No answer is an error.
async function decide(matches,blob,{name,hide,until=()=>true}){
 const open=matches.filter(m=>!m.known),same=[],different=[];
 for(const [n,m] of open.entries()){
  const answer=await ask({blob,label:'This picture',text:name},{blob:m.blob,label:'Saved as AI',text:hide(describe(m.asset))+'. '+(byWorker(m.asset)?'It was made with AI by the image worker.':m.said?'Its file said it was made or changed with AI.':'A person said it was made or changed with AI.')},open.length>1?'Picture '+(n+1)+' of up to '+open.length+' to compare.':'');
  if(!answer)throw Object.assign(Error('No answer'),{unanswered:true});
  if(answer==='different'){different.push(m);continue}
  same.push(m);if(until(m))break;
 }
 return {same,different};
}
const describe=a=>'“'+own(a.source_note).slice(0,60)+'”, saved '+new Date(a.created_at).toLocaleString();
window.RoseReferenceCheck=Object.freeze({matches,savedAI,decide,forget});
})();
