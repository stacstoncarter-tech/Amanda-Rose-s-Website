// Synthetic links only: none of these addresses points at a real album or file.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.resolve(__dirname,'..','rose-executive-links.js'),'utf8'),window={};vm.runInNewContext(source,{window});
const {has,refuse,hide}=window.RoseAlbumLinks,twice=encodeURIComponent(encodeURIComponent('https://www.icloud.com/sharedalbum/#FAKE')),same=(a,b)=>assert.equal(JSON.stringify(a),JSON.stringify(b));
const groups={
 'iCloud':['https://www.icloud.com/sharedalbum/#FAKE','https://www.icloud.com/sharedalbum/de-de/#FAKE','https://share.icloud.com/photos/FAKE','https://share.icloud/photos/FAKE','icloud.com/photos/#FAKE','www.icloud.com.cn/sharedalbum/#FAKE',
  'https://p01-sharedstreams.icloud.com/FAKE/sharedstreams/webstream','https://cvws.icloud-content.com/B/FAKE/IMG.HEIC?o=FAKE','HTTPS://CVWS.ICLOUD-CONTENT.COM/B/FAKE','https://www.icloud.com:443/sharedalbum/#FAKE','https://www.icloud.com./sharedalbum/#FAKE',
  'https://user@www.icloud.com/sharedalbum/#FAKE','https://user@icloud.com/#FAKE','owner@icloud.com sent https://www.icloud.com/sharedalbum/#FAKE','/sharedalbum/#FAKE'],
 'Google Photos and Dropbox':['https://photos.app.goo.gl/FAKE','https://photos.google.com/share/FAKE?key=FAKE','https://goo.gl/photos/FAKE','https://lh3.googleusercontent.com/pw/FAKE=w100','https://www.dropbox.com/scl/fo/FAKE/h?rlkey=FAKE','dropbox.com/s/FAKE/a.jpg','https://dl.dropboxusercontent.com/s/FAKE/a.jpg','https://db.tt/FAKE'],
 'encoded':['https%3A%2F%2Fwww.icloud.com%2Fsharedalbum%2F%23FAKE',twice,'https://example.com/go?to='+encodeURIComponent('https://photos.app.goo.gl/FAKE'),'https://www%2Eicloud%2Ecom/sharedalbum/#FAKE','https:\\/\\/www.icloud.com\\/sharedalbum\\/#FAKE','https:\\\\www.icloud.com\\sharedalbum\\#FAKE',
  'https&#58;&#47;&#47;www&#46;icloud&#46;com&#x2F;sharedalbum&#x2F;#FAKE','www&period;icloud&period;com&sol;sharedalbum&sol;&num;FAKE','\\u0068ttps://www\\u002eicloud\\u002ecom\\u002fsharedalbum\\u002f#FAKE','https://www.icl%6Fud.com/sharedalbum/#FAKE'],
 'spaced or disguised':['https://www.icloud.com / sharedalbum / #FAKE','https://www.icloud .com/sharedalbum/#FAKE','https://www . icloud . com/sharedalbum/#FAKE','https://www.icl\noud.com/shared\nalbum/#FAKE','w w w . i c l o u d . c o m / s h a r e d a l b u m / # F A K E','www[.]icloud[.]com/sharedalbum/#FAKE','www(dot)icloud(dot)com/sharedalbum/#FAKE','www dot icloud dot com/sharedalbum/#FAKE',
  'https://www.i\u200bcloud.com/sharedalbum/#FAKE','https://www.i\u00adcloud.com/sharedalbum/#FAKE','https://www\uff0eicloud\uff0ecom/sharedalbum/#FAKE','https://www.icloud\u3002com/sharedalbum/#FAKE','photos.app.goo.gl / FAKE','https://photos . google . com / share / FAKE','www.dropbox.com / s / FAKE']};
for(const [name,links] of Object.entries(groups))test(name+' links are recognised',()=>{for(const link of links)for(const text of [link,'Photo from '+link,'('+link+')','Album:'+link+', chosen by hand'])assert.equal(has(text),true,text)});
test('email addresses, mentions and ordinary links are allowed',()=>{
 for(const note of ['Sent by owner@icloud.com on 1 December','Confirmed with first.last+photos@me.icloud.com.','mailto:owner@icloud.com','From owner@icloud.com/other@icloud.com','Ask a@icloud.com, b@icloud.com','Original in the private iCloud album, chosen by hand','Chosen on icloud.com, then saved to the phone','Saved from icloud.com.','Is it on icloud.com? Yes',
  'Shared album, Google Photos and Dropbox were all checked','Downloaded from photos.google.com and dropbox.com by Amanda','Stored in iCloud / photos / Christmas','https://go.shopmy.us/p/TEST-FIXTURE','https://example.com/icloud-case?color=red','https://example.com/dropbox.html','https://noticloud.com/case','https://icloud.com.example/case','https://lh3.googleusercontent.com/product-image','100% cotton, 50%25 off, a \\ b & c','#sharedalbum',''])assert.equal(has(note),false,note);
 for(const value of [null,undefined,0,12])assert.equal(has(value),false);
});
test('refusal never repeats the link',()=>{
 assert.throws(()=>refuse('fine','https://www.icloud.com/sharedalbum/#SECRET'),e=>/Remove the private photo link/.test(e.message)&&!e.message.includes('SECRET'));
 refuse('fine',undefined);
});
test('hiding replaces the whole text, at any depth, and leaves everything else as it was',()=>{
 const safe={a:[1,null,true,'owner@icloud.com'],b:{c:'https://example.com/x'}};same(hide(safe),safe);
 const out=JSON.stringify(hide({a:['ok',{b:'see https://photos.app.goo.gl/SECRET now'}],'https://db.tt/SECRET':1}));assert(!out.includes('SECRET'));assert(out.includes('ok'));
});
test('long text is checked quickly',()=>{
 for(const part of ['a','a.','a@','icloud.','icloud.com ','a@icloud.com ','%25','/',' ','sharedalbum '])for(const text of [part.repeat(20000)]){const start=Date.now();has(text);assert(Date.now()-start<1500,JSON.stringify(part)+' took '+(Date.now()-start)+' ms')}
});
test('older Safari can load the file',()=>assert(!/\(\?<[=!]/.test(source)));
