// Browser suites must never reach production. Pages get a non-existent API host, because requests that
// outlive a closed tab (such as sign-out) bypass mocks and some environments override proxy flags.
// Any request a test did not mock is recorded and fails the run when the browser closes.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {chunk}=require('./image-fixtures.cjs');
const apiHost='https://project.supabase.invalid',isApi=url=>/\.supabase\.(co|invalid)$/.test(url.hostname);
const config=fs.readFileSync(path.join(__dirname,'..','rose-supabase.js'),'utf8').replace(/https:\/\/[a-z0-9]+\.supabase\.co/,apiHost);
if(!config.includes(apiHost))throw Error('Could not replace the production API host');
const offlineArgs=['--no-sandbox','--no-proxy-server','--host-resolver-rules=MAP *.supabase.co ~NOTFOUND'];
async function launch(options={}){
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,...options,args:[...offlineArgs,...(options.args||[])]});
 const unmocked=[],newContext=browser.newContext.bind(browser),close=browser.close.bind(browser);
 browser.newContext=async(...args)=>{const context=await newContext(...args);await context.route('**/rose-supabase.js',route=>route.fulfill({contentType:'text/javascript',body:config}));await context.route(url=>/(^|\.)shopmy\.us$/.test(url.hostname),route=>route.fulfill({contentType:'text/html',body:'<title>ShopMy stand-in</title>'}));await context.route(isApi,route=>{unmocked.push(route.request().method()+' '+new URL(route.request().url()).pathname);return route.abort()});return context};
 browser.newPage=async(...args)=>(await browser.newContext(...args)).newPage();
 browser.close=async()=>{await close();if(unmocked.length)throw Error('Unmocked Supabase requests: '+[...new Set(unmocked)].join(', '))};
 const open=browser.newContext;browser.newContext=async(...args)=>{const context=await open(...args);await require('./executive-no-library.cjs').answers(context);return context};
 return browser;
}
// Storage's file list for references/, from [[path, bytes]], and the REST filters the pages use on asset rows.
const fileList=files=>[...files].filter(([path])=>path.startsWith('references/')).map(([path,bytes])=>({name:path.slice(11),id:'object-'+path,metadata:{size:bytes.length,mimetype:'image/png'}}));
// The released database, without database/executive_artwork_people.sql, has no column that says who is shown.
const noPeople=url=>url.pathname.endsWith('/rose_exec_assets')&&url.searchParams.get('select')==='people'?{code:'42703',message:'column rose_exec_assets.people does not exist'}:null;
const assetRows=(rows,url)=>rows.filter(row=>['id','kind','object_path'].every(k=>{const v=url.searchParams.get(k);return !v?.startsWith('eq.')||row[k]===v.slice(3)}));
// A clean PNG of the same width and height as png, showing 16 fields in colours derived from the text. Other texts give
// clearly different pictures; texts of equal length give files of equal size.
const variant=(png,text)=>{
 const w=png.readUInt32BE(16),h=png.readUInt32BE(20),raw=Buffer.alloc((w+1)*h),hash=[0,1].flatMap(n=>[...crypto.createHash('sha256').update(n+text).digest()]).slice(0,48);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)raw[y*(w+1)+1+x]=Math.min(3,x*4/w|0)+4*Math.min(3,y*4/h|0);
 const size=png.subarray(16,24);return Buffer.concat([png.subarray(0,8),chunk('IHDR',size,[8,3,0,0,0]),chunk('PLTE',hash),chunk('IDAT',zlib.deflateSync(raw)),...Array(text.length).fill(chunk('IDAT')),chunk('IEND')])};
// Closing the tab while it still leaves about:blank could wait forever in CI, so the address comes first and the close has a limit.
// The ShopMy step as a person does it: enter the link, open it from the card, then answer.
const openShopmy=async page=>{const [tab]=await Promise.all([page.waitForEvent('popup'),page.click('#shopmy-open')]);await tab.waitForURL(url=>url.href!=='about:blank');const url=tab.url();let timer;await Promise.race([tab.close(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('The ShopMy tab did not close within 15 s')),15000)})]).finally(()=>clearTimeout(timer));return url};
const enterShopmy=async(page,url)=>{await page.fill('#affiliate-url',url);await page.click('#affiliate-form button');await page.locator('#affiliate-form ~ #shopmy-card #shopmy-open').waitFor()};
const saveShopmy=async(page,url)=>{await enterShopmy(page,url);await openShopmy(page);await page.click('#shopmy-yes')};
module.exports={openShopmy,enterShopmy,saveShopmy,variant,launch,offlineArgs,isApi,fileList,assetRows,noPeople};
