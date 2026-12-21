const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const importer=require('../rose-product-import.js');
const source=fs.readFileSync('rose-product-import-ui.js','utf8');
const key='rose-pending-product-capture-v1';
const capture={version:1,name:'QA dress',brand:'Fixture',url:'https://vendor.example/dress?variant=2&affiliate=amanda',price:'19.99',currency:'USD',warnings:['Check logo.']};
const fragment=d=>'#rose-import='+encodeURIComponent(JSON.stringify(d));
function fixture({hash=fragment(capture),storage=new Map(),signedIn=false,fail=false,unsaved=false,allowReplace=true,storageDenied=false}={}){
 const calls=[],location={hash,pathname:'/offer-editor.html',search:''};
 function node(tag){return {tag,children:[],textContent:'',disabled:false,hidden:false,append(...nodes){this.children.push(...nodes)},prepend(n){this.children.unshift(n)},setAttribute(){},remove(){this.removed=true}}}
 const main=node('main'),workspace={hidden:!signedIn},form={querySelectorAll(){return unsaved?[{value:'Existing'}]:[]},scrollIntoView(){calls.push('scroll')}};
 const sessionStorage={setItem(k,v){if(storageDenied)throw Error('denied');storage.set(k,v)},getItem(k){if(storageDenied)throw Error('denied');return storage.get(k)||null},removeItem(k){if(storageDenied)throw Error('denied');storage.delete(k)}};
 const document={querySelector:()=>main,createElement:node,getElementById:id=>id==='workspace'?workspace:form};
 const history={replaceState(a,b,c){calls.push(c);location.hash=''}};
 const window={RoseOfferEditor:{async applyCapture(data){calls.push(data);if(fail)throw Error('Network unavailable');return 'Captured details filled in as a new draft.'}}};
 vm.runInNewContext(source,{document,window,location,history,sessionStorage,RoseProductImport:importer,URL,Date,confirm:()=>allowReplace});
 const panel=main.children[0],buttons=panel?.children.filter(x=>x.tag==='button')||[],status=panel?.children.at(-1);
 return {main,panel,apply:buttons[0],discard:buttons[1],status,workspace,calls,storage,location};
}
test('capture survives refresh and sign-in, requires apply, then removes pending data',async()=>{
 const first=fixture();
 assert.equal(first.location.hash,'');
 assert.ok(first.storage.has(key));
 await first.apply.onclick();
 assert.match(first.status.textContent,/Sign in/);
 assert.equal(first.calls.length,1);
 const resumed=fixture({hash:'',storage:first.storage,signedIn:true});
 assert.equal(resumed.panel.children[0].textContent,'Resume captured product');
 assert.ok(resumed.panel.children.some(n=>n.tag==='ul'));
 await resumed.apply.onclick();
 assert.equal(resumed.calls[0].url,capture.url);
 assert.equal(resumed.calls[0].price,'19.99');
 assert.equal(resumed.storage.has(key),false);
 assert.equal(resumed.apply.disabled,true);
 assert.equal(resumed.discard.hidden,true);
 assert.equal(fixture({hash:'',storage:first.storage}).panel,undefined);
});
test('failed apply keeps the capture and enables retry without an automatic save',async()=>{
 const f=fixture({signedIn:true,fail:true});
 await f.apply.onclick();
 assert.match(f.status.textContent,/Network unavailable/);
 assert.equal(f.apply.disabled,false);
 assert.equal(f.discard.disabled,false);
 assert.ok(f.storage.has(key));
});
test('discard removes capture without changing the offer form',()=>{
 const f=fixture({signedIn:true});f.discard.onclick();
 assert.equal(f.storage.has(key),false);assert.equal(f.panel.removed,true);
 assert.equal(f.calls.length,1);
});
test('expired capture is erased and a new capture replaces the previous one',()=>{
 const f=fixture();let value=JSON.parse(f.storage.get(key));value.received=Date.now()-7200001;
 f.storage.set(key,JSON.stringify(value));
 assert.equal(fixture({hash:'',storage:f.storage}).panel,undefined);
 assert.equal(f.storage.has(key),false);
 const old=fixture(),next=fixture({storage:old.storage,hash:fragment({...capture,name:'Different product'})});
 assert.equal(JSON.parse(next.storage.get(key)).capture.name,'Different product');
});
test('invalid incoming capture clears stale handoff and safely removes fragment',()=>{
 const f=fixture(),bad=fixture({storage:f.storage,hash:fragment({...capture,url:'javascript:alert(1)'})});
 assert.equal(bad.storage.has(key),false);assert.match(bad.panel.textContent,/could not be loaded/);
 assert.equal(bad.location.hash,'');
});
test('disabled sessionStorage still allows explicit use while page is open',async()=>{
 const f=fixture({signedIn:true,storageDenied:true});
 assert.match(f.panel.children[2].textContent,/recovery on refresh is unavailable/);
 await f.apply.onclick();assert.equal(f.calls[1].url,capture.url);
});
test('canceling replacement preserves the pending item and unsaved form',async()=>{
 const f=fixture({signedIn:true,unsaved:true,allowReplace:false});
 await f.apply.onclick();assert.equal(f.calls.length,1);assert.equal(f.storage.has(key),true);
});
