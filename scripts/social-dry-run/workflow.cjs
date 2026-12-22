'use strict';
// Dry-run social publication workflow. It cannot post: there is no network code, credential, timer or live
// adapter, and callers cannot supply an adapter. Nothing on the website loads this file. See README.md.
const { randomUUID } = require('node:crypto');
const { compose, isPlatform, isUuid, sha } = require('./content.cjs');
const { resolveSchedule } = require('./schedule.cjs');
const { adapterFor, REPLIES } = require('./adapters.cjs');

const NOTICE = 'DRY RUN: nothing was sent to any platform';
const MAX_ATTEMPTS = 3, BASE_DELAY_MS = 60000, LEASE_MS = 300000;
const REPLACEABLE = ['scheduled', 'retry_wait', 'withdrawn', 'void', 'expired', 'refused_by_platform'];

const iso = ms => new Date(ms).toISOString();
// One post per campaign and platform, whatever is edited, rescheduled or authorized again.
const idempotencyKey = (campaignId, platform) => sha([campaignId, platform]);
// The ID is the binding: change any covered field and the ID no longer matches.
const authorizationId = a => sha([a.nonce, a.administrator, a.campaignId, a.platform, a.contentDigest, a.scheduledAt, a.expiresAt]);

// Single-process store. A real one must make commit() atomic across processes, state and audit entry together.
function memoryStore() {
  const rows = new Map(), audit = [];
  const copy = value => JSON.parse(JSON.stringify(value));
  return {
    async load(key) { return rows.has(key) ? copy(rows.get(key)) : null; },
    async commit(key, version, row, entry) {
      if ((rows.get(key)?.version ?? 0) !== version) return false;
      rows.set(key, { ...copy(row), version: version + 1 });
      audit.push(Object.freeze(copy(entry)));
      return true;
    },
    async append(entry) { audit.push(Object.freeze(copy(entry))); },
    async audit() { return copy(audit); }
  };
}

