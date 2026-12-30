(function(){
'use strict';
// Stops a private likeness or pose photo from being used as campaign artwork, where it could become public, and finds
// artwork that was saved as AI before. Compares what the pictures look like, not their bytes: a copy without hidden data
// or colour profile, turned upright, saved again or made smaller is still found. A cropped, edited or recoloured one is
// not, so the reviewer remains the real safeguard. This runs in the browser; the database does not enforce it.
const folder='references',page=1000,{views,alike,couldBe,size,saysAI,itself,differs,declaresAI,own}=window.RoseImagePrepare;
// Saved files never change, so each is loaded once. Only in memory, and emptied on every lock.
const seen=new Map(),shapes=new Map(),sums=new Map();
let round=0;
// An open question shows private pictures, so it closes as well, without an answer.
let close=null;
const forget=()=>{round++;seen.clear();shapes.clear();sums.clear();sure.clear();close?.()};
const same=async(a,b)=>{if(a.size!==b.size)return false;const [x,y]=await Promise.all([a,b].map(async f=>new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())).join()));return x===y};
// unreadable: trying again will not help, because the stored file itself is damaged or gone.
const unreadable=(path,why)=>Object.assign(Error(why),{path,unreadable:true});
// Loads one file and makes sure that all of it arrived.
async function complete(f,read){
 const whole=await read(f.path).catch(e=>{throw e?.status===404?unreadable(f.path,'A saved picture is gone'):e});
 if(!(whole instanceof Blob))throw Error('A saved picture could not be read');
 if(!whole.size||!Number.isNaN(f.size)&&whole.size!==f.size)throw unreadable(f.path,'A saved picture is not complete');
 await remember(f.path,whole);return whole;
}
// The checksum of a reference, for the question to the library, without loading it again.
async function remember(path,file){if(path.startsWith(folder+'/')){const mine=round,sum=await sha(file);if(mine===round)sums.set(path,sum)}}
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
     if(start.size===f.size||start.size!==length&&Number.isNaN(f.size)){whole=start;await remember(f.path,whole)}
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
// matches: {asset,blob,said,known}. said: the file itself said AI, otherwise a person did; those come first. known: a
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
 for(const f of hits){const asset=at(f.path),file=await complete(f,options.read);matches.push({asset,blob:file,said:itself(asset.source_note)||await declaresAI(new Uint8Array(await file.arrayBuffer())),known:known.includes(asset.id.slice(0,8))})}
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
  const answer=await ask({blob,label:'This picture',text:name},{blob:m.blob,label:'Saved as AI',text:hide(describe(m.asset))+'. '+(m.said?'Its file said it was made or changed with AI.':'A person said it was made or changed with AI.')},open.length>1?'Picture '+(n+1)+' of up to '+open.length+' to compare.':'');
  if(!answer)throw Object.assign(Error('No answer'),{unanswered:true});
  if(answer==='different'){different.push(m);continue}
  same.push(m);if(until(m))break;
 }
 return {same,different};
}
const describe=a=>'“'+own(a.source_note).slice(0,60)+'”, saved '+new Date(a.created_at).toLocaleString();
// ---- Children. The one check for every way in which a picture becomes a reference or artwork, or goes on to the website. ----
// A person says whether a child is shown, unless nobody is shown (person: false), the library says "Amanda alone", or it was
// answered before. "Not sure" and no answer refuse. A child may be shown only in artwork that is a real photo, or a layout
// that was only cropped or had text added, and it only goes public after someone confirmed the permission for exactly this
// file and campaign. Never as a reference or a collage, and never in a picture that was made or changed with AI.
// Another adult than Amanda follows the same rules (adults: it is recorded as showing one). Once someone said that a file
// shows another adult, it cannot be used as anything else.
// '[Shows a child:' or '[Shows another adult.]' in the note, evidence or log of a picture means: never send it to an image service.
// AGREED with the checksum of a file means: the permission was confirmed for that file in that campaign, until any campaign with
// the file is taken down or rejected.
const NO_CHILD='[No child is shown.]',OWN_CHILD='[Shows a child: our own.]',OTHERS='[Shows a child: others too.]',USED='[Used in this campaign.]',CROPPED='[Only cropped or text added.]',AGREED='[Permission to publish confirmed.]',ADULT='[Shows another adult.]',ANSWER='artwork_child_answer',ENDS='website_taken_down,combined_review_rejected',waitMs=20000;
const PLACE=' It shows no school name, address or other detail that tells where a child is, and the text with it names no child.',crop=type=>type==='layout'?' The photo was only cropped or had text added.':'';
const wording={
 own:type=>'The only children in this photo are our own, and a parent agrees: it becomes public on the website and may be used in posts with a shopping link.'+PLACE+crop(type),
 others:type=>'A parent or guardian of every other child in this photo gave written permission for exactly this use: it is public on the website and in posts, next to shopping links that can earn money.'+PLACE+crop(type),
 adults:type=>'Every adult in this photo other than Amanda gave written permission for exactly this use: it is public on the website and in posts, next to shopping links that can earn money.'+crop(type),
 adultsOwn:type=>'Every adult in this photo other than Amanda gave written permission for exactly this use: it is public on the website and in posts, next to shopping links that can earn money. The only children in it are our own, and a parent agrees to the same use.'+PLACE+crop(type),
 adultsOthers:type=>'Every adult in this photo other than Amanda, and a parent or guardian of every other child in it, gave written permission for exactly this use: it is public on the website and in posts, next to shopping links that can earn money.'+PLACE+crop(type),
 both:()=>'Our own child is in it too, and a parent agrees to the same use.',none:()=>'None of our own children is in it.'};
