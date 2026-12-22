'use strict';
// Synthetic data only. No network, accounts or credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const DIR = path.join(__dirname, '../scripts/social-dry-run');
const w = require(path.join(DIR, 'workflow.cjs'));
const content = require(path.join(DIR, 'content.cjs'));
const limits = require(path.join(DIR, 'platforms.cjs'));
const adapters = require(path.join(DIR, 'adapters.cjs'));
const { resolveSchedule } = require(path.join(DIR, 'schedule.cjs'));

const CAMPAIGN = '11111111-1111-4111-8111-111111111111', ADMIN = '22222222-2222-4222-8222-222222222222', OTHER = '33333333-3333-4333-8333-333333333333';
const NOW = Date.parse('2030-01-10T12:00:00Z'), DUE = Date.parse('2030-01-10T15:00:00Z'), MIN = 60000;
const LINK = 'https://go.shopmy.us/p/TEST-FIXTURE';
const schedule = { local: '2030-01-10T10:00', timeZone: 'America/New_York' };
const PRIVATE = ['private/likeness-7f3a.png', 'PRIVATE reviewer note about the artwork', '44444444-4444-4444-8444-444444444444', 'PRIVATEPUBLICPATH.png', ADMIN];

// The shape returned by rose_exec_publication_status, checked against the SQL below.
const makeStatus = (preview = {}, over = {}) => ({ campaign_id: CAMPAIGN, ready: true, approved: true, releasable: true, release_blockers: [], fingerprint: 'a'.repeat(64),
  missing: [], state: 'ready', review: { decision: 'approved', evidence: PRIVATE[1], created_at: '2030-01-09T00:00:00+00:00', matches: true },
  preview: { product_id: OTHER, name: 'QA Lamp', offer_status: 'published', retailer_url: 'https://example.test/lamp', affiliate_url: LINK,
    caption: 'Discover the QA Lamp in the Amanda Rose shop.', artwork_path: PRIVATE[0], artwork_asset: PRIVATE[2], ...preview },
  publication: { channel: 'website', social: 'not_built', state: 'live', public_path: PRIVATE[3] }, ...over });

function setup(flow = w) {
  const c = { now: NOW, status: makeStatus(), admins: new Set([ADMIN]), store: flow.memoryStore(), platform: 'instagram' };
  c.flow = flow.createDryRun({ store: c.store, clock: () => c.now, readStatus: async () => { if (c.status instanceof Error) throw c.status; return c.status; },
    isAdministrator: async id => { if (c.adminDown) throw new Error('down'); return c.admins.has(id); } });
  c.preview = () => c.flow.preview({ campaignId: CAMPAIGN, platform: c.platform });
  c.authorize = async (extra = {}) => { const r = await c.flow.authorize({ administrator: ADMIN, campaignId: CAMPAIGN, platform: c.platform,
    contentDigest: (await c.preview()).contentDigest, schedule, ...extra }); if (r.outcome === 'scheduled') c.id = r.authorizationId; return r; };
  c.run = (simulate, extra = {}) => c.flow.run({ campaignId: CAMPAIGN, platform: c.platform, authorizationId: c.id, simulate, ...extra });
  c.withdraw = (administrator = ADMIN) => c.flow.withdraw({ administrator, campaignId: CAMPAIGN, platform: c.platform });
  c.attempts = async () => (await c.store.audit()).filter(e => e.outcome === 'attempt_started').length;
  c.ready = async () => { assert.equal((await c.authorize()).outcome, 'scheduled'); c.now = DUE; return c; };
  return c;
}
const composed = (preview, platform = 'instagram', over) => content.compose(makeStatus(preview, over), CAMPAIGN, platform);

test('simulates once, says so, and refuses a repeat', async () => {
  const c = await setup().ready();
  const first = await c.run(), second = await c.run();
  assert.equal(first.outcome, 'simulated');
  assert.equal(first.dryRun, true);
  assert.match(first.notice, /^DRY RUN: nothing was sent/);
  assert.match(first.simulationId, /^dryrun-/);
  assert.equal(second.reason, 'already_simulated');
  assert.equal(await c.attempts(), 1);
  assert.equal((await c.authorize()).reason, 'already_simulated');
});

