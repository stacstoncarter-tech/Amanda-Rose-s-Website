// Synthetic fixtures only: example retailer domains and made-up ShopMy paths.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const {createIndex,productUrl,affiliateUrl}=require('../rose-affiliate-match.js');

const cap=(o={})=>({version:1,name:'Test Blazer Dress',brand:'Example Brand',variant:'Champagne',url:'https://shop.example.com/p/blazer?color=champagne',captured_at:'2026-01-01T00:00:00Z',...o});
const proof={source:'synthetic-fixture',recorded_by:'test-admin',recorded_at:'2026-01-02T00:00:00Z',evidence:'synthetic evidence 1'};
const rec=(o={})=>({affiliate_url:'https://shopmy.us/test/abc123',product_url:'https://shop.example.com/p/blazer?color=champagne',name:'Test Blazer Dress',brand:'Example Brand',variant:'Champagne',provenance:proof,...o});
const status=(captures,links)=>createIndex(captures,links).linkFor(captures[0]).status;

test('matches in both directions with provenance and no live-verification claim',()=>{
  const index=createIndex([cap()],[rec()]);
  const forward=index.linkFor(cap());
  assert.equal(forward.status,'matched');
  assert.equal(forward.affiliate_url,'https://shopmy.us/test/abc123');
  assert.equal(forward.verification,'recorded_evidence_only');
  assert.deepEqual(forward.provenance,[{...proof,recorded_at:'2026-01-02T00:00:00.000Z'}]);
  const back=index.productFor(forward.affiliate_url);
  assert.equal(back.status,'matched');
  assert.equal(back.product.url,cap().url);
});

test('URL normalization removes tracking only',()=>{
  assert.equal(productUrl('HTTPS://WWW.Shop.Example.com:443/p/blazer/?utm_source=x&size=2&color=a&fbclid=1'),'https://shop.example.com/p/blazer?color=a&size=2');
  assert.equal(status([cap({url:cap().url+'&utm_medium=social'})],[rec()]),'matched');
  assert.equal(status([cap({url:cap().url+'&sku=9'})],[rec()]),'no_match');
  assert.equal(status([cap({url:'https://shop.example.com/p/Blazer?color=champagne'})],[rec()]),'no_match');
  assert.equal(status([cap({url:'https://other.example.com/p/blazer?color=champagne'})],[rec()]),'no_match');
});

test('brand, name and variant must be exact',()=>{
  assert.equal(status([cap({name:'  TEST  blazer DRESS '})],[rec()]),'matched');
  for(const o of [{brand:'Example Brands'},{name:'Test Blazer'},{variant:'Black'}])
    assert.equal(status([cap()],[rec(o)]),'conflict',JSON.stringify(o));
  assert.equal(status([cap()],[rec({variant:''})]),'no_match');
});

test('incomplete or uncertain captures fail closed',()=>{
  for(const o of [{brand:''},{name:''},{name:'x'.repeat(101)},{variant:5},{version:2},{url:'http://shop.example.com/p'},{url:'https://u:p@shop.example.com/p'},
    {warnings:['The selected variant could not be identified uniquely. Check its image and price.']},
    {warnings:['Several products were found. Check that these details describe the product you selected.']}])
    assert.equal(status([cap(o)],[rec()]),'incomplete',JSON.stringify(o));
});

test('only real ShopMy HTTPS links are accepted, and none is invented',()=>{
  for(const u of ['http://shopmy.us/a','https://shopmy.us/','https://shopmy.us.example.com/a','https://evilshopmy.us/a','https://u@shopmy.us/a','https://shopmy.us:8443/a','https://shopmy.us/a b','',null]){
    assert.equal(affiliateUrl(u),'',String(u));
    const result=createIndex([cap()],[rec({affiliate_url:u})]).linkFor(cap());
    assert.equal(result.status,'no_match');
    assert.equal(result.affiliate_url,undefined);
  }
});

