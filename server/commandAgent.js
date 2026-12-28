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
const { spawn } = require('node:child_process');

// What is read of a run's output; the reply itself is held to what an agent's may be.
const OUT_LIMIT = 200_000, ERR_LIMIT = 8000, REPLY_LIMIT = 64_000;
// Standard error is read past what is kept of it, so that a noisy program is not cut short,
// but not without end.
const ERR_FLOOD = 1_000_000;
const TIMEOUT_MS = 15 * 60_000;
// After a stop or a timeout, how long the program has to end by itself, and how long its
// pipes may stay open after it has (a child of its own may still hold them).
const KILL_GRACE_MS = 5000, CLOSE_GRACE_MS = 1500;
const NOTES_LIMIT = 500, LINE_LIMIT = 2000;
// Runs at the same time, of all command agents together.
const MAX_RUNS = 4;

const running = new Map(); // agent id → child
// Every process group a run started, by its leader's pid, kept apart from `running`: a run is
// over when its program has ended, but something it started may still be in its group, even
// one that ignores SIGTERM. A group is let go only once it is seen to be gone.
const groups = new Map();
const groupAlive = (pid) => { try { process.kill(-pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const signal = (pid, name) => { try { process.kill(-pid, name); } catch { /* gone */ } };
function prune() { for (const pid of groups.keys()) if (!groupAlive(pid)) groups.delete(pid); }
// SIGTERM to the group now and SIGKILL after the grace period, whatever has become of the run
// by then; a group already gone is not signalled (its number could be used again).
function endGroup(pid) {
  const g = groups.get(pid);
  if (!g || g.killer) return;
  signal(pid, 'SIGTERM');
  g.killer = setTimeout(() => {
    if (groups.get(pid) !== g) return;
    if (groupAlive(pid)) signal(pid, 'SIGKILL');
    groups.delete(pid);
  }, KILL_GRACE_MS);
  g.killer.unref?.();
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
// or {ok:false, why, detail, info}; why: spawn, stopped, timeout, output, exit or empty.
function run({ id, program, conversation, resume, text, env, cwd, readDirs = [], timeoutMs = TIMEOUT_MS }, done) {
  if (running.has(id)) throw new Error('already running');
  prune();
  let out = '', err = '', errSeen = 0, finished = false, timedOut = false, flooded = false, child, timer, closer;
  const finish = (result) => {
    if (finished) return;
    finished = true; clearTimeout(timer); clearTimeout(closer);
    // What the program left behind in its group ends with it.
    if (groups.has(child?.pid)) { if (groupAlive(child.pid)) endGroup(child.pid); else groups.delete(child.pid); }
    if (running.get(id) === child) running.delete(id);
    try { child?.stdout?.destroy(); child?.stderr?.destroy(); } catch { /* closed */ }
    try { done(result); } catch (e) { console.error('command agent reply failed:', e.message); }
  };
  // A fixed argument list and no shell: a folder's name is one argument whatever it holds, and
  // the message is on standard input alone.
  const args = ['--conversation', conversation, ...(resume ? ['--continue', resume] : []), ...readDirs.flatMap((d) => ['--read-dir', d])];
  try { child = spawn(program, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true }); } catch (e) { finish({ ok: false, why: 'spawn', detail: e.message, info: {} }); return; }
  // First of all, so that a program that could not be started is an answer in the chat and
  // never an uncaught error. It has no pid then, and signalling "pid 0" would reach the
  // service's own group: no group is kept without a real one.
  child.on('error', (e) => finish({ ok: false, why: 'spawn', detail: e.message, info: {} }));
  if (!Number.isInteger(child.pid) || child.pid <= 1) return;
  running.set(id, child); groups.set(child.pid, {});
  const end = () => endGroup(child.pid);
  timer = setTimeout(() => { timedOut = true; end(); }, timeoutMs);
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  // Output that never ends is not waited on for a quarter of an hour.
  const flood = (stream) => { if (!flooded) { flooded = true; stream.destroy(); end(); } };
  child.stdout.on('data', (d) => { out += d; if (out.length > OUT_LIMIT) flood(child.stdout); });
  child.stderr.on('data', (d) => { errSeen += d.length; err = (err + d).slice(-ERR_LIMIT); if (errSeen > ERR_FLOOD) flood(child.stderr); });
  for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', () => {});
  const settle = (code, sig) => {
    if (child.stopped) return finish({ ok: false, why: 'stopped', info: {} });
    if (timedOut) return finish({ ok: false, why: 'timeout', detail: String(Math.round(timeoutMs / 60_000)), info: {} });
    if (flooded) return finish({ ok: false, why: 'output', info: {} });
    const { reply, info } = parse(out), said = err.trim().slice(-2000);
    if (code !== 0) return finish({ ok: false, why: 'exit', code: code === null ? sig : code, detail: said, info });
    if (!reply) return finish({ ok: false, why: 'empty', detail: said, info });
    finish({ ok: true, reply: reply.slice(0, REPLY_LIMIT), cut: reply.length > REPLY_LIMIT, info });
  };
  // 'close' waits for the pipes; something the program left behind may hold them open long
  // after it ended, so its end is taken a moment after 'exit' at the latest.
  child.on('exit', (code, sig) => { closer = setTimeout(() => settle(code, sig), CLOSE_GRACE_MS); });
  child.on('close', settle);
  child.stdin.end(text, 'utf8');
}

// By its recorded process and that process's own group, never by name.
function stop(id) { const child = running.get(id); if (!child) return false; child.stopped = true; endGroup(child.pid); return true; }
// The service is going down: every group not yet seen gone is ended, not only the runs still
// under way. How many there are; scripts/start.mjs waits a moment and calls killAll.
function stopAll() { for (const child of running.values()) child.stopped = true; prune(); for (const pid of groups.keys()) endGroup(pid); return groups.size; }
function killAll() { for (const pid of [...groups.keys()]) { if (groupAlive(pid)) signal(pid, 'SIGKILL'); groups.delete(pid); } }
// A service that ends any other way (an uncaught error, process.exit) takes them too; only a
// SIGKILL of the service itself leaves them.
process.on('exit', killAll);

module.exports = { MAX_RUNS, TIMEOUT_MS, KILL_GRACE_MS, OUT_LIMIT, REPLY_LIMIT, parse, run, stop, stopAll, killAll, isRunning: (id) => running.has(id), count: () => running.size, groupCount: () => { prune(); return groups.size; } };