// Runs every path in a context whose only capabilities are hashing and URL parsing.
test('no network API is reachable: the whole flow runs without any', async () => {
  const context = vm.createContext({}), cache = {}, asked = new Set();
  const load = name => {
    if (name.startsWith('./')) {
      if (!cache[name]) {
        cache[name] = { exports: {} };
        vm.runInContext(`(function(require,module,exports){${fs.readFileSync(path.join(DIR, name), 'utf8')}\n})`, context)(load, cache[name], cache[name].exports);
      }
      return cache[name].exports;
    }
    asked.add(name);
    assert.ok(['node:crypto', 'node:url'].includes(name), `unexpected module ${name}`);
    return name === 'node:url' ? { URL } : { createHash: require('node:crypto').createHash, randomUUID: require('node:crypto').randomUUID };
  };
  for (const name of ['fetch', 'process', 'setTimeout', 'WebSocket', 'XMLHttpRequest', 'require']) assert.equal(vm.runInContext(`typeof ${name}`, context), 'undefined');
  const isolated = load('./workflow.cjs');
  for (const platform of Object.keys(limits)) for (const [reply, outcome] of [['accepted', 'simulated'], ['try_later', 'retry_scheduled'], ['refused', 'failed'], ['lost_reply', 'needs_review']]) {
    const c = setup(isolated); c.platform = platform;
    await c.ready();
    assert.equal((await c.run(reply)).outcome, outcome);
    await c.withdraw();
  }
  assert.deepEqual([...asked].sort(), ['node:crypto', 'node:url']);
});

test('network calls made in the ordinary process would be caught, and none happen', async t => {
  const calls = [], trap = name => () => { calls.push(name); throw new Error(`network: ${name}`); };
  t.mock.method(require('node:net').Socket.prototype, 'connect', trap('socket'));
  t.mock.method(require('node:dns'), 'lookup', trap('dns'));
  t.mock.method(require('node:http'), 'request', trap('http'));
  t.mock.method(require('node:https'), 'request', trap('https'));
  t.mock.method(require('node:child_process'), 'spawn', trap('spawn'));
  t.mock.method(globalThis, 'fetch', trap('fetch'));
  const c = await setup().ready();
  assert.equal((await c.run('try_later')).outcome, 'retry_scheduled');
  c.now += MIN;
  assert.equal((await c.run()).outcome, 'simulated');
  assert.deepEqual(calls, []);
});

test('source has no network, credential, dynamic-code or live-adapter path, and no page loads it', () => {
  const files = fs.readdirSync(DIR).filter(f => f.endsWith('.cjs'));
  for (const file of files) {
    const source = fs.readFileSync(path.join(DIR, file), 'utf8');
    for (const [, name] of source.matchAll(/require\(([^)]*)\)/g)) assert.match(name, /^'(node:crypto|node:url|\.\/[a-z]+\.cjs)'$/, file);
    assert.doesNotMatch(source, /\bfetch\b|process\.|\bimport\s*\(|\beval\b|new Function|api[_-]?key|access_token|setTimeout|setInterval/i, file);
  }
  for (const platform of Object.keys(limits)) { assert.equal(adapters.adapterFor(platform).mode, 'dry-run'); assert.ok(Object.isFrozen(adapters.adapterFor(platform))); }
  const root = path.join(__dirname, '..');
  for (const file of [...fs.readdirSync(root), ...fs.readdirSync(path.join(root, 'api')).map(f => `api/${f}`)].filter(f => /\.(html|js|json)$/.test(f)))
    assert.ok(!fs.readFileSync(path.join(root, file), 'utf8').includes('social-dry-run'), file);
});

test('a caller cannot supply an adapter, payload or link', async () => {
  const c = await setup().ready();
  const calls = [], adapter = { mode: 'live', platform: 'instagram', simulate: (...a) => calls.push(a), publish: (...a) => calls.push(a) };
  const result = await c.run('accepted', { adapter, payload: { text: 'x' }, link: 'https://example.test' });
  assert.equal(result.outcome, 'simulated');
  assert.equal(calls.length, 0);
  assert.equal((await c.run('live')).reason, 'simulation_invalid');
});

