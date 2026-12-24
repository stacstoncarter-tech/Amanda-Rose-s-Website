/* Makes a small JPEG from a private image in this browser. The copy has no camera or location details, because
   only the visible picture is redrawn. HEIC works only where the browser can show it: Safari on iPhone, iPad and
   recent Macs. Elsewhere this fails and says so; nothing is sent anywhere to convert it. */
(function(){'use strict';
const cannot=()=>Object.assign(Error('This browser cannot open this photo. HEIC photos need Safari on an iPhone, iPad or recent Mac; otherwise export the photo as JPEG'),{undecodable:true});
async function open(blob){
 const url=URL.createObjectURL(blob),img=new Image();
 // An image element applies the photo's rotation, and shows HEIC in Safari versions where createImageBitmap does not.
 try{img.src=url;await img.decode();if(!img.naturalWidth)throw 0;return {img,done:()=>URL.revokeObjectURL(url)}}
 catch{URL.revokeObjectURL(url);throw cannot()}
}
// edge: longest side in pixels. A smaller image keeps its size. Quality drops until the file fits in limit bytes.
async function jpeg(blob,{edge,quality=.82,limit=Infinity}){
 const {img,done}=await open(blob),canvas=document.createElement('canvas');
 try{
  const scale=Math.min(1,edge/Math.max(img.naturalWidth,img.naturalHeight));
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const g=canvas.getContext('2d');if(!g)throw cannot();
  g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(img,0,0,canvas.width,canvas.height);
  for(let q=quality;q>.2;q-=.15){const out=await new Promise(r=>canvas.toBlob(r,'image/jpeg',q));if(!out||out.type!=='image/jpeg')throw cannot();if(out.size<=limit)return out}
  throw Error('A small enough copy could not be made');
 }finally{done();canvas.width=canvas.height=0}
}
window.RoseImagePreview=Object.freeze({jpeg});
})();
