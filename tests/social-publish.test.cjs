'use strict';
// Synthetic data only. No network, accounts or credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const w = require('../scripts/social-dry-run/workflow.cjs');

const START = Date.parse('2030-01-10T12:00:00Z');
const disclosure = 'Affiliate link: I may earn a commission.';
const generated = 'Digitally generated illustration.';
const makeJob = (extra = {}) => ({
  campaignId: 'synthetic-campaign-1', platform: 'instagram', account: 'synthetic-account',
  disclosure, generatedImageDisclosure: generated, digitallyGenerated: true,
  caption: `${disclosure} Synthetic lamp. ${generated}`, artworkSha256: 'a'.repeat(64),
  link: 'https://example.test/synthetic', scheduledFor: '2030-01-10T12:00:00Z', ...extra
});
const approve = (job, extra = {}) => ({ decision: 'approved', approvedBy: 'synthetic-admin',
  approvedAt: '2030-01-09T00:00:00Z', expiresAt: '2030-01-11T00:00:00Z', fingerprint: w.fingerprint(job), ...extra });

function setup(adapterOptions, jobExtra) {
  const job = makeJob(jobExtra);
  const context = { job, approval: approve(job), adapter: w.dryRunAdapter(job.platform, adapterOptions),
    store: w.memoryStore(), now: START, releasable: true };
  context.run = (override = {}) => w.runOnce({ job: context.job, approval: context.approval, adapter: context.adapter,
    store: context.store, clock: () => context.now, checkReleasable: async () => context.releasable, ...override });
  return context;
}

test('publishes once in dry-run and treats a repeat as a duplicate', async () => {
  const c = setup();
  const first = await c.run(), second = await c.run();
  assert.equal(first.outcome, 'published');
  assert.equal(first.dryRun, true);
  assert.equal(second.outcome, 'duplicate');
  assert.equal(second.postId, first.postId);
  assert.equal(c.adapter.calls.length, 1);
});

test('refuses invalid content without calling the adapter', async () => {
  const cases = {
    disclosure_missing: { disclosure: 'Thanks for reading.' },
    disclosure_not_first: { caption: `Synthetic lamp. ${disclosure} ${generated}` },
    generated_image_disclosure_missing: { caption: `${disclosure} Synthetic lamp.` },
    generation_status_unknown: { digitallyGenerated: undefined },
    link_invalid: { link: 'http://example.test/x' },
    artwork_hash_invalid: { artworkSha256: 'nope' },
    schedule_invalid: { scheduledFor: '2030-01-10 12:00' },
    platform_unsupported: { platform: 'unknown' }
  };
  for (const [reason, extra] of Object.entries(cases)) {
    const c = setup();
    const result = await c.run({ job: makeJob(extra) });
    assert.equal(result.outcome, 'refused', reason);
    assert.match(result.reason, new RegExp(reason));
    assert.equal(c.adapter.calls.length, 0, reason);
  }
});

test('requires a current approval of exactly this content and a releasable campaign', async () => {
  const c = setup();
  const cases = [
    [{ approval: null }, 'approval_missing'],
    [{ approval: approve(c.job, { decision: 'rejected' }) }, 'approval_not_granted'],
    [{ approval: approve(c.job, { approvedBy: '' }) }, 'approver_missing'],
    [{ approval: approve(c.job, { expiresAt: '2030-01-10T11:00:00Z' }) }, 'approval_expired'],
    [{ approval: approve(c.job, { approvedAt: '2030-01-10T13:00:00Z' }) }, 'approval_time_invalid'],
    [{ job: makeJob({ link: 'https://example.test/swapped' }) }, 'approval_does_not_match_content'],
    [{ checkReleasable: async () => ({ releasable: false }) }, 'not_releasable'],
    [{ checkReleasable: async () => { throw new Error('gate down'); } }, 'not_releasable']
  ];
  for (const [override, reason] of cases) assert.equal((await c.run(override)).reason, reason);
  assert.equal(c.adapter.calls.length, 0);
});

