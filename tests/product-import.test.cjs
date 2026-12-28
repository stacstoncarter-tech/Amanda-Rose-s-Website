const {test}=require('node:test'),assert=require('node:assert/strict');const fs=require('node:fs'),vm=require('node:vm');const importer=require('../rose-product-import.js');const captureSource=fs.readFileSync('extension/product-importer/capture.js','utf8');
function capture({url='https://www.fashionnova.com/products/test?affiliate=amanda',product,graph,metas={},h1='Sample product',canonical,images=[]}={}){const document={querySelectorAll(selector){if(selector==='script[type="application/ld+json"]')return [{textContent:JSON.stringify(graph||product||{})}];if(selector==='img[alt]')return images;return []},querySelector(selector){if(selector==='h1')return {textContent:h1};if(selector==='link[rel="canonical"]')return canonical?{href:canonical}:null;const match=selector.match(/meta\[property="([^"]+)"\]/);return match&&metas[match[1]]?{content:metas[match[1]]}:null}};const context={document,location:{href:url},URL,Date};vm.createContext(context);return vm.runInContext(captureSource+';roseCaptureProduct()',context)}
const p={'@type':'Product',name:'Test dress',description:'<p>Soft & comfortable</p>',brand:{name:'Fashion Nova'},image:'/dress.webp',offers:{price:'29.99',priceCurrency:'USD'}};
test('captures JSON-LD and preserves original affiliate URL',()=>{const o=capture({product:p});assert.equal(o.name,'Test dress');assert.equal(o.price,'29.99');assert.equal(o.image,'https://www.fashionnova.com/dress.webp');assert.match(o.url,/affiliate=amanda/);assert.equal(o.description,'Soft & comfortable')});
test('Aerie graph and Halara metadata fallbacks',()=>{assert.equal(capture({url:'https://www.ae.com/us/en/p/test',graph:{'@graph':[{'@type':'Product',name:'Aerie top',image:'https://images.example/top.jpg'}]}}).brand,'Aerie');assert.equal(capture({url:'https://www.halara.com/products/top',metas:{'og:title':'Halara top','og:image':'/top.jpg'}}).brand,'Halara')});
test('ignores aggregate price ranges and warns about missing fields',()=>{const o=capture({product:{'@type':'Product',name:'Ranged',offers:{lowPrice:10,highPrice:20,priceCurrency:'USD'}}});assert.equal(o.price,'');assert.ok(o.warnings.length>0)});
test('selects exact product path over recommendations',()=>{const o=capture({graph:[{...p,name:'Recommendation',url:'/products/other'},{...p,name:'Selected',url:'/products/test'}]});assert.equal(o.name,'Selected')});
test('does not select arbitrary product from a list',()=>{const o=capture({graph:[{...p,name:'First',url:'/products/one'},{...p,name:'Second',url:'/products/two'}]});assert.notEqual(o.name,'First');assert.match(o.warnings[0],/Several products/)});
test('rejects non-HTTPS pages and unsafe images',()=>{assert.throws(()=>capture({url:'http://example.com'}),/HTTPS/);assert.equal(capture({product:{...p,image:'javascript:alert(1)'}}).image,'')});
test('validates incoming capture and strips unknown fields',()=>{const o=importer.normalize({...capture({product:p}),extra:'not retained'});assert.equal(o.name,'Test dress');assert.equal(o.extra,undefined);assert.throws(()=>importer.normalize({version:2}),/Unsupported/);assert.throws(()=>importer.normalize({version:1,url:'javascript:alert(1)'}),/HTTPS/)});
test('deduplicates tracking variations without rewriting affiliate links',()=>{const rows=[{id:'existing',url:'https://www.ae.com/us/en/p/top/?affiliate=old'}];assert.equal(importer.duplicate(rows,'https://ae.com/us/en/p/top?affiliate=new').id,'existing');const o=importer.normalize({version:1,url:'https://ae.com/us/en/p/top?affiliate=new'});assert.match(o.url,/affiliate=new/)});
test('price requires currency and valid numeric format',()=>{assert.equal(importer.normalize({version:1,url:'https://example.com',price:'10',currency:''}).price,'');assert.equal(importer.normalize({version:1,url:'https://example.com',price:'-10',currency:'USD'}).price,'')});
test('extension declares only on-demand page permissions',()=>{const m=JSON.parse(fs.readFileSync('extension/product-importer/manifest.json'));assert.deepEqual(m.permissions,['activeTab','scripting']);assert.equal(m.host_permissions,undefined);assert.equal(m.background,undefined);for(const path of ['capture.js','popup.js'])new vm.Script(fs.readFileSync('extension/product-importer/'+path,'utf8'))});

const group={'@type':'ProductGroup',url:'/products/test',name:'Coat',brand:{name:'Fashion Nova'},image:'/coat.jpg',hasVariant:[{...p,offers:{price:'74.99',priceCurrency:'USD',url:'/products/test?variant=small'}},{...p,offers:{price:'74.99',priceCurrency:'USD',url:'/products/test?variant=large'}}]};
test('ProductGroup uses its own details and common exact variant price',()=>{const o=capture({product:group});assert.equal(o.name,'Coat');assert.equal(o.price,'74.99')});
test('ProductGroup rejects mixed variant prices unless URL selects a variant',()=>{const mixed={...group,hasVariant:[group.hasVariant[0],{...group.hasVariant[1],offers:{...group.hasVariant[1].offers,price:'89.99'}}]};assert.equal(capture({product:mixed,metas:{'product:price:amount':'74.99'}}).price,'');assert.equal(capture({product:mixed,url:'https://www.fashionnova.com/products/test?variant=large&affiliate=amanda'}).price,'89.99')});

test('ordinary Product rejects ambiguous offer arrays instead of reporting first price',()=>{
 const o=capture({product:{...p,offers:[{price:'10',priceCurrency:'USD'},{price:'22',priceCurrency:'USD'}]},metas:{'product:price:amount':'10','product:price:currency':'USD'}});
 assert.equal(o.price,'');
});
test('ordinary Product selects only an exact variant offer on the same retailer path',()=>{
 const product={...p,offers:[{price:'10',priceCurrency:'USD',url:'/products/test?variant=a'},{price:'22',priceCurrency:'USD',url:'/products/test?variant=b'}]};
 assert.equal(capture({product,url:'https://www.fashionnova.com/products/test?variant=b&affiliate=amanda'}).price,'22');
});
test('structured image arrays skip invalid candidates instead of dropping usable image',()=>{
 assert.equal(capture({product:{...p,image:['data:image/png;base64,123',{contentUrl:'/valid.webp'}]}}).image,'https://www.fashionnova.com/valid.webp');
});
test('a single unrelated structured recommendation does not take over the selected page',()=>{
 const o=capture({product:{...p,url:'/products/recommended',name:'Unrelated dress'},metas:{'og:title':'Selected product','og:image':'/selected.jpg'}});
 assert.equal(o.name,'Selected product');assert.equal(o.image,'https://www.fashionnova.com/selected.jpg');assert.equal(o.price,'');
});
test('unlisted selected variant is not assigned a different variant price',()=>{
 const product={...p,offers:[{price:'10',priceCurrency:'USD',url:'/products/test?variant=a'}]};
 assert.equal(capture({product,url:'https://www.fashionnova.com/products/test?variant=b'}).price,'');
 assert.equal(capture({product:group,url:'https://www.fashionnova.com/products/test?variant=unlisted'}).price,'');
});
test('same exact offer amounts across array are safe, but incomplete variants are not',()=>{
 assert.equal(capture({product:{...p,offers:[{price:10,priceCurrency:'USD'},{price:'10.00',priceCurrency:'USD'}]}}).price,'10');
 assert.equal(capture({product:{...group,hasVariant:[group.hasVariant[0],{name:'No price'}]}}).price,'');
});

test('packaged download exactly matches the six extension files',()=>{
 const {execFileSync}=require('node:child_process');
 execFileSync('python3',['-c',[
  'from pathlib import Path',
  'from zipfile import ZipFile',
  'files={p.name:p.read_bytes() for p in Path("extension/product-importer").iterdir() if p.is_file()}',
  'with ZipFile("downloads/amanda-rose-product-importer.zip") as z:',
  ' assert set(z.namelist())==set(files)',
  ' assert all(z.read(k)==v for k,v in files.items())'
 ].join('\n')]);
});
test('popup captures only the active tab and hands off the reviewed payload',async()=>{
 const elements=new Map(),calls=[];
 const result=capture({product:p});
 const node=()=>({hidden:true,disabled:false,textContent:'',replaceChildren(...children){this.children=children}});
 const document={getElementById:id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id)},createElement:node};
 const chrome={tabs:{query:async args=>{calls.push(args);return [{id:42,url:result.url}]},create:async args=>{calls.push(args)}},scripting:{executeScript:async args=>{calls.push(args);return [{result}]}}};
 const window={close(){calls.push('close')}};
 vm.runInNewContext(fs.readFileSync('extension/product-importer/popup.js','utf8'),{document,chrome,window,roseCaptureProduct:()=>result});
 await elements.get('capture').onclick();assert.equal(elements.get('preview').hidden,false);
 assert.equal(calls[1].target.tabId,42);assert.equal(calls.length,2);
 await elements.get('open').onclick();
 const url=new URL(calls[2].url);assert.equal(url.origin,'https://amanda-rose-website.vercel.app');
 assert.equal(JSON.parse(decodeURIComponent(url.hash.slice('#rose-import='.length))).url,result.url);
 assert.equal(calls[3],'close');
});
test('extension and phone capture work on a store nobody prepared for',()=>{
 const url='https://www.anthropologie.com/shop/fixture-dress?color=011&ranMID=1',product={'@type':'Product',name:'Fixture dress',brand:{name:'Fixture Label'},image:['//images.fixture.invalid/a.jpg'],offers:{price:'168.00',priceCurrency:'USD'}};
 const o=importer.normalize(JSON.parse(JSON.stringify(capture({url,product}))));
 assert.deepEqual([o.name,o.brand,o.price,o.currency,o.image,o.url],['Fixture dress','Fixture Label','168.00','USD','https://images.fixture.invalid/a.jpg',url]);
 const shared=require('../rose-mobile-capture.js').parseFragment('#rose-url='+encodeURIComponent(url));assert.equal(shared.data.url,url);
 const empty=capture({url:'https://shop.fixture-two.com/item/7',product:{},h1:'Plain page'});assert.equal(empty.name,'Plain page');assert.equal(empty.price,'');assert.equal(empty.brand,'');assert(empty.warnings.some(w=>/Missing image/.test(w)));
});
