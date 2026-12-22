/* Manual reference selection. Files stay in this page's memory: nothing here sends or stores
   a photo, a file name or a link, and reference-selection.html blocks network connections. */
(function(){'use strict';
const $=id=>document.getElementById(id),limit=100;
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n};
const size=n=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const isImage=f=>f.type.startsWith('image/')||/\.(heic|heif)$/i.test(f.name);
let items=[];
function render(){
 const picked=items.filter(i=>i.box.checked);
 $('summary').textContent=items.length?picked.length+' of '+items.length+' selected.':'No photos chosen.';
 $('clear').disabled=!items.length;$('chosen').hidden=!picked.length;
 $('selected').replaceChildren(...picked.map(i=>el('li',i.name)));
}
function add(file){
 const i={name:file.name,url:URL.createObjectURL(file),row:el('li','','reference'),box:el('input')};
 const img=el('img'),text=el('div'),label=el('label','','exec-check');
 img.alt='';img.onerror=()=>img.replaceWith(el('span','No preview in this browser','muted no-preview'));img.src=i.url;
 i.box.type='checkbox';i.box.autocomplete='off';i.box.onchange=render;
 label.append(i.box,el('span',i.name));text.append(label,el('p',size(file.size),'muted'));
 i.row.append(img,text);$('list').append(i.row);items.push(i);
}
function clear(){
 for(const i of items)URL.revokeObjectURL(i.url);
 items=[];$('list').replaceChildren();$('photos').value='';$('status').textContent='';render();
}
$('photos').onchange=e=>{
 const files=[...e.target.files],images=files.filter(isImage),fit=images.slice(0,limit-items.length);
 e.target.value='';fit.forEach(add);
 $('status').textContent=[files.length>images.length&&'Files that are not photos were left out.',
  images.length>fit.length&&'The list holds '+limit+' photos. Clear it to choose more.'].filter(Boolean).join(' ');
 render();
};
$('clear').onclick=()=>{clear();$('photos').focus()};
// Also empties a page the browser keeps for the Back button.
addEventListener('pagehide',clear);
render();
})();
