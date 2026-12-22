// Synthetic links only: none of these addresses points at a real album or file.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const window={};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'..','rose-executive-links.js'),'utf8'),{window});
const {has,refuse}=window.RoseAlbumLinks;

test('iCloud bearer links are recognised',()=>{
 for(const link of ['https://www.icloud.com/sharedalbum/#FAKE','https://share.icloud.com/photos/FAKE','https://share.icloud/photos/FAKE','icloud.com/photos/#FAKE',
  'https://cvws.icloud-content.com/B/FAKE/IMG.HEIC?o=FAKE','HTTPS://CVWS.ICLOUD-CONTENT.COM/B/FAKE','https://user@www.icloud.com/sharedalbum/#FAKE','https://user@icloud.com/#FAKE',
  'https%3A%2F%2Fwww.icloud.com%2Fsharedalbum%2F%23FAKE','owner@icloud.com sent https://www.icloud.com/sharedalbum/#FAKE'])assert.equal(has('Photo from '+link),true,link);
});
test('email addresses and ordinary notes are allowed',()=>{
 for(const note of ['Sent by owner@icloud.com on 1 December','Confirmed with first.last+photos@me.icloud.com.','mailto:owner@icloud.com','Original in the private iCloud album, chosen by hand',''])assert.equal(has(note),false,note);
});
test('refusal never repeats the link',()=>{
 assert.throws(()=>refuse('fine','https://www.icloud.com/sharedalbum/#SECRET'),e=>/Remove the iCloud link/.test(e.message)&&!e.message.includes('SECRET'));
 refuse('fine',undefined);
});
