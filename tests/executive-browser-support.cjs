// Browser suites must never reach production. Pages get a non-existent API host, because requests that
// outlive a closed tab (such as sign-out) bypass mocks and some environments override proxy flags.
// Any request a test did not mock is recorded and fails the run when the browser closes.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path');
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
module.exports={launch,offlineArgs,isApi};