test('missing or future provenance is refused in both directions',()=>{
  for(const p of [undefined,{},{...proof,evidence:' '},{...proof,source:''},{...proof,recorded_by:undefined},{...proof,recorded_at:'soon'},{...proof,recorded_at:'2999-01-01T00:00:00Z'}]){
    const index=createIndex([cap()],[rec({provenance:p})]);
    assert.equal(index.linkFor(cap()).status,'no_match');
    assert.equal(index.productFor(rec().affiliate_url).status,'no_match');
    assert.equal(index.rejected.length,1);
  }
});

test('two links for one product are ambiguous',()=>{
  const other='https://shopmy.us/test/zzz999';
  const index=createIndex([cap()],[rec(),rec({affiliate_url:other})]);
  assert.equal(index.linkFor(cap()).status,'ambiguous');
  assert.equal(index.productFor(rec().affiliate_url).status,'ambiguous');
  assert.equal(index.productFor(other).status,'ambiguous');
});

test('one link claimed by two products is a conflict, even from a weak record',()=>{
  for(const second of [rec({variant:'Black'}),rec({variant:'Black',provenance:undefined}),rec({brand:'',provenance:undefined})]){
    const index=createIndex([cap()],[rec(),second]);
    assert.equal(index.linkFor(cap()).status,'conflict');
    assert.equal(index.productFor(rec().affiliate_url).status,'conflict');
  }
});

test('one product page with two identities is a conflict',()=>{
  assert.equal(status([cap(),cap({name:'Other Dress'})],[rec()]),'conflict');
});

test('duplicate captures and records collapse',()=>{
  const later=cap({captured_at:'2026-03-01T00:00:00Z',url:cap().url+'&utm_source=b'});
  const index=createIndex([cap(),later,cap()],[rec(),rec(),rec({provenance:{...proof,evidence:'synthetic evidence 2'}})]);
  const result=index.linkFor(cap());
  assert.equal(result.status,'matched');
  assert.equal(result.provenance.length,2);
  assert.equal(result.product.captured_at,'2026-03-01T00:00:00.000Z');
});

test('unknown inputs return no link or product',()=>{
  const index=createIndex([],[rec()]);
  assert.equal(index.linkFor(cap()).status,'no_match');
  assert.equal(index.productFor(rec().affiliate_url).status,'no_match');
  assert.equal(index.productFor('https://shopmy.us/test/unknown').status,'no_match');
  assert.equal(index.productFor('https://example.com/x').status,'invalid');
  assert.equal(createIndex().linkFor(null).status,'incomplete');
});

/* Independent review: attacks on the first draft, with the behaviour they led to. */
const PAGE='https://shop.example.com/p/blazer';
const plain=(o={})=>cap({url:PAGE,...o}),plainRec=(o={})=>rec({product_url:PAGE,...o});
const other=o=>rec({name:'Other Dress',product_url:'https://shop.example.com/p/other',...o});

test('a link reused for a second product in another spelling is still a conflict',()=>{
  const base=rec().affiliate_url;
  for(const u of [base+'#x',base+'/',base+'?utm_source=ig',base.replace('shopmy','www.shopmy'),base.replace('shopmy','go.shopmy'),base.replace('https','http'),base.replace('.us','.us:8443'),base.replace('abc','%61bc'),base.replace('https:','HTTPS:')]){
    const index=createIndex([cap()],[rec(),other({affiliate_url:u})]);
    assert.equal(index.linkFor(cap()).status,'conflict',u);
    assert.equal(index.productFor(base).status,'conflict',u);
  }
  // Codes that differ only in case can be different links.
  assert.equal(status([cap()],[rec(),other({affiliate_url:base.toUpperCase().replace('HTTPS://SHOPMY.US','https://shopmy.us')})]),'matched');
});

test('one link spelled two ways for the same product gives no link',()=>{
  assert.equal(status([cap()],[rec(),rec({affiliate_url:rec().affiliate_url+'/'})]),'ambiguous');
});

test('a missing variant is never assumed',()=>{
  const c=plain({variant:undefined}),l=plainRec({variant:undefined});
  assert.equal(status([c],[l]),'incomplete');
  assert.equal(status([plain()],[l]),'no_match');
  // Stated single-variant products match, but only when both sides say so.
  assert.equal(status([{...c,single_variant:true}],[{...l,single_variant:true}]),'matched');
  assert.equal(status([{...c,single_variant:true}],[l]),'no_match');
  for(const v of ['true',1])assert.equal(status([{...c,single_variant:v}],[{...l,single_variant:true}]),'incomplete');
  assert.equal(status([plain({single_variant:true})],[plainRec()]),'incomplete');
});