test('refuses any adapter that is not a dry run for the platform', async () => {
  const c = setup();
  for (const adapter of [{ ...c.adapter, mode: 'live' }, w.dryRunAdapter('pinterest')])
    assert.equal((await c.run({ adapter })).reason, 'adapter_not_dry_run_for_platform');
});

test('honours the schedule', async () => {
  const c = setup();
  c.now = START - 1;
  assert.equal((await c.run()).outcome, 'not_due');
  c.now = START + 7 * 3600000;
  assert.equal((await c.run()).reason, 'schedule_window_missed');
  assert.equal(c.adapter.calls.length, 0);
});

test('backs off, retries with the same key, then stops at the limit', async () => {
  const c = setup({ script: ['retryable', 'retryable', 'retryable'] });
  assert.equal((await c.run()).outcome, 'waiting');
  assert.equal((await c.run()).outcome, 'waiting');
  assert.equal(c.adapter.calls.length, 1);
  c.now += 60000;
  assert.equal((await c.run()).outcome, 'waiting');
  c.now += 120000;
  assert.equal((await c.run()).reason, 'attempts_exhausted');
  assert.equal((await c.run()).outcome, 'failed');
  assert.equal(c.adapter.calls.length, 3);
  assert.equal(new Set(c.adapter.calls.map(call => call.key)).size, 1);
});

test('rechecks approval before a retry', async () => {
  const c = setup({ script: ['retryable'] });
  await c.run();
  c.now += 60000;
  c.releasable = false;
  assert.equal((await c.run()).reason, 'not_releasable');
  assert.equal(c.adapter.calls.length, 1);
});

test('a platform refusal is final', async () => {
  const c = setup({ script: ['rejected'] });
  assert.equal((await c.run()).outcome, 'failed');
  assert.equal((await c.run()).outcome, 'failed');
  assert.equal(c.adapter.calls.length, 1);
});

test('a lost reply is reconciled, not sent again, even after approval lapses', async () => {
  const c = setup({ script: ['lost_reply'] });
  assert.equal((await c.run()).outcome, 'needs_review');
  c.approval = null;
  const result = await c.run();
  assert.equal(result.outcome, 'published');
  assert.equal(result.reconciled, true);
  assert.equal(c.adapter.calls.length, 1);
});

test('resends only when lookup confirms nothing was posted', async () => {
  const c = setup({ script: ['timeout'] });
  await c.run();
  assert.equal((await c.run()).outcome, 'published');
  assert.equal(c.adapter.calls.length, 2);
  assert.equal(c.adapter.posts.size, 1);
});

test('never resends an unconfirmed attempt when the platform has no lookup', async () => {
  const c = setup({ script: ['timeout'], canLookup: false });
  await c.run();
  c.now += 3600000;
  assert.equal((await c.run()).outcome, 'needs_review');
  assert.equal((await c.run()).outcome, 'needs_review');
  assert.equal(c.adapter.calls.length, 1);
});

test('concurrent runs send one post', async () => {
  const c = setup();
  const results = await Promise.all([c.run(), c.run(), c.run()]);
  assert.deepEqual(results.map(r => r.outcome).sort(), ['busy', 'busy', 'published']);
  assert.equal(c.adapter.calls.length, 1);
});

test('edited or rescheduled content cannot create a second post', async () => {
  const c = setup();
  await c.run();
  for (const extra of [{ caption: `${disclosure} Edited. ${generated}` }, { scheduledFor: '2030-01-10T11:00:00Z' }]) {
    const job = makeJob(extra);
    assert.equal((await c.run({ job, approval: approve(job) })).reason, 'different_content_already_recorded');
  }
  assert.equal(c.adapter.calls.length, 1);
});

test('audits every outcome without caption or link text', async () => {
  const c = setup();
  await c.run({ approval: null });
  await c.run();
  await c.run();
  const audit = await c.store.audit();
  assert.deepEqual(audit.map(e => e.outcome), ['refused', 'published', 'duplicate']);
  assert.ok(audit.every(e => e.dryRun && e.at && e.campaignId && e.fingerprint));
  assert.doesNotMatch(JSON.stringify(audit), /Synthetic lamp|example\.test/);
});
