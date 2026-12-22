'use strict';
// Wall-clock time in a named zone -> one exact instant. Never guesses across a daylight-saving change.
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const DAY = 86400000;

function wallClock(formatter, instant) {
  const p = Object.fromEntries(formatter.formatToParts(instant).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

// schedule: { local: '2030-03-10T09:00', timeZone: 'America/New_York', occurrence?: 'first' | 'second' }
// Returns { at } in milliseconds, or { error }.
function resolveSchedule(schedule) {
  const match = LOCAL.exec(schedule?.local ?? '');
  if (!match) return { error: 'schedule_invalid' };
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  // Date.UTC rolls 30 February into March; refuse instead.
  if (year < 2000 || new Date(wanted).toISOString().slice(0, 16) !== schedule.local) return { error: 'schedule_invalid' };
  // Region names only: 'EST' and '+05:00' ignore daylight saving, and Etc/GMT+5 means the opposite of what it says.
  const zone = schedule.timeZone;
  if (typeof zone !== 'string' || !(zone === 'UTC' || (/^[A-Za-z_]+\/[A-Za-z_\/+-]+$/.test(zone) && !/^etc\//i.test(zone)))) return { error: 'time_zone_invalid' };
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric',
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch { return { error: 'time_zone_invalid' }; }
  const offsets = [wanted - DAY, wanted + DAY].map(t => wallClock(formatter, t) - t);
  const instants = [...new Set(offsets.map(offset => wanted - offset))]
    .filter(t => wallClock(formatter, t) === wanted).sort((a, b) => a - b);
  if (!instants.length) return { error: 'schedule_time_skipped_by_clock_change' };
  if (instants.length === 1) return { at: instants[0] };
  if (schedule.occurrence === 'first') return { at: instants[0] };
  if (schedule.occurrence === 'second') return { at: instants[1] };
  return { error: 'schedule_time_happens_twice' };
}
module.exports = { resolveSchedule };