test('the variant value the capture tool reads identifies the variant',()=>{
  const c=v=>cap({variant:undefined,url:PAGE+'?variant='+v+'&utm_source=x'}),l=(v,o)=>rec({variant:undefined,product_url:PAGE+'?variant='+v,...o});
  const index=createIndex([c('1'),c('2')],[l('1'),l('2',{affiliate_url:'https://shopmy.us/test/two'})]);
  assert.equal(index.linkFor(c('1')).affiliate_url,rec().affiliate_url);
  assert.equal(index.linkFor(c('2')).affiliate_url,'https://shopmy.us/test/two');
  assert.equal(index.linkFor(c('1')).product.variant_basis,'page_address');
  assert.equal(status([c('1')],[l('2')]),'no_match');
  assert.equal(status([c('')],[l('')]),'incomplete');
  assert.equal(status([c('1&variant=2')],[l('1&variant=2')]),'incomplete');
});

test('variants chosen in the page fragment are not merged',()=>{
  const c=cap({variant:undefined,url:PAGE+'?variant=1#size=s'});
  assert.equal(status([c],[rec({variant:undefined,product_url:PAGE+'?variant=1#size=l'})]),'no_match');
  assert.equal(status([c],[rec({variant:undefined,product_url:PAGE+'?variant=1#size=s'})]),'matched');
  assert.equal(productUrl(PAGE+'#'),PAGE);
  assert.equal(productUrl(PAGE+'#:~:text=blazer'),PAGE);
});

test('stated variants can share a plain page, other mixtures cannot',()=>{
  const black=plainRec({variant:'Black',affiliate_url:'https://shopmy.us/test/black'});
  const index=createIndex([plain(),plain({variant:'Black'})],[plainRec(),black]);
  assert.equal(index.linkFor(plain()).affiliate_url,rec().affiliate_url);
  assert.equal(index.linkFor(plain({variant:'Black'})).affiliate_url,black.affiliate_url);
  assert.equal(index.productFor(black.affiliate_url).product.variant,'Black');
  for(const o of [{name:'Other Dress'},{brand:'Other Brand'},{variant:undefined,single_variant:true}])
    assert.equal(status([plain(),plain(o)],[plainRec()]),'conflict',JSON.stringify(o));
  // An address that already selects something belongs to one variant.
  assert.equal(status([cap(),cap({variant:'Black'})],[rec()]),'conflict');
});

test('a variant warning is honoured wherever it is in the list',()=>{
  const warnings=[...Array(10).fill('Other note.'),'The selected variant could not be identified uniquely. Check its image and price.'];
  assert.equal(status([cap({warnings})],[rec()]),'incomplete');
  assert.equal(status([cap({warnings:[null,5,Symbol('x'),{},'Missing price.']})],[rec()]),'matched');
  // Keep these phrases in step with the capture tool.
  const source=read('extension/product-importer/capture.js');
  for(const phrase of ['variant could not be identified','Several products were found'])assert(source.includes(phrase),phrase);
});

test('values the capture tool may have cut off are refused',()=>{
  for(const k of ['name','brand'])assert.equal(status([cap({[k]:'n'.repeat(100)})],[rec({[k]:'n'.repeat(100)})]),'incomplete',k);
  assert.equal(status([cap({name:'n'.repeat(99)})],[rec({name:'n'.repeat(99)})]),'matched');
});

test('text: composed accents are equal, look-alikes and compatibility characters are not',()=>{
  assert.equal(status([cap({brand:'Cafe\u0301'})],[rec({brand:'CAF\u00c9'})]),'matched');
  for(const [a,b] of [['Size \u00b2','Size 2'],['Champagne','Ch\u0430mpagne'],['Champagne','Champ\u200bagne'],['Red','Red\u202e']])
    assert.notEqual(status([cap({variant:a})],[rec({variant:b})]),'matched',b);
  for(const v of ['\u200b','-','Unknown','N/A','null','undefined',' ',7,{},[],'x\ud800'])for(const k of ['brand','name','variant'])
    assert.notEqual(status([cap({[k]:v})],[rec({[k]:v})]),'matched',k+' '+String(v));
});

