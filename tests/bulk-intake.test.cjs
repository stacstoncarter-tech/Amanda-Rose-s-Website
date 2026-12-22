const test=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const core=require('../rose-image-intake.js'),{png,jpeg,heif,zip}=require('./bulk-fixtures.cjs');
const code=c=>e=>{assert.equal(e.code,c,e.message);return true};
const open=(files,opt,limits)=>core.openZip(new Blob([zip(files,opt)]),limits);
const sha=b=>createHash('sha256').update(b).digest('hex');

test('detects type from bytes only',()=>{
 const webp=Buffer.concat([Buffer.from('RIFF\x10\0\0\0WEBPVP8 ','latin1')]);
 for(const [b,t] of [[jpeg(),'image/jpeg'],[png(),'image/png'],[webp,'image/webp'],[heif(),'image/heic'],[heif('mif1',['mif1','heic']),'image/heic'],[heif('mif1',['mif1']),'image/heif'],
  [heif('avif',['mif1','avif']),null],[heif('mif1',['mif1','avif']),null],[heif('isom',['mp42']),null],[Buffer.from('<svg onload=x>'),null],[Buffer.from('PK\x03\x04aaaaaaaaaaaaaa'),null],[Buffer.from([0xff,0xd8]),null]])assert.equal(core.detect(new Uint8Array(b)),t);
});
test('checksum matches an independent implementation and the known vector for abc',async()=>{
 for(const b of [jpeg(),png(4,200),heif()]){const r=await core.inspect(new Blob([b]));assert.equal(r.sha256,sha(b));assert.equal(r.size,b.length)}
 assert.equal(core.crc32(Buffer.from('123456789')),0xcbf43926);
 assert.equal(core.objectPath('ab'+'0'.repeat(62),'image/heic'),'originals/ab/ab'+'0'.repeat(62)+'.heic');
});
test('rejects empty, oversize and disguised files',async()=>{
 await assert.rejects(core.inspect(new Blob([])),code('empty'));
 await assert.rejects(core.inspect(new Blob([jpeg()]),{...core.LIMITS,fileBytes:50}),code('too_large'));
 await assert.rejects(core.inspect(new Blob(['not an image'],{type:'image/jpeg'})),code('type'));
});
test('extracts stored and deflated images byte for byte and skips non-images',async()=>{
 const a=png(1,80),b=heif(),z=await open([{name:'trip/',data:Buffer.alloc(0),method:0},{name:'trip/A.PNG',data:a},{name:'trip/b.heic',data:b,method:0},
  {name:'__MACOSX/trip/._A.PNG',data:jpeg()},{name:'trip/.DS_Store',data:Buffer.from('x')},{name:'trip/._b.heic',data:jpeg()},{name:'notes.txt',data:Buffer.from('x')},{name:'inner.zip',data:zip([])},{name:'link.jpg',data:Buffer.from('/etc/passwd'),unix:0xa1ff}],{comment:'made on a Mac'});
 assert.deepEqual(z.entries.map(e=>e.name),['A.PNG','b.heic']);
 assert.deepEqual(z.skipped.map(e=>e.name),['notes.txt','inner.zip','link.jpg']);
 assert.deepEqual(Buffer.from(await (await core.extract(z.entries[0])).arrayBuffer()),a);
 assert.deepEqual(Buffer.from(await (await core.extract(z.entries[1])).arrayBuffer()),b);
});
test('a nested archive renamed as an image is refused by its bytes',async()=>{
 const z=await open([{name:'x.jpg',data:zip([{name:'a.png',data:png()}])}]);
 await assert.rejects(core.inspect(await core.extract(z.entries[0])),code('type'));
});
test('rejects unsafe paths',async()=>{
 for(const name of ['../a.png','a/../../b.png','/etc/a.png','..\\a.png','C:\\a.png','a\0.png'])await assert.rejects(open([{name,data:png()}]),code('zip_path'),name);
});
test('rejects encrypted, zip64, multipart, damaged and oversized archives',async()=>{
 const f={name:'a.png',data:png()},L=core.LIMITS;
 await assert.rejects(open([{...f,flags:0x801}]),code('zip_encrypted'));
 await assert.rejects(open([{...f,size:0xffffffff}]),code('zip64'));
 await assert.rejects(open([f],{patchEnd:e=>{e.writeUInt16LE(0xffff,8);e.writeUInt16LE(0xffff,10)}}),code('zip64'));
 await assert.rejects(open([f],{patchEnd:e=>e.writeUInt16LE(1,4)}),code('zip_invalid'));
 await assert.rejects(open([f],{patchEnd:e=>e.writeUInt32LE(3,16)}),code('zip_invalid'));
 await assert.rejects(core.openZip(new Blob([zip([f]).subarray(0,-8)])),code('zip_invalid'));
 await assert.rejects(core.openZip(new Blob([jpeg()])),code('zip_invalid'));
 await assert.rejects(open([f,f,f],{},{...L,archiveEntries:2}),code('zip_entries'));
 await assert.rejects(open([f],{},{...L,archiveBytes:30}),code('zip_size'));
 await assert.rejects(open([f,f],{},{...L,expandedBytes:f.data.length+1}),code('zip_bomb'));
});
test('rejects bombs, overlaps and false sizes',async()=>{
 const zeros=Buffer.alloc(8*1048576),f={name:'a.png',data:png(2,64)};
 await assert.rejects(open([{name:'bomb.png',data:zeros}]),code('zip_bomb'));
 await assert.rejects(open([f,{...f,offset:0}]),code('zip_bomb'));
 let z=await open([{name:'liar.png',data:zeros,size:1000}]);await assert.rejects(core.extract(z.entries[0]),code('zip_size_mismatch'));
 z=await open([{...f,size:f.data.length+5}]);await assert.rejects(core.extract(z.entries[0]),code('zip_size_mismatch'));
 z=await open([{...f,crc:1}]);await assert.rejects(core.extract(z.entries[0]),code('zip_crc'));
 z=await open([{...f,packed:Buffer.alloc(200,0xff)}]);await assert.rejects(core.extract(z.entries[0]),code('zip_corrupt'));
 z=await open([{...f,localName:'b.png'}]);await assert.rejects(core.extract(z.entries[0]),code('zip_invalid'));
 z=await open([{...f,localMethod:0}]);await assert.rejects(core.extract(z.entries[0]),code('zip_invalid'));
 const big=await open([{...f,size:core.LIMITS.fileBytes+1,packed:Buffer.alloc(1048576)}]);assert.equal(big.entries.length,0);assert.match(big.skipped[0].reason,/50 MB/);
});