test('nothing claims to be posted, and private details never appear', async () => {
  const seen = [];
  for (const reply of adapters.REPLIES) {
    const c = setup();
    seen.push(await c.preview(), await c.authorize(), await c.run(reply));
    c.now = DUE;
    seen.push(await c.run(reply), await c.run(reply), await c.withdraw(), await c.withdraw(OTHER));
    seen.push(await c.flow.run({ campaignId: PRIVATE[1], platform: PRIVATE[1] }), await c.flow.authorize({ administrator: PRIVATE[1], campaignId: PRIVATE[1], platform: PRIVATE[1] }));
    const audit = await c.store.audit();
    seen.push(...audit);
    assert.doesNotMatch(JSON.stringify(audit), /shopmy|QA Lamp|commission/i);
  }
  assert.ok(seen.every(r => r.dryRun === true && r.notice === w.NOTICE && r.at));
  const all = JSON.stringify(seen);
  assert.doesNotMatch(all, /\b(posted|published)\b/i);
  for (const secret of PRIVATE) assert.ok(!all.includes(secret), secret);
});

test('only a releasable live status is accepted', async () => {
  const bad = [null, {}, { releasable: false }, { releasable: 'true' }, { ready: false }, { approved: false }, { release_blockers: ['scheduled'] }, { release_blockers: undefined },
    { campaign_id: OTHER }, { fingerprint: null }, { review: null }, { preview: null },
    { review: { decision: 'approved', matches: false, created_at: 'x' } }, { review: { decision: 'rejected', matches: true, created_at: 'x' } }];
  for (const over of bad) {
    const c = await setup().ready();
    c.status = over === null || !Object.keys(over).length ? over : makeStatus({}, over);
    assert.equal((await c.run()).outcome, 'refused', JSON.stringify(over));
    assert.equal(await c.attempts(), 0);
  }
});

test('the status fields used here exist in the publication SQL', () => {
  const sql = ['gate', 'release'].map(f => fs.readFileSync(path.join(__dirname, `../database/executive_publication_${f}.sql`), 'utf8')).join('');
  for (const key of ['campaign_id', 'ready', 'approved', 'releasable', 'release_blockers', 'fingerprint', 'review', 'decision', 'evidence', 'created_at', 'matches', 'preview', 'affiliate_url', 'caption', 'artwork_path', 'artwork_asset', 'publication', 'public_path'])
    assert.ok(sql.includes(`'${key}'`), key);
});

test('any change between authorization and the scheduled time ends the authorization for good', async () => {
  const changes = { fingerprint: s => { s.fingerprint = 'b'.repeat(64); }, caption: s => { s.preview.caption += ' New.'; }, link: s => { s.preview.affiliate_url = 'https://go.shopmy.us/p/OTHER'; },
    review: s => { s.review.created_at = '2030-01-10T13:00:00+00:00'; }, withdrawn: s => { s.releasable = false; } };
  for (const [name, change] of Object.entries(changes)) {
    const c = await setup().ready();
    change(c.status);
    assert.equal((await c.run()).outcome, 'refused', name);
    c.status = makeStatus();
    assert.equal((await c.run()).reason, 'authorization_void', name);
    assert.equal(await c.attempts(), 0, name);
  }
});

test('authorization is bound to one administrator, platform, campaign, content and time', async () => {
  const c = setup();
  assert.equal((await c.authorize({ administrator: OTHER })).reason, 'administrator_required');
  assert.equal((await c.authorize({ administrator: undefined })).reason, 'administrator_required');
  assert.equal((await c.authorize({ contentDigest: undefined })).reason, 'content_changed_since_shown');
  await c.ready();
  assert.equal((await c.run('accepted', { platform: 'tiktok' })).reason, 'authorization_missing');
  assert.equal((await c.run('accepted', { campaignId: OTHER })).reason, 'authorization_missing');
  assert.equal((await c.run('accepted', { authorizationId: undefined })).reason, 'authorization_not_current');
  for (const [field, value] of [['administrator', OTHER], ['platform', 'tiktok'], ['campaignId', OTHER], ['contentDigest', 'c'.repeat(64)], ['scheduledAt', NOW], ['expiresAt', DUE * 2]]) {
    const tampered = w.createDryRun({ clock: () => c.now, readStatus: async () => makeStatus(), isAdministrator: async () => true,
      store: { ...c.store, load: async k => { const row = await c.store.load(k); row.authorization[field] = value; return row; } } });
    assert.equal((await tampered.run({ campaignId: CAMPAIGN, platform: 'instagram', authorizationId: c.id })).reason, 'authorization_altered', field);
  }
  c.admins.clear();
  assert.equal((await c.run()).reason, 'administrator_no_longer_authorized');
  assert.equal(await c.attempts(), 0);
});

