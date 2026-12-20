const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
require('../rose-product-import.js');
const {parseFragment,parseStored}=require('../rose-mobile-capture.js');
const script=fs.readFileSync('downloads/amanda-rose-safari-capture.js','utf8');
const source=fs.readFileSync('extension/product-importer/capture.js','utf8').replace("if(typeof module!=='undefined')module.exports=roseCaptureProduct;","").trim();
const url='https://www.fashionnova.com/products/qa?variant=123&affiliate=sample';
function invoke(href=url,product={'@type':'Product',name:'QA dress',description:'QA test item',brand:{name:'QA brand'},image:'/dress.png',offers:{price:'29.99',priceCurrency:'USD'}}){
 let result;const document={querySelectorAll(sel){if(sel==='script[type="application/ld+json"]')return [{textContent:JSON.stringify(product)}];return []},querySelector(){return null}};
 vm.runInNewContext(script,{document,location:{href},URL,Date,encodeURIComponent,completion:x=>{assert.equal(result,undefined);result=x}});
 return result;
}
test('Safari shortcut uses exact desktop extractor and opens fixed site fragment',()=>{assert(script.startsWith(source));const handoff=invoke(),u=new URL(handoff);assert.equal(u.origin,'https://amanda-rose-website.vercel.app');assert.equal(u.pathname,'/mobile-capture.html');assert.equal(u.search,'');const x=parseFragment(u.hash);assert.equal(x.source,'safari_share');assert.equal(x.data.name,'QA dress');assert.equal(x.data.url,url);assert.equal(x.data.price,'29.99');assert.equal(x.data.image,'https://www.fashionnova.com/dress.png')});
test('URL-only fragment preserves query, rejects credentials and unsafe protocol',()=>{const x=parseFragment('#rose-url='+encodeURIComponent(url));assert.equal(x.data.url,url);assert.equal(x.source,'mobile_link');assert.throws(()=>parseFragment('#rose-url='+encodeURIComponent('javascript:alert(1)')),/HTTPS/);assert.throws(()=>parseFragment('#rose-url='+encodeURIComponent('https://user:password@example.com/p')),/HTTPS/);assert.throws(()=>parseFragment('#rose-import='+'x'.repeat(24001)),/large/);assert.throws(()=>parseFragment('#rose-import=%bad'));assert.throws(()=>parseFragment('#rose-error'),/HTTPS/)});
test('pending capture can safely restore after page reload without version confusion',()=>{const x=parseFragment('#rose-url='+encodeURIComponent(url)),y=parseStored(JSON.stringify(x));assert.equal(y.data.url,url);assert.equal(y.source,'mobile_link');assert.throws(()=>parseStored(JSON.stringify({source:'other',data:x.data})),/Invalid/)});
test('unsafe Safari page opens an error route, never forwards page data',()=>{assert.equal(new URL(invoke('http://example.com')).hash,'#rose-error');assert.equal(new URL(invoke('https://user:pass@example.com/p')).hash,'#rose-error')});