test('ShopMy links are judged as written, not after repair',()=>{
  for(const u of ['https:shopmy.us/a','https:///shopmy.us/a','https://\uff53hopmy.us/a','https://shopmy.us:443/a',' https://shopmy.us/a','https://shopmy.us/a\u0001','https://shopmy.us/a\n','https://shopmy.us/\u202ea','https://shopmy.us\\@evil.example/a','https://shopmy.us@evil.example/a','https://u:p@shopmy.us/a','https://shopmy.us./a','https://a.b.shopmy.us/a','https://sh\u043epmy.us/a','https://xn--shpmy-xqf.us/a','https://shopmy.us.evil.example/a','https://shopmy.usa/a','https://shopmy.us/..','https://shopmy.us/a?x=%FF','javascript:alert(1)//shopmy.us/a',{},['https://shopmy.us/a']])
    assert.equal(affiliateUrl(u),'',String(u));
});

test('accepted ShopMy links also satisfy the database and product page rules',()=>{
  const sql=[...read('database/executive_publication_gate.sql').matchAll(/~\* '(\^https:[^']*shopmy[^']*)'/g)].map(m=>m[1]);
  const shop=/\/\^https:\\\/\\\/\(\[a-z0-9-\]\+\\\.\)\?shopmy\\\.us\\\/\\S\+\$\/i/.exec(read('rose-campaign-image.js'));
  assert(sql.length>0,'publication rule not found');assert(shop,'product page rule not found');
  const rules=[...sql.map(r=>new RegExp(r.replaceAll('[^[:space:]]','\\S'),'i')),/^https:\/\/([a-z0-9-]+\.)?shopmy\.us\/\S+$/i];
  for(const u of ['https://shopmy.us/p/1','https://go.shopmy.us/p/TEST-FIXTURE','HTTPS://GO.SHOPMY.US/p/x','https://www.shopmy.us/a?b=c#d','https://shopmy.us/a/../b','https://shopmy.us//evil.example/x']){
    const out=affiliateUrl(u);
    assert(out,u);
    for(const r of rules){assert(r.test(u),u);assert(r.test(out),out)}
    assert.match(new URL(out).host,/^([a-z0-9-]+\.)?shopmy\.us$/);
  }
});

test('a link naming a different destination is refused',()=>{
  const go=u=>'https://go.shopmy.us/r?url='+encodeURIComponent(u);
  assert.equal(status([cap()],[rec({affiliate_url:go(cap().url+'&utm_source=x')})]),'matched');
  for(const u of [go('https://evil.example/'),go('//evil.example/'),go('http://shop.example.com/p/blazer?color=champagne'),go(PAGE+'?color=black'),go(encodeURIComponent('https://evil.example/')),'https://go.shopmy.us/r/https://evil.example/','https://go.shopmy.us/r?https://evil.example/'])
    assert.equal(status([cap()],[rec({affiliate_url:u})]),'no_match',u);
});

test('retailer addresses: hosts, encodings and wrappers',()=>{
  for(const u of ['https://shopmy.us/p/blazer','https://go.shopmy.us/x','https://shop.example.com:8443/p','https://shop.example.com/p?v=%FF','https://shop.example.com/p\\q','https://shop.example.com/a\u0000b','ftp://shop.example.com/p',''])assert.equal(productUrl(u),'',u);
  assert.equal(productUrl(PAGE+'/caf%c3%a9/%7ex/'),PAGE+'/caf%C3%A9/~x');
  assert.equal(productUrl(PAGE+'/caf\u00e9'),PAGE+'/caf%C3%A9');
  assert.equal(productUrl('https://shop.example.com'),'https://shop.example.com/');
  const pairs=[[PAGE+'?size=1&size=2',PAGE+'?size=2&size=1'],[PAGE+'?v=a%26b=c',PAGE+'?v=a&b=c'],[PAGE+'/a%2Fb',PAGE+'/a/b'],[PAGE+'/%2561',PAGE+'/%61'],[PAGE+'?SKU=1',PAGE+'?sku=1'],[PAGE,'https://shop.example.com.evil.example/p/blazer'],[PAGE,'https://click.example.net/?u='+encodeURIComponent(PAGE)]];
  for(const [a,b] of pairs)assert.notEqual(productUrl(a),productUrl(b),a+' '+b);
  for(const u of [PAGE+'/',PAGE+'?srsltid=1&gbraid=2',PAGE.replace('shop.','www.shop.')])assert.equal(productUrl(u),PAGE);
});

