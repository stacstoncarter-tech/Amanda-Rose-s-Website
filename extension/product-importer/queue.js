(function(scope){
 'use strict';
 const MAX_QUEUE=100, MAX_BATCH=10, MAX_FRAGMENT=64000, PREFIX='#rose-batch=';
 const identity=url=>{try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)return '';return u.hostname.toLowerCase().replace(/^www\./,'')+u.pathname.replace(/\/$/,'')}catch{return ''}};
 function clean(item){
  if(!item||item.version!==1||!identity(item.url)||!(item.name||item.image))throw Error('Open and capture a valid product first.');
  const out={version:1};for(const key of ['name','description','brand','image','brand_logo','url','price','currency','captured_at'])out[key]=typeof item[key]==='string'?item[key]:'';
  if(out.url.length>4096||out.image.length>4096||out.brand_logo.length>4096)throw Error('Product links are too long for the capture queue.');
  out.name=out.name.slice(0,100);out.description=out.description.slice(0,350);out.brand=out.brand.slice(0,100);out.price=out.price.slice(0,20);out.currency=out.currency.slice(0,3);out.captured_at=out.captured_at.slice(0,40);
  out.warnings=Array.isArray(item.warnings)?item.warnings.filter(x=>typeof x==='string').slice(0,10).map(x=>x.slice(0,180)):[];
  return out;
 }
 function validate(items){
  if(!Array.isArray(items)||items.length>MAX_QUEUE)throw Error('Invalid capture queue.');
  const seen=new Set();return items.map(clean).filter(item=>{const key=identity(item.url);if(seen.has(key))return false;seen.add(key);return true});
 }
 function add(items,item){
  const list=validate(items),value=clean(item),key=identity(value.url);
  if(list.some(x=>identity(x.url)===key))return {items:list,added:false};
  if(list.length>=MAX_QUEUE)throw Error('Capture queue is full. Review or remove some products first.');
  return {items:[...list,value],added:true};
 }
 function encode(items){
  const values=validate(items);if(!values.length)throw Error('Select at least one queued product.');
  if(values.length>MAX_BATCH)throw Error('Select at most 10 products per batch.');
  const hash=PREFIX+encodeURIComponent(JSON.stringify({version:1,items:values}));
  if(hash.length>MAX_FRAGMENT)throw Error('Batch is too large to transfer. Select fewer products.');
  return hash;
 }
 function decode(hash){
  if(typeof hash!=='string'||!hash.startsWith(PREFIX)||hash.length>MAX_FRAGMENT)throw Error('Invalid or oversized batch.');
  const batch=JSON.parse(decodeURIComponent(hash.slice(PREFIX.length)));
  if(batch?.version!==1||!Array.isArray(batch.items)||!batch.items.length||batch.items.length>MAX_BATCH)throw Error('Unsupported capture batch.');
  return validate(batch.items);
 }
 const api={MAX_QUEUE,MAX_BATCH,MAX_FRAGMENT,PREFIX,identity,validate,add,encode,decode};scope.RoseCaptureQueue=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
