'use strict';
// A local stand-in for Meta's Graph API and for Supabase Storage and RPC. It is written from Meta's published
// documentation, so passing here does not prove that the real service behaves the same. Never contacts either.
const http = require('node:http');
const { createHash } = require('node:crypto');
const TOKENS = { instagram: 'QA-INSTAGRAM-TOKEN-VALUE', facebook: 'QA-FACEBOOK-TOKEN-VALUE' }, SECRET = 'qa-sender-secret-qa-sender-secret-qa';
const IG = '17840000000000001', PAGE = '100000000000001';
// The smallest bytes with a valid JPEG frame header of the given size.
const jpeg = (width, height, fill = 0) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, fill, 0, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);
const md5 = bytes => createHash('md5').update(bytes).digest('hex');

// rpc(name, body) answers the database calls. faults: [{ match: 'POST /…/media_publish', times, act }], where act is
// 'drop' (no processing, no answer), 'lose' (processed, no answer), 'garble' (processed, 502 page) or { status, error }.
async function standin(rpc) {
  const s = { posts: new Map(), containers: new Map(), images: new Map(), calls: [], faults: [], next: 1800000000000001, containerStates: [], mangle: text => text };
  const graph = (method, path, query, body, token) => {
    const need = (p, ok) => { if (token !== TOKENS[p]) throw { status: 401, error: { code: 190, message: `Bad token ${token}` } }; if (!ok) throw { status: 400, error: { code: 100, message: 'Invalid parameter' } }; };
    const fetchable = url => s.images.has(decodeURIComponent(String(url).split('/').pop()));
    if (method === 'POST' && path === `/${IG}/media`) { need('instagram', fetchable(body.image_url) && body.caption && body.is_paid_partnership === true); const id = String(s.next++); s.containers.set(id, { ...body }); return { id }; }
    if (method === 'GET' && s.containers.has(path.slice(1))) { need('instagram', true); return { id: path.slice(1), status_code: s.containerStates.shift() || 'FINISHED' }; }
    if (method === 'POST' && path === `/${IG}/media_publish`) { need('instagram', s.containers.has(body.creation_id)); const id = String(s.next++); s.posts.set(id, { platform: 'instagram', text: s.containers.get(body.creation_id).caption, ...s.containers.get(body.creation_id) }); return { id }; }
    if (method === 'GET' && path === `/${PAGE}`) { need('facebook', true); return { id: s.page || PAGE }; }
    if (method === 'POST' && path === `/${PAGE}/photos`) { need('facebook', fetchable(body.url) && body.message && body.published === true); const id = `${PAGE}_${s.next++}`; s.posts.set(id, { platform: 'facebook', text: body.message, ...body }); return { id: String(s.next++), post_id: id }; }
    const post = s.posts.get(path.slice(1));
    if (!post) throw { status: 400, error: { code: 100, error_subcode: 33, message: 'Unsupported request. Object does not exist' } };
    need(post.platform, true);
    if (method === 'DELETE') { s.posts.delete(path.slice(1)); return { success: true }; }
    return post.platform === 'instagram' ? { id: path.slice(1), caption: s.mangle(post.text), permalink: 'https://www.instagram.com/p/QA/', owner: { id: IG } } : { id: path.slice(1), message: s.mangle(post.text), permalink_url: 'https://www.facebook.com/QA/posts/1', is_published: true, from: { id: PAGE } };
  };
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://localhost'), send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (url.pathname.startsWith('/storage/v1/object/public/rose-campaign-public/')) { const image = s.images.get(decodeURIComponent(url.pathname.split('/').pop())); return image ? res.end(image) : send(400, { message: 'not found' }); }
    if (url.pathname.startsWith('/rest/v1/rpc/rose_social_')) {
      if (req.headers.apikey !== 'QA-SERVICE-KEY') return send(401, {});
      try { return send(200, await rpc(url.pathname.split('rose_social_')[1], JSON.parse(raw || '{}'))); } catch (e) { return e.drop ? res.destroy() : send(500, { message: e.message }); }
    }
    const path = url.pathname.replace('/graph', ''), key = `${req.method} ${path}`, body = raw ? JSON.parse(raw) : {};
    s.calls.push({ key, url: req.url, body });
    const fault = s.faults.find(f => f.match.test(key) && (f.times ?? 1) > 0);
    if (fault) { fault.times = (fault.times ?? 1) - 1; if (fault.act === 'drop') return res.destroy(); if (typeof fault.act === 'object') return send(fault.act.status, { error: { message: 'secret detail from Meta', ...fault.act.error } }); }
    let status = 200, value;
    try { value = graph(req.method, path, url.searchParams, body, (req.headers.authorization || '').replace('Bearer ', '')); } catch (e) { if (!e.error) throw e; status = e.status; value = { error: e.error }; }
    if (fault?.act === 'lose') return res.destroy();
    if (fault?.act === 'garble') { res.writeHead(502, { 'content-type': 'text/html' }); return res.end('<html>Bad gateway</html>'); }
    if (fault?.act === 'empty') return send(200, {});
    send(status, value);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  s.close = () => { server.closeAllConnections(); server.close(); };
  s.env = { SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: 'QA-SERVICE-KEY', SOCIAL_SENDER_SECRET: SECRET, META_INSTAGRAM_TOKEN: TOKENS.instagram, META_FACEBOOK_PAGE_TOKEN: TOKENS.facebook };
  s.options = { graph: `${base}/graph`, wait: async () => {} };
  s.published = () => s.calls.filter(c => /media_publish|\/photos$/.test(c.key)).length;
  return s;
}
module.exports = { standin, jpeg, md5, IG, PAGE, TOKENS, SECRET };
