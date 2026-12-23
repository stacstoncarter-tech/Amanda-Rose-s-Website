import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {extname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.BANNER_PLAYWRIGHT || 'playwright');
const root = fileURLToPath(new URL('..',import.meta.url)).replace(/\/$/, '');
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.svg':'image/svg+xml'};
const server = createServer(async (req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}
  try{res.setHeader('content-type',mime[extname(file)]||'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404).end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const base = {
  id:'d15e9db4-caec-4eaf-8f95-ee50fe49812c', active:true, position:0, eyebrow:'The Rose Edit',
  title:'Amanda Rose', subtitle:'Beauty, fashion, faith and comedy', button_label:'Shop & Save', button_url:'/shop.html',
  image_url:'/assets/amanda-rose-logo-crisp.svg'
};
const design = {
  banner_name:'Disposable banner', background:'dark', overlay_opacity:35, overlay_color:'#515263',
  eyebrow_position:'0-1', title_position:'1-1', subtitle_position:'2-1', button_position:'2-2',
  title_color:'#ffdcec', button_color:'#111111', button_bg_color:'#fff5fa',
  title_size:81, button_size:22, button_padding_x:28, button_padding_y:9,
  title_x:-37, title_y:14, title_shadow_color:'#38143e', title_shadow_opacity:66, title_shadow_x:-6
};
const sectors=Array.from({length:9},(_,i)=>Math.floor(i/3)+'-'+i%3);
const cases=[
  ['default',base,design],
  ['empty',{...base,title:'',eyebrow:'',subtitle:'',button_label:'',button_url:''},design],
  ['long',{...base,title:'With Amanda Rose, a long headline wraps gracefully for shoppers exploring the latest fashion, beauty and stories',
    subtitle:'A longer subtitle should stay within the artwork even when the preview is scaling down on a phone. '.repeat(2)},design],
  ['long at edge',{...base,title:'An oversized heading that still wraps inside the artwork at the far edge of the screen'}, {...design,title_size:130,title_position:'0-0'}],
  ['zero-overlay',base,{...design,overlay_opacity:0}],
  ['full-overlay',base,{...design,overlay_opacity:100}],
  ['legacy',{...base,image_url:''},'shop'],
  ...sectors.map((sector,i)=>['sector '+sector,base,{...design,title_position:sector,
    eyebrow_position:sectors[(i+3)%9],subtitle_position:sectors[(i+5)%9],button_position:sectors[(i+7)%9]}])
];

function renderedDesign(value){
  return typeof value==='string'?value:'design:'+JSON.stringify(value);
}

async function testViewport(width){
  const context=await browser.newContext({viewport:{width,height:1000},deviceScaleFactor:1,reducedMotion:'reduce'});
  let rows=[],authRequests=0,readBacks=0,puts=0,uploads=0,failFetch=false,corruptReadBack=false;
  const prefix=new URL(origin).origin;
  await context.route(url=>url.origin!==prefix,async route=>{
    const req=route.request(), url=new URL(req.url());
    if(!url.hostname.endsWith('.supabase.co'))return route.abort();
    const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,cache-control,content-type,prefer,x-upsert',
      'access-control-allow-methods':'GET,OPTIONS,POST,PATCH,DELETE','content-type':'application/json'};
    const reply=(json,status=200)=>route.fulfill({status,headers,json});
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.pathname==='/auth/v1/token'){authRequests++;return reply({access_token:'fixture',refresh_token:'fixture',expires_in:3600});}
    if(url.pathname==='/auth/v1/user')return reply({id:'test-admin'});
    if(url.pathname.endsWith('/shop_admins'))return reply([{user_id:'test-admin'}]);
    if(url.pathname.includes('/storage/v1/object/')){
      if(req.method()==='POST'){uploads++;return reply({Key:'fixture'});}
      return route.fulfill({status:200,contentType:'image/svg+xml',body:await readFile(resolve(root,'assets/amanda-rose-logo-crisp.svg'))});
    }
    if(!url.pathname.endsWith('/rose_home_banners'))return reply([]);
    const id=url.searchParams.get('id')?.slice(3);
    if(req.method()==='PATCH'||req.method()==='POST'){
      puts++;
      if(id){const row=rows.find(item=>item.id===id);if(!row)return reply([]);Object.assign(row,req.postDataJSON());return reply([row]);}
      const row={...req.postDataJSON(),id:base.id};
      rows.push(row);
      return reply([row]);
    }
    if(id){
      readBacks++;
      const matches=rows.filter(row=>row.id===id);
      return reply(corruptReadBack?matches.map(row=>({...row,title:'Concurrent change'})):matches);
    }
    if(url.searchParams.get('active')==='eq.true')return failFetch?reply({},503):reply(rows.filter(row=>row.active));
    return reply(rows);
  });

  const home=await context.newPage(), studio=await context.newPage();
  const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth);
  home.setDefaultTimeout(10000);
  studio.setDefaultTimeout(10000);
  const active=home.locator('.rose-slide.is-active .rose-render-canvas');
  const preview=studio.locator('#preview');
  const measure=locator=>locator.evaluate(canvas=>Array.from(canvas.children,child=>{
    const css=getComputedStyle(child);
    return {
      text:child.textContent,x:child.offsetLeft,y:child.offsetTop,w:child.offsetWidth,h:child.offsetHeight,
      font:css.fontFamily,size:css.fontSize,weight:css.fontWeight,color:css.color,shadow:css.textShadow,
      href:child.querySelector('a')?.getAttribute('href'),padding:child.querySelector('a')&&getComputedStyle(child.querySelector('a')).padding
    };
  }));

  try{
    rows=[{...base,background_css:renderedDesign(design)}];
    await studio.goto(origin+'/banner-studio.html');
    await studio.locator('#auth').waitFor({state:'visible'});
    assert.equal(await studio.locator('#workspace').isVisible(),false);
    await studio.locator('#email').fill('fixture@example.test');
    await studio.locator('#password').fill('test-only-password');
    await studio.locator('#login button').click();
    await studio.getByRole('button',{name:'Edit',exact:true}).waitFor();
    assert.equal(authRequests,1);

    for(const [name,record,settings] of cases){
      rows=[{...record,background_css:renderedDesign(settings)}];
      await home.goto(origin+'/index.html');
      await active.waitFor();
      await studio.reload();
      await studio.getByRole('button',{name:'Edit',exact:true}).click();
      await Promise.all([home,studio].map(page=>page.evaluate(()=>document.fonts.ready).then(()=>{})));
      const [a,b]=await Promise.all([measure(active),measure(preview)]);
      assert.deepEqual(a,b,name+' logical layout at '+width);
      assert.ok(a.every(node=>node.x>=0 && node.y>=0 && node.x+node.w<=1600 && node.y+node.h<=582),name+' clips outside the canvas');
      if(name==='empty')assert.equal(a.length,0);
      if(name==='default'){
        assert.equal(a.find(node=>node.href)?.padding,'9px 28px');
        const headline=a.find(node=>node.text===base.title);
        assert.match(headline.font,/Bodoni Moda/);
        assert.equal(headline.color,'rgb(255, 220, 236)');
        assert.match(headline.shadow,/rgba\(56, 20, 62, 0.66\)/);
        assert.equal(await home.evaluate(()=>document.fonts.check('600 76px "Bodoni Moda"')),true);
        assert.ok(await noOverflow(home));
        assert.ok(await noOverflow(studio));
        const geometry=await home.locator('.rose-banner').evaluate(root=>{
          const track=root.querySelector('.rose-banner-track').getBoundingClientRect();
          const controls=root.querySelector('.rose-banner-controls').getBoundingClientRect();
          const arrow=root.querySelector('.rose-banner-arrow').getBoundingClientRect();
          const dot=root.querySelector('.rose-banner-dots button').getBoundingClientRect();
          return [track.height,track.width,controls.top,track.bottom,arrow.width,arrow.height,dot.width,dot.height];
        });
        assert.ok(Math.abs(geometry[0]/geometry[1]-582/1600)<.003);
        assert.ok(geometry[2]>=geometry[3]);
        assert.deepEqual(geometry.slice(4),[36,36,10,10]);
      }
      // Normalize both live canvases to the same display width for pixel comparison.
      const common=Math.min(640,width-30);
      const css=selector=>selector+'{position:fixed;top:0;left:0;z-index:2147483647;width:'+common+'px;height:'+common*582/1600+'px;aspect-ratio:auto;border-radius:0;overflow:hidden}';
      await home.addStyleTag({content:css('.rose-banner .rose-banner-track')});
      await studio.addStyleTag({content:'.preview-column{position:static}'+css('.preview-viewport')});
      for(const canvas of [active,preview])await canvas.evaluate((node,expected)=>new Promise((done,reject)=>{
        let frames=0;
        function check(){if(Math.abs(node.getBoundingClientRect().width-expected)<1)return done();if(++frames>90)return reject(Error('Resize was not reflected'));requestAnimationFrame(check);}
        check();
      }),common);
      const clip={x:0,y:0,width:common,height:Math.floor(common*582/1600)};
      const [pixels1,pixels2]=await Promise.all([home.screenshot({clip}),studio.screenshot({clip})]);
      if(!pixels1.equals(pixels2)&&process.env.BANNER_DEBUG){
        await writeFile(process.env.BANNER_DEBUG+'/home.png',pixels1);
        await writeFile(process.env.BANNER_DEBUG+'/studio.png',pixels2);
        for(const canvas of [active,preview])console.log(await canvas.evaluate(el=>({
         rect:JSON.stringify(el.getBoundingClientRect()), bg:getComputedStyle(el).backgroundImage,
         title:getComputedStyle(el.querySelector('.rose-render-title')||el).color,
         href:getComputedStyle(el.querySelector('a')||el).color
        })));
      }
      assert.ok(pixels1.equals(pixels2),name+' canvas pixels differ at '+width);
    }

    rows=[{...base,background_css:renderedDesign(design)}];
    await home.goto(origin+'/index.html');
    await studio.reload();
    await studio.getByRole('button',{name:'Edit',exact:true}).click();
    await studio.locator('input[name="title"]').fill('Saved through Banner Studio');
    await studio.getByRole('button',{name:'Save banner',exact:true}).click();
    try{await studio.getByText('✓ Saved successfully',{exact:true}).waitFor();}
    catch(error){console.error(await studio.locator('#status').innerText());throw error;}
    assert.equal(puts,1);
    assert.equal(readBacks,1);
    await home.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await active.getByText('Saved through Banner Studio',{exact:true}).waitFor();
    await studio.reload();
    await studio.getByRole('button',{name:'Edit',exact:true}).click();
    assert.equal(await studio.locator('input[name="title"]').inputValue(),'Saved through Banner Studio');
    corruptReadBack=true;
    await studio.locator('input[name="title"]').fill('Read-back error check');
    await studio.getByRole('button',{name:'Save banner',exact:true}).click();
    await studio.getByText('Save could not be verified',{exact:true}).waitFor();
    corruptReadBack=false;
    await studio.locator('#banner-file').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('test fixture upload')});
    await studio.locator('#upload-image').click();
    await studio.getByText(/Image uploaded. Save banner/).waitFor();
    assert.equal(uploads,1);
    assert.equal(authRequests,1,'Reloads should retain the session');
    failFetch=true;
    await home.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await home.getByText('Latest banners are temporarily unavailable.',{exact:true}).waitFor();
    failFetch=false;
    rows[0].active=false;
    await home.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await home.locator('.rose-banner').waitFor({state:'hidden'});
    console.log('PASS',width+'px',cases.length+' screenshot pairs, persistence, refresh, uploads and response recovery');
  }finally{await context.close();}
}

try {
  browser=await chromium.launch({headless:true,args:['--host-resolver-rules=MAP *.supabase.co ~NOTFOUND'],executablePath:process.env.BANNER_CHROMIUM||undefined});
  for(const width of [1440,390])await testViewport(width);
}finally{
  await browser?.close();
  await new Promise(done=>server.close(done));
}
