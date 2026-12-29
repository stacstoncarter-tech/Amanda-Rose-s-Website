// Writes the search and sharing tags into the heads of all pages, plus robots.txt and sitemap.xml.
//   node scripts/link-previews.cjs          write
//   node scripts/link-previews.cjs --check  only compare, change nothing
// The shared picture: add assets/amanda-rose-share.jpg (JPEG, exactly 1200x630, at most 1 MB, nothing hidden in the
// file such as a place) and run this once. Without that file no page mentions a picture.
const fs=require('node:fs'),path=require('node:path'),{inspect}=require('../rose-image-metadata.js');
const SITE='https://amandarose.co/',PICTURE='assets/amanda-rose-share.jpg',START='<!-- link preview -->',END='<!-- /link preview -->';
const SHOP={title:'Shop & Save | Amanda Rose',text:'Shopping finds, brands, deals and discount codes shared by Amanda Rose. Some links are affiliate links.'};
// `at` is the canonical address. Pages that show different things by address (?id=, ?brand=, ...) have none: one fixed
// address would name the wrong page. A sharing service sees the general shop text there. `list` puts a page in sitemap.xml.
const PAGES={
 'index.html':{at:'',title:'Amanda Rose | Beauty, Fashion & Lifestyle',text:'Comedy, beauty, fashion, faith and mom life with Amanda Rose.'},
 'shop.html':{at:'shop.html',...SHOP},
 'product.html':SHOP,'brand.html':SHOP,'category.html':SHOP,'department.html':SHOP,'collection.html':SHOP,
 'deals.html':{list:'deals.html',text:'Deals and offers shared by Amanda Rose. The stores set prices, terms and availability.'},
 'brands.html':{at:'brands.html',text:'Browse shopping finds shared by Amanda Rose, by brand.'},
 'departments.html':{at:'departments.html',text:'Browse shopping finds shared by Amanda Rose, by department.'},
 'collections.html':{at:'collections.html',text:'Browse collections of shopping finds shared by Amanda Rose.'},
 'discount-codes.html':{at:'discount-codes.html',text:'Discount codes shared by Amanda Rose, with links to the stores.'},
 'content.html':{list:'content.html',text:'Videos and posts from Amanda Rose: comedy, beauty, fashion, faith and mom life.'},
 'explore.html':{at:'explore.html',text:'Find your way around the Amanda Rose website: shopping, videos, stories and community.'},
 'sitemap.html':{at:'sitemap.html',text:'All main sections of the Amanda Rose website.'},
 'community.html':{at:'community.html',text:'Mom life, real talk, encouragement and connection with Amanda Rose.'},
 'beauty.html':{at:'beauty.html',text:'Beauty tips, routines and videos from Amanda Rose.'},
 'fashion.html':{at:'fashion.html',text:'Outfit ideas and fashion videos from Amanda Rose.'},
 'faith.html':{at:'faith.html',text:'Encouragement for everyday life from Amanda Rose.'},
 'journal.html':{at:'journal.html',text:'The Rose Journal: mom life, faith and everyday stories from Amanda Rose.'},
 'mini-series.html':{at:'mini-series.html',text:'Comedy mini-series and character stories from Amanda Rose.'},
 'delores.html':{at:'delores.html',text:'Meet Delores, the Southern belle comedy character by Amanda Rose.'},
 'unbox.html':{at:'unbox.html',text:'Unbox, the unboxing series by Amanda Rose.'},
 'links.html':{at:'links.html',text:'Links to the Amanda Rose website, shop, videos and social pages.'}};
