(function(){
'use strict';
// Photo-sharing links (iCloud, Google Photos, Dropbox) open the photos for whoever holds them, so no form
// here saves or sends one. This looks for an address with something after the host: naming a service or
// giving an @icloud.com email address grants nothing and is allowed. It runs in the browser only; the
// database does not enforce it. No lookbehind: older Safari would reject the whole file.
const hosts='(?:(?:[a-z0-9-]+\\.)*(?:icloud(?:-content)?\\.com(?:\\.cn)?|dropbox(?:usercontent)?\\.com)|share\\.icloud|db\\.tt|photos\\.app\\.goo\\.gl|photos\\.google\\.com|goo\\.gl(?=/+photos/)|lh\\d+\\.googleusercontent\\.com(?=/+pw/))';
const link=RegExp('(?:^|[^a-z0-9.-])'+hosts+'\\.?(?::\\d+)?[/?#]+[\\w%~!$&*+=@-]','i');
// With the spaces taken out, neighbouring words touch, so only the known shapes of a share address count.
const spaced=/(?:(?:icloud\.com(?:\.cn)?|share\.icloud)\.?\/+(?:[a-z]{2}\/+)?(?:sharedalbum|photos|iclouddrive|attachment)[\/#]+[\w-]|icloud-content\.com(?:\.cn)?\/+[\w-]|photos\.app\.goo\.gl\/+\w|photos\.google\.com\/+share\/+\w|goo\.gl\/+photos\/+\w|dropbox\.com\/+(?:s|sh|scl|sc|t|l|transfer|request)\/+\w|dropboxusercontent\.com\/+\w|db\.tt\/+\w|sharedalbum\/*#+\w)/i;
const email=/(^|[^\w.+\/-])[\w.+-]+@(?:me\.)?icloud\.com(?!\/+(?:sharedalbum|photos|iclouddrive|attachment)[\/#])/gi;
const entities={sol:'/',colon:':',period:'.',num:'#',quest:'?',amp:'&'};
const char=(whole,code)=>code>0&&code<0x110000?String.fromCodePoint(code):whole;
const unescape=text=>text
 .replace(/(?:%[0-9a-f]{2})+/gi,run=>{try{return decodeURIComponent(run)}catch{return run.replace(/%([0-7][0-9a-f])/gi,(m,h)=>char(m,parseInt(h,16)))}})
 .replace(/\\(?:u\{?0*|x)([0-9a-f]{2})\}?/gi,(m,h)=>char(m,parseInt(h,16)))
 .replace(/&#x([0-9a-f]+);?/gi,(m,h)=>char(m,parseInt(h,16))).replace(/&#(\d+);?/g,(m,d)=>char(m,Number(d)))
 .replace(/&(sol|colon|period|num|quest|amp);/gi,(m,n)=>entities[n.toLowerCase()]);
const plain=text=>text.normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g,'').replace(/[\u2024\u3002]/g,'.').replace(/[\u2044\u2215]/g,'/').replace(/\\/g,'/')
 // One space per run: the next pattern would otherwise take seconds on a long run of spaces.
 .replace(/\s+/g,' ').replace(/\s*[[({]\s*(?:\.|dot)\s*[\])}]\s*/gi,'.');
function has(value){
 let text=String(value??'');
 // Links pasted from redirects can be encoded several times over.
 for(let round=0;round<6;round++){
  const shown=plain(text).replace(email,'$1 ').replace(/ {2,}/g,' ');
  if(link.test(shown)||spaced.test(shown.replace(/\s+dot\s+/gi,'.').replace(/\s+/g,'')))return true;
  const next=unescape(text);if(next===text)return false;text=next;
 }
 return true;
}
const refuse=(...values)=>{if(values.some(has))throw Error('Remove the private photo link. Describe the photo instead; iCloud, Google Photos and Dropbox links are never saved here.')};
// For text that was saved before this check, or arrived another way: the whole text is replaced.
const hidden='[Hidden: this text contains a private photo link]';
const hide=value=>typeof value==='string'?(has(value)?hidden:value):Array.isArray(value)?value.map(hide):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[hide(k),hide(v)])):value;
window.RoseAlbumLinks=Object.freeze({has,refuse,hide});
})();
