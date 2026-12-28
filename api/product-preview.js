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
 if(typeof raw!=='string'||raw.length>LIMITS.url)return null;
 let url;try{url=new URL(raw,base)}catch{return null}
 if(url.href.length>3*LIMITS.url)return null;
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
  // A store that switches protocols never sends a page. Node reports that apart from normal answers.
  req.on('upgrade',(res,socket)=>{socket.destroy();reject(new PreviewError('blocked','The store did not allow its page to be read automatically.'+MANUAL))});
  req.on('close',()=>reject(Error('Connection closed without an answer')));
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
  res.on('error',e=>end(reject,e));res.on('close',()=>{if(!res.complete)end(reject,Error('Connection closed early'))});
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
  for(const address of addresses){try{res=await withDeadline(open(url,address,net_,signal),signal);break}catch(e){if(signal.aborted||e instanceof PreviewError)throw e;problem=e}}
  if(!res)throw problem;
  const status=res.statusCode;
  if([301,302,303,307,308].includes(status)&&res.headers.location){
   res.destroy();
   if(hop>=LIMITS.redirects)fail('redirects','This link redirects too many times.'+MANUAL);
   if(res.headers.location.length>LIMITS.url)fail('redirects','This link redirects to an address that is too long.'+MANUAL);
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
const wantedTags=new Set(['meta','img','link']),rawTags=Object.fromEntries(['script','style','title','textarea','template'].map(n=>[n,new RegExp('</'+n,'gi')]));
const wantedAttrs=new Set(['property','name','content','rel','href','src','data-src','alt','class','id','itemprop','type']);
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
   const k=key[0].toLowerCase();if(wantedAttrs.has(k)&&!Object.hasOwn(attrs,k))attrs[k]=value;
  }
  if(!closed)break;
  at=i;
  if((wantedTags.has(name)||attrs.itemprop==='price'&&attrs.content)&&tags.length<20000)tags.push({name,attrs});
  if(Object.hasOwn(rawTags,name)){
   const end=find(rawTags[name],at);if(!end)break;
   if(name==='script'&&/^\s*application\/ld\+json/i.test(attrs.type||''))scripts.push(html.slice(at,end.index));
   if(name==='title'&&!title)title=text(html.slice(at,end.index),200);
   at=end.index+2;
  }
 }
 return {tags,scripts,title};
}
const isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const list=v=>[].concat(v??[]).filter(isObject);
const lastWord=v=>v.slice(-80).split(/[/#:]/).pop().trim().toLowerCase();
const types=v=>[].concat(v?.['@type']||[]).slice(0,20).filter(t=>typeof t==='string').map(lastWord);
// Some stores wrap the data in CDATA marks or leave raw line breaks inside texts.
function parseData(script){
 try{return JSON.parse(script)}catch{}
 let from=script.indexOf('<![CDATA['),to=script.lastIndexOf(']]>');
 from=from<0||from>20?0:from+9;if(to<from)to=script.length;
 let body=script.slice(from,to).trim();
 if(from){if(body.startsWith('*/'))body=body.slice(2);if(body.endsWith('//')||body.endsWith('/*'))body=body.slice(0,-2)}
 try{return JSON.parse(body.replace(/[\u0000-\u001f]+/g,' '))}catch{return null}
}
function structured(scripts){
 const products=[],groups=[],organizations=[];let visited=0;
 const walk=(v,depth)=>{
  if(!v||typeof v!=='object'||depth>10||++visited>5000)return;
  if(Array.isArray(v)){for(const x of v){if(visited>5000)break;walk(x,depth+1)}return}
  const t=types(v);
  if(t.includes('product'))products.push(v);
  if(t.includes('productgroup'))groups.push(v);
  if(t.includes('organization')||t.includes('brand'))organizations.push(v);
  walk(v['@graph'],depth+1);walk(v.mainEntity,depth+1);
 };
 for(const script of scripts){if(visited>5000)break;try{walk(parseData(script),0)}catch{}}
 return {products,groups,organizations};
}
function imageUrl(v,base,depth=0,tries={left:100}){
 if(!v||depth>5||tries.left<=0)return '';
 if(Array.isArray(v)){for(const x of v.slice(0,50)){const u=imageUrl(x,base,depth+1,tries);if(u)return u}return ''}
 if(typeof v==='object')return imageUrl(v.url,base,depth+1,tries)||imageUrl(v.contentUrl,base,depth+1,tries);
 tries.left--;
 if(typeof v!=='string'||v.length>LIMITS.url||!v.trim())return '';
 return safeUrl(decode(v.trim()),base)?.href||'';
}
// PRICES. The result is only a suggestion that a person checks and accepts. There is none when the page
// contradicts itself, or when the only prices are conditional, over, or not started.
class Unclear extends Error{}
const unclear=why=>{throw new Unclear(why)};
const WHY={none:'the page does not state a price that can be read',several:'the page states more than one price',dates:'it is not certain that the stated price applies today',special:'the stated price only applies under certain conditions',product:'it is not certain that the price belongs to this product'};
const given=v=>v!=null&&v!==''&&v!==false;
// "1,299.00" is clear because both separators are there; "1,299" and "1.299" could mean two things.
function exactPrice(price,currency){
 if(!['string','number'].includes(typeof price)||typeof currency!=='string')unclear(WHY.none);
 price=String(price).slice(0,30).trim();currency=currency.slice(0,9).trim().toUpperCase();
 if(/^\d{1,3}(,\d{3})+\.\d{2}$/.test(price))price=price.replaceAll(',','');
 else if(/^\d{1,3}(\.\d{3})+,\d{2}$/.test(price))price=price.replaceAll('.','').replace(',','.');
 const m=/^(\d{1,8})(?:\.(?!\d{3}$)(\d{1,2})0*)?$/.exec(price);
 if(!m||!(Number(price)>0)||!/^[A-Z]{3}$/.test(currency))unclear(WHY.none);
 return {price:m[1]+(m[2]?'.'+m[2]:''),currency};
}
const samePrice=(a,b)=>Number(a.price)===Number(b.price)&&a.currency===b.currency;
// The earliest and latest moment a date can mean. Without a zone it may be meant anywhere from UTC+14 to
// UTC-12, and a plain date may mean the start or the end of that day.
const HOUR=36e5;
function moment(v){
 const m=typeof v==='string'&&v.length<60&&/^(\d{4})-(\d\d?)-(\d\d?)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?\s?(?:(Z)|([+-])(\d\d):?(\d\d))?)?$/i.exec(v.trim());
 if(!m)unclear(WHY.dates);
 const [y,mo,d,h,mi,sec]=m.slice(1,7).map(x=>Number(x||0)),t=Date.UTC(y,mo-1,d,h,mi,sec),offset=(Number(m[9]||0)*60+Number(m[10]||0))*6e4;
 if(new Date(t).getUTCMonth()!==mo-1||new Date(t).getUTCDate()!==d||offset>14*HOUR)unclear(WHY.dates);
 if(m[7]||m[8]){const exact=m[8]==='+'?t-offset:t+offset;return [exact,exact]}
 return [t-14*HOUR,t+(m[4]?12:36)*HOUR];
}
// True or false only when certain.
function current(starts,ends){
 const now=Date.now(),from=starts.filter(given).map(moment),until=ends.filter(given).map(moment);
 if(from.some(([first])=>first>now)||until.some(([,last])=>last<now))return false;
 if(from.some(([,last])=>last>now)||until.some(([first])=>first<=now))unclear(WHY.dates);
 return true;
}
const most=500;
const objects=v=>{const all=[].concat(v??[]);if(all.length>most)unclear(WHY.several);return all.filter(isObject)};
const word=v=>typeof v==='string'?lastWord(v).replace(/[^a-z]/g,''):'?';
const special=/\b(instal?lments?|payments? of|(per|a|each) (month|week)|monthly|subscri(be|ption)|members?('s)? (price|only)|(delivery|shipping|service) (fee|charge|cost|price)|deposit|rental|lease|bulk|wholesale|with code|coupon|student price)\b|^\W*(delivery|shipping|postage)\b/i;
const specialKey=/member|customertype|duration|transactionvolume|addon|billing|instal|lease|subscription|pricecomponent/i;
function conditional(o){
 const q=o.eligibleQuantity;
 return Object.keys(o).some(k=>given(o[k])&&specialKey.test(k))||types(o).some(t=>/lease|demand|delivery|payment|compound/.test(t))
  ||given(q)&&Number(isObject(q)?q.value??q.minValue??1:q)!==1||given(o.businessFunction)&&!/sell/.test(word(o.businessFunction))
  ||[o.name,o.description].some(t=>typeof t==='string'&&special.test(t.slice(0,2000)));
}
const soldOut=o=>{const all=[].concat(o.availability??[]).slice(0,20).map(word);return all.length>0&&all.every(a=>/outofstock|soldout|discontinued/.test(a))};
const usedCondition=v=>/refurb/.test([].concat(v??[]).slice(0,20).map(word).join())?'refurbished':/used|damaged|preowned/.test([].concat(v??[]).slice(0,20).map(word).join())?'used':'';
// Prices next to the current one that a shopper does not pay.
const usual=['listprice','strikethroughprice','msrp','srp','regularprice'];
// Sorts every amount of an offer, of its price notes and of the offers inside it into the lists of 'to'.
function collect(o,unit,to,why='',depth=0,used=''){
 if(depth>4)unclear(WHY.several);
 if(!why&&conditional(o))why=WHY.special;
 if(!why&&!current([o.validFrom,o.availabilityStarts],[o.priceValidUntil,o.validThrough,o.availabilityEnds]))why=WHY.dates;
 if(given(o.priceCurrency))unit=o.priceCurrency;
 used=usedCondition(o.itemCondition)||used;
 const kind=given(o.priceType)?word(o.priceType):'saleprice',amounts=[o.price,o.lowPrice,o.highPrice,o.minPrice,o.maxPrice].filter(given);
 if(!why&&kind!=='saleprice'&&!usual.includes(kind))why=WHY.special;
 // A price per unit of measure says nothing about the piece.
 if(!given(o.referenceQuantity))for(const amount of amounts){
  try{const p=exactPrice(amount,unit);(why?to.excluded:usual.includes(kind)?to.above:soldOut(o)?to.sold:to.stated).push({...p,why,used})}catch(e){if(!why)throw e}
 }
 if(!why&&(given(o.lowPrice)!==given(o.highPrice)||given(o.minPrice)!==given(o.maxPrice)))unclear(WHY.several);
 for(const inner of [...to.pick(objects(o.offers),x=>[x.url]),...objects(o.priceSpecification)])collect(inner,unit,to,why,depth+1,used);
}
// Open Graph has its own words for a sale price and its period.
function collectTags(metas,to){
 const values=key=>['product:','og:'].flatMap(p=>metas.get(p+key)||[]).map(v=>decode(v.slice(0,80)).trim());
 const read=(key,list,why)=>{for(const v of values(key+':amount'))list.push({...exactPrice(v,values(key+':currency')[0]||values('price:currency')[0]||to.stated[0]?.currency),why,used:usedCondition(values('condition'))})};
 const sale=values('sale_price:amount').length>0,now=sale&&current(values('sale_price_dates:start'),values('sale_price_dates:end'));
 if(sale)read('sale_price',now?to.stated:to.excluded,WHY.dates);
 read('price',now?to.above:to.stated);
}
function suggested(to){
 const all=to.stated.length?to.stated:to.sold,price=all[0];
 if(!price)unclear(to.excluded[0]?.why||WHY.none);
 if(!all.every(p=>samePrice(p,price))||to.above.some(p=>p.currency!==price.currency||Number(p.price)<Number(price.price)))unclear(WHY.several);
 const same=to.excluded.find(p=>samePrice(p,price));if(same)unclear(same.why);
 const used=all.find(p=>p.used)?.used;
 return {price:price.price,currency:price.currency,...(used?{condition:used}:{})};
}
// Whether a product name clearly speaks about something else than the page title.
const words=v=>new Set(text(v,300).toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]{2,}/gu)||[]);
function differs(name,title){
 const a=words(name),b=words(title),shared=[...a].filter(w=>b.has(w)).length;
 return a.size>0&&b.size>0&&shared/Math.min(a.size,b.size)<=0.5;
}
function logoFromTags(tags,base){
 let best={url:'',score:-1};
 for(const {name,attrs:a} of tags){
  if(!wantedTags.has(name))continue;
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
// The whole title, or a whole part of it, must be such a phrase: products can have similar names.
const challenge=/(?:^|[|–—:-]\s)\s{0,9}(?:access (?:to this page has been )?denied|just a moment|attention required|robot check|robot or human|are you (?:a )?(?:robot|human)|pardon our interruption|verify (?:that )?you are (?:a )?human|security check|captcha|request blocked|unusual traffic)(?:\s{0,9}$|\s{0,9}[^\w\s])/i;
export function extract(html,page){
 const {tags,scripts,title}=scan(html),{products,groups,organizations}=structured(scripts);
 // Read once: the page decides how many tags there are.
 const metas=new Map();
 for(const {name,attrs:a} of tags){
  const key=name==='meta'&&(a.property||a.name||'').slice(0,60).toLowerCase();if(!key||!a.content?.trim())continue;
  const values=metas.get(key);if(!values)metas.set(key,[a.content]);else if(values.length<20&&!values.includes(a.content))values.push(a.content);
 }
 const meta=(...keys)=>{for(const key of keys)if(metas.has(key))return metas.get(key)[0];return ''};
 const path=u=>u.pathname.replace(/\/$/,''),clean=cleanAddress(tags,page),paths=[path(page),path(new URL(clean))];
 const here=v=>{if(typeof v!=='string'||!v)return false;const u=safeUrl(v,page);return !!u&&bareHost(u)===bareHost(page)&&paths.includes(path(u))};
 // An address that names another option than the page (color=red, not blue) speaks about something else.
 const chosen=[...page.searchParams].filter(([k])=>!tracking.test(k)).slice(0,50);let looked=0;
 const option=urls=>{
  let best=0;
  for(const v of urls){
   if(typeof v!=='string'||!v.includes('?'))continue;
   if(++looked>2000||v.length>LIMITS.url)unclear(WHY.several);
   let named;try{named=new Map(new URL(v,page).searchParams)}catch{continue}
   const shared=chosen.filter(([k])=>named.has(k)),same=shared.every(([k,x])=>named.get(k).toLowerCase()===x.toLowerCase());
   if(shared.length&&same)return 1;
   if(!same)best=-1;
  }
  return best;
 };
 // The entries for exactly this option, or else those that do not name another one.
 const pick=(all,urls)=>{
  const fit=all.map(x=>option(urls(x))),top=Math.max(-1,...fit);
  if(all.length&&top<0)unclear(WHY.product);
  return all.filter((x,i)=>fit[i]===top);
 };
 const variantUrls=v=>[v.url,...list(v.offers).slice(0,most).map(o=>o.url)];
 const attempt=(read,other)=>{try{return read()}catch(e){if(e instanceof Unclear)return other;throw e}};
 // A title that is only the shop's name says nothing about the product.
 const plain=v=>text(v,300).toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu,''),host=bareHost(page);
 const brandName=p=>{const b=[].concat(p.brand||[])[0];return typeof b==='string'?b:b?.name};
 const shop=new Set([meta('og:site_name'),...[...products,...groups].slice(0,50).map(brandName),host,...host.split('.').slice(0,-1)].map(plain));
 const heading=text([meta('og:title','twitter:title'),title].find(t=>t&&!shop.has(plain(t)))||'',300),strange=p=>typeof p.name==='string'&&differs(p.name,heading);
 const group=groups.find(g=>here(g.url))||(groups.length===1&&!products.length?groups[0]:null);
 const matching=products.filter(p=>here(p.url)),loose=products.filter(p=>!p.url),fitting=loose.filter(p=>!strange(p));
 const certain=group||attempt(()=>pick(matching,variantUrls)[0],null)||(products.length===1?loose[0]:fitting.length===1?fitting[0]:null);
 const product=certain||products[0]||groups[0],other=!!certain&&strange(certain);
 const nameTag=meta('og:title','twitter:title');
 if(!product&&!meta('og:image','product:price:amount','og:price:amount')&&[title,decode(nameTag.slice(0,300))].some(t=>challenge.test(t)))fail('blocked','The store showed a security check instead of the product.'+MANUAL);
 const variants=group?list(group.hasVariant):[],picked=attempt(()=>pick(variants.slice(0,most),variantUrls),[]),variant=picked.length===1&&(variants.length===1||option(variantUrls(picked[0]))===1)?picked[0]:null;
 let listed_price=null,price_note='';
 try{
  if(product&&!certain||other)unclear(WHY.product);
  const to={stated:[],sold:[],excluded:[],above:[],pick},unit=meta('product:price:currency','og:price:currency')||undefined;
  // Every block that speaks about this product counts, so that contradictions are seen.
  for(const p of new Set([certain,...groups.filter(g=>here(g.url)),...matching.filter(p=>attempt(()=>option([p.url]),-1)>=0),...fitting])){
   if(!p)continue;
   for(const part of [p,...pick(objects(p.hasVariant),variantUrls)])for(const o of pick(objects(part.offers),x=>[x.url]))collect(o,unit,to,'',0,usedCondition(part.itemCondition)||usedCondition(p.itemCondition));
  }
  collectTags(metas,to);
  // Prices marked in the page text are only compared. Several different ones belong to other products.
  const marked=new Set(tags.filter(t=>t.attrs.itemprop==='price').slice(0,most).map(t=>Number(t.attrs.content)).filter(n=>n>0));
  listed_price=suggested(to);
  if(marked.size===1&&!marked.has(Number(listed_price.price)))unclear(WHY.several);
 }catch(e){listed_price=null;price_note=e instanceof Unclear?e.message:WHY.none}
 const brandValue=[].concat(variant?.brand||product?.brand||[])[0];
 const brand=text(typeof brandValue==='string'?brandValue:brandValue?.name,100)||text(meta('product:brand','og:brand'),100);
 const warnings=[];
 if(product&&!certain)warnings.push('The store did not mark clearly which product this page is about. Check that these details describe the right one.');
 if(other)warnings.push('The product data on this page names "'+text(product.name,100)+'", but the page title is "'+heading.slice(0,100)+'". Check that the details describe the right product.');
 const first=(...reads)=>{for(const read of other?reads.reverse():reads){const v=read();if(v)return v}return ''};
 return {
  // When the data names another product, the page's own tags come first.
  name:first(()=>text(variant?.name,100)||text(product?.name,100),()=>other&&shop.has(plain(nameTag))?'':text(nameTag,100)),
  description:first(()=>text(variant?.description,350)||text(product?.description,350),()=>text(meta('og:description','description'),350)),
  image:first(()=>imageUrl(variant?.image,page)||imageUrl(product?.image,page),()=>imageUrl(meta('og:image','og:image:secure_url'),page)||imageUrl(meta('twitter:image'),page)),
  brand_logo:imageUrl(organizations.find(o=>o.logo)?.logo,page)||imageUrl(brandValue?.logo,page)||logoFromTags(tags,page),
  brand,listed_price,price_note,product_url:clean,warnings};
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
const labels={name:'title',brand:'brand',image:'image',description:'description'};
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
   try{const page=await withDeadline(fetchPage(url,{resolve,dial,ca},signal),signal);found=extract(page.html,page.url)}
   catch(e){
    problem=e instanceof PreviewError?e:signal.aborted?new PreviewError('timeout','The store took too long to answer.'+MANUAL):new PreviewError('unreachable','The store page could not be opened securely.'+MANUAL);
    if(!fallbackImage||problem.code==='unsafe')throw problem;
    found={name:'',description:'',image:'',brand_logo:'',brand:'',listed_price:null,price_note:'the page could not be read',product_url:url.origin+url.pathname,warnings:[problem.message]};
   }
   found.image||=fallbackImage;
   const host=bareHost(url);
   if(!found.brand&&firstStores.some(d=>host===d||host.endsWith('.'+d)))found.brand=host;
   const missing=Object.keys(labels).filter(k=>!found[k]);
   const message=missing.length===4?'The page opened, but it does not state any product details.'+MANUAL:missing.length?'Not found on the page: '+missing.map(k=>labels[k]).join(', ')+'. Add what you need by hand, or capture the product from your browser.':'All main details were found.';
   return res.status(200).json({...found,url:url.href,missing,message,partial:!found.name||!found.image||!found.brand_logo});
  }catch(e){
   const known=e instanceof PreviewError;
   return res.status(known?e.status:422).json({error:known?e.message:'This product link could not be read.'+MANUAL,code:known?e.code:'unreadable'});
  }
 };
}
export default createHandler();
