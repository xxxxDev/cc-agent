// A command agent has no standing Claude session. Nothing runs until its owner writes; then
// the one program an admin named (agentStore.js commandSetting) is run once: the message on
// its standard input, what it prints is the reply. The interface is in docs/COMMAND-AGENTS.md:
//
//   <program> --conversation <id> [--continue <id>] [--read-dir <folder>]...
//     stdin   the message, UTF-8
//     stdout  the reply; its last line may be {"cc_agent":{"continue":"...","notes":"..."}}
//     exit    0 for an answer, anything else for a failure whose reason is on stderr
//
// The program runs as the owner of this computer, outside the sandbox. Here: how one run is
// started, bounded and ended. Who may start one is agentStore.js's.
const { spawn, execFile } = require('node:child_process');

// What is read of a run's output; the reply itself is held to what an agent's may be.
const OUT_LIMIT = 200_000, ERR_LIMIT = 8000, REPLY_LIMIT = 64_000;
// Standard error is read past what is kept of it, so that a noisy program is not cut short,
// but not without end.
const ERR_FLOOD = 1_000_000;
const TIMEOUT_MS = 15 * 60_000;
// After a stop or a timeout, how long the program has to end by itself, and how long its
// pipes may stay open after it has (a child of its own may still hold them).
const KILL_GRACE_MS = 5000, CLOSE_GRACE_MS = 1500;
// How long after SIGKILL what is left of a run is looked at, and how often what outlived it is.
const LEFT_AFTER_MS = 1000, LEFT_EVERY_MS = 10_000, FOLLOW_MS = 50;
const NOTES_LIMIT = 500, LINE_LIMIT = 2000;
// Runs at the same time, of all command agents together.
const MAX_RUNS = 4;

