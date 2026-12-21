const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const queue=require('../extension/product-importer/queue.js'),importer=require('../rose-product-import.js'),batch=require('../rose-batch-import.js');
const capture=(id=1)=>({version:1,name:'QA product '+id,brand:'Fixture',url:'https://www.retailer.example/products/'+id+'?variant=blue&affiliate=amanda',image:'https://cdn.example/product.png',price:'29.99',currency:'USD',captured_at:'2026-12-19T14:00:00Z',warnings:['Check brand logo.']});
test('queue preserves original variant/affiliate URLs and rejects duplicate retailer paths',()=>{
 const first=queue.add([],capture());const duplicate=queue.add(first.items,{...capture(),url:'https://retailer.example/products/1/?affiliate=other'});
 assert.equal(duplicate.added,false);assert.equal(duplicate.items[0].url,capture().url);assert.equal(queue.decode(queue.encode(first.items))[0].url,capture().url);
});
test('capture queue supports 100 products, batches at most 10, and rejects unsafe transfer URLs',()=>{
 const list=Array.from({length:100},(_,i)=>capture(i));assert.equal(queue.validate(list).length,100);
 assert.throws(()=>queue.add(list,capture(100)),/full/);assert.throws(()=>queue.encode(list.slice(0,11)),/10/);
 assert.throws(()=>queue.add([],{...capture(),url:'javascript:alert(1)'}),/valid product/);
 assert.throws(()=>queue.decode('#rose-batch='+encodeURIComponent(JSON.stringify({version:5,items:[capture()]}))),/Unsupported/);
 assert.throws(()=>queue.decode('#rose-batch='+'x'.repeat(64000)),/oversized/);
});
test('batch payload requires a real name and selected department, forces unfeatured draft and retains precise affiliate URL',()=>{
 const d=batch.draftPayload({...capture(),status:'published',featured:true},'fashion',importer.normalize);
 assert.equal(d.status,'draft');assert.equal(d.featured,false);assert.equal(d.category,'fashion');assert.equal(d.url,capture().url);
 assert.equal(d.catalog.imported_price,'29.99');assert.equal(d.catalog.imported_currency,'USD');assert.equal(d.catalog.brand,'Fixture');
 assert.throws(()=>batch.draftPayload(capture(),'codes',importer.normalize),/department/);assert.throws(()=>batch.draftPayload({...capture(),name:''},'fashion',importer.normalize),/name/);
});
test('batch save checks duplicates before any insert, and never updates an existing product',async()=>{
 let inserts=0;const result=await batch.saveDraft(capture(),'beauty',{normalize:importer.normalize,findExisting:async()=>({id:'existing'}),insert:async()=>{inserts++;},read:async()=>{throw Error('not allowed')}});
 assert.deepEqual(result,{status:'existing',id:'existing'});assert.equal(inserts,0);
});
test('batch save verifies saved record and refuses mismatched readback',async()=>{
 let row;const api={normalize:importer.normalize,findExisting:async()=>null,insert:async o=>{row={...o,id:'new'};return [row]},read:async id=>{assert.equal(id,'new');return [row]}};
 assert.deepEqual(await batch.saveDraft(capture(),'fashion',api),{status:'saved',id:'new'});
 await assert.rejects(batch.saveDraft(capture(),'fashion',{...api,read:async()=>[{...row,status:'published'}]}),/could not be verified/);
 await assert.rejects(batch.saveDraft(capture(),'fashion',{...api,insert:async()=>[]}),/could not be verified/);
});
test('failed or unknown response can be retried without duplicating a committed item',async()=>{
 const rows=[];const api={normalize:importer.normalize,findExisting:async url=>rows.find(x=>queue.identity(x.url)===queue.identity(url)),insert:async o=>{rows.push({...o,id:'saved-before-timeout'});throw Error('Network timeout')},read:async()=>rows};
 await assert.rejects(batch.saveDraft(capture(),'fashion',api),/Network timeout/);
 assert.deepEqual(await batch.saveDraft(capture(),'fashion',api),{status:'existing',id:'saved-before-timeout'});assert.equal(rows.length,1);
});
test('extension popup queue survives reopening and only removes locally selected captures',async()=>{
 const store=new Map(),calls=[];
 function launch(){
  const elements=new Map();const node=()=>({hidden:true,disabled:false,textContent:'',children:[],replaceChildren(...x){this.children=x},append(...x){this.children.push(...x)}});
  const document={getElementById:id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id)},createElement:node};
  const localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
  const result=capture(),chrome={tabs:{query:async()=>[{id:42,url:result.url}],create:async args=>calls.push(args)},scripting:{executeScript:async()=>[{result}]}};
  vm.runInNewContext(fs.readFileSync('extension/product-importer/popup.js','utf8'),{document,chrome,window:{close(){}},RoseCaptureQueue:queue,roseCaptureProduct:()=>result,localStorage,URL});
  return elements;
 }
 let el=launch();await el.get('capture').onclick();el.get('queue-add').onclick();assert.equal(el.get('queue-count').textContent,'1');
 el=launch();assert.equal(el.get('queue-count').textContent,'1');await el.get('queue-open').onclick();
 const url=new URL(calls[0].url);assert.equal(queue.decode(url.hash)[0].url,capture().url);assert.equal(el.get('queue-count').textContent,'1');
 el.get('queue-remove').onclick();assert.equal(el.get('queue-count').textContent,'0');assert.equal(launch().get('queue-count').textContent,'0');
});
