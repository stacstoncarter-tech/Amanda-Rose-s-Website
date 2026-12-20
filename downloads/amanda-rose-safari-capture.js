function roseCaptureProduct(){
 'use strict';
 const source=new URL(location.href);if(source.protocol!=='https:'||source.username||source.password)throw Error('Open a public HTTPS product page first.');
 const text=(s,n=350)=>String(s||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
 const meta=key=>document.querySelector('meta[property="'+key+'"],meta[name="'+key+'"]')?.content||'';
 const image=v=>{if(Array.isArray(v))v=v[0];if(v&&typeof v==='object')v=v.url||v.contentUrl;try{if(!v)return '';const u=new URL(String(v),source);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}};
 const products=[],groups=[],orgs=[];let visited=0;
 function walk(v,depth=0){if(!v||depth>10||++visited>5000)return;if(Array.isArray(v)){v.forEach(x=>walk(x,depth+1));return}if(typeof v!=='object')return;const types=[].concat(v['@type']||[]);if(types.includes('Product'))products.push(v);if(types.includes('ProductGroup'))groups.push(v);if(types.includes('Organization')||types.includes('Brand'))orgs.push(v);for(const key of ['@graph','mainEntity','itemListElement','item','hasVariant'])if(v[key])walk(v[key],depth+1)}
 for(const s of document.querySelectorAll('script[type="application/ld+json"]')){if(s.textContent.length>2000000)continue;try{walk(JSON.parse(s.textContent))}catch{}}
 const canonical=document.querySelector('link[rel="canonical"]')?.href||source.href;
 const samePath=u=>{try{const x=new URL(u,source);return x.hostname===source.hostname&&x.pathname.replace(/\/$/,'')===source.pathname.replace(/\/$/,'')}catch{return false}};
 // Never silently pick an arbitrary recommendation from a multi-product page.
 const group=groups.find(p=>p.url&&samePath(p.url));
 const product=group||products.find(p=>p.url&&samePath(p.url))||(products.length===1?products[0]:null);
 const host=source.hostname.replace(/^www\./,'');const known=/(^|\.)ae\.com$/.test(host)?'Aerie':/(^|\.)fashionnova\.com$/.test(host)?'Fashion Nova':/(^|\.)halara\.com$/.test(host)?'Halara':'';
 const brand=text(typeof product?.brand==='string'?product.brand:product?.brand?.name,100)||known;
 let offers=Array.isArray(product?.offers)?product.offers:[product?.offers];
 if(group){const variants=[].concat(group.hasVariant||[]);const selected=source.searchParams.get('variant');const selectedVariant=selected?variants.find(v=>[].concat(v.offers||[]).some(o=>{try{return new URL(o.url,source).searchParams.get('variant')===selected}catch{return false}})):null;const candidates=(selectedVariant?[selectedVariant]:variants).flatMap(v=>[].concat(v.offers||[]));const amounts=new Set(candidates.map(o=>String(o.price)+'|'+String(o.priceCurrency)));offers=amounts.size===1?candidates:[];}
 const offer=offers.find(o=>o&&typeof o==='object'&&!o.lowPrice&&!o.highPrice)||{};
 const rawPrice=offer.price??(group?'':meta('product:price:amount'))??'';const price=/^\d{1,8}(\.\d{1,2})?$/.test(String(rawPrice))?String(rawPrice):'';
 const rawCurrency=String(offer.priceCurrency||meta('product:price:currency')||'').toUpperCase();const currency=/^[A-Z]{3}$/.test(rawCurrency)?rawCurrency:'';
 let logo=image(product?.brand?.logo)||image(orgs.find(o=>o.name===brand)?.logo);
 if(!logo){const candidate=[...document.querySelectorAll('img[alt]')].find(i=>/logo|wordmark/i.test(i.alt)&&(!brand||i.alt.toLowerCase().includes(brand.toLowerCase())));logo=image(candidate?.currentSrc||candidate?.src)}
 const result={version:1,name:text(product?.name||meta('og:title')||document.querySelector('h1')?.textContent,100),description:text(product?.description||meta('og:description')||meta('description')),image:image(product?.image)||image(meta('og:image')),brand_logo:logo,brand,url:source.href,canonical_url:image(canonical),price:price&&currency?price:'',currency:price&&currency?currency:'',captured_at:new Date().toISOString()};
 result.warnings=[];if(products.length>1&&!product)result.warnings.push('Several products were found. Check that these details describe the product you selected.');for(const key of ['name','image','brand','brand_logo'])if(!result[key])result.warnings.push('Missing '+key.replace('_',' ')+'. Add it in the editor.');if(!result.price)result.warnings.push('No exact product price and currency found. Check the retailer.');return result;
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