const running = new Map(); // agent id → child, until its result is told
// Every process group a run started, by its leader's pid, kept apart from `running`: a run is
// over when its program has ended, but something it started may still be in its group, even
// one that ignores SIGTERM. A group is let go only once it is seen to be gone, and holds one of
// the places (MAX_RUNS) until then. {id, over, leftover, cleared, killer, left, unsure}; left: the processes
// that were still there after SIGKILL; unsure: they may not be the run's (look).
const groups = new Map();
// Agents whose message waits while the folders of its program are looked through (hold): each holds
// its place as a run does. agent id → {abort, over}.
const held = new Map();
const groupAlive = (pid) => { try { process.kill(-pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const signal = (pid, name) => { try { process.kill(-pid, name); } catch { /* gone */ } };
function forget(pid) { const g = groups.get(pid); clearTimeout(g?.killer); groups.delete(pid); g?.cleared(true); }
// Looks whether a group that was told to end is gone, until it is, or is known to stay (look).
function follow(pid) { const g = groups.get(pid); setTimeout(() => { if (!g || g.left || groups.get(pid) !== g) return; prune(); follow(pid); }, FOLLOW_MS).unref?.(); }
// One whose run still waits for its result has a moment for its end to be told, then is settled.
function prune() {
  for (const [pid, g] of groups) {
    if (groupAlive(pid)) continue;
    if (running.get(g.id)?.pid !== pid) forget(pid);
    else if (!g.killer) { g.killer = setTimeout(() => look(pid), CLOSE_GRACE_MS + LEFT_AFTER_MS); g.killer.unref?.(); }
  }
}
// The processes of a group that have not ended: {pid, since}. One that has ended and was not yet
// collected by its parent is no longer there, though a signal still finds it. null: not known.
function membersOf(group, then) {
  execFile('ps', ['-A', '-o', 'pgid=,pid=,stat=,lstart='], { env: { PATH: '/bin:/usr/bin', LC_ALL: 'C' }, timeout: 5000, maxBuffer: 1 << 24 }, (e, out) => then(e ? null : out.split('\n')
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(l)).filter((m) => m && Number(m[1]) === group && !m[3].startsWith('Z')).map((m) => ({ pid: Number(m[2]), since: m[4] }))));
}
// SIGTERM to the group now and SIGKILL after the grace period, whatever has become of the run
// by then; a group already gone is not signalled (its number could be used again).
function endGroup(pid) {
  const g = groups.get(pid);
  if (!g || g.killer) return;
  signal(pid, 'SIGTERM');
  g.killer = setTimeout(() => {
    if (groups.get(pid) !== g) return;
    if (groupAlive(pid)) signal(pid, 'SIGKILL');
    g.killer = setTimeout(() => look(pid), LEFT_AFTER_MS);
    g.killer.unref?.();
  }, KILL_GRACE_MS);
  g.killer.unref?.();
}
// What has become of a group after SIGKILL. Gone: let go, and a run whose end was never told is
// settled. Still there (nothing here may end it, or the system does not yet): settled as well,
// said once, and looked at until it is gone, whoever of it is there: one process may hand over to
// the next. A number is given out anew only once nobody is left in its group, and then to a new
// leader: one that was not there, or not since the same time, the time before is another program's,
// and the group is let go. again: SIGKILL once more, but never again once a look finds nobody that
// was there at the look before: they may be the run's still, or not.
function look(pid, again = false) {
  const g = groups.get(pid);
  clearTimeout(g?.killer);
  if (g) membersOf(pid, (seen) => {
    if (groups.get(pid) !== g) return;
    const there = seen || (groupAlive(pid) ? g.left || [{ pid }] : []), before = g.left;
    const known = (m) => before.some((b) => b.pid === m.pid && (!b.since || b.since === m.since));
    if (!there.length || (before && there.some((m) => m.pid === pid && !known(m)))) { forget(pid); g.over(false); return; }
    g.left = there;
    if (before && !there.some(known)) g.unsure = true;
    if (again && before && !g.unsure) signal(pid, 'SIGKILL');
    clearTimeout(g.killer);
    g.killer = setTimeout(() => look(pid), again ? LEFT_AFTER_MS : LEFT_EVERY_MS); g.killer.unref?.();
    if (before) return;
    console.error(`command agent ${g.id}: still there after SIGKILL: ${there.map((m) => m.pid).join(', ')}`);
    g.over(true); g.cleared(false);
    try { g.leftover?.(there.map((m) => m.pid)); } catch (e) { console.error('command agent leftover not told:', e.message); }
  });
}

// The reply, and what its last line says for CC Agent. A continuation id goes back to the
// program as an argument: a short plain word that cannot be read as an option.
function parse(stdout) {
  const text = String(stdout || '').replace(/\r\n/g, '\n').trimEnd();
  const cut = text.lastIndexOf('\n'), last = text.slice(cut + 1).trim();
  let said = null;
  if (last.startsWith('{') && last.length <= LINE_LIMIT) {
    try { const j = JSON.parse(last)?.cc_agent; if (j && typeof j === 'object' && !Array.isArray(j)) said = j; } catch { /* part of the reply */ }
  }
  if (!said) return { reply: text, info: {} };
  const info = {};
  if (typeof said.continue === 'string' && /^[A-Za-z0-9_][A-Za-z0-9._:-]{0,199}$/.test(said.continue)) info.continue = said.continue;
  if (typeof said.notes === 'string') info.notes = said.notes.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, NOTES_LIMIT);
  return { reply: (cut < 0 ? '' : text.slice(0, cut)).trimEnd(), info };
}

// Runs it once. done is called exactly once, whatever happens, with {ok:true, reply, cut, info}
// or {ok:false, why, detail, info}; why: spawn, stopped, timeout, output, exit, empty, lost, when
// it is gone and no end was told, refused or changed (still); left: the program is still there all
// the same. leftover(pids) is called at most once, when something of the run outlived SIGKILL. cleared(gone, ran)
// is called once, after done: as soon as nothing of the run's group is left, or (gone false) when something still
// is after SIGKILL. Until then a process of the run may be writing in the run's folder.
// ran: whether the system was asked to start it, though that may have failed. started() is called once, right after
// it was asked.
// program is the file to start: the copy made for this run of what an admin approved (commandCopy.js).
// It is what makes sure of what starts. The system opens it by its path, now and once more for a
// script's interpreter, however late, and nothing that becomes of the program's own file, of what lies in
// its folder or of a folder above it puts anything else at that path, but for a folder that holds CC Agent's
// data too: who swaps that for a copy with the files in it rewritten has rewritten CC Agent's data, the copy
// with it. still(), whether the program's own file, its interpreter, their folders and the copy are as they
// were looked at, is no part of that: it finds a change so that it is said at once, right before the start
// (no: nothing is started, refused) and right after it (no: ended at once with SIGKILL, without the message,
// changed).
function run({ id, program, conversation, resume, text, env, cwd, readDirs = [], timeoutMs = TIMEOUT_MS, leftover, cleared, still = () => true, started = () => {} }, done) {
  if (isRunning(id)) throw new Error('already running');
  let out = '', err = '', errSeen = 0, finished = false, timedOut = false, flooded = false, changed = false, told = false, ran = false, fate, child, timer, closer;
  const clear = () => { if (!told || fate === undefined || !cleared) return; const go = cleared; cleared = null; try { go(fate, ran); } catch (e) { console.error('command agent folder not cleared:', e.message); } };
  const finish = (result) => {
    if (finished) return;
    finished = true; clearTimeout(timer); clearTimeout(closer);
    // What the program left behind in its group ends with it.
    if (groups.has(child?.pid)) { if (groupAlive(child.pid)) endGroup(child.pid); else forget(child.pid); } else fate ??= true;
    if (running.get(id) === child) running.delete(id);
    try { child?.stdout?.destroy(); child?.stderr?.destroy(); } catch { /* closed */ }
    try { done(result); } catch (e) { console.error('command agent reply failed:', e.message); }
    told = true; clear(); if (fate === undefined) follow(child.pid);
  };
  // A fixed argument list and no shell: a folder's name is one argument whatever it holds, and
  // the message is on standard input alone.
  const args = ['--conversation', conversation, ...(resume ? ['--continue', resume] : []), ...readDirs.flatMap((d) => ['--read-dir', d])];
  if (!still()) { finish({ ok: false, why: 'refused', info: {} }); return; }
  ran = true; try { child = spawn(program, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true }); } catch (e) { started(); finish({ ok: false, why: 'spawn', detail: e.message, info: {} }); return; }
  // First of all, so that a program that could not be started is an answer in the chat and
  // never an uncaught error. It has no pid then, and signalling "pid 0" would reach the
  // service's own group: no group is kept without a real one. Something that was replaced in that
  // moment is said as that.
  child.on('error', (e) => finish(still() ? { ok: false, why: 'spawn', detail: e.message, info: {} } : { ok: false, why: 'changed', info: {} }));
  started();
  if (!Number.isInteger(child.pid) || child.pid <= 1) return;
  running.set(id, child);
  forget(child.pid); // an earlier group of that number is gone
  groups.set(child.pid, { id, leftover, over: (left) => settle(undefined, null, left), cleared: (gone, now) => { fate ??= gone; told ||= !!now; clear(); } });
  const end = () => endGroup(child.pid);
  timer = setTimeout(() => { timedOut = true; end(); }, timeoutMs);
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  // Output that never ends is not waited on for a quarter of an hour.
  const flood = (stream) => { if (!flooded) { flooded = true; stream.destroy(); end(); } };
  child.stdout.on('data', (d) => { out += d; if (out.length > OUT_LIMIT) flood(child.stdout); });
  child.stderr.on('data', (d) => { errSeen += d.length; err = (err + d).slice(-ERR_LIMIT); if (errSeen > ERR_FLOOD) flood(child.stderr); });
  for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', () => {});
  const settle = (code, sig, left = false) => {
    if (child.stopped) return finish({ ok: false, why: 'stopped', left, info: {} });
    if (changed) return finish({ ok: false, why: 'changed', left, info: {} });
    if (timedOut) return finish({ ok: false, why: 'timeout', left, detail: String(Math.round(timeoutMs / 60_000)), info: {} });
    if (flooded) return finish({ ok: false, why: 'output', left, info: {} });
    const { reply, info } = parse(out), said = err.trim().slice(-2000);
    if (code === undefined) return finish({ ok: false, why: 'lost', detail: said, info });
    if (code !== 0) return finish({ ok: false, why: 'exit', code: code === null ? sig : code, detail: said, info });
    if (!reply) return finish({ ok: false, why: 'empty', detail: said, info });
    finish({ ok: true, reply: reply.slice(0, REPLY_LIMIT), cut: reply.length > REPLY_LIMIT, info });
  };
  // 'close' waits for the pipes; something the program left behind may hold them open long
  // after it ended, so its end is taken a moment after 'exit' at the latest.
  child.on('exit', (code, sig) => { closer = setTimeout(() => settle(code, sig), CLOSE_GRACE_MS); });
  child.on('close', (code, sig) => settle(code, sig));
  if (still()) { child.stdin.end(text, 'utf8'); return; }
  changed = true; child.stdin.destroy(); if (groupAlive(child.pid)) { signal(child.pid, 'SIGKILL'); end(); }
}

