/* Where a capture may return to. This is the only list; the test extension carries a copy of this file.
   The address comes from the Amanda Rose page a person set the capture up on, or from what that person
   entered in the test extension. It is never read from a store page or from a captured product.
   The preview pattern alone does not prove who owns a host, so it never chooses one: it only decides
   whether exactly that address may be used. Everything else returns to the live site. */
(function(scope){'use strict';
const LIVE='https://amanda-rose-website.vercel.app';
const live=new Set(['amandarose.co','amanda-rose-website.vercel.app']);
const preview=/^amanda-rose-website-[a-z0-9]{9}-stacstoncarter-5554\.vercel\.app$/;
function origin(value){
 try{
  if(typeof value!=='string'||value.length>4096)return LIVE;
  const u=new URL(value.trim());
  return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&(live.has(u.hostname)||preview.test(u.hostname))?u.origin:LIVE;
 }catch{return LIVE}
}
const isPreview=value=>preview.test(new URL(origin(value)).hostname);
// The published shortcut script is used unchanged on the live site. On another allowed address the same
// script gets that one fixed address written into it.
function shortcutScript(text,page){
 const to=origin(page);if(to===LIVE)return text;
 const parts=text.split(LIVE+'/');if(parts.length!==4)throw Error('The shortcut script could not be prepared for this address.');
 return parts.join(to+'/');
}
const api={LIVE,origin,isPreview,shortcutScript};scope.RoseCaptureTarget=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