// readStatus(campaignId) must return a fresh rose_exec_publication_status result.
// isAdministrator(userId) must return exactly true while that person is an administrator.
function createDryRun({ store, readStatus, isAdministrator, clock = Date.now }) {
  const time = () => { const now = clock(); if (!Number.isSafeInteger(now) || now <= 0) throw new Error('Clock is invalid'); return now; };

  // Results and audit entries share this shape. Only IDs, digests and fixed codes: never text, links, paths,
  // notes or who approved. Unrecognised input is dropped rather than recorded.
  const report = (action, outcome, { campaignId, platform }, extra = {}) => ({ dryRun: true, notice: NOTICE, at: iso(time()), action, outcome,
    campaignId: isUuid(campaignId) ? campaignId : null, platform: isPlatform(platform) ? platform : null, ...extra });
  const refuse = async (action, target, reason, extra) => {
    const entry = report(action, 'refused', target, { reason, ...extra });
    await store.append(entry);
    return entry;
  };
  const administratorError = async id => {
    if (!isUuid(id)) return 'administrator_required';
    try { return (await isAdministrator(id)) === true ? null : 'administrator_required'; } catch { return 'administrator_check_unavailable'; }
  };
  const live = async (campaignId, platform) => {
    let status;
    try { status = await readStatus(campaignId); } catch { return { errors: ['status_unavailable'] }; }
    return compose(status, campaignId, platform);
  };
  const targetError = target => (!isUuid(target.campaignId) ? 'campaign_invalid' : !isPlatform(target.platform) ? 'platform_unsupported' : null);

  // Shows an administrator exactly what they would authorize.
  async function preview({ campaignId, platform }) {
    const bad = targetError({ campaignId, platform });
    const composed = bad ? { errors: [bad] } : await live(campaignId, platform);
    if (composed.errors) return report('preview', 'refused', { campaignId, platform }, { reason: composed.errors.join(','), ...(composed.overBy ? { overBy: composed.overBy } : {}) });
    return report('preview', 'ready_to_authorize', { campaignId, platform }, composed);
  }

  // administrator must come from a verified session, never from request data. contentDigest is the one shown.
  async function authorize({ administrator, campaignId, platform, contentDigest, schedule, windowMinutes = 60 }) {
    const target = { campaignId, platform };
    const bad = targetError(target) || await administratorError(administrator);
    if (bad) return refuse('authorize', target, bad);
    if (!Number.isInteger(windowMinutes) || windowMinutes < 5 || windowMinutes > 1440) return refuse('authorize', target, 'window_invalid');
    const { at, error } = resolveSchedule(schedule);
    if (error) return refuse('authorize', target, error);
    const key = idempotencyKey(campaignId, platform), row = await store.load(key);
    if (row && !REPLACEABLE.includes(row.state)) return refuse('authorize', target, `already_${row.state}`);
    const composed = await live(campaignId, platform);
    if (composed.errors) return refuse('authorize', target, composed.errors.join(','));
    if (composed.contentDigest !== contentDigest) return refuse('authorize', target, 'content_changed_since_shown');
    if (at <= time()) return refuse('authorize', target, 'schedule_in_the_past');
    const authorization = { nonce: randomUUID(), administrator, campaignId, platform, contentDigest, scheduledAt: at, expiresAt: at + windowMinutes * 60000 };
    const id = authorizationId(authorization);
    const entry = report('authorize', 'scheduled', target, { authorizationId: id, contentDigest, scheduledFor: iso(at), expiresAt: iso(authorization.expiresAt) });
    // Replaces an earlier unsent authorization, so a reschedule can never run at both times.
    if (!(await store.commit(key, row?.version ?? 0, { state: 'scheduled', authorizationId: id, authorization, attempts: 0 }, entry))) return refuse('authorize', target, 'changed_by_someone_else');
    return entry;
  }

  async function withdraw({ administrator, campaignId, platform }) {
    const target = { campaignId, platform };
    const bad = targetError(target) || await administratorError(administrator);
    if (bad) return refuse('withdraw', target, bad);
    const key = idempotencyKey(campaignId, platform), row = await store.load(key);
    if (!row || !['scheduled', 'retry_wait'].includes(row.state)) return refuse('withdraw', target, 'nothing_to_withdraw');
    const entry = report('withdraw', 'withdrawn', target, { authorizationId: row.authorizationId });
    return (await store.commit(key, row.version, { ...row, state: 'withdrawn' }, entry)) ? entry : refuse('withdraw', target, 'changed_by_someone_else');
  }

  // Records what an administrator found after checking the platform by hand for an unconfirmed attempt.
  // Both answers are final: neither allows another send, because the person could be mistaken.
  async function resolve({ administrator, campaignId, platform, authorizationId: id, finding }) {
    const target = { campaignId, platform };
    const bad = targetError(target) || await administratorError(administrator);
    if (bad) return refuse('resolve', target, bad);
    if (finding !== 'found' && finding !== 'not_found') return refuse('resolve', target, 'finding_invalid');
    const state = `closed_${finding}`;
    const key = idempotencyKey(campaignId, platform), row = await store.load(key);
    if (row?.state !== 'needs_review' || row.authorizationId !== id) return refuse('resolve', target, 'nothing_to_resolve');
    const entry = report('resolve', state, target, { authorizationId: id, contentDigest: row.authorization.contentDigest, attempt: row.attempts });
    return (await store.commit(key, row.version, { ...row, state }, entry)) ? entry : refuse('resolve', target, 'changed_by_someone_else');
  }

  // One explicit attempt. simulate picks the pretend platform reply for this attempt.
  async function run({ campaignId, platform, authorizationId: id, simulate = 'accepted' }) {
    const target = { campaignId, platform };
    const bad = targetError(target);
    if (bad) return refuse('run', target, bad);
    if (!REPLIES.includes(simulate)) return refuse('run', target, 'simulation_invalid');
    const key = idempotencyKey(campaignId, platform), row = await store.load(key);
    if (!row) return refuse('run', target, 'authorization_missing');
    if (row.authorizationId !== id) return refuse('run', target, 'authorization_not_current');
    const a = row.authorization;
    const about = { authorizationId: id, contentDigest: a.contentDigest, attempt: row.attempts };
    if (authorizationId(a) !== id || a.campaignId !== campaignId || a.platform !== platform) return refuse('run', target, 'authorization_altered');
    const settle = async (from, state, extra, outcome, detail) => {
      const entry = report('run', outcome, target, { ...about, ...detail });
      if (await store.commit(key, from, { ...row, ...extra, state }, entry)) return entry;
      return refuse('run', target, 'busy', about);
    };
    const end = (state, reason) => settle(row.version, state, {}, 'refused', { reason });

    let now = time();
    if (row.state === 'simulated') return refuse('run', target, 'already_simulated', about);
    if (row.state === 'needs_review') return refuse('run', target, 'earlier_attempt_unconfirmed', about);
    if (row.state === 'sending') {
      if (now - row.startedAt < LEASE_MS) return refuse('run', target, 'busy', about);
      // The runner stopped mid-attempt. It may have reached the platform, so it is never sent again.
      return settle(row.version, 'needs_review', {}, 'needs_review', { reason: 'earlier_attempt_unconfirmed' });
    }
    if (!['scheduled', 'retry_wait'].includes(row.state)) return refuse('run', target, `authorization_${row.state}`, about);
    if (now < a.scheduledAt) return refuse('run', target, 'not_due', { ...about, scheduledFor: iso(a.scheduledAt) });
    if (now >= a.expiresAt) return end('expired', 'authorization_expired');
    if (row.state === 'retry_wait' && now < row.retryAt) return refuse('run', target, 'retry_not_due', { ...about, retryAt: iso(row.retryAt) });

    // Rechecked now, not only when scheduled. A definite no ends the authorization; an unanswered check does not.
    const administrator = await administratorError(a.administrator);
    if (administrator === 'administrator_check_unavailable') return refuse('run', target, administrator, about);
    if (administrator) return end('void', 'administrator_no_longer_authorized');
    const composed = await live(campaignId, platform);
    if (composed.errors?.includes('status_unavailable')) return refuse('run', target, 'status_unavailable', about);
    if (composed.errors) return end('void', composed.errors.join(','));
    if (composed.contentDigest !== a.contentDigest) return end('void', 'content_changed_since_authorized');
    // The checks took time.
    now = time();
    if (now >= a.expiresAt) return end('expired', 'authorization_expired');

    // Claim first. A withdrawal, reschedule or second runner since the load above makes this fail.
    const attempts = row.attempts + 1;
    about.attempt = attempts;
    const claim = report('run', 'attempt_started', target, about);
    if (!(await store.commit(key, row.version, { ...row, state: 'sending', attempts, startedAt: now }, claim))) return refuse('run', target, 'busy', about);
    const claimed = row.version + 1;

    let reply;
    try { reply = adapterFor(platform).simulate(composed.payload, key, simulate); } catch { /* no reply: outcome unknown */ }
    if (reply?.status === 'accepted') return settle(claimed, 'simulated', { attempts }, 'simulated', { simulationId: reply.simulationId });
    if (reply?.status === 'refused') return settle(claimed, 'refused_by_platform', { attempts }, 'failed', { reason: 'refused_by_platform' });
    // Only an explicit "not accepted, try later" may be retried.
    if (reply?.status === 'try_later') {
      if (attempts >= MAX_ATTEMPTS) return settle(claimed, 'refused_by_platform', { attempts }, 'failed', { reason: 'attempts_exhausted' });
      const retryAt = time() + BASE_DELAY_MS * 2 ** (attempts - 1);
      return settle(claimed, 'retry_wait', { attempts, retryAt }, 'retry_scheduled', { retryAt: iso(retryAt) });
    }
    return settle(claimed, 'needs_review', { attempts }, 'needs_review', { reason: 'reply_missing' });
  }

  return Object.freeze({ preview, authorize, withdraw, resolve, run });
}

module.exports = { NOTICE, createDryRun, memoryStore, idempotencyKey };
