// Reads the public details of one product page for a signed-in administrator.
// Everything is in this file on purpose: there is no build step and Vercel bundles it as it is.
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';

// The same public settings as rose-supabase.js. The key is publishable, not a secret.
export const SUPABASE={url:'https://ufymqixqdtoaoljfnrca.supabase.co',key:'sb_publishable_KyAMi2o_UiAP42k39pEgaQ_o3HXriKI'};
const LIMITS={total:9000,auth:4000,page:6500,redirects:5,bytes:3000000,url:4096,perMinute:30};
// Stores supported before any store was accepted. They only keep their old brand fallback.
const firstStores=['amazon.com','amzn.to','fashionnova.com','target.com','ulta.com','sephora.com','walmart.com','aerie.com','ae.com','halara.com'];
const MANUAL=' Capture it from your browser, or fill in the details by hand.';

class PreviewError extends Error{constructor(code,message,status=422){super(message);this.code=code;this.status=status}}
const fail=(code,message,status)=>{throw new PreviewError(code,message,status)};

/* ---------- Addresses ---------- */
const reserved4=new net.BlockList(),reserved6=new net.BlockList(),global6=new net.BlockList();
for(const range of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','168.63.129.16/32','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.31.196.0/24','192.52.193.0/24','192.88.99.0/24','192.168.0.0/16','192.175.48.0/24','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/4','240.0.0.0/4']){const [a,bits]=range.split('/');reserved4.addSubnet(a,Number(bits),'ipv4')}
// Only 2000::/3 is public unicast. That alone leaves out loopback, mapped, NAT64, local and multicast.
global6.addSubnet('2000::',3,'ipv6');
// Teredo, ORCHID and benchmarking; documentation; 6to4; AS112.
for(const [a,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['2620:4f:8000::',48],['3fff::',20]])reserved6.addSubnet(a,bits,'ipv6');
export function publicAddress(address){
 const family=net.isIP(address);
 if(family===4)return !reserved4.check(address,'ipv4');
 return family===6&&!address.includes('%')&&global6.check(address,'ipv6')&&!reserved6.check(address,'ipv6');
}
const localNames=/(^|\.)(localhost|localdomain|local|internal|intranet|private|corp|home|lan|arpa|onion|invalid)$/;
// The URL parser already turns decimal, octal, hex and short IPv4 notations into dotted form.
export function safeUrl(raw,base){
 let url;try{url=new URL(raw,base)}catch{return null}
 const host=url.hostname.toLowerCase();
 if(url.protocol!=='https:'||url.username||url.password||url.port)return null;
 if(host.startsWith('[')||net.isIP(host)||!/^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(host)||host.length>253||localNames.test(host))return null;
 return url;
}
const resolveAll=host=>dns.promises.lookup(host,{all:true,verbatim:true}).then(found=>found.map(f=>f.address));

/* ---------- Fetching ---------- */
const withDeadline=(promise,signal)=>new Promise((resolve,reject)=>{
 const stop=()=>reject(signal.reason);
 if(signal.aborted)return stop();
 signal.addEventListener('abort',stop,{once:true});
 promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',stop));
});
async function checkedAddresses(host,net_,signal){
 let found;
 try{found=await withDeadline(net_.resolve(host),signal)}
 catch(e){if(signal.aborted)throw e;fail('not_found','This store address could not be found. Check the link.'+MANUAL)}
 if(!found.length)fail('not_found','This store address could not be found. Check the link.'+MANUAL);
 if(!found.every(publicAddress))fail('unsafe','This link does not lead to a public store website, so it was not opened.',400);
 return [...found.filter(net.isIPv4),...found.filter(net.isIPv6)].slice(0,3);
}
// Connects to the checked IP address itself, so no second DNS lookup can change the destination.
// The certificate is still verified against the store's host name.
function open(url,address,net_,signal){
 return new Promise((resolve,reject)=>{
  const req=https.request({...net_.dial(address),ca:net_.ca,servername:url.hostname,rejectUnauthorized:true,agent:false,maxHeaderSize:65536,signal,method:'GET',path:url.pathname+url.search,
   headers:{Host:url.hostname,'User-Agent':'Mozilla/5.0',Accept:'text/html','Accept-Encoding':'gzip, deflate, br'}},resolve);
  req.on('error',reject);req.end();
 });
}
const decoders={gzip:zlib.createGunzip,'x-gzip':zlib.createGunzip,deflate:zlib.createInflate,br:zlib.createBrotliDecompress};
function readBody(res,signal){
 const encoding=String(res.headers['content-encoding']||'identity').trim().toLowerCase();
 if(encoding!=='identity'&&!Object.hasOwn(decoders,encoding)){res.destroy();fail('unreadable','This store page could not be read.'+MANUAL)}
 return new Promise((resolve,reject)=>{
  const body=encoding==='identity'?res:decoders[encoding]();
  const chunks=[];let size=0,raw=0;
  const end=(settle,value)=>{signal.removeEventListener('abort',aborted);settle(value);res.destroy();body.destroy()};
  const aborted=()=>end(reject,signal.reason);
  // The limit counts bytes after decompression. A longer page is cut off, never read further.
  const done=()=>end(resolve,Buffer.concat(chunks).subarray(0,LIMITS.bytes));
  signal.addEventListener('abort',aborted,{once:true});
  res.on('error',e=>end(reject,e));res.on('aborted',()=>end(reject,Error('Connection closed early')));
  body.on('data',chunk=>{chunks.push(chunk);size+=chunk.length;if(size>=LIMITS.bytes)done()});
  body.on('end',done);
  if(body!==res){
   body.on('error',e=>end(reject,e));
   res.on('data',chunk=>{raw+=chunk.length;if(raw>LIMITS.bytes)end(reject,Error('Too much data'))});
   res.pipe(body);
  }
 });
}
function decodeText(bytes,type){
 const label=/charset\s*=\s*"?([\w-]+)/i.exec(type)?.[1]||'utf-8';
 try{return new TextDecoder(label).decode(bytes)}catch{return new TextDecoder().decode(bytes)}
}
export async function fetchPage(start,net_,signal){
 let url=start;
 for(let hop=0;;hop++){
  const addresses=await checkedAddresses(url.hostname,net_,signal);
  let res,problem;
  for(const address of addresses){try{res=await open(url,address,net_,signal);break}catch(e){if(signal.aborted)throw e;problem=e}}
  if(!res)throw problem;
  const status=res.statusCode;
  if([301,302,303,307,308].includes(status)&&res.headers.location){
   res.destroy();
   if(hop>=LIMITS.redirects)fail('redirects','This link redirects too many times.'+MANUAL);
   url=safeUrl(res.headers.location,url)||fail('unsafe','This link redirects to an address that is not a secure public website, so it was not opened. Paste the link of the product page itself, or fill in the details by hand.');
   continue;
  }
  if(status===404||status===410){res.destroy();fail('missing_page','The store says this product page does not exist. Check the link.'+MANUAL)}
  if(status<200||status>299){res.destroy();fail('blocked','The store did not allow its page to be read automatically.'+MANUAL)}
  const type=String(res.headers['content-type']||'');
  if(!/^text\/html\s*(;|$)/i.test(type)){res.destroy();fail('not_html','This link is not a normal web page.'+MANUAL)}
  return {url,html:decodeText(await readBody(res,signal),type)};
 }
}

/* ---------- Reading the page. Everything in it is untrusted; the scan is linear in its length. ---------- */
const named={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '};
const decode=s=>String(s).replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|quot|apos|lt|gt|nbsp));/gi,(all,dec,hex,name)=>{
 if(name)return named[name.toLowerCase()];
 const code=dec?Number(dec):parseInt(hex,16);
 return code>0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):all;
});
const text=(v,max)=>typeof v==='string'?decode(v.slice(0,20000)).replace(/<[^<>]*>/g,' ').replace(/[\s\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max):'';
export function scan(html){
 const tags=[],scripts=[];let title='',at=0;
 const find=(re,from)=>{re.lastIndex=from;return re.exec(html)};
 while((at=html.indexOf('<',at))>=0){
  if(html.startsWith('<!--',at)){const end=html.indexOf('-->',at+4);if(end<0)break;at=end+3;continue}
  const open_=find(/<([a-z][a-z0-9-]*)/iy,at);
  if(!open_){at++;continue}
  const name=open_[1].toLowerCase(),attrs={};let i=at+open_[0].length,closed=false;
  while(i<html.length){
   i+=find(/[\s/]*/y,i)[0].length;
   if(html[i]==='>'){i++;closed=true;break}
   const key=find(/[^\s/>=]+/y,i);if(!key){i++;continue}
   i+=key[0].length;let value='';
   const equals=find(/\s*=\s*/y,i);
   if(equals){
    i+=equals[0].length;const quote=html[i];
    if(quote==='"'||quote==="'"){const end=html.indexOf(quote,i+1);if(end<0){i=html.length;break}value=html.slice(i+1,end);i=end+1}
    else{value=find(/[^\s>]*/y,i)[0];i+=value.length}
   }
   const k=key[0].toLowerCase();if(!Object.hasOwn(attrs,k))attrs[k]=value;
  }
  if(!closed)break;
  at=i;
  if(['meta','img','link'].includes(name)&&tags.length<20000)tags.push({name,attrs});
  if(['script','style','title','textarea','template'].includes(name)){
   const end=find(new RegExp('</'+name,'gi'),at);if(!end)break;
   if(name==='script'&&/^\s*application\/ld\+json/i.test(attrs.type||''))scripts.push(html.slice(at,end.index));
   if(name==='title'&&!title)title=text(html.slice(at,end.index),200);
   at=end.index+2;
  }
 }
 return {tags,scripts,title};
}
const isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const list=v=>[].concat(v??[]).filter(isObject);
const types=v=>[].concat(v?.['@type']||[]).map(t=>String(t).split(/[/#]/).pop().toLowerCase());
function structured(scripts){
 const products=[],groups=[],organizations=[];let visited=0;
 const walk=(v,depth)=>{
  if(!v||typeof v!=='object'||depth>10||++visited>5000)return;
  if(Array.isArray(v)){for(const x of v)walk(x,depth+1);return}
  const t=types(v);
  if(t.includes('product'))products.push(v);
  if(t.includes('productgroup'))groups.push(v);
  if(t.includes('organization')||t.includes('brand'))organizations.push(v);
  walk(v['@graph'],depth+1);walk(v.mainEntity,depth+1);
 };
 for(const script of scripts)try{walk(JSON.parse(script.trim()),0)}catch{}
 return {products,groups,organizations};
}
function imageUrl(v,base,depth=0){
 if(!v||depth>5)return '';
 if(Array.isArray(v)){for(const x of v.slice(0,50)){const u=imageUrl(x,base,depth+1);if(u)return u}return ''}
 if(typeof v==='object')return imageUrl(v.url,base,depth+1)||imageUrl(v.contentUrl,base,depth+1);
 if(typeof v!=='string'||!v.trim()||v.length>4096)return '';
 return safeUrl(decode(v.trim()),base)?.href||'';
}
// A price counts only when amount and currency are both stated and there is no range.
function exactPrice(price,currency){
 price=String(price??'').trim();currency=String(currency??'').trim().toUpperCase();
 return /^\d{1,8}(\.\d{1,2})?$/.test(price)&&Number(price)>0&&/^[A-Z]{3}$/.test(currency)?{price,currency}:null;
}
const agreed=prices=>prices.length&&prices.every(p=>p&&Number(p.price)===Number(prices[0].price)&&p.currency===prices[0].currency)?prices[0]:null;
function offerPrice(o,currency,depth=0){
 if(depth>3)return null;
 currency=o.priceCurrency||currency;
 if(o.lowPrice!=null||o.highPrice!=null||types(o).includes('aggregateoffer')){
  if(o.lowPrice!=null&&o.highPrice!=null)return Number(o.lowPrice)===Number(o.highPrice)?exactPrice(o.lowPrice,currency):null;
  const inner=list(o.offers);return o.lowPrice==null&&o.highPrice==null?agreed(inner.map(x=>offerPrice(x,currency,depth+1))):null;
 }
 if(o.price!=null&&o.price!=='')return exactPrice(o.price,currency);
 const specs=list(o.priceSpecification);
 return specs.length===1?exactPrice(specs[0].price,specs[0].priceCurrency||currency):null;
}
function logoFromTags(tags,base){
 let best={url:'',score:-1};
 for(const {attrs:a} of tags){
  const hint=[a.alt,a.class,a.id,a.property,a.name,a.itemprop].filter(Boolean).join(' ').toLowerCase();
  if(!/logo|wordmark/.test(hint)||(a.rel||'').includes('icon'))continue;
  const url=imageUrl(a.content||a.src||a['data-src']||a.href,base);
  if(!/\.(svg|png|webp|jpg|jpeg)(\?|$)/i.test(url))continue;
  const score=(hint.includes('wordmark')?5:0)+(hint.includes('header')?3:0)+(hint.includes('brand')?2:0);
  if(score>best.score)best={url,score};
 }
 return best.url;
}
const bareHost=u=>u.hostname.toLowerCase().replace(/^www\./,'');
const tracking=/^(utm_\w+|gclid|gbraid|wbraid|fbclid|msclkid|ttclid|dclid|yclid|irclickid|irgwc|cjevent|cjdata|ranmid|raneaid|ransiteid|awc|sscid|clickid|affiliate|affiliate_id|aff_id|aff_sub\d?|subid\d?|tag|linkcode|ascsubtag|mc_cid|mc_eid|srsltid)$/i;
// Only for reference and duplicate checks. The link the person pasted is never changed.
function cleanAddress(tags,page){
 const canonical=tags.find(t=>t.name==='link'&&/(^|\s)canonical(\s|$)/i.test(t.attrs.rel||''))?.attrs.href;
 const stated=canonical&&safeUrl(decode(canonical),page);
 if(stated&&bareHost(stated)===bareHost(page)&&stated.pathname!=='/'){stated.hash='';return stated.href}
 const clean=new URL(page);clean.hash='';
 for(const key of [...clean.searchParams.keys()])if(tracking.test(key))clean.searchParams.delete(key);
 return clean.href;
}
const challenge=/access (to this page has been )?denied|just a moment|attention required|robot check|are you (a )?(robot|human)|pardon our interruption|verify (that )?you are (a )?human|security check|captcha|request blocked|unusual traffic/i;
export function extract(html,page){
 const {tags,scripts,title}=scan(html),{products,groups,organizations}=structured(scripts);
 const meta=(...keys)=>{for(const key of keys)for(const t of tags)if(t.name==='meta'&&(t.attrs.property||t.attrs.name||'').toLowerCase()===key&&t.attrs.content?.trim())return t.attrs.content;return ''};
 const path=u=>u.pathname.replace(/\/$/,''),clean=cleanAddress(tags,page);
 const here=v=>{if(typeof v!=='string'||!v)return false;const u=safeUrl(v,page);return !!u&&bareHost(u)===bareHost(page)&&[path(page),path(new URL(clean))].includes(path(u))};
 const wanted=page.searchParams.get('variant');
 const variantOf=v=>{try{return new URL(v,page).searchParams.get('variant')}catch{return null}};
 const chosen=x=>!!wanted&&[x.url,...list(x.offers).map(o=>o.url)].some(u=>typeof u==='string'&&variantOf(u)===wanted);
 const group=groups.find(g=>here(g.url))||(groups.length===1&&!products.length?groups[0]:null);
 const matching=products.filter(p=>here(p.url));
 const certain=group||matching.find(chosen)||(matching.length===1||matching.length&&!wanted?matching[0]:null)||(products.length===1&&!products[0].url?products[0]:null);
 const product=certain||products[0]||groups[0];
 const nameTag=meta('og:title','twitter:title');
 if(!product&&challenge.test(title+' '+nameTag))fail('blocked','The store showed a security check instead of the product.'+MANUAL);
 const variants=group?list(group.hasVariant):[],picked=variants.filter(chosen),variant=picked.length===1?picked[0]:null;
 const metaPrice=()=>exactPrice(meta('product:price:amount','og:price:amount'),meta('product:price:currency','og:price:currency'));
 const priceOf=p=>{
  const offers=list(p.offers),mine=wanted?offers.filter(o=>typeof o.url==='string'&&variantOf(o.url)===wanted):[];
  if(wanted&&!mine.length&&offers.some(o=>typeof o.url==='string'&&variantOf(o.url)))return null;
  return agreed((mine.length?mine:offers).map(o=>offerPrice(o,meta('product:price:currency','og:price:currency'))));
 };
 let price=null;
 if(variants.length){if(!wanted||picked.length)price=agreed((picked.length?picked:variants).map(priceOf))}
 else if(certain)price=list(certain.offers).length?priceOf(certain):metaPrice();
 else if(!product)price=metaPrice();
 const brandValue=[].concat(variant?.brand||product?.brand||[])[0];
 const brand=text(typeof brandValue==='string'?brandValue:brandValue?.name,100)||text(meta('product:brand','og:brand'),100);
 const warnings=[];
 if(product&&!certain)warnings.push('The store did not mark clearly which product this page is about. Check that these details describe the right one.');
 return {
  name:text(variant?.name,100)||text(product?.name,100)||text(nameTag,100),
  description:text(variant?.description,350)||text(product?.description,350)||text(meta('og:description','description'),350),
  image:imageUrl(variant?.image,page)||imageUrl(product?.image,page)||imageUrl(meta('og:image','og:image:secure_url'),page)||imageUrl(meta('twitter:image'),page),
  brand_logo:imageUrl(organizations.find(o=>o.logo)?.logo,page)||imageUrl(brandValue?.logo,page)||logoFromTags(tags,page),
  brand,price:price?.price||'',currency:price?.currency||'',product_url:clean,warnings};
}

/* ---------- Who may ask ---------- */
// The same two checks as rose-admin-session.js: a valid sign-in, and a row in shop_admins.
export async function requireAdmin(req,ask=fetch){
 const token=/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(String(req.headers?.authorization||''))?.[1];
 if(!token||token.length>8192)fail('sign_in','Please sign in as an administrator first.',401);
 const signal=AbortSignal.timeout(LIMITS.auth);
 const get=async path=>{
  let r,d;
  try{r=await ask(SUPABASE.url+path,{signal,redirect:'error',headers:{apikey:SUPABASE.key,Authorization:'Bearer '+token}});d=await r.json().catch(()=>null)}
  catch{fail('sign_in_unavailable','Your sign-in could not be checked just now. Please try again.',503)}
  if([401,403].includes(r.status))fail('sign_in','Your sign-in has expired. Please sign in again.',401);
  if(!r.ok)fail('sign_in_unavailable','Your sign-in could not be checked just now. Please try again.',503);
  return d;
 };
 const me=await get('/auth/v1/user');
 if(typeof me?.id!=='string'||!me.id)fail('sign_in_unavailable','Your sign-in could not be checked just now. Please try again.',503);
 const admins=await get('/rest/v1/shop_admins?select=user_id&user_id=eq.'+encodeURIComponent(me.id)+'&limit=1');
 if(!Array.isArray(admins)||admins[0]?.user_id!==me.id)fail('not_admin','Administrator access required.',403);
 return me.id;
}

/* ---------- The function ---------- */
const labels={name:'title',brand:'brand',price:'price',image:'image',description:'description'};
export function createHandler({admin=requireAdmin,resolve=resolveAll,dial=address=>({host:address,port:443}),ca,limits={}}={}){
 const time={...LIMITS,...limits},recent=new Map();
 // Per running copy of the function: a brake against runaway use, not an exact quota.
 const allow=id=>{const now=Date.now(),calls=(recent.get(id)||[]).filter(t=>now-t<60000);if(calls.length>=time.perMinute)return false;calls.push(now);recent.set(id,calls);return true};
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  const started=Date.now();
  try{
   const who=await admin(req);
   if(!allow(who))fail('busy','Too many products at once. Wait a minute and try again.',429);
   const input=String(req.body?.url||'').trim();
   const url=input.length<=LIMITS.url&&safeUrl(input);
   if(!url)fail('invalid_url','Paste the full https:// link of a product page on a public store website.',400);
   // American Eagle's image address follows from its product number, even when the page is refused.
   const ae=/(^|\.)ae\.com$/i.test(url.hostname)&&url.pathname.match(/\/(\d{4}_\d{4}_\d{3})(?:\/|$)/);
   const fallbackImage=ae?'https://s7d2.scene7.com/is/image/aeo/'+ae[1]+'_of?$pdp-mdg-opt$&fmt=webp':'';
   const signal=AbortSignal.timeout(Math.max(1,Math.min(time.page,time.total-(Date.now()-started))));
   let found,problem;
   try{const page=await fetchPage(url,{resolve,dial,ca},signal);found=extract(page.html,page.url)}
   catch(e){
    problem=e instanceof PreviewError?e:signal.aborted?new PreviewError('timeout','The store took too long to answer.'+MANUAL):new PreviewError('unreachable','The store page could not be opened securely.'+MANUAL);
    if(!fallbackImage||problem.code==='unsafe')throw problem;
    found={name:'',description:'',image:'',brand_logo:'',brand:'',price:'',currency:'',product_url:url.origin+url.pathname,warnings:[problem.message]};
   }
   found.image||=fallbackImage;
   const host=bareHost(url);
   if(!found.brand&&firstStores.some(d=>host===d||host.endsWith('.'+d)))found.brand=host;
   const missing=Object.keys(labels).filter(k=>!found[k]),names=missing.map(k=>labels[k]);
   const message=missing.length===5?'The page opened, but it does not state any product details.'+MANUAL:names.length?'Not found on the page: '+names.join(', ')+'. Add what you need by hand, or capture the product from your browser.':'All main details were found.';
   return res.status(200).json({...found,url:url.href,missing,message,partial:!found.name||!found.image||!found.brand_logo});
  }catch(e){
   const known=e instanceof PreviewError;
   return res.status(known?e.status:422).json({error:known?e.message:'This product link could not be read.'+MANUAL,code:known?e.code:'unreadable'});
  }
 };
}
export default createHandler();