// Campaign and checksum of files of which this visit said "No", so that a retry does not ask again.
const sure=new Set(),clearAnswer=()=>sure.clear();
const sha=async file=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
// 'others', 'own', 'no' or ''. When more than one was ever said, the one that asks for more counts.
const LINES={others:OTHERS,own:OWN_CHILD,no:NO_CHILD},says=text=>Object.keys(LINES).find(k=>String(text||'').includes(LINES[k]))||'';
// The answer is kept in the picture's own note, or in the record of attaching it.
const answered=(a,tasks)=>says([window.RoseImagePrepare.added(a.source_note),...tasks.filter(t=>t.kind==='image'&&t.output?.asset_id===a.id).map(t=>t.output.evidence)].join(' '));
// Shows the picture with a text and some buttons. Answers with the value of the button, or '' when it was closed. field: one
// line to fill in; then the answer is that text, and check(text) may refuse it with a message.
function askAbout(file,{name,title:words,parts,choices,field}){
 return new Promise((done,fail)=>{
  const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n},box=make('dialog','','compare child-box '+name);let answer='';
  if(!box.showModal){fail(Error('This browser cannot show the question. Update it, then try again.'));return}
  const title=make('h2',words),img=make('img'),warning=make('p','Loading the picture…','note'),actions=make('div','','actions'),url=URL.createObjectURL(file);
  title.id='child-title';title.tabIndex=-1;box.setAttribute('aria-labelledby',title.id);img.alt='The picture you are asked about';img.src=url;warning.setAttribute('role','status');
  // Always in sight, also when the text above has to be scrolled.
  const foot=make('div','','foot');foot.append(warning,actions);
  let input=null;const label=field?make('label',field.label):null;if(field){input=make('input');input.type='text';input.maxLength=200;input.autocomplete='off';input.placeholder=field.example;label.append(input)}
  const button=(text,value,cls)=>{const b=make('button',text,cls);b.type='button';b.disabled=!!value;b.onclick=()=>{if(value&&field){const problem=field.check(input.value.trim());if(problem){warning.textContent=problem;input.focus();return}}answer=value&&field?input.value.trim():value;box.close()};actions.append(b);return b},buttons=choices.map(([text,value])=>button(text,value));button('Not now','','secondary');
  box.append(title,img,...parts.map(([text,cls])=>make('p',text,cls)),...(field?[label,make('p',field.hint,'muted')]:[]),foot);
  box.onclose=()=>{close=null;URL.revokeObjectURL(url);box.remove();done(answer)};close=()=>{answer='';box.close()};
  document.body.append(box);box.showModal();title.focus();
  img.decode().catch(e=>{if(!img.complete||!img.naturalWidth)throw e}).then(()=>{warning.textContent='';for(const b of buttons)b.disabled=false},()=>{warning.textContent='The picture could not be shown, so no answer is possible now.'});
 });
}
const stays=people=>['You chose “'+(people==='adults'?'Another adult is shown, no Amanda':'Amanda and another adult are shown')+'”. Once saved, this stays with the file in every campaign and cannot be taken back. If it is wrong, press “Not now” and choose again.','warn'];
const askChild=(file,people)=>askAbout(file,{name:'child',title:'Does this picture show a child?',parts:[['A child in the background, in a mirror or on a photo also counts.'],['A “Yes” stays with this file and cannot be taken back.'],...(people?[stays(people)]:[])],choices:[['No','no'],['Yes, only our own','own'],['Yes, other children too','others'],['Not sure','unsure']]});
// A name cannot be recognised for certain. These only point at words that look like one; the person decides.
const naming=/\b(?:[Nn]amed|[Cc]alled|[Ss]ons?|[Dd]aughters?|(?:[Mm]y|[Oo]ur|[Hh]er|Amanda['’]s)\s+(?:little\s+|baby\s+)?(?:child|children|kids?|baby|boys?|girls?|toddler|one)),?\s+(\p{Lu}\p{Ll}+)/u;
const common=/^(?:January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Christmas|Easter|Google|Drive|Dropbox|Gmail|Word|Amanda|Rose)$/;
// In the line about where the permission is kept: a capitalised word that does not begin it, or one with 's.
const relative=/\b(?:(?:(?:[Mm]y|[Oo]ur|[Hh]er|[Hh]is|Amanda['’]s)\s+)(?:husband|wife|partner|fiancée?|boyfriend|girlfriend|mother|mom|mum|father|dad|parents?|sister|brother|friend|neighbou?r|cousin|aunt|uncle|grand(?:mother|father|ma|pa|parents?))|[Gg]rand(?:mother|father|ma|pa)|[Aa]unt(?:ie)?|[Uu]ncle|[Gg]ranny|[Nn]ana|[Nn]amed|[Cc]alled),?\s+(\p{Lu}\p{Ll}+)/u;
const nameIn=(text,place=false)=>naming.exec(String(text||''))?.[1]||(place?[...text.matchAll(/(?<![\p{L}\p{N}])(\p{Lu}\p{Ll}+)(['’]s)?(?![\p{L}])/gu)].find(m=>!common.test(m[1])&&(m[2]||m.index>0&&!/[.!?]\s*$/.test(text.slice(0,m.index))))?.[1]||'':'');
const visitors=(text,kind='own')=>{const grown=kind.startsWith('adults'),name=kind!=='adults'&&nameIn(text)||grown&&relative.exec(String(text||''))?.[1];return [...(text?[['Visitors will read: '+text]]:[]),...(name?[['Check this text: “'+name+'” might be the name of a '+(grown?'person':'child')+'. If it is, press “Not now” and correct the product in Shop Manager first.','warn']]:[])]};
const askParent=(file,type,publicText)=>askAbout(file,{name:'agree',title:'Does a parent agree?',parts:[[wording.own(type)],...visitors(publicText)],choices:[['Yes, a parent agrees','yes']]});
// Only where nothing else is asked before the answer about another adult is written down for the first time.
const askAdult=(file,people)=>askAbout(file,{name:'adult',title:'Is another adult in this picture?',parts:[stays(people)],choices:[['Yes, another adult is shown','yes']]});
const askLayout=(file,adults)=>askAbout(file,{name:'layout',title:'Is this a collage?',parts:[['A collage puts several pictures together. A collage that shows '+(adults?'another adult':'a child')+' cannot be used.']],choices:[['No, one photo, only cropped or with text','cropped'],['Yes, a collage','collage']]});
const askBoth=file=>askAbout(file,{name:'agree both',title:'Is our own child in it too?',parts:[['If so, a parent has to agree as well: it becomes public on the website and may be used in posts with a shopping link.']],choices:[['Yes, and a parent agrees','both'],['No, only other children','none']]});
// kind: 'others' children, 'adults', or 'adultsOwn' and 'adultsOthers' for both in one question.
function askWritten(file,kind,type,publicText){
 const whose=kind!=='others'?'person':'child';let shown='';const check=text=>{
  if((text.match(/[\p{L}\p{N}]/gu)||[]).length<8)return 'Write where the written permission is kept.';
  if(window.RoseAlbumLinks?.has(text)||/https?:|www\./i.test(text))return 'Do not put a link here. Describe the place in words.';
  if(/[[\]]/.test(text))return 'Do not use [ or ] here.';
  const name=nameIn(text,true);if(name&&shown!==text){shown=text;return '“'+name+'” looks like a name. Do not write the name of a '+whose+' here. If it is not one, press the button again.'}
  return ''};
 return askAbout(file,{name:'agree others',title:{others:'Is there written permission for every other child?',adults:'Is there written permission from every other adult?',adultsOwn:'Is there written permission from every other adult, and does a parent agree?',adultsOthers:'Is there written permission for every other adult and child?'}[kind],parts:[[wording[kind](type)],...visitors(publicText,kind)],field:{label:'Where is the written permission kept?',example:'signed form in our folder, 3 January',hint:'Only administrators see this. Do not write the name of a '+whose+'; this page cannot recognise every name.',check},choices:[[{others:'Yes, we have it for every child',adults:'Yes, we have it from every adult',adultsOwn:'Yes, from every adult, and a parent agrees',adultsOthers:'Yes, we have it for all of them'}[kind],'yes']]});
}
// files: the picture that is used, then other copies of it, such as the chosen file before cleaning. send(name,body) calls
// one database function and fails with its status and code. use: 'artwork', 'reference' (saved already), or 'direct', a new
// reference; a photo of the library becomes one only there, with its permission. type, note: how artwork was made, and its
// note. answer: what was answered before (answered). account: who is signed in. publicText: set when the picture is approved
// or published, and only then the permission is asked for. bad(reason) makes the error; kept ends the sentence "could not be
// checked, so …". log(path,method,body): one request to the activity log.
// campaign: which one it is for, if any. people: the answer to "Who is shown?"; person: false when nobody is.
// saved: the picture is saved already, with this answer unless later is given. later: a list. What has to be written to the
// activity log is put there, and the caller writes it after its own checks, right before the picture or the correction is saved,
// so that a refused save leaves nothing behind and nothing is saved without it. later.campaigns: other campaigns that used this file before anyone said that it shows another adult.
// Returns the line to keep with the picture: '', one of LINES, or the whole record of the permission.
async function mayUse(files,{send,people='',person=people!=='none',answer='',use='artwork',type,note='',publicText,account='',log,campaign,bad=Error,kept='nothing was changed.',saved=false,later}){
 const only=people==='children',adults=people==='adults'||people==='amanda_adults';
 const mine=round,running=()=>{if(mine!==round)throw Error('Stopped')},hashes=[...new Set(await Promise.all(files.map(sha)))],[hash]=hashes,artwork=use==='artwork';
 const known=await library(hashes,{send,direct:use==='direct',children:artwork,adults:artwork&&adults,bad,kept}),alone=known.some(r=>r.people_ok===true),marked=known.some(r=>r.subject==='child');running();
 const here=r=>(r.campaign_id??null)===(campaign??null),visit=campaign+' '+hash,rows=await history(hashes,{log,bad,kept}),write=detail=>keep(detail+' File with checksum '+hash+(hashes[1]?', made from '+hashes[1]:'')+'.',{log,campaign,bad,kept}),record=async detail=>later?void later.push(()=>write(detail)):write(detail);running();
 // Anyone who ever said that this file shows a child outweighs every "No", also from the library or another campaign.
 let said=['others','own'].find(a=>a===answer||rows.some(r=>says(r.detail)===a))||'';
 const grown=rows.some(r=>r.detail.includes(ADULT));
 if(grown&&!adults)throw bad(artwork?'someone said that it shows another adult, so “Who is shown?” must say so too. If that was wrong, choose another picture.':'someone said that it shows another adult, so it cannot be a reference. Choose another picture.');
 if(!person&&(marked||said))throw bad('it is recorded as “No person is shown”, but '+(marked?'the Private Image Library says that it shows a child.':'someone said that it shows a child.')+' Correct who is shown.');
 if(!person)return '';
 if((only||adults)&&alone)throw bad('“'+(only?'Only children are shown':'Another adult is shown')+'” was chosen, but the Private Image Library says that it shows only Amanda. Correct whichever is wrong.');
 // A "No" counts only for its own campaign, so that a wrong one does not spread.
 if(!said&&!only&&!marked&&(alone||answer==='no'||sure.has(visit)||rows.some(r=>here(r)&&says(r.detail)==='no')))said='no';
 const first=adults&&!grown&&(!saved||!!later);if(adults&&later)later.campaigns=[...new Set(rows.map(r=>r.campaign_id).filter(id=>id&&id!==campaign))];
 if(said&&first){if(await askAdult(files[0],people)!=='yes')throw bad('it was not confirmed that another adult is shown, so '+kept+' Choose again who is shown.');running()}
 let now=false;
 if(!said){
  now=true;said=await askChild(files[0],first?people:'');running();
  if(!said)throw bad('the question whether it shows a child was not answered, so '+kept+' Press the button again and choose an answer.');
  if(said==='unsure')throw bad('a picture cannot be used while you are not sure whether it shows a child. Look closely or ask someone who knows, or choose another picture.');
  if(said==='no'&&marked)throw bad('you answered “No”, but the Private Image Library says that it shows a child. If the library is wrong, correct it there first.');
  if(said==='no'&&only)throw bad('you answered that it shows no child, but “Only children are shown” was chosen. One of the two is wrong. Correct who is shown, or press the button again and answer again.');
  if(said==='no')sure.add(visit);
 }
 if(said==='no'&&!adults){
  // Every campaign that goes on to the website has its own line, so that taking it down can be connected with the file.
  if(publicText!==undefined&&!rows.some(r=>here(r)&&says(r.detail)==='no')){await write(NO_CHILD+' Answered by an administrator.');running()}
  return NO_CHILD;
 }
 const line=LINES[said]+(adults?' '+ADULT:''),what=adults?said==='no'?'another adult':'another adult or a child':'a child',noted=text=>rows.some(r=>here(r)&&says(r.detail)===said&&r.detail.includes(text));
 // Every reason to refuse comes before anything is written, so that a wrong choice does not stay with the file. One exception:
 // "Yes, a child" about a picture that is saved already, or about a reference. Otherwise the next person could answer "No"
 // and never know. The question says that a "Yes" stays.
 const refuse=async reason=>{if((saved||!artwork)&&said!=='no'&&!noted(LINES[said]))await write(LINES[said]+' Answered by an administrator.');running();throw bad(reason+((saved||!artwork)&&now&&said!=='no'?' Your “Yes” was kept: it stays with this file.':''))};
 if(!artwork)await refuse('a picture that shows a child cannot be a reference. Choose another picture.');
 const {saysAI,declaresAI}=window.RoseImagePrepare;let ai=type==='ai'||saysAI(note);
 for(const f of files)ai||=await declaresAI(new Uint8Array(await f.arrayBuffer())).catch(()=>false);running();
 if(ai)await refuse('a picture of '+what+' must not be made or changed with AI. Choose a real photo.');
 if(!['photo','layout'].includes(type))await refuse('it shows '+what+', so record first how the picture was made. Only a real photo, or one that was only cropped or had text added, can be used.');
 const cropped=type==='layout'&&!rows.some(r=>r.detail.includes(CROPPED));
 if(cropped){
  const made=await askLayout(files[0],adults);running();if(!made)throw bad('the question whether it is a collage was not answered, so '+kept+' Press the button again and choose an answer.');
  if(made!=='cropped')await refuse('a collage that shows '+what+' cannot be used. Choose one single photo.');
 }
 // Kept for each campaign: others with this file must know it, and rejecting or taking down any of them counts.
 if(!noted(adults?ADULT:LINES[said])){await record(line+' Answered by an administrator.');running()}
 if(cropped){await record(line+' '+CROPPED+' Answered by an administrator.');running()}
 if(publicText===undefined)return LINES[said];
 // Confirmed before for this campaign, with this file, public text, type and answer to "Who is shown?", and since then no campaign with this file was taken
 // down or rejected. If that cannot be read, the question is asked.
 const about='Text '+(await sha(new Blob([publicText]))).slice(0,16)+', '+type+'.'+(people?' Who is shown: '+people+'.':''),given=rows.find(r=>here(r)&&[line,AGREED,about,'checksum '+hash].every(t=>r.detail.includes(t)));running();
 if(given){
  const uses=[...new Set([campaign,...rows.map(r=>r.campaign_id)].filter(Boolean))],parts=[];for(let i=0;i<uses.length;i+=100)parts.push(uses.slice(i,i+100));
  const ends=await Promise.all(parts.map(ids=>events(log,'select=created_at&event=in.('+ENDS+')&campaign_id=in.('+ids.join(',')+')&order=created_at.desc,id&limit=1'))).then(all=>all.flat(),e=>{running();if(e.stopped)throw e;return null});running();
  if(ends?.every(e=>Date.parse(given.created_at)>Date.parse(e.created_at)))return given.detail;
 }
 const no=words=>{running();throw bad(words+', so '+kept)};let text;
 if(adults){
  const kind={no:'adults',own:'adultsOwn',others:'adultsOthers'}[said],where=await askWritten(files[0],kind,type,publicText);if(!where)no('the permission of every person in it was not confirmed');running();text='“'+wording[kind](type)+'” Where it is kept: “'+where+'”.';
  if(said==='others'){const both=await askBoth(files[0]);if(!both)no('the question whether your own child is in it too was not answered');text+=' “'+wording[both]()+'”'}
 }else if(said==='own'){if(await askParent(files[0],type,publicText)!=='yes')no('no parent agreed that this photo of your child becomes public');text='“'+wording.own(type)+'”'}
 else{
  const where=await askWritten(files[0],'others',type,publicText);if(!where)no('the written permission for every other child was not confirmed');running();
  const both=await askBoth(files[0]);if(!both)no('the question whether your own child is in it too was not answered');text='“'+wording.others(type)+'” Where it is kept: “'+where+'”. “'+wording[both]()+'”';
 }
 running();return write(line+' '+AGREED+' Account '+account+', '+new Date().toISOString().slice(0,16)+'Z. '+about+' '+text);
}
// The activity log. events: rows, or an error. history: every line for one of these files, newest first; without it an earlier
// "child" could be missed, so nothing goes on. Lines about a child are read on their own, and all pages are read, so that many
// others cannot hide one. keep: adds one line and returns it.
async function events(log,query){const rows=await timed(log('rose_exec_events?'+query,'GET'));if(!Array.isArray(rows))throw Error('Unexpected log');return rows}
async function pages(log,query){
 const all=[],size=500;for(let n=0;n<40;n++){const some=await events(log,query+'&limit='+size+'&offset='+n*size);all.push(...some);if(some.length<size)return all}
 throw Error('Too many lines');
}
async function history(hashes,{log,bad,kept}){
 const mine=round;if(!log)return [];
 const lines=like=>pages(log,'select=id,detail,created_at,campaign_id&event=eq.'+ANSWER+'&detail=like.'+encodeURIComponent(like)+'&order=created_at.desc,id');
 const found=await Promise.all(hashes.flatMap(h=>[lines('*[Shows a child:*'+h+'*'),lines('*'+h+'*')])).catch(e=>{
  if(mine!==round)throw Error('Stopped');if(e.stopped)throw e;throw bad((e.status===401||/jwt|claim timestamp/i.test(e.message)?'the sign-in was no longer accepted, so ':'earlier answers about who is shown could not be read, so ')+kept+' Try again.')});
 return [...new Map(found.flat().filter(r=>typeof r?.detail==='string'&&hashes.some(h=>r.detail.includes(h))).map(r=>[r.id,r])).values()].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
}
async function keep(detail,{log,campaign=null,bad,kept}){
 const mine=round;if(log)await timed(log('rose_exec_events','POST',{campaign_id:campaign,event:ANSWER,detail})).catch(e=>{if(mine!==round)throw Error('Stopped');if(e.stopped)throw e;throw bad('your answer about who is shown could not be recorded, so '+kept+' Try again.')});
 return detail;
}
// After a rejection or a take-down: connects the campaign with its file, so that this also ends a permission given in another
// campaign. Only for campaigns without a line, such as older ones. It answers no question. read: gives the file. Returns
// whether the line exists; it never fails, except when the page was locked.
async function noteUse(read,{log,campaign}){
 const mine=round,options={log,campaign,bad:Error,kept:'nothing was changed.'};
 try{
  const hash=await sha(await timed(read())),rows=await history([hash],options).catch(e=>{if(e.stopped||mine!==round)throw e;return []});
  if(mine!==round)throw Error('Stopped');if(!rows.some(r=>r.campaign_id===campaign))await keep(USED+' File with checksum '+hash+'.',options);return true;
 }catch(e){if(e.stopped||mine!==round)throw e;return false}
}
// A saved likeness reference that is chosen for new artwork. The library and earlier answers count; nobody is asked.
async function mayRefer(path,{read,bad,log,...options}){
 const mine=round;if(!sums.has(path))await complete({path,size:NaN},read).catch(e=>{if(mine!==round||e.stopped)throw e;throw bad('its stored file could not be opened. Try again, or choose another reference.')});
 if(mine!==round)throw Error('Stopped');await library([sums.get(path)],{kept:'nothing was changed.',bad,...options});
 const rows=await history([sums.get(path)],{log,bad,kept:'nothing was changed.'});
 if(rows.some(r=>r.detail.includes(ADULT)))throw bad('someone said that it shows another adult. Choose another reference.');
 if(rows.some(r=>['own','others'].includes(says(r.detail))))throw bad('someone said that it shows a child. Choose another reference.');
}
// Waits for an answer, but not for ever. A later answer is ignored.
function timed(answer){let timer;return Promise.race([answer,new Promise((_,fail)=>{timer=setTimeout(()=>fail(Object.assign(Error('No answer'),{late:true})),waitMs)})]).finally(()=>clearTimeout(timer))}
// What the library knows about these files. Fails unless it allows every one it knows. children: artwork, where a photo that is
// marked "A child" and not set aside goes on to the question about it. adults: the same for one marked "Other people".
async function library(hashes,{send,direct=false,children=false,adults=false,bad,kept}){
 const mine=round,running=()=>{if(mine!==round)throw Error('Stopped')},again=' Try again in a minute; if this stays, tell the person who runs the website.',unknown='the Private Image Library could not be checked, so '+kept+again;
 const known=await timed(send('rose_private_image_lookup',{p_hashes:hashes})).catch(e=>{
  running();if(e.stopped)throw e;
  if(e.late)throw bad('the Private Image Library did not answer within '+waitMs/1000+' seconds, so '+kept+again);
  // The live website has no library yet. Only this very answer says so; anything else means: not checked.
  if(e.status===404&&e.code==='PGRST202'&&e.message.includes('public.rose_private_image_lookup(p_hashes)'))return [];
  throw bad(e.status===401||/jwt|claim timestamp/i.test(e.message)?'the sign-in was no longer accepted, so '+kept+' Try again.':unknown);
 });
 running();if(!Array.isArray(known)||known.some(r=>!hashes.includes(r?.sha256)||typeof r.status!=='string'))throw bad(unknown);
 if(known.some(r=>['deleted','deleting'].includes(r.status)))throw bad('it was deleted from the Private Image Library. '+(direct?'To use it, import it there again.':'Choose another picture.'));
 if(direct&&known.length)throw bad('it is in the Private Image Library. Make it a reference there, so that its permission is recorded.');
 if(known.some(r=>r.people_ok!==true&&!((children&&r.subject==='child'||adults&&r.subject==='other_people')&&['pending','accepted'].includes(r.status))))throw bad('the Private Image Library does not say that it shows only Amanda, so it might show a child or someone else. Choose another picture. If it shows only Amanda, mark it that way in the library first.'+(children?' If it shows a child, mark it “A child” there.':'')+(adults?' If it shows another adult and no child, mark it “Other people”.':''));
 return known;
}
window.RoseReferenceCheck=Object.freeze({matches,savedAI,decide,forget,mayUse,mayRefer,noteUse,answered,says,clearAnswer,NO_CHILD,shows:a=>['own','others'].includes(a)});
})();
