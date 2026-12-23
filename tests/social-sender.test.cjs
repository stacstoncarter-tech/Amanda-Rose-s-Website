'use strict';
// The sender against a local stand-in for Meta and a scripted database. Synthetic data only, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { standin, jpeg, md5, IG, PAGE, TOKENS, SECRET } = require('./social-standin.cjs');
const DIR = path.join(__dirname, '../supabase/functions/social-sender');
const load = () => import(path.join(DIR, 'sender.js'));
const BODY = 'Affiliate link: Amanda may earn a commission if you buy.\nCampaign photo.\n\nQA Lamp 👜\n\nShop here: https://go.shopmy.us/p/TEST-FIXTURE';
const image = jpeg(1080, 1350), FILE = 'a'.repeat(64) + '.jpeg';
const job = (platform, extra = {}) => ({ kind: 'post', post: 'p1', claim: 'c1', platform, account: platform === 'instagram' ? IG : PAGE, body: BODY, image_path: FILE, image_size: image.length, image_md5: md5(image), image_mimetype: 'image/jpeg', image_type: 'photo', alt_text: 'Campaign photo for QA Lamp', ...extra });

async function setup(t, jobs, { begin = true } = {}) {
  const { runSender, handle } = await load(), log = [];
  const s = await standin((name, body) => { if (name !== 'sweep' && name !== 'next') log.push([name, body]); if (name === 'next') return jobs.shift() ?? null; if (name === 'begin') { if (begin instanceof Error) throw begin; return begin; } if (name === 'report') { if (s.reportFails-- > 0) throw Error('down'); return body.p_result; } return null; });
  s.reportFails = 0; s.images.set(FILE, image); t.after(s.close);
  return { s, log, run: env => runSender({ env: { ...s.env, ...env }, fetch, ...s.options }), handle: (headers, env = s.env, method = 'POST') => handle(new Request('http://x.test/', { method, headers }), env, { ...s.options }), report: () => { const r = log.filter(l => l[0] === 'report'); assert.ok(r.length); const b = r.at(-1)[1]; return [b.p_result, b.p_code]; } };
}

