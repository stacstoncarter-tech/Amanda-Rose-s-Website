function roseCaptureProduct(){
 'use strict';
 const source=new URL(location.href);
 if(source.protocol!=='https:'||source.username||source.password)throw Error('Open a public HTTPS product page first.');
 const text=(s,n=350)=>String(s||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
 const meta=key=>document.querySelector('meta[property="'+key+'"],meta[name="'+key+'"]')?.content||'';
 const types=v=>[].concat(v?.['@type']||[]).map(t=>String(t).split(/[\/#]/).pop());
 const safeUrl=v=>{try{if(typeof v!=='string'||!v.trim())return '';const u=new URL(v,source);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}};
 function image(v,depth=0){
  if(depth>5||!v)return '';
  if(Array.isArray(v)){for(const item of v.slice(0,50)){const u=image(item,depth+1);if(u)return u}return ''}
  if(typeof v==='object')return image(v.url,depth+1)||image(v.contentUrl,depth+1);
  return safeUrl(v);
 }
 const products=[],groups=[],orgs=[];let visited=0;
 function walk(v,depth=0){
  if(!v||depth>10||++visited>5000)return;
  if(Array.isArray(v)){for(const x of v){if(visited>5000)break;walk(x,depth+1)}return}
  if(typeof v!=='object')return;
  const t=types(v);
  if(t.includes('Product'))products.push(v);
  if(t.includes('ProductGroup'))groups.push(v);
  if(t.includes('Organization')||t.includes('Brand'))orgs.push(v);
  for(const key of ['@graph','mainEntity','itemListElement','item','hasVariant'])if(v[key])walk(v[key],depth+1);
 }
 for(const s of document.querySelectorAll('script[type="application/ld+json"]')){
  if(s.textContent.length>2000000)continue;
  try{walk(JSON.parse(s.textContent))}catch{}
 }
 const canonical=document.querySelector('link[rel="canonical"]')?.href||source.href;
 const samePath=u=>{try{if(!u)return false;const x=new URL(u,source);return x.protocol===source.protocol&&x.host===source.host&&x.pathname.replace(/\/$/,'')===source.pathname.replace(/\/$/,'')}catch{return false}};
 const selected=source.searchParams.get('variant');
 const variantId=u=>{try{return samePath(u)?new URL(u,source).searchParams.get('variant'):null}catch{return null}};
 const matchesVariant=u=>!!selected&&variantId(u)===selected;
 const list=v=>[].concat(v||[]).filter(x=>x&&typeof x==='object');
 const group=groups.find(p=>samePath(p.url))||(groups.length===1&&!groups[0].url?groups[0]:null);
 // A recommendation with a different explicit product URL must never override the active page.
 const matching=products.filter(p=>samePath(p.url));
 const product=group||matching.find(p=>matchesVariant(p.url))||matching.find(p=>!variantId(p.url))||(!selected&&matching.length===1?matching[0]:null)||(products.length===1&&!products[0].url?products[0]:null);
 const variants=group?list(group.hasVariant):[];
 const selectedVariants=variants.filter(v=>matchesVariant(v.url)||list(v.offers).some(o=>matchesVariant(o.url)));
 const variant=selectedVariants.length===1?selectedVariants[0]:null;
 const brandValue=variant?.brand||product?.brand;
 const host=source.hostname.replace(/^www\./,'');
 const known=/(^|\.)ae\.com$/.test(host)?'Aerie':/(^|\.)fashionnova\.com$/.test(host)?'Fashion Nova':/(^|\.)halara\.com$/.test(host)?'Halara':'';
 const brand=text(typeof brandValue==='string'?brandValue:brandValue?.name,100)||known;
 function exactPrice(o){
  if(!o||types(o).includes('AggregateOffer')||o.lowPrice!=null||o.highPrice!=null)return null;
  const price=String(o.price??''),currency=String(o.priceCurrency||meta('product:price:currency')||'').toUpperCase();
  return /^\d{1,8}(\.\d{1,2})?$/.test(price)&&/^[A-Z]{3}$/.test(currency)?{price,currency}:null;
 }
 function commonPrice(offers){
  if(!offers.length)return null;
  const values=offers.map(exactPrice);
  // Do not guess when a price range, missing amount or different currency/amount exists.
  if(values.some(v=>!v))return null;
  return values.every(v=>Number(v.price)===Number(values[0].price)&&v.currency===values[0].currency)?values[0]:null;
 }
 let offers=list(product?.offers),pricing=null;
 if(group&&variants.length){
  const candidates=selectedVariants.length?selectedVariants:variants;
  // A variant without a price makes a common price unknown.
  const variantPrices=candidates.map(v=>commonPrice(list(v.offers)));
  if((!selected||selectedVariants.length)&&variantPrices.every(Boolean))pricing=commonPrice(variantPrices.map(v=>({price:v.price,priceCurrency:v.currency})));
 }else{
  const selectedOffers=offers.filter(o=>matchesVariant(o.url));
  if(offers.length){
   if(!selected||selectedOffers.length||!offers.some(o=>variantId(o.url)))pricing=commonPrice(selectedOffers.length?selectedOffers:offers);
  }
  else if(!group)pricing=exactPrice({price:meta('product:price:amount'),priceCurrency:meta('product:price:currency')});
 }
 let logo=image(typeof brandValue==='object'?brandValue?.logo:null)||image(orgs.find(o=>o.name===brand)?.logo);
 if(!logo){
  const candidate=[...document.querySelectorAll('img[alt]')].find(i=>/logo|wordmark/i.test(i.alt)&&brand&&i.alt.toLowerCase().includes(brand.toLowerCase()));
  logo=image(candidate?.currentSrc||candidate?.src);
 }
 const result={version:1,name:text(variant?.name||product?.name||meta('og:title')||document.querySelector('h1')?.textContent,100),description:text(variant?.description||product?.description||meta('og:description')||meta('description')),image:image(variant?.image)||image(product?.image)||image(meta('og:image'))||image(meta('twitter:image')),brand_logo:logo,brand,url:source.href,canonical_url:safeUrl(canonical),price:pricing?.price||'',currency:pricing?.currency||'',captured_at:new Date().toISOString()};
 result.warnings=[];
 if(products.length>1&&!product)result.warnings.push('Several products were found. Check that these details describe the product you selected.');
 else if(!product)result.warnings.push('No matching structured product was found. Check the captured page details.');
 if(selected&&group&&selectedVariants.length!==1)result.warnings.push('The selected variant could not be identified uniquely. Check its image and price.');
 for(const key of ['name','image','brand','brand_logo'])if(!result[key])result.warnings.push('Missing '+key.replace('_',' ')+'. Add it in the editor.');
 if(!result.price)result.warnings.push('No exact product price and currency found. Check the retailer.');
 return result;
}

// Safari Shortcuts: return only the local capture payload to Amanda Rose.
try {
  const capture = roseCaptureProduct();
  const destination = 'https://amanda-rose-website.vercel.app/mobile-capture.html#rose-import=';
  const encoded = encodeURIComponent(JSON.stringify(capture));
  if (encoded.length > 23900) throw Error('Product capture is too large');
  completion(destination + encoded);
} catch (error) {
  // A URL-only handoff still allows the administrator to enter missing details.
  const url = new URL(location.href);
  if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 4096) {
    completion('https://amanda-rose-website.vercel.app/mobile-capture.html#rose-error');
  } else {
    completion('https://amanda-rose-website.vercel.app/mobile-capture.html#rose-url=' + encodeURIComponent(url.href));
  }
}
