'use strict';
// The real sender with the real database functions and the stand-in for Meta. Called by social.sh with the name of
// its disposable database. Every database call is made as service_role through the API's login role.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { standin, jpeg, md5, IG, PAGE } = require('../social-standin.cjs');
const db = process.argv[2]; if (!/^soc_test_\d+$/.test(db || '')) throw Error('Refusing: not a disposable test database');
const root = path.join(__dirname, '../..'), fixture = ['gate', 'release', 'social'].map(f => fs.readFileSync(path.join(__dirname, `${f}-fixture.sql`), 'utf8')).join('\n');
const psql = sql => execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db], { input: sql, encoding: 'utf8' }).trim();
const sql = (text, role) => psql(`\\o /dev/null\n${fixture}\nselect pg_temp.become('one');\n${role ? `set session authorization authenticator; set role ${role};` : ''}\n\\o\n${text}`);
const quote = v => v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`;
const rpc = (name, body) => { const out = psql(`set session authorization authenticator; set role service_role; select to_jsonb(public.rose_social_${name}(${Object.entries(body).map(([k, v]) => `${k}=>${quote(v)}`).join(',')}));`); return out ? JSON.parse(out) : null; };
const image = jpeg(1080, 1080);
function live(name) {
  const c = sql(`select pg_temp.jpeg('${name}');`);
  psql(`update storage.objects set metadata=metadata||'{"eTag":"\\"${md5(image)}\\"","size":${image.length}}' where bucket_id='rose-executive-assets' and name like 'campaigns/${c}/%';`);
  sql(`select pg_temp.review('${c}');`); sql(`select pg_temp.publish('${c}');`, 'authenticated');
  return c;
}
const due = (c, platform, shift = '61 minutes') => { const p = sql(`select pg_temp.approve('${c}','${platform}');`, 'authenticated'); sql(`select pg_temp.shift('${p}','${shift}');`); return p; };
const state = p => psql(`select state||':'||coalesce(reason,'')||':'||coalesce(readback,'') from public.rose_social_posts where id='${p}'`);
(async () => {
  const { runSender } = await import(path.join(root, 'supabase/functions/social-sender/sender.js')), s = await standin(rpc), run = () => runSender({ env: s.env, fetch, ...s.options });
  s.serve = c => s.images.set(psql(`select public_path from public.rose_exec_releases where campaign_id='${c}' and state='live'`), image);
  try {
    sql(`select public.rose_social_configure('instagram','${IG}','qa'),public.rose_social_configure('facebook','${PAGE}','QA Page');`, 'authenticated');
    const a = live('sender one'); s.serve(a); const ig = due(a, 'instagram'), fb = due(a, 'facebook');
    assert.deepEqual(await run(), []); assert.equal(s.calls.length, 0);
    console.log('PASS: with the switches off the sender makes no request to Meta');
    sql(`select public.rose_social_switch('all',true),public.rose_social_switch('instagram',true),public.rose_social_switch('facebook',true);`, 'authenticated');
    await run(); assert.deepEqual([state(ig), state(fb)], ['sent::matched', 'sent::matched']); assert.equal(s.posts.size, 2);
    await run(); await run(); assert.equal(s.published(), 2);
    console.log('PASS: approved posts go out once on each platform and read back as approved');
    const b = live('sender lost'); s.serve(b); const lost = due(b, 'instagram'); s.faults.push({ match: /media_publish/, act: 'lose', times: 9 });
    await run(); assert.equal(state(lost), 'needs_review:no_answer:'); sql(`select pg_temp.shift('${lost}','1 day');`); s.faults = [];
    await run(); await run(); assert.equal(s.published(), 3); assert.equal(s.posts.size, 3);
    console.log('PASS: a lost answer is never sent again');
    const c = live('sender two at once'); s.serve(c); due(c, 'facebook'); await Promise.all([run(), run(), run()]); assert.equal(s.published(), 4);
    console.log('PASS: three senders at once make one post');
    const d = live('sender no id'); s.serve(d); const noId = due(d, 'facebook'); s.faults.push({ match: /photos$/, act: 'empty' }); await run(); assert.match(state(noId), /^needs_review:/); await run(); assert.equal(s.published(), 5);
    console.log('PASS: an answer without a post ID needs a person');
    const e = live('sender taken down'); s.serve(e); const gone = due(e, 'instagram'); sql(`select public.rose_exec_release_takedown((select id from public.rose_exec_releases where campaign_id='${e}' and state='live'));`.replace(/\(select id from[^)]*\)/, quote(psql(`select id from public.rose_exec_releases where campaign_id='${e}' and state='live'`))), 'authenticated');
    await run(); assert.equal(state(gone), 'void:campaign_not_live:'); assert.equal(s.published(), 5);
    sql(`select public.rose_social_remove('${ig}');`, 'authenticated'); await run(); assert.equal(state(ig).split(':')[0], 'removed'); assert.equal([...s.posts.values()].filter(p => p.text.includes('sender one')).length, 1);
    console.log('PASS: a taken-down campaign is not posted, and a requested removal deletes only that post');
  } finally { s.close(); }
})().catch(e => { console.log('FAIL', e.message); console.error(e); process.exit(1); });
