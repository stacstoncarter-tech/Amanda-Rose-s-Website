// Sends approved posts to Instagram and Facebook, checks them, and removes them when an administrator asks.
// The database decides what may be sent and when; this file only carries it out. See SOCIAL_PUBLISHING.md.
//
// NEVER TWICE: the one request that makes a post public is made only after rose_social_begin says yes, which it
// does once per approval. After that request nothing here tries again. Only a clear refusal counts as "not posted";
// silence, a server error or anything unrecognised is reported as unknown and a person looks.
//
// SECRETS: tokens come only from the function's own secrets, travel only in the Authorization header to GRAPH, and are
// never logged, returned or stored. Meta's messages are not kept either, only their numeric codes.
import { createHash, timingSafeEqual } from 'node:crypto';

export const GRAPH = 'https://graph.facebook.com/v27.0';
const TOKENS = { instagram: 'META_INSTAGRAM_TOKEN', facebook: 'META_FACEBOOK_PAGE_TOKEN' };
// One post takes at most about two minutes, and new work starts only in the first 25 seconds, so a run ends within
// the 150 seconds a free Supabase function may last. A run that is stopped anyway ends as needs_review.
const BUDGET_MS = 25000, READ_MS = 8000, SEND_MS = 45000, MAX_JOBS = 20;

class Problem extends Error {
  // kind: 'retry' and 'stop' mean certainly not posted; 'unknown' means nobody can say.
  constructor(kind, code) { super(code); this.kind = kind; this.code = code; }
}
const sha = text => createHash('sha256').update(text).digest();
const code = error => `meta_${Number.isInteger(error?.code) ? error.code : 'x'}${Number.isInteger(error?.error_subcode) ? '_' + error.error_subcode : ''}`;
// Rate limits, and Meta's own "temporary" answers.
const temporary = error => [1, 2, 4, 17, 32, 341, 368, 613].includes(error?.code) || error?.is_transient === true;
// Errors that say the request itself was refused: permission, login, invalid parameter or content policy.
const refusal = (status, error) => status >= 400 && status < 500 && !temporary(error) && (error?.code === 10 || error?.code === 100 || error?.code === 190 || (error?.code >= 200 && error?.code < 300));

// Width and height from a JPEG's frame header, or null.
export function jpegSize(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < bytes.length;) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: bytes[i + 5] * 256 + bytes[i + 6], width: bytes[i + 7] * 256 + bytes[i + 8] };
    if (marker === 0xda || marker === 0xd9) return null;
    i += 2 + bytes[i + 2] * 256 + bytes[i + 3];
  }
  return null;
}
// Line endings and outer spaces may be stored differently; anything else is a real difference.
const same = (a, b) => typeof a === 'string' && a.replace(/\r\n?/g, '\n').normalize('NFC').trim() === b.normalize('NFC').trim();

function createGraph({ fetch, graph, token }) {
  return async (method, path, params = {}, limit = READ_MS) => {
    const url = new URL(graph + path), send = method === 'POST';
    if (!send) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let response, data;
    try {
      response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(limit),
        headers: { Authorization: `Bearer ${token}`, ...(send ? { 'Content-Type': 'application/json' } : {}) }, ...(send ? { body: JSON.stringify(params) } : {}) });
      data = await response.json();
    } catch { throw Object.assign(new Error('no_answer'), { answer: null }); }
    if (!response.ok || data?.error || !data || typeof data !== 'object') throw Object.assign(new Error('refused'), { answer: { status: response.status, error: data?.error } });
    return data;
  };
}
// Before the public request: every failure is certainly "not posted", so it may be retried when it looks temporary.
const early = e => { throw e instanceof Problem ? e : !e.answer || e.answer.status >= 500 || temporary(e.answer.error) ? new Problem('retry', e.answer ? code(e.answer.error) : 'no_answer') : new Problem('stop', code(e.answer.error)); };
const late = e => { throw e.answer && refusal(e.answer.status, e.answer.error) ? new Problem('refused', code(e.answer.error)) : new Problem('unknown', e.answer ? code(e.answer.error) : 'no_answer'); };

// Each adapter: prepare (nothing public) -> publish (the one public request, returns the post ID) -> read -> remove.
const adapters = {
  instagram: {
    async prepare(api, job, imageUrl, wait) {
      const made = await api('POST', `/${job.account}/media`, { image_url: imageUrl, caption: job.body, alt_text: job.alt_text,
        // Meta treats commission links as branded content; this adds its label without naming a partner.
        is_paid_partnership: true, ...(job.image_type === 'ai' ? { is_ai_generated: true } : {}) });
      if (!/^\d+$/.test(made.id || '')) throw new Problem('retry', 'container_missing');
      for (let i = 0; i < 4; i++) {
        const { status_code: status } = await api('GET', `/${made.id}`, { fields: 'status_code' });
        if (status === 'FINISHED') return made.id;
        if (status !== 'IN_PROGRESS') throw new Problem('stop', 'container_refused');
        await wait(5000);
      }
      throw new Problem('retry', 'container_slow');
    },
    publish: async (api, job, container) => (await api('POST', `/${job.account}/media_publish`, { creation_id: container }, SEND_MS)).id,
    async read(api, job) {
      const post = await api('GET', `/${job.remote_id}`, { fields: 'caption,permalink,owner' });
      return { ok: same(post.caption, job.body) && post.owner?.id === job.account, permalink: post.permalink };
    }
  },
  facebook: {
    // Facebook needs no preparation; reading the Page proves the token still belongs to it.
    async prepare(api, job) { if ((await api('GET', `/${job.account}`, { fields: 'id' })).id !== job.account) throw new Problem('stop', 'wrong_account'); return null; },
    publish: async (api, job, _container, imageUrl) => (await api('POST', `/${job.account}/photos`, { url: imageUrl, message: job.body, alt_text_custom: job.alt_text, published: true }, SEND_MS)).post_id,
    async read(api, job) {
      const post = await api('GET', `/${job.remote_id}`, { fields: 'message,permalink_url,is_published,from' });
      return { ok: same(post.message, job.body) && post.is_published === true && post.from?.id === job.account, permalink: post.permalink_url };
    }
  }
};