test('an unanswered check sends nothing but can be tried again', async () => {
  const c = await setup().ready();
  c.status = new Error('down');
  assert.equal((await c.run()).reason, 'status_unavailable');
  c.status = makeStatus(); c.adminDown = true;
  assert.equal((await c.run()).reason, 'administrator_check_unavailable');
  c.adminDown = false;
  assert.equal((await c.run()).outcome, 'simulated');
});

test('withdrawing or rescheduling stops the earlier authorization', async () => {
  const c = setup();
  await c.authorize();
  const old = c.id;
  await c.authorize({ schedule: { ...schedule, local: '2030-01-10T11:00' } });
  c.now = DUE;
  assert.equal((await c.run('accepted', { authorizationId: old })).reason, 'authorization_not_current');
  assert.equal((await c.run()).reason, 'not_due');
  assert.equal((await c.withdraw(OTHER)).reason, 'administrator_required');
  assert.equal((await c.withdraw()).outcome, 'withdrawn');
  c.now += 60 * MIN;
  assert.equal((await c.run()).reason, 'authorization_withdrawn');
  assert.equal(await c.attempts(), 0);
});

test('a withdrawal during the final check wins', async () => {
  const c = await setup().ready();
  const slow = w.createDryRun({ store: c.store, clock: () => c.now, isAdministrator: async () => true, readStatus: async () => { await c.withdraw(); return makeStatus(); } });
  assert.equal((await slow.run({ campaignId: CAMPAIGN, platform: 'instagram', authorizationId: c.id })).reason, 'busy');
  assert.equal(await c.attempts(), 0);
});

test('runs only inside its window, including when checks are slow', async () => {
  const c = await setup().ready();
  c.now = DUE - 1;
  assert.equal((await c.run()).reason, 'not_due');
  c.now = DUE + 60 * MIN - 1;
  const slow = w.createDryRun({ store: c.store, clock: () => c.now, isAdministrator: async () => true, readStatus: async () => { c.now += 1; return makeStatus(); } });
  assert.equal((await slow.run({ campaignId: CAMPAIGN, platform: 'instagram', authorizationId: c.id })).reason, 'authorization_expired');
  assert.equal(await c.attempts(), 0);
  await assert.rejects(w.createDryRun({ store: c.store, clock: () => NaN }).run({ campaignId: CAMPAIGN, platform: 'instagram', authorizationId: c.id }), /Clock/);
});

test('schedules handle zones, daylight saving and bad input', async () => {
  const at = (local, timeZone, occurrence) => { const r = resolveSchedule({ local, timeZone, occurrence }); return r.error || new Date(r.at).toISOString(); };
  assert.equal(at('2030-01-10T10:00', 'America/New_York'), '2030-01-10T15:00:00.000Z');
  assert.equal(at('2030-07-10T10:00', 'America/New_York'), '2030-07-10T14:00:00.000Z');
  assert.equal(at('2030-03-10T01:59', 'America/New_York'), '2030-03-10T06:59:00.000Z');
  assert.equal(at('2030-03-10T02:30', 'America/New_York'), 'schedule_time_skipped_by_clock_change');
  assert.equal(at('2030-03-10T03:00', 'America/New_York'), '2030-03-10T07:00:00.000Z');
  assert.equal(at('2030-11-03T01:30', 'America/New_York'), 'schedule_time_happens_twice');
  assert.equal(at('2030-11-03T01:30', 'America/New_York', 'first'), '2030-11-03T05:30:00.000Z');
  assert.equal(at('2030-11-03T01:30', 'America/New_York', 'second'), '2030-11-03T06:30:00.000Z');
  assert.equal(at('2030-01-10T00:00', 'Asia/Kolkata'), '2030-01-09T18:30:00.000Z');
  for (const zone of ['EST', '+05:00', 'Etc/GMT+5', 'Nowhere/Here', undefined]) assert.equal(at('2030-01-10T10:00', zone), 'time_zone_invalid', zone);
  for (const local of ['2030-02-30T10:00', '2030-01-10T24:00', '2030-01-10 10:00', '2030-01-10T10:00Z', undefined]) assert.equal(at(local, 'UTC'), 'schedule_invalid', local);
  const c = setup();
  assert.equal((await c.authorize({ schedule: { local: '2030-01-10T12:00', timeZone: 'UTC' } })).reason, 'schedule_in_the_past');
  for (const windowMinutes of [0, 1441, NaN, '60']) assert.equal((await c.authorize({ windowMinutes })).reason, 'window_invalid');
});

