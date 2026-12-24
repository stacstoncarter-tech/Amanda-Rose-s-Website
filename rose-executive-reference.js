(function(){
'use strict';
// Stops a private likeness or pose photo from being used as campaign artwork, where it could become public.
// Only a byte-for-byte copy is found: a cropped, resized or re-exported photo is not, so the reviewer
// remains the real safeguard. This runs in the browser; the database does not enforce it.
const folder='references',page=1000;
const digest=async blob=>new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())).join();
// list({prefix,limit,offset}) answers Storage's file list, read(path) one private file. own is the likeness this
// artwork was made with. It must be in the list, or the list cannot be trusted. For artwork without a person, own is
// an array of every saved reference: one of them must be listed, unless none is saved. Every failure is an error,
// never "no match". A reference whose file was deleted from Storage is not in the list and cannot be compared.
async function matches(blob,own,{list,read}){
 const files=[];
 for(let offset=0;;offset+=page){
  const rows=await list({prefix:folder,limit:page,offset,sortBy:{column:'name',order:'asc'}});
  if(!Array.isArray(rows))throw Error('Unexpected file list');
  files.push(...rows.filter(f=>f?.id).map(f=>({path:folder+'/'+f.name,size:Number(f.metadata?.size??NaN)})));
  if(rows.length<page)break;
 }
 if(!own||(own.length&&!files.some(f=>[].concat(own).includes(f.path))))throw Error('The saved likeness was not found');
 // Files of another size cannot be identical, so normally nothing is downloaded.
 let wanted;
 for(const f of files.filter(f=>f.size===blob.size||!Number.isFinite(f.size))){
  const saved=await read(f.path);if(!(saved instanceof Blob)||!saved.size)throw Error('A saved reference could not be read');
  if(saved.size===blob.size&&await digest(saved)===(wanted??=await digest(blob)))return true;
 }
 return false;
}
window.RoseReferenceCheck=Object.freeze({matches});
})();
