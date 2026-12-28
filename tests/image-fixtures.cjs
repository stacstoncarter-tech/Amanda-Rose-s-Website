'use strict';
// Builds synthetic files with every kind of hidden data around a real picture. No real photo or personal detail.
const zlib=require('node:zlib');
const ascii=s=>Buffer.from(s,'latin1'),u16=n=>{const b=Buffer.alloc(2);b.writeUInt16BE(n);return b},u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b},l32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
const crc=b=>{let c=~0;for(const x of b){c^=x;for(let i=0;i<8;i++)c=c>>>1^(c&1?0xEDB88320:0)}return ~c>>>0};
const seg=(m,...data)=>{const d=Buffer.concat(data.map(x=>Buffer.from(x)));return Buffer.concat([Buffer.from([0xFF,m]),u16(d.length+2),d])};
const chunk=(type,...data)=>{const d=Buffer.concat(data.map(x=>Buffer.from(x))),body=Buffer.concat([ascii(type),d]);return Buffer.concat([u32(d.length),body,u32(crc(body))])};
const part=(type,data)=>Buffer.concat([ascii(type),l32(data.length),Buffer.from(data),Buffer.alloc(data.length&1)]);
// Camera data with an orientation and a synthetic location text.
const tiff=(turn=1,text='GPS SECRETPLACE')=>Buffer.concat([ascii('MM\0*'),u32(8),u16(1),u16(0x112),u16(3),u32(1),u16(turn),u16(0),u32(0),ascii(text)]);
// Camera data with these fields: {number: text or whole number, or [numerator, denominator]}. inner goes into the second list.
const camera=(outer,inner={})=>{
 const list=(fields,at,extra=[])=>{const all=[...Object.entries(fields).map(([k,v])=>[+k,v]),...extra].sort((a,b)=>a[0]-b[0]),rows=[],data=[];let end=at+2+all.length*12+4;
  for(const [tag,v] of all){const own=typeof v==='string'?ascii(v+'\0'):Array.isArray(v)?Buffer.concat(v.map(u32)):null,type=typeof v==='string'?2:Array.isArray(v)?5:tag===0x112||tag===0x128?3:4;
   if(!own)rows.push(u16(tag),u16(type),u32(1),type===3?Buffer.concat([u16(v),u16(0)]):u32(v));else if(own.length<=4)rows.push(u16(tag),u16(type),u32(own.length),Buffer.concat([own,Buffer.alloc(4)]).subarray(0,4));else{rows.push(u16(tag),u16(type),u32(type===5?1:own.length),u32(end));data.push(own);end+=own.length}}
  return {bytes:Buffer.concat([u16(all.length),...rows,u32(0),...data]),end}};
 const first=list(outer,8,[[0x8769,0]]),second=list(inner,first.end);return Buffer.concat([ascii('MM\0*'),u32(8),list(outer,8,[[0x8769,first.end]]).bytes,second.bytes]);
};
const cameraSeg=(...a)=>seg(0xE1,ascii('Exif\0\0'),camera(...a));
// A press field (IPTC), such as 110 for the credit and 120 for the caption.
const press=(number,text)=>iptc('8BIM\x04\x04\0\0\0\0'+'\0'+String.fromCharCode(text.length+5)+'\x1c\x02'+String.fromCharCode(number)+'\0'+String.fromCharCode(text.length)+text);
const exif=(turn,text)=>seg(0xE1,ascii('Exif\0\0'),tiff(turn,text));
const xmp=text=>seg(0xE1,ascii('http://ns.adobe.com/xap/1.0/\0'),ascii(text));
const iptc=(text='8BIM\x04\x04SECRETAUTHOR')=>seg(0xED,ascii('Photoshop 3.0\0'),ascii(text));
// Content credentials as cameras and AI tools write them, split over segments when long.
const c2pa=(text,size=60000)=>{const box=Buffer.concat([ascii('jumbc2pa'),ascii(text)]),out=[];for(let i=0,n=1;i<box.length;i+=size,n++)out.push(seg(0xEB,ascii('JP'),u16(1),u32(n),u32(box.length+8),ascii('jumb'),box.subarray(i,i+size)));return Buffer.concat(out)};
const AI='http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',EDITED='http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia';
const intoJpeg=(jpeg,...extra)=>Buffer.concat([jpeg.subarray(0,2),...extra,jpeg.subarray(2)]);
const intoPng=(png,...extra)=>Buffer.concat([png.subarray(0,33),...extra,png.subarray(33)]);
const intoWebp=(webp,...extra)=>{const body=Buffer.concat([webp.subarray(8),...extra]);return Buffer.concat([ascii('RIFF'),l32(body.length),body])};
// A PNG from raw colour values: pixel(x,y) gives [r,g,b]. level 0 makes a large file.
const makePng=(w,h,pixel,level=6)=>{const raw=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw.set(pixel(x,y),y*(w*3+1)+1+x*3);return Buffer.concat([ascii('\x89PNG\r\n\x1a\n'),chunk('IHDR',u32(w),u32(h),[8,2,0,0,0]),chunk('IDAT',zlib.deflateSync(raw,{level})),chunk('IEND')])};
// A minimal wide-gamut RGB colour profile (Display P3 primaries, D50 adapted, gamma 2.2).
const profile=()=>{
 const s15=n=>{const b=Buffer.alloc(4);b.writeInt32BE(Math.round(n*65536));return b},xyz=(...v)=>Buffer.concat([ascii('XYZ \0\0\0\0'),...v.map(s15)]);
 const text=t=>Buffer.concat([ascii('desc\0\0\0\0'),u32(t.length+1),ascii(t+'\0'),Buffer.alloc(78+((4-(t.length+1+90)%4)%4))]);
 const curve=Buffer.concat([ascii('curv\0\0\0\0'),u32(1),u16(Math.round(2.2*256)),u16(0)]);
 const tags=[['desc',text('Synthetic wide')],['cprt',Buffer.concat([ascii('text\0\0\0\0'),ascii('none\0\0\0\0')])],['wtpt',xyz(.9642,1,.8249)],['rXYZ',xyz(.5151,.2412,-.0011)],['gXYZ',xyz(.292,.6922,.0419)],['bXYZ',xyz(.1571,.0666,.7841)],['rTRC',curve],['gTRC',curve],['bTRC',curve]];
 let at=128+4+tags.length*12;const table=[],data=[];for(const [n,d] of tags){table.push(ascii(n),u32(at),u32(d.length));data.push(d);at+=d.length}
 const head=Buffer.alloc(128);head.writeUInt32BE(at,0);head.writeUInt32BE(0x02400000,8);head.write('mntrRGB XYZ ',12,'latin1');head.write('acsp',36,'latin1');s15(.9642).copy(head,68);s15(1).copy(head,72);s15(.8249).copy(head,76);
 return Buffer.concat([head,u32(tags.length),...table,...data]);
};
const icc=()=>seg(0xE2,ascii('ICC_PROFILE\0\x01\x01'),profile());
module.exports={camera,cameraSeg,press,ascii,seg,chunk,part,tiff,exif,xmp,iptc,c2pa,icc,profile,makePng,intoJpeg,intoPng,intoWebp,AI,EDITED,zlib,crc};
