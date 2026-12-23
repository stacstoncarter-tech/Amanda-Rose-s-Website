// The calendar changes dates only. Whether an item is a draft or published is chosen in its editor.
// Runs the real page scripts against a small stand-in for the browser and a fake API. Synthetic data.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const page=[...read('publishing-calendar.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n'),extra=read('rose-schedule-extra.js');
const settle=async()=>{for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r))};

async function open(items){
 const ids={},patches=[],tables={creator_content:[],shopping_offers:[]};
 for(const o of items)tables[o.title?'creator_content':'shopping_offers'].push({created_at:'2026-12-01T00:00:00Z',...o});
 class El{
  constructor(){this.kids=[];this.dataset={};this.style={};this.on={};this.textContent='';this.value='';this.classList={add(){},toggle(){}}}
  set id(v){this._id=v;ids[v]=this} get id(){return this._id}
  append(...k){this.kids.push(...k)} replaceChildren(...k){this.kids=k} insertBefore(n){this.kids.push(n)} remove(){delete ids[this._id]}
  addEventListener(n,f){this.on[n]=f} setAttribute(){} scrollIntoView(){} get parentElement(){return this}
  all(){return this.kids.flatMap(k=>[k,...(k.all?.()||[])])}
  querySelectorAll(){return []} querySelector(q){const n=/\[name=(\w+)\]/.exec(q)?.[1];return this.all().find(k=>k.name===n)}
 }
 const document={readyState:'loading',addEventListener(){},createElement:()=>new El(),querySelectorAll:()=>[],getElementById:id=>id==='schedule-editor'?ids[id]||null:ids[id]||(ids[id]=Object.assign(new El(),id==='filter'?{value:'all'}:{}))};
 const fetch=async(url,opts={})=>{
  const u=new URL(url),table=u.pathname.split('/').pop();let data=structuredClone(tables[table]||[]);
  if(opts.method==='PATCH'){const body=JSON.parse(opts.body),id=u.searchParams.get('id').slice(3);patches.push({table,id,body});Object.assign(tables[table].find(x=>x.id===id),body);data=null}
  return {ok:true,status:200,json:async()=>data};
 };
 const session={ensure:async()=>({access_token:'t'}),read:()=>({}),problem:()=>''};
 const window={ROSE_SUPABASE:{url:'https://project.supabase.invalid',key:'k'},RoseAdminSession:session,addEventListener(){},dispatchEvent(){},location:{reload(){}}};
 class FormData{constructor(f){this.f=f}get(n){return this.f.querySelector('[name='+n+']')?.value??null}}
 const context=vm.createContext({window,document,fetch,FormData,Event:class{},URL,queueMicrotask,setTimeout,console,structuredClone});
 vm.runInContext(extra,context);vm.runInContext(page,context);await settle();
 const text=id=>ids[id].all().map(k=>k.textContent);
 return {ids,patches,tables,text,
  async edit(label){const entry=ids.departments.all().find(k=>k.className==='entry'&&k.all().some(x=>x.textContent===label));entry.all().find(k=>k.textContent==='Schedule').onclick();await settle();return ids['schedule-editor']},
  async drag(label,to){const chip=ids.calendar.all().find(k=>k.draggable&&k.textContent.endsWith(label));let data;chip.on.dragstart({dataTransfer:{setData:(_,d)=>data=d}});
   const cell=ids.calendar.kids.filter(k=>k.on.drop)[to];await cell.on.drop({preventDefault(){},dataTransfer:{getData:()=>data}});await settle()}};
}
const soon=(()=>{const d=new Date();d.setDate(15);d.setHours(12,0,0,0);return d.toISOString()})();
const item=(kind,status,dates={})=>({id:kind+'-'+status,status,publish_at:soon,unpublish_at:null,...(kind==='content'?{title:kind+' '+status}:{name:kind+' '+status,category:kind==='code'?'codes':'beauty'}),...dates});

for(const kind of ['content','product','code'])for(const status of ['draft','published']){
 const name=kind+' '+status,table=kind==='content'?'creator_content':'shopping_offers',only=(p,o)=>{assert.equal(p.patches.length,1);assert.deepEqual(Object.keys(p.patches[0].body).sort(),['publish_at','unpublish_at']);assert.equal(p.tables[table].find(x=>x.id===o.id).status,status)};
 test(name+': saving a schedule changes only the dates',async()=>{
  const o=item(kind,status),p=await open([o]),panel=await p.edit(name);
  panel.querySelector('[name=publish_at]').value='2027-02-03T09:00';panel.querySelector('[name=unpublish_at]').value='2027-02-04T09:00';
  panel.onsubmit({preventDefault(){}});await settle();only(p,o);
  assert.equal(p.patches[0].body.publish_at,new Date('2027-02-03T09:00').toISOString());
  assert.equal(/still a draft/.test(p.ids.status.textContent),status==='draft');
 });
 test(name+': removing the schedule does not publish or unpublish',async()=>{
  const o=item(kind,status),p=await open([o]),panel=await p.edit(name);
  panel.all().find(k=>k.textContent==='Remove scheduling').onclick();await settle();only(p,o);
  assert.deepEqual(p.patches[0].body,{publish_at:null,unpublish_at:null});
 });
 test(name+': dragging to another day changes only the dates',async()=>{
  const o=item(kind,status),p=await open([o]);await p.drag(name,0);only(p,o);assert.notEqual(p.patches[0].body.publish_at,soon);
 });
}
test('an item made a draft elsewhere stays a draft when an older calendar tab saves dates',async()=>{
 const o=item('product','published'),p=await open([o]),panel=await p.edit('product published');
 p.tables.shopping_offers[0].status='draft';panel.onsubmit({preventDefault(){}});await settle();
 assert.equal(p.tables.shopping_offers[0].status,'draft');assert.match(p.ids.status.textContent,/still a draft/);
});
test('the calendar says which dated items are drafts',async()=>{
 const p=await open([item('product','draft'),item('product','published')]),chips=p.text('calendar');
 assert.ok(chips.includes('Draft: product draft'));assert.ok(chips.includes('Publishes: product published'));
});
