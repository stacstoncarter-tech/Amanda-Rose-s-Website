'use strict';
// Dry-run social publication workflow. No network, credentials, timers or database.
// Nothing on the website loads this file. Only adapters declaring mode 'dry-run' are accepted.
const { createHash } = require('node:crypto');

const PLATFORMS = ['instagram', 'facebook', 'pinterest', 'tiktok'];
const DEFAULTS = { maxAttempts: 3, baseDelayMs: 60000, leaseMs: 300000, maxLatenessMs: 6 * 3600000 };
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const time = value => (typeof value === 'string' && ISO.test(value) ? Date.parse(value) : NaN);
const text = value => typeof value === 'string' && value.trim().length > 0;

// Everything an approval covers. A change to any of these needs a new approval.
function fingerprint(job) {
  return sha([job.campaignId, job.platform, job.account, job.caption, job.disclosure,
    job.generatedImageDisclosure ?? null, job.digitallyGenerated, job.artworkSha256, job.link, job.scheduledFor]);
}
// One post per campaign, platform and account. Edits and reschedules do not create a new key.
const idempotencyKey = job => sha([job.campaignId, job.platform, job.account]);

function validate(job) {
  const errors = [];
  if (!job || typeof job !== 'object') return ['job_missing'];
  if (!text(job.campaignId)) errors.push('campaign_missing');
  if (!PLATFORMS.includes(job.platform)) errors.push('platform_unsupported');
  if (!text(job.account)) errors.push('account_missing');
  if (!text(job.caption)) errors.push('caption_missing');
  if (!/^[0-9a-f]{64}$/.test(job.artworkSha256 || '')) errors.push('artwork_hash_invalid');
  let url;
  try { url = new URL(job.link); } catch { /* handled below */ }
  if (!url || url.protocol !== 'https:' || url.username || url.password) errors.push('link_invalid');
  // Disclosures must open the caption so a platform cannot fold them out of view.
  const caption = String(job.caption || '');
  if (!text(job.disclosure) || !/\b(commission|affiliate|paid|sponsored)\b|#ad\b/i.test(job.disclosure)) errors.push('disclosure_missing');
  else if (!caption.startsWith(job.disclosure)) errors.push('disclosure_not_first');
  if (typeof job.digitallyGenerated !== 'boolean') errors.push('generation_status_unknown');
  else if (job.digitallyGenerated && (!text(job.generatedImageDisclosure) || !caption.includes(job.generatedImageDisclosure))) errors.push('generated_image_disclosure_missing');
  if (Number.isNaN(time(job.scheduledFor))) errors.push('schedule_invalid');
  return errors;
}

function authorizationError(job, approval, now) {
  if (!approval) return 'approval_missing';
  if (approval.decision !== 'approved') return 'approval_not_granted';
  if (!text(approval.approvedBy)) return 'approver_missing';
  if (approval.fingerprint !== fingerprint(job)) return 'approval_does_not_match_content';
  const from = time(approval.approvedAt), until = time(approval.expiresAt);
  if (Number.isNaN(from) || Number.isNaN(until) || from > now) return 'approval_time_invalid';
  if (now >= until) return 'approval_expired';
  return null;
}

// Single-process journal. A real store must make compareAndSet atomic across processes.
function memoryStore() {
  const rows = new Map(), audit = [];
  return {
    async get(key) { return rows.has(key) ? structuredClone(rows.get(key)) : null; },
    async compareAndSet(key, version, next) {
      if ((rows.get(key)?.version ?? 0) !== version) return false;
      rows.set(key, structuredClone({ ...next, version: version + 1 }));
      return true;
    },
    async append(entry) { audit.push(Object.freeze({ ...entry })); },
    async audit() { return [...audit]; }
  };
}

// Deterministic stand-in for a platform. script entries: 'ok', 'retryable', 'rejected', 'lost_reply', 'timeout'.
function dryRunAdapter(platform, { script = [], canLookup = true } = {}) {
  const posts = new Map(), calls = [];
  const adapter = {
    platform, mode: 'dry-run', posts, calls,
    async publish(request, key) {
      calls.push({ key, request: structuredClone(request) });
      const step = script.shift() || 'ok';
      if (step === 'retryable') return { status: 'retryable', code: 'rate_limited' };
      if (step === 'rejected') return { status: 'rejected', code: 'content_refused' };
      if (step === 'timeout') throw new Error('simulated timeout');
      if (!posts.has(key)) posts.set(key, `dryrun-${platform}-${key.slice(0, 12)}`);
      if (step === 'lost_reply') throw new Error('simulated lost reply');
      return { status: 'published', postId: posts.get(key) };
    }
  };
  if (canLookup) adapter.lookup = async key => (posts.has(key) ? { status: 'published', postId: posts.get(key) } : { status: 'absent' });
  return adapter;
}

/**
 * One explicit attempt. The caller decides when to call again.
 * checkReleasable(job) must re-read the publication gate and return true only when still releasable.
 */
async function runOnce({ job, approval, adapter, store, checkReleasable, clock = Date.now, options = {} }) {
  const settings = { ...DEFAULTS, ...options };
  const now = clock();
  const errors = validate(job);
  const key = errors.length ? null : idempotencyKey(job);
  const print = errors.length ? null : fingerprint(job);

  const done = async (outcome, extra = {}) => {
    const result = { outcome, dryRun: true, key, ...extra };
    await store.append({ at: new Date(now).toISOString(), campaignId: job?.campaignId ?? null,
      platform: job?.platform ?? null, fingerprint: print, approvedBy: approval?.approvedBy ?? null, ...result });
    return result;
  };

  if (errors.length) return done('refused', { reason: errors.join(',') });
  if (!adapter || adapter.mode !== 'dry-run' || adapter.platform !== job.platform) return done('refused', { reason: 'adapter_not_dry_run_for_platform' });

  const row = await store.get(key);
  if (row) {
    if (row.fingerprint !== print) return done('refused', { reason: 'different_content_already_recorded' });
    if (row.state === 'published') return done('duplicate', { postId: row.postId });
    if (row.state === 'failed') return done('failed', { reason: row.reason });
    if (row.state === 'in_flight' && now < row.leaseUntil) return done('busy');
    if (row.state === 'retry_wait' && now < row.retryAt) return done('waiting', { retryAt: new Date(row.retryAt).toISOString() });
  }

  const version = row?.version ?? 0;
  const save = (state, extra, from) => store.compareAndSet(key, from, { state, fingerprint: print, attempts: row?.attempts ?? 0, ...extra });
  const settle = async (state, extra, from, outcome, detail) =>
    (await save(state, extra, from)) ? done(outcome, detail) : done('busy');

  // An earlier attempt may have reached the platform. Find out before doing anything else.
  // This runs even if the approval has lapsed, because it only records what already happened.
  if (row && (row.state === 'in_flight' || row.state === 'unknown')) {
    let found;
    if (adapter.lookup) { try { found = await adapter.lookup(key); } catch { /* stays unknown */ } }
    if (found?.status === 'published') return settle('published', { postId: found.postId }, version, 'published', { postId: found.postId, reconciled: true });
    if (found?.status !== 'absent') return settle('unknown', {}, version, 'needs_review', { reason: 'earlier_attempt_unconfirmed' });
  }

  if (now < time(job.scheduledFor)) return done('not_due');
  if (now - time(job.scheduledFor) > settings.maxLatenessMs) return done('refused', { reason: 'schedule_window_missed' });
  const denied = authorizationError(job, approval, now);
  if (denied) return done('refused', { reason: denied });
  let releasable = false;
  try { releasable = (await checkReleasable(job)) === true; } catch { /* fail closed */ }
  if (!releasable) return done('refused', { reason: 'not_releasable' });

  const attempts = (row?.attempts ?? 0) + 1;
  if (attempts > settings.maxAttempts) return settle('failed', { reason: 'attempts_exhausted' }, version, 'failed', { reason: 'attempts_exhausted' });
  // Claim before calling out, so a second runner cannot send the same post.
  if (!(await save('in_flight', { attempts, leaseUntil: now + settings.leaseMs }, version))) return done('busy');
  const claimed = version + 1;

  const request = { account: job.account, caption: job.caption, link: job.link, artworkSha256: job.artworkSha256 };
  let reply;
  try { reply = await adapter.publish(request, key); } catch { /* treated as unknown */ }

  if (reply?.status === 'published' && text(reply.postId)) return settle('published', { attempts, postId: reply.postId }, claimed, 'published', { postId: reply.postId, attempts });
  if (reply?.status === 'rejected') return settle('failed', { attempts, reason: reply.code || 'rejected' }, claimed, 'failed', { reason: reply.code || 'rejected', attempts });
  if (reply?.status === 'retryable') {
    if (attempts >= settings.maxAttempts) return settle('failed', { attempts, reason: 'attempts_exhausted' }, claimed, 'failed', { reason: 'attempts_exhausted', attempts });
    const retryAt = now + settings.baseDelayMs * 2 ** (attempts - 1);
    return settle('retry_wait', { attempts, retryAt }, claimed, 'waiting', { retryAt: new Date(retryAt).toISOString(), attempts });
  }
  return settle('unknown', { attempts }, claimed, 'needs_review', { reason: 'reply_missing_or_unrecognised', attempts });
}

module.exports = { PLATFORMS, fingerprint, idempotencyKey, validate, memoryStore, dryRunAdapter, runOnce };