// Holds a place for this agent while ready(signal), which settles without fail, goes on; then calls
// go with what it gave. Stopped meanwhile: signal is aborted and over is called in its place.
function hold(id, ready, go, over) {
  if (isRunning(id)) throw new Error('already running');
  const mine = { abort: new AbortController(), over }; held.set(id, mine);
  ready(mine.abort.signal).then((ok) => { if (held.get(id) !== mine) return; held.delete(id); go(ok); }).catch((e) => console.error(`command agent ${id}: ${e.message}`));
}
function letGo(id) { const h = held.get(id); if (h) { held.delete(id); h.abort.abort(); h.over(); } return !!h; }

// What is left of this agent's runs after SIGKILL: its process numbers.
const leftovers = (id) => [...groups.values()].flatMap((g) => (g.id === id && g.left ? g.left.map((m) => m.pid) : []));
const isRunning = (id) => { prune(); return held.has(id) || running.has(id) || leftovers(id).length > 0; };
// By its recorded process and that process's own group, never by name. What outlived an earlier
// stop is told to end again.
function stop(id) {
  const child = running.get(id), was = isRunning(id);
  letGo(id);
  if (child) { child.stopped = true; endGroup(child.pid); }
  for (const [pid, g] of groups) if (g.id === id && g.left) look(pid, true);
  return was;
}
// The service is going down: every group not yet seen gone is ended, not only the runs still
// under way. How many there are; scripts/start.mjs waits a moment and calls killAll.
function stopAll() { for (const h of held.values()) h.abort.abort(); held.clear(); for (const child of running.values()) child.stopped = true; prune(); for (const [pid, g] of groups) if (g.left) look(pid, true); else endGroup(pid); return groups.size; }
// What outlived SIGKILL already is not signalled blindly. Nobody waits for the others any more: their
// folders are left whole (cleared).
function killAll() { for (const [pid, g] of [...groups]) { if (!g.left && groupAlive(pid)) { signal(pid, 'SIGKILL'); g.cleared(false, true); } forget(pid); } }
// A service that ends any other way (an uncaught error, process.exit) takes them too; only a
// SIGKILL of the service itself leaves them.
process.on('exit', killAll);

module.exports = { MAX_RUNS, TIMEOUT_MS, KILL_GRACE_MS, OUT_LIMIT, REPLY_LIMIT, parse, run, hold, stop, stopAll, killAll, isRunning, leftovers, membersOf, count: () => { prune(); return groups.size + held.size; } };
