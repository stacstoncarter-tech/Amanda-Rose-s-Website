// Browser suites must never reach production. Pages get a non-existent API host, because requests that
// outlive a closed tab (such as sign-out) bypass mocks and some environments override proxy flags.
// Any request a test did not mock is recorded and fails the run when the browser closes.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const apiHost='https://project.supabase.invalid',isApi=url=>/\.supabase\.(co|invalid)$/.test(url.hostname);
const config=fs.readFileSync(path.join(__dirname,'..','rose-supabase.js'),'utf8').replace(/https:\/\/[a-z0-9]+\.supabase\.co/,apiHost);
if(!config.includes(apiHost))throw Error('Could not replace the production API host');
const offlineArgs=['--no-sandbox','--no-proxy-server','--host-resolver-rules=MAP *.supabase.co ~NOTFOUND'];
async function launch(options={}){
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,...options,args:[...offlineArgs,...(options.args||[])]});
 const unmocked=[],newContext=browser.newContext.bind(browser),close=browser.close.bind(browser);
 browser.newContext=async(...args)=>{const context=await newContext(...args);await context.route('**/rose-supabase.js',route=>route.fulfill({contentType:'text/javascript',body:config}));await context.route(isApi,route=>{unmocked.push(route.request().method()+' '+new URL(route.request().url()).pathname);return route.abort()});return context};
 browser.newPage=async(...args)=>(await browser.newContext(...args)).newPage();
 browser.close=async()=>{await close();if(unmocked.length)throw Error('Unmocked Supabase requests: '+[...new Set(unmocked)].join(', '))};
 return browser;
}
// Storage's file list for references/, from [[path, bytes]], and the REST filters the pages use on asset rows.
const fileList=files=>[...files].filter(([path])=>path.startsWith('references/')).map(([path,bytes])=>({name:path.slice(11),id:'object-'+path,metadata:{size:bytes.length,mimetype:'image/png'}}));
// The released database, without database/executive_artwork_people.sql, has no column that says who is shown.
const noPeople=url=>url.pathname.endsWith('/rose_exec_assets')&&url.searchParams.get('select')==='people'?{code:'42703',message:'column rose_exec_assets.people does not exist'}:null;
const assetRows=(rows,url)=>rows.filter(row=>['id','kind','object_path'].every(k=>{const v=url.searchParams.get(k);return !v?.startsWith('eq.')||row[k]===v.slice(3)}));
// A clean PNG with the same picture and other bytes: a pixel-density chunk derived from the text, and one empty
// picture-data chunk per character, so texts of equal length give files of equal size.
const emptyData=Buffer.from('0000000049444154'+'35af061e','hex');
const crc=b=>{let c=~0;for(const x of b){c^=x;for(let i=0;i<8;i++)c=c>>>1^(c&1?0xEDB88320:0)}return ~c>>>0};
const variant=(png,text)=>{const body=Buffer.concat([Buffer.from('pHYs'),crypto.createHash('sha256').update(text).digest().subarray(0,8).map(x=>x&127),Buffer.from([0])]),size=Buffer.alloc(4),sum=Buffer.alloc(4);size.writeUInt32BE(9);sum.writeUInt32BE(crc(body));return Buffer.concat([png.subarray(0,33),size,body,sum,png.subarray(33,-12),...Array(text.length).fill(emptyData),png.subarray(-12)])};
module.exports={variant,launch,offlineArgs,isApi,fileList,assetRows,noPeople};
