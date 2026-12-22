const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('reference selection has no way to send or store anything',()=>{
 const js=read('rose-reference-selection.js'),html=read('reference-selection.html');
 assert.doesNotMatch(js,/fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|caches\.|cookie|serviceWorker|postMessage|BroadcastChannel|RoseAdminSession|supabase/i);
 assert.match(html,/connect-src 'none'; form-action 'none'/);
 assert.deepEqual([...html.matchAll(/<script[^>]*>/g)].map(m=>m[0]),['<script src="rose-reference-selection.js">']);
 assert.deepEqual([...html.matchAll(/<input[^>]*type="([^"]+)"/g)].map(m=>m[1]),['file']);
 assert.doesNotMatch(html,/<form|<textarea/);
});

test('the Supabase original intake is not part of the site',()=>{
 for(const f of ['bulk-upload.html','rose-bulk-upload.js','rose-image-intake.js','rose-image-storage.js','database/private_image_intake.sql','database/private_image_intake_rollback.sql'])
  assert.equal(fs.existsSync(path.join(root,f)),false,f);
});
