// Synthetic fixtures only: example retailer domains and made-up ShopMy paths.
const test=require('node:test'),assert=require('node:assert/strict');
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
  assert.equal(productUrl('HTTPS://WWW.Shop.Example.com:443/p/blazer/?utm_source=x&size=2&color=a&fbclid=1#top'),'https://shop.example.com/p/blazer?color=a&size=2');
  assert.equal(status([cap({url:cap().url+'&utm_medium=social#reviews'})],[rec()]),'matched');
  assert.equal(status([cap({url:cap().url+'&sku=9'})],[rec()]),'no_match');
  assert.equal(status([cap({url:'https://shop.example.com/p/Blazer?color=champagne'})],[rec()]),'no_match');
  assert.equal(status([cap({url:'https://other.example.com/p/blazer?color=champagne'})],[rec()]),'no_match');
});

test('brand, name and variant must be exact',()=>{
  assert.equal(status([cap({name:'  TEST  blazer DRESS '})],[rec()]),'matched');
  for(const o of [{brand:'Example Brands'},{name:'Test Blazer'},{variant:'Black'},{variant:''}])
    assert.equal(status([cap()],[rec(o)]),'conflict',JSON.stringify(o));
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
