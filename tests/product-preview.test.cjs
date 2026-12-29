// The preview function against a local TLS server and a made-up resolver. Nothing leaves this machine:
// every checked public address is dialled on 127.0.0.1 instead, and the dialled address is recorded.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https'),zlib=require('node:zlib'),{execFileSync}=require('node:child_process'),{pathToFileURL}=require('node:url');
const root=path.join(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'preview-'));
const PUBLIC='93.184.215.14',PUBLIC2='151.101.1.195',V6='2606:2800:21f:cb07:6820:80da:af6b:8b2c';
let api,ca,server,pages={},seen=[],dialled=[];
const html=(body,headers={},status=200)=>(req,res)=>{res.writeHead(status,{'content-type':'text/html; charset=utf-8',...headers});res.end(body)};
const go=(to,status=302)=>(req,res)=>{res.writeHead(status,{location:to});res.end()};
before(async()=>{
 fs.copyFileSync(path.join(root,'api/product-preview.js'),path.join(dir,'preview.mjs'));
 api=await import(pathToFileURL(path.join(dir,'preview.mjs')));
 const names=['*.store-fixture.com','store-fixture.com','www.anthropologie.com','www.fashionnova.com','www.ae.com','amzn.to','www.amazon.com'].map(n=>'DNS:'+n).join(',');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','2','-subj','/CN=Fixture','-addext','subjectAltName='+names,'-keyout',dir+'/key.pem','-out',dir+'/cert.pem'],{stdio:'ignore'});
 ca=fs.readFileSync(dir+'/cert.pem');
 server=https.createServer({key:fs.readFileSync(dir+'/key.pem'),cert:ca},(req,res)=>{seen.push({host:req.headers.host,url:req.url,headers:req.headers,sni:req.socket.servername});(pages[req.headers.host+req.url]||html('missing',{},404))(req,res)});
 server.on('tlsClientError',()=>{});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
});
after(()=>{server.closeAllConnections();server.close();fs.rmSync(dir,{recursive:true,force:true})});
async function call(url,{dns={},limits,admin=async()=>'admin',method='POST',headers={},handler}={}){
 seen=[];dialled=[];const lookups=[];
 handler||=api.createHandler({admin,limits,ca,dial:address=>{dialled.push(address);return {host:'127.0.0.1',port:server.address().port}},resolve:async host=>{lookups.push(host);const a=dns[host];if(a==='none')throw Error('ENOTFOUND');return typeof a==='function'?a():a||[PUBLIC]}});
 const out={lookups};
 const res={setHeader(){},status(s){out.status=s;return this},json(b){out.body=b;return out}};
 await handler({method,body:{url},headers},res);return out;
}
const refused=(r,code,status)=>{assert.equal(r.body.code,code);assert.equal(r.status,status||422);assert(r.body.error.length>20)};
const ld=o=>'<script type="application/ld+json">'+JSON.stringify(o)+'</script>';