test('retries only a definite refusal, with backoff, fresh checks and a limit', async () => {
  const c = await setup().ready();
  assert.equal((await c.run('try_later')).outcome, 'retry_scheduled');
  assert.equal((await c.run()).reason, 'retry_not_due');
  c.now += MIN;
  assert.equal((await c.run('try_later')).outcome, 'retry_scheduled');
  c.now += MIN;
  assert.equal((await c.run()).reason, 'retry_not_due');
  c.now += MIN;
  assert.equal((await c.run('try_later')).reason, 'attempts_exhausted');
  assert.equal((await c.run()).outcome, 'refused');
  assert.equal(await c.attempts(), 3);

  const d = await setup().ready();
  await d.run('try_later');
  d.now += MIN; d.status.releasable = false;
  assert.equal((await d.run()).reason, 'not_releasable');
  assert.equal(await d.attempts(), 1);
});

test('a lost reply is never sent again, by a retry or a new authorization', async () => {
  const c = await setup().ready();
  assert.equal((await c.run('lost_reply')).outcome, 'needs_review');
  for (const wait of [0, MIN, 24 * 60 * MIN]) { c.now += wait; assert.equal((await c.run()).reason, 'earlier_attempt_unconfirmed'); }
  assert.equal((await c.authorize({ schedule: { ...schedule, local: '2030-02-10T10:00' } })).reason, 'already_needs_review');
  assert.equal(await c.attempts(), 1);
});

test('an administrator can close an unconfirmed attempt, and neither answer allows another send', async () => {
  for (const finding of ['found', 'not_found']) {
    const c = await setup().ready();
    const resolve = extra => c.flow.resolve({ administrator: ADMIN, campaignId: CAMPAIGN, platform: c.platform, authorizationId: c.id, finding, ...extra });
    assert.equal((await resolve()).reason, 'nothing_to_resolve');
    await c.run('lost_reply');
    assert.equal((await resolve({ administrator: OTHER })).reason, 'administrator_required');
    assert.equal((await resolve({ authorizationId: 'x' })).reason, 'nothing_to_resolve');
    assert.equal((await resolve({ finding: 'retry' })).reason, 'finding_invalid');
    const closed = await resolve();
    assert.equal(closed.outcome, `closed_${finding}`);
    assert.equal(closed.dryRun, true);
    assert.equal((await resolve()).reason, 'nothing_to_resolve');
    assert.equal((await c.run()).reason, `authorization_closed_${finding}`);
    assert.equal((await c.authorize({ schedule: { ...schedule, local: '2030-02-10T10:00' } })).reason, `already_closed_${finding}`);
    assert.equal(await c.attempts(), 1);
    assert.ok(!JSON.stringify(await c.store.audit()).includes(ADMIN));
  }
});

test('a runner that dies after claiming is never sent again', async () => {
  const c = await setup().ready();
  let commits = 0;
  const dying = w.createDryRun({ clock: () => c.now, readStatus: async () => makeStatus(), isAdministrator: async () => true,
    store: { ...c.store, commit: async (...a) => { if (commits++) throw new Error('process died'); return c.store.commit(...a); } } });
  await assert.rejects(dying.run({ campaignId: CAMPAIGN, platform: 'instagram', authorizationId: c.id }), /died/);
  assert.equal((await c.run()).reason, 'busy');
  c.now += 5 * MIN;
  assert.equal((await c.run()).outcome, 'needs_review');
  assert.equal((await c.run()).reason, 'earlier_attempt_unconfirmed');
  assert.equal(await c.attempts(), 1);
});

