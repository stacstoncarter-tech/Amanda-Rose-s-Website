window.ROSE_SUPABASE={url:"https://ufymqixqdtoaoljfnrca.supabase.co",key:"sb_publishable_KyAMi2o_UiAP42k39pEgaQ_o3HXriKI"};
(function(scope){'use strict';
const PAGE_SIZE=24;
const slug=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const int=(n,fallback,max)=>Number.isFinite(Number(n))?Math.min(max,Math.max(0,Math.floor(Number(n)))):fallback;
const fields='id,name,category,url,image,code,description,featured,status,expires,created_at,updated_at,brand_logo,publish_at,unpublish_at,catalog,effective_catalog,brand_name,brand_slug,department_id,category_id,subcategory_slug,deal_kind';
function params(options={}){
 const q=new URLSearchParams({select:fields,limit:String(int(options.limit,PAGE_SIZE,100)),offset:String(int(options.offset,0,10000000))});
 const order={newest:'created_at.desc,id.desc',name:'name.asc,id.asc',brand:'brand_name.asc,name.asc,id.asc'};
 q.set('order',order[options.sort]||order.newest);
 for(const [key,column] of Object.entries({id:'id',brand:'brand_slug',department:'department_id',category:'category_id',subcategory:'subcategory_slug',status:'status'}))if(options[key])q.set(column,'eq.'+String(options[key]));
 if(options.excludeId)q.set('id','neq.'+options.excludeId);
 if(options.products===true)q.set('category','neq.codes');
 if(options.codes===true)q.set('category','eq.codes');
 if(options.featured===true)q.set('featured','eq.true');
 if(options.collection==='favorites')q.set('in_favorites','eq.true');
 else if(options.collection==='shop-my-videos')q.set('in_videos','eq.true');
 else if(options.collection)q.set('collection_ids','cs.'+JSON.stringify([options.collection]));
 if(options.deal)q.set('deal_kind','eq.'+options.deal);
 if(options.deals===true)q.set('or','(code.neq.,deal_kind.neq.)');
 const words=String(options.search||'').slice(0,120).match(/[\p{L}\p{N}]+/gu)||[];
 if(words.length)q.set('search_document','fts(simple).'+words.slice(0,12).map(w=>w+':*').join('&'));
 return q;
}
async function read(path,{signal,token,count=false,method='GET',body}={}){
 const cfg=scope.ROSE_SUPABASE;
 const r=await fetch(cfg.url+'/rest/v1/'+path,{method,body:body?JSON.stringify(body):undefined,signal,cache:'no-store',headers:{apikey:cfg.key,...(token?{Authorization:'Bearer '+token}:{}),...(count?{Prefer:'count=exact'}:{}),...(body?{'Content-Type':'application/json'}:{})}});
 const data=await r.json().catch(()=>null);if(!r.ok)throw Error(data?.message||'Catalog unavailable. Please try again.');
 const total=Number(r.headers.get('content-range')?.split('/')[1]);
 return {rows:data||[],total:Number.isFinite(total)?total:null};
}
async function page(options={},request={}){return read((request.token?'rose_offer_catalog':'rose_public_catalog')+'?'+params(options),{...request,count:true})}
async function brands(options={}){return read('rpc/rose_catalog_brands',{method:'POST',signal:options.signal,body:{p_search:options.search||'',p_offset:int(options.offset,0,10000000),p_limit:int(options.limit,50,100)}}).then(({rows})=>({rows,total:Number(rows[0]?.total_count)||0}));}
const api={PAGE_SIZE,params,page,brands,read,slug};scope.RoseShopApi=api;if(typeof module!=='undefined')module.exports=api;
// Compatibility loader for existing content/code pages. The shopping renderer uses page(),
// so its startup and DOM do not depend on total catalog size.
let pending=null;
scope.roseOffers=async function(options){
 if(options?.featured){const {rows}=await page({featured:true,limit:3,sort:'newest'});return {offers:rows.map(o=>({...o,featured:o.featured?'yes':'no'}))}}
 if(options?.related){let offers=[],offset=0;for(;;){const {rows}=await read('rose_public_catalog?select=id,catalog&in_videos=eq.true&order=id.asc&limit=100&offset='+offset);offers.push(...rows);if(rows.length<100)break;offset+=100;}return {offers}}
 if(!options&&pending)return pending;
 pending=(async()=>{let offers=[],offset=0;for(;;){const {rows}=await page({codes:!!options?.codes,limit:100,offset,sort:'newest'});offers.push(...rows.map(o=>({...o,featured:o.featured?'yes':'no'})));if(rows.length<100)break;offset+=100;}return {offers}})();
 try{return await pending}catch(e){pending=null;throw e}
};
})(typeof window!=='undefined'?window:globalThis);