test('address rules: only public unicast passes',()=>{
 for(const a of [PUBLIC,PUBLIC2,'8.8.8.8','172.15.0.1','172.32.0.1','100.63.0.1','100.128.0.1',V6,'2a00:1450::1'])assert(api.publicAddress(a),a);
 for(const a of ['0.0.0.0','10.1.2.3','100.64.0.1','127.0.0.1','127.9.9.9','169.254.169.254','168.63.129.16','172.16.0.1','172.31.255.255','192.0.0.170','192.0.2.1','192.88.99.1','192.168.1.1','198.18.0.1','198.19.255.255','198.51.100.1','203.0.113.1','224.0.0.1','239.1.1.1','240.0.0.1','255.255.255.255',
  '::','::1','::ffff:8.8.8.8','::ffff:127.0.0.1','::8.8.8.8','64:ff9b::a9fe:a9fe','64:ff9b:1::1','100::1','2001::1','2001:20::1','2001:db8::1','2002:7f00:1::','3fff::1','5f00::1','fc00::1','fd00:ec2::254','fe80::1','fe80::1%eth0','fec0::1','ff02::1','','localhost','1.2.3'])assert(!api.publicAddress(a),a);
});
test('link rules: odd notations, ports, user names and local names are refused before any lookup',async()=>{
 for(const u of ['http://www.store-fixture.com/p','ftp://www.store-fixture.com/','https://www.store-fixture.com:8443/','https://u:p@www.store-fixture.com/','https://u@www.store-fixture.com/','https://93.184.215.14/','https://2130706433/','https://0x7f.1/','https://0177.0.0.1/','https://127.1/','https://１２７.0.0.1/','https://127。0。0。1/','https://[::1]/','https://[::ffff:127.0.0.1]/','https://localhost/','https://localhost./','https://intranet/','https://db.internal/','https://printer.local/','https://a.localhost/','https://router.home.arpa/','https://www.store-fixture.com./','javascript:alert(1)','not a link','','https://www.store-fixture.com/'+'a'.repeat(5000)]){
  const r=await call(u);refused(r,'invalid_url',400);assert.deepEqual(r.lookups,[],u);assert.deepEqual(dialled,[],u);
 }
});
test('DNS: private, mixed, mapped, empty and failing answers never connect',async()=>{
 for(const a of [['10.0.0.1'],['127.0.0.1'],[PUBLIC,'169.254.169.254'],[PUBLIC,'::1'],['::ffff:10.0.0.1'],['64:ff9b::7f00:1'],[V6,'fd00::1']]){const r=await call('https://www.store-fixture.com/p',{dns:{'www.store-fixture.com':a}});refused(r,'unsafe',400);assert.deepEqual(dialled,[]);assert.equal(seen.length,0)}
 for(const a of ['none',()=>[]])refused(await call('https://www.store-fixture.com/p',{dns:{'www.store-fixture.com':a}}),'not_found');
});
test('rebinding: one lookup per request, and the connection goes to exactly that checked address',async()=>{
 pages={'www.store-fixture.com/p':html(ld({'@type':'Product',name:'Pinned'}))};let n=0;
 const r=await call('https://www.store-fixture.com/p',{dns:{'www.store-fixture.com':()=>n++?['127.0.0.1']:[PUBLIC2]}});
 assert.equal(r.body.name,'Pinned');assert.equal(n,1);assert.deepEqual(dialled,[PUBLIC2]);assert.equal(seen[0].sni,'www.store-fixture.com');
 const again=await call('https://www.store-fixture.com/p',{dns:{'www.store-fixture.com':[V6]}});assert.equal(again.status,200);assert.deepEqual(dialled,[V6]);
});
test('the real dial target is the checked IP itself on port 443, not the host name',async()=>{
 const original=https.request,calls=[];
 https.request=o=>{calls.push(o);throw Error('stopped by test')};
 try{refused(await call('https://www.store-fixture.com/p',{handler:api.createHandler({admin:async()=>'a',resolve:async()=>[PUBLIC]})}),'unreachable')}finally{https.request=original}
 assert.equal(calls.length,1);const o=calls[0];assert.equal(o.host,PUBLIC);assert.equal(o.port,443);assert.equal(o.servername,'www.store-fixture.com');assert.equal(o.rejectUnauthorized,true);assert.equal(o.agent,false);assert.equal(o.lookup,undefined);
});
test('TLS: a certificate for another name or from an unknown issuer is refused',async()=>{
 const r=await call('https://www.other-fixture.com/p');refused(r,'unreachable');assert.equal(seen.length,0);assert.deepEqual(dialled,[PUBLIC]);
 const plain=api.createHandler({admin:async()=>'a',dial:()=>({host:'127.0.0.1',port:server.address().port}),resolve:async()=>[PUBLIC]});
 refused(await call('https://www.store-fixture.com/p',{handler:plain}),'unreachable');assert.equal(seen.length,0);
});
test('redirects: each hop is checked again',async()=>{
 pages={'go.store-fixture.com/a':go('https://www.store-fixture.com/p?utm_source=x'),'www.store-fixture.com/p?utm_source=x':html(ld({'@type':'Product',name:'Landed'}))};
 let r=await call('https://go.store-fixture.com/a',{dns:{'www.store-fixture.com':[PUBLIC2]}});
 assert.equal(r.body.name,'Landed');assert.equal(r.body.url,'https://go.store-fixture.com/a');assert.equal(r.body.product_url,'https://www.store-fixture.com/p');assert.deepEqual(dialled,[PUBLIC,PUBLIC2]);
 for(const to of ['http://www.store-fixture.com/p','https://127.0.0.1/','https://[::1]/','https://2852039166/latest/meta-data/','https://www.store-fixture.com:8443/','//localhost/','https://x:y@www.store-fixture.com/','file:///etc/passwd']){pages={'go.store-fixture.com/a':go(to)};refused(await call('https://go.store-fixture.com/a'),'unsafe');assert.equal(seen.length,1,to)}
 pages={'go.store-fixture.com/a':go('https://inside.store-fixture.com/')};r=await call('https://go.store-fixture.com/a',{dns:{'inside.store-fixture.com':['192.168.0.1']}});refused(r,'unsafe',400);assert.deepEqual(dialled,[PUBLIC]);
 let n=0;pages={'go.store-fixture.com/a':go('/b'),'go.store-fixture.com/b':html('late')};r=await call('https://go.store-fixture.com/a',{dns:{'go.store-fixture.com':()=>n++?['127.0.0.1']:[PUBLIC]}});refused(r,'unsafe',400);assert.equal(seen.length,1);
 pages={'go.store-fixture.com/a':go('/a')};refused(await call('https://go.store-fixture.com/a'),'redirects');assert.equal(seen.length,6);
});
test('nothing of the caller is forwarded and cookies are not kept',async()=>{
 pages={'www.store-fixture.com/p':(q,s)=>{s.writeHead(302,{location:'/q','set-cookie':'a=b'});s.end()},'www.store-fixture.com/q':html(ld({'@type':'Product',name:'X'}))};
 await call('https://www.store-fixture.com/p',{headers:{authorization:'Bearer a.b.c',cookie:'c=d','x-forwarded-for':'1.1.1.1'}});
 assert.equal(seen.length,2);for(const s of seen)assert.deepEqual(Object.keys(s.headers).sort(),['accept','accept-encoding','connection','host','user-agent']);
});
test('size: long pages and compressed bombs are cut off at the limit',async()=>{
 const start=ld({'@type':'Product',name:'Early'}),big=start+' '.repeat(200e6);let sent=0;
 for(const [encoding,body] of [['gzip',zlib.gzipSync(big)],['br',zlib.brotliCompressSync(big,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:1}})]]){
  pages={'www.store-fixture.com/p':html(body,{'content-encoding':encoding})};const before=process.memoryUsage().rss,r=await call('https://www.store-fixture.com/p');
  assert.equal(r.body.name,'Early',encoding+JSON.stringify(r.body));assert(process.memoryUsage().rss-before<120e6,encoding);
 }
 pages={'www.store-fixture.com/p':(q,s)=>{s.writeHead(200,{'content-type':'text/html'});s.write(start);const more=()=>{while(!s.destroyed&&s.write(Buffer.alloc(65536,32)))sent+=65536};s.on('drain',more);more()}};
 assert.equal((await call('https://www.store-fixture.com/p')).body.name,'Early');assert(sent<20e6);
 pages={'www.store-fixture.com/p':html(zlib.gzipSync(zlib.gzipSync('x')),{'content-encoding':'gzip, gzip'})};refused(await call('https://www.store-fixture.com/p'),'unreadable');
 pages={'www.store-fixture.com/p':html('not gzip',{'content-encoding':'gzip'})};refused(await call('https://www.store-fixture.com/p'),'unreachable');
});
test('time: a silent, dripping or slow-to-resolve store ends at the total limit',async()=>{
 const limits={page:300};let timer;
 const slow=[()=>{},(q,s)=>{s.writeHead(200,{'content-type':'text/html'});timer=setInterval(()=>s.write(' '),20);s.on('close',()=>clearInterval(timer))}];
 for(const page of slow){pages={'www.store-fixture.com/p':page};const t=Date.now();refused(await call('https://www.store-fixture.com/p',{limits}),'timeout');assert(Date.now()-t<2000)}
 refused(await call('https://www.store-fixture.com/p',{limits,dns:{'www.store-fixture.com':()=>new Promise(()=>{})}}),'timeout');
});
test('only web pages are read, and refusals are named',async()=>{
 for(const type of ['application/json','image/png','text/plain','application/pdf','text/htmlx','']){pages={'www.store-fixture.com/p':html('{}',{'content-type':type})};refused(await call('https://www.store-fixture.com/p'),'not_html')}
 for(const s of [401,403,429,500,503]){pages={'www.store-fixture.com/p':html(ld({'@type':'Product',name:'No'}),{},s)};refused(await call('https://www.store-fixture.com/p'),'blocked');assert.equal(seen.length,1)}
 pages={};refused(await call('https://www.store-fixture.com/p'),'missing_page');
 for(const t of ['Access Denied','Just a moment...','Robot Check']){pages={'www.store-fixture.com/p':html('<title>'+t+'</title><meta property="og:title" content="'+t+'">')};const r=await call('https://www.store-fixture.com/p');refused(r,'blocked');assert.match(r.body.error,/browser.*by hand/)}
});