for (const platform of ['instagram', 'facebook']) {
  const isPublic = platform === 'instagram' ? /media_publish$/ : /\/photos$/;
  test(`${platform}: posts the approved text and image once, checks it, and reports the ID`, async t => {
    const jobs = [job(platform)], c = await setup(t, jobs);
    await c.run();
    const [id, post] = [...c.s.posts][0];
    assert.equal(c.s.posts.size, 1);
    assert.equal(post.text, BODY);
    assert.ok((post.image_url || post.url).endsWith(`/rose-campaign-public/${FILE}`));
    if (platform === 'instagram') { assert.equal(post.is_paid_partnership, true); assert.equal(post.is_ai_generated, undefined); assert.equal(post.alt_text, 'Campaign photo for QA Lamp'); }
    else assert.equal(post.alt_text_custom, 'Campaign photo for QA Lamp');
    assert.deepEqual(c.log.map(l => l[0]), ['begin', 'report']);
    assert.equal(c.log[1][1].p_remote, id);
    jobs.push({ kind: 'readback', post: 'p1', platform, remote_id: id, account: job(platform).account, body: BODY });
    await c.run();
    assert.equal(c.log.at(-1)[1].p_result, 'matched');
    c.s.mangle = text => text.replace('Lamp', 'Lamb');
    jobs.push({ kind: 'readback', post: 'p1', platform, remote_id: id, account: job(platform).account, body: BODY });
    await c.run();
    assert.equal(c.log.at(-1)[1].p_result, 'different');
    jobs.push({ kind: 'readback', post: 'p1', platform, remote_id: '404', account: job(platform).account, body: BODY }, { kind: 'remove', post: 'p1', claim: 'c2', platform, remote_id: id });
    await c.run();
    assert.equal(c.log.at(-2)[1].p_result, 'unreadable');
    assert.deepEqual(c.report(), ['removed', null]);
    assert.equal(c.s.posts.size, 0);
  });

  test(`${platform}: every unclear answer to the public request is reported as unknown and never sent again`, async t => {
    for (const [name, act, posted] of [['connection lost before', 'drop', 0], ['answer lost', 'lose', 1], ['gateway error', 'garble', 1], ['no ID', 'empty', 1], ['server error', { status: 500, error: { code: 1 } }, 0], ['temporary', { status: 400, error: { code: 2, is_transient: true } }, 0], ['rate limit', { status: 403, error: { code: 4 } }, 0], ['unknown code', { status: 400, error: { code: 9007 } }, 0], ['transient permission', { status: 400, error: { code: 200, is_transient: true } }, 0]]) {
      const c = await setup(t, [job(platform)]);
      c.s.faults.push({ match: isPublic, act, times: 9 });
      await c.run();
      if (name === 'no ID') { assert.equal(c.report()[0], 'sent'); assert.equal(c.log.at(-1)[1].p_remote, ''); } else assert.equal(c.report()[0], 'unknown', name);
      assert.equal(c.s.published(), 1, name);
      assert.equal(c.s.posts.size, posted, name);
    }
  });

  test(`${platform}: a clear refusal is reported as not posted`, async t => {
    for (const code of [10, 100, 190, 200]) {
      const c = await setup(t, [job(platform)]);
      c.s.faults.push({ match: isPublic, act: { status: 400, error: { code } } });
      await c.run();
      assert.deepEqual(c.report(), ['refused', `meta_${code}`]);
      assert.equal(c.s.posts.size, 0);
    }
  });

  test(`${platform}: nothing public happens without the database's final yes`, async t => {
    for (const begin of [false, null, 'true', Error('down')]) {
      const c = await setup(t, [job(platform)], { begin });
      await c.run().catch(() => {});
      assert.equal(c.s.published(), 0, String(begin));
    }
  });

  test(`${platform}: a changed, missing or unreachable image and a missing token stop the post early`, async t => {
    for (const [extra, env, want] of [[{ image_md5: 'b'.repeat(32) }, {}, ['stop', 'image_changed']], [{ image_size: 5 }, {}, ['stop', 'image_changed']], [{ image_path: 'gone.jpeg' }, {}, ['retry', 'image_unreachable']], [{}, { META_INSTAGRAM_TOKEN: '', META_FACEBOOK_PAGE_TOKEN: '' }, ['stop', 'token_missing']], [{}, { META_INSTAGRAM_TOKEN: 'old', META_FACEBOOK_PAGE_TOKEN: 'old' }, ['stop', 'meta_190']]]) {
      const c = await setup(t, [job(platform, extra)]);
      await c.run(env);
      assert.deepEqual(c.report(), want);
      assert.equal(c.s.published(), 0);
    }
  });

  test(`${platform}: removal is confirmed only by a clear success`, async t => {
    for (const [act, want] of [['lose', 'no_answer'], ['empty', 'not_confirmed'], [{ status: 400, error: { code: 10 } }, 'meta_10']]) {
      const c = await setup(t, [{ kind: 'remove', post: 'p1', claim: 'c', platform, remote_id: '1' }]);
      c.s.posts.set('1', { platform, text: 'x' });
      c.s.faults.push({ match: /^DELETE/, act });
      await c.run();
      assert.deepEqual(c.report(), ['by_hand', want]);
    }
  });
}

