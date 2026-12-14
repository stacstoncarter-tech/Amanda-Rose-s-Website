(function(scope){'use strict';
const collections=['favorites','shop-my-videos','shop-the-look','seasonal','gift-guides'];
function normalize(value,taxonomy,contentIds){
 const v=value||{},department=String(v.department||''),category=String(v.shopping_category||''),subcategory=String(v.subcategory||'');
 if(!taxonomy[department])throw Error('Choose a department.');
 if(category&&!taxonomy[department].categories[category])throw Error('Choose a category in this department.');
 if(subcategory&&(!category||!taxonomy[department].categories[category].subcategories.includes(subcategory)))throw Error('Choose a subcategory in this category.');
 const selected=[...new Set(v.collections||[])];if(selected.some(x=>!collections.includes(x)))throw Error('Unknown collection.');
 const related=[...new Set(v.related_content_ids||[])];if(related.some(x=>typeof x!=='string'||!contentIds.includes(x)))throw Error('A linked story or video is no longer available. Reload and review your selection.');
 const deal=String(v.deal_type||'');if(!['','sales','freebies','exclusive'].includes(deal))throw Error('Unknown offer type.');
 return {brand:String(v.brand||'').trim().slice(0,100),department,shopping_category:category,subcategory,collections:selected,related_content_ids:related,deal_type:deal};
}
function merge(base,offers){const c=JSON.parse(JSON.stringify(base));c.products=c.products||{};c.content=c.content||{};
 for(const o of offers){if(!o.catalog||typeof o.catalog!=='object'||Array.isArray(o.catalog))continue;c.products[o.id]={...c.products[o.id],...o.catalog};
 // Remove previous reverse references before rebuilding from the authoritative product record.
 for(const v of Object.values(c.content))v.product_ids=(v.product_ids||[]).filter(id=>id!==o.id);
 for(const id of o.catalog.related_content_ids||[]){c.content[id]=c.content[id]||{};c.content[id].product_ids=[...new Set([...(c.content[id].product_ids||[]),o.id])];}}
 return c;}
async function load(){const r=await fetch('shopping-curation.json',{cache:'no-store'});if(!r.ok)throw Error('Catalog unavailable');const base=await r.json();try{const {offers}=await scope.roseOffers({related:true});return merge(base,offers)}catch{return base}}
const api={normalize,merge,load,collections};scope.RoseCatalog=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
