const {test}=require('node:test'),assert=require('node:assert/strict'),{inspect}=require('../rose-image-metadata.js');
const ascii=s=>Buffer.from(s,'latin1'),u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b},l32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const chunk=(type,data='')=>Buffer.concat([u32(data.length),ascii(type),Buffer.from(data),u32(0)]);
const png=(...extra)=>Buffer.concat([ascii('\x89PNG\r\n\x1a\n'),chunk('IHDR',Buffer.alloc(13)),...extra,chunk('IDAT','x'),chunk('IEND')]);
const seg=(m,data)=>{const n=Buffer.alloc(2);n.writeUInt16BE(data.length+2);return Buffer.concat([Buffer.from([0xFF,m]),n,Buffer.from(data)])};
const jfif=seg(0xE0,ascii('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),scan=Buffer.concat([seg(0xDA,Buffer.alloc(10)),Buffer.from([1,0xFF,0,2,0xFF,0xD0,3])]);
const jpeg=(...extra)=>Buffer.concat([Buffer.from([0xFF,0xD8]),jfif,...extra,seg(0xDB,Buffer.alloc(65)),seg(0xC2,Buffer.alloc(15)),seg(0xC4,Buffer.alloc(20)),scan,seg(0xC4,Buffer.alloc(20)),scan,Buffer.from([0xFF,0xD9])]);
const part=(type,data)=>Buffer.concat([ascii(type),l32(data.length),Buffer.from(data),Buffer.alloc(data.length&1)]);
const webp=(...parts)=>{const body=Buffer.concat([ascii('WEBP'),...parts]);return Buffer.concat([ascii('RIFF'),l32(body.length),body])};
const found=b=>inspect(b).found.join('; ');
test('clean pictures pass, including colour profiles and progressive JPEG',()=>{
 assert.deepEqual(inspect(png(chunk('iCCP','p'),chunk('pHYs','123456789'))),{type:'image/png',found:[]});
 assert.deepEqual(inspect(jpeg(seg(0xE2,ascii('ICC_PROFILE\0\x01\x01x')),seg(0xEE,ascii('Adobe\0d\0\0\0\0\x01')))),{type:'image/jpeg',found:[]});
 assert.deepEqual(inspect(webp(part('VP8X',Buffer.alloc(10)),part('VP8 ','abc'))),{type:'image/webp',found:[]});
});
test('location, camera, prompt, comment and provenance data are named',()=>{
 for(const [b,want] of [[jpeg(seg(0xE1,ascii('Exif\0\0MM GPS'))),/EXIF camera or location/],[jpeg(seg(0xE1,ascii('http://ns.adobe.com/xap/1.0/\0x'))),/XMP/],[jpeg(seg(0xED,ascii('Photoshop 3.0\0'))),/IPTC/],[jpeg(seg(0xFE,ascii('hello'))),/comment/],[jpeg(seg(0xEB,ascii('JP'))),/C2PA/],[jpeg(seg(0xE2,ascii('MPF\0x'))),/unrecognised data \(APP2\)/],[jpeg(seg(0xE0,ascii('JFXX\0x'))),/thumbnail/],
  [png(chunk('eXIf','x')),/EXIF/],[png(chunk('tEXt','parameters\0secret')),/prompt or author/],[png(chunk('iTXt','x')),/prompt or author/],[png(chunk('caBX','x')),/C2PA/],[png(chunk('zzZz','x')),/unrecognised data \(zzZz\)/],[png(chunk('acTL','x')),/animation/],
  [webp(part('VP8 ','ab'),part('EXIF','xx')),/EXIF/],[webp(part('VP8 ','ab'),part('XMP ','xx')),/XMP/],[webp(part('ANIM','xx'),part('ANMF','xx')),/animation/]])assert.match(found(b),want);
});
test('metadata after the first scan and data after the end are found',()=>{
 const j=jpeg();assert.match(found(Buffer.concat([j.subarray(0,j.length-2),seg(0xE1,ascii('Exif\0\0GPS')),j.subarray(-2)])),/EXIF/);
 for(const b of [jpeg(),png(),webp(part('VP8 ','ab'))])assert.match(found(Buffer.concat([b,ascii('hidden')])),/extra data after/);
});
test('damaged, truncated and other files are refused, never passed',()=>{
 for(const b of [jpeg(),png(),webp(part('VP8 ','abcd'))])for(let n=0;n<b.length;n++){let clean=false;try{clean=!inspect(b.subarray(0,n)).found.length}catch{}assert.equal(clean,false,'truncated at '+n)}
 assert.throws(()=>inspect(ascii('<svg xmlns="x"></svg>')),/not a JPEG/);assert.throws(()=>inspect(ascii('GIF89a......')),/not a JPEG/);
});
test('works on an ArrayBuffer, as the page passes it',()=>{const p=png();assert.equal(inspect(p.buffer.slice(p.byteOffset,p.byteOffset+p.length)).type,'image/png')});
