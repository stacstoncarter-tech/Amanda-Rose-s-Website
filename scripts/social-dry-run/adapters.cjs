'use strict';
// Adapter interface: { platform, mode, simulate(payload, idempotencyKey, reply) }.
//   accepted   the platform confirmed it        try_later  definitely not accepted, may be retried
//   refused    definitely and finally refused   no reply   throws: nobody knows whether it was accepted
// These are the only adapters, they are pure functions, and there is no way to register another.
const PLATFORMS = require('./platforms.cjs');
const REPLIES = Object.freeze(['accepted', 'try_later', 'refused', 'lost_reply']);

const ADAPTERS = Object.freeze(Object.fromEntries(Object.keys(PLATFORMS).map(platform => [platform, Object.freeze({
  platform,
  mode: 'dry-run',
  simulate(payload, key, reply) {
    if (payload.platform !== platform) throw new Error('Payload is for another platform');
    if (reply === 'accepted') return { status: 'accepted', simulationId: `dryrun-${platform}-${key.slice(0, 12)}` };
    if (reply === 'try_later' || reply === 'refused') return { status: reply };
    throw new Error('Simulated lost reply');
  }
})])));

module.exports = { REPLIES, adapterFor: platform => ADAPTERS[platform] };