test('concurrent runs make one attempt', async () => {
  const c = await setup().ready();
  const results = await Promise.all([c.run(), c.run(), c.run()]);
  assert.equal(results.filter(r => r.outcome === 'simulated').length, 1);
  assert.equal(await c.attempts(), 1);
});

test('disclosure opens every post inside the visible part, and the link closes it', () => {
  for (const [platform, limit] of Object.entries(limits)) {
    const { payload } = composed({}, platform);
    assert.ok(payload.text.startsWith(content.DISCLOSURE), platform);
    assert.match(payload.text.slice(0, limit.visible), /may earn a commission\. AI-generated image\./, platform);
    assert.ok(payload.text.endsWith(`Affiliate link: ${LINK}`), platform);
    assert.equal(payload.link, LINK);
    assert.ok(payload.aiGeneratedImage && payload.affiliate && /AI-generated/.test(payload.altText));
    assert.equal(limit.verified, false);
  }
});

test('length is counted exactly and an oversized caption is refused, never cut', () => {
  assert.equal(content.count('é👩‍👩‍👧', 'utf16'), 9);
  assert.equal(content.count('é👩‍👩‍👧', 'codepoint'), 6);
  for (const platform of ['pinterest', 'instagram']) {
    const room = limits[platform].maxCaption - composed({ caption: 'x' }, platform).length + 1;
    const fits = composed({ caption: 'x'.repeat(room) }, platform);
    assert.equal(fits.payload.text.length, limits[platform].maxCaption);
    assert.ok(fits.payload.text.endsWith(LINK));
    assert.deepEqual(composed({ caption: 'x'.repeat(room + 1) }, platform), { errors: ['caption_too_long'], overBy: 1 });
    assert.deepEqual(composed({ caption: `${'x'.repeat(room - 1)}👜` }, platform), { errors: ['caption_too_long'], overBy: 1 });
  }
});

test('only the reviewed ShopMy link is allowed', () => {
  for (const affiliate_url of [undefined, 'http://go.shopmy.us/p/1', 'https://shopmy.us.evil.example/p', 'https://shopmy.us@evil.example/p', 'https://go.shopmy.us:444/p', 'https://evil.example/shopmy.us/p', 'https://go.shopmy.us/p 1', 'https://go.shopmy.us/p\u200b1'])
    assert.deepEqual(composed({ affiliate_url }).errors, ['link_not_reviewed_shopmy'], String(affiliate_url));
  for (const extra of ['https://example.test/x', 'www.example.test', 'Visit example.com today', `${LINK}2`, 'https://go.shopmy.us/p/OTHER'])
    assert.deepEqual(composed({ caption: `Lamp. ${extra}` }).errors, ['caption_has_unreviewed_link'], extra);
  assert.ok(composed({ caption: `Lamp: ${LINK}.` }).payload);
  assert.deepEqual(composed({ caption: 'Lamp by @brand' }).errors, ['caption_tags_an_account']);
});

test('captions suggesting Amanda used the product are refused', () => {
  for (const caption of ['Amanda loves this lamp.', 'I use this every day.', 'I’ve worn it all week', 'We tried it', 'Amanda Rose swears by this serum', 'My go-to bag', "Amanda's favorite lamp", 'Worn by Amanda', 'Amanda-approved glow', 'It works for me', 'I u\u200dse it', 'Ａｍａｎｄａ ｕｓｅｓ it'])
    assert.deepEqual(composed({ caption }).errors, ['caption_implies_personal_use'], caption);
  // The caption the Executive worker drafts must pass.
  assert.ok(composed({ caption: 'Discover QA Lamp in the Amanda Rose shop. Affiliate disclosure: Amanda may earn a commission if you purchase through an affiliate link. Digitally generated product illustration where applicable.' }).payload);
});

test('captions with hidden characters or private details are refused', () => {
  for (const c of ['\u202e', '\u200b', '\u0007', '\ud800', '\u2066']) assert.ok(composed({ caption: `Lamp ${c}` }).errors.includes('caption_unsafe_characters'), escape(c));
  assert.ok(composed({ caption: 'Lamp 👩‍👩‍👧 ❤️\nNew line' }).payload);
  for (const secret of PRIVATE.slice(0, 4)) assert.deepEqual(composed({ caption: `Lamp ${secret}` }).errors, ['caption_has_private_details'], secret);
});
