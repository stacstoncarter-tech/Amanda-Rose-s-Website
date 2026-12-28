(function(scope){'use strict';
function normalize(data){if(!data||data.version!==1)throw Error('Unsupported product capture.');const text=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';const safe=v=>{try{if(typeof v!=='string'||v.length>4096)return '';const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}};const result={name:text(data.name,100),description:text(data.description,350),brand:text(data.brand,100),image:safe(data.image),brand_logo:safe(data.brand_logo),url:safe(data.url)&&(/^https:\/\/[^\s<>"\\]+$/.test(data.url)?data.url:safe(data.url)),price:'',currency:'',captured_at:'',warnings:Array.isArray(data.warnings)?data.warnings.filter(v=>typeof v==='string').slice(0,10).map(v=>text(v,180)).filter(Boolean):[]};if(!result.url)throw Error('The captured product needs a valid HTTPS retailer URL.');if(['string','number'].includes(typeof data.price)&&typeof data.currency==='string'&&/^\d{1,8}(\.\d{1,2})?$/.test(String(data.price))&&/^[A-Z]{3}$/.test(data.currency)){result.price=String(data.price);result.currency=data.currency;}const date=new Date(data.captured_at);if(Number.isFinite(date.getTime())&&date.getTime()<=Date.now()+60000)result.captured_at=date.toISOString();return result;}
function identity(value){try{const u=new URL(value);return u.hostname.toLowerCase().replace(/^www\./,'')+u.pathname.replace(/\/$/,'')}catch{return ''}}
function duplicate(rows,url){const id=identity(url);return id?rows.find(o=>identity(o.url)===id):undefined;}
// Shows the price a store page lists next to the price field. Only a person's press on the button fills it in.
function priceOffer(form,root,used){
 const text=document.createElement('p'),button=document.createElement('button'),open=document.createElement('a'),price=form.elements.price,currency=form.elements.currency;
 text.id=root.id+'-text';text.setAttribute('role','status');text.style.margin='0';button.type='button';button.setAttribute('aria-describedby',text.id);
 // After the press the focus rests on the text, where Enter does nothing, and not in a field, where it would save.
 text.tabIndex=-1;open.textContent='Open store page';open.target='_blank';open.rel='noopener noreferrer';open.referrerPolicy='no-referrer';open.style.cssText='display:inline-block;padding:12px 8px 12px 0';root.append(text,open,button);
 let listed=null,note='',link='';
 function render(){
  const label=listed?listed.currency+' '+listed.price:'',mine=(currency.value.trim()+' '+price.value.trim()).trim();
  const same=!!listed&&!!price.value.trim()&&Number(price.value)===Number(listed.price)&&currency.value.trim()===listed.currency;
  text.textContent=listed?'The store page lists '+label+(listed.condition?' (listed as '+listed.condition+')':'')+'. '+(same?'This price is now in the form.':(mine?'Your price is '+mine+'. ':'')+'Check it on the store page, then:'):note;
  button.hidden=!listed||same;button.textContent=listed?'Use '+label:'';
  open.hidden=!listed||!/^https:\/\//i.test(link);if(open.hidden)open.removeAttribute('href');else open.href=link;
 }
 function show(data,url){listed=data?.listed_price||null;note=data?'No price is suggested: '+(data.price_note||'the page does not state one')+'. Check it on the store page.':'';link=url||'';render()}
 button.onclick=()=>{price.value=listed.price;currency.value=listed.currency;render();text.focus();used()};
 form.addEventListener('change',render);
 form.elements.url.addEventListener('input',()=>{if(form.elements.url.value.trim()!==link)show()});
 show();return show;
}
// A captured price is a suggestion too, whichever version of the shortcut or extension sent it.
const capturedPrice=d=>({listed_price:d.price?{price:d.price,currency:d.currency}:null,price_note:'the capture found no single clear price'});
const api={normalize,identity,duplicate,priceOffer,capturedPrice};scope.RoseProductImport=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
