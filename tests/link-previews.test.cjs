const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {run,PAGES,PRIVATE,PICTURE,SITE}=require('../scripts/link-previews.cjs'),root=path.join(__dirname,'..');
const read=(f,r=root)=>fs.readFileSync(path.join(r,f),'utf8'),one=(s,re)=>{const m=[...s.matchAll(re)];assert.equal(m.length,1,String(re)+' x'+m.length);return m[0][1]};
const pages=fs.readdirSync(root).filter(f=>f.endsWith('.html')),all=Object.keys(PAGES);
// A made-up JPEG of a size, with extra segments.
const seg=(m,b)=>Buffer.concat([Buffer.from([255,m,(b.length+2)>>8,(b.length+2)&255]),b]);
const jpeg=(w,h,...extra)=>Buffer.concat([Buffer.from([255,216]),...extra,seg(0xc0,Buffer.from([8,h>>8,h&255,w>>8,w&255,1,1,17,0])),seg(0xda,Buffer.from([1,1,0,0,63,0])),Buffer.from([1,2,3,255,217])]);
function copy(picture){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rose-previews-'));fs.mkdirSync(path.join(dir,'assets'));
 for(const f of [...pages,'robots.txt','sitemap.xml'])fs.copyFileSync(path.join(root,f),path.join(dir,f));
 if(picture)fs.writeFileSync(path.join(dir,PICTURE),picture);return dir;
}
test('every page is classified and up to date, with or without the shared picture',()=>{
 assert.deepEqual(pages.slice().sort(),[...all,...PRIVATE].sort());assert.deepEqual(run(root,false),[],'run: node scripts/link-previews.cjs');
});
function check(dir,picture){
 for(const f of all){const s=read(f,dir),head=s.slice(0,s.indexOf('</head>')),title=one(head,/<title>([^<]+)<\/title>/g),text=one(head,/<meta name="description" content="([^"]+)">/g);
  assert(title&&text.length>=30&&text.length<=160,f+' '+text.length);assert.equal(one(head,/<meta property="og:description" content="([^"]+)">/g),text);one(head,/<meta property="og:title" content="([^"]+)">/g);assert(!/noindex/.test(head),f);
  const canonical=[...head.matchAll(/<link rel="canonical" href="([^"]+)">/g)].map(m=>m[1]);assert.deepEqual(canonical,PAGES[f].at===undefined?[]:[SITE+PAGES[f].at]);
  if(!picture){assert(!/og:image|twitter:image|summary_large_image/.test(head),f);continue}
  assert.equal(one(head,/<meta property="og:image" content="([^"]+)">/g),SITE+PICTURE);assert(/summary_large_image/.test(head)&&/og:image:width" content="1200"/.test(head)&&/og:image:height" content="630"/.test(head))}
}
test('public heads are complete; pages that change with their address have no canonical address',()=>{
 check(root,fs.existsSync(path.join(root,PICTURE)));for(const f of ['product','brand','category','department','collection','deals','content'])assert.equal(PAGES[f+'.html'].at,undefined);
 assert.equal(one(read('index.html'),/<title>([^<]+)<\/title>/g),'Amanda Rose | Beauty, Fashion &amp; Lifestyle');
});
test('private pages are not indexed, not listed, and robots.txt does not hide that',()=>{
 const map=read('sitemap.xml'),robots=read('robots.txt');
 for(const f of PRIVATE){one(read(f),/<meta name="robots" content="(noindex[^"]*)">/g);assert(!map.includes(f)&&!robots.includes(f),f)}
 assert(!/disallow/i.test(robots));assert(robots.includes('Sitemap: '+SITE+'sitemap.xml'));
 const listed=[...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);assert.equal(new Set(listed).size,listed.length);assert.equal(listed.length,19);
 for(const u of listed){assert(u.startsWith(SITE)&&!u.includes('?'));assert(fs.existsSync(path.join(root,u.slice(SITE.length)||'index.html')),u)}
});
test('one file and one run fill in the picture on every public page, and removing it takes the tags away',()=>{
 const dir=copy();fs.rmSync(path.join(dir,PICTURE),{force:true});run(dir,true);check(dir,false);const without=Object.fromEntries(pages.map(f=>[f,read(f,dir)]));
 fs.writeFileSync(path.join(dir,PICTURE),jpeg(1200,630));assert.deepEqual(run(dir,true).sort(),all.slice().sort());check(dir,true);assert.deepEqual(run(dir,true),[]);
 fs.rmSync(path.join(dir,PICTURE));run(dir,true);for(const f of pages)assert.equal(read(f,dir),without[f]);fs.rmSync(dir,{recursive:true});
});
test('a wrong picture is refused and nothing changes',()=>{
 const gps=seg(0xe1,Buffer.concat([Buffer.from('Exif\0\0MM\0*'),Buffer.from([0,0,0,8,0,1,0x88,0x25,0,4,0,0,0,1,0,0,0,26,0,0,0,0])]));
 for(const [name,file,why] of [['wrong size',jpeg(1200,628),/exactly 1200x630, but is 1200x628/],['turned',jpeg(630,1200),/630x1200/],['location',jpeg(1200,630,gps),/hidden information/],['not a picture',Buffer.from('hello'),/amanda-rose-share/],['PNG',Buffer.from('89504e470d0a1a0a','hex'),/amanda-rose-share/],['too large',Buffer.concat([jpeg(1200,630).subarray(0,-2),Buffer.alloc(1000001,1),Buffer.from([255,217])]),/at most 1 MB/]]){
  const dir=copy(file),before=pages.map(f=>read(f,dir));assert.throws(()=>run(dir,true),why,name);assert.deepEqual(pages.map(f=>read(f,dir)),before);fs.rmSync(dir,{recursive:true})}
});
