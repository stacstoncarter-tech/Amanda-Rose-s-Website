'use strict';
// Loaded only by "image-live.sh --rehearse": sends the worker's Cloudflare call to the local stand-in instead.
const real=globalThis.fetch;globalThis.fetch=(url,options)=>{const u=new URL(url);return real(u.origin==='https://api.cloudflare.com'?new URL(u.pathname,process.env.REHEARSAL_URL):u,options)};
