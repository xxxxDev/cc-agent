// When each account uses CC Agent, and how much: times and counts only, never what was written.
// Kept here, in one small private file, is when an account had a page on screen and in use, as
// {start, end}, for KEEP_DAYS days; the pages say so over the live socket (liveUpdates.js), so it
// is an indication, not proof. Only while an admin has switched it on (keep); off, nothing is
// noted and nothing kept is left. What each agent did is counted from its conversation when
// asked and stored nowhere.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { writeDurablePrivateFile } = require('./services/privateFiles');

const DAY_MS = 86400_000, KEEP_DAYS = 31, RANGES = [7, 14, 30];
// A page away for less than this (a phone locking, a reload) goes on with the same time.
const JOIN_MS = 75_000;
// How often a time that goes on is written down. A gap of twice that is this computer asleep, or
// the service down, and is not counted.
const CHECK_MS = 5 * 60_000, WRITE_MS = 2000, TIMES_MAX = 5000;
const iso = (t) => new Date(t).toISOString();

function create({ file, kept, now = () => Date.now(), every = setInterval, later = setTimeout }) {
  const users = new Map(), pages = new Map(), purged = new Set(); // account → times; page → account; accounts deleted for good
  // Where a file that could not be read whole is set aside; it goes as the times in it would.
  const aside = path.join(path.dirname(file), `${path.basename(file, '.json')}.broken.json`);
  let since = iso(now()), pending = null, on = kept === true, turns = 0;
  // Copies left by a stop in the middle of a write: they hold times too.
  const copies = () => { try { return fs.readdirSync(path.dirname(file)).filter((n) => n.startsWith(`${path.basename(file)}.`) && n.endsWith('.tmp')).map((n) => path.join(path.dirname(file), n)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
  const remove = (files) => { for (const f of files) fs.rmSync(f, { force: true }); };
  try { remove(copies()); } catch (e) { console.error('usage times, copies not deleted:', e.message); }
  // A file that cannot be read, or parts of it, are left out: it must not stop the service. It
  // is set aside first, so the next write does not take what it still held; while it cannot be,
  // nothing is written.
  let stuck = false;
  if (on) {
    let whole = true;
    try {
      const read = JSON.parse(fs.readFileSync(file, 'utf8')), ok = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));
      if (ok(read?.since)) since = read.since; else whole = false;
      if (!read?.users || typeof read.users !== 'object' || Array.isArray(read.users)) whole = false;
      else for (const [owner, list] of Object.entries(read.users)) {
        const good = (Array.isArray(list) ? list : []).filter((x) => ok(x?.start) && ok(x?.end) && x.start <= x.end).map(({ start, end }) => ({ start, end }));
        if (!Array.isArray(list) || good.length < list.length) whole = false;
        users.set(owner, good);
      }
    } catch (e) { if (e.code !== 'ENOENT') { whole = false; console.error('usage times not read:', e.message); } }
    if (!whole) try { fs.renameSync(file, aside); console.error('usage times set aside:', aside); } catch (e) { stuck = true; console.error('usage times not set aside, so not written:', e.message); }
  }

  // Older than KEEP_DAYS goes, and what a clock far ahead left; whether anything did. A file
  // nothing is written to (set aside, not read, or left while nobody knows whether to record:
  // the setting lost) goes by its own age.
  function prune() {
    const cut = iso(now() - KEEP_DAYS * DAY_MS), ahead = iso(now() + KEEP_DAYS * DAY_MS);
    for (const f of on && !stuck ? [aside] : [aside, file]) try { if (fs.statSync(f).mtimeMs < Date.parse(cut)) { fs.rmSync(f); if (f === file) stuck = false; } } catch { /* none */ }
    let gone = false;
    for (const [owner, list] of users) {
      const kept = list.filter((x) => x.end >= cut && x.end <= ahead).slice(-TIMES_MAX);
      gone ||= kept.length < list.length;
      if (kept.length) users.set(owner, kept); else users.delete(owner);
    }
    return gone;
  }
  function save() {
    if (pending) { clearTimeout(pending); pending = null; }
    prune();
    if (!on || stuck) return;
    writeDurablePrivateFile(file, Buffer.from(JSON.stringify({ since, users: Object.fromEntries(users) })), `${file}.${randomUUID()}.tmp`);
  }
  function write() { try { save(); } catch (e) { console.error('usage times not written:', e.message); } }
  function writeSoon() { if (!pending) { pending = later(() => { pending = null; write(); }, WRITE_MS); pending?.unref?.(); } }
  // The account is in use now: its last time goes on, or a new one begins after a gap, or
  // once the clock has been set back.
  function touch(owner, gap) {
    const list = users.get(owner) || [], last = list.at(-1), at = now(), away = last ? at - Date.parse(last.end) : Infinity;
    if (Math.abs(away) <= gap) { if (away > 0) last.end = iso(at); } else list.push({ start: iso(at), end: iso(at) });
    users.set(owner, list);
  }
  const using = (owner) => [...pages.values()].includes(owner);
  const refresh = () => { for (const owner of new Set(pages.values())) touch(owner, 2 * CHECK_MS); };
  function open(page, owner) {
    if (!on || pages.has(page) || purged.has(owner)) return;
    touch(owner, using(owner) ? 2 * CHECK_MS : JOIN_MS);
    pages.set(page, owner); writeSoon();
  }
  function close(page) {
    if (!pages.has(page)) return;
    touch(pages.get(page), 2 * CHECK_MS);
    pages.delete(page); writeSoon();
  }
  const timer = every(() => { refresh(); if (pages.size || prune()) write(); }, CHECK_MS);
  timer?.unref?.();
  // Switched on: noted from now. Off: every time goes, the file with it; throws if it cannot.
  function keep(value) {
    if (value !== on) turns += 1;
    if (value && !on) { on = true; since = iso(now()); write(); }
    if (value) return;
    on = false; pages.clear(); users.clear(); clearTimeout(pending); pending = null;
    remove([file, aside, ...copies()]);
    stuck = false;
  }
  // Switched off, with a file left (its deletion failed, or the service stopped in between).
  if (kept === false) try { keep(false); } catch (e) { console.error('usage times not deleted:', e.message); }
  // An account's times, one under way up to now.
  function times(owner) { refresh(); return (users.get(owner) || []).map((x) => ({ ...x })); }
  // An account deleted for good: a page of its still connected notes nothing more. What was set
  // aside, a copy left behind, or a file not in use may hold its times too. Throws if any of it
  // cannot go or the file cannot be written; asked again, it does all of it again.
  function purge(owner) {
    purged.add(owner);
    for (const [page, who] of pages) if (who === owner) pages.delete(page);
    users.delete(owner);
    remove([aside, ...copies(), ...(on && !stuck ? [] : [file])]); stuck = false;
    save();
  }
  return { open, close, times, purge, keep, kept: () => on, turns: () => turns, since: () => (on ? since : null), flush: () => { refresh(); if (pages.size || pending) write(); } };
}

// Days by this computer's clock.
const dayOf = (t) => { const d = new Date(t), two = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const midnight = (t, days) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime(); };
// The range asked for and its days, oldest first: up to now, or whole days alone, up to the last
// midnight.
function range(days, at = Date.now(), whole = false) {
  const n = RANGES.includes(Number(days)) ? Number(days) : RANGES[0], now = whole ? midnight(at, 0) - 1 : at;
  return { days: n, now, from: midnight(now, 1 - n), dates: Array.from({ length: n }, (_, i) => dayOf(midnight(now, 1 - n + i))) };
}
// Times as milliseconds for each day of the range; a day with a time too short to count has 0.
function perDay(list, { from, now }) {
  const out = new Map();
  for (const x of list) {
    const end = Math.min(now, Date.parse(x.end));
    let t = Math.max(from, Date.parse(x.start));
    if (t > end) continue;
    do {
      const next = Math.min(end, midnight(t, 1));
      out.set(dayOf(t), (out.get(dayOf(t)) || 0) + next - t); t = next;
    } while (t < end);
  }
  return out;
}
const minutes = (ms) => Math.round(ms / 60_000), sum = (values) => [...values].reduce((a, b) => a + b, 0);

// One agent in the range: the messages its owner wrote to it (by day; written(m) says which
// are), the answers it finished, and its time at work, from a message handed to it to the answer,
// what overlaps counted once; work is counted once it is answered.
function agentUse(messages, { from, now }, written) {
  const answers = new Map(messages.filter((m) => m.role === 'assistant').map((m) => [m.id, m])), byDay = new Map(), work = [];
  const finals = new Map([...answers.values()].filter((m) => m.final === true && m.inReplyTo).map((m) => [m.inReplyTo, m]));
  let done = 0;
  for (const m of messages) {
    const at = Date.parse(m.at);
    if (at >= from && at <= now && written(m)) byDay.set(dayOf(at), (byDay.get(dayOf(at)) || 0) + 1);
    if (at >= from && at <= now && m.role === 'assistant' && m.final === true) done += 1;
    const answer = finals.get(m.id) || answers.get(m.answeredIn), end = Date.parse(answer?.at), start = Date.parse(m.deliveredAt);
    if (end > from && end <= now && start < end) work.push([Math.max(from, start), end]);
  }
  let ms = 0, upTo = 0;
  for (const [a, b] of work.sort((x, y) => x[0] - y[0])) { if (b > upTo) { ms += b - Math.max(a, upTo); upTo = b; } }
  return { byDay, messages: sum(byDay.values()), answers: done, minutes: minutes(ms) };
}

// An account in the range: times: create().times(); uses: agentUse() of each of its agents. work is
// their time at work together.
function accountUse(times, uses, within) {
  const spent = perDay(times, within), last = times.findLast((x) => Date.parse(x.start) <= within.now);
  const days = within.dates.map((date) => ({ date, used: spent.has(date), minutes: minutes(spent.get(date) || 0), messages: sum(uses.map((u) => u.byDay.get(date) || 0)) }));
  return { days, minutes: minutes(sum(spent.values())), daysUsed: days.filter((d) => d.used || d.messages).length, messages: sum(uses.map((u) => u.messages)), work: sum(uses.map((u) => u.minutes)), last: last ? dayOf(Math.min(within.now, Date.parse(last.end))) : null };
}

module.exports = { create, range, dayOf, agentUse, accountUse, KEEP_DAYS, JOIN_MS, CHECK_MS };
