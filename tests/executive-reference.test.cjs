const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const window={};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'..','rose-executive-reference.js'),'utf8'),{window,crypto,Blob,Uint8Array});
const {matches}=window.RoseReferenceCheck,own='references/a.png';
const store=(files,over={})=>{const reads=[],lists=[],rows=Object.entries(files).map(([name,text])=>({name,id:name,metadata:{size:text.length}}));
 return {reads,lists,list:async b=>{lists.push(b.offset);return rows.slice(b.offset,b.offset+b.limit)},read:async p=>{reads.push(p);return new Blob([files[p.slice(11)]])},...over}};
test('finds an exact copy of any reference and downloads only files of the same size',async()=>{
 let s=store({'a.png':'likeness','b.png':'pose photo','c.png':'pose  shot'});assert.equal(await matches(new Blob(['likeness']),own,s),true);assert.deepEqual(s.reads,['references/a.png']);
 s=store({'a.png':'likeness','b.png':'pose photo','c.png':'pose  shot'});assert.equal(await matches(new Blob(['pose  shot']),own,s),true);assert.deepEqual(s.reads,['references/b.png','references/c.png']);
 s=store({'a.png':'likeness'});assert.equal(await matches(new Blob(['finished artwork']),own,s),false);assert.deepEqual(s.reads,[]);
 s=store({'a.png':'likeness'});assert.equal(await matches(new Blob(['LIKENESS']),own,s),false);
});
test('a reference without a known size is downloaded, and folders are ignored',async()=>{
 const s=store({'a.png':'likeness'},{list:async()=>[{name:'old',id:null,metadata:null},{name:'a.png',id:'1',metadata:null}]});assert.equal(await matches(new Blob(['likeness']),own,s),true);assert.equal(s.reads.length,1);
});
test('long lists are read to the end',async()=>{
 const files=Object.fromEntries(Array.from({length:1000},(_,i)=>['f'+i+'.png','x'.repeat(3)]));files['a.png']='likeness';files['z.png']='late reference';
 const s=store(files);assert.equal(await matches(new Blob(['late reference']),own,s),true);assert.deepEqual(s.lists,[0,1000]);
});
test('anything that prevents the comparison is an error, never "no match"',async()=>{
 const fail=async()=>{throw Error('offline')},blob=new Blob(['likeness']),files={'a.png':'likeness'};
 for(const [o,s] of [[own,store(files,{list:fail})],[own,store(files,{read:fail})],[own,store(files,{list:async()=>null})],[own,store({})],[undefined,store(files)],['references/gone.png',store(files)],[own,store(files,{read:async()=>({message:'x'})})],[own,store(files,{read:async()=>new Blob([])})]])await assert.rejects(matches(blob,o,s));
});
