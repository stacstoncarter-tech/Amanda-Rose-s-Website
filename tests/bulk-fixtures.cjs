// Synthetic images and a small ZIP writer whose fields can be corrupted on purpose.
const zlib=require('node:zlib'),{crc32}=require('../rose-image-intake.js');
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b},u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b};
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(body));return Buffer.concat([len,body,crc])}
function png(seed=1,side=16){
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(side,0);ihdr.writeUInt32BE(side,4);ihdr[8]=8;ihdr[9]=2;
 const raw=Buffer.alloc((side*3+1)*side);for(let i=0,x=seed;i<raw.length;i++){x=(x*1103515245+12345)>>>0;raw[i]=i%(side*3+1)?x>>>16:0}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const jpeg=(seed=1,n=200)=>Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(n,seed),Buffer.from([0xff,0xd9])]);
function heif(major='heic',brands=['mif1','heic'],seed=1){const size=16+brands.length*4,b=Buffer.alloc(size);b.writeUInt32BE(size);b.write('ftyp'+major,4);brands.forEach((x,i)=>b.write(x,16+i*4));return Buffer.concat([b,Buffer.alloc(300,seed)])}
function zip(files,{comment='',patchEnd}={}){
 const local=[],central=[];let at=0;
 for(const f of files){
  const name=Buffer.from(f.name),method=f.method??8,packed=f.packed??(method===8?zlib.deflateRawSync(f.data):f.data),size=f.size??f.data.length,crc=f.crc??crc32(f.data),flags=f.flags??0x800;
  const lname=Buffer.from(f.localName??f.name),offset=f.offset??at,extra=f.extra??Buffer.alloc(0);
  const l=Buffer.concat([u32(0x04034b50),u16(20),u16(flags),u16(f.localMethod??method),u32(0),u32(crc),u32(packed.length),u32(size),u16(lname.length),u16(extra.length),lname,extra,packed]);
  central.push(Buffer.concat([u32(0x02014b50),u16(f.unix?0x314:20),u16(20),u16(flags),u16(method),u32(0),u32(crc),u32(f.cdPacked??packed.length),u32(size),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(f.unix?(f.unix<<16)>>>0:0),u32(offset),name]));
  local.push(l);at+=l.length;
 }
 const cd=Buffer.concat(central),end=Buffer.concat([u32(0x06054b50),u16(0),u16(0),u16(files.length),u16(files.length),u32(cd.length),u32(at),u16(comment.length),Buffer.from(comment)]);
 patchEnd?.(end);return Buffer.concat([...local,cd,end]);
}
module.exports={png,jpeg,heif,zip};