test('instagram: AI images carry the AI label; shape and format are checked; slow or refused containers are not published', async t => {
  let c = await setup(t, [job('instagram', { image_type: 'ai' })]);
  c.s.containerStates = ['IN_PROGRESS', 'IN_PROGRESS', 'FINISHED'];
  await c.run();
  assert.equal([...c.s.posts.values()][0].is_ai_generated, true);
  for (const [bytes, code] of [[jpeg(1000, 1300), 'image_shape'], [jpeg(2000, 1000), 'image_shape'], [Buffer.from('\x89PNG....'), 'image_not_jpeg']]) {
    c = await setup(t, [job('instagram', { image_size: bytes.length, image_md5: md5(bytes) })]);
    c.s.images.set(FILE, bytes);
    await c.run();
    assert.deepEqual(c.report(), ['stop', code]);
  }
  for (const [states, want] of [[['ERROR'], ['stop', 'container_refused']], [['EXPIRED'], ['stop', 'container_refused']], [Array(9).fill('IN_PROGRESS'), ['retry', 'container_slow']]]) {
    c = await setup(t, [job('instagram')]);
    c.s.containerStates = states;
    await c.run();
    assert.deepEqual(c.report(), want);
    assert.equal(c.s.published(), 0);
  }
  for (const [act, want] of [['drop', 'retry'], [{ status: 400, error: { code: 4 } }, 'retry'], [{ status: 500, error: { code: 1 } }, 'retry'], [{ status: 400, error: { code: 100, error_subcode: 2207052 } }, 'stop']]) {
    c = await setup(t, [job('instagram')]);
    c.s.faults.push({ match: /\/media$/, act });
    await c.run();
    assert.equal(c.report()[0], want);
    assert.equal(c.s.published(), 0);
  }
});

test('facebook: a token for another Page is refused before anything is public', async t => {
  const c = await setup(t, [job('facebook')]);
  c.s.page = '999999';
  await c.run();
  assert.deepEqual(c.report(), ['stop', 'wrong_account']);
  assert.equal(c.s.published(), 0);
});

test('a brief database outage does not lose the answer', async t => {
  const c = await setup(t, [job('facebook')]);
  c.s.reportFails = 3;
  await c.run();
  assert.equal(c.report()[0], 'sent');
  assert.equal(c.s.published(), 1);
});

test('only the scheduled job can start it, and nothing secret is returned, logged or put in an address', async t => {
  const written = [];
  for (const name of ['log', 'error', 'warn', 'info']) t.mock.method(console, name, (...a) => written.push(a));
  const c = await setup(t, [job('instagram'), job('facebook')]);
  for (const [headers, env, method] of [[{}], [{ 'x-social-secret': 'wrong' }], [{ 'x-social-secret': '' }, { ...c.s.env, SOCIAL_SENDER_SECRET: '' }], [{ 'x-social-secret': 'short' }, { ...c.s.env, SOCIAL_SENDER_SECRET: 'short' }], [{ 'x-social-secret': SECRET }, undefined, 'GET']])
    assert.equal((await c.handle(headers, env, method)).status, 404);
  assert.equal(c.s.calls.length, 0);
  c.s.faults.push({ match: /media_publish/, act: { status: 400, error: { code: 100 } } });
  const r = await c.handle({ 'x-social-secret': SECRET }), text = await r.text();
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(text), { done: ['post:refused', 'post:sent'] });
  const everything = text + JSON.stringify(written) + JSON.stringify(c.log) + JSON.stringify(c.s.calls);
  for (const secret of [...Object.values(TOKENS), SECRET, 'QA-SERVICE-KEY', 'secret detail from Meta']) assert.ok(!everything.includes(secret), secret);
  assert.deepEqual(written, []);
});

test('the real address is Meta over https, no page loads the sender, and no token is in the repository', async () => {
  assert.match((await load()).GRAPH, /^https:\/\/graph\.facebook\.com\/v\d+\.0$/);
  const root = path.join(__dirname, '..');
  for (const file of fs.readdirSync(root).filter(f => /\.(html|js)$/.test(f))) assert.ok(!/social-sender|graph\.facebook\.com|META_\w*TOKEN/.test(fs.readFileSync(path.join(root, file), 'utf8')), file);
  for (const dir of [DIR, path.join(root, 'database'), root]) for (const file of fs.readdirSync(dir).filter(f => /\.(js|ts|sql|html|md)$/.test(f))) assert.ok(!/\bEAA[A-Za-z0-9]{20,}/.test(fs.readFileSync(path.join(dir, file), 'utf8')), file);
});
