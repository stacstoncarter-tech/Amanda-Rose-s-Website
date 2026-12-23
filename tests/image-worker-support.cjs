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
  if(u.pathname==='/upload/image'){state.uploads.push(data);return json({name:'rose-reference-0.img'})}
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
// A STAND-IN for the Cloudflare address: documented answers only, with a drawn picture. Never image generation.
// mode: ok, jpeg, raw, hang, or [status, code].
const jpg=require('node:fs').readFileSync(require('node:path').join(__dirname,'fixtures/synthetic-gradient.jpg'));
async function fakeCloudflare(){
 const state={mode:'ok',calls:[],salt:0},account='0123456789abcdef0123456789abcdef',token='placeholder-token';
 const server=http.createServer(async(q,r)=>{const data=await body(q),form=await new Response(data,{headers:{'content-type':q.headers['content-type']||''}}).formData().catch(()=>null);
  const call={path:decodeURIComponent(q.url),auth:q.headers.authorization,fields:{},images:[]};for(const [k,v] of form||[])if(typeof v==='string')call.fields[k]=v;else call.images.push([k,Buffer.from(await v.arrayBuffer())]);state.calls.push(call);await state.during?.();
  const json=(status,v)=>{r.statusCode=status;r.setHeader('content-type','application/json');r.end(typeof v==='string'?v:JSON.stringify(v))},m=state.mode;
  if(m==='hang')return;if(m==='drop')return r.destroy();if(Array.isArray(m))return json(m[0],{success:false,result:null,messages:[],errors:m[1]?[{code:m[1],message:'refused: '+call.fields.prompt}]:[]});
  if(m==='text')return json(200,'<html>');if(m==='empty')return json(200,{success:true,errors:[],messages:[],result:{}});if(m==='junk')return json(200,{success:true,errors:[],messages:[],result:{image:Buffer.alloc(300,7).toString('base64')}});
  const n=++state.salt,w=+call.fields.width,h=+call.fields.height,png=encode(w,h,(x,y)=>[x&255,y&255,n&255]);
  if(m==='raw'){r.setHeader('content-type','image/png');return r.end(png)}json(200,{success:true,errors:[],messages:[],result:{image:(m==='jpeg'?jpg:png).toString('base64')}})});
 return {state,server,account,token,url:await listen(server)};
}
module.exports={fakeCloudflare,jpg,fakeComfy,withChunk,listen,body};
