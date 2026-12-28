// The live database has no Private Image Library. This is exactly what it answers when the page asks for it.
module.exports=url=>url.pathname.endsWith('/rpc/rose_private_image_lookup')?{code:'PGRST202',details:'Searched for the function public.rose_private_image_lookup with parameter p_hashes or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.',hint:null,message:'Could not find the function public.rose_private_image_lookup(p_hashes) in the schema cache'}:null;
// In every browser of these suites a person answers the question about a child with "No child", as soon as it can be
// answered. Tests about the question itself set window.childAnswer to another button, or to '' to answer it themselves.
module.exports.answers=context=>context.addInitScript(()=>{window.childAsked=0;let open=null;setInterval(()=>{const box=document.querySelector('dialog.child');if(!box){open=null;return}if(box!==open){open=box;window.childAsked++}
 const text=window.childAnswer??'No child',b=text&&[...box.querySelectorAll('button')].find(b=>b.textContent===text);if(b&&!b.disabled)b.click()},15)});
