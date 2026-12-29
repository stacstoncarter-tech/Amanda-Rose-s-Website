// The list, the loading and the failures of the comparison with private photos. The pictures themselves are stand-ins
// here ("3x4:face|hidden data" looks like "3x4:face"); tests/image-prepare-browser.cjs compares real ones.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const shape=text=>{const m=/^(\d+)x(\d+):/.exec(text);return m?[+m[1],+m[2]]:null},turned=(a,b)=>(a[0]===b[0]&&a[1]===b[1])||(a[0]===b[1]&&a[1]===b[0]);
const real=require('../rose-image-prepare.js');
const stand={size:b=>shape(new TextDecoder().decode(b)),couldBe:(p,wh)=>turned(shape(p),wh),alike:(a,b)=>a===b,views:async b=>{const t=(await b.text()).split('|')[0];if(!shape(t))throw Error('No picture');return [t]},saysAI:n=>/SAID/.test(n),byWorker:a=>real.byWorker(a),machine:a=>/OWN/.test(a.source_note)||real.byWorker(a),differs:n=>/not (\S+)/.exec(n||'')?.[1].split(',')||[],declaresAI:async b=>/FIRM/.test(new TextDecoder().decode(b)),own:n=>n};
const load=()=>{const window={RoseImagePrepare:stand};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'..','rose-executive-reference.js'),'utf8'),{window,crypto,Blob,Uint8Array});return window.RoseReferenceCheck};
const own='references/a.png',blob=t=>new Blob([t]);
const store=(files,over={})=>{const reads=[],heads=[],lists=[],rows=Object.entries(files).map(([name,text])=>({name,id:name,metadata:{size:text.length}}));
 return {reads,heads,lists,list:async b=>{lists.push(b.offset);return rows.slice(b.offset,b.offset+b.limit)},read:async p=>{reads.push(p);return blob(files[p.slice(11)])},head:async p=>{heads.push(p);return blob(files[p.slice(11)].slice(0,8))},part:8,...over}};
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
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('after a failure or a match the others start nothing and stay silent',async()=>{
 const files=Object.fromEntries('abcdefgh'.split('').map(n=>[n+'.png','3x4:n'+n]));
 for(const [bad,answer] of [['b',async()=>{throw Error('offline')}],['b',async()=>blob('3x4:shoe')]]){
  const told=[],s=plain(store(files)),read=s.read;s.read=async p=>{const n=p.slice(11,12);if(n===bad){await wait(5);return answer()}await wait(200);return read(p)};s.progress=(...x)=>told.push(x);
  const result=await load().matches(blob('3x4:shoe'),own,{...s,list:async()=>Object.keys(files).map(name=>({name,id:name,metadata:null}))}).catch(e=>e.message),before=[told.length,s.reads.length];await wait(400);
  assert([true,'offline'].includes(result));assert.deepEqual([told.length,s.reads.length],before.map((n,i)=>i?2:0),'progress and new work after the end');
 }
 // A sign-out in the middle ends it the same way.
 const told=[],s=plain(store(files)),read=s.read,check=load();s.read=async p=>{await wait(15);return read(p)};s.progress=(...x)=>told.push(x);const job=check.matches(blob('3x4:shoe'),own,s);await wait(5);check.forget();await assert.rejects(job,/Stopped/);await wait(60);assert.deepEqual([told.length,s.reads.length],[0,3]);
});
test('a private photo of another size than listed is refused, and the damaged one is named',async()=>{
 const files={'a.png':'3x4:face','b.png':'3x4:pose|camera'};
 for(const [text,name] of [['3x4:pose|cam','shorter'],['3x4:pose|camera and more','longer'],['','empty'],['3x4:shoe','cut to another picture']])for(const part of [true,false]){const s=store(files,{read:async p=>blob(p===own?files['a.png']:text),...(part?{head:async p=>blob((p===own?files['a.png']:text).slice(0,8))}:{head:undefined})});await assert.rejects(load().matches(blob('3x4:shoe'),own,s),e=>e.unreadable===true&&e.path==='references/b.png',name)}
 await assert.rejects(load().matches(blob('3x4:shoe'),own,store({...files,'b.png':'unreadable'})),e=>e.unreadable&&e.path==='references/b.png');
 await assert.rejects(load().matches(blob('3x4:shoe'),own,plain(store(files,{read:async p=>{if(p===own)return blob(files['a.png']);throw Object.assign(Error('Object not found'),{status:404})}}))),e=>e.unreadable&&e.path==='references/b.png');
 await assert.rejects(load().matches(blob('3x4:shoe'),own,plain(store(files,{read:async()=>{throw Object.assign(Error('x'),{status:500})}}))),e=>!e.unreadable,'a passing failure is not called damage');
 await assert.rejects(load().matches(blob('3x4:shoe'),'references/gone.png',store(files)),e=>e.missing===true);await assert.rejects(load().matches(blob('3x4:shoe'),own,store({})),e=>!e.missing);
});
test('every saved AI record of the same picture is found; files that said so come first; damaged ones are reported',async()=>{
 const art=(id,note,type,text)=>({id,kind:'campaign_image',object_path:'references/'+id,source_note:note,image_type:type,text}),run=(rows,b,over={})=>{const s=store(Object.fromEntries(rows.map(r=>[r.id,r.text])));return load().savedAI(blob(b),{rows:async n=>rows.slice(n,n+1000),...s,...over})},ids=r=>r.matches.map(m=>m.asset.id+(m.said?'!':'')+(m.known?'?':'')).join(),lost=r=>r.skipped.map(a=>a.id).join();
 const both=[art('p','mine','photo','3x4:lamp'),art('q','mine','ai','3x4:lamp|x'),art('c','SAID','ai','3x4:lamp'),art('o','SAID OWN','ai','3x4:lamp'),art('f','mine','ai','3x4:lamp|FIRM'),art('b','mine','ai','3x4:bag')];
 let r=await run(both,'3x4:lamp');assert.equal(ids(r),'o!,f!,c,q','a file that says AI counts also when its note does not say so');assert.equal(await r.matches[0].blob.text(),'3x4:lamp');
 assert.equal(ids(await run(both,'3x4:lamp',{except:'o',note:'not q,c'})),'f!,c?,q?');assert.equal(ids(await run(both,'4x3:hat')),'');assert.equal(ids(await run([art('r','SAID','photo','3x4:lamp')],'3x4:lamp')),'r');
 // A picture of the image worker counts like a file that says AI, whatever its note was changed to. Only its path says so.
 const path='campaigns/'+'1'.repeat(8)+'-1111-4111-8111-111111111111/22222222-2222-8222-8222-222222222222.png',draft={...art('w','Changed by hand','ai','3x4:lamp'),object_path:path};
 r=await run([art('q','mine','ai','3x4:lamp|x'),draft],'3x4:lamp',{read:async x=>blob(x===path?'3x4:lamp':'3x4:lamp|x'),head:undefined,list:async({prefix,offset})=>offset?[]:prefix.startsWith('campaigns/')?[{id:'1',name:path.split('/').pop(),metadata:{size:8}}]:[{id:'2',name:'q',metadata:{size:10}}]});assert.equal(ids(r),'w!,q');
 assert.equal(real.machine(draft),true);for(const other of [path.replace('-8222-8','-4222-8'),'references/22222222-2222-8222-8222-222222222222.png'])assert.equal(real.machine({...draft,object_path:other}),false);
 // Damaged, not complete, or not in the list: reported, never "another picture".
 r=await run([art('d','mine','ai','broken'),art('q','mine','ai','3x4:lamp')],'3x4:lamp');assert.deepEqual([ids(r),lost(r)],['q','d']);
 for(const part of [true,false])for(const text of ['3x4:lam','3x4:lamp and more']){r=await run([art('q','mine','ai','3x4:lamp|x')],'3x4:lamp',{read:async()=>blob(text),...(part?{}:{head:undefined})});assert.deepEqual([ids(r),lost(r)],['','q'],text)}
 r=await run([art('q','mine','ai','3x4:lamp')],'3x4:lamp',{list:async()=>[]});assert.deepEqual([ids(r),lost(r)],['','q']);
 for(const over of [{read:async()=>{throw Error('offline')},head:undefined},{list:async()=>{throw Error('offline')}},{list:async()=>null},{rows:async()=>null}])await assert.rejects(run([art('q','mine','ai','3x4:lamp')],'3x4:lamp',over));
 const many=Array.from({length:1200},(_,i)=>art('m'+i,'mine','ai','3x4:m'+i));assert.equal(ids(await run(many,'3x4:m1150')),'m1150');
});
