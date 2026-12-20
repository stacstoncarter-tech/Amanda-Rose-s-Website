(function(scope){
 'use strict';
 const categories={beauty:'Beauty',fashion:'Fashion',mom:'Mom Life'};
 function draftPayload(capture,category,normalize){
  if(!Object.prototype.hasOwnProperty.call(categories,category))throw Error('Choose a department before saving.');
  const d=normalize(capture);
  if(!d.name)throw Error('Product name is missing. Review this capture individually.');
  return {name:d.name,category,url:d.url,image:d.image,brand_logo:d.brand_logo,code:'',description:d.description,status:'draft',featured:false,expires:null,publish_at:null,unpublish_at:null,catalog:{...(d.brand?{brand:d.brand}:{}),imported_price:d.price||null,imported_currency:d.price?d.currency:null,import_price_checked_at:d.price?d.captured_at||null:null}};
 }
 async function saveDraft(capture,category,{normalize,findExisting,insert,read}){
  const o=draftPayload(capture,category,normalize);
  const existing=await findExisting(o.url);
  if(existing?.id)return {status:'existing',id:existing.id};
  const saved=await insert(o);
  if(saved?.length!==1||!saved[0]?.id)throw Error('Save response could not be verified. Retry to check for an existing product.');
  const id=saved[0].id,check=await read(id);
  if(check?.length!==1||Object.keys(o).some(k=>k==='catalog'?Object.keys(o.catalog).some(c=>JSON.stringify(check[0].catalog?.[c])!==JSON.stringify(o.catalog[c])):JSON.stringify(check[0][k])!==JSON.stringify(o[k])))throw Error('Saved values could not be verified. Retry to look up the existing product.');
  return {status:'saved',id};
 }
 const api={categories,draftPayload,saveDraft};scope.RoseBatchImport=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
