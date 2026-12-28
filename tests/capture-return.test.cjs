const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..'),target=require('../rose-capture-target.js'),help=require('../rose-capture-help.js'),{normalize,capturedPrice}=require('../rose-product-import.js');
const preview='https://amanda-rose-website-abc123xyz-stacstoncarter-5554.vercel.app',script=fs.readFileSync(path.join(root,'downloads/amanda-rose-safari-capture.js'),'utf8');
const bad=['http://amandarose.co','https://amandarose.co:8443','https://amandarose.co@evil.test','https://u:p@amandarose.co','https://amandarose.co.evil.test','https://evil-amandarose.co','https://amandarose.com','https://sub.amandarose.co','https://amandarose.co.','https://аmandarose.co','https://evil.vercel.app',
 'https://amanda-rose-website-abc123xyz-evil-1234.vercel.app','https://amanda-rose-website-abc123xyz-stacstoncarter-5554.vercel.app.evil.test','https://amanda-rose-website-abc123xyz-stacstoncarter-5554.evil.app','https://x-amanda-rose-website-abc123xyz-stacstoncarter-5554.vercel.app','https://x.amanda-rose-website-abc123xyz-stacstoncarter-5554.vercel.app','https://amanda-rose-website-abc123xy-stacstoncarter-5554.vercel.app','https://amanda-rose-website-abc-123xy-stacstoncarter-5554.vercel.app','https://amanda-rose-website-git-x-stacstoncarter-5554.vercel.app','https://amanda-rose-website-abc123xyz-stacstoncarter-55545.vercel.app',
 'javascript:alert(1)','data:text/html,x','//amandarose.co','','https://','x'.repeat(5000),null,undefined,5,{},['https://amandarose.co'],{toString:()=>'https://amandarose.co'}];
test('return address: three exact kinds of host, everything else goes to the live site',()=>{
 for(const o of ['https://amandarose.co','https://amanda-rose-website.vercel.app',preview])assert.equal(target.origin(o+'/mobile-capture.html?x=1#y'),o);
 for(const v of bad){assert.equal(target.origin(v),target.LIVE,String(v));assert.equal(target.isPreview(v),false)}
 assert(target.isPreview(preview));assert(!target.isPreview('https://amandarose.co'));
});
test('shortcut script: unchanged on the live site, one fixed address on a preview',()=>{
 for(const v of ['https://amanda-rose-website.vercel.app/mobile-capture.html',...bad])assert.equal(target.shortcutScript(script,v),script);
 const made=target.shortcutScript(script,preview+'/mobile-capture.html#setup');assert.equal(made.split(preview+'/mobile-capture.html#rose-').length,4);assert(!made.includes(target.LIVE+'/'));assert.equal(made.replaceAll(preview,target.LIVE),script);
 assert.throws(()=>target.shortcutScript('changed '+target.LIVE+'/',preview),/could not be prepared/);
 // Nothing of the store page takes part in choosing the address, and the payload stays in the fragment.
 for(const name of ['Dress',preview,'https://evil.test/#rose-import=']){
  let out='';new Function('location','document','completion',made)({href:'https://www.anthropologie.com/shop/x?color=1&return=https://evil.test'},{querySelectorAll:()=>[],querySelector:q=>q==='h1'?{textContent:name}:null},x=>{out=x});
  const u=new URL(out);assert.equal(u.origin,preview);assert.equal(u.search,'');assert(u.hash.startsWith('#rose-import='));
 }
});
test('test extension: a separate package with the same list; the normal package is unchanged',()=>{
 const list=f=>JSON.parse(execFileSync('python3',['-c','import json,sys\nfrom zipfile import ZipFile\nwith ZipFile(sys.argv[1]) as z: print(json.dumps({n:z.read(n).decode("latin1") for n in z.namelist()}))',f],{encoding:'utf8',maxBuffer:1e8}));
 const normal=list(path.join(root,'downloads/amanda-rose-product-importer.zip')),dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rose-test-')),zip=path.join(dir,'t.zip');
 execFileSync('python3',[path.join(root,'scripts/package-product-import.py'),'--test',zip]);const extra=list(zip);fs.rmSync(dir,{recursive:true});
 assert.deepEqual(fs.readdirSync(path.join(root,'downloads')).filter(f=>/preview|test/i.test(f)),[],'not released');
 assert(!('target.js' in normal));assert.equal(normal['popup.js'].split("'https://amanda-rose-website.vercel.app/offer-editor.html").length,3);assert.equal(Buffer.from(extra['target.js'],'latin1').toString(),fs.readFileSync(path.join(root,'rose-capture-target.js'),'utf8'));
 assert(!extra['popup.js'].includes('vercel.app'));assert.equal(extra['popup.js'].split("roseTestTarget()+'/offer-editor.html").length,3);assert.equal(extra['capture.js'],normal['capture.js']);
 const a=JSON.parse(normal['manifest.json']),b=JSON.parse(extra['manifest.json']);assert.notEqual(a.name,b.name);assert.deepEqual({...a,name:''},{...b,name:''});
});
test('device: a phone never gets the computer step first',()=>{
 for(const [ua,touch,want] of [['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari',5,'iphone'],['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari',5,'iphone'],['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari',0,'computer'],['Mozilla/5.0 (Windows NT 10.0) Chrome',10,'computer'],['Mozilla/5.0 (Linux; Android 15) Mobile',5,'other'],['',0,'computer']])assert.equal(help.device({userAgent:ua,maxTouchPoints:touch}),want,ua);
});
test('payload types, affiliate links and shop texts',()=>{
 const own='https://go.fixture.test/a?u=https://x.y/z|1&n=Amanda%20Rose&q=\'a\'';assert.equal(normalize({version:1,url:own}).url,own);
 for(const price of [{},[],['5'],{toString:1},true,null])assert.equal(normalize({version:1,url:own,price,currency:'USD'}).price,'');
 for(const url of ['javascript:alert(1)','http://a.test/','https://u:p@a.test/',{},5,'x'])assert.throws(()=>normalize({version:1,url}));
 assert.deepEqual(capturedPrice({price:'5',currency:'USD'}).listed_price,{price:'5',currency:'USD'});assert.equal(capturedPrice({price:''}).listed_price,null);
 for(const t of ['Shop the Fixture Sweater Dress and more at Fixture Store today.','Read customer reviews, discover product details and more.','Free shipping on orders over 50'])assert(help.shopText(t),t);
 for(const t of ['','A ribbed cotton dress with long sleeves.','Buttoned cuffs. Machine wash.'])assert(!help.shopText(t),t);
});
test('link of a search: offered only where it can belong to the captured product',()=>{
 const a='https://www.shop-a.test/p/dress-a';
 for(const [start,captured,want] of [[a,'https://shop-a.test/p/dress-a/?color=2',true],[a,'https://m.shop-a.test/p/dress-a',true],[a,'https://www.shop-a.test/p/shoes-z',false],[a,'https://www.shop-b.test/p/lamp-b',true],[a,a,false],
  ['https://shop.test/product.do?pid=1&aff=x','https://shop.test/product.do?pid=1',true],['https://shop.test/product.do?pid=1','https://shop.test/product.do?pid=2',false],['https://shop.test/#/p/1','https://shop.test/#/p/2',false],['x',a,false],[a,'',false]])assert.equal(help.mayOffer(start,captured),want,start+' '+captured);
 const now=Date.now();assert(help.validStart({url:a,at:now-1000}));for(const x of [null,'x',{url:a},{url:a,at:now-7200001},{url:a,at:now+60000},{url:'javascript:1',at:now},{url:{},at:now}])assert.equal(help.validStart(x),null);
});