test('provenance needs real evidence and an exact time',()=>{
  for(const p of [{evidence:'too short'},{evidence:'.'.repeat(30)},{evidence:'\u200b'.repeat(30)},{evidence:'a1'+'\u200b'.repeat(30)},{evidence:'x'.repeat(1501)},{source:'\u200b'},{recorded_at:'1'},{recorded_at:'2026-01-02'},{recorded_at:'2026-01-02T00:00:00'},{recorded_at:'2026-02-30T00:00:00Z'},{recorded_at:1767312000000}])
    assert.equal(status([cap()],[rec({provenance:{...proof,...p}})]),'no_match',JSON.stringify(p));
});

test('prototype names and malformed lists are ordinary data',()=>{
  for(const k of ['__proto__','constructor','toString','hasOwnProperty']){
    const c=cap({name:k,brand:k,variant:k,url:'https://shop.example.com/'+k}),l=rec({name:k,brand:k,variant:k,product_url:c.url,affiliate_url:'https://shopmy.us/'+k});
    assert.equal(createIndex([],[]).linkFor(c).status,'no_match');
    assert.equal(createIndex([],[]).productFor(l.affiliate_url).status,'no_match');
    assert.equal(status([c],[l]),'matched',k);
  }
  assert.equal(cap.polluted,undefined);
  const inherited=JSON.parse('{"__proto__":{"variant":"Champagne"}}');
  assert.equal(status([Object.assign(cap(),{variant:undefined},inherited)],[rec()]),'incomplete');
  for(const bad of ['text',{},5]){const index=createIndex(bad,bad);assert.equal(index.rejected.length,2);assert.equal(index.linkFor(cap()).status,'no_match')}
  assert.equal(createIndex([null,1,'x',[],,{}],[null,1,'x',[],,{}]).rejected.length,12);
});

