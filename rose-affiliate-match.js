/* Standalone two-way matching between captured products and recorded ShopMy links.
   Pure logic: no network, storage or UI. It never builds an affiliate URL and never contacts
   ShopMy, so "matched" means "evidence was recorded for exactly this product", not "verified live".
   Rule throughout: whatever cannot be told apart, or is not stated, gives no link. */
(function(scope){'use strict';
const importer=typeof module!=='undefined'?require('./rose-product-import.js'):scope.RoseProductImport;
if(!importer)throw Error('Load rose-product-import.js before rose-affiliate-match.js.');
// Click and campaign identifiers only. Any other parameter may select a variant, so it is kept.
const TRACKING=/^(utm_[a-z0-9_]+|fbclid|gclid|gbraid|wbraid|gad_source|gad_campaignid|srsltid|dclid|msclkid|ttclid|twclid|igshid|mc_cid|mc_eid|_ga|_gl)$/i;
// The capture tool cuts names and brands at 100 characters, so a value that long may be incomplete.
const CUT=100;
const PLACEHOLDER=/^(unknown|undefined|null|none|n\/?a|tbd)$/;
// The database publication rule, limited to printable ASCII without a backslash.
const SHOPMY=/^https:\/\/([a-z0-9-]+\.)?shopmy\.us\/[\x21-\x5b\x5d-\x7e]+$/i;

function secureUrl(value){
  if(typeof value!=='string'||value.length>4096||/[\s\\\p{Cc}\p{Cs}\ufffd]/u.test(value.trim()))return null;
  try{const u=new URL(value.trim());return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u:null}catch{return null}
}
// Equivalent percent-encodings become one spelling; nothing that changes the address is decoded.
const encoding=s=>s.replace(/%[0-9a-f]{2}/gi,m=>{const c=String.fromCharCode(parseInt(m.slice(1),16));return /[a-z0-9._~-]/i.test(c)?c:m.toUpperCase()});
/* Parameters without tracking, ordered by name. Repeated names keep their order. null: undecodable. */
function query(u){
  try{decodeURIComponent(u.search.replace(/\+/g,' '))}catch{return null}
  const kept=[...u.searchParams].filter(([k])=>!TRACKING.test(k)).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  return new URLSearchParams(kept).toString();
}
/* Retailer page identity. A #fragment is kept too: some shops select the variant there. */
function productUrl(value){
  const u=secureUrl(value),search=u&&query(u);
  if(!u||search===null||/(^|\.)shopmy\.us\.?$/.test(u.hostname))return '';
  const hash=encoding(u.hash.replace(/:~:.*$/,''));
  return 'https://'+u.hostname.replace(/^www\./,'')+(encoding(u.pathname).replace(/\/$/,'')||'/')+(search?'?'+search:'')+(hash.length>1?hash:'');
}
/* Checked as written, like the database does, so nothing is repaired into a ShopMy link. */
function affiliateUrl(value){
  const u=typeof value==='string'&&SHOPMY.test(value)?secureUrl(value):null;
  return u&&u.pathname.length>1&&query(u)!==null?u.href:'';
}
/* Loose key used only to detect one link claimed twice: host prefix, http, port, trailing slash,
   tracking and fragment are ignored. It can block a match but never create one. */
function claimKey(value){
  try{
    const u=new URL(value);
    if(!/(^|\.)shopmy\.us\.?$/.test(u.hostname))return '';
    return encoding(u.pathname).replace(/\/+$/,'')+'?'+(query(u)??u.search);
  }catch{return ''}
}
/* A link may carry its own destination. If it does, it has to be this product page. */
function leadsElsewhere(url,page){
  const u=new URL(url);
  const plain=s=>{for(let i=0;i<3;i++)try{s=decodeURIComponent(s)}catch{break}return s};
  const address=/(https?:|^\s*)\/\//i;
  return address.test(plain(u.pathname).slice(1))||[...u.searchParams].some(([k,v])=>address.test(plain(k))||address.test(plain(v))&&productUrl(v)!==page);
}
/* '' means not stated, null means unusable. Only case and spacing are ignored. */
function label(value){
  if(value===undefined||value===null)return '';
  if(typeof value!=='string'||/\p{Cs}/u.test(value))return null;
  const s=value.normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase();
  if(!s)return '';
  return value.trim().length>=CUT||s.length>=CUT||!/[\p{L}\p{N}]/u.test(s)||PLACEHOLDER.test(s)?null:s;
}
/* The variant must be stated, selected by the page's own ?variant= value (as the capture tool reads
   it), or the product explicitly declared to have only one. A missing variant is never assumed. */
function identity(item,url){
  const page=productUrl(url),brand=label(item.brand),name=label(item.name),variant=label(item.variant);
  if(!page)return {reason:'unusable product page address'};
  if(!brand||!name)return {reason:'brand or name is missing, unusable or possibly cut off'};
  const picked=new URL(page).searchParams.getAll('variant'),single=item.single_variant===true;
  if(variant===null||picked.length>1||variant&&single)return {reason:'variant is unusable or contradictory'};
  const basis=variant?'stated':picked[0]?'page_address':single?'single_variant':'';
  if(!basis)return {reason:'variant is not stated'};
  return {page,brand,name,variant,basis,key:JSON.stringify([page,brand,name,variant])};
}
function capture(data){
  let clean;
  try{clean=importer.normalize(data)}catch{return {reason:'not a valid product capture'}}
  // Read the original list: normalize keeps only the first ten warnings.
  if(Array.isArray(data.warnings)&&data.warnings.some(w=>typeof w==='string'&&/variant could not be identified|Several products were found/i.test(w)))return {reason:'the capture could not tell which product or variant was selected'};
  const id=identity(data,clean.url);
  return id.key?{id,product:{name:clean.name,brand:clean.brand,variant:id.variant?data.variant.trim():'',variant_basis:id.basis,url:clean.url,captured_at:clean.captured_at}}:id;
}
function provenance(value){
  if(!value||typeof value!=='object')return null;
  const out={};
  for(const k of ['source','recorded_by','evidence']){
    if(typeof value[k]!=='string'||!/[\p{L}\p{N}]/u.test(value[k]))return null;
    out[k]=value[k].trim();
  }
  // Same thresholds as the database's attribution evidence.
  const shown=out.evidence.replace(/[\s\p{Cf}]+/gu,' ').trim();
  if(shown.length<20||shown.replace(/[^\p{L}\p{N}]/gu,'').length<10||out.evidence.length>1500)return null;
  const at=value.recorded_at,day=typeof at==='string'&&/^(\d{4}-\d\d-\d\d)T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.exec(at)?.[1];
  const time=day?Date.parse(at):NaN,start=day?Date.parse(day+'T00:00:00Z'):NaN;
  if(!Number.isFinite(time)||!Number.isFinite(start)||new Date(start).toISOString().slice(0,10)!==day||time>Date.now()+60000)return null;
  out.recorded_at=new Date(time).toISOString();
  return out;
}
const none=(status,reason)=>({status,reason});
const text=v=>JSON.stringify(v);
const newer=(a,b)=>a.captured_at!==b.captured_at?a.captured_at>b.captured_at:text(a)<text(b);

function createIndex(captures,links){
  const products=new Map(),pages=new Map(),claims=new Map(),records=new Map(),rejected=[];
  const at=(map,key,Type)=>map.get(key)||map.set(key,new Type()).get(key);
  const list=(value,type)=>{
    if(Array.isArray(value))return Array.from(value);
    if(value!==undefined&&value!==null)rejected.push({type,index:-1,reason:'not a list'});
    return [];
  };
  list(captures,'capture').forEach((data,index)=>{
    const c=capture(data);
    if(!c.id){rejected.push({type:'capture',index,reason:c.reason});return}
    at(pages,c.id.page,Map).set(c.id.key,c.id);
    const seen=products.get(c.id.key);
    if(!seen||newer(c.product,seen.product))products.set(c.id.key,c);
  });
  list(links,'link').forEach((record,index)=>{
    const item=record&&typeof record==='object'?record:{};
    const url=affiliateUrl(item.affiliate_url),claim=claimKey(item.affiliate_url),id=identity(item,item.product_url),proof=provenance(item.provenance);
    // Every claim on a link counts towards conflicts, even one too weak to match on.
    if(claim)at(claims,claim,Set).add(id.key||'unidentified:'+index);
    if(id.key)at(pages,id.page,Map).set(id.key,id);
    const reason=!url?'not a ShopMy HTTPS link':id.reason||(leadsElsewhere(url,id.page)?'the link names a different destination':!proof?'missing or unusable provenance':'');
    if(reason){rejected.push({type:'link',index,reason});return}
    at(at(records,id.key,Map),url,Map).set(text(proof),proof);
  });
  // Stated variants may share a plain page. If the address itself has a selection, it is one variant only.
  const mixed=new Set();
  for(const [page,ids] of pages){
    if(ids.size<2)continue;
    const all=[...ids.values()],first=all[0];
    if(/[?#]/.test(page)||all.some(i=>!i.variant||i.brand!==first.brand||i.name!==first.name))mixed.add(page);
  }

  function resolve(key){
    const c=products.get(key),found=records.get(key);
    if(mixed.has(c.id.page))return none('conflict','the same product page carries different product identities');
    if(!found)return none('no_match','no recorded link for this exact product, brand, variant and page');
    if(found.size>1)return none('ambiguous','more than one affiliate link is recorded for this product');
    const [url,proofs]=[...found][0];
    if(claims.get(claimKey(url)).size>1)return none('conflict','this affiliate link is recorded for more than one product');
    return {status:'matched',affiliate_url:url,product:{...c.product},provenance:[...proofs].sort((a,b)=>a[0]<b[0]?-1:1).map(([,p])=>({...p})),verification:'recorded_evidence_only'};
  }
  // Which product each exact recorded link belongs to. Shared links are caught by claims first.
  const owners=new Map();
  for(const [key,found] of records)for(const url of found.keys())owners.set(url,key);
  return {
    rejected,
    linkFor(data){
      const c=capture(data);
      if(!c.id)return none('incomplete',c.reason);
      return products.has(c.id.key)?resolve(c.id.key):none('no_match','product is not in the captured set');
    },
    productFor(link){
      const url=affiliateUrl(link);
      if(!url)return none('invalid','not a ShopMy HTTPS link');
      if(claims.get(claimKey(url))?.size>1)return none('conflict','this affiliate link is recorded for more than one product');
      const key=owners.get(url);
      if(key===undefined)return none('no_match','no usable record of this exact link');
      return products.has(key)?resolve(key):none('no_match','no captured product has this exact identity');
    }
  };
}

/* Earlier links of ONE saved product, for a person to decide on. Unlike createIndex this never answers
   "matched": it only says how sure the page can be and what has to be checked. */
// The database rule for a ShopMy link. Wider than affiliateUrl, because a pasted link only has to pass this.
const saveable=value=>typeof value==='string'&&value.length<=4096&&/^https:\/\/([a-z0-9-]+\.)?shopmy\.us\/\S+$/i.test(value);
// Two spellings of one link count as the same link when looking for other products that use it.
const sameLink=(a,b)=>a===b||claimKey(a)!==''&&claimKey(a)===claimKey(b);
const elsewhere=(url,page)=>{try{return leadsElsewhere(url,productUrl(page))}catch{return true}};
const plainText=v=>String(v??'').normalize('NFC').replace(/\s+/g,' ').trim();
/* Which saved details differ, in plain words. Price, category and dates say nothing about color or size. */
function changes(now,then){
  const a=now||{},b=then||{},out=[],page=o=>productUrl(o.url)||plainText(o.url);
  if(page(a)!==page(b))out.push('shop address');
  for(const [k,word] of [['name','name'],['image','picture'],['description','description']])if(plainText(a[k])!==plainText(b[k]))out.push(word);
  const ca=a.catalog||{},cb=b.catalog||{};
  if(plainText(ca.brand)!==plainText(cb.brand))out.push('brand');
  if([...new Set([...Object.keys(ca),...Object.keys(cb)])].some(k=>/colou?r|size|variant/i.test(k)&&text(ca[k]??null)!==text(cb[k]??null)))out.push('color or size');
  return out;
}
/* reviews: every combined review of this product's campaign, {url,decision,at,live}, newest first or not.
   status: 'same' (one link, nothing changed), 'possible' (one link, something to check), 'several', 'none'. */
function earlierLinks(product,reviews){
  const byLink=new Map();
  for(const v of [...(reviews||[])].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))){
    if(!saveable(v.url))continue;
    const seen=byLink.get(v.url);
    // Only an approval offers a link. A rejection after it is told to the person.
    if(!seen)byLink.set(v.url,v.decision==='approved'?{url:v.url,at:v.at,rejected:false,changed:changes(product,v.live)}:{url:v.url,rejected:true});
    else if(!seen.at&&v.decision==='approved')Object.assign(seen,{at:v.at,changed:changes(product,v.live)});
  }
  // A later review with another link means that this one was replaced.
  const links=[...byLink.values()].filter(l=>l.at).map(l=>({...l,replaced:(reviews||[]).some(v=>v.url&&Date.parse(v.at)>Date.parse(l.at)&&!sameLink(v.url,l.url))}));
  return {links,status:!links.length?'none':links.length>1?'several':links[0].changed.length||links[0].rejected||links[0].replaced?'possible':'same'};
}
const api={createIndex,productUrl,affiliateUrl,saveable,sameLink,elsewhere,earlierLinks};scope.RoseAffiliateMatch=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
