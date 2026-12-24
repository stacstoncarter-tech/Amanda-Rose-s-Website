// The list, the loading and the failures of the comparison with private photos. The pictures themselves are stand-ins
// here ("3x4:face|hidden data" looks like "3x4:face"); tests/image-prepare-browser.cjs compares real ones.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const shape=text=>{const m=/^(\d+)x(\d+):/.exec(text);return m?[+m[1],+m[2]]:null},turned=(a,b)=>(a[0]===b[0]&&a[1]===b[1])||(a[0]===b[1]&&a[1]===b[0]);
const stand={size:b=>shape(new TextDecoder().decode(b)),couldBe:(p,wh)=>turned(shape(p),wh),alike:(a,b)=>a===b,picture:async b=>{const t=(await b.text()).split('|')[0];if(!shape(t))throw Error('No picture');return t}};
const load=()=>{const window={RoseImagePrepare:stand};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'..','rose-executive-reference.js'),'utf8'),{window,crypto,Blob,Uint8Array});return window.RoseReferenceCheck};
const own='references/a.png',blob=t=>new Blob([t]);
const store=(files,over={})=>{const reads=[],heads=[],lists=[],rows=Object.entries(files).map(([name,text])=>({name,id:name,metadata:{size:text.length}}));
 return {reads,heads,lists,list:async b=>{lists.push(b.offset);return rows.slice(b.offset,b.offset+b.limit)},read:async p=>{reads.push(p);return blob(files[p.slice(11)])},head:async p=>{heads.push(p);return blob(files[p.slice(11)].slice(0,8))},...over}};
const plain=o=>({...o,head:undefined});
test('finds the same picture although its hidden data differs, among every reference',async()=>{
 const files={'a.png':'3x4:face|camera','b.png':'3x4:pose|camera and place','c.png':'9x4:wide|x'};
 for(const s of [store(files),plain(store(files))]){assert.equal(await load().matches(blob('3x4:pose'),own,s),true);assert.equal(await load().matches(blob('3x4:pose|other'),own,s),true);assert.equal(await load().matches(blob('3x4:shoe'),own,s),false)}
});
test('identical bytes are refused even when they are no picture',async()=>{assert.equal(await load().matches(blob('3x4:face|x'),own,store({'a.png':'3x4:face|x'})),true)});
test('a reference of another shape is not loaded whole, and each one is loaded once until the page locks',async()=>{
 const s=store({'a.png':'3x4:face|camera','b.png':'9x4:wide|camera'}),check=load();
 assert.equal(await check.matches(blob('3x4:shoe'),own,s),false);assert.deepEqual(s.reads,['references/a.png']);
 assert.equal(await check.matches(blob('4x3:boot'),own,s),false);assert.equal(s.reads.length,1);assert.equal(s.heads.length,2);
 check.forget();await check.matches(blob('3x4:shoe'),own,s);assert.equal(s.reads.length,2);
});
test('when the first part cannot be read or tells nothing, the whole file is loaded',async()=>{
 for(const head of [async()=>{throw Error('no ranges')},async()=>null,async()=>blob(''),async()=>blob('??')]){const s=store({'a.png':'3x4:face|camera'},{head});assert.equal(await load().matches(blob('3x4:face'),own,s),true);assert.equal(s.reads.length,1)}
 const s=store({'a.png':'3x4:face|camera'},{head:async()=>{throw Object.assign(Error('locked'),{stopped:true})}});await assert.rejects(load().matches(blob('3x4:face'),own,s),/locked/);
});
test('a reference without a known size is loaded, and folders are ignored',async()=>{
 const s=store({'a.png':'3x4:face'},{list:async()=>[{name:'old',id:null,metadata:null},{name:'a.png',id:'1',metadata:null}]});assert.equal(await load().matches(blob('3x4:face'),own,s),true);assert.equal(s.reads.length+s.heads.length>0,true);
});
test('long lists are read to the end, and progress is told',async()=>{
 const files=Object.fromEntries(Array.from({length:1000},(_,i)=>['f'+i+'.png','3x4:n'+i]));files['a.png']='3x4:face';files['z.png']='3x4:late';
 const s=store(files);let last;s.progress=(n,all)=>{last=[n,all]};assert.equal(await load().matches(blob('3x4:late|x'),own,s),true);assert.deepEqual(s.lists,[0,1000]);assert.equal(last[1],1002);
});
test('product-only artwork: every saved reference is given; with none saved there is nothing to compare',async()=>{
 assert.equal(await load().matches(blob('3x4:face'),[],store({})),false);assert.equal(await load().matches(blob('3x4:face'),[own],store({'a.png':'3x4:face|x'})),true);await assert.rejects(load().matches(blob('3x4:face'),[own],store({})));
});
test('anything that prevents the comparison is an error, never "no match"',async()=>{
 const fail=async()=>{throw Error('offline')},art=blob('3x4:shoe'),files={'a.png':'3x4:face'};
 for(const [o,s] of [[own,store(files,{list:fail})],[own,plain(store(files,{read:fail}))],[own,store(files,{list:async()=>null})],[own,store({})],[undefined,store(files)],['references/gone.png',store(files)],[own,plain(store(files,{read:async()=>({message:'x'})}))],[own,plain(store(files,{read:async()=>blob('')}))],[own,store({'a.png':'unreadable'})]])await assert.rejects(load().matches(art,o,s));
 await assert.rejects(load().matches(blob('unreadable'),own,store(files)));
});