test('answers do not depend on input order and callers cannot change the index',()=>{
  // Small seeded generator, so a failure can be repeated.
  let seed=20261222;const rnd=n=>{seed=(Math.imul(seed,1103515245)+12345)>>>0;return (seed>>>16)%n},pick=a=>a[rnd(a.length)];
  const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=rnd(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
  const one=()=>{const url=pick([PAGE,PAGE+'/',PAGE+'?utm_source=a',PAGE+'?variant=1','https://shop.example.com/p/two']);return {url,name:pick(['Dress','Dress','DRESS','Other']),brand:'Example Brand',variant:pick(['Red','Blue',undefined])}};
  const seen={};
  for(let round=0;round<400;round++){
    const captures=Array.from({length:1+rnd(4)},()=>cap({...one(),captured_at:pick(['2026-01-01T00:00:00Z','2026-01-02T00:00:00Z','bad'])}));
    const links=Array.from({length:1+rnd(4)},()=>{const {url,...o}=one();return rec({...o,product_url:url,affiliate_url:'https://shopmy.us/'+pick(['a','b','c','a/','d#x']),provenance:{...proof,evidence:'synthetic evidence number '+rnd(3)}})});
    const answers=(c,l)=>{const index=createIndex(c,l);return {f:captures.map(x=>index.linkFor(x)),b:links.map(x=>index.productFor(x.affiliate_url)),index}};
    const a=answers(captures,links),b=answers(shuffle(captures),shuffle(links));
    assert.deepEqual([a.f,a.b],[b.f,b.b]);
    for(const r of a.f){
      seen[r.status]=(seen[r.status]||0)+1;
      if(r.status!=='matched'){assert.equal(r.affiliate_url,undefined);continue}
      // Both directions give the same answer, and the link is one that was recorded.
      assert.deepEqual(a.index.productFor(r.affiliate_url),r);
      assert(links.some(l=>l.affiliate_url===r.affiliate_url));
    }
    for(const r of a.b)if(r.status==='matched')assert(captures.some(c=>a.index.linkFor(c).affiliate_url===r.affiliate_url));
  }
  for(const s of ['matched','conflict','ambiguous','no_match','incomplete'])assert(seen[s]>5,s+' '+seen[s]);
  const c=[cap()],l=[rec()],index=createIndex(c,l),r=index.linkFor(cap());
  r.product.name='changed';r.provenance[0].evidence='changed';l[0].affiliate_url='https://shopmy.us/changed';c[0].name='changed';
  assert.equal(index.linkFor(cap()).affiliate_url,'https://shopmy.us/test/abc123');
  assert.equal(index.linkFor(cap()).product.name,'Test Blazer Dress');
  assert.equal(index.linkFor(cap()).provenance[0].evidence,proof.evidence);
});

test('10,000 products, 10,000 variants of one page and 10,000 repeated records stay fast',()=>{
  const n=10000,timed=(name,run)=>{const t=performance.now();run();const ms=performance.now()-t;assert(ms<10000,name+' took '+Math.round(ms)+' ms')};
  const url=i=>'https://shop.example.com/p/'+i,link=i=>'https://shopmy.us/test/'+i;
  timed('products',()=>{
    const captures=Array.from({length:n},(_,i)=>cap({name:'Dress '+i,url:url(i)})),index=createIndex(captures,captures.map((c,i)=>rec({name:c.name,product_url:c.url,affiliate_url:link(i)})));
    assert.equal(index.rejected.length,0);
    for(let i=0;i<n;i++){assert.equal(index.linkFor(captures[i]).affiliate_url,link(i));assert.equal(index.productFor(link(i)).product.url,url(i))}
  });
  timed('variants',()=>{
    const captures=Array.from({length:n},(_,i)=>plain({variant:'V'+i})),index=createIndex(captures,captures.map((c,i)=>plainRec({variant:c.variant,affiliate_url:link(i)})));
    for(let i=0;i<n;i++)assert.equal(index.linkFor(captures[i]).affiliate_url,link(i));
  });
  timed('repeats',()=>{
    const index=createIndex([cap()],Array.from({length:n},(_,i)=>rec({provenance:{...proof,evidence:'synthetic evidence number '+i}})));
    assert.equal(index.linkFor(cap()).provenance.length,n);
  });
  timed('long values',()=>{
    const long='https://shop.example.com/'+'%'.repeat(5e6);
    assert.equal(productUrl(long),'');assert.equal(affiliateUrl('https://shopmy.us/'+'a'.repeat(5e6)),'');
    assert.equal(status([cap({name:'n'.repeat(5e6)})],[rec({name:'n'.repeat(5e6)})]),'incomplete');
  });
});

test('works with the importer in a page, and says so when the importer is missing',()=>{
  const load=files=>{const window={},context=vm.createContext({window,URL,URLSearchParams});for(const f of files)vm.runInContext(read(f),context);return window};
  const api=load(['rose-product-import.js','rose-affiliate-match.js']).RoseAffiliateMatch;
  assert.equal(api.createIndex([cap()],[rec()]).linkFor(cap()).status,'matched');
  assert.throws(()=>load(['rose-affiliate-match.js']),/rose-product-import\.js/);
});

test('real capture tool output matches only when it identifies the variant',()=>{
  const run=(url,product)=>{
    const document={querySelectorAll:s=>s.includes('ld+json')?[{textContent:JSON.stringify(product)}]:[],querySelector:()=>null};
    const context=vm.createContext({document,location:new URL(url),URL,Date});vm.runInContext(read('extension/product-importer/capture.js'),context);
    return JSON.parse(JSON.stringify(vm.runInContext('roseCaptureProduct()',context)));
  };
  const offer=v=>({'@type':'Product',name:'Test Coat '+v,offers:{price:'10',priceCurrency:'USD',url:'/p/coat?variant='+v}});
  const group={'@type':'ProductGroup',name:'Test Coat',url:'/p/coat',brand:{name:'Example Brand'},hasVariant:[offer('red'),offer('blue')]};
  const base='https://shop.example.com/p/coat',record={name:'Test Coat red',variant:undefined,product_url:base+'?variant=red'};
  assert.equal(status([run(base+'?variant=red&utm_source=x',group)],[rec(record)]),'matched');
  assert.equal(status([run(base+'?variant=blue',group)],[rec(record)]),'no_match');
  assert.equal(status([run(base+'?variant=green',group)],[rec(record)]),'incomplete');
  assert.equal(status([run(base,group)],[rec(record)]),'incomplete');
});

/* Earlier links of one saved product, for the person who decides on the ShopMy step. */
const {earlierLinks,saveable,sameLink,elsewhere}=require('../rose-affiliate-match.js');
const product=(o={})=>({name:'Test Dress',url:PAGE+'?variant=1&utm_source=x',image:'https://shop.example.com/a.jpg',description:'Soft dress',category:'fashion',catalog:{brand:'Example Brand',imported_price:'10'},...o});
const review=(o={})=>({url:'https://go.shopmy.us/p/a',decision:'approved',at:'2026-12-01T10:00:00Z',live:product(),...o});

test('one earlier link of an unchanged product is offered; price, category and tracking do not count as changes',()=>{
  const now=product({url:PAGE+'?utm_source=y&variant=1',category:'beauty',name:' Test  Dress ',catalog:{brand:'Example Brand',imported_price:'20',import_price_checked_at:'x'}});
  assert.deepEqual(earlierLinks(now,[review()]),{status:'same',links:[{url:'https://go.shopmy.us/p/a',at:'2026-12-01T10:00:00Z',rejected:false,changed:[],replaced:false}]});
});
test('any change that can mean another color or size makes it only a possible match, and names it',()=>{
  for(const [o,word] of [[{url:PAGE+'?variant=2'},'shop address'],[{url:PAGE+'?variant=1#size=l'},'shop address'],[{name:'Test Dress Red'},'name'],[{image:'https://shop.example.com/b.jpg'},'picture'],[{description:'Soft red dress'},'description'],[{catalog:{brand:'Other'}},'brand'],[{catalog:{brand:'Example Brand',color:'Red'}},'color or size'],[{catalog:{brand:'Example Brand',Size:'L'}},'color or size']]){
    const r=earlierLinks(product(o),[review()]);assert.equal(r.status,'possible',word);assert.deepEqual(r.links[0].changed,[word]);
  }
  assert.equal(earlierLinks(product(),[review({live:null})]).status,'possible');
  assert.equal(earlierLinks(undefined,[review()]).status,'possible');
});
test('several different links are never reduced to one, whatever their order; the same link counts once',()=>{
  const a=review(),b=review({url:'https://go.shopmy.us/p/b',at:'2026-12-05T10:00:00Z'}),again=review({at:'2026-11-01T10:00:00Z',live:product({name:'Old'})});
  for(const list of [[a,b,again],[again,b,a],[b,again,a]]){const r=earlierLinks(product(),list);assert.equal(r.status,'several');assert.deepEqual(r.links.map(l=>[l.url.slice(-1),l.at,l.changed]),[['b',b.at,[]],['a',a.at,[]]])}
  assert.equal(earlierLinks(product(),[a,review({url:a.url+'/'})]).status,'several');
});
test('only approvals offer a link, and a later rejection is mentioned',()=>{
  const no=o=>review({decision:'rejected',...o});
  assert.equal(earlierLinks(product(),[no()]).status,'none');
  const r=earlierLinks(product(),[review(),no({at:'2026-12-09T10:00:00Z'})]);assert.equal(r.status,'possible');assert.equal(r.links[0].rejected,true);assert.equal(r.links[0].at,review().at);
  assert.equal(earlierLinks(product(),[no({at:'2026-11-01T10:00:00Z'}),review()]).status,'same');
  const other=(at,url='https://go.shopmy.us/p/other')=>no({at,url}),later=at=>earlierLinks(product(),[review(),other(at)]);
  assert.deepEqual([later('2026-12-09T10:00:00Z').status,later('2026-12-09T10:00:00Z').links[0].replaced],['possible',true]);
  assert.deepEqual([later('2026-11-01T10:00:00Z').status,later('2026-11-01T10:00:00Z').links[0].replaced],['same',false]);
  assert.equal(earlierLinks(product(),[review(),other('2026-12-09T10:00:00Z',review().url+'/')]).links[0].replaced,false);
  for(const list of [null,undefined,[],[review({url:'https://evil.example/shopmy.us/a'}),review({url:null})]])assert.equal(earlierLinks(product(),list).status,'none');
});
test('the rule for a pasted link is the database rule, wider than the strict one',()=>{
  const rule=new RegExp(/'(\^https:[^']*shopmy[^']*)'/.exec(read('database/executive_artwork_people.sql'))[1].replaceAll('[^[:space:]]','\\S'),'i');
  const wide=['https://shopmy.us/p/\u00e9','https://shopmy.us/a?x=%FF','https://shopmy.us/a\\b','https://go.shopmy.us/..'],strict=['https://shopmy.us/p/a','HTTPS://GO.shopmy.us/a#x'];
  for(const u of wide){assert(saveable(u),u);assert(rule.test(u),u);assert.equal(affiliateUrl(u),'',u)}
  for(const u of strict){assert(saveable(u)&&rule.test(u)&&affiliateUrl(u),u)}
  for(const u of ['http://shopmy.us/a','https://shopmy.us','https://shopmy.us/','https://shopmy.us:443/a','https://shopmy.us.evil.example/a','https://u@shopmy.us/a','https://evil.example/shopmy.us/a','https://a.b.shopmy.us/a','https://shopmy.us/a b','https://shopmy.us/'+'a'.repeat(4096),'',null,7]){assert.equal(saveable(u),false,String(u));if(typeof u==='string'&&u.length<4096)assert.equal(rule.test(u),false,u)}
});
test('spellings of one link are the same link, other links are not; a named destination is compared',()=>{
  const a='https://shopmy.us/p/a';
  for(const b of [a,a+'/',a+'#x',a+'?utm_source=i','https://go.shopmy.us/p/a','https://shopmy.us/p/%61'])assert(sameLink(a,b),b);
  for(const b of ['https://shopmy.us/p/A','https://shopmy.us/p/b',a+'?id=2','https://evil.example/p/a','',undefined])assert(!sameLink(a,b),String(b));
  assert(!sameLink('not a link','other'));
  const go='https://go.shopmy.us/r?url=';assert.equal(elsewhere(go+encodeURIComponent(PAGE+'?utm_source=x'),PAGE),false);assert.equal(elsewhere(go+encodeURIComponent('https://evil.example/'),PAGE),true);assert.equal(elsewhere(a,PAGE),false);
});
test('the saved note says only what happened and always passes the database rule for evidence',()=>{
  const context=vm.createContext({window:{},document:{},URL,URLSearchParams});
  for(const f of ['rose-executive-links.js','rose-executive-next.js','rose-product-import.js','rose-affiliate-match.js','rose-executive-shopmy.js'])vm.runInContext(read(f),context);
  const {note,warnings}=context.window.RoseShopmyStep,item=o=>({at:'',kept:false,changed:[],rejected:false,saved:[],before:[],elsewhere:false,...o});
  const pasted=note(item());assert.match(pasted,/^Pasted by an administrator\. The administrator opened the link from the page and then pressed/);assert.equal(warnings(item()).length,0);
  assert.match(note(item({at:'2026-12-01T23:30:00Z'})),/^Offered by the page: approved earlier for this product, on 2026-12-01\. The administrator/);
  const all=item({at:'2026-12-01T10:00:00Z',changed:['shop address'],rejected:true,saved:Array.from({length:9},(_,i)=>'“'+'n'.repeat(60)+i+'”'),before:['“Old”'],elsewhere:true}),text=note(all);
  assert.equal(warnings(all).length,5);for(const w of warnings(all))assert(text.includes(w),w);assert(text.length<1500);assert.match(text,/ and 6 more/);assert.match(text,/right color and size\?$/);
  for(const t of [pasted,text])assert(context.window.RoseCampaignNext.readable(t)&&!context.window.RoseAlbumLinks.has(t));
  assert.doesNotMatch(text,/verified|checked by/i);
});