// Not for search engines. This does not protect anything: the database rules do. robots.txt does not block these pages,
// because a search engine that may not open a page never sees this tag.
const PRIVATE=['analytics','banner-studio','bulk-upload','catalog-admin','content-editor','executive','executive-creative','feature-artwork','image-library','mobile-capture','offer-editor','product-import','publishing-calendar'].map(n=>n+'.html');
const NOINDEX='<meta name="robots" content="noindex,nofollow,noarchive">';
const esc=s=>s.replace(/&(?!amp;)/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');

function checkPicture(file){
 const b=fs.readFileSync(file),bad=why=>{throw Error(PICTURE+': '+why)};
 let seen;try{seen=inspect(b)}catch(e){bad(e.message)}
 if(seen.type!=='image/jpeg')bad('must be a JPEG picture.');
 if(seen.found.length)bad('contains hidden information ('+seen.found.join(', ')+'). Save a clean copy.');
 let size=null;for(let i=2;i+9<b.length&&b[i]===255;){const m=b[i+1];if(m>=0xc0&&m<=0xcf&&![0xc4,0xc8,0xcc].includes(m)){size=[b.readUInt16BE(i+7),b.readUInt16BE(i+5)];break}i+=2+b.readUInt16BE(i+2)}
 if(size?.join('x')!=='1200x630')bad('must be exactly 1200x630, but is '+(size?.join('x')||'unknown')+'.');
 if(b.length>1e6)bad('must be at most 1 MB.');
}
function page(html,name,picture){
 if(PRIVATE.includes(name))return /<meta name="robots"[^>]*noindex/.test(html)?html:html.replace(/<meta name="viewport"[^>]*>/,'$&'+NOINDEX);
 const p=PAGES[name];if(!p)throw Error(name+' is neither public nor private in scripts/link-previews.cjs.');
 const old=html.match(/<title>([^<]*)<\/title>/)[1],shown=esc(name==='index.html'?p.title:old),title=esc(p.title||old),text=esc(p.text),meta=(k,v,a='property')=>'<meta '+a+'="'+k+'" content="'+v+'">';
 const tags=['<meta name="description" content="'+text+'">',...(p.at===undefined?[]:['<link rel="canonical" href="'+SITE+p.at+'">',meta('og:url',SITE+p.at)]),
  meta('og:type','website'),meta('og:site_name','Amanda Rose'),meta('og:title',title),meta('og:description',text),
  ...(picture?[meta('og:image',SITE+PICTURE),meta('og:image:type','image/jpeg'),meta('og:image:width',1200),meta('og:image:height',630),meta('og:image:alt','Amanda Rose')]:[]),
  meta('twitter:card',picture?'summary_large_image':'summary','name')];
 const cut=html.indexOf('</head>'),head=html.slice(0,cut).replace(/<!-- link preview -->[\s\S]*?<!-- \/link preview -->/,'').replace(/<meta name="description"[^>]*>/,'');
 return head.replace(/<title>[^<]*<\/title>/,()=>'<title>'+(name==='index.html'?shown:old)+'</title>'+START+tags.join('')+END)+html.slice(cut);
}
const robots='User-agent: *\nAllow: /\n\nSitemap: '+SITE+'sitemap.xml\n';
const sitemap=()=>'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+Object.values(PAGES).map(p=>p.at??p.list).filter(a=>a!==undefined).map(a=>' <url><loc>'+SITE+a+'</loc></url>\n').join('')+'</urlset>\n';
// Every file as it should be. The picture is checked first, so a bad one changes nothing.
function expected(root){
 const file=path.join(root,PICTURE),picture=fs.existsSync(file);if(picture)checkPicture(file);
 const out={'robots.txt':robots,'sitemap.xml':sitemap()};
 for(const name of fs.readdirSync(root).filter(f=>f.endsWith('.html')))out[name]=page(fs.readFileSync(path.join(root,name),'utf8'),name,picture);
 return out;
}
function run(root,write){
 const changed=Object.entries(expected(root)).filter(([f,s])=>!fs.existsSync(path.join(root,f))||fs.readFileSync(path.join(root,f),'utf8')!==s);
 if(write)for(const [f,s] of changed)fs.writeFileSync(path.join(root,f),s);
 return changed.map(([f])=>f);
}
module.exports={run,PAGES,PRIVATE,PICTURE,SITE};
if(require.main===module)try{
 const check=process.argv.includes('--check'),changed=run(path.join(__dirname,'..'),!check);
 console.log(changed.length?(check?'Not up to date: ':'Written: ')+changed.join(', '):'All link previews are up to date.');if(check&&changed.length)process.exitCode=1;
}catch(e){console.error(e.message);process.exitCode=1}
