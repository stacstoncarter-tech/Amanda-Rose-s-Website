/* Standalone matching between captured products and recorded ShopMy links.
   Pure logic: no network, storage or UI. It never builds an affiliate URL and never
   contacts ShopMy, so a match means "evidence was recorded", not "verified live". */
(function(scope){'use strict';
const importer=typeof module!=='undefined'?require('./rose-product-import.js'):scope.RoseProductImport;
const TRACKING=/^(utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|ttclid|igshid|mc_cid|mc_eid)$/i;
const LIMIT=100;

function secureUrl(value){
  if(typeof value!=='string'||value.length>4096||/[\s\\]/.test(value.trim()))return null;
  try{const u=new URL(value.trim());return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u:null}catch{return null}
}
/* Retailer page identity. Unknown query parameters are kept: they may select a variant. */
function productUrl(value){
  const u=secureUrl(value);
  if(!u)return '';
  const query=[...u.searchParams].filter(([k])=>!TRACKING.test(k))
    .sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]<b[1]?-1:a[1]>b[1]?1:0);
  const search=new URLSearchParams(query).toString();
  return 'https://'+u.hostname.replace(/^www\./,'')+(u.pathname.replace(/\/+$/,'')||'/')+(search?'?'+search:'');
}
/* Affiliate links are compared exactly; only the URL parser's scheme/host casing applies. */
function affiliateUrl(value){
  const u=secureUrl(value);
  return u&&/^([a-z0-9-]+\.)?shopmy\.us$/.test(u.hostname)&&u.pathname.length>1?u.href:'';
}
/* null means unusable (wrong type or too long to compare without truncation). */
function label(value){
  if(value===undefined||value===null)return '';
  if(typeof value!=='string')return null;
  const s=value.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
  return s.length>LIMIT?null:s;
}
function identity(item,url){
  const brand=label(item.brand),name=label(item.name),variant=label(item.variant),page=productUrl(url);
  return page&&brand&&name&&variant!==null?{page,brand,name,variant,key:JSON.stringify([page,brand,name,variant])}:null;
}
function capture(data){
  let clean;
  try{clean=importer.normalize(data)}catch{return null}
  // The capture tool could not tell which variant was selected: do not guess.
  if(clean.warnings.some(w=>/variant could not be identified|Several products were found/i.test(w)))return null;
  const id=identity(data,clean.url);
  return id&&{id,product:{name:clean.name,brand:clean.brand,variant:typeof data.variant==='string'?data.variant.trim():'',url:clean.url,captured_at:clean.captured_at}};
}
function provenance(value){
  if(!value||typeof value!=='object')return null;
  const out={};
  for(const k of ['source','recorded_by','evidence']){
    if(typeof value[k]!=='string'||!value[k].trim())return null;
    out[k]=value[k].trim();
  }
  const at=typeof value.recorded_at==='string'?Date.parse(value.recorded_at):NaN;
  if(!Number.isFinite(at)||at>Date.now()+60000)return null;
  out.recorded_at=new Date(at).toISOString();
  return out;
}
const none=(status,reason)=>({status,reason});

function createIndex(captures,links){
  const products=new Map(),pages=new Map(),affiliates=new Map(),rejected=[];
  const add=(map,key,value)=>(map.get(key)||map.set(key,new Set()).get(key)).add(value);
  (captures||[]).forEach((data,index)=>{
    const c=capture(data);
    if(!c){rejected.push({type:'capture',index,reason:'incomplete or unsafe capture'});return}
    add(pages,c.id.page,c.id.key);
    const seen=products.get(c.id.key);
    if(!seen||c.product.captured_at>seen.product.captured_at)products.set(c.id.key,c);
  });
  const records=new Map();
  (links||[]).forEach((record,index)=>{
    const url=affiliateUrl(record?.affiliate_url);
    const id=record&&identity(record,record.product_url),proof=provenance(record?.provenance);
    // Every claim on a link counts towards conflicts, even one too weak to match on.
    if(url)add(affiliates,url,id?id.key:'unidentified:'+index);
    if(id)add(pages,id.page,id.key);
    if(!url||!id||!proof){rejected.push({type:'link',index,reason:!url?'not a ShopMy HTTPS link':!id?'incomplete product identity':'missing provenance'});return}
    const list=records.get(id.key)||records.set(id.key,new Map()).get(id.key);
    const found=list.get(url)||list.set(url,[]).get(url);
    if(!found.some(p=>JSON.stringify(p)===JSON.stringify(proof)))found.push(proof);
  });

  function resolve(key){
    const c=products.get(key),list=records.get(key);
    if(pages.get(c.id.page).size>1)return none('conflict','the same product page carries different product identities');
    if(!list)return none('no_match','no recorded link for this exact product, brand, variant and page');
    if(list.size>1)return none('ambiguous','more than one affiliate link is recorded for this product');
    const [url,proof]=[...list][0];
    if(affiliates.get(url).size>1)return none('conflict','this affiliate link is recorded for more than one product');
    return {status:'matched',affiliate_url:url,product:{...c.product},provenance:proof.map(p=>({...p})),verification:'recorded_evidence_only'};
  }
  return {
    rejected,
    linkFor(data){
      const c=capture(data);
      if(!c)return none('incomplete','incomplete or unsafe capture');
      return products.has(c.id.key)?resolve(c.id.key):none('no_match','product is not in the captured set');
    },
    productFor(link){
      const url=affiliateUrl(link);
      if(!url)return none('invalid','not a ShopMy HTTPS link');
      const keys=affiliates.get(url);
      if(!keys)return none('no_match','link has not been recorded');
      if(keys.size>1)return none('conflict','this affiliate link is recorded for more than one product');
      const key=[...keys][0];
      if(!records.get(key)?.has(url))return none('no_match','link has no usable provenance');
      return products.has(key)?resolve(key):none('no_match','no captured product has this exact identity');
    }
  };
}
const api={createIndex,productUrl,affiliateUrl};scope.RoseAffiliateMatch=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