test('callers: only a verified administrator gets anything fetched',async()=>{
 const token='aa.bb.cc',id='00000000-0000-4000-8000-000000000001',reply=(status,body)=>({status,ok:status<300,json:async()=>body});
 const run=async(auth,answers)=>{const asked=[],ask=async(u,o)=>{asked.push([u,o]);const a=answers.shift();if(!a)throw Error('offline');return a};const r=await call('https://www.store-fixture.com/p',{headers:auth?{authorization:auth}:{},admin:q=>api.requireAdmin(q,ask)});return {r,asked}};
 for(const auth of ['','Basic aa.bb.cc','Bearer x','Bearer '+api.SUPABASE.key,'Bearer aa.bb.cc\nX: y']){const {r,asked}=await run(auth,[]);refused(r,'sign_in',401);assert.equal(asked.length,0);assert.equal(r.lookups.length,0)}
 for(const [answers,code,status] of [[[reply(403,{})],'sign_in',401],[[reply(200,{id}),reply(401,{})],'sign_in',401],[[reply(200,{id}),reply(200,[])],'not_admin',403],[[reply(200,{id}),reply(200,[{user_id:'other'}])],'not_admin',403],[[reply(200,{id}),reply(200,null)],'not_admin',403],[[reply(200,{})],'sign_in_unavailable',503],[[reply(500,{})],'sign_in_unavailable',503],[[],'sign_in_unavailable',503]]){const {r}=await run('Bearer '+token,answers);refused(r,code,status);assert.equal(r.lookups.length,0)}
 pages={'www.store-fixture.com/p':html(ld({'@type':'Product',name:'Allowed'}))};
 const {r,asked}=await run('Bearer '+token,[reply(200,{id}),reply(200,[{user_id:id}])]);assert.equal(r.body.name,'Allowed');
 assert(asked.every(([u,o])=>u.startsWith(api.SUPABASE.url+'/')&&o.headers.Authorization==='Bearer '+token&&o.redirect==='error'));
 assert.equal((await call('x',{method:'GET'})).status,405);
 const config=fs.readFileSync(path.join(root,'rose-supabase.js'),'utf8');assert(config.includes('"'+api.SUPABASE.url+'"')&&config.includes('"'+api.SUPABASE.key+'"'));
});
test('a runaway caller is slowed down, others are not',async()=>{
 let who='one';const handler=api.createHandler({admin:async()=>who,limits:{perMinute:2}});
 assert.equal((await call('bad',{handler})).status,400);assert.equal((await call('bad',{handler})).status,400);refused(await call('bad',{handler}),'busy',429);who='two';assert.equal((await call('bad',{handler})).status,400);
});

