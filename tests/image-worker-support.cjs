'use strict';
// A STAND-IN for a ComfyUI server, not ComfyUI and not image generation: it answers the documented addresses
// with a drawn picture so the adapter can be tested. mode: ok, error, hang, bad, flat, huge, wrong, two, off.
const http=require('node:http'),zlib=require('node:zlib'),{encode}=require('../workers/image-generation/png.cjs');
const chunk=(type,body)=>{const t=Buffer.concat([Buffer.from(type,'latin1'),Buffer.from(body)]),n=Buffer.alloc(4),c=Buffer.alloc(4);n.writeUInt32BE(body.length);c.writeUInt32BE(zlib.crc32(t));return Buffer.concat([n,t,c])};
const withChunk=(png,type,body)=>Buffer.concat([png.subarray(0,33),chunk(type,body),png.subarray(33)]);
const listen=server=>new Promise(r=>server.listen(0,'127.0.0.1',()=>r('http://127.0.0.1:'+server.address().port)));
const body=async q=>{const p=[];for await(const x of q)p.push(x);return Buffer.concat(p)};
async function fakeComfy(){
 const state={mode:'ok',graphs:[],uploads:[],tidied:[],last:null};
 const server=http.createServer(async(q,r)=>{const u=new URL(q.url,'http://x'),data=await body(q),json=v=>{r.setHeader('content-type','application/json');r.end(JSON.stringify(v))};
  if(state.mode==='off'){r.statusCode=500;return r.end('prompt text repeated in an error')}
  if(u.pathname==='/upload/image'){state.uploads.push(data);return json({name:'rose-reference.img'})}
  if(q.method==='POST'&&u.pathname==='/prompt'){state.graphs.push(JSON.parse(data).prompt);return json({prompt_id:'run-'+state.graphs.length})}
  if(q.method==='POST'){state.tidied.push(u.pathname);return json({})}
  if(u.pathname.startsWith('/history/')){const id=u.pathname.split('/').pop();if(state.mode==='hang')return json({});if(state.mode==='error')return json({[id]:{status:{status_str:'error'},outputs:{}}});
   const image={filename:'a b.png',subfolder:'',type:'output'};return json({[id]:{status:{status_str:'success'},outputs:{9:{images:state.mode==='two'?[image,image]:[image]}}}})}
  if(u.pathname==='/view'){const g=state.graphs.at(-1),w=g[5].inputs.width,h=g[5].inputs.height,s=g[3].inputs.seed;
   if(state.mode==='huge')return r.end(Buffer.alloc(10485761));if(state.mode==='bad')return r.end('<html>not an image</html>');
   const png=state.mode==='flat'?encode(w,h,()=>[0,0,0]):encode(state.mode==='wrong'?w+64:w,h,(x,y)=>[x*200/w|0,y*200/h|0,s%256]);
   state.last=withChunk(png,'tEXt','prompt\0'+g[6].inputs.text);return r.end(state.last)}
  r.statusCode=404;r.end()});
 return {state,server,url:await listen(server)};
}
module.exports={fakeComfy,withChunk,listen,body};