export async function runSender({ env, fetch, graph = GRAPH, wait = ms => new Promise(r => setTimeout(r, ms)), now = Date.now }) {
  const base = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY, started = now(), done = [];
  const rpc = async (name, body = {}) => {
    const r = await fetch(`${base}/rest/v1/rpc/rose_social_${name}`, { method: 'POST', signal: AbortSignal.timeout(READ_MS),
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`database_${name}_${r.status}`);
    return r.status === 204 ? null : r.json();
  };
  // The answer to a finished request must not be lost to a brief database outage.
  const report = async (job, result, detail, remote) => {
    for (let i = 0; ; i++) try { return await rpc('report', { p_post: job.post, p_claim: job.claim, p_result: result, p_code: detail ?? null, p_remote: remote ?? null }); }
    catch (e) { if (i === 3) throw e; await wait(2000); }
  };
  const image = async job => {
    const url = `${base}/storage/v1/object/public/rose-campaign-public/${encodeURIComponent(job.image_path)}`;
    let bytes;
    try { const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(READ_MS) }); if (!r.ok) throw 0; bytes = new Uint8Array(await r.arrayBuffer()); } catch { throw new Problem('retry', 'image_unreachable'); }
    if (bytes.length !== job.image_size || createHash('md5').update(bytes).digest('hex') !== job.image_md5) throw new Problem('stop', 'image_changed');
    if (job.platform === 'instagram') {
      const size = jpegSize(bytes), ratio = size && size.width / size.height;
      if (!size) throw new Problem('stop', 'image_not_jpeg');
      if (!(ratio >= 0.8 && ratio <= 1.91)) throw new Problem('stop', 'image_shape');
    }
    return url;
  };
  const post = async (job, api, adapter) => {
    let imageUrl, container;
    try { imageUrl = await image(job); container = await adapter.prepare(api, job, imageUrl, wait).catch(early); }
    catch (e) { if (!(e instanceof Problem)) throw e; return report(job, e.kind, e.code); }
    // A lost answer here leaves the post unsent: the database may say "sending", which a person then checks.
    if (await rpc('begin', { p_post: job.post, p_claim: job.claim, p_container: container }) !== true) return 'not_sent';
    let remote;
    try { remote = await adapter.publish(api, job, container, imageUrl).catch(late); }
    catch (e) { return report(job, e instanceof Problem ? e.kind : 'unknown', e instanceof Problem ? e.code : 'no_answer'); }
    return report(job, 'sent', null, String(remote ?? ''));
  };

  await rpc('sweep');
  while (done.length < MAX_JOBS && now() - started < BUDGET_MS) {
    const job = await rpc('next');
    if (!job) break;
    if (job.kind === 'again') { done.push('again'); continue; }
    const token = env[TOKENS[job.platform]], adapter = adapters[job.platform], api = createGraph({ fetch, graph, token });
    if (job.kind === 'post') done.push(`post:${token ? await post(job, api, adapter) : await report(job, 'stop', 'token_missing')}`);
    else if (job.kind === 'readback') {
      let found = null;
      if (token) try { found = await adapter.read(api, job); } catch { /* tried again later, then shown as unreadable */ }
      await rpc('readback', { p_post: job.post, p_result: !found ? 'unreadable' : found.ok ? 'matched' : 'different', p_permalink: found?.permalink ?? null });
      done.push('readback');
    } else if (job.kind === 'remove') {
      let detail = token ? null : 'token_missing';
      if (token) try { if ((await api('DELETE', `/${job.remote_id}`, {}, SEND_MS)).success !== true) detail = 'not_confirmed'; } catch (e) { detail = e.answer ? code(e.answer.error) : 'no_answer'; }
      done.push(`remove:${await report(job, detail ? 'by_hand' : 'removed', detail)}`);
    } else break;
  }
  return done;
}

// Only the scheduled job knows SOCIAL_SENDER_SECRET. Without it, or without any setup, nothing runs.
export async function handle(request, env, options = {}) {
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const secret = env.SOCIAL_SENDER_SECRET || '';
  if (request.method !== 'POST' || secret.length < 32 || !timingSafeEqual(sha(request.headers.get('x-social-secret') || ''), sha(secret))) return reply(404, { error: 'Not found' });
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return reply(500, { error: 'Not configured' });
  try { return reply(200, { done: await runSender({ env, fetch: globalThis.fetch, ...options }) }); }
  catch (e) { return reply(500, { error: /^database_[a-z]+_\d+$/.test(e?.message) ? e.message : 'failed' }); }
}