const group={'@context':'https://schema.org','@graph':[{'@type':'BreadcrumbList'},{'@type':['Product'],url:'/shop/fixture-dress',name:'The Fixture &amp; Midi Dress',description:'<p>Soft <b>cotton</b></p>',brand:{'@type':'Brand',name:'Fixture Label'},image:['data:image/png;base64,xx','//images.store-fixture.com/dress.jpg'],offers:{'@type':'AggregateOffer',lowPrice:'168.00',highPrice:'168.00',priceCurrency:'USD'}}]};
test('unknown store, Anthropologie-like: all details, own link untouched, clean address apart',async()=>{
 const link='https://www.anthropologie.com/shop/fixture-dress?color=011&utm_source=aff&ranMID=123&u1=Amanda%20Rose';
 pages={'www.anthropologie.com/shop/fixture-dress?color=011&utm_source=aff&ranMID=123&u1=Amanda%20Rose':html('<!doctype html><title>x</title><link rel="canonical" href="https://www.anthropologie.com/shop/fixture-dress"><!-- '+ld({'@type':'Product',name:'Commented'})+' -->'+ld(group))};
 const {status,body}=await call(link),b=listed(body);assert.equal(status,200);
 assert.deepEqual([b.name,b.description,b.brand,b.price,b.currency,b.image],['The Fixture & Midi Dress','Soft cotton','Fixture Label','168.00','USD','https://images.store-fixture.com/dress.jpg']);
 assert.equal(b.url,link);assert.equal(b.product_url,'https://www.anthropologie.com/shop/fixture-dress');assert.deepEqual(b.missing,[]);
});
// 'price' and 'currency' here are the suggestion; the function itself never returns fields a form could take over.
const listed=o=>{assert.equal(!o.listed_price,!!o.price_note);assert(!('price' in o)&&!('currency' in o));return {...o,price:o.listed_price?.price||'',currency:o.listed_price?.currency||''}};
const at=(page,url='https://www.store-fixture.com/products/p')=>listed(api.extract(page,new URL(url)));
test('another unknown store: Open Graph only',async()=>{
 pages={'shop.store-fixture.com/item/7?ref=me':html(`<META content='Lamp "Luna" &#8211; blue' property=og:title><meta property="og:image" content="/lamp.jpg?a=1&amp;b=2"><meta name=description content="A > B"><meta property="product:price:amount" content="45.5"><meta property="product:price:currency" content="eur">`)};
 const b=listed((await call('https://shop.store-fixture.com/item/7?ref=me')).body);
 assert.deepEqual([b.name,b.image,b.description,b.price,b.currency,b.brand],['Lamp "Luna" – blue','https://shop.store-fixture.com/lamp.jpg?a=1&b=2','A > B','45.5','EUR','']);
 assert.deepEqual(b.missing,['brand']);assert.match(b.message,/Not found on the page: brand\./);
 pages={'shop.store-fixture.com/item/7?ref=me':html('<meta property="og:title" content="L">'+metas({'price:amount':'9'}))};const again=(await call('https://shop.store-fixture.com/item/7?ref=me')).body;assert.equal(again.listed_price,null);assert.match(again.price_note,/does not state a price/);
});
test('missing data is reported, never invented',async()=>{
 pages={'www.store-fixture.com/p':html('<title>Shop</title><div id=root></div>')};const {status,body:b}=await call('https://www.store-fixture.com/p');
 assert.equal(status,200);assert.deepEqual(b.missing,['name','brand','image','description']);for(const k of b.missing)assert.equal(b[k],'');assert.match(b.message,/does not state any product details.*browser.*by hand/);
});
test('prices: ranges, missing currency, zero, several currencies and formatted text stay empty',()=>{
 const price=(offers,url)=>at(ld({'@type':'Product',name:'P',offers}),url).price;
 for(const o of [{lowPrice:1,highPrice:2,priceCurrency:'USD'},{lowPrice:5,priceCurrency:'USD'},{price:'10'},{price:0,priceCurrency:'USD'},{price:'$10',priceCurrency:'USD'},{price:'1,299',priceCurrency:'USD'},[{price:1,priceCurrency:'USD'},{price:1,priceCurrency:'EUR'}],[{price:1,priceCurrency:'USD'},{price:2,priceCurrency:'USD'}],[]])assert.equal(price(o),'',JSON.stringify(o));
 assert.equal(price([{price:'19.90',priceCurrency:'usd'},{price:19.9,priceCurrency:'USD'}]),'19.90');
 assert.equal(price({priceSpecification:{price:'12.00',priceCurrency:'GBP'}}),'12.00');
 assert.equal(price({'@type':'AggregateOffer',lowPrice:7,highPrice:7,priceCurrency:'USD'}),'7');assert.equal(price({'@type':'AggregateOffer',offers:[{price:7,priceCurrency:'USD'}]}),'7');
 const g=ld({'@type':'ProductGroup',name:'G',hasVariant:[{'@type':'Product',name:'Red',offers:{url:'?variant=1',price:1,priceCurrency:'USD'}},{'@type':'Product',name:'Blue',offers:{url:'?variant=2',price:2,priceCurrency:'USD'}}]});
 assert.deepEqual([at(g).name,at(g).price],['G','']);const blue=at(g,'https://www.store-fixture.com/products/p?variant=2');assert.deepEqual([blue.name,blue.price],['Blue','2']);assert.equal(at(g,'https://www.store-fixture.com/products/p?variant=9').price,'');
 const others=at(ld([{'@type':'Product',name:'Other A',url:'/products/a',offers:{price:1,priceCurrency:'USD'}},{'@type':'Product',name:'Other B',url:'/products/b'}]));assert.equal(others.price,'');assert(others.warnings.some(w=>/which product/.test(w)));assert.match(others.price_note,/belongs to this product/);
 assert.equal(at(ld([{'@type':'Product',name:'Other',url:'/products/a'},{'@type':'Product',name:'Mine',url:'/products/p/'}])).name,'Mine');
});
test('page text is untrusted: no markup, only public https images, clean address stays on the store',()=>{
 const o=at('<link rel=canonical href="https://evil.store-fixture.net/x">'+ld({'@type':'Product',name:'<img src=x onerror=alert(1)>Dress&lt;script&gt;',description:'a\u0000b<i>x</i>',brand:'<b>B</b>',image:'http://www.store-fixture.com/a.jpg'}),'https://www.store-fixture.com/products/p?utm_medium=x&size=2#top');
 assert.equal(o.name,'Dress');assert(!/[<>]/.test(o.name+o.brand+o.description));assert.equal(o.image,'');assert.equal(o.product_url,'https://www.store-fixture.com/products/p?size=2');
 for(const image of ['javascript:alert(1)','data:image/svg+xml,x','https://127.0.0.1/a.jpg','https://localhost/a.jpg','https://u:p@cdn.store-fixture.com/a.jpg',{url:5},[[[[[[['https://cdn.store-fixture.com/a.jpg']]]]]]]])assert.equal(at(ld({'@type':'Product',name:'P',image})).image,'');
 assert.equal(at('<script type="application/ld+json">{broken</script>'+ld({'@type':'Product',name:'Next'})).name,'Next');
});
const many=(unit,size=3e6)=>unit.repeat(Math.floor(size/unit.length));
const script=body=>'<script type="application/ld+json">'+body+'</script>';
test('hostile pages of 3 MB are processed within two seconds',()=>{
 const base='https://www.store-fixture.com/products/p?variant=1&'+'a'.repeat(3900),slowest=[];
 const cases=Object.fromEntries(['<meta ','<script ','<script type="application/ld+json">','<a "','<!--','<','< ','<meta a=','<title>','<title></title>','<style></style>','<meta content="'+'<'.repeat(50)+'">','<meta name=a content=b>','<img alt=logo src=/a.png>','<img alt=logo src=x>','<link rel=canonical>','&lt;'].map(u=>[u,many(u)]));
 const metas='<meta name=a content=b>'.repeat(20000),product=x=>script('{"@type":"Product","url":"/products/p","name":"P",'+x+'}');
 cases['metas and empty offers']=metas+product('"offers":['+many('{},',2.4e6)+'{}]');
 cases['metas and priced offers']=metas+product('"offers":['+many('{"price":1},',2.4e6)+'{}]');
 let n=0;cases['offers with addresses']=product('"offers":['+Array.from({length:110000},()=>'{"url":"?variant='+ ++n+'"}').join()+']');
 cases['products with offers']=script('['+Array.from({length:5000},()=>'{"@type":"Product","url":"/products/p","offers":['+Array.from({length:20},()=>'{"url":"?variant=x'+ ++n+'"}').join()+']}').join()+']');
 cases['variants']=script('{"@type":"ProductGroup","url":"/products/p","hasVariant":['+many('{"offers":[{},{}]},',2.9e6)+'{}]}');
 cases['nested offers']=product('"offers":'+'{"offers":['.repeat(5000)+']}'.repeat(5000));
 cases['price notes']=product('"offers":{"priceSpecification":['+many('{"price":1},',2.8e6)+'{}]}');
 cases['images']=product('"image":['+Array.from({length:50},()=>'['+Array.from({length:50},()=>'['+many('"x:",',900)+'""]').join()+']').join()+']');
 cases['long canonical, many products']='<link rel=canonical href="/'+'c'.repeat(1.2e6)+'">'+script('['+many('{"@type":"Product","url":"/x"},',1.5e6)+'{}]');
 cases['many names']='<title>'+'word '.repeat(5000)+'</title>'+script('['+many('{"@type":"Product","name":"a b c d"},',2.8e6)+'{}]');
 cases['long offer addresses']=product('"offers":['+Array.from({length:700},()=>'{"url":"?'+'a&b=1&'.repeat(600)+'"}').slice(0,490).join()+']');
 cases['broken data']=many(script('{"a":"\n",}'));cases['spaces in broken data']=script('['+' '.repeat(2.9e6)+'x');cases['deep']=script('['.repeat(1e6));
 cases['many price tags']=many('<meta property=product:price:amount content=1>');
 const params='https://www.store-fixture.com/products/p?'+Array.from({length:700},(_,i)=>'q'+i).join('&');
 for(const [label,page] of Object.entries(cases)){assert(page.length<=3e6,label+page.length);const t=Date.now();try{at(page,label.startsWith('long offer')?params:base)}catch{}const ms=Date.now()-t;slowest.push([ms,label.slice(0,40)]);assert(ms<2000,label.slice(0,40)+' '+ms)}
 if(process.env.TIMES)console.log(slowest.sort((x,y)=>y[0]-x[0]).slice(0,4));
 // The page as first reported: 360 KB, many tags and many empty offers.
 const t=Date.now();at('<meta name=a content=b>'.repeat(10000)+product('"offers":['+'{},'.repeat(40000)+'{}]'));assert(Date.now()-t<500);
});
test('redirects to very long addresses are refused quickly',async()=>{
 pages={'go.store-fixture.com/a':go('https://www.store-fixture.com/p?'+'utm_a=1&'.repeat(7700))};const t=Date.now(),r=await call('https://go.store-fixture.com/a');refused(r,'redirects');assert(Date.now()-t<1000);assert.equal(seen.length,1);
});
test('a store that switches protocols or never finishes its answer still ends in time',async()=>{
 pages={'www.store-fixture.com/p':(q,s)=>q.socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')};
 let t=Date.now();refused(await call('https://www.store-fixture.com/p',{limits:{page:1500}}),'blocked');assert(Date.now()-t<1000);
 for(const start of ['HTTP/1.1 101 Switching Protocols\r\n\r\n','HTTP/1.1 200 OK\r\nX: ','HTTP/1.1 103 Early Hints\r\n\r\n']){pages={'www.store-fixture.com/p':q=>q.socket.write(start)};t=Date.now();const r=await call('https://www.store-fixture.com/p',{limits:{page:300}});assert(['timeout','blocked','unreachable'].includes(r.body.code));assert(Date.now()-t<1500)}
});
const metas=o=>Object.entries(o).map(([k,v])=>`<meta property="product:${k}" content="${v}">`).join('');
const day=n=>new Date(Date.now()+n*864e5).toISOString();
test('sale and list prices: the price that applies now, or none with a reason',()=>{
 const m=o=>{const x=at('<meta property="og:title" content="P">'+metas(o));return [x.price,x.price_note?1:0]},base={'price:amount':'200','price:currency':'USD'},sale={...base,'sale_price:amount':'150','sale_price:currency':'USD'};
 assert.deepEqual(m(base),['200',0]);assert.deepEqual(m(sale),['150',0]);assert.deepEqual(m({...base,'sale_price:amount':'150'}),['150',0]);
 assert.deepEqual(m({...sale,'sale_price_dates:start':day(-2),'sale_price_dates:end':day(2)}),['150',0]);
 assert.deepEqual(m({...sale,'sale_price_dates:end':day(-3)}),['200',0]);assert.deepEqual(m({...sale,'sale_price_dates:start':day(3)}),['200',0]);
 for(const o of [{...sale,'sale_price_dates:end':'soon'},{...sale,'sale_price:currency':'EUR'},{...sale,'sale_price:amount':'250'},{...sale,'sale_price:amount':'cheap'},{'price:amount':'200'}])assert.deepEqual(m(o),['',1],JSON.stringify(o));
 const o=(offers,extra='')=>{const x=at(extra+ld({'@type':'Product',name:'P',offers}));return [x.price,x.price_note?1:0]},spec=(price,type,more)=>({'@type':'UnitPriceSpecification',price,priceCurrency:'USD',...(type?{priceType:'https://schema.org/'+type}:{}),...more});
 for(const type of ['ListPrice','StrikethroughPrice','MSRP','RegularPrice'])assert.deepEqual(o({priceSpecification:spec(200,type)}),['',1],type);
 assert.deepEqual(o({priceSpecification:[spec(200,'ListPrice'),spec(150,'SalePrice')]}),['150',0]);assert.deepEqual(o({priceSpecification:[spec(200,'StrikethroughPrice'),spec(150)]}),['150',0]);
 assert.deepEqual(o({price:150,priceCurrency:'USD',priceSpecification:spec(200,'StrikethroughPrice')}),['150',0]);assert.deepEqual(o({price:200,priceCurrency:'USD',priceSpecification:[spec(200,'ListPrice'),spec(150,'SalePrice')]}),['',1]);
 assert.deepEqual(o({priceSpecification:[spec(200),spec(150,'SalePrice',{validThrough:day(-3)})]}),['200',0]);assert.deepEqual(o({priceSpecification:spec(150,'SalePrice',{validFrom:day(3)})}),['',1]);
 assert.deepEqual(o({priceSpecification:[spec(200),spec(120,'',{validForMemberTier:{name:'Gold'}})]}),['200',0]);assert.deepEqual(o({price:200,priceCurrency:'USD',priceSpecification:spec(150)}),['',1]);
 assert.deepEqual(o({price:200,priceCurrency:'USD',priceValidUntil:'2020-01-01'}),['',1]);assert.deepEqual(o({price:200,priceCurrency:'USD',priceValidUntil:day(0).slice(0,10)}),['',1]);
 const offer={price:200,priceCurrency:'USD'};assert.deepEqual(o(offer,metas(sale)),['',1]);assert.deepEqual(o({...offer,price:150},metas(sale)),['150',0]);assert.deepEqual(o({...offer,price:180},metas(sale)),['',1]);
});
test('price rule: dates count only when certain in every time zone',t=>{
 t.mock.method(Date,'now',()=>Date.UTC(2026,11,28,12));
 const tag=(start,end)=>at('<meta property="og:title" content="P">'+metas({'price:amount':'200','price:currency':'USD','sale_price:amount':'150',...(start?{'sale_price_dates:start':start}:{}),...(end?{'sale_price_dates:end':end}:{})})).price;
 for(const [start,end,want] of [['2026-12-29','',''],['','2026-12-27',''],['','2026-12-28',''],['2026-12-28','',''],['2026-12-26','2026-12-31','150'],['2026-12-31','','200'],['','2026-12-25','200'],
  ['2026-12-28T11:00','',''],['2026-12-28T13:00','',''],['','2026-12-28T13:00:00',''],['','2026-12-28 11:00',''],['2026-12-27T23:00','2026-12-29T03:00','150'],['','2026-12-27T23:00','200'],
  ['2026-12-28T11:59:00Z','2026-12-28T12:01:00Z','150'],['','2026-12-28T13:00:00+02:00','200'],['','2026-12-28T07:00-0800','150'],['12/01/2026','',''],['2026-02-30','',''],['','2026-12-31T10:00+99:00','']])assert.equal(tag(start,end),want,start+' to '+end);
 const o=x=>at(ld({'@type':'Product',name:'P',offers:{price:150,priceCurrency:'USD',...x}})).price;
 assert.equal(o({validFrom:'2026-12-01',availabilityStarts:'2026-12-01',priceValidUntil:'2027-12-31',validThrough:'2027-01-31',availabilityEnds:'2027-01-31T00:00:00Z'}),'150');
 for(const k of ['validThrough','availabilityEnds','priceValidUntil'])for(const v of ['2026-12-01','2026-12-28','2026-12-28T11:00:00Z','later',5])assert.equal(o({[k]:v}),'',k+v);
 for(const k of ['validFrom','availabilityStarts'])for(const v of ['2026-12-31','2026-12-28','2026-12-28T13:00:00Z'])assert.equal(o({[k]:v}),'',k+v);
 const low={'@type':'AggregateOffer',price:undefined,lowPrice:150,highPrice:150};assert.equal(o(low),'150');assert.equal(o({...low,priceValidUntil:'2026-12-01'}),'');
});
test('price rule: only the plain price of one new piece, and all places must agree',()=>{
 const get=(offers,extra='',more={})=>{const x=at(extra+ld({'@type':'Product',name:'P',offers,...more}));return x.price},plain={'@type':'Offer',price:200,priceCurrency:'USD'};
 const day=n=>new Date(Date.now()+n*864e5).toISOString();
 const ordinary={...plain,url:'https://www.store-fixture.com/products/p',availability:['https://schema.org/InStock','InStoreOnly'],itemCondition:'unheard',seller:{name:'S'},shippingDetails:{},areaServed:'US',category:'x',somethingNew:1,priceValidUntil:(new Date().getUTCFullYear()+1)+'-1-5',priceSpecification:{'@type':'UnitPriceSpecification',price:'200.0000',priceCurrency:'USD',valueAddedTaxIncluded:'false',minPrice:200,maxPrice:'200.00'},eligibleQuantity:{value:1,unitCode:'C62'},eligibleRegion:'US'};
 if(!(new Date().getUTCMonth()===11))ordinary.priceValidUntil=(new Date().getUTCFullYear()+2)+'-1-5';
 assert.equal(get(ordinary),'200');assert.equal(get({...plain,price:'68.0000'}),'68.00');assert.equal(get({...plain,price:'68.005'}),'');assert.equal(get({...plain,priceSpecification:{'@type':'DeliveryChargeSpecification',price:5,priceCurrency:'USD'}}),'200');
 // Sold-out, member and ended offers are left aside when the others agree.
 for(const x of [{availability:'https://schema.org/OutOfStock'},{availability:['SoldOut']},{validForMemberTier:{name:'Gold'}},{priceValidUntil:day(-9)},{validFrom:day(9)}])assert.equal(get([plain,plain,{...plain,price:150,...x}]),'200',JSON.stringify(x));
 assert.equal(get([plain,{...plain,price:150}]),'');assert.equal(get({...plain,availability:'OutOfStock'}),'200');assert.equal(get([{...plain,availability:'OutOfStock'},{...plain,price:150,availability:'OutOfStock'}]),'');
 for(const x of [{eligibleQuantity:{minValue:10}},{validForMemberTier:{name:'Gold'}},{eligibleCustomerType:'Business'},{eligibleDuration:'P1M'},{addOn:{}},{businessFunction:'http://purl.org/goodrelations/v1#LeaseOut'},{'@type':'Demand'},{name:'4 payments of USD 50'},{name:'Shipping'},{description:'50.00 per month'},{priceType:'x'},{priceType:'ListPrice'}]){const p=at(ld({'@type':'Product',name:'P',offers:{...plain,...x}}));assert.equal(p.price,'',JSON.stringify(x));if(!/List/.test(x.priceType))assert.match(p.price_note,/conditions/)}
 for(const x of [{'@type':'DeliveryChargeSpecification'},{'@type':'CompoundPriceSpecification'},{billingDuration:4},{priceComponentType:'https://schema.org/Installment'},{name:'Monthly'},{eligibleQuantity:{minValue:10}},{priceType:'NewKind'},{minPrice:1},{minPrice:1,maxPrice:150},{validForMemberTier:{name:'Gold'}},{referenceQuantity:{value:100}}])assert.equal(get({priceSpecification:{price:150,priceCurrency:'USD',...x}}),'',JSON.stringify(x));
 // The offer's own price is the ended sale price or the member price.
 for(const x of [{priceType:'SalePrice',validThrough:day(-9)},{validForMemberTier:{name:'Gold'}},{name:'4 payments of'}])assert.equal(get({...plain,priceSpecification:{price:200,priceCurrency:'USD',...x}}),'',JSON.stringify(x));
 assert.equal(get(plain,metas({'price:amount':'250','price:currency':'USD','sale_price:amount':'200','sale_price_dates:end':day(-9)})),'');
 const tags=metas({'price:amount':'150','price:currency':'USD'});assert.equal(get(plain,tags),'');assert.equal(get({...plain,price:150},tags),'150');assert.equal(get(plain,'<span itemprop="price" content="150">'),'');assert.equal(get(plain,'<meta itemprop=price content=200.00>'),'200');assert.equal(get(plain,'<meta itemprop=price content=10><meta itemprop=price content=20>'),'200');
 assert.equal(get(plain,ld({'@type':'Product',name:'P',offers:{...plain,price:150}})),'');assert.equal(get([plain,'https://x.y/']),'200');
 assert.equal(get({...plain,price:150},tags+metas({'price:amount':'160'})),'');
});
test('an offer for another option than the page is not suggested',()=>{
 const o=u=>({'@type':'Offer',price:40,priceCurrency:'USD',url:u}),get=(page,offers)=>at(ld({'@type':'Product',name:'P',offers}),'https://www.store-fixture.com/products/p'+page);
 for(const [page,u] of [['?color=blue','?color=red'],['?sku=2','/products/p?sku=1'],['?color=blue&size=2','?color=blue&size=3']]){const x=get(page,o(u));assert.equal(x.price,'',page);assert.match(x.price_note,/belongs to this product/)}
 for(const [page,u] of [['?color=blue','?color=Blue'],['?color=blue',''],['','?color=red'],['?utm_source=a&color=blue','?utm_source=b&color=blue'],['?color=blue','?size=3']])assert.equal(get(page,o(u)).price,'40',page+u);
 assert.equal(get('?color=blue',[{...o('?color=red'),price:50},o('?color=blue')]).price,'40');
});
test('a data block that names another product is not trusted silently',()=>{
 const block=ld({'@type':'Product',name:'Canvas Gift Bag',description:'Bag text',image:'/bag.jpg',offers:{price:9,priceCurrency:'USD'}}),page='<meta property="og:title" content="Linen Summer Dress | Shop"><meta property="og:image" content="/dress.jpg">';
 let o=at(page+block);assert.deepEqual([o.name,o.price,o.description],['Linen Summer Dress | Shop','','Bag text']);assert.match(o.image,/dress/);assert.match(o.warnings[0],/names "Canvas Gift Bag", but the page title is "Linen Summer Dress \| Shop"/);assert.match(o.price_note,/belongs/);
 o=at('<title>Linen Summer Dress</title>'+block);assert.equal(o.name,'Canvas Gift Bag');assert.equal(o.warnings.length,1);assert.equal(o.price,'');
 o=at(page+ld({'@type':'Product',name:'The Linen Summer Dress',offers:{price:90,priceCurrency:'USD'}})+block);assert.deepEqual([o.name,o.price,o.warnings.length],['The Linen Summer Dress','90',0]);
});
test('a title that is only the shop name does not count against the product data',()=>{
 const block=ld({'@type':'Product',name:'Linen Summer Dress',brand:{name:'Fixture Label'},offers:{price:90,priceCurrency:'USD'}}),get=(head,url)=>{const o=at(head+block,url);return [o.name,o.price,o.warnings.length]},good=['Linen Summer Dress','90',0],og=t=>'<meta property="og:title" content="'+t+'">';
 for(const head of [og('Fixture Shop')+'<meta property="og:site_name" content="Fixture Shop">',og('Fixture LABEL'),og('Store-Fixture'),og('store-fixture.com'),'<title>Store Fixture</title>',og('Store Fixture')+'<title>Linen Summer Dress | Store Fixture</title>'])assert.deepEqual(get(head),good,head);
 assert.deepEqual(get(og('Store Fixture'),'https://shop.store-fixture.co.uk/p'),good);
 assert.deepEqual(get(og('Store Fixture')+'<title>Canvas Gift Bag</title>'),['Linen Summer Dress','',1]);assert.equal(get(og('Canvas Gift Bag'))[2],1);
});
test('used and refurbished items are named in the suggestion',()=>{
 const get=(offers,extra='',more={})=>api.extract(extra+ld({'@type':'Product',name:'P',offers,...more}),new URL('https://www.store-fixture.com/p')).listed_price,o={price:40,priceCurrency:'USD'};
 assert.equal(get({...o,itemCondition:'https://schema.org/UsedCondition'}).condition,'used');assert.equal(get({itemCondition:'RefurbishedCondition',priceSpecification:o}).condition,'refurbished');assert.equal(get(o,'',{itemCondition:'http://schema.org/UsedCondition'}).condition,'used');
 assert.equal(get(o,metas({'price:amount':'40','price:currency':'USD',condition:'used'})).condition,'used');assert.deepEqual(get({...o,itemCondition:'https://schema.org/NewCondition'}),{price:'40',currency:'USD'});
 assert.deepEqual(get([o,{...o,price:20,itemCondition:'UsedCondition',availability:'OutOfStock'}]),{price:'40',currency:'USD'});
});
test('odd types skip their block, not the import',()=>{
 const odd=['{"@type":{"toString":1},"name":"X"}','{"@type":[{"toString":null}],"name":"X"}','{"@type":'+'['.repeat(20000)+']'.repeat(20000)+',"name":"X"}'];
 for(const x of odd){const o=at(script(x)+ld({'@type':'Product',name:'Good',offers:{price:5,priceCurrency:'USD'}}));assert.deepEqual([o.name,o.price],['Good','5'])}
 for(const x of odd)assert.equal(at(script('{"@type":"Product","name":"Good","offers":'+x+'}')).name,'Good');
});
test('page data written loosely is still read',()=>{
 const body='{"@type":"schema:Product","name":"Loose\n dress","offers":{"price":"1,299.00","priceCurrency":"USD"}}';
 for(const x of [body,'<![CDATA['+body+']]>','//<![CDATA[\n'+body+'\n//]]>','/*<![CDATA[*/'+body+'/*]]>*/']){const o=at(script(x));assert.deepEqual([o.name,o.price],['Loose dress','1299.00'],x.slice(0,15))}
 const price=p=>at(ld({'@type':'Product',name:'P',offers:{price:p,priceCurrency:'USD'}})).price;
 assert.equal(price('1.299,00'),'1299.00');for(const p of ['1,299','1.299','12,99.00','1,299.0','10-20',['5'],{a:1}])assert.equal(price(p),'',String(p));
});
test('a product called "Security Check" is not taken for a bot page',()=>{
 assert.equal(at('<title>Security Check Travel Bag | Shop</title><meta property="og:title" content="Security Check Travel Bag">').name,'Security Check Travel Bag');
 assert.equal(at('<title>Security Check</title><meta property="og:title" content="Security Check"><meta property="og:image" content="/a.jpg">').name,'Security Check');
 for(const t of ['Security Check','Attention Required! | Cloudflare','Shop - Robot or human?','Access to this page has been denied'])assert.throws(()=>at('<title>'+t+'</title>'),{code:'blocked'},t);
});
test('the first ten stores keep working: brand fallback, American Eagle image, short links',async()=>{
 const og='<meta property="og:title" content="Known item"><meta property="og:image" content="https://cdn.store-fixture.com/k.jpg"><img class="header-logo" src="/logo.svg">';
 pages={'www.fashionnova.com/products/p':html(og)};let b=(await call('https://www.fashionnova.com/products/p')).body;assert.deepEqual([b.name,b.image,b.brand,b.brand_logo,b.partial],['Known item','https://cdn.store-fixture.com/k.jpg','fashionnova.com','https://www.fashionnova.com/logo.svg',false]);
 const item='https://www.ae.com/us/en/p/dress/0395_1234_567';pages={[item.slice(8)]:html('no',{},403)};const r=await call(item);assert.equal(r.status,200);b=r.body;assert.equal(b.image,'https://s7d2.scene7.com/is/image/aeo/0395_1234_567_of?$pdp-mdg-opt$&fmt=webp');assert.match(b.warnings[0],/did not allow/);
 pages={'amzn.to/abc':go('https://www.amazon.com/dp/FIXTURE?tag=amanda-20',301),'www.amazon.com/dp/FIXTURE?tag=amanda-20':html(og)};b=(await call('https://amzn.to/abc')).body;assert.equal(b.url,'https://amzn.to/abc');assert.equal(b.product_url,'https://www.amazon.com/dp/FIXTURE');assert.equal(b.brand,'amzn.to');
});
